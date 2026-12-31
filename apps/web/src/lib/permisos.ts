import type { Rol } from './sesion';

/** Roles que administran maestros, parámetros y usuarios (coincide con ROLES_ADMIN de la API). */
const ROLES_ADMIN: readonly Rol[] = ['GERENCIA', 'COORDINACION'];

/** Roles que registran y editan la operación diaria (coincide con ROLES_OPERACION de la API). */
const ROLES_OPERACION: readonly Rol[] = ['GERENCIA', 'COORDINACION', 'SUPERVISOR', 'ANALISTA'];

/** `true` si el rol puede administrar los maestros (catálogos, tarifario, usuarios…). */
export function puedeAdministrar(rol: Rol | undefined): boolean {
  return rol !== undefined && ROLES_ADMIN.includes(rol);
}

/** Roles que eliminan registros sin uso (coincide con ROLES_ELIMINAR de la API, REQ-094). */
const ROLES_ELIMINAR: readonly Rol[] = ['GERENCIA', 'ADMINISTRACION', 'COORDINACION'];

/** `true` si el rol puede eliminar materiales, actividades, partidas y servicios sin uso. */
export function puedeEliminar(rol: Rol | undefined): boolean {
  return rol !== undefined && ROLES_ELIMINAR.includes(rol);
}

/** `true` si el rol puede registrar y editar la operación (personal, instalaciones…). */
export function puedeOperar(rol: Rol | undefined): boolean {
  return rol !== undefined && ROLES_OPERACION.includes(rol);
}

/** `true` si el rol marca la grúa de un servicio como contratada (REQ-147). */
export function puedeContratarGrua(rol: Rol | undefined): boolean {
  return rol === 'GERENCIA' || rol === 'COORDINACION' || rol === 'ANALISTA';
}

/** Roles que ven y operan las tres bases (coincide con ROLES_GLOBALES de la API). */
const ROLES_GLOBALES: readonly Rol[] = ['GERENCIA', 'COORDINACION', 'ADMINISTRACION'];

/** `true` si el rol ve las tres bases (por ejemplo, los lotes de importación de Solgas). */
export function esRolGlobal(rol: Rol | undefined): boolean {
  return rol !== undefined && ROLES_GLOBALES.includes(rol);
}

/** Roles que ven el módulo de Homologación (coincide con ROLES_HOMOLOGACION de la API). */
export const ROLES_HOMOLOGACION: readonly Rol[] = [
  'GERENCIA',
  'COORDINACION',
  'SUPERVISOR',
  'ANALISTA',
  'SOMA',
];

/** Cambian el estado de la homologación y subsanan requisitos (ROLES_GESTION_HOMOLOGACION). */
const ROLES_GESTION_HOMOLOGACION: readonly Rol[] = ['GERENCIA', 'COORDINACION', 'SOMA'];

/** `true` si el rol mueve el estado de la homologación y subsana requisitos (SOMA, REQ-056). */
export function puedeGestionarHomologacion(rol: Rol | undefined): boolean {
  return rol !== undefined && ROLES_GESTION_HOMOLOGACION.includes(rol);
}

/** `true` si el rol reabre lo concluido, con motivo: Gerencia y Coordinación (REQ-072). */
export function puedeReabrirHomologacion(rol: Rol | undefined): boolean {
  return rol === 'GERENCIA' || rol === 'COORDINACION';
}

/** `true` si el rol registra, corrige y anula requisitos de homologación (el analista). */
export function puedeRegistrarRequisitos(rol: Rol | undefined): boolean {
  return puedeOperar(rol);
}

/** `true` si el rol ve montos (valorizaciones, tarifas, reportes, tablero). El SOMA no (REQ-056). */
export function puedeVerMontos(rol: Rol | undefined): boolean {
  return rol !== undefined && rol !== 'SOMA';
}
