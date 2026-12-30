/**
 * REQ-117: contacto con el cliente. Requisitos de acceso de la instalación, intentos de contacto,
 * mensaje propuesto, correo desde el sistema y marca «coordinado con el cliente».
 */
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sumarDias } from '@citec/shared';
import { AppModule } from '../src/app.module.js';
import {
  type MensajeCorreo,
  NotificacionesModule,
  TRANSPORTE_CORREO,
  type TransporteCorreo,
} from '../src/notificaciones/notificaciones.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { hoyEnLima } from '../src/tipo-cambio/tipo-cambio.module.js';
import { crearUsuarioConToken, unico } from './util.js';

type Usuario = Awaited<ReturnType<typeof crearUsuarioConToken>>;
const fecha = (dia: string) => new Date(`${dia}T00:00:00.000Z`);

/** Transporte simulado: nunca sale a la red. */
class TransporteSimulado implements TransporteCorreo {
  configurado = true;
  fallar = false;
  enviados: MensajeCorreo[] = [];
  estaConfigurado = async () => this.configurado;
  async enviar(mensaje: MensajeCorreo) {
    if (this.fallar) throw new Error('Conexión rechazada');
    this.enviados.push(mensaje);
  }
}

describe('Contacto con el cliente (REQ-117)', { timeout: 60_000 }, () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let baseId: number;
  let analista: Usuario;
  const transporte = new TransporteSimulado();
  const manana = sumarDias(hoyEnLima(), 1);

  beforeAll(async () => {
    const modulo = await Test.createTestingModule({ imports: [AppModule, NotificacionesModule] })
      .overrideProvider(TRANSPORTE_CORREO)
      .useValue(transporte)
      .compile();
    app = modulo.createNestApplication();
    app.setGlobalPrefix('api');
    app.use(cookieParser());
    await app.init();
    prisma = app.get(PrismaService);
    baseId = (
      await prisma.base.create({
        data: { codigo: unico('K').toUpperCase().slice(-10), nombre: 'Base ficticia' },
      })
    ).id;
    analista = await crearUsuarioConToken(app, prisma, 'ANALISTA', [baseId]);
  });

  afterAll(async () => {
    await app?.close();
  });

  const http = () => request(app.getHttpServer());
  const leer = (id: number, usuario = analista) =>
    http().get(`/api/servicios/${id}/contactos`).set(usuario.auth);
  const registrar = (id: number, cuerpo: object, usuario = analista) =>
    http().post(`/api/servicios/${id}/contactos`).set(usuario.auth).send(cuerpo);
  const porCorreo = (id: number) =>
    http()
      .post(`/api/servicios/${id}/contactos/correo`)
      .set(analista.auth)
      .send({ mensaje: 'Buen día.\n\n¿Nos confirma la visita?' });
  const marca = async (id: number) =>
    (await prisma.servicio.findUniqueOrThrow({ where: { id } })).coordinadoConCliente;

  async function crearServicio(datos: { correo?: string; estado?: 'EJECUTADO' } = {}) {
    const actividad = await prisma.actividadPrincipal.create({
      data: { codigo: unico('ACT').toUpperCase(), nombre: 'Mantenimiento ficticio' },
    });
    const instalacion = await prisma.instalacion.create({
      data: {
        numero: unico('INS'),
        razonSocial: 'Cliente ficticio',
        baseId,
        contactoTelefono: '01 555 0000 / 900 000 001',
        contactoCorreo: datos.correo ?? null,
      },
    });
    const servicio = await prisma.servicio.create({
      data: {
        instalacionId: instalacion.id,
        baseId,
        actividadId: actividad.id,
        codigoActa: unico('ACTA').toUpperCase(),
        fechaAsignacion: fecha(sumarDias(manana, -10)),
        estado: datos.estado ?? 'PROGRAMADO',
        dias: {
          create: { numero: 1, fecha: fecha(manana), horaInicio: '08:30', horaFin: '12:00' },
        },
      },
    });
    return { id: servicio.id, instalacionId: instalacion.id };
  }

  it('la instalación guarda sus requisitos de acceso y salen con el mensaje listo', async () => {
    const { id, instalacionId } = await crearServicio();
    await http()
      .patch(`/api/instalaciones/${instalacionId}`)
      .set(analista.auth)
      .send({ requisitosAcceso: '  SCTR y casco  ' })
      .expect(200);
    const { body } = await leer(id).expect(200);
    expect(body).toMatchObject({
      celular: '51900000001',
      correo: null,
      requisitosAcceso: 'SCTR y casco',
      proximoDia: manana,
      correoNoDisponible: null,
      contactos: [],
    });
    expect(body.mensaje).toContain('Mantenimiento ficticio');
    expect(body.mensaje).toContain('desde las 08:30');
    expect(body.mensaje).toContain('SCTR y casco');
  });

  it('el contacto corregido desde el servicio vale para la instalación y queda en la bitácora (REQ-129)', async () => {
    const { id, instalacionId } = await crearServicio({ correo: 'anterior@cliente.test' });
    const editar = (usuario: Usuario) =>
      http()
        .patch(`/api/instalaciones/${instalacionId}`)
        .set(usuario.auth)
        .send({ contactoNombre: 'Ana Demo', contactoTelefono: '900 000 009' });
    await editar(await crearUsuarioConToken(app, prisma, 'SOMA', [baseId])).expect(403);
    await editar(analista).expect(200);
    const { body } = await leer(id).expect(200);
    // Lo que no se envió queda igual.
    expect(body).toMatchObject({
      nombre: 'Ana Demo',
      telefono: '900 000 009',
      celular: '51900000009',
      correo: 'anterior@cliente.test',
    });
    const registro = await prisma.bitacora.findFirstOrThrow({
      where: { entidad: 'Instalacion', entidadId: String(instalacionId), accion: 'EDITAR' },
    });
    expect(registro.antes).toMatchObject({ contactoTelefono: '01 555 0000 / 900 000 001' });
    expect(registro.despues).toMatchObject({ contactoTelefono: '900 000 009' });
  });

  it('guarda cada intento; confirmar marca coordinado y pedir otra fecha lo quita', async () => {
    const { id } = await crearServicio();
    await registrar(id, {
      medio: 'LLAMADA',
      resultado: 'SIN_RESPUESTA',
      fecha: '2026-01-05T15:00:00.000Z',
      comentario: 'Buzón de voz',
    }).expect(201);
    expect(await marca(id)).toBe(false);
    await registrar(id, { medio: 'WHATSAPP', resultado: 'CONFIRMA' }).expect(400);
    await registrar(id, { medio: 'WHATSAPP', resultado: 'CONFIRMA', fechaCita: manana }).expect(
      201,
    );
    expect(await marca(id)).toBe(true);
    const { body } = await leer(id).expect(200);
    expect(body.contactos).toMatchObject([
      { medio: 'WHATSAPP', resultado: 'CONFIRMA', fechaCita: manana },
      { medio: 'LLAMADA', comentario: 'Buzón de voz', fecha: '2026-01-05T15:00:00.000Z' },
    ]);
    await registrar(id, { medio: 'LLAMADA', resultado: 'PIDE_OTRA_FECHA' }).expect(201);
    expect(await marca(id)).toBe(false);
    const historial = await prisma.historialServicio.findMany({
      where: { servicioId: id, tipo: 'CONTACTO' },
    });
    expect(historial).toHaveLength(2);
  });

  it('envía el correo de la cita y lo registra; si no sale, lo dice y no lo registra', async () => {
    const correo = `${unico('c').toLowerCase()}@cliente.test`;
    const { id } = await crearServicio({ correo });
    await porCorreo(id).expect(201);
    const enviado = transporte.enviados.at(-1)!;
    expect(enviado.para).toEqual([correo]);
    expect(enviado.texto).toContain('¿Nos confirma la visita?');

    transporte.fallar = true;
    const fallo = await porCorreo(id).expect(409);
    transporte.fallar = false;
    expect(fallo.body.message).toContain('no aceptó el mensaje');
    // No queda en la cola de reintentos: nadie espera que salga después.
    const guardada = await prisma.notificacion.findFirstOrThrow({
      where: { entidadId: String(id), estado: 'ERROR' },
    });
    expect(guardada.intentos).toBe(3);

    transporte.configurado = false;
    const sinServidor = await porCorreo(id).expect(409);
    expect((await leer(id)).body.correoNoDisponible).toContain('Falta configurar');
    transporte.configurado = true;
    expect(sinServidor.body.message).toContain('Falta configurar');
    expect(await prisma.contactoCliente.count({ where: { servicioId: id } })).toBe(1);

    const { id: sinCorreo } = await crearServicio();
    await porCorreo(sinCorreo).expect(400);
  });

  it('valida la entrada, los roles, las bases y el estado del servicio', async () => {
    const { id } = await crearServicio();
    const intento = { medio: 'LLAMADA', resultado: 'SIN_RESPUESTA' };
    await registrar(id, { ...intento, medio: 'FAX' }).expect(400);
    await registrar(id, { ...intento, fecha: '2099-01-01T00:00:00.000Z' }).expect(400);
    const administracion = await crearUsuarioConToken(app, prisma, 'ADMINISTRACION');
    await registrar(id, intento, administracion).expect(403);
    const otra = await prisma.base.create({
      data: { codigo: unico('Q').toUpperCase().slice(-10), nombre: 'Otra base ficticia' },
    });
    const ajeno = await crearUsuarioConToken(app, prisma, 'ANALISTA', [otra.id]);
    await leer(id, ajeno).expect(404);
    await registrar(id, intento, ajeno).expect(404);
    const { id: ejecutado } = await crearServicio({ estado: 'EJECUTADO' });
    await registrar(ejecutado, intento).expect(409);
  });
});
