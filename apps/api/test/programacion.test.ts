import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { asegurarBases, crearApp, crearUsuarioConToken, unico } from './util.js';

describe('Programación (asignación a cuadrilla y día)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let bases: Record<'CTN' | 'CTL' | 'CTS', number>;

  beforeAll(async () => {
    ({ app, prisma } = await crearApp());
    bases = await asegurarBases(prisma);
    for (const [clave, grupo, nombre, tipo, valor] of [
      ['CAPACIDAD_CUADRILLA_DIA', 'programacion', 'Capacidad', 'NUMERO', '2'],
      ['HORA_INICIO_CONTRACTUAL', 'programacion', 'Inicio', 'TEXTO', '07:00'],
      ['HORA_FIN_CONTRACTUAL', 'programacion', 'Fin', 'TEXTO', '18:00'],
    ] as const) {
      await prisma.parametro.upsert({
        where: { clave },
        update: { valor },
        create: { clave, grupo, nombre, tipo, valor },
      });
    }
  });

  afterAll(async () => {
    await app.close();
  });

  /** Crea un servicio; `prevalorizado` fija montoPreliminar para pasar la regla R1. */
  async function crearServicio(opciones: { baseId?: number; prevalorizado?: boolean } = {}) {
    const baseId = opciones.baseId ?? bases.CTL;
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
        codigoActa: unico('ACTA').toUpperCase(),
        fechaAsignacion: new Date('2026-11-01T00:00:00.000Z'),
        fechaLimite: new Date('2026-12-31T00:00:00.000Z'),
        ...(opciones.prevalorizado ? { montoPreliminar: 100 } : {}),
      },
    });
    return servicio.id;
  }

  async function crearCuadrilla(baseId = bases.CTL) {
    const cuadrilla = await prisma.cuadrilla.create({
      data: { codigo: unico('CU').toUpperCase(), baseId },
    });
    return cuadrilla.id;
  }

  it('no deja programar un servicio sin prevalorización (regla R1)', async () => {
    const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    const servicioId = await crearServicio({ prevalorizado: false });
    const cuadrillaId = await crearCuadrilla();

    await request(app.getHttpServer())
      .post(`/api/servicios/${servicioId}/programar`)
      .set(coordinacion.auth)
      .send({ cuadrillaId, fechaProgramada: '2026-12-02' })
      .expect(409);
  });

  it('programa, marca la hora fuera de contrato como coordinada y avisa al superar la capacidad', async () => {
    const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    const cuadrillaId = await crearCuadrilla();
    const fecha = '2026-12-03';

    // Llena la capacidad diaria (2) de la cuadrilla.
    for (let i = 0; i < 2; i++) {
      const previo = await crearServicio({ prevalorizado: true });
      await request(app.getHttpServer())
        .post(`/api/servicios/${previo}/programar`)
        .set(coordinacion.auth)
        .send({ cuadrillaId, fechaProgramada: fecha, horaProgramada: '08:00' })
        .expect(201);
    }

    const servicioId = await crearServicio({ prevalorizado: true });
    const respuesta = await request(app.getHttpServer())
      .post(`/api/servicios/${servicioId}/programar`)
      .set(coordinacion.auth)
      .send({ cuadrillaId, fechaProgramada: fecha, horaProgramada: '20:00' })
      .expect(201);

    expect(respuesta.body.servicio.estado).toBe('PROGRAMADO');
    expect(respuesta.body.servicio.coordinadoConCliente).toBe(true); // 20:00 fuera de 07:00–18:00
    expect(respuesta.body.advertencias.length).toBeGreaterThanOrEqual(2);
  });

  it('programa con prioridad Baja, Media o Alta y rechaza cualquier otro valor (REQ-055)', async () => {
    const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    const cuadrillaId = await crearCuadrilla();
    const programar = (id: number, prioridad: unknown) =>
      request(app.getHttpServer())
        .post(`/api/servicios/${id}/programar`)
        .set(coordinacion.auth)
        .send({ cuadrillaId, fechaProgramada: '2026-12-09', horaProgramada: '10:00', prioridad });

    const conPrioridad = await crearServicio({ prevalorizado: true });
    const respuesta = await programar(conPrioridad, 'ALTA').expect(201);
    expect(respuesta.body.servicio.prioridad).toBe('ALTA');

    // Sin prioridad sigue siendo válido.
    const sinPrioridad = await crearServicio({ prevalorizado: true });
    const vacia = await programar(sinPrioridad, null).expect(201);
    expect(vacia.body.servicio.prioridad).toBeNull();

    // Los números de antes y cualquier otro texto se rechazan.
    const invalido = await crearServicio({ prevalorizado: true });
    for (const valor of [1, '1', 'alta', 'URGENTE']) {
      const error = await programar(invalido, valor).expect(400);
      expect(JSON.stringify(error.body)).toContain('Baja, Media o Alta');
    }
    const intacto = await prisma.servicio.findUniqueOrThrow({ where: { id: invalido } });
    expect(intacto.estado).toBe('PENDIENTE');
    expect(intacto.prioridad).toBeNull();
  });

  it('a igual hora, la agenda pone primero la prioridad Alta y al final los sin prioridad', async () => {
    const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    const cuadrillaId = await crearCuadrilla();
    const fecha = '2026-12-10';
    const ids: Record<string, number> = {};
    for (const prioridad of ['BAJA', null, 'ALTA', 'MEDIA'] as const) {
      const id = await crearServicio({ prevalorizado: true });
      await request(app.getHttpServer())
        .post(`/api/servicios/${id}/programar`)
        .set(coordinacion.auth)
        .send({ cuadrillaId, fechaProgramada: fecha, horaProgramada: '08:00', prioridad })
        .expect(201);
      ids[prioridad ?? 'SIN'] = id;
    }

    const agenda = await request(app.getHttpServer())
      .get(`/api/programacion?desde=${fecha}&hasta=${fecha}&cuadrillaId=${cuadrillaId}`)
      .set(coordinacion.auth)
      .expect(200);
    expect(agenda.body.map((s: { id: number }) => s.id)).toEqual([
      ids.ALTA,
      ids.MEDIA,
      ids.BAJA,
      ids.SIN,
    ]);
  });

  it('quita la programación de un servicio programado, pero no de uno iniciado o ejecutado', async () => {
    const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    const cuadrillaId = await crearCuadrilla();
    const programar = async () => {
      const id = await crearServicio({ prevalorizado: true });
      await request(app.getHttpServer())
        .post(`/api/servicios/${id}/programar`)
        .set(coordinacion.auth)
        .send({ cuadrillaId, fechaProgramada: '2026-12-04', horaProgramada: '09:00' })
        .expect(201);
      return id;
    };
    const desprogramar = (id: number) =>
      request(app.getHttpServer())
        .post(`/api/servicios/${id}/desprogramar`)
        .set(coordinacion.auth)
        .send({ motivo: 'Cambio de prioridad' });

    const libre = await programar();
    await desprogramar(libre).expect(201);
    const quitado = await prisma.servicio.findUniqueOrThrow({ where: { id: libre } });
    expect(quitado.estado).toBe('PENDIENTE');
    expect(quitado.cuadrillaId).toBeNull();

    const iniciado = await programar();
    await prisma.servicio.update({ where: { id: iniciado }, data: { inicioReal: new Date() } });
    await desprogramar(iniciado).expect(409);

    const ejecutado = await programar();
    await prisma.servicio.update({ where: { id: ejecutado }, data: { estado: 'EJECUTADO' } });
    await desprogramar(ejecutado).expect(409);
  });

  it('la agenda lista los servicios programados del rango y respeta la base', async () => {
    const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    const analistaLima = await crearUsuarioConToken(app, prisma, 'ANALISTA', [bases.CTL]);
    const cuadrillaSur = await crearCuadrilla(bases.CTS);
    const servicioSur = await crearServicio({
      baseId: bases.CTS,
      prevalorizado: true,
    });
    await request(app.getHttpServer())
      .post(`/api/servicios/${servicioSur}/programar`)
      .set(coordinacion.auth)
      .send({ cuadrillaId: cuadrillaSur, fechaProgramada: '2026-12-05', horaProgramada: '09:00' })
      .expect(201);

    // Coordinación (global) ve el servicio del Sur en la agenda.
    const agendaGlobal = await request(app.getHttpServer())
      .get('/api/programacion?desde=2026-12-05&hasta=2026-12-05&baseId=' + bases.CTS)
      .set(coordinacion.auth)
      .expect(200);
    expect(agendaGlobal.body.map((s: { id: number }) => s.id)).toContain(servicioSur);

    // El analista de Lima no ve la base Sur.
    const agendaLima = await request(app.getHttpServer())
      .get('/api/programacion?desde=2026-12-05&hasta=2026-12-05')
      .set(analistaLima.auth)
      .expect(200);
    expect(agendaLima.body.map((s: { id: number }) => s.id)).not.toContain(servicioSur);
  });

  it('la agenda devuelve la ejecución real (inicio y culminación) para el Gantt proyectado vs. real', async () => {
    const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    const cuadrillaId = await crearCuadrilla();
    const ejecutado = await crearServicio({ prevalorizado: true });
    const sinIniciar = await crearServicio({ prevalorizado: true });
    for (const id of [ejecutado, sinIniciar]) {
      await request(app.getHttpServer())
        .post(`/api/servicios/${id}/programar`)
        .set(coordinacion.auth)
        .send({ cuadrillaId, fechaProgramada: '2026-12-07', horaProgramada: '09:00' })
        .expect(201);
    }
    const inicio = new Date('2026-12-07T14:00:00.000Z');
    const fin = new Date('2026-12-08T16:30:00.000Z');
    await prisma.servicio.update({
      where: { id: ejecutado },
      data: { inicioReal: inicio, culminadoEn: fin },
    });

    const agenda = await request(app.getHttpServer())
      .get(`/api/programacion?desde=2026-12-07&hasta=2026-12-07&cuadrillaId=${cuadrillaId}`)
      .set(coordinacion.auth)
      .expect(200);
    const porId = new Map(
      (agenda.body as { id: number; inicioReal: string | null; culminadoEn: string | null }[]).map(
        (s) => [s.id, s],
      ),
    );
    expect(porId.get(ejecutado)).toMatchObject({
      inicioReal: inicio.toISOString(),
      culminadoEn: fin.toISOString(),
    });
    expect(porId.get(sinIniciar)).toMatchObject({ inicioReal: null, culminadoEn: null });
  });

  it('respeta el permiso de base al programar', async () => {
    const analistaLima = await crearUsuarioConToken(app, prisma, 'ANALISTA', [bases.CTL]);
    const servicioSur = await crearServicio({
      baseId: bases.CTS,
      prevalorizado: true,
    });
    const cuadrillaSur = await crearCuadrilla(bases.CTS);
    await request(app.getHttpServer())
      .post(`/api/servicios/${servicioSur}/programar`)
      .set(analistaLima.auth)
      .send({ cuadrillaId: cuadrillaSur, fechaProgramada: '2026-12-06' })
      .expect(403);
  });
});
