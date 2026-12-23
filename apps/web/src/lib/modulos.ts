import type { ModuloRestringido } from '@citec/shared';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';

export const CLAVE_MIS_MODULOS = ['permisos-modulos', 'mios'] as const;

/**
 * Módulos de acceso restringido que ve el usuario (REQ-096). Los asigna Gerencia por rol en la
 * pantalla de Usuarios; la API valida lo mismo en cada petición.
 */
export function useMisModulos() {
  const { usuario } = useAuth();
  const consulta = useQuery({
    queryKey: [...CLAVE_MIS_MODULOS, usuario?.id ?? null],
    queryFn: () => api.get<{ modulos: ModuloRestringido[] }>('/permisos-modulos/mios'),
    enabled: usuario !== null,
    staleTime: 60_000,
  });
  return { modulos: consulta.data?.modulos ?? [], cargando: consulta.isPending };
}
