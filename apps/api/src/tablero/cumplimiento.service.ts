import { Injectable, NotFoundException } from '@nestjs/common';
import {
  avanceSemanal,
  causasDelMes,
  clasificarCumplimiento,
  corteDelMes,
  enIndicadorCumplimiento,
  type IndicadorCumplimiento,
  mesDe,
  mesDeReprogramacion,
  rangoDeMes,
  type ReprogramacionCumplimiento,
  resumirCumplimiento,
  type ServicioCumplimiento,
} from '@citec/shared';
import { esGlobal, exigirBase, filtroBase, UsuarioSesion } from '../comun/sesion.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { hoyEnLima } from '../tipo-cambio/tipo-cambio.module.js';

/** Tope de servicios que devuelve la lista de un indicador (como las tarjetas). */
const MAX_LISTA = 500;

export interface FiltroCumplimiento {
  baseId?: number;
  loteId?: number;
  /** Mes de los indicadores `AAAA-MM`; sin él, el actual. */
  mes?: string;
}

const fecha = (dia: string) => new Date(`${dia}T00:00:00.000Z`);

/** Días del plan que cuentan: todos menos los anulados (los reprogramados sí: se programaron). */
const DIAS_DEL_PLAN = ['PROGRAMADO', 'EN_CURSO', 'EJECUTADO', 'REPROGRAMADO'] as const;

const texto = (json: Prisma.JsonValue | null, clave: string): string | null => {
  if (!json || typeof json !== 'object' || Array.isArray(json)) return null;
  const valor = (json as Record<string, unknown>)[clave];
  return typeof valor === 'string' && valor !== '' ? valor : null;
};

/**
 * Indicadores de cumplimiento del panel (REQ-066, fuera del contrato). Las fórmulas viven en
 * `@citec/shared` (`cumplimiento.ts`); aquí se leen los servicios del ámbito del panel (bases del
 * usuario, base y lote elegidos, sin anulados), sus días del mes y sus reprogramaciones.
 */
@Injectable()
export class CumplimientoService {
  constructor(private readonly prisma: PrismaService) {}

  private async ambito(filtro: FiltroCumplimiento, usuario: UsuarioSesion) {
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
    const { desde, hasta } = rangoDeMes(mes);
    const rango = { gte: fecha(desde), lt: fecha(hasta) };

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
        _count: { select: { dias: true } },
        dias: {
          where: { fecha: rango, estado: { in: [...DIAS_DEL_PLAN] } },
          select: { fecha: true },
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
      return { id: fila.id, baseId: fila.baseId, servicio, reprogramaciones };
    });
    return { hoy, mes, servicios };
  }

  /**
   * Indicadores del mes (sin él, el actual): totales y por base, avance semanal y
   * reprogramaciones por causa. Respetan las bases del usuario, la base y el lote.
   */
  async resumen(filtro: FiltroCumplimiento, usuario: UsuarioSesion) {
    const { hoy, mes, servicios } = await this.ambito(filtro, usuario);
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
      semanas: avanceSemanal(
        servicios.map((s) => s.servicio),
        contexto,
      ),
      porCausa: causasDelMes(reprogramaciones, mes),
    };
  }

  /** Servicios de un indicador, con el mismo filtro que el resumen. */
  async lista(
    indicador: IndicadorCumplimiento,
    filtro: FiltroCumplimiento,
    usuario: UsuarioSesion,
  ) {
    const { hoy, mes, servicios } = await this.ambito(filtro, usuario);
    const contexto = { mes, hoy };
    const detalle = new Map<
      number,
      ReturnType<typeof clasificarCumplimiento> & { reprogramacionesDelMes: number }
    >();
    for (const s of servicios) {
      const clasificacion = clasificarCumplimiento(s.servicio, contexto);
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
