import { Injectable } from '@nestjs/common';
import {
  compararPlanAccion,
  diaEnLima,
  ESTADOS_ABIERTOS,
  type EvaluacionPlan,
  evaluarPlanAccion,
  type MotivoConAccion,
  reprogramacionesPorCausa,
  totalesPlanAccion,
  type UltimaReprogramacion,
} from '@citec/shared';
import { exigirBase, filtroBase, UsuarioSesion } from '../comun/sesion.js';
import { Prisma } from '../generated/prisma/client.js';
import { EstadoServicio } from '../generated/prisma/enums.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { hoyEnLima } from '../tipo-cambio/tipo-cambio.module.js';
import { FiltroPlanAccion } from './esquemas.js';
import { ProgramacionService } from './programacion.service.js';

const motivoConAccion = {
  select: {
    id: true,
    nombre: true,
    accion: {
      select: { categoria: true, responsable: true, accionSugerida: true, plazoDias: true },
    },
  },
} as const satisfies Prisma.CatalogoItemDefaultArgs;

const seleccionPlan = {
  id: true,
  codigoActa: true,
  estado: true,
  fechaLimite: true,
  fechaProgramada: true,
  reprogramaciones: true,
  prioridad: true,
  instalacion: { select: { id: true, numero: true, razonSocial: true } },
  base: { select: { id: true, codigo: true, nombre: true } },
  actividad: { select: { codigo: true, nombre: true } },
  cuadrilla: { select: { id: true, codigo: true, nombre: true } },
  // Todas sus reprogramaciones: la última da el motivo y la acción; todas cuentan por causa.
  historial: {
    where: { tipo: 'REPROGRAMACION' },
    orderBy: [{ fecha: 'desc' }, { id: 'desc' }],
    select: { fecha: true, antes: true, despues: true, motivo: motivoConAccion },
  },
} as const satisfies Prisma.ServicioSelect;

type FilaPlan = Prisma.ServicioGetPayload<{ select: typeof seleccionPlan }>;
type EntradaReprogramacion = FilaPlan['historial'][number];

const texto = (json: Prisma.JsonValue | null, clave: string): string | null => {
  if (!json || typeof json !== 'object' || Array.isArray(json)) return null;
  const valor = (json as Record<string, unknown>)[clave];
  return typeof valor === 'string' && valor !== '' ? valor : null;
};

function aMotivo(motivo: EntradaReprogramacion['motivo']): MotivoConAccion | null {
  return motivo ? { id: motivo.id, nombre: motivo.nombre, accion: motivo.accion } : null;
}

/** La última reprogramación del historial en la forma que evalúa `@citec/shared`. */
function ultimaReprogramacion(fila: FilaPlan): UltimaReprogramacion | null {
  const ultima = fila.historial[0];
  if (!ultima) return null;
  const fechaMovida = texto(ultima.antes, 'fechaProgramada');
  return {
    fecha: diaEnLima(ultima.fecha),
    fechaMovida: fechaMovida?.slice(0, 10) ?? null,
    motivo: aMotivo(ultima.motivo),
    accionTomada: texto(ultima.despues, 'accionTomada'),
  };
}

/**
 * Plan de acción de las reprogramaciones (REQ-064, fuera del contrato). Las reglas (qué requiere
 * acción, fecha máxima para reprogramar, escalamiento y totales) están en `@citec/shared`.
 */
@Injectable()
export class PlanAccionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly programacion: ProgramacionService,
  ) {}

  /**
   * Servicios abiertos que requieren acción (vencidos, con la programación vencida o
   * reprogramados), en las bases del usuario y la base elegida. Devuelve también los totales, las
   * reprogramaciones por causa de esos servicios y los umbrales de escalamiento vigentes.
   */
  async listar(filtro: FiltroPlanAccion, usuario: UsuarioSesion) {
    if (filtro.baseId !== undefined) exigirBase(usuario, filtro.baseId);
    const hoy = hoyEnLima();
    const hoyFecha = new Date(`${hoy}T00:00:00.000Z`);
    const umbrales = await this.programacion.umbralesEscalamiento();

    const filas = await this.prisma.servicio.findMany({
      where: {
        AND: [
          filtroBase(usuario),
          {
            baseId: filtro.baseId,
            anuladoEn: null,
            estado: { in: ESTADOS_ABIERTOS as EstadoServicio[] },
          },
          // Prefiltro: el detalle lo decide `evaluarPlanAccion`.
          {
            OR: [
              { fechaLimite: { lt: hoyFecha } },
              { fechaProgramada: { lt: hoyFecha } },
              { reprogramaciones: { gt: 0 } },
            ],
          },
        ],
      },
      select: seleccionPlan,
    });

    const evaluados = filas.flatMap((fila) => {
      const ultima = ultimaReprogramacion(fila);
      const evaluacion = evaluarPlanAccion(
        { ...fila, ultimaReprogramacion: ultima },
        hoy,
        umbrales,
      );
      return evaluacion ? [{ fila, ultima, evaluacion }] : [];
    });
    evaluados.sort(
      (a, b) =>
        compararPlanAccion(
          { evaluacion: a.evaluacion, fechaLimite: a.fila.fechaLimite },
          { evaluacion: b.evaluacion, fechaLimite: b.fila.fechaLimite },
        ) || a.fila.codigoActa.localeCompare(b.fila.codigoActa),
    );

    const reprogramaciones = evaluados.flatMap(({ fila }) =>
      fila.historial.map((entrada) => ({
        motivo: entrada.motivo
          ? {
              id: entrada.motivo.id,
              nombre: entrada.motivo.nombre,
              categoria: entrada.motivo.accion?.categoria ?? null,
            }
          : null,
      })),
    );

    return {
      fecha: hoy,
      umbrales,
      totales: {
        ...totalesPlanAccion(evaluados.map((e) => e.evaluacion)),
        totalReprogramaciones: reprogramaciones.length,
      },
      porCausa: reprogramacionesPorCausa(reprogramaciones),
      servicios: evaluados.map(({ fila, ultima, evaluacion }) =>
        presentar(fila, ultima, evaluacion),
      ),
    };
  }
}

function presentar(fila: FilaPlan, ultima: UltimaReprogramacion | null, e: EvaluacionPlan) {
  return {
    id: fila.id,
    codigoActa: fila.codigoActa,
    estado: fila.estado,
    fechaLimite: fila.fechaLimite,
    fechaProgramada: fila.fechaProgramada,
    reprogramaciones: fila.reprogramaciones,
    prioridad: fila.prioridad,
    instalacion: fila.instalacion,
    base: fila.base,
    actividad: fila.actividad,
    cuadrilla: fila.cuadrilla,
    situaciones: e.situaciones,
    escalamiento: e.escalamiento,
    motivo: e.motivo ? { id: e.motivo.id, nombre: e.motivo.nombre } : null,
    motivoSinPlan: e.motivoSinPlan,
    categoria: e.categoria,
    responsable: e.responsable,
    accionSugerida: e.accionSugerida,
    plazoDias: e.plazoDias,
    fechaMaxima: e.fechaMaxima,
    fueraDePlazo: e.fueraDePlazo,
    ultimaReprogramacion: ultima
      ? { fecha: ultima.fecha, fechaMovida: ultima.fechaMovida, accionTomada: ultima.accionTomada }
      : null,
  };
}
