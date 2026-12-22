import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { EstadoHomologacion, EstadoServicio } from '@citec/shared';
import { api } from './api';

/** Referencia breve a una base, actividad o catálogo. */
interface Ref {
  id: number;
  codigo: string;
  nombre: string;
}

/** Datos del servicio que muestra el módulo de Homologación (sin montos). */
export interface ServicioHomologacion {
  id: number;
  baseId: number;
  codigoActa: string;
  estado: EstadoServicio;
  fechaAsignacion: string;
  fechaLimite: string | null;
  fechaProgramada: string | null;
  requiereHomologacion: boolean;
  estadoHomologacion: EstadoHomologacion | null;
  anuladoEn: string | null;
  instalacion: { id: number; numero: string; razonSocial: string };
  base: Ref;
  actividad: Ref;
}

/** Fila de `GET /homologacion`: el servicio y el avance de sus requisitos vigentes. */
export interface FilaHomologacion extends ServicioHomologacion {
  requisitos: { total: number; subsanados: number };
}

export interface PaginaHomologacion {
  total: number;
  pagina: number;
  porPagina: number;
  datos: FilaHomologacion[];
}

export interface RequisitoHomologacion {
  id: number;
  servicioId: number;
  descripcion: string;
  observacion: string | null;
  /** Estado propio del requisito (REQ-072). */
  estado: EstadoHomologacion;
  /** `true` si está Concluido. */
  subsanado: boolean;
  subsanadoEn: string | null;
  creadoEn: string;
  actualizadoEn: string;
  anuladoEn: string | null;
  motivoAnulacion: string | null;
  creadoPor: { id: number; nombre: string } | null;
  subsanadoPor: { id: number; nombre: string } | null;
  sustento: {
    id: number;
    nombreOriginal: string;
    mime: string;
    tamanoBytes: number;
    anuladoEn: string | null;
  } | null;
}

export interface EntradaHomologacion {
  id: number;
  comentario: string | null;
  antes: unknown;
  despues: unknown;
  fecha: string;
  usuario: { id: number; nombre: string; rol?: string } | null;
}

/** `GET /homologacion/:servicioId`: requisitos (también anulados) e historial de la homologación. */
export interface DetalleHomologacion extends ServicioHomologacion {
  requisitos: RequisitoHomologacion[];
  historial: EntradaHomologacion[];
}

export interface FiltroHomologacion {
  baseId: number | null;
  estado: EstadoHomologacion | null;
  q: string;
  pagina: number;
  porPagina: number;
}

export function useHomologaciones(filtro: FiltroHomologacion) {
  return useQuery({
    queryKey: ['homologacion', 'lista', filtro],
    queryFn: () =>
      api.get<PaginaHomologacion>('/homologacion', {
        query: {
          baseId: filtro.baseId ?? undefined,
          estado: filtro.estado ?? undefined,
          q: filtro.q || undefined,
          pagina: filtro.pagina,
          porPagina: filtro.porPagina,
        },
      }),
    placeholderData: keepPreviousData,
  });
}

export function useHomologacion(servicioId: number | null) {
  return useQuery({
    queryKey: ['homologacion', 'detalle', servicioId],
    queryFn: () => api.get<DetalleHomologacion>(`/homologacion/${servicioId}`),
    enabled: servicioId !== null && Number.isFinite(servicioId),
  });
}
