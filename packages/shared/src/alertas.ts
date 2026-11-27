/**
 * Semáforo de la fecha límite del servicio (regla de alertas, REQ-024).
 *
 * «Vencido» NO es un estado del servicio: es una alerta que se calcula con la fecha límite.
 * Se avisa con cierta anticipación (por defecto a 14, 7, 3 y 1 días); los umbrales salen de
 * los parámetros del sistema. Es código puro, sin base de datos ni reloj: la fecha de «hoy»
 * se recibe como argumento (día de Lima en la API).
 */

export type NivelAlerta = 'VENCIDO' | 'ALERTA' | 'NORMAL';

export interface SemaforoFechaLimite {
  nivel: NivelAlerta;
  /** Días calendario que faltan para la fecha límite. Negativo si ya venció. */
  dias: number;
  /** Umbral de anticipación que disparó la alerta (p. ej. 7). `null` si no hay alerta. */
  umbral: number | null;
}

/** Umbrales por defecto de anticipación, en días. */
export const UMBRALES_ALERTA = [14, 7, 3, 1] as const;

const DIA_MS = 86_400_000;

/** Día calendario (`AAAA-MM-DD`) en milisegundos UTC, ignorando la hora. */
function inicioDeDia(valor: Date | string): number {
  const texto =
    typeof valor === 'string' ? valor.slice(0, 10) : valor.toISOString().slice(0, 10);
  const ms = new Date(`${texto}T00:00:00.000Z`).getTime();
  if (Number.isNaN(ms)) throw new RangeError(`Fecha no válida: ${String(valor)}`);
  return ms;
}

/** Días calendario entre `hoy` y `fechaLimite` (positivo si la fecha aún no llega). */
export function diasHastaFechaLimite(fechaLimite: Date | string, hoy: Date | string): number {
  return Math.round((inicioDeDia(fechaLimite) - inicioDeDia(hoy)) / DIA_MS);
}

/**
 * Normaliza una lista de umbrales (quita no positivos y repetidos, ordena de menor a mayor).
 * Útil para parsear el parámetro configurable `DIAS_ALERTA` (p. ej. `"14,7,3,1"`).
 */
export function normalizarUmbrales(
  umbrales: Iterable<number> = UMBRALES_ALERTA,
): number[] {
  const limpios = [...new Set([...umbrales].filter((u) => Number.isFinite(u) && u > 0))];
  return limpios.sort((a, b) => a - b);
}

/**
 * Calcula el semáforo de la fecha límite:
 * - `VENCIDO` si la fecha ya pasó,
 * - `ALERTA` si los días restantes caen dentro del mayor umbral (y devuelve el umbral más
 *   cercano que la cubre, para graduar la urgencia),
 * - `NORMAL` en otro caso.
 */
export function semaforoFechaLimite(
  fechaLimite: Date | string,
  hoy: Date | string,
  umbrales: Iterable<number> = UMBRALES_ALERTA,
): SemaforoFechaLimite {
  const dias = diasHastaFechaLimite(fechaLimite, hoy);
  if (dias < 0) return { nivel: 'VENCIDO', dias, umbral: null };
  const ordenados = normalizarUmbrales(umbrales);
  const umbral = ordenados.find((u) => dias <= u) ?? null;
  return { nivel: umbral !== null ? 'ALERTA' : 'NORMAL', dias, umbral };
}
