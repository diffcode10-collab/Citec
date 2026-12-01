import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { EstadoHomologacion, EstadoServicio, Prioridad } from '@citec/shared';
import { api } from './api';

/** Base operativa, tal como la devuelve `GET /api/bases`. */
export interface Base {
  id: number;
  codigo: string;
  nombre: string;
}

/** Catálogo con su conteo, de `GET /api/catalogos`. */
export interface TipoCatalogoResumen {
  tipo: string;
  nombre: string;
  cantidad: number;
  activos: number;
}

/** Valor de un catálogo, de `GET /api/catalogos/:tipo`. */
export interface CatalogoItem {
  id: number;
  tipo: string;
  codigo: string;
  nombre: string;
  descripcion: string | null;
  orden: number;
  activo: boolean;
  creadoEn: string;
  enUso: boolean;
  /** Solo en «Servicios de Solgas»: actividad principal a la que corresponde (REQ-050). */
  actividadId?: number | null;
  actividad?: RefCatalogo | null;
}

/** Referencia breve a un ítem de catálogo embebido en otra entidad. */
export interface RefCatalogo {
  id: number;
  codigo: string;
  nombre: string;
}

/** Bases activas. Se usan para los selectores de base en toda la app. */
export function useBases() {
  return useQuery({
    queryKey: ['bases'],
    queryFn: () => api.get<Base[]>('/bases'),
    staleTime: 5 * 60_000,
  });
}

/**
 * Valores de un catálogo. Por defecto solo los activos (para selectores).
 * Pasa `tipo = ''` para no consultar (por ejemplo, mientras no se elige un tipo).
 */
export function useCatalogoItems(tipo: string, soloActivos = true) {
  return useQuery({
    queryKey: ['catalogo', tipo, { soloActivos }],
    queryFn: () =>
      api.get<CatalogoItem[]>(`/catalogos/${tipo}`, {
        query: soloActivos ? { activo: true } : undefined,
      }),
    enabled: tipo !== '',
    staleTime: 60_000,
  });
}

/** Actividad principal, de `GET /api/actividades`. Solo el subconjunto que usan los selectores. */
export interface ActividadRef {
  id: number;
  codigo: string;
  nombre: string;
  usaSerieTanque: boolean;
  codigoServicioId: number | null;
  activoActaId: number | null;
  /** Códigos de catálogo con los que se arma el código de acta. */
  codigoServicio?: RefCatalogo | null;
  activoActa?: RefCatalogo | null;
}

/** Actividades activas, para los selectores (por ejemplo, al registrar un servicio). */
export function useActividades(soloActivas = true) {
  return useQuery({
    queryKey: ['actividades', { activo: soloActivas }],
    queryFn: () =>
      api.get<ActividadRef[]>('/actividades', {
        query: soloActivas ? { activo: true } : undefined,
      }),
    staleTime: 60_000,
  });
}

/** Cuadrilla, de `GET /api/cuadrillas`. Solo el subconjunto que usan los selectores. */
export interface CuadrillaRef {
  id: number;
  codigo: string;
  nombre: string | null;
  baseId: number;
}

/**
 * Cuadrillas activas de una base, para reasignar un servicio.
 * Pasa `baseId = null` para no consultar (por ejemplo, mientras no se conoce la base).
 */
export function useCuadrillas(baseId: number | null, soloActivas = true) {
  return useQuery({
    queryKey: ['cuadrillas', { baseId, activo: soloActivas }],
    queryFn: () =>
      api.get<CuadrillaRef[]>('/cuadrillas', {
        query: { baseId: baseId ?? undefined, activo: soloActivas ? true : undefined },
      }),
    enabled: baseId !== null,
    staleTime: 60_000,
  });
}

/** Condición horaria, de `GET /api/condiciones-horarias`. El recargo llega como texto. */
export interface CondicionHorariaRef {
  id: number;
  codigo: string;
  nombre: string;
  recargoPorcentaje: string;
  activo: boolean;
}

/** Condiciones horarias activas, para los selectores del servicio. */
export function useCondicionesHorarias(soloActivas = true) {
  return useQuery({
    queryKey: ['condiciones-horarias', { activo: soloActivas }],
    queryFn: () =>
      api.get<CondicionHorariaRef[]>('/condiciones-horarias', {
        query: soloActivas ? { activo: true } : undefined,
      }),
    staleTime: 5 * 60_000,
  });
}

/** Estado de la homologación de un servicio (REQ-056; flujo en `@citec/shared`). */
export type { EstadoHomologacion };

