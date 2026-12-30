/**
 * Semáforo del backlog (REQ-112): cada servicio abierto cae en una sola categoría, la primera que
 * cumpla en este orden. Código puro: «hoy» se recibe como argumento.
 *
 * - **Vencido**: pasó su fecha límite.
 * - **Programación vencida**: tenía días programados, todos ya pasaron y no se ejecutó.
 * - **Vence en 7 días o menos** y **en 30 días o menos**: por su fecha límite.
 * - **En plazo**: le quedan más de 30 días.
 * - **Sin fecha límite**: no hay plazo que medir; va al final (REQ-054).
 */
import { diasHastaFechaLimite, tieneFechaLimite, type FechaLimite } from './alertas';
import type { EstadoServicio } from './estados-servicio';
import { ESTADOS_ABIERTOS } from './tablero';

export const CATEGORIAS_SEMAFORO = [
  'VENCIDO',
  'PROGRAMACION_VENCIDA',
  'HASTA_7_DIAS',
  'HASTA_30_DIAS',
  'EN_PLAZO',
  'SIN_FECHA_LIMITE',
] as const;
export type CategoriaSemaforo = (typeof CATEGORIAS_SEMAFORO)[number];

export const ETIQUETA_SEMAFORO: Record<CategoriaSemaforo, string> = {
  VENCIDO: 'Vencido',
  PROGRAMACION_VENCIDA: 'Programación vencida',
  HASTA_7_DIAS: 'Vence en 7 días o menos',
  HASTA_30_DIAS: 'Vence en 30 días o menos',
  EN_PLAZO: 'En plazo',
  SIN_FECHA_LIMITE: 'Sin fecha límite',
};

export interface ServicioSemaforo {
  estado: EstadoServicio;
  fechaLimite: FechaLimite;
  /** Último día vigente del plan (`AAAA-MM-DD` o fecha a medianoche UTC); `null` sin programar. */
  ultimoDiaProgramado: Date | string | null;
}

/** Categoría del servicio, o `null` si ya no está abierto (ejecutado o cancelado). */
export function categoriaSemaforo(
  servicio: ServicioSemaforo,
  hoy: Date | string,
): CategoriaSemaforo | null {
  if (!ESTADOS_ABIERTOS.includes(servicio.estado)) return null;
  const limite = tieneFechaLimite(servicio.fechaLimite)
    ? diasHastaFechaLimite(servicio.fechaLimite, hoy)
    : null;
  if (limite !== null && limite < 0) return 'VENCIDO';
  if (
    servicio.ultimoDiaProgramado !== null &&
    diasHastaFechaLimite(servicio.ultimoDiaProgramado, hoy) < 0
  ) {
    return 'PROGRAMACION_VENCIDA';
  }
  if (limite === null) return 'SIN_FECHA_LIMITE';
  if (limite <= 7) return 'HASTA_7_DIAS';
  return limite <= 30 ? 'HASTA_30_DIAS' : 'EN_PLAZO';
}

/** Posición para ordenar por urgencia; los servicios cerrados van después de los abiertos. */
export function ordenSemaforo(categoria: CategoriaSemaforo | null): number {
  return categoria === null ? CATEGORIAS_SEMAFORO.length : CATEGORIAS_SEMAFORO.indexOf(categoria);
}
