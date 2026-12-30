import {
  createParamDecorator,
  ExecutionContext,
  ForbiddenException,
  SetMetadata,
} from '@nestjs/common';
import type { ModuloRestringido } from '@citec/shared';
import { Rol } from '../generated/prisma/enums.js';

/** Usuario autenticado, tal como viaja en el token de acceso. */
export interface UsuarioSesion {
  id: number;
  usuario: string;
  nombre: string;
  rol: Rol;
  /** Bases asignadas (ids y códigos). Los roles globales ven todas igualmente. */
  baseIds: number[];
  bases: string[];
  /** Ficha de personal del usuario de campo (REQ-101); los demás roles no la tienen. */
  personaId?: number | null;
  /** Sesión con la que llega la petición (REQ-128). */
  sesionId?: string;
}

export const CLAVE_PUBLICO = 'publico';
/** Marca una ruta que no exige sesión (login, refresh, health). */
export const Publico = () => SetMetadata(CLAVE_PUBLICO, true);

export const CLAVE_TEMPORAL = 'permiteClaveTemporal';
/** Ruta que se puede usar aunque falte cambiar la contraseña temporal (REQ-128). */
export const PermiteClaveTemporal = () => SetMetadata(CLAVE_TEMPORAL, true);

export const CLAVE_ROLES = 'roles';
/** Restringe la ruta a los roles indicados. Sin este decorador basta con tener sesión. */
export const Roles = (...roles: Rol[]) => SetMetadata(CLAVE_ROLES, roles);

export const CLAVE_CAMPO = 'campo';
/**
 * Marca las rutas de la app de campo (REQ-101). El rol CAMPO **solo** entra a rutas con esta
 * marca: el resto de la API le responde 403 aunque la ruta no declare roles.
 */
export const Campo = () => SetMetadata(CLAVE_CAMPO, true);

export const CLAVE_MODULO = 'modulo';
/**
 * Restringe la ruta a los roles con permiso sobre un módulo de acceso restringido (REQ-096).
 * El permiso se lee de la base de datos: lo asigna Gerencia en la pantalla de Usuarios.
 */
export const Modulo = (modulo: ModuloRestringido) => SetMetadata(CLAVE_MODULO, modulo);

/** Inyecta el usuario autenticado en el controlador. */
export const UsuarioActual = createParamDecorator(
  (_data: unknown, contexto: ExecutionContext): UsuarioSesion =>
    contexto.switchToHttp().getRequest().usuario,
);

/** Roles que ven y operan las tres bases. */
export const ROLES_GLOBALES: Rol[] = [Rol.GERENCIA, Rol.COORDINACION, Rol.ADMINISTRACION];

/** Roles que administran maestros, parámetros y usuarios. */
export const ROLES_ADMIN: Rol[] = [Rol.GERENCIA, Rol.COORDINACION];

/**
 * Roles que eliminan registros sin uso (REQ-094): materiales, actividades, partidas y servicios
 * que nunca se usaron.
 */
export const ROLES_ELIMINAR: Rol[] = [Rol.GERENCIA, Rol.ADMINISTRACION, Rol.COORDINACION];

/** Roles que registran y editan la operación diaria. */
export const ROLES_OPERACION: Rol[] = [
  Rol.GERENCIA,
  Rol.COORDINACION,
  Rol.SUPERVISOR,
  Rol.ANALISTA,
];

/**
 * Roles que ven montos (valorizaciones, tarifas, costos, reportes y tablero). El SOMA solo
 * gestiona la homologación: no ve dinero (REQ-056).
 */
export const ROLES_CON_MONTOS: Rol[] = Object.values(Rol).filter((rol) => rol !== Rol.SOMA);

/** Roles que ven el módulo de Homologación (REQ-056). */
export const ROLES_HOMOLOGACION: Rol[] = [
  Rol.GERENCIA,
  Rol.COORDINACION,
  Rol.SUPERVISOR,
  Rol.ANALISTA,
  Rol.SOMA,
];

/** Roles que cambian el estado de la homologación y subsanan sus requisitos. */
export const ROLES_GESTION_HOMOLOGACION: Rol[] = [Rol.GERENCIA, Rol.COORDINACION, Rol.SOMA];

/** Reabren lo concluido (requisito u homologación), con motivo (REQ-072). */
export const ROLES_REABRIR_HOMOLOGACION: Rol[] = [Rol.GERENCIA, Rol.COORDINACION];

/** Roles que registran, corrigen y anulan los requisitos de homologación (el analista). */
export const ROLES_REQUISITOS_HOMOLOGACION: Rol[] = ROLES_OPERACION;

export function esGlobal(usuario: UsuarioSesion): boolean {
  return ROLES_GLOBALES.includes(usuario.rol);
}

/**
 * Filtro de Prisma por base para listados: `where: { ...filtroBase(usuario) }`.
 * Los roles globales no filtran; el resto solo ve sus bases.
 */
export function filtroBase(usuario: UsuarioSesion): { baseId?: { in: number[] } } {
  return esGlobal(usuario) ? {} : { baseId: { in: usuario.baseIds } };
}

/** Lanza 403 si el usuario no puede operar sobre la base indicada. */
export function exigirBase(usuario: UsuarioSesion, baseId: number): void {
  if (!esGlobal(usuario) && !usuario.baseIds.includes(baseId)) {
    throw new ForbiddenException('No tienes permiso sobre esta base');
  }
}
