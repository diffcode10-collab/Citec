/**
 * Estados del servicio acordados con CITEC. «Vencido» no es un estado:
 * es una alerta que se calcula con la fecha límite.
 */
export const ESTADOS_SERVICIO = [
  'PENDIENTE',
  'PROGRAMADO',
  'REPROGRAMADO',
  'EJECUTADO',
  'OBSERVADO',
  'CANCELADO',
] as const;

export type EstadoServicio = (typeof ESTADOS_SERVICIO)[number];
