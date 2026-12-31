import type { EstadoEntrega, TipoMovimientoStock } from '@citec/shared';
import { type QueryClient, useQuery } from '@tanstack/react-query';
import { api } from './api';
import type { ResultadoImportacion } from './archivos';

/** Almacén (REQ-116): entregas por servicio, movimientos y pedido sugerido. Decimales como texto. */

export interface EntregaServicio {
  id: number;
  codigoActa: string;
  razonSocial: string;
  /** Días programados en el rango. */
  dias: string[];
  estado: EstadoEntrega;
  materiales: number;
  pendientes: number;
  /** Materiales escritos a mano en la ficha: no tienen stock. */
  porVerificar: string[];
}

export interface MovimientoStock {
  id: number;
  tipo: TipoMovimientoStock;
  cantidad: string;
  fecha: string;
  referencia: string | null;
  motivo: string | null;
  creadoEn: string;
  anuladoEn: string | null;
  motivoAnulacion: string | null;
  material: { id: number; codigo: string; descripcion: string; unidad: string };
  base: { id: number; codigo: string; nombre: string };
  servicio: {
    id: number;
    codigoActa: string;
    instalacion: { numero: string; razonSocial: string };
  } | null;
  registradoPor: { id: number; nombre: string } | null;
}

export interface LineaMaterialServicio {
  materialId: number;
  codigo: string | null;
  descripcion: string;
  unidad: string | null;
  requerido: string;
  entregado: string;
  pendiente: string;
  stock: string | null;
  fechaConteo: string | null;
}

export interface MaterialDelServicio {
  servicio: { id: number; codigoActa: string; base: { id: number; nombre: string } };
  lineas: LineaMaterialServicio[];
  porVerificar: string[];
  movimientos: MovimientoStock[];
}

export interface PedidoSugerido {
  fechaCosto: string;
  lineas: {
    materialId: number;
    codigo: string | null;
    descripcion: string;
    unidad: string | null;
    baseId: number;
    base: string;
    requerido: string;
    stock: string | null;
    minimo: string | null;
    pedir: string;
    /** `null` si el material no tiene precio vigente. */
    valorUsd: string | null;
  }[];
  valorUsd: string;
  sinPrecio: number;
  porVerificar: string[];
}

/** Respuesta de `POST /stock-materiales/movimientos/importar` (REQ-157). */
export interface ResultadoImportacionIngresos extends ResultadoImportacion {
  /** Ingresos nuevos de cada base. */
  porBase: { base: string; ingresos: number }[];
  /** De los nuevos, los de fecha anterior al último conteo: no cambian el stock. */
  antesDelConteo: number;
}

/** Stock de la base, de `GET /stock-materiales`. */
interface ExistenciaBase {
  materialId: number;
  stock: string | null;
}

export interface RangoAlmacen {
  baseId: number | null;
  desde: string;
  hasta: string;
}

const CLAVE = ['stock-materiales'] as const;

const rangoValido = ({ baseId, desde, hasta }: RangoAlmacen) =>
  baseId !== null && desde !== '' && hasta !== '' && desde <= hasta;

const consultaRango = ({ baseId, desde, hasta }: RangoAlmacen) => ({
  baseId: baseId ?? undefined,
  desde,
  hasta,
});

export function useEntregas(rango: RangoAlmacen) {
  return useQuery({
    queryKey: [...CLAVE, 'entregas', rango],
    queryFn: () =>
      api.get<EntregaServicio[]>('/stock-materiales/entregas', { query: consultaRango(rango) }),
    enabled: rangoValido(rango),
  });
}

export function useMovimientosStock(baseId: number | null) {
  return useQuery({
    queryKey: [...CLAVE, 'movimientos', { baseId }],
    queryFn: () =>
      api.get<MovimientoStock[]>('/stock-materiales/movimientos', {
        query: { baseId: baseId ?? undefined },
      }),
    enabled: baseId !== null,
  });
}

export function usePedidoSugerido(rango: RangoAlmacen) {
  return useQuery({
    queryKey: [...CLAVE, 'pedido', rango],
    queryFn: () =>
      api.get<PedidoSugerido>('/requerimiento-materiales/pedido', { query: consultaRango(rango) }),
    enabled: rangoValido(rango),
  });
}

export function useMaterialDelServicio(servicioId: number | null) {
  return useQuery({
    queryKey: [...CLAVE, 'servicio', servicioId],
    queryFn: () => api.get<MaterialDelServicio>(`/stock-materiales/servicios/${servicioId}`),
    enabled: servicioId !== null,
  });
}

export function useStockDeBase(baseId: number | null) {
  return useQuery({
    queryKey: [...CLAVE, 'base', baseId],
    queryFn: () =>
      api.get<ExistenciaBase[]>('/stock-materiales', { query: { baseId: baseId ?? undefined } }),
    enabled: baseId !== null,
  });
}

/** Un movimiento cambia el stock, el requerimiento y la nota diaria. */
export function refrescarAlmacen(queryClient: QueryClient) {
  return Promise.all(
    [CLAVE, ['requerimiento-materiales'], ['programacion']].map((queryKey) =>
      queryClient.invalidateQueries({ queryKey }),
    ),
  );
}
