import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { Rol } from '../src/generated/prisma/enums.js';
import {
  NotificacionesModule,
  NotificacionesService,
  TRANSPORTE_CORREO,
  type MensajeCorreo,
  type TransporteCorreo,
} from '../src/notificaciones/notificaciones.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { aFecha, aTexto, hoyEnLima } from '../src/tipo-cambio/tipo-cambio.module.js';
import { asegurarBases, crearUsuarioConToken, unico } from './util.js';

const HORA_MS = 3_600_000;
const DIA_MS = 86_400_000;
const sumarDias = (dia: string, n: number) => aTexto(new Date(aFecha(dia).getTime() + n * DIA_MS));
const diaLima = (fecha: Date) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(fecha);

/** Transporte simulado: nunca sale a la red. */
class TransporteSimulado implements TransporteCorreo {
  configurado = true;
  estaConfigurado = async () => this.configurado;
  fallar = false;
  enviados: MensajeCorreo[] = [];
  async enviar(mensaje: MensajeCorreo) {
    if (this.fallar) throw new Error('Conexión rechazada por el servidor SMTP');
    this.enviados.push(mensaje);
  }
}

// Los procesos recorren todos los servicios de la base de pruebas (que acumula corridas): más plazo.
describe('Notificaciones por correo (REQ-033) y reloj de 12 h (R3)', { timeout: 60_000 }, () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let servicio: NotificacionesService;
  let bases: Record<'CTN' | 'CTL' | 'CTS', number>;
  const transporte = new TransporteSimulado();
  // Dominio único por ejecución: la base de pruebas acumula usuarios de corridas anteriores.
  const dominio = `${unico('n').toLowerCase()}.test`;
  const correosDelDominio = (para: string[]) =>
    para.filter((c) => c.toLowerCase().endsWith(`@${dominio}`)).sort();

  beforeAll(async () => {
    // Igual que `crearApp()`, con el módulo de notificaciones y el transporte simulado.
    const modulo = await Test.createTestingModule({ imports: [AppModule, NotificacionesModule] })
      .overrideProvider(TRANSPORTE_CORREO)
      .useValue(transporte)
      .compile();
    app = modulo.createNestApplication();
    app.setGlobalPrefix('api');
    app.use(cookieParser());
    await app.init();
    prisma = app.get(PrismaService);
    servicio = app.get(NotificacionesService);
    bases = await asegurarBases(prisma);
    for (const [clave, tipo, valor] of [
      ['HORAS_VALORIZACION', 'NUMERO', '12'],
      ['DIAS_ALERTA_FECHA_LIMITE', 'LISTA_NUMEROS', '14,7,3,1'],
    ] as const) {
      await prisma.parametro.upsert({
        where: { clave },
        update: { valor },
        create: { clave, grupo: 'alertas', nombre: clave, tipo, valor },
      });
    }
  });

  afterAll(async () => {
    await app?.close();
  });

  beforeEach(() => {
    transporte.configurado = true;
    transporte.fallar = false;
  });

  async function crearUsuario(
    rol: Rol,
    correo: string | null,
    baseIds: number[] = [],
    activo = true,
  ) {
    return prisma.usuario.create({
      data: {
        usuario: unico(`n.${rol.toLowerCase()}`),
        nombre: `Notif ${rol}`,
        correo,
        rol,
        activo,
        claveHash: 'no-se-usa',
        bases: { create: baseIds.map((baseId) => ({ baseId })) },
      },
    });
  }

  async function crearServicio(datos: {
    baseId?: number;
    fechaLimite?: Date | null;
    culminadoEn?: Date;
    culminadoPorId?: number;
    valorizadoEn?: Date;
    estado?: 'PENDIENTE' | 'EJECUTADO';
  }) {
    const baseId = datos.baseId ?? bases.CTL;
    const instalacion = await prisma.instalacion.create({
      data: { numero: unico('INS'), razonSocial: 'Cliente ficticio', baseId },
    });
    const actividad = await prisma.actividadPrincipal.create({
      data: { codigo: unico('ACT').toUpperCase(), nombre: 'Actividad' },
    });
    return prisma.servicio.create({
      data: {
        instalacionId: instalacion.id,
        baseId,
        actividadId: actividad.id,
        codigoActa: unico('ACTA'),
        fechaAsignacion: aFecha(sumarDias(hoyEnLima(), -30)),
        fechaLimite:
          datos.fechaLimite === undefined ? aFecha(sumarDias(hoyEnLima(), 60)) : datos.fechaLimite,
        estado: datos.estado ?? 'PENDIENTE',
        culminadoEn: datos.culminadoEn,
        culminadoPorId: datos.culminadoPorId,
        valorizadoEn: datos.valorizadoEn,
      },
    });
  }

  const porClave = (clave: string) => prisma.notificacion.findUnique({ where: { clave } });

  it('sin SMTP la notificación queda OMITIDA; sin destinatarios, también', async () => {
    transporte.configurado = false;
    const enviadosAntes = transporte.enviados.length;
    const sinSmtp = await servicio.notificar({
      clave: unico('PRUEBA-OMITIDA'),
      tipo: 'PRUEBA',
      asunto: 'Prueba',
      parrafos: ['Hola'],
      destinatarios: [`alguien@${dominio}`],
    });
    expect(sinSmtp).toMatchObject({ estado: 'OMITIDA', error: 'Correo no configurado' });

    transporte.configurado = true;
    const sinDestinatarios = await servicio.notificar({
      clave: unico('PRUEBA-SIN-DEST'),
      tipo: 'PRUEBA',
      asunto: 'Prueba',
      parrafos: ['Hola'],
      destinatarios: [],
    });
    expect(sinDestinatarios).toMatchObject({ estado: 'OMITIDA', error: 'Sin destinatarios' });
    expect(transporte.enviados.length).toBe(enviadosAntes);
  });

  it('con transporte la envía (HTML y texto) y una misma clave no se repite', async () => {
    const clave = unico('PRUEBA-CLAVE');
    const datos = {
      clave,
      tipo: 'PRUEBA',
      asunto: 'Asunto <con> signos & más',
      parrafos: ['Primer párrafo', '- uno\n- dos'],
      destinatarios: [`x@${dominio}`],
    };
    const primera = await servicio.notificar(datos);
    expect(primera).toMatchObject({ estado: 'ENVIADA', intentos: 1 });
    expect(primera?.enviadoEn).toBeInstanceOf(Date);
    const correo = transporte.enviados.at(-1)!;
    expect(correo.texto).toContain('Primer párrafo');
    expect(correo.html).toContain('&lt;con&gt; signos &amp; más');
    expect(correo.html).toContain('<li>uno</li>');

    const enviados = transporte.enviados.length;
    expect(await servicio.notificar(datos)).toBeNull();
    expect(await prisma.notificacion.count({ where: { clave } })).toBe(1);
    expect(transporte.enviados.length).toBe(enviados);
  });

  it('un fallo del transporte deja ERROR y se reintenta hasta 3 intentos', async () => {
    transporte.fallar = true;
    const clave = unico('PRUEBA-ERROR');
    const fallida = await servicio.notificar({
      clave,
      tipo: 'PRUEBA',
      asunto: 'Prueba',
      parrafos: ['Hola'],
      destinatarios: [`y@${dominio}`],
    });
    expect(fallida).toMatchObject({ estado: 'ERROR', intentos: 1 });
    expect(fallida?.error).toContain('Conexión rechazada');

    await servicio.reintentarFallidas();
    expect(await porClave(clave)).toMatchObject({ estado: 'ERROR', intentos: 2 });

    transporte.fallar = false;
    await servicio.reintentarFallidas();
    expect(await porClave(clave)).toMatchObject({ estado: 'ENVIADA', intentos: 3, error: null });

    // Agotados los 3 intentos ya no se reintenta.
    transporte.fallar = true;
    const agotada = unico('PRUEBA-AGOTADA');
    await servicio.notificar({
      clave: agotada,
      tipo: 'PRUEBA',
      asunto: 'Prueba',
      parrafos: ['Hola'],
      destinatarios: [`z@${dominio}`],
    });
    await servicio.reintentarFallidas();
    await servicio.reintentarFallidas();
    expect(await porClave(agotada)).toMatchObject({ estado: 'ERROR', intentos: 3 });
    transporte.fallar = false;
    await servicio.reintentarFallidas();
    expect(await porClave(agotada)).toMatchObject({ estado: 'ERROR', intentos: 3 });
  });

  it('reloj de 12 h: marca fuera de plazo solo pasado el plazo, avisa a los correctos y no toca lo valorizado', async () => {
    await crearUsuario(Rol.ANALISTA, `analista@${dominio}`, [bases.CTL]);
    await crearUsuario(Rol.ANALISTA, `inactivo@${dominio}`, [bases.CTL], false);
    await crearUsuario(Rol.ANALISTA, `norte@${dominio}`, [bases.CTN]);
    await crearUsuario(Rol.ANALISTA, null, [bases.CTL]);
    await crearUsuario(Rol.COORDINACION, `coordinacion@${dominio}`);
    // Mismo correo que el analista (otra capitalización): no se duplica.
    await crearUsuario(Rol.COORDINACION, `ANALISTA@${dominio.toUpperCase()}`);
    await crearUsuario(Rol.SUPERVISOR, `supervisor@${dominio}`, [bases.CTL]);
    const responsable = await crearUsuario(Rol.PRACTICANTE, `responsable@${dominio}`, [bases.CTL]);

    const ahora = new Date();
    const vencido = await crearServicio({
      culminadoEn: new Date(ahora.getTime() - 13 * HORA_MS),
      culminadoPorId: responsable.id,
    });
    const enPlazo = await crearServicio({ culminadoEn: new Date(ahora.getTime() - 11 * HORA_MS) });
    const valorizado = await crearServicio({
      culminadoEn: new Date(ahora.getTime() - 20 * HORA_MS),
      valorizadoEn: new Date(ahora.getTime() - 10 * HORA_MS),
    });

    const resultado = await servicio.revisarPlazos12h(ahora);
    expect(resultado.horas).toBe(12);

    const leer = (id: number) => prisma.servicio.findUniqueOrThrow({ where: { id } });
    expect((await leer(vencido.id)).fueraDePlazo).toBe(true);
    expect((await leer(enPlazo.id)).fueraDePlazo).toBe(false);
    expect((await leer(valorizado.id)).fueraDePlazo).toBe(false);
    expect(await porClave(`VALORIZACION_12H:${valorizado.id}`)).toBeNull();
    expect(await porClave(`VALORIZACION_12H:${enPlazo.id}`)).toBeNull();

    const aviso = await porClave(`VALORIZACION_12H:${vencido.id}`);
    expect(aviso).toMatchObject({ estado: 'ENVIADA', tipo: 'VALORIZACION_12H' });
    expect(aviso?.asunto).toContain('Valorización fuera de plazo');
    expect(aviso?.cuerpo).toContain(vencido.codigoActa);
    const correo = transporte.enviados.find((m) => m.asunto === aviso?.asunto)!;
    expect(correosDelDominio(correo.para)).toEqual(
      [`analista@${dominio}`, `coordinacion@${dominio}`, `responsable@${dominio}`].sort(),
    );

    const bitacora = await prisma.bitacora.findMany({
      where: { entidad: 'Servicio', entidadId: String(vencido.id) },
    });
    expect(bitacora).toHaveLength(1);
    expect(bitacora[0]).toMatchObject({ accion: 'EDITAR', despues: { fueraDePlazo: true } });

    // Dos horas después el segundo también vence; el primero no se repite.
    await servicio.revisarPlazos12h(new Date(ahora.getTime() + 2 * HORA_MS));
    expect((await leer(enPlazo.id)).fueraDePlazo).toBe(true);
    expect(
      await prisma.notificacion.count({ where: { clave: `VALORIZACION_12H:${vencido.id}` } }),
    ).toBe(1);
    expect(
      await prisma.bitacora.count({
        where: { entidad: 'Servicio', entidadId: String(vencido.id) },
      }),
    ).toBe(1);
  });

  it('adicionales pendientes de más de 24 h: un aviso por base', async () => {
    // Un día propio de esta ejecución, para que la clave diaria por base no choque con corridas previas.
    const ahora = new Date(Date.now() + (3000 + Math.floor(Math.random() * 30000)) * DIA_MS);
    const dia = diaLima(ahora);
    const lima = await crearServicio({ baseId: bases.CTL });
    const norte = await crearServicio({ baseId: bases.CTN });
    const adicional = (
      servicioId: number,
      horas: number,
      estado: 'PENDIENTE' | 'AUTORIZADO' = 'PENDIENTE',
    ) =>
      prisma.adicional.create({
        data: {
          servicioId,
          descripcion: unico('Adicional'),
          cantidad: '1',
          montoUsd: '10.0000',
          estado,
          creadoEn: new Date(ahora.getTime() - horas * HORA_MS),
        },
      });
    const viejoLima = await adicional(lima.id, 30);
    const recienteLima = await adicional(lima.id, 2);
    const autorizadoLima = await adicional(lima.id, 50, 'AUTORIZADO');
    const viejoNorte = await adicional(norte.id, 48);

    await servicio.avisarAdicionalesPendientes(ahora);

    const avisoLima = await porClave(`ADICIONAL_PENDIENTE:${bases.CTL}:${dia}`);
    const avisoNorte = await porClave(`ADICIONAL_PENDIENTE:${bases.CTN}:${dia}`);
    expect(avisoLima?.cuerpo).toContain(viejoLima.descripcion);
    expect(avisoLima?.cuerpo).not.toContain(recienteLima.descripcion);
    expect(avisoLima?.cuerpo).not.toContain(autorizadoLima.descripcion);
    expect(avisoLima?.cuerpo).not.toContain(viejoNorte.descripcion);
    expect(avisoNorte?.cuerpo).toContain(viejoNorte.descripcion);

    // El mismo día no se repite.
    const delDia = { clave: { startsWith: 'ADICIONAL_PENDIENTE:', endsWith: `:${dia}` } };
    const antes = await prisma.notificacion.count({ where: delDia });
    const repetido = await servicio.avisarAdicionalesPendientes(ahora);
    expect(repetido.notificaciones.creadas).toBe(0);
    expect(await prisma.notificacion.count({ where: delDia })).toBe(antes);
  });

  it('fecha límite: avisa al cruzar 7 días, no repite el umbral y avisa al vencer', async () => {
    const hoy = hoyEnLima();
    const fecha = sumarDias(hoy, 7);
    const abierto = await crearServicio({ fechaLimite: aFecha(fecha) });
    const ejecutado = await crearServicio({ fechaLimite: aFecha(fecha), estado: 'EJECUTADO' });
    const claves = async (id: number) =>
      (
        await prisma.notificacion.findMany({
          where: { clave: { startsWith: `FECHA_LIMITE:${id}:` } },
          orderBy: { id: 'asc' },
        })
      ).map((n) => n.clave);

    await servicio.avisarFechasLimite(sumarDias(hoy, -10)); // faltan 17: fuera de todo umbral
    expect(await claves(abierto.id)).toEqual([]);

    await servicio.avisarFechasLimite(sumarDias(hoy, -1)); // faltan 8: umbral de 14
    expect(await claves(abierto.id)).toEqual([`FECHA_LIMITE:${abierto.id}:${fecha}:14`]);

    await servicio.avisarFechasLimite(hoy); // faltan 7: cruza el umbral de 7
    expect(await claves(abierto.id)).toEqual([
      `FECHA_LIMITE:${abierto.id}:${fecha}:14`,
      `FECHA_LIMITE:${abierto.id}:${fecha}:7`,
    ]);
    expect(await claves(ejecutado.id)).toEqual([]);

    await servicio.avisarFechasLimite(hoy);
    await servicio.avisarFechasLimite(sumarDias(hoy, 1)); // faltan 6: sigue en el umbral de 7
    expect(await claves(abierto.id)).toHaveLength(2);

    await servicio.avisarFechasLimite(sumarDias(hoy, 4)); // faltan 3
    await servicio.avisarFechasLimite(sumarDias(hoy, 8)); // venció ayer
    await servicio.avisarFechasLimite(sumarDias(hoy, 9));
    expect(await claves(abierto.id)).toEqual([
      `FECHA_LIMITE:${abierto.id}:${fecha}:14`,
      `FECHA_LIMITE:${abierto.id}:${fecha}:7`,
      `FECHA_LIMITE:${abierto.id}:${fecha}:3`,
      `FECHA_LIMITE:${abierto.id}:${fecha}:VENCIDO`,
    ]);
    const vencido = await porClave(`FECHA_LIMITE:${abierto.id}:${fecha}:VENCIDO`);
    expect(vencido?.asunto).toContain('Fecha límite vencida');
  });

  it('fecha límite: un servicio sin ella no recibe avisos hasta que el analista la registra (REQ-054)', async () => {
    const hoy = hoyEnLima();
    const sinFecha = await crearServicio({ fechaLimite: null });
    const avisos = () =>
      prisma.notificacion.count({
        where: { clave: { startsWith: `FECHA_LIMITE:${sinFecha.id}:` } },
      });

    await servicio.avisarFechasLimite(hoy);
    await servicio.avisarFechasLimite(sumarDias(hoy, 30));
    expect(await avisos()).toBe(0);

    // Al completarla, entra al semáforo como cualquier otro.
    const fecha = sumarDias(hoy, 2);
    await prisma.servicio.update({
      where: { id: sinFecha.id },
      data: { fechaLimite: aFecha(fecha) },
    });
    await servicio.avisarFechasLimite(hoy);
    expect(await avisos()).toBe(1);
  });

  it('documentos del personal: un correo por base el día que cruzan 30 o 7 días y los lunes (REQ-111)', async () => {
    // Base propia: el resto de la base de pruebas no interfiere con el conteo.
    const base = await prisma.base.create({
      data: { codigo: unico('B').slice(-8), nombre: unico('Base') },
    });
    const analista = await crearUsuarioConToken(app, prisma, 'ANALISTA', [base.id]);
    await prisma.usuario.update({
      where: { id: analista.id },
      data: { correo: `documentos@${dominio}` },
    });
    const persona = (nombres: string, datos: { sctrVence?: Date; activo?: boolean }) =>
      prisma.persona.create({
        data: { nombres, apellidos: 'Ficticio', baseId: base.id, ...datos },
      });
    await persona('Avisa', { sctrVence: aFecha('2027-02-04') });
    await persona('Lejos', { sctrVence: aFecha('2027-12-01') });
    await persona('Cesado', { sctrVence: aFecha('2027-01-01'), activo: false });
    const aviso = (dia: string) =>
      prisma.notificacion.findUnique({ where: { clave: `DOCUMENTO_PERSONAL:${base.id}:${dia}` } });

    // Martes 05/01/2027: faltan 30 días.
    await servicio.avisarDocumentosPersonal('2027-01-05');
    const primero = await aviso('2027-01-05');
    expect(primero?.destinatarios).toContain(`documentos@${dominio}`);
    expect(primero?.cuerpo).toContain('Avisa Ficticio: SCTR vence en 30 día(s)');
    expect(primero?.cuerpo).not.toContain('Lejos');
    expect(primero?.cuerpo).not.toContain('Cesado');
    // Miércoles, 29 días: no toca. Lunes: resumen de lo que sigue pendiente.
    await servicio.avisarDocumentosPersonal('2027-01-06');
    expect(await aviso('2027-01-06')).toBeNull();
    await servicio.avisarDocumentosPersonal('2027-01-11');
    expect(await aviso('2027-01-11')).not.toBeNull();
    // Antes del umbral mayor no hay nada que avisar, aunque sea lunes.
    await servicio.avisarDocumentosPersonal('2026-12-28');
    expect(await aviso('2026-12-28')).toBeNull();
    await prisma.persona.updateMany({ where: { baseId: base.id }, data: { activo: false } });
  });

  it('avisa del informe y el acta antes de vencer el plazo y al vencer (REQ-119)', async () => {
    const base = await prisma.base.create({
      data: { codigo: unico('CD').toUpperCase().slice(-10), nombre: 'Base cierre ficticia' },
    });
    const instalacion = await prisma.instalacion.create({
      data: { numero: unico('INS'), razonSocial: 'Cliente ficticio', baseId: base.id },
    });
    const actividad = await prisma.actividadPrincipal.create({
      data: { codigo: unico('ACT').toUpperCase(), nombre: 'Actividad ficticia' },
    });
    const crear = (extra: object = {}) =>
      prisma.servicio.create({
        data: {
          instalacionId: instalacion.id,
          baseId: base.id,
          actividadId: actividad.id,
          codigoActa: unico('ACTA').toUpperCase(),
          fechaAsignacion: aFecha('2027-01-04'),
          estado: 'EJECUTADO',
          // Martes 05/01/2027 a las 15:00: el plazo vence el martes 12.
          culminadoEn: new Date('2027-01-05T20:00:00.000Z'),
          ...extra,
        },
      });
    const pendiente = await crear();
    const enviado = await crear({
      controlSolgas: { create: { fechaEnvio: aFecha('2027-01-06') } },
    });
    const aviso = async (dia: string) => {
      await servicio.avisarCierreDocumentario(dia);
      return prisma.notificacion.findUnique({
        where: { clave: `CIERRE_DOCUMENTARIO:${base.id}:${dia}` },
      });
    };
    expect(await aviso('2027-01-09')).toBeNull();
    const antes = await aviso('2027-01-10');
    expect(antes?.cuerpo).toContain(pendiente.codigoActa);
    expect(antes?.cuerpo).toContain('vence en 2 día(s)');
    expect(antes?.cuerpo).not.toContain(enviado.codigoActa);
    expect((await aviso('2027-01-13'))?.cuerpo).toContain('venció el');
    expect(await aviso('2027-01-14')).toBeNull();
    await prisma.servicio.update({
      where: { id: pendiente.id },
      data: { expedienteActa: { create: {} } },
    });
    // Empezar el expediente no basta; con su PDF definitivo ya no se avisa.
    expect(await aviso('2027-01-18')).not.toBeNull();
  });

  it('los endpoints son solo para Gerencia y Coordinación', async () => {
    const analista = await crearUsuarioConToken(app, prisma, Rol.ANALISTA, [bases.CTL]);
    const gerencia = await crearUsuarioConToken(app, prisma, Rol.GERENCIA);
    const http = () => request(app.getHttpServer());

    await http().get('/api/notificaciones').set(analista.auth).expect(403);
    await http().post('/api/notificaciones/ejecutar/reintentos').set(analista.auth).expect(403);
    await http()
      .post('/api/notificaciones/prueba')
      .set(analista.auth)
      .send({ correo: `a@${dominio}` })
      .expect(403);

    const lista = await http()
      .get('/api/notificaciones?estado=ENVIADA&tipo=PRUEBA&porPagina=5')
      .set(gerencia.auth)
      .expect(200);
    expect(lista.body).toMatchObject({ pagina: 1, porPagina: 5 });
    expect(lista.body.datos.every((n: { estado: string }) => n.estado === 'ENVIADA')).toBe(true);
    await http().get('/api/notificaciones?estado=OTRO').set(gerencia.auth).expect(400);

    await http().post('/api/notificaciones/ejecutar/reintentos').set(gerencia.auth).expect(200);
    await http().post('/api/notificaciones/ejecutar/borrar-todo').set(gerencia.auth).expect(400);

    const prueba = await http()
      .post('/api/notificaciones/prueba')
      .set(gerencia.auth)
      .send({ correo: `destino@${dominio}` })
      .expect(200);
    expect(prueba.body).toMatchObject({ estado: 'ENVIADA', tipo: 'PRUEBA' });
    expect(transporte.enviados.at(-1)?.para).toEqual([`destino@${dominio}`]);
    await http()
      .post('/api/notificaciones/prueba')
      .set(gerencia.auth)
      .send({ correo: 'no-es-correo' })
      .expect(400);
  });
});
