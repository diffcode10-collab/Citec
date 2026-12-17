import { useQuery, type QueryClient } from '@tanstack/react-query';
import type { CampoControlSolgas, EstadoLiquidacion } from '@citec/shared';
import { api } from './api';
import { descargarArchivo } from './archivos';

/**
 * Contrato de `/api/servicios/:id/control-solgas` y del acta de liquidación (REQ-068): datos de
 * cobro de Solgas del servicio valorizado y su estado de liquidación. Los montos llegan como
 * texto Decimal.
 */

export interface ControlSolgas {
  /** `AAAA-MM-DD`. */
  fechaEnvio: string | null;
  numeroAfiGasto: string | null;
  tipoTrabajo: string | null;
  solped: string | null;
  ordenCompra: string | null;
  hes: string | null;
  actualizadoEn: string;
}

export interface ResumenControlSolgas {
  servicioId: number;
  codigoActa: string;
  anulado: boolean;
  /** `true` si el servicio tiene valorización FINAL. */
  valorizado: boolean;
  montoFinal: string | null;
  montoPresentado: string | null;
  montoAprobado: string | null;
  /** Versión que imprime el acta: la última FINAL. */
  versionFinal: {
    id: number;
    numero: number;
    ingresoUsd: string;
    validadoEn: string | null;
  } | null;
  /** AFI o GASTO, según la importación de Solgas. */
  clasificacion: { codigo: string; nombre: string } | null;
  estado: EstadoLiquidacion | null;
  control: ControlSolgas | null;
}

/** Cuerpo de `PATCH .../control-solgas`: solo los campos que cambian (`null` quita el dato). */
export type CambiosControlSolgas = Partial<Record<CampoControlSolgas, string | null>> & {
  motivo?: string;
};

export function claveControlSolgas(servicioId: number) {
  return ['control-solgas', servicioId] as const;
}

export function useControlSolgas(servicioId: number, habilitado = true) {
  return useQuery({
    queryKey: claveControlSolgas(servicioId),
    queryFn: () => api.get<ResumenControlSolgas>(`/servicios/${servicioId}/control-solgas`),
    enabled: habilitado && Number.isFinite(servicioId),
  });
}

export const accionesControlSolgas = {
  guardar: (servicioId: number, cambios: CambiosControlSolgas) =>
    api.patch<ResumenControlSolgas>(`/servicios/${servicioId}/control-solgas`, cambios),
};

/** Tras guardar: el resumen del servicio, la bolsa (filtro por liquidación) y el panel. */
export async function refrescarControlSolgas(queryClient: QueryClient, servicioId: number) {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: claveControlSolgas(servicioId) }),
    queryClient.invalidateQueries({ queryKey: ['servicios'] }),
    queryClient.invalidateQueries({ queryKey: ['tablero'] }),
  ]);
}

/** Descarga el PDF del acta de liquidación (con la última versión FINAL). */
export function descargarActaLiquidacion(servicioId: number, codigoActa: string): Promise<void> {
  const nombre = `acta-liquidacion-${codigoActa.replace(/[^\w.-]+/g, '_')}.pdf`;
  return descargarArchivo(`/servicios/${servicioId}/acta-liquidacion/pdf`, nombre);
}
