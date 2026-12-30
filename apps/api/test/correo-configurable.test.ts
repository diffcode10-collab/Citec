import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { cifrar, descifrar } from '../src/notificaciones/cifrado.js';
import { NotificacionesService } from '../src/notificaciones/notificaciones.service.js';
import { ConfiguracionServidorCorreo } from '../src/notificaciones/transporte-correo.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { asegurarBases, crearApp, crearUsuarioConToken, unico } from './util.js';

const CLAVE = 'clave-ficticia-del-correo';
const SERVIDOR = {
  activo: true,
  host: 'smtp.ejemplo.test',
  puerto: 587,
  usuario: 'avisos@ejemplo.test',
  remitenteNombre: 'CITEC Avisos',
  remitenteCorreo: 'avisos@ejemplo.test',
};

describe('Correo configurable desde el sistema (REQ-110)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let bases: Record<'CTN' | 'CTL' | 'CTS', number>;
  let coordinacion: { id: number; auth: { Authorization: string } };
  let analista: { auth: { Authorization: string } };
  const http = () => request(app.getHttpServer());
  const guardar = (cambios: Record<string, unknown> = {}) =>
    http()
      .put('/api/notificaciones/servidor')
      .set(coordinacion.auth)
      .send({ ...SERVIDOR, ...cambios });

  beforeAll(async () => {
    ({ app, prisma } = await crearApp());
    bases = await asegurarBases(prisma);
    coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    analista = await crearUsuarioConToken(app, prisma, 'ANALISTA', [bases.CTL]);
  });

  beforeEach(async () => {
    await prisma.configuracionCorreo.deleteMany();
    await prisma.avisoCorreo.deleteMany();
  });

  afterAll(async () => {
    await prisma.configuracionCorreo.deleteMany();
    await prisma.avisoCorreo.deleteMany();
    await app?.close();
  });

  it('cifra la contraseña: se recupera con el secreto y no con otro', () => {
    const cifrada = cifrar(CLAVE, 'secreto-a');
    expect(cifrada).not.toContain(CLAVE);
    expect(cifrar(CLAVE, 'secreto-a')).not.toBe(cifrada);
    expect(descifrar(cifrada, 'secreto-a')).toBe(CLAVE);
    expect(descifrar(cifrada, 'secreto-b')).toBeNull();
    expect(descifrar('cualquier-cosa', 'secreto-a')).toBeNull();
  });

  it('guarda el servidor sin devolver ni registrar la contraseña, y rige de inmediato', async () => {
    const respuesta = await guardar({ clave: CLAVE }).expect(200);
    expect(respuesta.body).toMatchObject({
      origen: 'SISTEMA',
      servidor: { host: 'smtp.ejemplo.test', tieneClave: true, claveLegible: true },
    });
    expect(JSON.stringify(respuesta.body)).not.toContain(CLAVE);

    const guardada = await prisma.configuracionCorreo.findUniqueOrThrow({ where: { id: 1 } });
    expect(guardada.claveCifrada).not.toContain(CLAVE);
    const entrada = await prisma.bitacora.findFirst({
      where: { entidad: 'ConfiguracionCorreo', usuarioId: coordinacion.id },
      orderBy: { id: 'desc' },
    });
    expect(entrada?.despues).toMatchObject({ host: 'smtp.ejemplo.test', cambioDeClave: true });
    const registrado = JSON.stringify([entrada?.antes, entrada?.despues]);
    expect(registrado).not.toContain(CLAVE);
    expect(registrado).not.toContain(guardada.claveCifrada);

    expect(await app.get(ConfiguracionServidorCorreo).vigente()).toMatchObject({
      origen: 'SISTEMA',
      host: 'smtp.ejemplo.test',
      clave: CLAVE,
    });
  });

  it('conserva la contraseña si solo cambia el remitente, y la pide si cambia el servidor', async () => {
    await guardar({ clave: CLAVE }).expect(200);
    await guardar({ remitenteNombre: 'Otro nombre' }).expect(200);
    expect(await app.get(ConfiguracionServidorCorreo).vigente()).toMatchObject({ clave: CLAVE });

    const otro = await guardar({ host: 'otro.ejemplo.test' }).expect(400);
    expect(otro.body.message).toContain('vuelve a escribir la contraseña');
    await guardar({ usuario: 'otra@ejemplo.test' }).expect(400);
    // Nada cambió con los intentos rechazados.
    expect(await app.get(ConfiguracionServidorCorreo).vigente()).toMatchObject({
      host: 'smtp.ejemplo.test',
      usuario: 'avisos@ejemplo.test',
    });
  });

  it('desactivado no usa el servidor de respaldo', async () => {
    await guardar({ clave: CLAVE, activo: false }).expect(200);
    expect(await app.get(ConfiguracionServidorCorreo).vigente()).toBeNull();
  });

  it('valida servidor, puerto y remitente', async () => {
    await guardar({ clave: CLAVE, host: 'http://smtp.ejemplo.test/x' }).expect(400);
    await guardar({ clave: CLAVE, puerto: 5432 }).expect(400);
    await guardar({ clave: CLAVE, remitenteNombre: 'CITEC\r\nBcc: x@y.pe' }).expect(400);
    await guardar({ clave: undefined }).expect(400);
    await guardar({ usuario: null, clave: undefined }).expect(200);
  });

  it('solo Gerencia y Coordinación leen y cambian la configuración', async () => {
    for (const ruta of ['servidor', 'avisos']) {
      await http().get(`/api/notificaciones/${ruta}`).set(analista.auth).expect(403);
    }
    await http().put('/api/notificaciones/servidor').set(analista.auth).send(SERVIDOR).expect(403);
  });

  it('un aviso desactivado queda registrado como omitido y no sale después', async () => {
    const servicio = app.get(NotificacionesService);
    await http()
      .patch('/api/notificaciones/avisos/FECHA_LIMITE')
      .set(coordinacion.auth)
      .send({ activo: false })
      .expect(200);
    const aviso = {
      clave: unico('FECHA_LIMITE-PRUEBA'),
      tipo: 'FECHA_LIMITE',
      asunto: 'Prueba',
      parrafos: ['Hola'],
      destinatarios: ['a@ejemplo.test'],
    };
    expect(await servicio.notificar(aviso)).toMatchObject({
      estado: 'OMITIDA',
      error: 'Aviso desactivado',
    });
    await http()
      .patch('/api/notificaciones/avisos/FECHA_LIMITE')
      .set(coordinacion.auth)
      .send({ activo: true })
      .expect(200);
    expect(await servicio.notificar(aviso)).toBeNull();
  });

  it('suma los correos adicionales del aviso sin repetirlos y rechaza los mal escritos', async () => {
    const editar = (correosAdicionales: string) =>
      http()
        .patch('/api/notificaciones/avisos/STOCK_BAJO_MINIMO')
        .set(coordinacion.auth)
        .send({ correosAdicionales });
    const malo = await editar('almacen@ejemplo.test, sin-arroba').expect(400);
    expect(malo.body.message).toContain('sin-arroba');
    await editar('Almacen@ejemplo.test; jefe@ejemplo.test').expect(200);

    const aviso = await app.get(NotificacionesService).notificar({
      clave: unico('STOCK-PRUEBA'),
      tipo: 'STOCK_BAJO_MINIMO',
      asunto: 'Prueba',
      parrafos: ['Hola'],
      destinatarios: ['almacen@ejemplo.test'],
    });
    expect(aviso?.destinatarios).toBe('almacen@ejemplo.test, jefe@ejemplo.test');
    await http()
      .patch('/api/notificaciones/avisos/NO_EXISTE')
      .set(coordinacion.auth)
      .send({ activo: false })
      .expect(404);
  });

  it('escribe al supervisor de Solgas solo si la base tiene su correo', async () => {
    const instalacion = await prisma.instalacion.create({
      data: { numero: unico('INS'), razonSocial: 'Cliente ficticio', baseId: bases.CTS },
    });
    const actividad = await prisma.actividadPrincipal.create({
      data: { codigo: unico('ACT').toUpperCase(), nombre: 'Actividad' },
    });
    const crear = () =>
      prisma.servicio.create({
        data: {
          instalacionId: instalacion.id,
          baseId: bases.CTS,
          actividadId: actividad.id,
          codigoActa: unico('ACTA'),
          fechaAsignacion: new Date('2026-12-01T00:00:00Z'),
          reprogramaciones: 2,
        },
      });
    const supervisor = (correo: string) =>
      http()
        .patch(`/api/notificaciones/supervisores/${bases.CTS}`)
        .set(coordinacion.auth)
        .send({ correo });
    const servicio = app.get(NotificacionesService);
    const aviso = (id: number) =>
      prisma.notificacion.findUnique({ where: { clave: `ESCALAMIENTO_SOLGAS:${id}` } });

    await supervisor('').expect(200);
    const sinCorreo = await crear();
    await servicio.avisarEscalamiento(sinCorreo.id, 'SUPERVISOR_SOLGAS');
    expect(await aviso(sinCorreo.id)).toBeNull();

    await supervisor('no-es-un-correo').expect(400);
    await supervisor('supervisor@solgas.test').expect(200);
    const conCorreo = await crear();
    const interno = await servicio.avisarEscalamiento(conCorreo.id, 'SUPERVISOR_SOLGAS');
    expect(interno?.cuerpo).toContain('Se avisó por correo al supervisor de Solgas');
    const externo = await aviso(conCorreo.id);
    expect(externo?.destinatarios).toBe('supervisor@solgas.test');
    expect(externo?.cuerpo).not.toContain('Acción sugerida');
    await supervisor('').expect(200);
  });
});
