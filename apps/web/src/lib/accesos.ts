import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './api';

export interface SesionAbierta {
  id: string;
  ip: string | null;
  agente: string | null;
  creadaEn: string;
  ultimoUsoEn: string;
  actual: boolean;
}

export type ResultadoAcceso =
  | 'INGRESO'
  | 'INGRESO_TEMPORAL'
  | 'CLAVE_INCORRECTA'
  | 'CUENTA_BLOQUEADA'
  | 'USUARIO_INACTIVO'
  | 'CANAL_INCORRECTO'
  | 'RECUPERACION_ENVIADA'
  | 'RECUPERACION_FALLIDA'
  | 'RECUPERACION_SIN_CORREO';

export interface RegistroAcceso {
  id: number;
  resultado: ResultadoAcceso;
  ip: string | null;
  agente: string | null;
  fecha: string;
}

export const NOMBRE_RESULTADO: Record<ResultadoAcceso, string> = {
  INGRESO: 'Ingresó',
  INGRESO_TEMPORAL: 'Ingresó con contraseña temporal',
  CLAVE_INCORRECTA: 'Contraseña incorrecta',
  CUENTA_BLOQUEADA: 'Intento con la cuenta bloqueada',
  USUARIO_INACTIVO: 'Intento con el usuario inactivo',
  CANAL_INCORRECTO: 'Entró por donde no le toca (web o app)',
  RECUPERACION_ENVIADA: 'Contraseña temporal enviada',
  RECUPERACION_FALLIDA: 'No se pudo enviar la temporal',
  RECUPERACION_SIN_CORREO: 'Pidió recuperar, pero no tiene correo',
};

/** «Chrome en Windows», a partir de lo que declara el navegador. */
export function nombreEquipo(agente: string | null): string {
  if (!agente) return 'Equipo desconocido';
  if (/^Dart\//i.test(agente)) return 'App de campo';
  const navegador = /Edg(e|A|iOS)?\//.test(agente)
    ? 'Edge'
    : /OPR\//.test(agente)
      ? 'Opera'
      : /Firefox\/|FxiOS\//.test(agente)
        ? 'Firefox'
        : /Chrome\/|CriOS\//.test(agente)
          ? 'Chrome'
          : /Safari\//.test(agente)
            ? 'Safari'
            : null;
  const sistema = /Android/.test(agente)
    ? 'Android'
    : /iPhone|iPad/.test(agente)
      ? 'iPhone o iPad'
      : /Windows/.test(agente)
        ? 'Windows'
        : /Mac OS X/.test(agente)
          ? 'Mac'
          : /Linux|CrOS/.test(agente)
            ? 'Linux'
            : null;
  if (navegador && sistema) return `${navegador} en ${sistema}`;
  return navegador ?? sistema ?? 'Equipo desconocido';
}

const CLAVE_MIS_SESIONES = ['auth', 'sesiones'] as const;

export function useMisSesiones(activa: boolean) {
  return useQuery({
    queryKey: CLAVE_MIS_SESIONES,
    queryFn: () => api.get<SesionAbierta[]>('/auth/sesiones'),
    enabled: activa,
  });
}

/** Cierra una sesión propia o, sin id, todas menos la actual. */
export function useCerrarMisSesiones() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string | null) =>
      api.post(id ? `/auth/sesiones/${id}/cerrar` : '/auth/sesiones/cerrar-otras'),
    onSettled: () => queryClient.invalidateQueries({ queryKey: CLAVE_MIS_SESIONES }),
  });
}

export function useAccesosDeUsuario(usuarioId: number | null) {
  return useQuery({
    queryKey: ['usuarios', usuarioId, 'accesos'],
    queryFn: () =>
      api.get<{ sesiones: SesionAbierta[]; registros: RegistroAcceso[] }>(
        `/usuarios/${usuarioId}/accesos`,
      ),
    enabled: usuarioId !== null,
  });
}
