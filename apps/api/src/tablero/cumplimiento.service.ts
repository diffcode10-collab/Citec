import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import {
  avanceSemanal,
  causasDelMes,
  clasificarCumplimiento,
  conteoPorGrupo,
  corteDelMes,
  type CuadrillaDelDia,
  cuadrillasDelMes,
  curvaDelAnio,
  curvaDelMes,
  type DiaDeCuadrilla,
  enIndicadorCumplimiento,
  type EstadoDelMes,
  estadoDelMes,
  ESTADOS_DEL_MES,
  type IndicadorCumplimiento,
  mesDe,
  mesDeReprogramacion,
  pendientesSinProgramar,
  type ReprogramacionCumplimiento,
  resumirCumplimiento,
  semanasDelMes,
  type ServicioCumplimiento,
} from '@citec/shared';
import { esGlobal, exigirBase, filtroBase, UsuarioSesion } from '../comun/sesion.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { MOTIVO_SERVICIO_CANCELADO } from '../programacion/resumen.js';
import { hoyEnLima } from '../tipo-cambio/tipo-cambio.module.js';

/** Tope de servicios que devuelve la lista de un indicador (como las tarjetas). */
const MAX_LISTA = 500;

export interface FiltroCumplimiento {
  baseId?: number;
  loteId?: number;
  /** Mes de los indicadores `AAAA-MM`; sin él, el actual. */
  mes?: string;
}

/** Parte de un gráfico (REQ-109) a la que se limita la lista de un indicador. */
export interface SegmentoCumplimiento {
  /** Primer día de la semana dentro del mes, `AAAA-MM-DD`. */
  semana?: string;
  actividadId?: number;
  cuadrilla?: CuadrillaDelDia;
  estadoMes?: EstadoDelMes;
}

const fecha = (dia: string) => new Date(`${dia}T00:00:00.000Z`);

/** Días del plan que cuentan: todos menos los anulados (los reprogramados sí: se programaron). */
const DIAS_DEL_PLAN = ['PROGRAMADO', 'EN_CURSO', 'EJECUTADO', 'REPROGRAMADO'] as const;

const texto = (json: Prisma.JsonValue | null, clave: string): string | null => {
  if (!json || typeof json !== 'object' || Array.isArray(json)) return null;
  const valor = (json as Record<string, unknown>)[clave];
  return typeof valor === 'string' && valor !== '' ? valor : null;
};

type Ambito = Awaited<ReturnType<CumplimientoService['ambito']>>;

/**
 * Indicadores de cumplimiento del panel (REQ-066, fuera del contrato). Las fórmulas viven en
 * `@citec/shared` (`cumplimiento.ts`); aquí se leen los servicios del ámbito del panel (bases del
 * usuario, base y lote elegidos, sin anulados), sus días del mes y sus reprogramaciones.
 */
@Injectable()
export class CumplimientoService {
  constructor(private readonly prisma: PrismaService) {}

