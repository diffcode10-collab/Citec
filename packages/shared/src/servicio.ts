/** Reglas puras del servicio: OT, código de acta, alerta de fecha límite y número de cotización. */

/** La OT siempre tiene exactamente 8 dígitos. */
export function esOtValida(ot: string): boolean {
  return /^\d{8}$/.test(ot);
}

export const SEPARADOR_ACTA = '-';

/**
 * Código de acta: identificador (N.° de instalación, o serie del tanque en rotación, cambio de
 * válvulas y recertificación) + código de servicio + activo + base + OT.
 * Es una sugerencia: el analista puede corregirlo a mano.
 */
export function armarCodigoActa(partes: {
  identificador: string;
  codigoServicio: string;
  activo: string;
  base: string;
  ot: string;
}): string {
  return [partes.identificador, partes.codigoServicio, partes.activo, partes.base, partes.ot]
    .map((parte) => parte.trim().toUpperCase())
    .filter(Boolean)
    .join(SEPARADOR_ACTA);
}

export type NivelAlerta = 'VENCIDO' | 'CRITICO' | 'PROXIMO' | 'EN_PLAZO';

export interface AlertaFechaLimite {
  nivel: NivelAlerta;
  /** Días calendario hasta la fecha límite; negativo si ya venció. */
  diasRestantes: number;
  /** Umbral de aviso alcanzado (14, 7, 3 o 1), o `null`. */
  umbral: number | null;
}

const MS_DIA = 86_400_000;
const soloFecha = (fecha: Date) =>
  Date.UTC(fecha.getUTCFullYear(), fecha.getUTCMonth(), fecha.getUTCDate());

/**
 * Semáforo de la fecha límite. «Vencido» no es un estado del servicio, es esta alerta.
 * `umbrales` son los días de anticipación configurados (por defecto 14, 7, 3 y 1).
 * Las fechas se comparan por día en UTC: pásalas como fecha sin hora.
 */
export function alertaFechaLimite(
  fechaLimite: Date,
  hoy: Date,
  umbrales: number[] = [14, 7, 3, 1],
): AlertaFechaLimite {
  const diasRestantes = Math.round((soloFecha(fechaLimite) - soloFecha(hoy)) / MS_DIA);
  if (diasRestantes < 0) return { nivel: 'VENCIDO', diasRestantes, umbral: null };

  const ordenados = [...umbrales].sort((a, b) => a - b);
  const umbral = ordenados.find((dias) => diasRestantes <= dias) ?? null;
  if (umbral === null) return { nivel: 'EN_PLAZO', diasRestantes, umbral };

  // Los dos umbrales más cercanos son críticos; los demás, próximos.
  const critico = ordenados.indexOf(umbral) < Math.min(2, ordenados.length);
  return { nivel: critico ? 'CRITICO' : 'PROXIMO', diasRestantes, umbral };
}

/**
 * Número de cotización a partir de un formato configurable.
 * Comodines: {BASE}, {AAAA}, {AA}, {MM} y {N…} (correlativo con tantos dígitos como letras N).
 */
export function formatearCotizacion(
  formato: string,
  datos: { base: string; fecha: Date; correlativo: number },
): string {
  const anio = String(datos.fecha.getUTCFullYear());
  const mes = String(datos.fecha.getUTCMonth() + 1).padStart(2, '0');
  return formato
    .replaceAll('{BASE}', datos.base)
    .replaceAll('{AAAA}', anio)
    .replaceAll('{AA}', anio.slice(2))
    .replaceAll('{MM}', mes)
    .replace(/\{(N+)\}/g, (_todo, enes: string) =>
      String(datos.correlativo).padStart(enes.length, '0'),
    );
}
