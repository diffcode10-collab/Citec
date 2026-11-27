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
