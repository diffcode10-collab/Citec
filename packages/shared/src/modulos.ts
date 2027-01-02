/**
 * Módulos de acceso restringido (REQ-096). Quién entra a cada uno se decide por rol, con un check
 * en la pantalla de Usuarios; Gerencia siempre entra a todos.
 */
export const MODULOS_RESTRINGIDOS = ['ADMINISTRATIVO', 'GASTOS', 'ACTA_LIQUIDACION'] as const;
export type ModuloRestringido = (typeof MODULOS_RESTRINGIDOS)[number];

export const NOMBRE_MODULO: Record<ModuloRestringido, string> = {
  ADMINISTRATIVO: 'Control de cobro',
  GASTOS: 'Gastos',
  ACTA_LIQUIDACION: 'Acta de liquidación',
};

export const DESCRIPCION_MODULO: Record<ModuloRestringido, string> = {
  ADMINISTRATIVO: 'Control de cobro por servicio: acta, orden de compra, HES, factura y pago.',
  GASTOS: 'Rendición de viáticos y gastos: lo depositado, lo gastado y el saldo.',
  ACTA_LIQUIDACION:
    'Expediente que se envía a Solgas: acta, cotización, informe con fotos, anexos y legajo.',
};

/** Rol que nunca pierde el acceso: es quien administra los permisos. */
export const ROL_SIEMPRE_PERMITIDO = 'GERENCIA';

/** Permisos con los que nace cada módulo (los mismos que siembra la migración). */
export const ROLES_POR_DEFECTO_DEL_MODULO: Record<ModuloRestringido, readonly string[]> = {
  ADMINISTRATIVO: ['GERENCIA', 'COORDINACION', 'ADMINISTRACION'],
  GASTOS: ['GERENCIA', 'COORDINACION', 'ADMINISTRACION', 'ANALISTA'],
  ACTA_LIQUIDACION: ['GERENCIA', 'COORDINACION', 'ADMINISTRACION'],
};

export function esModuloRestringido(valor: unknown): valor is ModuloRestringido {
  return MODULOS_RESTRINGIDOS.includes(valor as ModuloRestringido);
}
