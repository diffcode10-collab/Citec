/** Roles de usuario (coinciden con el enum `Rol` de la API) y su nombre visible. */
export const ROLES = [
  'GERENCIA',
  'COORDINACION',
  'SUPERVISOR',
  'ANALISTA',
  'PRACTICANTE',
  'ALMACEN',
  'ADMINISTRACION',
  'SOMA',
  'CAMPO',
] as const;

export type Rol = (typeof ROLES)[number];

export const NOMBRE_ROL: Record<Rol, string> = {
  GERENCIA: 'Gerencia',
  COORDINACION: 'Coordinación',
  SUPERVISOR: 'Supervisor',
  ANALISTA: 'Analista',
  PRACTICANTE: 'Practicante',
  ALMACEN: 'Almacén',
  ADMINISTRACION: 'Administración',
  SOMA: 'SOMA',
  CAMPO: 'Campo (app)',
};
