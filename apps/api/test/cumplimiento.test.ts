import { INestApplication } from '@nestjs/common';
import { mesDe } from '@citec/shared';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EstadoDia, EstadoServicio } from '../src/generated/prisma/enums.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { hoyEnLima } from '../src/tipo-cambio/tipo-cambio.module.js';
import { asegurarBases, crearApp, crearItemCatalogo, crearUsuarioConToken, unico } from './util.js';

type Usuario = Awaited<ReturnType<typeof crearUsuarioConToken>>;

const fecha = (dia: string) => new Date(`${dia}T00:00:00.000Z`);
/** Octubre de 2026: un mes cerrado, para que el corte del vencido sea fijo (31/10). */
const MES = '2026-10';

describe('Indicadores de cumplimiento del panel (REQ-066)', { timeout: 60_000 }, () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let bases: Record<'CTN' | 'CTL' | 'CTS', number>;
  let coordinacion: Usuario;
  let autorLotes: number;

  beforeAll(async () => {
    ({ app, prisma } = await crearApp());
    bases = await asegurarBases(prisma);
    coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    autorLotes = coordinacion.id;
  });

  afterAll(async () => {
    await app.close();
  });

  const get = (ruta: string, usuario: Usuario = coordinacion) =>
    request(app.getHttpServer()).get(`/api${ruta}`).set(usuario.auth);

  /** Base nueva por prueba: la BD de pruebas persiste y el panel cuenta por base. */
  async function crearBase() {
    const codigo = `C${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`
      .toUpperCase()
      .slice(0, 10);
    return (await prisma.base.create({ data: { codigo, nombre: 'Base ficticia' } })).id;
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

  async function crearActividad() {
    const actividad = await prisma.actividadPrincipal.create({
      data: { codigo: unico('ACT').toUpperCase(), nombre: 'Actividad ficticia' },
    });
    return actividad.id;
  }

  /** Servicio con sus días (fecha y estado) creado directo en la BD. */
  async function crearServicio(
    baseId: number,
    opciones: {
      estado: EstadoServicio;
      fechaLimite?: string | null;
      fechaProgramada?: string | null;
      culminadoEn?: string | null;
      dias?: [string, EstadoDia][];
      anulado?: boolean;
      loteId?: number;
      actividadId?: number;
      cuadrillaId?: number;
      /** Cuadrilla de cada día, en el orden de `dias`. */
      cuadrillas?: (number | 'ARMADA' | null)[];
      motivoDias?: string;
    },
  ) {
    const instalacion = await prisma.instalacion.create({
      data: { numero: unico('INS'), razonSocial: 'Cliente ficticio S.A.C.', baseId },
    });
    const actividadId = opciones.actividadId ?? (await crearActividad());
    const dias = opciones.dias ?? [];
    const servicio = await prisma.servicio.create({
      data: {
        instalacionId: instalacion.id,
        baseId,
        actividadId,
        cuadrillaId: opciones.cuadrillaId ?? null,
        loteId: opciones.loteId ?? null,
        codigoActa: unico('ACTA').toUpperCase(),
        fechaAsignacion: fecha('2026-09-01'),
        fechaLimite:
          opciones.fechaLimite === undefined
            ? fecha('2099-12-31')
            : opciones.fechaLimite
              ? fecha(opciones.fechaLimite)
              : null,
        estado: opciones.estado,
        fechaProgramada:
          opciones.fechaProgramada !== undefined
            ? opciones.fechaProgramada
              ? fecha(opciones.fechaProgramada)
              : null
            : dias[0]
              ? fecha(dias[0][0])
              : null,
        culminadoEn: opciones.culminadoEn ? new Date(opciones.culminadoEn) : null,
        anuladoEn: opciones.anulado ? new Date() : null,
        motivoAnulacion: opciones.anulado ? 'Duplicado (prueba)' : null,
        dias: {
          create: dias.map(([dia, estado], indice) => ({
            numero: indice + 1,
            fecha: fecha(dia),
            estado,
            armada: opciones.cuadrillas?.[indice] === 'ARMADA',
            cuadrillaId:
              typeof opciones.cuadrillas?.[indice] === 'number'
                ? (opciones.cuadrillas[indice] as number)
                : null,
            motivoAnulacion: estado === 'ANULADO' ? (opciones.motivoDias ?? 'Prueba') : null,
          })),
        },
      },
    });
    return servicio.id;
  }

  async function reprogramacion(
    servicioId: number,
    registrada: string,
    fechaMovida: string | null,
    motivoId: number | null,
  ) {
    await prisma.historialServicio.create({
      data: {
        servicioId,
        tipo: 'REPROGRAMACION',
        motivoId,
        fecha: new Date(registrada),
        antes: fechaMovida ? { fechaProgramada: `${fechaMovida}T00:00:00.000Z` } : {},
        despues: {},
      },
    });
  }

  /** El escenario de octubre de 2026 en una base nueva. */
  async function escenario() {
    const baseId = await crearBase();
    const lote = await crearLote();
    const clima = await crearItemCatalogo(
      prisma,
      'MOTIVO_REPROGRAMACION',
      'Clima adverso (ficticio)',
    );
    const otro = await crearItemCatalogo(prisma, 'MOTIVO_REPROGRAMACION', 'Otro motivo (ficticio)');
    const s = {
      // Ejecutado a tiempo el 02/10 (15:00 de Lima).
      a: await crearServicio(baseId, {
        estado: 'EJECUTADO',
        fechaLimite: '2026-10-15',
        culminadoEn: '2026-10-02T20:00:00.000Z',
        dias: [['2026-10-02', 'EJECUTADO']],
        loteId: lote.id,
      }),
      // Dos días, ejecutado el 13/10 con la fecha límite del 10/10: tarde.
      b: await crearServicio(baseId, {
        estado: 'EJECUTADO',
        fechaLimite: '2026-10-10',
        culminadoEn: '2026-10-13T22:00:00.000Z',
        dias: [
          ['2026-10-12', 'EJECUTADO'],
          ['2026-10-13', 'EJECUTADO'],
        ],
        loteId: lote.id,
      }),
      // Programado el 20/10 y reprogramado a noviembre: pendiente y vencido al cierre.
      c: await crearServicio(baseId, {
        estado: 'REPROGRAMADO',
        fechaLimite: '2026-10-25',
        fechaProgramada: '2026-11-05',
        dias: [
          ['2026-10-20', 'REPROGRAMADO'],
          ['2026-11-05', 'PROGRAMADO'],
        ],
      }),
      // Programado en septiembre y culminado el 01/10: no es de octubre.
      d: await crearServicio(baseId, {
        estado: 'EJECUTADO',
        fechaLimite: '2026-10-30',
        culminadoEn: '2026-10-01T15:00:00.000Z',
        dias: [['2026-09-29', 'EJECUTADO']],
      }),
      // Sin programar y vencido desde septiembre.
      e: await crearServicio(baseId, { estado: 'PENDIENTE', fechaLimite: '2026-09-30' }),
      // Programado el 30/10 y culminado el 03/11: pendiente de octubre y vencido al cierre.
      i: await crearServicio(baseId, {
        estado: 'EJECUTADO',
        fechaLimite: '2026-10-28',
        culminadoEn: '2026-11-03T15:00:00.000Z',
        dias: [['2026-10-30', 'EJECUTADO']],
      }),
      // Sin días (dato anterior a REQ-057): su fecha programada.
      j: await crearServicio(baseId, { estado: 'PROGRAMADO', fechaProgramada: '2026-10-08' }),
    };
    // No cuentan: cancelado con su día anulado, anulado, y desprogramado (día anulado).
    await crearServicio(baseId, {
      estado: 'CANCELADO',
      dias: [['2026-10-07', 'ANULADO']],
    });
    await crearServicio(baseId, {
      estado: 'PROGRAMADO',
      anulado: true,
      dias: [['2026-10-09', 'PROGRAMADO']],
    });
    await crearServicio(baseId, {
      estado: 'PENDIENTE',
      fechaProgramada: null,
      dias: [['2026-10-14', 'ANULADO']],
    });

    await reprogramacion(s.c, '2026-10-19T15:00:00.000Z', '2026-10-20', clima);
    // Movió un día de septiembre: es de septiembre.
    await reprogramacion(s.c, '2026-10-02T15:00:00.000Z', '2026-09-25', otro);
    // Sin fecha movida ni motivo: cuenta por el día en que se registró.
    await reprogramacion(s.a, '2026-10-05T15:00:00.000Z', null, null);
    return { baseId, lote, clima, s };
  }

  it('calcula los indicadores del mes, el avance semanal y las causas', async () => {
    const { baseId, clima } = await escenario();
    const respuesta = await get(`/tablero/cumplimiento?baseId=${baseId}&mes=${MES}`).expect(200);
    const cuerpo = respuesta.body;
    expect(cuerpo.mes).toBe(MES);
    expect(cuerpo.corte).toBe('2026-10-31');
    expect(cuerpo.total).toEqual({
      programados: 5,
      ejecutados: 2,
      cumplimiento: 40,
      aTiempo: 1,
      porcentajeATiempo: 50,
      pendientes: 3,
      reprogramaciones: 2,
      vencidos: 3,
    });
    // Con una base elegida, el detalle por base es solo esa.
    expect(cuerpo.porBase).toHaveLength(1);
    expect(cuerpo.porBase[0]).toMatchObject({ base: { id: baseId }, programados: 5 });
    // Curva S (REQ-088): por día del mes, y cierra en los totales.
    const dias = cuerpo.curva.dias as {
      periodo: string;
      programadoAcumulado: number;
      ejecutadoAcumulado: number | null;
    }[];
    expect(dias).toHaveLength(31);
    expect(dias[0]!.periodo).toBe('2026-10-01');
    expect(dias[30]).toEqual({
      periodo: '2026-10-31',
      programadoAcumulado: 5,
      ejecutadoAcumulado: 2,
    });
    expect(
      dias.every((d, i) => i === 0 || d.programadoAcumulado >= dias[i - 1]!.programadoAcumulado),
    ).toBe(true);
    // Por mes del año: doce meses; octubre acumula lo de octubre.
    const meses = cuerpo.curva.meses as typeof dias;
    expect(meses.map((m) => m.periodo)).toEqual(
      Array.from({ length: 12 }, (_, i) => `2026-${String(i + 1).padStart(2, '0')}`),
    );
    expect(meses[9]!.programadoAcumulado - meses[8]!.programadoAcumulado).toBe(5);
    expect(meses[9]!.ejecutadoAcumulado! - meses[8]!.ejecutadoAcumulado!).toBe(2);
    expect(cuerpo.porCausa).toEqual([
      { motivoId: clima, nombre: 'Clima adverso (ficticio)', categoria: null, cantidad: 1 },
      { motivoId: null, nombre: 'Sin motivo', categoria: null, cantidad: 1 },
    ]);
  });

  it('cada indicador abre su lista de servicios', async () => {
    const { baseId, s } = await escenario();
    const lista = async (indicador: string) => {
      const r = await get(`/tablero/cumplimiento/${indicador}?baseId=${baseId}&mes=${MES}`).expect(
        200,
      );
      expect(r.body.total).toBe(r.body.servicios.length);
      return r.body.servicios as {
        id: number;
        programadoEnMes: string | null;
        ejecutadoEnMes: string | null;
        aTiempo: boolean | null;
        reprogramacionesDelMes: number;
      }[];
    };
    const ids = (servicios: { id: number }[]) => servicios.map((x) => x.id).sort((x, y) => x - y);
    const orden = (...lista: number[]) => [...lista].sort((x, y) => x - y);

    const programados = await lista('PROGRAMADOS');
    expect(ids(programados)).toEqual(orden(s.a, s.b, s.c, s.i, s.j));
    expect(programados.find((x) => x.id === s.c)).toMatchObject({
      programadoEnMes: '2026-10-20',
      ejecutadoEnMes: null,
      aTiempo: null,
      reprogramacionesDelMes: 1,
    });
    const ejecutados = await lista('EJECUTADOS');
    expect(ids(ejecutados)).toEqual(orden(s.a, s.b));
    expect(ejecutados.find((x) => x.id === s.a)).toMatchObject({
      ejecutadoEnMes: '2026-10-02',
      aTiempo: true,
    });
    expect(ejecutados.find((x) => x.id === s.b)).toMatchObject({ aTiempo: false });
    expect(ids(await lista('PENDIENTES'))).toEqual(orden(s.c, s.i, s.j));
    expect(ids(await lista('REPROGRAMADOS'))).toEqual(orden(s.a, s.c));
    expect(ids(await lista('VENCIDOS'))).toEqual(orden(s.c, s.e, s.i));

    await get(`/tablero/cumplimiento/OTRO?baseId=${baseId}&mes=${MES}`).expect(400);
  });

  it('gráficos de gestión del mes (REQ-109): semanas, estados, actividades y cuadrillas', async () => {
    const baseId = await crearBase();
    const [c1, c2] = await Promise.all(
      ['C-10', 'C-2'].map((codigo) => prisma.cuadrilla.create({ data: { codigo, baseId } })),
    );
    const preventivo = await crearActividad();
    const rotacion = await crearActividad();
    const s = {
      // Dos días con cuadrillas distintas: cuenta en las dos.
      dos: await crearServicio(baseId, {
        estado: 'EJECUTADO',
        actividadId: preventivo,
        culminadoEn: '2026-10-13T22:00:00.000Z',
        dias: [
          ['2026-10-06', 'EJECUTADO'],
          ['2026-10-13', 'EJECUTADO'],
        ],
        cuadrillas: [c1!.id, c2!.id],
      }),
      // Culminado en noviembre: programado de octubre, ejecutado en otro mes.
      otroMes: await crearServicio(baseId, {
        estado: 'EJECUTADO',
        actividadId: preventivo,
        culminadoEn: '2026-11-03T15:00:00.000Z',
        dias: [['2026-10-30', 'EJECUTADO']],
        cuadrillas: ['ARMADA'],
      }),
      // Día sin cuadrilla propia: la del servicio.
      heredada: await crearServicio(baseId, {
        estado: 'PROGRAMADO',
        actividadId: rotacion,
        cuadrillaId: c1!.id,
        dias: [['2026-10-07', 'PROGRAMADO']],
      }),
      sin: await crearServicio(baseId, {
        estado: 'PROGRAMADO',
        actividadId: rotacion,
        dias: [['2026-10-08', 'PROGRAMADO']],
      }),
      cancelado: await crearServicio(baseId, {
        estado: 'CANCELADO',
        actividadId: rotacion,
        dias: [['2026-10-20', 'ANULADO']],
        motivoDias: 'Servicio cancelado',
      }),
    };
    // Pendientes sin fecha: no salen en los gráficos del mes; van aparte, con los vencidos.
    const vencido = await crearServicio(baseId, { estado: 'PENDIENTE', fechaLimite: '2026-04-30' });
    const sinFecha = await crearServicio(baseId, { estado: 'PENDIENTE', fechaLimite: null });
    // Se le quitó la programación antes de cancelarlo: no estuvo en el plan.
    await crearServicio(baseId, { estado: 'CANCELADO', dias: [['2026-10-21', 'ANULADO']] });

    const ruta = `baseId=${baseId}&mes=${MES}`;
    const { body } = await get(`/tablero/cumplimiento?${ruta}`).expect(200);
    const g = body.graficos;
    expect(body.total).toMatchObject({ programados: 4, ejecutados: 1 });
    expect(
      g.semanas.map((w: { numero: number; programados: number; ejecutados: number }) => [
        w.numero,
        w.programados,
        w.ejecutados,
      ]),
    ).toEqual([
      [40, 0, 0],
      [41, 3, 1],
      [42, 0, 0],
      [43, 0, 0],
      [44, 1, 0],
    ]);
    expect(g.estados.filter((e: { cantidad: number }) => e.cantidad > 0)).toEqual([
      { estado: 'EJECUTADO', cantidad: 1 },
      { estado: 'EJECUTADO_OTRO_MES', cantidad: 1 },
      { estado: 'PROGRAMADO', cantidad: 2 },
      { estado: 'CANCELADO', cantidad: 1 },
    ]);
    expect(g.sinProgramar).toEqual({ total: 2, vencidos: 1 });
    const actividad = (id: number) => g.actividades.find((a: { id: number }) => a.id === id);
    expect(actividad(preventivo)).toMatchObject({ programados: 2, ejecutados: 1 });
    expect(actividad(rotacion)).toMatchObject({ programados: 2, ejecutados: 0 });
    // C-2 antes que C-10; al final, la armada y las que faltan asignar.
    expect(g.cuadrillas).toMatchObject([
      { clave: String(c2!.id), codigo: 'C-2', base: { id: baseId }, programados: 1, ejecutados: 1 },
      { clave: String(c1!.id), codigo: 'C-10', programados: 2, ejecutados: 1 },
      { clave: 'ARMADA', codigo: null, base: null, programados: 1, ejecutados: 0 },
      { clave: 'SIN_ASIGNAR', codigo: null, base: null, programados: 1, ejecutados: 0 },
    ]);

    // Cada parte del gráfico abre justo sus servicios.
    const lista = async (indicador: string, segmento: string) => {
      const r = await get(`/tablero/cumplimiento/${indicador}?${ruta}&${segmento}`).expect(200);
      return r.body.servicios
        .map((x: { id: number }) => x.id)
        .sort((a: number, b: number) => a - b);
    };
    expect(await lista('PROGRAMADOS', 'semana=2026-10-05')).toEqual([s.dos, s.heredada, s.sin]);
    expect(await lista('EJECUTADOS', `actividadId=${preventivo}`)).toEqual([s.dos]);
    expect(await lista('PROGRAMADOS', `cuadrilla=${c1!.id}`)).toEqual([s.dos, s.heredada]);
    expect(await lista('PROGRAMADOS', 'cuadrilla=ARMADA')).toEqual([s.otroMes]);
    expect(await lista('PROGRAMADOS', 'cuadrilla=SIN_ASIGNAR')).toEqual([s.sin]);
    expect(await lista('DEL_MES', 'estadoMes=CANCELADO')).toEqual([s.cancelado]);
    expect(await lista('DEL_MES', 'estadoMes=EJECUTADO_OTRO_MES')).toEqual([s.otroMes]);
    const enEspera = await get(`/tablero/cumplimiento/SIN_PROGRAMAR?${ruta}`).expect(200);
    // Por fecha límite: primero los vencidos y al final los que no la tienen.
    expect(enEspera.body.servicios.map((x: { id: number }) => x.id)).toEqual([vencido, sinFecha]);
    await get(`/tablero/cumplimiento/PROGRAMADOS?${ruta}&semana=2026-10-06`).expect(400);
    await get(`/tablero/cumplimiento/PROGRAMADOS?${ruta}&cuadrilla=OTRA`).expect(400);
  });

  it('respeta el lote, el mes actual por defecto y las bases del usuario', async () => {
    const { baseId, lote } = await escenario();
    const conLote = await get(
      `/tablero/cumplimiento?baseId=${baseId}&loteId=${lote.id}&mes=${MES}`,
    ).expect(200);
    expect(conLote.body.total).toMatchObject({ programados: 2, ejecutados: 2, cumplimiento: 100 });
    await get(`/tablero/cumplimiento?baseId=${baseId}&loteId=999999999&mes=${MES}`).expect(404);

    const actual = await get(`/tablero/cumplimiento?baseId=${baseId}`).expect(200);
    expect(actual.body.mes).toBe(mesDe(hoyEnLima()));
    expect(actual.body.corte).toBe(hoyEnLima());
    // Hoy: abiertos con la fecha límite pasada (c y e), como la tarjeta del día.
    expect(actual.body.total.vencidos).toBe(2);

    await get(`/tablero/cumplimiento?baseId=${baseId}&mes=2026-13`).expect(400);

    // Un analista solo ve sus bases; el SOMA no ve el panel.
    const analista = await crearUsuarioConToken(app, prisma, 'ANALISTA', [bases.CTN]);
    await get(`/tablero/cumplimiento?baseId=${baseId}&mes=${MES}`, analista).expect(403);
    await get(`/tablero/cumplimiento/PROGRAMADOS?baseId=${baseId}&mes=${MES}`, analista).expect(
      403,
    );
    const propia = await get(`/tablero/cumplimiento?mes=${MES}`, analista).expect(200);
    expect(propia.body.porBase.map((b: { base: { id: number } }) => b.base.id)).toEqual([
      bases.CTN,
    ]);
    const soma = await crearUsuarioConToken(app, prisma, 'SOMA', [baseId]);
    await get(`/tablero/cumplimiento?baseId=${baseId}`, soma).expect(403);
  });
});
