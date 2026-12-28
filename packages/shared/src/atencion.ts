/**
 * Alertas de atención del servicio (REQ-120): programado sin inicio, ejecutado sin evidencias y
 * ejecutado sin acta definitiva. Código puro: la hora se recibe como argumento.
 */
import { faltaEnCasillero, type EstadoDeCasillero } from './plantilla-informe';

export const TIPOS_ATENCION = ['SIN_INICIO', 'SIN_EVIDENCIAS', 'ACTA_PENDIENTE'] as const;
export type TipoAtencion = (typeof TIPOS_ATENCION)[number];

export const NOMBRE_ATENCION: Record<TipoAtencion, string> = {
  SIN_INICIO: 'Sin inicio',
  SIN_EVIDENCIAS: 'Sin evidencias',
  ACTA_PENDIENTE: 'Acta pendiente',
};

/**
 * `true` si ya pasó la hora programada (de Lima) más la tolerancia y el día no se inició. Un día
 * sin hora cuenta desde que termina.
 */
export function sinInicio(
  dia: { fecha: string; horaInicio: string | null },
  ahora: Date,
  toleranciaMinutos: number,
): boolean {
  const previsto = Date.parse(`${dia.fecha.slice(0, 10)}T${dia.horaInicio ?? '23:59'}:00-05:00`);
  return ahora.getTime() > previsto + toleranciaMinutos * 60_000;
}

/**
 * Qué evidencias le faltan a un servicio ejecutado; `null` si no falta nada. Sin casilleros
 * obligatorios basta con que tenga una foto.
 */
export function faltanEvidencias(casilleros: readonly EstadoDeCasillero[]): string | null {
  const conFoto = casilleros.some((c) => c.fotos > 0 || (c.modo === 'VIDEO' && c.verificado));
  if (!conFoto) return 'No tiene ninguna foto';
  const incompletos = casilleros.filter((c) => faltaEnCasillero(c) !== null).length;
  if (incompletos === 0) return null;
  return incompletos === 1
    ? 'Falta completar 1 evidencia obligatoria'
    : `Falta completar ${incompletos} evidencias obligatorias`;
}
