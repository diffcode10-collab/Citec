import type { CodigoBase } from '@citec/shared';

export const ROLES = [
  'GERENCIA',
  'COORDINACION',
  'SUPERVISOR',
  'ANALISTA',
  'PRACTICANTE',
  'ALMACEN',
  'ADMINISTRACION',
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
};

export interface Usuario {
  id: string;
  usuario: string;
  nombre: string;
  rol: Rol;
  bases: CodigoBase[];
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

export function limpiarSesion() {
  if (sesion !== SIN_SESION) publicar(SIN_SESION);
}