  async ambito(filtro: FiltroCumplimiento, usuario: UsuarioSesion) {
    if (filtro.baseId !== undefined) exigirBase(usuario, filtro.baseId);
    if (filtro.loteId !== undefined) {
      const lote = await this.prisma.loteImportacion.findUnique({
        where: { id: filtro.loteId },
        select: { id: true },
      });
      if (!lote) throw new NotFoundException('No se encontró el lote de importación');
    }
    const hoy = hoyEnLima();
    const mes = filtro.mes ?? mesDe(hoy);
    // Los días de todo el año del mes: los indicadores leen los del mes y la curva anual, todos.
    const anio = Number(mes.slice(0, 4));
    const rango = { gte: fecha(`${anio}-01-01`), lt: fecha(`${anio + 1}-01-01`) };

    const filas = await this.prisma.servicio.findMany({
      where: {
        AND: [
          filtroBase(usuario),
          { baseId: filtro.baseId, loteId: filtro.loteId, anuladoEn: null },
        ],
      },
      select: {
        id: true,
        baseId: true,
        estado: true,
        fechaLimite: true,
        fechaProgramada: true,
        culminadoEn: true,
        actividadId: true,
        cuadrillaId: true,
        cuadrillaArmada: true,
        _count: { select: { dias: true } },
        dias: {
          where: {
            fecha: rango,
            OR: [
              { estado: { in: [...DIAS_DEL_PLAN] } },
              // De un cancelado, los días que tenía al cancelarlo (REQ-109).
              {
                estado: 'ANULADO',
                motivoAnulacion: MOTIVO_SERVICIO_CANCELADO,
                servicio: { estado: 'CANCELADO' },
              },
            ],
          },
          select: { fecha: true, estado: true, cuadrillaId: true, armada: true },
        },
        historial: {
          where: { tipo: 'REPROGRAMACION' },
          select: {
            fecha: true,
            antes: true,
            motivo: {
              select: { id: true, nombre: true, accion: { select: { categoria: true } } },
            },
          },
        },
      },
    });

    const servicios = filas.map((fila) => {
      const servicio: ServicioCumplimiento = {
        estado: fila.estado,
        fechaLimite: fila.fechaLimite,
        fechaProgramada: fila.fechaProgramada,
        culminadoEn: fila.culminadoEn,
        diasDelPlan: fila._count.dias > 0 ? fila.dias.map((d) => d.fecha) : null,
      };
      const reprogramaciones: ReprogramacionCumplimiento[] = fila.historial.map((h) => ({
        fecha: h.fecha,
        fechaMovida: texto(h.antes, 'fechaProgramada')?.slice(0, 10) ?? null,
        motivo: h.motivo
          ? {
              id: h.motivo.id,
              nombre: h.motivo.nombre,
              categoria: h.motivo.accion?.categoria ?? null,
            }
          : null,
      }));
      // La cuadrilla del día o, si no la tiene (datos anteriores a REQ-080), la del servicio.
      const delServicio: CuadrillaDelDia =
        fila.cuadrillaId ?? (fila.cuadrillaArmada ? 'ARMADA' : 'SIN_ASIGNAR');
      const diasDeCuadrilla: DiaDeCuadrilla[] =
        fila._count.dias > 0
          ? fila.dias.map((d) => ({
              fecha: d.fecha,
              cuadrilla: d.cuadrillaId ?? (d.armada ? 'ARMADA' : delServicio),
              reprogramado: d.estado === 'REPROGRAMADO',
            }))
          : fila.fechaProgramada
            ? [{ fecha: fila.fechaProgramada, cuadrilla: delServicio, reprogramado: false }]
            : [];
      return {
        id: fila.id,
        baseId: fila.baseId,
        actividadId: fila.actividadId,
        cuadrillas: cuadrillasDelMes(diasDeCuadrilla, mes),
        servicio,
        reprogramaciones,
      };
    });
    return { hoy, mes, servicios };
  }

  /**
   * Gráficos de «Gestión del mes» (REQ-109), los del Dashboard del Planificador: estados, avance
   * por semana, actividades (todas las activas) y cuadrillas (solo las que tuvieron servicios).
   */
  private async graficos({ hoy, mes, servicios }: Ambito) {
    const contexto = { mes, hoy };
    const planos = servicios.map(({ servicio, actividadId, cuadrillas }) => ({
      ...servicio,
      actividadId,
      cuadrillas,
    }));
    const porEstado = new Map<EstadoDelMes, number>();
    for (const servicio of planos) {
      const estado = estadoDelMes(servicio, contexto);
      if (estado) porEstado.set(estado, (porEstado.get(estado) ?? 0) + 1);
    }
    const porActividad = conteoPorGrupo(planos, contexto, (s) => [s.actividadId]);
    const porCuadrilla = conteoPorGrupo(planos, contexto, (s) => s.cuadrillas);
    const [actividades, cuadrillas] = await Promise.all([
      this.prisma.actividadPrincipal.findMany({
        where: { OR: [{ activo: true }, { id: { in: [...porActividad.keys()] } }] },
        select: { id: true, codigo: true, nombre: true },
        orderBy: [{ orden: 'asc' }, { nombre: 'asc' }],
      }),
      this.prisma.cuadrilla.findMany({
        where: { id: { in: [...porCuadrilla.keys()].filter((c) => typeof c === 'number') } },
        select: {
          id: true,
          codigo: true,
          base: { select: { id: true, codigo: true, nombre: true } },
        },
      }),
    ]);
    cuadrillas.sort(
      (a, b) =>
        a.base.codigo.localeCompare(b.base.codigo) ||
        a.codigo.localeCompare(b.codigo, 'es', { numeric: true }),
    );
    return {
      estados: ESTADOS_DEL_MES.map((estado) => ({ estado, cantidad: porEstado.get(estado) ?? 0 })),
      // Los que esperan fecha: no son de ningún mes, así que van fuera de los gráficos.
      sinProgramar: pendientesSinProgramar(planos, hoy),
      semanas: avanceSemanal(planos, contexto),
      actividades: actividades
        .map((a) => ({ ...a, ...(porActividad.get(a.id) ?? { programados: 0, ejecutados: 0 }) }))
        // De más a menos programados; en empate queda el orden del maestro.
        .sort((a, b) => b.programados - a.programados),
      cuadrillas: [
        ...cuadrillas.map((c) => ({
          clave: String(c.id),
          codigo: c.codigo,
          base: c.base,
          ...porCuadrilla.get(c.id)!,
        })),
        ...(['ARMADA', 'SIN_ASIGNAR'] as const).flatMap((clave) => {
          const conteo = porCuadrilla.get(clave);
          return conteo ? [{ clave, codigo: null, base: null, ...conteo }] : [];
        }),
      ],
    };
  }