/**
 * Servicio programado tal como lo devuelve `GET /api/programacion`: solo los que tienen
 * cuadrilla y fecha dentro del rango, ya filtrados por las bases del usuario.
 */
export interface ServicioAgenda {
  id: number;
  codigoActa: string;
  estado: EstadoServicio;
  /** ISO (Date serializado) o null si aún no tiene fecha límite (REQ-054). */
  fechaLimite: string | null;
  /** ISO (Date serializado). */
  fechaProgramada: string;
  /** `HH:mm` o null. */
  horaProgramada: string | null;
  /** Decimal como texto o null. */
  duracionHoras: string | null;
  /** REQ-055: Baja, Media o Alta (o sin prioridad). */
  prioridad: Prioridad | null;
  coordinadoConCliente: boolean;
  requiereHomologacion: boolean;
  estadoHomologacion: EstadoHomologacion | null;
  cuadrillaId: number;
  instalacion: { id: number; numero: string; razonSocial: string };
  base: { codigo: string; nombre: string };
  actividad: { codigo: string; nombre: string };
  cuadrilla: { id: number; codigo: string; nombre: string | null };
}

/** Filtro del Gantt de programación. `baseId = null` deja la consulta en pausa. */
export interface FiltroAgenda {
  desde: string;
  hasta: string;
  baseId: number | null;
  cuadrillaId?: number | null;
}

/**
 * Servicios programados en el rango para el Gantt por base. Devuelve filas listas para
 * agrupar por cuadrilla y por día. `keepPreviousData` evita el parpadeo al navegar el rango.
 */
export function useAgenda({ desde, hasta, baseId, cuadrillaId = null }: FiltroAgenda) {
  return useQuery({
    queryKey: ['programacion', { desde, hasta, baseId, cuadrillaId }],
    queryFn: () =>
      api.get<ServicioAgenda[]>('/programacion', {
        query: {
          desde,
          hasta,
          baseId: baseId ?? undefined,
          cuadrillaId: cuadrillaId ?? undefined,
        },
      }),
    enabled: baseId !== null && desde !== '' && hasta !== '',
    placeholderData: keepPreviousData,
  });
}

/** Persona de una cuadrilla (subconjunto de lo que devuelve `GET /api/cuadrillas`). */
export interface PersonaCuadrilla {
  id: number;
  nombres: string;
  apellidos: string;
  documento: string | null;
  cargo: RefCatalogo | null;
  habilitado: boolean;
}

/** Cuadrilla con su líder e integrantes, tal como la devuelve `GET /api/cuadrillas`. */
export interface CuadrillaDetalle {
  id: number;
  codigo: string;
  nombre: string | null;
  baseId: number;
  placaUnidad: string | null;
  activo: boolean;
  lider: PersonaCuadrilla | null;
  integrantes: PersonaCuadrilla[];
}

/**
 * Cuadrillas de una base con su líder e integrantes (el mismo endpoint del maestro de
 * personal). Se usa para dibujar las filas del Gantt y mostrar el personal al pulsarlas.
 * Pasa `baseId = null` para no consultar.
 */
export function useCuadrillasDetalle(baseId: number | null, soloActivas = true) {
  return useQuery({
    queryKey: ['cuadrillas', 'detalle', { baseId, activo: soloActivas }],
    queryFn: () =>
      api.get<CuadrillaDetalle[]>('/cuadrillas', {
        query: { baseId: baseId ?? undefined, activo: soloActivas ? true : undefined },
      }),
    enabled: baseId !== null,
    staleTime: 60_000,
  });
}

/**
 * Resumen del día para el panel de inicio, tal como lo devuelve `GET /api/tablero`.
 * `bases` ya viene filtrado por los permisos del usuario (para construir el selector).
 */
/** Producción de un período (mes o histórico). Montos en USD sin IGV, texto con 2 decimales. */
export interface ResumenProduccion {
  servicios: number;
  ejecutados: number;
  /** Con monto presentado: acta e informe cargados en el sistema del cliente. */
  valorizados: number;
  /** Monto preliminar de los ejecutados. */
  prevalorizadoUsd: string;
  /** Monto presentado. */
  valorizadoUsd: string;
  /** Diferencia % del valorizado frente al prevalorizado, con signo. `null` sin datos. */
  diferenciaPorcentaje: string | null;
}

export interface PuntoTendencia {
  /** `AAAA-MM` */
  mes: string;
  prevalorizadoUsd: string;
  valorizadoUsd: string;
}

