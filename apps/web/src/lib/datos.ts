import { claveCuadrillaArmada } from '@citec/shared';
import { keepPreviousData, useQueries, useQuery, type UseQueryResult } from '@tanstack/react-query';
import { useCallback } from 'react';
import type {
  CategoriaMotivo,
  CausaReprogramacion,
  CuadrillaPlan,
  DatosNotaServicio,
  DocumentoPorVencer,
  EstadoDia,
  EstadoHomologacion,
  EstadoServicio,
  EstadoDelMes,
  MaterialServicio,
  MaterialDelPlan,
  MotivoFueraDelPlan,
  NivelCarga,
  NivelEscalamiento,
  Prioridad,
  ResumenHoras,
  RiesgoReprogramacion,
  SituacionPlan,
  TotalesPlanAccion,
  TramoSeguimiento,
  Turno,
  UmbralesEscalamiento,
  TipoAtencion,
  TipoVencimientoInstalacion,
} from '@citec/shared';
import { api } from './api';
import type { PersonalDia } from './personal-dia';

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
  /** Solo en «Motivos de reprogramación»: su plan de acción (REQ-064); `null` si falta. */
  accion?: AccionMotivo | null;
}

/** Plan de acción de un motivo de reprogramación (REQ-064). */
export interface AccionMotivo {
  categoria: CategoriaMotivo;
  responsable: string;
  accionSugerida: string;
  plazoDias: number;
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

/** Día del plan de un servicio dentro de la agenda (REQ-057). */
export interface DiaAgenda {
  id: number;
  /** Número del día dentro del plan vigente y total de días («2/4»). */
  numero: number;
  total: number;
  estado: EstadoDia;
}

/**
 * Un día programado tal como lo devuelve `GET /api/programacion` (REQ-057: un elemento por día):
 * los datos del servicio y, en fecha, horario y ejecución real, los del día. Solo los que tienen
 * cuadrilla y fecha dentro del rango, ya filtrados por las bases del usuario.
 */
export interface ServicioAgenda {
  /** Id del servicio (varios elementos pueden ser del mismo servicio, uno por día). */
  id: number;
  baseId?: number;
  codigoActa: string;
  estado: EstadoServicio;
  /** ISO (Date serializado) o null si aún no tiene fecha límite (REQ-054). */
  fechaLimite: string | null;
  /** ISO (Date serializado): fecha del día. */
  fechaProgramada: string;
  /** `HH:mm` de inicio del día, o null. */
  horaProgramada: string | null;
  /** `HH:mm` de fin del día, o null. */
  horaFin?: string | null;
  /** REQ-080: turnos del día (uno o varios). La cuadrilla de la fila es la de ese día. */
  turnos?: { horaInicio: string; horaFin: string }[] | null;
  /** Horas estimadas del día (decimal como texto) o null. */
  duracionHoras: string | null;
  /** El día dentro del plan del servicio (ausente en datos anteriores a REQ-057). */
  dia?: DiaAgenda;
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
  /**
   * REQ-087: cuadrilla armada al programar (no es del maestro; la forma el `personal`). Su
   * `cuadrillaId` es un número negativo que solo sirve para agrupar la fila (`normalizarAgenda`).
   */
  armada?: boolean;
  /** REQ-087: vehículo elegido al programar. */
  vehiculo?: { id: number; placa: string; marca: string; modelo: string } | null;
  /** REQ-059: personal asignado ese día (la cuadrilla real del día), con el líder primero. */
  personal?: PersonalDia[];
  /** REQ-086: datos de la instalación y del servicio para la nota diaria. */
  nota?: DatosNotaServicio;
}

/** REQ-113: material de un servicio del día frente al stock de su base. */
export interface MaterialDelDia extends MaterialServicio {
  servicioId: number;
}

export function useMaterialDelDia(baseId: number | null, fecha: string) {
  return useQuery({
    queryKey: ['programacion', 'material-del-dia', { baseId, fecha }],
    queryFn: () =>
      api.get<MaterialDelDia[]>('/programacion/material-del-dia', {
        query: { baseId: baseId ?? undefined, fecha },
      }),
    enabled: baseId !== null && fecha !== '',
  });
}

/** Filtro del Gantt de programación. `baseId = null` deja la consulta en pausa. */
export interface FiltroAgenda {
  desde: string;
  hasta: string;
  baseId: number | null;
  cuadrillaId?: number | null;
  /** REQ-089: con `baseId = null`, consulta todas las bases del usuario. */
  todasLasBases?: boolean;
}

/**
 * Servicios programados en el rango para el Gantt por base. Devuelve filas listas para
 * agrupar por cuadrilla y por día. `keepPreviousData` evita el parpadeo al navegar el rango.
 */
/** Lo que devuelve la API: una cuadrilla armada llega sin cuadrilla del maestro. */
type ServicioAgendaApi = Omit<ServicioAgenda, 'cuadrillaId' | 'cuadrilla'> & {
  cuadrillaId: number | null;
  cuadrilla: ServicioAgenda['cuadrilla'] | null;
};

export const CODIGO_CUADRILLA_ARMADA = 'Cuadrilla armada';

/**
 * REQ-087: da a cada cuadrilla armada una fila propia. El mismo personal es la misma cuadrilla
 * (una fila del Gantt y un grupo de la nota diaria); se nombra por su líder y su tamaño, que es
 * su capacidad. El id es negativo y solo vale dentro de esta respuesta.
 */
export function normalizarAgenda(filas: readonly ServicioAgendaApi[]): ServicioAgenda[] {
  const ids = new Map<string, number>();
  return filas.map((fila) => {
    if (fila.cuadrilla !== null && fila.cuadrillaId !== null) return fila as ServicioAgenda;
    const personal = fila.personal ?? [];
    const clave = claveCuadrillaArmada(personal.map((p) => p.personaId));
    const id = ids.get(clave) ?? -(ids.size + 1);
    ids.set(clave, id);
    const lider = personal.find((p) => p.esLider) ?? personal[0];
    const tamano = `${personal.length} ${personal.length === 1 ? 'persona' : 'personas'}`;
    return {
      ...fila,
      armada: true,
      cuadrillaId: id,
      cuadrilla: {
        id,
        codigo: CODIGO_CUADRILLA_ARMADA,
        nombre: lider ? `${lider.nombre} · ${tamano}` : tamano,
      },
    };
  });
}

export function useAgenda({
  desde,
  hasta,
  baseId,
  cuadrillaId = null,
  todasLasBases = false,
}: FiltroAgenda) {
  return useQuery({
    queryKey: ['programacion', { desde, hasta, baseId, cuadrillaId }],
    queryFn: async () =>
      normalizarAgenda(
        await api.get<ServicioAgendaApi[]>('/programacion', {
          query: {
            desde,
            hasta,
            baseId: baseId ?? undefined,
            cuadrillaId: cuadrillaId ?? undefined,
          },
        }),
      ),
    enabled: (baseId !== null || todasLasBases) && desde !== '' && hasta !== '',
    placeholderData: keepPreviousData,
  });
}

/**
 * Servicio del Gantt de seguimiento (REQ-089), de cualquier estado, con su tramo: el rango
 * completo (no solo los días de trabajo) y, si está vencido, desde cuándo se arrastra.
 */
export interface ServicioSeguimiento {
  id: number;
  baseId: number;
  codigoActa: string;
  estado: EstadoServicio;
  fechaLimite: string | null;
  reprogramaciones: number;
  prioridad: Prioridad | null;
  coordinadoConCliente: boolean;
  requiereHomologacion: boolean;
  estadoHomologacion: EstadoHomologacion | null;
  /** Cuadrilla del maestro; `null` si es armada o si no tiene. */
  cuadrillaId: number | null;
  cuadrilla: { id: number; codigo: string; nombre: string | null } | null;
  armada: boolean;
  /** Solo de una cuadrilla armada: su personal, para ubicar su fila. */
  personal: PersonalDia[];
  vehiculo: { id: number; placa: string; marca: string; modelo: string } | null;
  /** Días de trabajo del plan vigente, `AAAA-MM-DD`. */
  diasProgramados: string[];
  inicioReal: string | null;
  culminadoEn: string | null;
  instalacion: { id: number; numero: string; razonSocial: string };
  base: { id: number; codigo: string; nombre: string };
  actividad: { codigo: string; nombre: string };
  tramo: TramoSeguimiento;
}

/** Servicios de cualquier estado en el rango, para el Gantt de seguimiento (REQ-089). */
export function useSeguimiento({
  desde,
  hasta,
  baseId,
  todasLasBases = false,
}: Omit<FiltroAgenda, 'cuadrillaId'>) {
  return useQuery({
    queryKey: ['programacion', 'seguimiento', { desde, hasta, baseId }],
    queryFn: () =>
      api.get<ServicioSeguimiento[]>('/programacion/seguimiento', {
        query: { desde, hasta, baseId: baseId ?? undefined },
      }),
    enabled: (baseId !== null || todasLasBases) && desde !== '' && hasta !== '',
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
  /** Servicios por día (REQ-065); `null` usa el parámetro CAPACIDAD_CUADRILLA_DIA. */
  capacidadDia: number | null;
  activo: boolean;
  lider: PersonaCuadrilla | null;
  integrantes: PersonaCuadrilla[];
}

/**
 * Cuadrillas de una base con su líder e integrantes (el mismo endpoint del maestro de
 * personal). Se usa para dibujar las filas del Gantt y mostrar el personal al pulsarlas.
 * Pasa `baseId = null` para no consultar, salvo con `todasLasBases` (REQ-089).
 */
export function useCuadrillasDetalle(
  baseId: number | null,
  soloActivas = true,
  todasLasBases = false,
) {
  return useQuery({
    queryKey: ['cuadrillas', 'detalle', { baseId, activo: soloActivas }],
    queryFn: () =>
      api.get<CuadrillaDetalle[]>('/cuadrillas', {
        query: { baseId: baseId ?? undefined, activo: soloActivas ? true : undefined },
      }),
    enabled: baseId !== null || todasLasBases,
    staleTime: 60_000,
  });
}

/** Un indicador del panel en cantidad de servicios y en USD sin IGV (texto con 2 decimales). */
export interface Indicador {
  cantidad: number;
  montoUsd: string;
}

/**
 * Producción del período (REQ-044 y REQ-045), calculada en el servidor. Los montos de actas
 * cargadas y ejecutado son el de referencia de cada servicio: el final si tiene valorización
 * FINAL; si no, el preliminar.
 */
export interface ResumenProduccion {
  /** Servicios importados desde Solgas (con lote). */
  actasCargadas: Indicador;
  /** Con prevalorización PRELIMINAR; monto preliminar. */
  prevalorizado: Indicador;
  /** Culminados; su monto es el ingreso. */
  ejecutado: Indicador;
  /** Con valorización FINAL; monto final. */
  valorizado: Indicador;
  /** Diferencia % del valorizado frente al prevalorizado, con signo. `null` sin datos. */
  diferenciaPorcentaje: string | null;
}

export interface PuntoTendencia {
  /** `AAAA-MM` */
  mes: string;
  prevalorizadoUsd: string;
  valorizadoUsd: string;
}

/** Tarjetas del panel de inicio (REQ-043), en el orden en que se muestran. */
export type TarjetaPanel =
  'PENDIENTES' | 'PROGRAMADOS_HOY' | 'VENCEN_HOY' | 'VENCIDOS' | 'EJECUTADOS_HOY';

/** Lote de importación que se puede elegir en el panel. */
export interface LotePanel {
  id: number;
  codigo: string;
  /** ISO. */
  creadoEn: string;
}

/**
 * Resumen para el panel de inicio, tal como lo devuelve `GET /api/tablero`. `bases` y `lotes`
 * ya vienen filtrados por los permisos del usuario (para construir los selectores).
 */
export interface Tablero {
  /** Día del resumen (Lima), en formato `AAAA-MM-DD`. */
  fecha: string;
  /** Mes filtrado (`AAAA-MM`) o `null` para todos los meses. */
  mes: string | null;
  /** Lote filtrado o `null` para todos los lotes. */
  loteId: number | null;
  bases: Base[];
  /** Lotes con servicios visibles, del más reciente al más antiguo. */
  lotes: LotePanel[];
  /** Servicios del período (todos los estados). */
  total: number;
  /** Conteo de servicios por estado del período. */
  porEstado: Record<EstadoServicio, number>;
  /** Cantidad de servicios de cada tarjeta. */
  tarjetas: Record<TarjetaPanel, number>;
  /** Abiertos sin fecha límite (REQ-054): no cuentan como vencidos ni «vencen hoy». */
  abiertosSinFechaLimite: number;
  produccion: {
    porBase: Array<ResumenProduccion & { base: Base }>;
    total: ResumenProduccion;
  };
  /** Prevalorizado y valorizado de los 6 meses que terminan en el mes elegido (o el actual). */
  tendencia: PuntoTendencia[];
  /** Horas trabajadas del período (REQ-047): del registro diario, frente a lo estimado. */
  horas: ResumenHoras;
  /** Tolerancia entre preliminar y final (%), de Parámetros. */
  toleranciaPorcentaje: string;
  /**
   * Liquidación con Solgas (REQ-068): actas por enviar y su monto final (USD sin IGV, texto
   * Decimal). Acumulado: respeta la base y el lote, no el mes.
   */
  liquidacion?: { actasPorEnviar: number; montoPorLiquidarUsd: string };
}

/** Filtro del panel de inicio. Sin un campo, no se filtra por él. */
export interface FiltroTablero {
  baseId?: number;
  loteId?: number;
  /** Mes de asignación `AAAA-MM`. */
  mes?: string;
}

const claveFiltro = ({ baseId, loteId, mes }: FiltroTablero) => ({
  baseId: baseId ?? null,
  loteId: loteId ?? null,
  mes: mes ?? null,
});

/**
 * Indicadores para el panel de inicio. Sin `baseId`, el backend agrega todas las bases que el
 * usuario puede ver; sin `loteId`, todos los lotes; sin `mes`, todos los meses.
 */
export function useTablero(filtro: FiltroTablero) {
  return useQuery({
    queryKey: ['tablero', claveFiltro(filtro)],
    queryFn: () => api.get<Tablero>('/tablero', { query: { ...filtro } }),
    placeholderData: keepPreviousData,
  });
}

/** Servicio de la lista de una tarjeta, de `GET /api/tablero/tarjetas/:tarjeta`. */
export interface ServicioDeTarjeta {
  id: number;
  codigoActa: string;
  estado: EstadoServicio;
  /** ISO (día). */
  fechaAsignacion: string;
  /** ISO (día) o `null` si falta registrarla (REQ-054). */
  fechaLimite: string | null;
  fechaProgramada: string | null;
  /** ISO (fecha y hora). */
  culminadoEn: string | null;
  instalacion: { id: number; numero: string; razonSocial: string };
  base: { id: number; codigo: string; nombre: string };
  actividad: { codigo: string; nombre: string };
  lote: { id: number; codigo: string } | null;
}

export interface ListaDeTarjeta {
  tarjeta: TarjetaPanel;
  /** Cantidad total; la lista trae como máximo 500. */
  total: number;
  servicios: ServicioDeTarjeta[];
}

/** Servicios que cuenta una tarjeta del panel, con el mismo filtro. `null` = no consultar. */
export function useListaDeTarjeta(tarjeta: TarjetaPanel | null, filtro: FiltroTablero) {
  return useQuery({
    queryKey: ['tablero', 'tarjeta', tarjeta, claveFiltro(filtro)],
    queryFn: () =>
      api.get<ListaDeTarjeta>(`/tablero/tarjetas/${tarjeta}`, { query: { ...filtro } }),
    enabled: tarjeta !== null,
  });
}

// ───────────── Indicadores de cumplimiento (REQ-066) ─────────────

export type IndicadorCumplimiento =
  | 'PROGRAMADOS'
  | 'EJECUTADOS'
  | 'PENDIENTES'
  | 'REPROGRAMADOS'
  | 'VENCIDOS'
  | 'DEL_MES'
  | 'SIN_PROGRAMAR';

export interface ResumenCumplimiento {
  programados: number;
  ejecutados: number;
  /** % (un decimal) de ejecutados ÷ programados; `null` sin programados. */
  cumplimiento: number | null;
  aTiempo: number;
  /** % (un decimal) de a tiempo ÷ ejecutados; `null` sin ejecutados. */
  porcentajeATiempo: number | null;
  pendientes: number;
  reprogramaciones: number;
  vencidos: number;
}

/** Un punto de la curva S (REQ-088): lo acumulado hasta ese día o hasta el fin de ese mes. */
export interface PuntoCurva {
  /** Día `AAAA-MM-DD` o mes `AAAA-MM`. */
  periodo: string;
  programadoAcumulado: number;
  /** `null` en los periodos que aún no llegan. */
  ejecutadoAcumulado: number | null;
}

export interface Cumplimiento {
  /** Mes de los indicadores, `AAAA-MM`. */
  mes: string;
  /** Hoy (Lima). */
  fecha: string;
  /** Día de corte del vencido acumulado. */
  corte: string;
  total: ResumenCumplimiento;
  porBase: (ResumenCumplimiento & { base: { id: number; codigo: string; nombre: string } })[];
  /** Curva S: por día del mes y por mes del año. */
  curva: { dias: PuntoCurva[]; meses: PuntoCurva[] };
  porCausa: CausaReprogramacion[];
  graficos: GraficosDelMes;
}

interface ConteoDelMes {
  programados: number;
  ejecutados: number;
}

/** Gráficos de «Gestión del mes» (REQ-109). */
export interface GraficosDelMes {
  estados: { estado: EstadoDelMes; cantidad: number }[];
  /** Pendientes sin fecha programada, hoy y de cualquier mes. */
  sinProgramar: { total: number; vencidos: number };
  semanas: (ConteoDelMes & {
    /** Número de la semana en el año. */
    numero: number;
    desde: string;
    hasta: string;
    cumplimiento: number | null;
  })[];
  actividades: (ConteoDelMes & { id: number; codigo: string; nombre: string })[];
  cuadrillas: (ConteoDelMes & {
    /** Id de la cuadrilla, `ARMADA` o `SIN_ASIGNAR`. */
    clave: string;
    codigo: string | null;
    base: { id: number; codigo: string; nombre: string } | null;
  })[];
}

/** Parte de un gráfico a la que se limita la lista de un indicador. */
export interface SegmentoCumplimiento {
  /** Primer día de la semana dentro del mes. */
  semana?: string;
  actividadId?: number;
  cuadrilla?: string;
  estadoMes?: EstadoDelMes;
}

export interface ServicioDeCumplimiento {
  id: number;
  codigoActa: string;
  estado: EstadoServicio;
  fechaLimite: string | null;
  fechaProgramada: string | null;
  culminadoEn: string | null;
  reprogramaciones: number;
  instalacion: { id: number; numero: string; razonSocial: string };
  base: { id: number; codigo: string; nombre: string };
  actividad: { codigo: string; nombre: string };
  /** Primer día del plan en el mes. */
  programadoEnMes: string | null;
  /** Día de la culminación, si se ejecutó en el mes. */
  ejecutadoEnMes: string | null;
  aTiempo: boolean | null;
  reprogramacionesDelMes: number;
}

export interface ListaDeCumplimiento {
  indicador: IndicadorCumplimiento;
  mes: string;
  /** Cantidad total; la lista trae como máximo 500. */
  total: number;
  servicios: ServicioDeCumplimiento[];
}

/**
 * Indicadores de cumplimiento del mes con los filtros del panel (base, lote). El `mes` es el de
 * la programación; sin él, el actual.
 */
export function useCumplimiento(filtro: FiltroTablero) {
  return useQuery({
    queryKey: ['tablero', 'cumplimiento', claveFiltro(filtro)],
    queryFn: () => api.get<Cumplimiento>('/tablero/cumplimiento', { query: { ...filtro } }),
    placeholderData: keepPreviousData,
  });
}

/** Servicios con que se calcula un indicador de cumplimiento. `null` = no consultar. */
export function useListaCumplimiento(
  indicador: IndicadorCumplimiento | null,
  filtro: FiltroTablero,
  segmento: SegmentoCumplimiento = {},
) {
  return useQuery({
    queryKey: ['tablero', 'cumplimiento', indicador, claveFiltro(filtro), segmento],
    queryFn: () =>
      api.get<ListaDeCumplimiento>(`/tablero/cumplimiento/${indicador}`, {
        query: { ...filtro, ...segmento },
      }),
    enabled: indicador !== null,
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
export function useAlertas({
  baseId,
  loteId,
  todos,
}: { baseId?: number; loteId?: number; todos?: boolean } = {}) {
  return useQuery({
    queryKey: [
      'alertas',
      { baseId: baseId ?? null, loteId: loteId ?? null, todos: todos ?? false },
    ],
    queryFn: () =>
      api.get<Alerta[]>('/alertas', { query: { baseId, loteId, todos: todos || undefined } }),
    placeholderData: keepPreviousData,
  });
}

/** Persona con SCTR, examen médico o inducción vencidos o por vencer (REQ-111). */
export interface PersonaPorVencer {
  id: number;
  nombres: string;
  apellidos: string;
  base: { id: number; codigo: string; nombre: string };
  documentos: (DocumentoPorVencer & { vence: string })[];
}

export function useDocumentosPorVencer(baseId?: number) {
  return useQuery({
    queryKey: ['alertas', 'documentos', baseId ?? null],
    queryFn: () => api.get<PersonaPorVencer[]>('/alertas/documentos', { query: { baseId } }),
    placeholderData: keepPreviousData,
  });
}

/** Vencimiento de una instalación, de `GET /api/alertas/instalaciones` (REQ-121). */
export interface VencimientoInstalacionAlerta {
  id: number;
  tipo: TipoVencimientoInstalacion;
  /** `AAAA-MM-DD`. */
  vence: string;
  nivel: 'VENCIDO' | 'ALERTA';
  dias: number;
  tanque: { serie: string } | null;
  instalacion: { id: number; numero: string; razonSocial: string };
}

export function useVencimientosInstalacion(baseId?: number) {
  return useQuery({
    queryKey: ['alertas', 'instalaciones', baseId ?? null],
    queryFn: () =>
      api.get<VencimientoInstalacionAlerta[]>('/alertas/instalaciones', { query: { baseId } }),
    placeholderData: keepPreviousData,
  });
}

/** Servicio que necesita atención, de `GET /api/alertas/atencion` (REQ-120). */
export interface AlertaAtencion {
  tipo: TipoAtencion;
  /** `AAAA-MM-DD`: el día programado o el de la culminación. */
  desde: string | null;
  hora: string | null;
  detalle: string;
  servicio: {
    id: number;
    codigoActa: string;
    instalacion: { numero: string; razonSocial: string };
    base: { id: number; codigo: string; nombre: string };
    actividad: { nombre: string };
  };
}

export function useAtencion(baseId?: number) {
  return useQuery({
    queryKey: ['alertas', 'atencion', baseId ?? null],
    queryFn: () => api.get<AlertaAtencion[]>('/alertas/atencion', { query: { baseId } }),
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

// ───────────── Plan de acción de las reprogramaciones (REQ-064) ─────────────

/** Servicio que requiere acción, de `GET /api/programacion/plan-accion`. */
export interface ServicioPlanAccion {
  id: number;
  codigoActa: string;
  estado: EstadoServicio;
  fechaLimite: string | null;
  fechaProgramada: string | null;
  reprogramaciones: number;
  prioridad: Prioridad | null;
  instalacion: { id: number; numero: string; razonSocial: string };
  base: Base;
  actividad: { codigo: string; nombre: string };
  cuadrilla: { id: number; codigo: string; nombre: string | null } | null;
  situaciones: SituacionPlan[];
  escalamiento: NivelEscalamiento | null;
  /** Motivo de la última reprogramación; `null` si nunca se reprogramó. */
  motivo: { id: number; nombre: string } | null;
  /** El motivo aún no tiene su plan en Catálogos. */
  motivoSinPlan: boolean;
  categoria: CategoriaMotivo | null;
  responsable: string | null;
  accionSugerida: string | null;
  plazoDias: number | null;
  /** `AAAA-MM-DD`: reprogramar a más tardar. */
  fechaMaxima: string | null;
  fueraDePlazo: boolean;
  ultimaReprogramacion: {
    fecha: string;
    fechaMovida: string | null;
    accionTomada: string | null;
  } | null;
}

export interface PlanAccion {
  /** Día de Lima del cálculo. */
  fecha: string;
  umbrales: UmbralesEscalamiento;
  totales: TotalesPlanAccion & { totalReprogramaciones: number };
  porCausa: CausaReprogramacion[];
  servicios: ServicioPlanAccion[];
}

/** Plan de acción de una base (o de las bases del usuario). */
export function usePlanAccion(baseId: number | null, habilitado = true) {
  return useQuery({
    queryKey: ['programacion', 'plan-accion', { baseId }],
    queryFn: () =>
      api.get<PlanAccion>('/programacion/plan-accion', {
        query: { baseId: baseId ?? undefined },
      }),
    enabled: habilitado,
    placeholderData: keepPreviousData,
  });
}

// ───────────── Plan semanal propuesto (REQ-115) ─────────────

export interface ServicioPlanSemanal {
  id: number;
  codigoActa: string;
  instalacion: { id: number; numero: string; razonSocial: string };
  actividad: { codigo: string; nombre: string };
  prioridad: Prioridad | null;
  zona: string | null;
  /** `AAAA-MM-DD`. */
  fechaAsignacion: string;
  fechaLimite: string | null;
  riesgo?: RiesgoReprogramacion | null;
}

export interface FilaPlanPropuesta {
  servicio: ServicioPlanSemanal;
  fecha: string;
  cuadrillaId: number;
  horaInicio: string;
  horaFin: string;
  razones: string[];
  /** Si a la base le alcanza el material del servicio (REQ-127). */
  material: MaterialDelPlan;
}

export interface PlanSemanal {
  semana: { desde: string; hasta: string };
  /** Días en que se propone: laborables y por venir. */
  dias: string[];
  horario: Turno;
  cuadrillas: (CuadrillaPlan & { nombre: string | null })[];
  propuestos: FilaPlanPropuesta[];
  fuera: { motivo: MotivoFueraDelPlan; servicio: ServicioPlanSemanal }[];
}

export interface ResultadoPlanConfirmado {
  programados: { servicioId: number; codigoActa: string; advertencias: string[] }[];
  rechazados: { servicioId: number; mensaje: string }[];
}

/**
 * Propuesta de la semana. No se vuelve a pedir sola (al volver a la ventana, por ejemplo): los
 * ajustes del analista se perderían. Se renueva al confirmar.
 */
export function usePlanSemanal(baseId: number | null, semana: string | null) {
  return useQuery({
    queryKey: ['programacion', 'plan-semanal', { baseId, semana }],
    queryFn: () =>
      api.get<PlanSemanal>('/programacion/plan-semanal', {
        query: { baseId: baseId ?? undefined, semana: semana ?? undefined },
      }),
    enabled: baseId !== null,
    // Al entrar de nuevo se arma otra vez; con la pantalla abierta no se renueva sola.
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    refetchInterval: false,
  });
}

// ───────────── Capacidad de las cuadrillas (REQ-065) ─────────────

export interface CargaDiaCuadrilla {
  fecha: string;
  servicios: number;
  capacidad: number;
  laborable: boolean;
  nivel: NivelCarga;
}

export interface CapacidadCuadrilla {
  id: number;
  codigo: string;
  nombre: string | null;
  /** La propia de la cuadrilla; `null` si usa la general. */
  capacidadDia: number | null;
  activo: boolean;
  /** La capacidad diaria con la que se calcula (la propia o la general). */
  capacidad: number;
  porDia: CargaDiaCuadrilla[];
  total: number;
  capacidadSemana: number;
  utilizacion: number | null;
  sobrecarga: boolean;
}

export interface ServicioPorAsignar {
  id: number;
  codigoActa: string;
  estado: EstadoServicio;
  prioridad: Prioridad | null;
  fechaLimite: string | null;
  fechaProgramada: string | null;
  instalacion: { id: number; numero: string; razonSocial: string };
  actividad: { codigo: string; nombre: string };
  /** Días de la semana en que está programado. */
  fechas: string[];
}

export interface CapacidadSemanal {
  semana: { desde: string; hasta: string; dias: string[] };
  capacidadPorDefecto: number;
  diasLaborables: number;
  cuadrillas: CapacidadCuadrilla[];
  totales: {
    total: number;
    capacidadSemana: number;
    utilizacion: number | null;
    cuadrillasConSobrecarga: number;
    porAsignar: number;
  };
  porAsignar: ServicioPorAsignar[];
}

/**
 * Capacidad de las cuadrillas de una base en la semana (lunes a domingo) que contiene `semana`.
 * Su clave empieza con «programacion»: se actualiza con cada cambio de la programación.
 */
export function useCapacidades(bases: Base[], semana: string) {
  return useQueries({
    queries: bases.map(({ id }) => ({
      queryKey: ['programacion', 'capacidad', { baseId: id, semana }],
      queryFn: () =>
        api.get<CapacidadSemanal>('/programacion/capacidad', { query: { baseId: id, semana } }),
      placeholderData: keepPreviousData,
    })),
    combine: useCallback(
      (consultas: UseQueryResult<CapacidadSemanal>[]) => ({
        datos: consultas.flatMap(({ data }, indice) => {
          const base = bases[indice];
          return data && base ? [{ base, datos: data }] : [];
        }),
        error: consultas.find((c) => c.isError)?.error ?? null,
      }),
      [bases],
    ),
  });
}

interface GrupoParametros {
  grupo: string;
  parametros: { clave: string; valor: string }[];
}

/** Valor numérico de un parámetro (`null` mientras carga o si no existe). Caché de Parámetros. */
export function useParametroNumero(clave: string) {
  return useQuery({
    queryKey: ['parametros'],
    queryFn: () => api.get<GrupoParametros[]>('/parametros'),
    staleTime: 5 * 60_000,
    select: (grupos) => {
      for (const grupo of grupos) {
        const parametro = grupo.parametros.find((p) => p.clave === clave);
        if (parametro) {
          const valor = Number(parametro.valor);
          return Number.isFinite(valor) ? valor : null;
        }
      }
      return null;
    },
  });
}
