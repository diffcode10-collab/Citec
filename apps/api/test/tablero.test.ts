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

describe('Tablero de inicio (REQ-042 a REQ-046)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let bases: Record<'CTN' | 'CTL' | 'CTS', number>;
  let autorLotes: number;

  beforeAll(async () => {
    ({ app, prisma } = await crearApp());
    bases = await asegurarBases(prisma);
    autorLotes = (await crearUsuarioConToken(app, prisma, 'COORDINACION')).id;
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

  /** Base nueva por prueba: la BD de pruebas persiste y el tablero cuenta por base. */
  async function crearBase(nombre: string) {
    const codigo = `T${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`
      .toUpperCase()
      .slice(0, 10);
    return prisma.base.create({ data: { codigo, nombre } });
  }

  async function crearLote() {
    return prisma.loteImportacion.create({
      data: {
        codigo: unico('L').slice(0, 20),
        archivoNombre: 'asignados-ficticio.xlsx',
        archivoSha256: unico('sha').padEnd(64, '0').slice(0, 64),
        usuarioId: autorLotes,
        filas: 0,
        nuevos: 0,
        actualizados: 0,
        omitidos: 0,
        conError: 0,
        detalle: {},
      },
    });
  }

  async function crearServicio(opciones: {
    baseId: number;
    loteId?: number | null;
    estado?: EstadoServicio;
    fechaLimite?: Date | null;
    fechaProgramada?: Date | null;
    fechaAsignacion?: Date;
    culminadoEn?: Date | null;
    montoPreliminar?: string;
    montoFinal?: string;
    actividadId?: number;
  }) {
    const instalacion = await prisma.instalacion.create({
      data: { numero: unico('INS'), razonSocial: 'Cliente ficticio', baseId: opciones.baseId },
    });
    const actividadId =
      opciones.actividadId ??
      (
        await prisma.actividadPrincipal.create({
          data: { codigo: unico('ACT').toUpperCase(), nombre: 'Actividad' },
        })
      ).id;
    return prisma.servicio.create({
      data: {
        instalacionId: instalacion.id,
        baseId: opciones.baseId,
        actividadId,
        loteId: opciones.loteId ?? null,
        codigoActa: unico('ACTA'),
        estado: opciones.estado ?? 'PENDIENTE',
        fechaAsignacion: opciones.fechaAsignacion ?? diaRelativo(-30),
        montoPreliminar: opciones.montoPreliminar ?? null,
        montoFinal: opciones.montoFinal ?? null,
        fechaLimite: opciones.fechaLimite === undefined ? diaRelativo(40) : opciones.fechaLimite,
        fechaProgramada: opciones.fechaProgramada ?? null,
        culminadoEn: opciones.culminadoEn ?? null,
      },
    });
  }

  /** Días del servicio (REQ-057) con sus horas y, si se indican, horas-hombre (REQ-058). */
  async function crearDias(
    servicioId: number,
    dias: Array<{
      estado?: 'PROGRAMADO' | 'EN_CURSO' | 'EJECUTADO' | 'REPROGRAMADO' | 'ANULADO';
      estimadas: string;
      ejecutadas?: string;
      horasHombre?: Array<{ horas: string; anulado?: boolean }>;
    }>,
  ) {
    for (const [i, datos] of dias.entries()) {
      const dia = await prisma.servicioDia.create({
        data: {
          servicioId,
          numero: i + 1,
          fecha: diaRelativo(-10 + i),
          horaInicio: '08:00',
          horaFin: '16:00',
          horasEstimadas: datos.estimadas,
          estado: datos.estado ?? 'EJECUTADO',
          horasEjecutadas: datos.ejecutadas ?? null,
          anuladoEn: datos.estado === 'ANULADO' ? new Date() : null,
        },
      });
      for (const gasto of datos.horasHombre ?? []) {
        await prisma.gastoDia.create({
          data: {
            servicioDiaId: dia.id,
            tipo: 'HORAS_HOMBRE',
            seccion: 'MANO_OBRA',
            descripcion: 'Técnico ficticio',
            unidad: 'h',
            cantidad: gasto.horas,
            costoUnitario: '10',
            anuladoEn: gasto.anulado ? new Date() : null,
          },
        });
      }
    }
  }

  it('cuenta las cinco tarjetas del día y su lista trae los mismos servicios', async () => {
    const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    const base = (await crearBase('Tarjetas prueba')).id;
    const programadoHoy = await crearServicio({
      baseId: base,
      estado: 'PROGRAMADO',
      fechaProgramada: diaRelativo(0),
    });
    const vencido = await crearServicio({ baseId: base, fechaLimite: diaRelativo(-2) });
    const venceHoy = await crearServicio({
      baseId: base,
      estado: 'OBSERVADO',
      fechaLimite: diaRelativo(0),
    });
    await crearServicio({ baseId: base, fechaLimite: diaRelativo(3) }); // solo pendiente
    // Sin fecha límite (REQ-054): no es vencido ni «vence hoy»; se informa aparte.
    await crearServicio({ baseId: base, estado: 'REPROGRAMADO', fechaLimite: null });
    const ejecutadoHoy = await crearServicio({
      baseId: base,
      estado: 'EJECUTADO',
      fechaProgramada: diaRelativo(0),
      fechaLimite: diaRelativo(-5), // ejecutado: ya no está vencido
      culminadoEn: new Date(),
    });
    await crearServicio({
      baseId: base,
      estado: 'EJECUTADO',
      culminadoEn: new Date(Date.now() - 3 * DIA_MS),
    });
    await crearServicio({ baseId: base, estado: 'CANCELADO', fechaProgramada: diaRelativo(0) });
    await crearServicio({ baseId: base, estado: 'PROGRAMADO', fechaProgramada: diaRelativo(1) });

    const respuesta = await request(app.getHttpServer())
      .get(`/api/tablero?baseId=${base}`)
      .set(coordinacion.auth)
      .expect(200);
    expect(respuesta.body.tarjetas).toEqual({
      PENDIENTES: 2,
      PROGRAMADOS_HOY: 1,
      VENCEN_HOY: 1,
      VENCIDOS: 1,
      EJECUTADOS_HOY: 1,
    });
    expect(respuesta.body.abiertosSinFechaLimite).toBe(1);
    expect(respuesta.body.total).toBe(9);
    expect(respuesta.body.porEstado).toMatchObject({ PENDIENTE: 2, EJECUTADO: 2, CANCELADO: 1 });
    // Ya no existen los indicadores anteriores.
    expect(respuesta.body).not.toHaveProperty('serviciosHoy');

    const lista = async (tarjeta: string) =>
      (
        await request(app.getHttpServer())
          .get(`/api/tablero/tarjetas/${tarjeta}?baseId=${base}`)
          .set(coordinacion.auth)
          .expect(200)
      ).body;

    const vencidos = await lista('VENCIDOS');
    expect(vencidos.total).toBe(1);
    expect(vencidos.servicios).toEqual([
      expect.objectContaining({
        id: vencido.id,
        codigoActa: vencido.codigoActa,
        estado: 'PENDIENTE',
        instalacion: expect.objectContaining({ razonSocial: 'Cliente ficticio' }),
        base: expect.objectContaining({ id: base }),
        actividad: expect.objectContaining({ nombre: 'Actividad' }),
      }),
    ]);
    expect((await lista('VENCEN_HOY')).servicios.map((s: { id: number }) => s.id)).toEqual([
      venceHoy.id,
    ]);
    expect((await lista('PROGRAMADOS_HOY')).servicios.map((s: { id: number }) => s.id)).toEqual([
      programadoHoy.id,
    ]);
    expect((await lista('EJECUTADOS_HOY')).servicios.map((s: { id: number }) => s.id)).toEqual([
      ejecutadoHoy.id,
    ]);
    expect((await lista('PENDIENTES')).total).toBe(2);

    await request(app.getHttpServer())
      .get(`/api/tablero/tarjetas/SERVICIOS_HOY?baseId=${base}`)
      .set(coordinacion.auth)
      .expect(400);
  });

  it('filtra todo el panel por lote: tarjetas, listas, indicadores y comparativa', async () => {
    const gerencia = await crearUsuarioConToken(app, prisma, 'GERENCIA');
    const base = await crearBase('Lote prueba');
    const lote = await crearLote();
    const otroLote = await crearLote();

    // Del lote: un ejecutado con FINAL, un ejecutado solo prevalorizado, un pendiente vencido y
    // un cancelado que no cuenta.
    await crearServicio({
      baseId: base.id,
      loteId: lote.id,
      estado: 'EJECUTADO',
      montoPreliminar: '100',
      montoFinal: '110',
    });
    await crearServicio({
      baseId: base.id,
      loteId: lote.id,
      estado: 'EJECUTADO',
      montoPreliminar: '50',
    });
    const vencidoDelLote = await crearServicio({
      baseId: base.id,
      loteId: lote.id,
      fechaLimite: diaRelativo(-1),
    });
    await crearServicio({
      baseId: base.id,
      loteId: lote.id,
      estado: 'CANCELADO',
      montoPreliminar: '999',
      montoFinal: '999',
    });
    // De otro lote y registrado a mano: fuera del filtro.
    await crearServicio({ baseId: base.id, loteId: otroLote.id, fechaLimite: diaRelativo(-1) });
    await crearServicio({
      baseId: base.id,
      estado: 'EJECUTADO',
      montoPreliminar: '70',
      montoFinal: '70',
    });

    const delLote = await request(app.getHttpServer())
      .get(`/api/tablero?baseId=${base.id}&loteId=${lote.id}`)
      .set(gerencia.auth)
      .expect(200);
    expect(delLote.body.loteId).toBe(lote.id);
    expect(delLote.body.lotes.map((l: { id: number }) => l.id)).toEqual(
      expect.arrayContaining([lote.id, otroLote.id]),
    );
    expect(delLote.body.total).toBe(4);
    expect(delLote.body.tarjetas.PENDIENTES).toBe(1);
    expect(delLote.body.tarjetas.VENCIDOS).toBe(1);

    const esperado = {
      actasCargadas: { cantidad: 3, montoUsd: '160.00' }, // 110 (final) + 50 (preliminar) + 0
      prevalorizado: { cantidad: 2, montoUsd: '150.00' },
      ejecutado: { cantidad: 2, montoUsd: '160.00' },
      valorizado: { cantidad: 1, montoUsd: '110.00' },
      diferenciaPorcentaje: '10.00',
    };
    expect(delLote.body.produccion.total).toEqual(esperado);
    expect(delLote.body.produccion.porBase).toEqual([
      { base: { id: base.id, codigo: base.codigo, nombre: 'Lote prueba' }, ...esperado },
    ]);
    // La tendencia también respeta el lote: el servicio manual (70) no suma.
    const tendencia = delLote.body.tendencia as Array<Record<string, string>>;
    expect(tendencia).toHaveLength(6);
    const mesAsignacion = mesDe(diaRelativo(-30).toISOString());
    expect(tendencia.find((p) => p.mes === mesAsignacion)).toEqual({
      mes: mesAsignacion,
      prevalorizadoUsd: '150.00',
      valorizadoUsd: '110.00',
    });

    const vencidos = await request(app.getHttpServer())
      .get(`/api/tablero/tarjetas/VENCIDOS?baseId=${base.id}&loteId=${lote.id}`)
      .set(gerencia.auth)
      .expect(200);
    expect(vencidos.body.servicios.map((s: { id: number }) => s.id)).toEqual([vencidoDelLote.id]);

    // Todos los lotes: incluye el otro lote y el servicio manual.
    const todos = await request(app.getHttpServer())
      .get(`/api/tablero?baseId=${base.id}`)
      .set(gerencia.auth)
      .expect(200);
    expect(todos.body.loteId).toBeNull();
    expect(todos.body.total).toBe(6);
    expect(todos.body.tarjetas.VENCIDOS).toBe(2);
    expect(todos.body.produccion.total.actasCargadas.cantidad).toBe(4);
    expect(todos.body.produccion.total.ejecutado).toEqual({ cantidad: 3, montoUsd: '230.00' });

    await request(app.getHttpServer())
      .get(`/api/tablero?loteId=999999999`)
      .set(gerencia.auth)
      .expect(404);
  });

  it('el mes filtra Pendientes y la producción, pero no el vencido acumulado', async () => {
    const gerencia = await crearUsuarioConToken(app, prisma, 'GERENCIA');
    const base = (await crearBase('Mes prueba')).id;
    const mes = mesDe(hoyEnLima());
    const anterior = sumarMeses(mes, -1);

    await crearServicio({
      baseId: base,
      estado: 'EJECUTADO',
      fechaAsignacion: aFecha(`${mes}-01`),
      montoPreliminar: '100',
      montoFinal: '110',
    });
    await crearServicio({ baseId: base, fechaAsignacion: aFecha(`${mes}-01`) });
    await crearServicio({
      baseId: base,
      fechaAsignacion: aFecha(`${anterior}-15`),
      fechaLimite: diaRelativo(-2),
    });

    const delMes = await request(app.getHttpServer())
      .get(`/api/tablero?baseId=${base}&mes=${mes}`)
      .set(gerencia.auth)
      .expect(200);
    expect(delMes.body.mes).toBe(mes);
    expect(delMes.body.total).toBe(2);
    expect(delMes.body.tarjetas.PENDIENTES).toBe(1);
    expect(delMes.body.tarjetas.VENCIDOS).toBe(1);
    expect(delMes.body.produccion.total.ejecutado.cantidad).toBe(1);
    expect(delMes.body.tendencia.at(-1)).toEqual({
      mes,
      prevalorizadoUsd: '100.00',
      valorizadoUsd: '110.00',
    });
    expect(delMes.body.toleranciaPorcentaje).toBe('10');

    const pendientes = await request(app.getHttpServer())
      .get(`/api/tablero/tarjetas/PENDIENTES?baseId=${base}&mes=${mes}`)
      .set(gerencia.auth)
      .expect(200);
    expect(pendientes.body.total).toBe(1);

    await request(app.getHttpServer())
      .get('/api/tablero?mes=2026-13')
      .set(gerencia.auth)
      .expect(400);
  });

  it('un analista solo ve sus bases en el panel, la comparativa y las listas', async () => {
    const analistaLima = await crearUsuarioConToken(app, prisma, 'ANALISTA', [bases.CTL]);
    const lote = await crearLote();
    const enLima = await crearServicio({
      baseId: bases.CTL,
      loteId: lote.id,
      fechaLimite: diaRelativo(-1),
    });
    const enSur = await crearServicio({
      baseId: bases.CTS,
      loteId: lote.id,
      fechaLimite: diaRelativo(-1),
    });

    const propio = await request(app.getHttpServer())
      .get(`/api/tablero?loteId=${lote.id}`)
      .set(analistaLima.auth)
      .expect(200);
    expect(propio.body.bases.map((b: { id: number }) => b.id)).toEqual([bases.CTL]);
    expect(propio.body.produccion.porBase.map((p: { base: { id: number } }) => p.base.id)).toEqual([
      bases.CTL,
    ]);
    expect(propio.body.produccion.total.actasCargadas.cantidad).toBe(1);
    expect(propio.body.lotes.map((l: { id: number }) => l.id)).toContain(lote.id);

    const lista = await request(app.getHttpServer())
      .get(`/api/tablero/tarjetas/VENCIDOS?loteId=${lote.id}`)
      .set(analistaLima.auth)
      .expect(200);
    const ids = lista.body.servicios.map((s: { id: number }) => s.id);
    expect(ids).toContain(enLima.id);
    expect(ids).not.toContain(enSur.id);

    await request(app.getHttpServer())
      .get(`/api/tablero?baseId=${bases.CTS}`)
      .set(analistaLima.auth)
      .expect(403);
    await request(app.getHttpServer())
      .get(`/api/tablero/tarjetas/VENCIDOS?baseId=${bases.CTS}`)
      .set(analistaLima.auth)
      .expect(403);
  });

  it('resume las horas trabajadas por actividad con el lote, el mes y la base (REQ-047)', async () => {
    const gerencia = await crearUsuarioConToken(app, prisma, 'GERENCIA');
    const base = await crearBase('Horas prueba');
    const otraBase = await crearBase('Horas otra base');
    const lote = await crearLote();
    const mes = mesDe(hoyEnLima());
    const anterior = sumarMeses(mes, -1);
    const enMes = aFecha(`${mes}-01`);
    const actividad = (nombre: string) =>
      prisma.actividadPrincipal.create({ data: { codigo: unico('ACT').toUpperCase(), nombre } });
    const mantenimiento = await actividad('Mantenimiento ficticio');
    const pintado = await actividad('Pintado ficticio');
    const servicioDe = (actividadId: number, datos: Partial<Parameters<typeof crearServicio>[0]>) =>
      crearServicio({
        baseId: base.id,
        loteId: lote.id,
        estado: 'EJECUTADO',
        fechaAsignacion: enMes,
        actividadId,
        ...datos,
      });

    // Mantenimiento: dos servicios terminados (8 → 10 h y 8 + 8 → 6 + 8 h) y uno a medias.
    const terminado = await servicioDe(mantenimiento.id, {});
    await crearDias(terminado.id, [
      {
        estimadas: '8',
        ejecutadas: '10',
        horasHombre: [{ horas: '10' }, { horas: '10' }, { horas: '4', anulado: true }],
      },
      // El día reprogramado y el anulado quedan como historial: no suman.
      { estado: 'REPROGRAMADO', estimadas: '8' },
      { estado: 'ANULADO', estimadas: '8', ejecutadas: '3' },
    ]);
    const deDosDias = await servicioDe(mantenimiento.id, {});
    await crearDias(deDosDias.id, [
      { estimadas: '8', ejecutadas: '6' },
      { estimadas: '8', ejecutadas: '8' },
    ]);
    const aMedias = await servicioDe(mantenimiento.id, { estado: 'PROGRAMADO' });
    await crearDias(aMedias.id, [
      { estimadas: '4', ejecutadas: '5' },
      { estado: 'PROGRAMADO', estimadas: '4' },
    ]);
    // Sin días: no suma.
    await servicioDe(mantenimiento.id, { estado: 'PENDIENTE' });
    // Pintado: uno del mes; uno de un mes anterior, uno sin lote y uno de otra base.
    const pintadoDelMes = await servicioDe(pintado.id, {});
    await crearDias(pintadoDelMes.id, [{ estimadas: '10', ejecutadas: '12' }]);
    const pintadoAnterior = await servicioDe(pintado.id, {
      fechaAsignacion: aFecha(`${anterior}-15`),
    });
    await crearDias(pintadoAnterior.id, [{ estimadas: '10', ejecutadas: '20' }]);
    const sinLote = await servicioDe(pintado.id, { loteId: null });
    await crearDias(sinLote.id, [{ estimadas: '1', ejecutadas: '1' }]);
    const deOtraBase = await servicioDe(pintado.id, { baseId: otraBase.id });
    await crearDias(deOtraBase.id, [{ estimadas: '2', ejecutadas: '2' }]);

    const consultar = async (query: string) =>
      (
        await request(app.getHttpServer())
          .get(`/api/tablero?${query}`)
          .set(gerencia.auth)
          .expect(200)
      ).body.horas;

    const delMes = await consultar(`baseId=${base.id}&loteId=${lote.id}&mes=${mes}`);
    expect(delMes).toEqual({
      horasEjecutadas: '41.00', // 10 + 6 + 8 + 5 + 12
      horasEstimadas: '42.00', // 8 + 16 + 8 + 10: plan vigente, con el día aún programado
      horasHombre: '20.00',
      serviciosConHoras: 4,
      porActividad: [
        {
          actividad: {
            id: mantenimiento.id,
            codigo: mantenimiento.codigo,
            nombre: 'Mantenimiento ficticio',
          },
          servicios: 3,
          horasEjecutadas: '29.00',
          horasEstimadas: '32.00',
          horasHombre: '20.00',
          comparables: 2, // el servicio a medias no entra al promedio
          promedioEstimadas: '12.00',
          promedioEjecutadas: '12.00',
          desviacionPorcentaje: '0.00',
        },
        {
          actividad: { id: pintado.id, codigo: pintado.codigo, nombre: 'Pintado ficticio' },
          servicios: 1,
          horasEjecutadas: '12.00',
          horasEstimadas: '10.00',
          horasHombre: '0.00',
          comparables: 1,
          promedioEstimadas: '10.00',
          promedioEjecutadas: '12.00',
          desviacionPorcentaje: '20.00',
        },
      ],
    });

    // Todos los meses: entra el pintado del mes anterior.
    const todosLosMeses = await consultar(`baseId=${base.id}&loteId=${lote.id}`);
    expect(todosLosMeses.horasEjecutadas).toBe('61.00');
    expect(
      todosLosMeses.porActividad.find(
        (a: { actividad: { id: number } }) => a.actividad.id === pintado.id,
      ),
    ).toMatchObject({ comparables: 2, promedioEstimadas: '10.00', promedioEjecutadas: '16.00' });

    // Todos los lotes: entra el registrado a mano. Todas las bases: entra la otra base.
    expect((await consultar(`baseId=${base.id}&mes=${mes}`)).horasEjecutadas).toBe('42.00');
    const delLote = await consultar(`loteId=${lote.id}&mes=${mes}`);
    expect(delLote.horasEjecutadas).toBe('43.00');
  });

  it('las horas respetan las bases del usuario y el SOMA no ve el panel (REQ-047)', async () => {
    const analistaLima = await crearUsuarioConToken(app, prisma, 'ANALISTA', [bases.CTL]);
    const soma = await crearUsuarioConToken(app, prisma, 'SOMA', [bases.CTL]);
    const lote = await crearLote();
    const enLima = await crearServicio({ baseId: bases.CTL, loteId: lote.id, estado: 'EJECUTADO' });
    await crearDias(enLima.id, [{ estimadas: '8', ejecutadas: '7' }]);
    const enSur = await crearServicio({ baseId: bases.CTS, loteId: lote.id, estado: 'EJECUTADO' });
    await crearDias(enSur.id, [{ estimadas: '8', ejecutadas: '30' }]);

    const propio = await request(app.getHttpServer())
      .get(`/api/tablero?loteId=${lote.id}`)
      .set(analistaLima.auth)
      .expect(200);
    expect(propio.body.horas).toMatchObject({ horasEjecutadas: '7.00', serviciosConHoras: 1 });

    await request(app.getHttpServer())
      .get(`/api/tablero?loteId=${lote.id}`)
      .set(soma.auth)
      .expect(403);
  });
});