  /**
   * Indicadores del mes (sin él, el actual): totales y por base, curva S, gráficos del mes y
   * reprogramaciones por causa. Respetan las bases del usuario, la base y el lote.
   */
  async resumen(filtro: FiltroCumplimiento, usuario: UsuarioSesion) {
    const ambito = await this.ambito(filtro, usuario);
    const { hoy, mes, servicios } = ambito;
    const contexto = { mes, hoy };
    const bases = await this.prisma.base.findMany({
      where: {
        ...(esGlobal(usuario) ? { activo: true } : { id: { in: usuario.baseIds } }),
        ...(filtro.baseId !== undefined && { id: filtro.baseId }),
      },
      select: { id: true, codigo: true, nombre: true },
      orderBy: { codigo: 'asc' },
    });
    const resumir = (lista: typeof servicios) =>
      resumirCumplimiento(
        lista.map((s) => s.servicio),
        lista.flatMap((s) => s.reprogramaciones),
        contexto,
      );
    const reprogramaciones = servicios.flatMap((s) => s.reprogramaciones);
    return {
      mes,
      fecha: hoy,
      corte: corteDelMes(mes, hoy),
      total: resumir(servicios),
      porBase: bases.map((base) => ({
        base,
        ...resumir(servicios.filter((s) => s.baseId === base.id)),
      })),
      // Curva S (REQ-088): acumulado por día del mes y por mes del año.
      curva: {
        dias: curvaDelMes(
          servicios.map((s) => s.servicio),
          contexto,
        ),
        meses: curvaDelAnio(
          servicios.map((s) => s.servicio),
          contexto,
        ),
      },
      porCausa: causasDelMes(reprogramaciones, mes),
      graficos: await this.graficos(ambito),
    };
  }

  /**
   * Servicios de un indicador, con el mismo filtro que el resumen. `segmento` lo limita a una
   * parte de un gráfico (REQ-109): una semana, una actividad, una cuadrilla o un estado.
   */
  async lista(
    indicador: IndicadorCumplimiento,
    filtro: FiltroCumplimiento,
    usuario: UsuarioSesion,
    segmento: SegmentoCumplimiento = {},
  ) {
    const { hoy, mes, servicios } = await this.ambito(filtro, usuario);
    const contexto = { mes, hoy };
    const detalle = new Map<
      number,
      ReturnType<typeof clasificarCumplimiento> & { reprogramacionesDelMes: number }
    >();
    const semana = segmento.semana
      ? semanasDelMes(mes).find((s) => s.desde === segmento.semana)
      : undefined;
    if (segmento.semana && !semana) {
      throw new BadRequestException('La semana no corresponde al mes');
    }
    for (const s of servicios) {
      if (segmento.actividadId !== undefined && s.actividadId !== segmento.actividadId) continue;
      if (segmento.cuadrilla !== undefined && !s.cuadrillas.includes(segmento.cuadrilla)) continue;
      if (segmento.estadoMes && estadoDelMes(s.servicio, contexto) !== segmento.estadoMes) continue;
      const clasificacion = clasificarCumplimiento(s.servicio, contexto);
      if (
        semana &&
        (clasificacion.programado === null ||
          clasificacion.programado < semana.desde ||
          clasificacion.programado > semana.hasta)
      )
        continue;
      const reprogramacionesDelMes = s.reprogramaciones.filter(
        (r) => mesDeReprogramacion(r) === mes,
      ).length;
      if (enIndicadorCumplimiento(indicador, clasificacion, reprogramacionesDelMes > 0)) {
        detalle.set(s.id, { ...clasificacion, reprogramacionesDelMes });
      }
    }
    const filas = await this.prisma.servicio.findMany({
      where: { id: { in: [...detalle.keys()] } },
      select: {
        id: true,
        codigoActa: true,
        estado: true,
        fechaLimite: true,
        fechaProgramada: true,
        culminadoEn: true,
        reprogramaciones: true,
        instalacion: { select: { id: true, numero: true, razonSocial: true } },
        base: { select: { id: true, codigo: true, nombre: true } },
        actividad: { select: { codigo: true, nombre: true } },
      },
      orderBy: [{ fechaLimite: { sort: 'asc', nulls: 'last' } }, { codigoActa: 'asc' }],
      take: MAX_LISTA,
    });
    return {
      indicador,
      mes,
      total: detalle.size,
      servicios: filas.map((fila) => {
        const d = detalle.get(fila.id)!;
        return {
          ...fila,
          programadoEnMes: d.programado,
          ejecutadoEnMes: d.ejecutado,
          aTiempo: d.aTiempo,
          reprogramacionesDelMes: d.reprogramacionesDelMes,
        };
      }),
    };
  }
}
