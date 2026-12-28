/**
 * Riesgo de reprogramación (REQ-114): una instalación con varias reprogramaciones, o donde se
 * repite el mismo motivo, probablemente vuelva a fallar. Se avisa antes de programarla. Código
 * puro: sin base de datos.
 */
import { reprogramacionesPorCausa, type ReprogramacionConCausa } from './plan-accion';

/** Desde cuántas reprogramaciones se marca (parámetro RIESGO_REPROGRAMACIONES_DESDE). */
export const RIESGO_REPROGRAMACIONES_DESDE = 2;

export interface RiesgoReprogramacion {
  /** Reprogramaciones de la instalación, sumando todos sus servicios no anulados. */
  reprogramaciones: number;
  /** Por qué se marca, en una frase cada una. */
  causas: string[];
}

/**
 * Riesgo según las reprogramaciones de la instalación; `null` si no hay. Con el umbral en 0 la
 * marca queda desactivada.
 */
export function evaluarRiesgoReprogramacion(
  reprogramaciones: readonly ReprogramacionConCausa[],
  desde: number = RIESGO_REPROGRAMACIONES_DESDE,
): RiesgoReprogramacion | null {
  if (desde <= 0) return null;
  const causas: string[] = [];
  if (reprogramaciones.length >= desde) {
    const n = reprogramaciones.length;
    causas.push(`La instalación tiene ${n} ${n === 1 ? 'reprogramación' : 'reprogramaciones'}`);
  }
  for (const { motivoId, nombre, cantidad } of reprogramacionesPorCausa(reprogramaciones)) {
    if (motivoId !== null && cantidad >= 2) {
      causas.push(`Motivo repetido ${cantidad} veces: ${nombre}`);
    }
  }
  return causas.length > 0 ? { reprogramaciones: reprogramaciones.length, causas } : null;
}
