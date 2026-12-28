/** Vencimientos de mantenimiento de una instalación (REQ-121). */
export const TIPOS_VENCIMIENTO_INSTALACION = [
  'PREVENTIVO',
  'RECERTIFICACION',
  'INSPECCION',
] as const;
export type TipoVencimientoInstalacion = (typeof TIPOS_VENCIMIENTO_INSTALACION)[number];

export const NOMBRE_VENCIMIENTO_INSTALACION: Record<TipoVencimientoInstalacion, string> = {
  PREVENTIVO: 'Mantenimiento preventivo',
  RECERTIFICACION: 'Recertificación',
  INSPECCION: 'Inspección',
};
