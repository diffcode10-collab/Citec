import type { Rol } from './sesion';

/** Roles que administran maestros, parámetros y usuarios (coincide con ROLES_ADMIN de la API). */
const ROLES_ADMIN: readonly Rol[] = ['GERENCIA', 'COORDINACION'];

/** Roles que registran y editan la operación diaria (coincide con ROLES_OPERACION de la API). */
const ROLES_OPERACION: readonly Rol[] = ['GERENCIA', 'COORDINACION', 'SUPERVISOR', 'ANALISTA'];

/** `true` si el rol puede administrar los maestros (catálogos, tarifario, usuarios…). */
export function puedeAdministrar(rol: Rol | undefined): boolean {
  return rol !== undefined && ROLES_ADMIN.includes(rol);
}

/** `true` si el rol puede registrar y editar la operación (personal, instalaciones…). */
export function puedeOperar(rol: Rol | undefined): boolean {
  return rol !== undefined && ROLES_OPERACION.includes(rol);
}

/** Roles que ven y operan las tres bases (coincide con ROLES_GLOBALES de la API). */
const ROLES_GLOBALES: readonly Rol[] = ['GERENCIA', 'COORDINACION', 'ADMINISTRACION'];

/** `true` si el rol ve las tres bases (por ejemplo, los lotes de importación de Solgas). */
export function esRolGlobal(rol: Rol | undefined): boolean {
  return rol !== undefined && ROLES_GLOBALES.includes(rol);
}
