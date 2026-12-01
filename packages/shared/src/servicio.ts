/** Reglas puras del servicio: OT, código de acta y número de cotización. La alerta de fecha límite está en alertas.ts. */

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
