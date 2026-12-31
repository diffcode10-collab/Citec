import { BASES, type CodigoBase } from '@citec/shared';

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

/**
 * Roles que usan el sistema web. El rol CAMPO es de los técnicos de cuadrilla: solo entra por la app de
 * campo (REQ-101), así que no lleva permisos de módulos.
 */
export const ROLES_OFICINA: readonly Rol[] = ROLES.filter((rol) => rol !== 'CAMPO');

export interface Usuario {
  id: string;
  usuario: string;
  nombre: string;
  rol: Rol;
  bases: CodigoBase[];
  /**
   * La API lo envía en el login y al renovar la sesión: usuario nuevo, clave restablecida
   * o administrador inicial. Mientras sea `true`, la app solo deja entrar a `/cuenta`.
   */
  debeCambiarClave?: boolean;
}

export interface Sesion {
  /** Token de acceso. Vive solo en memoria: nunca en localStorage. */
  token: string | null;
  usuario: Usuario | null;
}

const SIN_SESION: Sesion = { token: null, usuario: null };

let sesion: Sesion = SIN_SESION;
const oyentes = new Set<() => void>();

function publicar(nueva: Sesion) {
  sesion = nueva;
  oyentes.forEach((oyente) => oyente());
}

export function obtenerSesion(): Sesion {
  return sesion;
}

export function suscribirSesion(oyente: () => void): () => void {
  oyentes.add(oyente);
  return () => oyentes.delete(oyente);
}

export function establecerSesion(token: string, usuario: Usuario) {
  publicar({ token, usuario });
}

export function establecerToken(token: string) {
  publicar({ ...sesion, token });
}

/** Nombres de las bases del usuario, para mostrarlos («Norte, Lima»). */
export function nombresDeBases(usuario: Usuario): string {
  if (usuario.bases.length === 0) return 'Sin base asignada';
  return usuario.bases
    .map((codigo) => BASES.find((base) => base.codigo === codigo)?.nombre ?? codigo)
    .join(', ');
}

/** Actualiza datos del usuario en sesión (p. ej., tras cambiar la clave) sin tocar el token. */
export function actualizarUsuario(cambios: Partial<Usuario>) {
  if (sesion.usuario) publicar({ ...sesion, usuario: { ...sesion.usuario, ...cambios } });
}

/** `true` si el usuario en sesión debe cambiar su clave antes de seguir. */
export function debeCambiarClave(usuario: Usuario | null | undefined): boolean {
  return usuario?.debeCambiarClave === true;
}

/** Solo se vuelve a rutas internas de la app: evita redirecciones a otros sitios. */
export function destinoSeguro(destino: string | undefined): string {
  if (!destino || !destino.startsWith('/') || destino.startsWith('//')) return '/';
  if (destino.startsWith('/login')) return '/';
  return destino;
}

export function limpiarSesion() {
  if (sesion !== SIN_SESION) publicar(SIN_SESION);
}
