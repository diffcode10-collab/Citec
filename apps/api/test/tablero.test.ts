import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { mesDe, sumarMeses } from '@citec/shared';
import { aFecha, hoyEnLima } from '../src/tipo-cambio/tipo-cambio.module.js';
import { EstadoServicio } from '../src/generated/prisma/enums.js';
import { asegurarBases, crearApp, crearUsuarioConToken, unico } from './util.js';

const DIA_MS = 86_400_000;
const diaRelativo = (n: number) => new Date(aFecha(hoyEnLima()).getTime() + n * DIA_MS);

describe('Tablero de inicio (indicadores del día)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let bases: Record<'CTN' | 'CTL' | 'CTS', number>;
  // Base propia y nueva por corrida: la BD de pruebas persiste y el tablero cuenta por base,
  // así que necesitamos aislamiento para afirmar conteos exactos.
  let baseAislada: number;

  beforeAll(async () => {
    ({ app, prisma } = await crearApp());
    bases = await asegurarBases(prisma);
    const codigo = `T${Date.now().toString(36)}`.toUpperCase().slice(0, 10);
    baseAislada = (await prisma.base.create({ data: { codigo, nombre: 'Tablero prueba' } })).id;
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
    await prisma.parametro.upsert({
      where: { clave: 'TOLERANCIA' },
      update: { valor: '10' },
      create: {
        clave: 'TOLERANCIA',
        grupo: 'calculo',
        nombre: 'Tolerancia entre preliminar y final (%)',
        tipo: 'PORCENTAJE',
        valor: '10',
      },
    });
  });

  afterAll(async () => {
    await app.close();
  });

  async function crearServicio(opciones: {
    baseId: number;
    estado?: EstadoServicio;
    fechaLimite?: Date | null;
    fechaProgramada?: Date | null;
    fechaAsignacion?: Date;
    montoPreliminar?: string;
    montoPresentado?: string;
  }) {
    const instalacion = await prisma.instalacion.create({
      data: { numero: unico('INS'), razonSocial: 'Cliente', baseId: opciones.baseId },
    });
    const actividad = await prisma.actividadPrincipal.create({
      data: { codigo: unico('ACT').toUpperCase(), nombre: 'Actividad' },
    });
    return prisma.servicio.create({
      data: {
        instalacionId: instalacion.id,
        baseId: opciones.baseId,
        actividadId: actividad.id,
        codigoActa: unico('ACTA'),
        estado: opciones.estado ?? 'PENDIENTE',
        fechaAsignacion: opciones.fechaAsignacion ?? diaRelativo(-30),
        montoPreliminar: opciones.montoPreliminar ?? null,
        montoPresentado: opciones.montoPresentado ?? null,
        fechaLimite: opciones.fechaLimite === undefined ? diaRelativo(40) : opciones.fechaLimite,
        fechaProgramada: opciones.fechaProgramada ?? null,
      },
    });
  }

  it('cuenta los servicios por estado, los programados de hoy y las alertas de la base', async () => {
    const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    const base = baseAislada; // base nueva por corrida para aislar los conteos
    await crearServicio({ baseId: base, estado: 'PROGRAMADO', fechaProgramada: diaRelativo(0) });
    await crearServicio({ baseId: base, estado: 'PENDIENTE', fechaLimite: diaRelativo(-2) }); // vencido
    await crearServicio({ baseId: base, estado: 'PENDIENTE', fechaLimite: diaRelativo(3) }); // por vencer
    await crearServicio({ baseId: base, estado: 'EJECUTADO' }); // no cuenta como alerta
    // Sin fecha límite (REQ-054): no es vencido ni por vencer; se cuenta aparte.
    await crearServicio({ baseId: base, estado: 'REPROGRAMADO', fechaLimite: null });
    // Del día: ejecutado hoy (cuenta en el día, ya no por ejecutar) y cancelado (no cuenta).
    await crearServicio({ baseId: base, estado: 'EJECUTADO', fechaProgramada: diaRelativo(0) });
    await crearServicio({ baseId: base, estado: 'CANCELADO', fechaProgramada: diaRelativo(0) });
    // Programado para mañana: no es del día.
    await crearServicio({ baseId: base, estado: 'PROGRAMADO', fechaProgramada: diaRelativo(1) });

    const respuesta = await request(app.getHttpServer())
      .get(`/api/tablero?baseId=${base}`)
      .set(coordinacion.auth)
      .expect(200);

    const { porEstado, serviciosHoy, programadosHoy, alertas, total } = respuesta.body;
    expect(porEstado.PROGRAMADO).toBe(2);
    expect(porEstado.PENDIENTE).toBe(2);
    expect(porEstado.EJECUTADO).toBe(2);
    expect(porEstado.CANCELADO).toBe(1);
    expect(porEstado.REPROGRAMADO).toBe(1);
    expect(total).toBe(8);
    expect(serviciosHoy).toBe(2);
    expect(programadosHoy).toBe(1);
    expect(alertas).toEqual({ vencidos: 1, porVencer: 1, sinFechaLimite: 1 });
  });

  it('filtra por mes de asignación, resume la producción por base y arma la tendencia', async () => {
    const gerencia = await crearUsuarioConToken(app, prisma, 'GERENCIA');
    const codigo = `M${Date.now().toString(36)}`.toUpperCase().slice(0, 10);
    const base = (await prisma.base.create({ data: { codigo, nombre: 'Mes prueba' } })).id;
    const mes = mesDe(hoyEnLima());
    const anterior = sumarMeses(mes, -1);
    const enMes = aFecha(`${mes}-01`);
    const enAnterior = aFecha(`${anterior}-15`);

    // Del mes: dos ejecutados (uno valorizado), un pendiente y un cancelado que no cuenta.
    await crearServicio({
      baseId: base,
      estado: 'EJECUTADO',
      fechaAsignacion: enMes,
      montoPreliminar: '100',
      montoPresentado: '110',
    });
    await crearServicio({
      baseId: base,
      estado: 'EJECUTADO',
      fechaAsignacion: enMes,
      montoPreliminar: '50',
    });
    await crearServicio({ baseId: base, estado: 'PENDIENTE', fechaAsignacion: enMes });
    await crearServicio({
      baseId: base,
      estado: 'CANCELADO',
      fechaAsignacion: enMes,
      montoPreliminar: '999',
      montoPresentado: '999',
    });
    // Del mes anterior: un ejecutado valorizado y un pendiente ya vencido.
    await crearServicio({
      baseId: base,
      estado: 'EJECUTADO',
      fechaAsignacion: enAnterior,
      montoPreliminar: '70',
      montoPresentado: '70',
    });
    await crearServicio({
      baseId: base,
      estado: 'PENDIENTE',
      fechaAsignacion: enAnterior,
      fechaLimite: diaRelativo(-2),
    });

    const delMes = await request(app.getHttpServer())
      .get(`/api/tablero?baseId=${base}&mes=${mes}`)
      .set(gerencia.auth)
      .expect(200);
    expect(delMes.body.mes).toBe(mes);
    expect(delMes.body.total).toBe(4);
    expect(delMes.body.pendientes).toBe(1);
    expect(delMes.body.porEstado.EJECUTADO).toBe(2);
    // Las alertas no se filtran por mes: el vencido del mes anterior sigue a la vista.
    expect(delMes.body.alertas.vencidos).toBe(1);
    expect(delMes.body.toleranciaPorcentaje).toBe('10');

    const esperado = {
      servicios: 3,
      ejecutados: 2,
      valorizados: 1,
      prevalorizadoUsd: '150.00',
      valorizadoUsd: '110.00',
      diferenciaPorcentaje: '10.00',
    };
    expect(delMes.body.produccion.total).toEqual(esperado);
    expect(delMes.body.produccion.porBase).toEqual([
      { base: { id: base, codigo, nombre: 'Mes prueba' }, ...esperado },
    ]);

    const tendencia = delMes.body.tendencia as Array<Record<string, string>>;
    expect(tendencia).toHaveLength(6);
    expect(tendencia.at(-1)).toEqual({
      mes,
      prevalorizadoUsd: '150.00',
      valorizadoUsd: '110.00',
    });
    expect(tendencia.at(-2)).toEqual({
      mes: anterior,
      prevalorizadoUsd: '70.00',
      valorizadoUsd: '70.00',
    });

    // Sin mes: todo el histórico.
    const historico = await request(app.getHttpServer())
      .get(`/api/tablero?baseId=${base}`)
      .set(gerencia.auth)
      .expect(200);
    expect(historico.body.mes).toBeNull();
    expect(historico.body.total).toBe(6);
    expect(historico.body.produccion.total.ejecutados).toBe(3);
  });

  it('rechaza un mes con formato inválido', async () => {
    const gerencia = await crearUsuarioConToken(app, prisma, 'GERENCIA');
    await request(app.getHttpServer())
      .get('/api/tablero?mes=2026-13')
      .set(gerencia.auth)
      .expect(400);
  });

  it('un analista solo ve los indicadores de su base y no puede pedir otra', async () => {
    const analistaLima = await crearUsuarioConToken(app, prisma, 'ANALISTA', [bases.CTL]);

    const propio = await request(app.getHttpServer())
      .get('/api/tablero')
      .set(analistaLima.auth)
      .expect(200);
    expect(propio.body.bases.map((b: { id: number }) => b.id)).toEqual([bases.CTL]);
    // La comparativa por base solo trae su base.
    expect(propio.body.produccion.porBase.map((p: { base: { id: number } }) => p.base.id)).toEqual([
      bases.CTL,
    ]);

    await request(app.getHttpServer())
      .get(`/api/tablero?baseId=${bases.CTS}`)
      .set(analistaLima.auth)
      .expect(403);
  });
});