export interface Tablero {
  /** Día del resumen, en formato `AAAA-MM-DD`. */
  fecha: string;
  /** Mes filtrado (`AAAA-MM`) o `null` para todo el histórico. */
  mes: string | null;
  bases: Base[];
  /** Servicios del período (todos los estados). */
  total: number;
  /** Conteo de servicios por estado del período. */
  porEstado: Record<EstadoServicio, number>;
  /** Servicios pendientes del período. */
  pendientes: number;
  /** Servicios de hoy que faltan ejecutar (programados o reprogramados). */
  programadosHoy: number;
  /** Servicios programados para hoy (hora de Lima), sin cancelados. */
  serviciosHoy: number;
  /** Alertas de todos los servicios abiertos, sin importar el mes. */
  alertas: {
    vencidos: number;
    porVencer: number;
    /** Abiertos sin fecha límite (REQ-054): no cuentan como vencidos ni por vencer. */
    sinFechaLimite: number;
  };
  produccion: {
    porBase: Array<ResumenProduccion & { base: Base }>;
    total: ResumenProduccion;
  };
  /** Prevalorizado y valorizado de los 6 meses que terminan en el mes elegido (o el actual). */
  tendencia: PuntoTendencia[];
  /** Tolerancia entre preliminar y final (%), de Parámetros. */
  toleranciaPorcentaje: string;
}

/**
 * Indicadores para el panel de inicio. Pasa `baseId` para limitar a una base; sin él, el
 * backend agrega todas las bases que el usuario puede ver. `mes` (`AAAA-MM`) filtra por mes de
 * asignación; sin él, todo el histórico.
 */
export function useTablero(baseId?: number, mes?: string) {
  return useQuery({
    queryKey: ['tablero', { baseId: baseId ?? null, mes: mes ?? null }],
    queryFn: () => api.get<Tablero>('/tablero', { query: { baseId, mes } }),
    placeholderData: keepPreviousData,
  });
}

/** Nivel del semáforo de una alerta, según la cercanía a la fecha límite. */
export type SemaforoNivel = 'VENCIDO' | 'ALERTA' | 'NORMAL';

/** Servicio abierto con su semáforo, tal como lo devuelve `GET /api/alertas`. */
export interface Alerta {
  id: number;
  codigoActa: string;
  estado: EstadoServicio;
  /** ISO (Date serializado). Siempre presente: sin fecha límite no hay alerta (REQ-054). */
  fechaLimite: string;
  /** ISO (Date serializado) o null si aún no está programado. */
  fechaProgramada: string | null;
  cuadrillaId: number | null;
  requiereHomologacion: boolean;
  estadoHomologacion: EstadoHomologacion | null;
  instalacion: { id: number; numero: string; razonSocial: string };
  base: { id: number; codigo: string; nombre: string };
  actividad: { codigo: string; nombre: string };
  cuadrilla: { id: number; codigo: string; nombre: string | null } | null;
  semaforo: { nivel: SemaforoNivel; dias: number; umbral: number | null };
}

/**
 * Servicios abiertos ordenados del más urgente al menos urgente. `baseId` limita a una
 * base; `todos = true` incluye también los que aún están en nivel normal.
 */
export function useAlertas({ baseId, todos }: { baseId?: number; todos?: boolean } = {}) {
  return useQuery({
    queryKey: ['alertas', { baseId: baseId ?? null, todos: todos ?? false }],
    queryFn: () => api.get<Alerta[]>('/alertas', { query: { baseId, todos: todos || undefined } }),
    placeholderData: keepPreviousData,
  });
}

/** Lote de importación del Excel de asignados de Solgas (REQ-050), de `GET /api/importaciones/lotes`. */
export interface LoteImportacion {
  id: number;
  codigo: string;
  archivoNombre: string;
  /** ISO. */
  creadoEn: string;
  filas: number;
  nuevos: number;
  actualizados: number;
  omitidos: number;
  conError: number;
  usuario: { id: number; nombre: string };
}

/**
 * Lotes de importación, del más reciente al más antiguo. Solo los leen los roles globales
 * (Gerencia, Coordinación y Administración): pasa `habilitado = false` para los demás.
 */
export function useLotesImportacion(habilitado = true) {
  return useQuery({
    queryKey: ['lotes-importacion'],
    queryFn: () =>
      api.get<{ total: number; datos: LoteImportacion[] }>('/importaciones/lotes', {
        query: { porPagina: 100 },
      }),
    enabled: habilitado,
    staleTime: 30_000,
  });
}
