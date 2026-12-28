import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { NotificacionesService } from '../src/notificaciones/notificaciones.service.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { aFecha, hoyEnLima } from '../src/tipo-cambio/tipo-cambio.module.js';
import { asegurarBases, crearApp, crearUsuarioConToken, unico } from './util.js';

const DIA_MS = 86_400_000;
/** Día (medianoche UTC) a `n` días de hoy en Lima. */
const diaRelativo = (n: number) => new Date(aFecha(hoyEnLima()).getTime() + n * DIA_MS);

describe('Alertas de fecha límite (semáforo)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let bases: Record<'CTN' | 'CTL' | 'CTS', number>;

  beforeAll(async () => {
    ({ app, prisma } = await crearApp());
    bases = await asegurarBases(prisma);
    await prisma.parametro.upsert({
      where: { clave: 'DIAS_ALERTA_FECHA_LIMITE' },
      update: { valor: '14,7,3,1' },
      create: {
        clave: 'DIAS_ALERTA_FECHA_LIMITE',
        grupo: 'alertas',
        nombre: 'Días de alerta',
        tipo: 'LISTA_NUMEROS',
        valor: '14,7,3,1',
      },
    });
  });

  afterAll(async () => {
    await app.close();
  });

  async function crearServicio(fechaLimite: Date | null, baseId = bases.CTL) {
    const instalacion = await prisma.instalacion.create({
      data: { numero: unico('INS'), razonSocial: 'Cliente', baseId },
    });
    const actividad = await prisma.actividadPrincipal.create({
      data: { codigo: unico('ACT').toUpperCase(), nombre: 'Actividad' },
    });
    const servicio = await prisma.servicio.create({
      data: {
        instalacionId: instalacion.id,
        baseId,
        actividadId: actividad.id,
        codigoActa: unico('ACTA'),
        fechaAsignacion: diaRelativo(-30),
        fechaLimite,
      },
    });
    return servicio.id;
  }

  it('muestra los servicios vencidos y próximos (más urgente primero) y omite los que están en verde', async () => {
    const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    const vencido = await crearServicio(diaRelativo(-4));
    const proximo = await crearServicio(diaRelativo(3));
    const enVerde = await crearServicio(diaRelativo(40));

    const respuesta = await request(app.getHttpServer())
      .get(`/api/alertas?baseId=${bases.CTL}`)
      .set(coordinacion.auth)
      .expect(200);

    const porId = new Map<number, { semaforo: { nivel: string; umbral: number | null } }>(
      respuesta.body.map((s: { id: number }) => [s.id, s]),
    );
    expect(porId.get(vencido)?.semaforo.nivel).toBe('VENCIDO');
    expect(porId.get(proximo)?.semaforo).toMatchObject({ nivel: 'ALERTA', umbral: 3 });
    expect(porId.has(enVerde)).toBe(false);

    const ids: number[] = respuesta.body.map((s: { id: number }) => s.id);
    expect(ids.indexOf(vencido)).toBeLessThan(ids.indexOf(proximo)); // vencido va antes
  });

  it('con ?todos=true también incluye los servicios en verde (NORMAL)', async () => {
    const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    const enVerde = await crearServicio(diaRelativo(45));

    const respuesta = await request(app.getHttpServer())
      .get(`/api/alertas?baseId=${bases.CTL}&todos=true`)
      .set(coordinacion.auth)
      .expect(200);

    const fila = respuesta.body.find((s: { id: number }) => s.id === enVerde);
    expect(fila?.semaforo.nivel).toBe('NORMAL');
  });

  it('un servicio sin fecha límite no genera alerta, ni siquiera con ?todos=true (REQ-054)', async () => {
    const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    const sinFecha = await crearServicio(null);

    for (const consulta of ['', '&todos=true']) {
      const respuesta = await request(app.getHttpServer())
        .get(`/api/alertas?baseId=${bases.CTL}${consulta}`)
        .set(coordinacion.auth)
        .expect(200);
      expect(respuesta.body.map((s: { id: number }) => s.id)).not.toContain(sinFecha);
    }
  });

  it('avisa sin inicio, sin evidencias y acta pendiente (REQ-120)', async () => {
    const base = await prisma.base.create({
      data: { codigo: unico('AT').toUpperCase().slice(-10), nombre: 'Base atención ficticia' },
    });
    const analista = await crearUsuarioConToken(app, prisma, 'ANALISTA', [base.id]);
    const correo = `${unico('atencion').toLowerCase()}@ejemplo.test`;
    await prisma.usuario.update({ where: { id: analista.id }, data: { correo } });
    const instalacion = await prisma.instalacion.create({
      data: { numero: unico('INS'), razonSocial: 'Cliente ficticio', baseId: base.id },
    });
    const actividad = await prisma.actividadPrincipal.create({
      data: { codigo: unico('ACT').toUpperCase(), nombre: 'Actividad ficticia' },
    });
    const crear = (extra: object) =>
      prisma.servicio.create({
        data: {
          instalacionId: instalacion.id,
          baseId: base.id,
          actividadId: actividad.id,
          codigoActa: unico('ACTA').toUpperCase(),
          fechaAsignacion: diaRelativo(-20),
          ...extra,
        },
        include: { dias: true },
      });
    const programado = (dias: number, horaInicio: string) =>
      crear({
        estado: 'PROGRAMADO',
        dias: {
          create: { numero: 1, fecha: diaRelativo(dias), horaInicio },
        },
      });
    const atrasado = await programado(-1, '08:00');
    const manana = await programado(1, '08:00');
    const ayer = new Date(Date.now() - 86_400_000);
    const sinNada = await crear({ estado: 'EJECUTADO', culminadoEn: ayer });
    const grupo = { descripcion: 'Placa', modo: 'FOTO', fotosMinimas: 1, obligatorio: true };
    const incompleto = await crear({
      estado: 'EJECUTADO',
      culminadoEn: ayer,
      expedienteActa: { create: { grupos: { create: [grupo] } } },
    });
    const enviado = await crear({
      estado: 'EJECUTADO',
      culminadoEn: ayer,
      controlSolgas: { create: { fechaEnvio: ayer } },
    });

    const leer = async (usuario = analista) =>
      (
        await request(app.getHttpServer())
          .get(`/api/alertas/atencion?baseId=${base.id}`)
          .set(usuario.auth)
          .expect(200)
      ).body as { tipo: string; detalle: string; servicio: { id: number } }[];
    const alertas = await leer();
    const ids = (tipo: string) =>
      alertas
        .filter((a) => a.tipo === tipo)
        .map((a) => a.servicio.id)
        .sort((a, b) => a - b);
    expect(ids('SIN_INICIO')).toEqual([atrasado.id]);
    expect(ids('SIN_EVIDENCIAS')).toEqual([sinNada.id, incompleto.id]);
    expect(ids('ACTA_PENDIENTE')).toEqual([sinNada.id, incompleto.id]);
    expect(JSON.stringify(alertas)).not.toContain(manana.codigoActa);
    expect(JSON.stringify(alertas)).not.toContain(enviado.codigoActa);
    const ajeno = await crearUsuarioConToken(app, prisma, 'ANALISTA', [bases.CTL]);
    expect(await leer(ajeno)).toEqual([]);

    // Correos: el sin inicio, el mismo día; las evidencias, al día siguiente. Uno solo de cada uno.
    const notificaciones = app.get(NotificacionesService);
    const dia = atrasado.dias[0]!;
    const diaDeAyer = dia.fecha.toISOString().slice(0, 10);
    const alas9 = new Date(`${diaDeAyer}T09:00:00-05:00`);
    await notificaciones.avisarSinInicio(new Date(`${diaDeAyer}T08:10:00-05:00`));
    const avisos = (clave: string) =>
      prisma.notificacion.findMany({ where: { clave: { startsWith: clave } } });
    expect(await avisos(`SIN_INICIO:${dia.id}:`)).toHaveLength(0);
    await notificaciones.avisarSinInicio(alas9);
    await notificaciones.avisarSinInicio(alas9);
    const [aviso, ...repetidos] = await avisos(`SIN_INICIO:${dia.id}:`);
    expect(aviso?.destinatarios).toContain(correo);
    expect(repetidos).toHaveLength(0);
    await notificaciones.avisarSinEvidencias();
    expect((await avisos(`SIN_EVIDENCIAS:${sinNada.id}`))[0]?.cuerpo).toContain('ninguna foto');
    expect(await avisos(`SIN_EVIDENCIAS:${enviado.id}`)).toHaveLength(0);
  });

  it('filtra por lote de importación para el panel de inicio (REQ-042)', async () => {
    const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    const lote = await prisma.loteImportacion.create({
      data: {
        codigo: unico('L').slice(0, 20),
        archivoNombre: 'asignados-ficticio.xlsx',
        archivoSha256: '0'.repeat(64),
        usuarioId: coordinacion.id,
        filas: 0,
        nuevos: 0,
        actualizados: 0,
        omitidos: 0,
        conError: 0,
        detalle: {},
      },
    });
    const delLote = await crearServicio(diaRelativo(-1));
    await prisma.servicio.update({ where: { id: delLote }, data: { loteId: lote.id } });
    const sinLote = await crearServicio(diaRelativo(-1));

    const respuesta = await request(app.getHttpServer())
      .get(`/api/alertas?loteId=${lote.id}`)
      .set(coordinacion.auth)
      .expect(200);
    const ids = respuesta.body.map((s: { id: number }) => s.id);
    expect(ids).toEqual([delLote]);
    expect(ids).not.toContain(sinLote);
  });

  it('documentos del personal: vencidos y por vencer, solo de las bases del usuario (REQ-111)', async () => {
    const analista = await crearUsuarioConToken(app, prisma, 'ANALISTA', [bases.CTS]);
    const crear = (baseId: number, dias: number) =>
      prisma.persona.create({
        data: {
          nombres: unico('Per'),
          apellidos: 'Ficticio',
          baseId,
          sctrVence: diaRelativo(dias),
          examenMedicoVence: diaRelativo(400),
        },
      });
    const vencida = await crear(bases.CTS, -2);
    const proxima = await crear(bases.CTS, 20);
    const lejana = await crear(bases.CTS, 60);
    const otraBase = await crear(bases.CTN, -2);

    const { body } = await request(app.getHttpServer())
      .get('/api/alertas/documentos')
      .set(analista.auth)
      .expect(200);
    const ids = body.map((p: { id: number }) => p.id);
    expect(ids.indexOf(vencida.id)).toBeLessThan(ids.indexOf(proxima.id));
    expect(ids).toEqual(expect.arrayContaining([vencida.id, proxima.id]));
    expect(ids).not.toContain(lejana.id);
    expect(ids).not.toContain(otraBase.id);
    expect(body.find((p: { id: number }) => p.id === vencida.id).documentos).toMatchObject([
      { campo: 'sctrVence', nombre: 'SCTR', nivel: 'VENCIDO', dias: -2 },
    ]);
  });

  it('respeta las bases del usuario', async () => {
    const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    const analistaLima = await crearUsuarioConToken(app, prisma, 'ANALISTA', [bases.CTL]);
    const servicioSur = await crearServicio(diaRelativo(2), bases.CTS);

    // Coordinación (global) sí lo ve.
    const global = await request(app.getHttpServer())
      .get(`/api/alertas?baseId=${bases.CTS}`)
      .set(coordinacion.auth)
      .expect(200);
    expect(global.body.map((s: { id: number }) => s.id)).toContain(servicioSur);

    // El analista de Lima no ve la base Sur.
    const lima = await request(app.getHttpServer())
      .get('/api/alertas')
      .set(analistaLima.auth)
      .expect(200);
    expect(lima.body.map((s: { id: number }) => s.id)).not.toContain(servicioSur);
  });
});
