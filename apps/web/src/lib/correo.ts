/** Configuración del correo y de los avisos desde el sistema (REQ-110). */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './api';

export interface ServidorCorreo {
  activo: boolean;
  host: string;
  puerto: number;
  usuario: string | null;
  remitenteNombre: string;
  remitenteCorreo: string;
  tieneClave: boolean;
  /** `false`: la contraseña guardada ya no se puede leer y hay que volver a escribirla. */
  claveLegible: boolean;
  actualizadoEn: string;
  actualizadoPor: string | null;
}

export interface ConfiguracionServidor {
  origen: 'SISTEMA' | 'SERVIDOR' | 'NINGUNO';
  puertos: number[];
  servidor: ServidorCorreo | null;
}

export interface GuardarServidor {
  activo: boolean;
  host: string;
  puerto: number;
  usuario: string | null;
  /** Solo si se escribe una nueva. */
  clave?: string;
  remitenteNombre: string;
  remitenteCorreo: string;
}

export interface AjusteAviso {
  tipo: string;
  nombre: string;
  descripcion: string;
  activo: boolean;
  correosAdicionales: string;
}

export interface AjustesAvisos {
  avisos: AjusteAviso[];
  bases: { id: number; codigo: string; nombre: string; correoSupervisorSolgas: string | null }[];
}

const CLAVE_SERVIDOR = ['correo', 'servidor'] as const;
const CLAVE_AVISOS = ['correo', 'avisos'] as const;

export function useServidorCorreo() {
  return useQuery({
    queryKey: CLAVE_SERVIDOR,
    queryFn: () => api.get<ConfiguracionServidor>('/notificaciones/servidor'),
  });
}

export function useGuardarServidor() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (datos: GuardarServidor) =>
      api.put<ConfiguracionServidor>('/notificaciones/servidor', datos),
    onSuccess: (datos) => queryClient.setQueryData(CLAVE_SERVIDOR, datos),
  });
}

export function useAjustesAvisos() {
  return useQuery({
    queryKey: CLAVE_AVISOS,
    queryFn: () => api.get<AjustesAvisos>('/notificaciones/avisos'),
  });
}

export function useEditarAviso() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      tipo,
      ...datos
    }: {
      tipo: string;
      activo?: boolean;
      correosAdicionales?: string;
    }) => api.patch<AjustesAvisos>(`/notificaciones/avisos/${tipo}`, datos),
    onSuccess: (datos) => queryClient.setQueryData(CLAVE_AVISOS, datos),
  });
}

export function useEditarSupervisor() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ baseId, correo }: { baseId: number; correo: string }) =>
      api.patch<AjustesAvisos>(`/notificaciones/supervisores/${baseId}`, { correo }),
    onSuccess: (datos) => queryClient.setQueryData(CLAVE_AVISOS, datos),
  });
}
