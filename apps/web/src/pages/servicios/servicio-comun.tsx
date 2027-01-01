import { useQuery } from '@tanstack/react-query';
import {
  bloqueaProgramacionPorHomologacion,
  type CategoriaSemaforo,
  type EstadoServicio,
  homologacionLista,
  type NivelEscalamiento,
  NOMBRE_ESTADO_HOMOLOGACION,
  type Prioridad,
  type RiesgoReprogramacion,
  type TanqueSap,
} from '@citec/shared';
import { CircleAlertIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import {
  ProgramacionVencidaBadge,
  SinFechaLimiteBadge,
  VencidoBadge,
} from '@/components/estado-badge';
import { HomologacionBadge, HomologacionListaBadge } from '@/components/homologacion-badge';
import { api } from '@/lib/api';
import type { EstadoHomologacion } from '@/lib/datos';
import { formatearFecha, hoyISO } from '@/lib/formato';
import { cn } from '@/lib/utils';

// ───────────── Tipos (reflejan el contrato de /api/servicios) ─────────────

export type { EstadoHomologacion };

export interface RefCorta {
  id: number;
  codigo: string;
  nombre: string;
}

export interface ServicioLista {
  id: number;
  baseId: number;
  codigoActa: string;
  estado: EstadoServicio;
  fechaAsignacion: string;
  /** `null` si Solgas no la indicó y el analista aún no la registra (REQ-054). */
  fechaLimite: string | null;
  requiereHomologacion: boolean;
  estadoHomologacion: EstadoHomologacion | null;
  reprogramaciones: number;
  cuadrillaId: number | null;
  /** REQ-087: programado con una cuadrilla armada (sin cuadrilla del maestro). */
  cuadrillaArmada?: boolean;
  fechaProgramada: string | null;
  /** ISO. Inicio real de la ejecución; con él ya no se quita la programación. */
  inicioReal?: string | null;
  anuladoEn: string | null;
  /** REQ-137: solo si está anulado. */
  motivoAnulacion?: string | null;
  /** REQ-112: categoría del semáforo; `null` si ya no está abierto. Solo en la bolsa. */
  semaforo?: CategoriaSemaforo | null;
  /** REQ-114: riesgo de reprogramación de su instalación; `null` si no hay o ya está cerrado. */
  riesgo?: RiesgoReprogramacion | null;
  /** REQ-118: según la regla o la corrección del analista. */
  necesitaGrua?: boolean;
  /** REQ-050: `false` si la base se sugirió desde el código de acta y falta confirmarla. */
  baseConfirmada?: boolean;
  /** REQ-050: un lote de importación de Solgas le cambió datos. */
  revisarImportacion?: boolean;
  /** REQ-050: lote de importación que creó el servicio. */
  lote?: { id: number; codigo: string } | null;
  instalacion: {
    id: number;
    numero: string;
    razonSocial: string;
    /** REQ-073: solo en el detalle. `null` si la base de Solgas no tiene la instalación. */
    solgas?: DatosSolgas | null;
    /** REQ-131: solo en el detalle. La de la instalación o, si le falta, la de Solgas. */
    latitud?: string | null;
    longitud?: string | null;
  };
  base: RefCorta;
  actividad: RefCorta;
}

/** REQ-073: datos de referencia de Solgas por instalación (base B2B). */
export interface DatosSolgas {
  nombreInstalacion: string | null;
  canal: string | null;
  fichaSap: string | null;
  direccionOsinergmin: string | null;
  distritoOsinergmin: string | null;
  provinciaOsinergmin: string | null;
  departamentoOsinergmin: string | null;
  latitud?: string | null;
  longitud?: string | null;
  tanquesSap: TanqueSap[];
}

export interface HistorialEntrada {
  id: number;
  tipo: string;
  comentario: string | null;
  antes: unknown;
  despues: unknown;
  fecha: string;
  motivo: RefCorta | null;
  usuario: { id: number; nombre: string } | null;
}

export interface ServicioDetalle extends ServicioLista {
  tanqueId: number | null;
  codigoServicioId: number | null;
  activoActaId: number | null;
  condicionHorariaId: number | null;
  ingenieroSolgas: string | null;
  indicaciones: string | null;
  observaciones: string | null;
  motivoAnulacion: string | null;
  creadoEn: string;
  actualizadoEn: string;
  /** `HH:mm`. */
  horaProgramada?: string | null;
  /** Decimal como texto: total de horas estimadas de los días (REQ-057). */
  duracionHoras?: string | null;
  /** REQ-057: inicio y fin tentativos (ISO), cantidad de días y fecha del último día. */
  inicioTentativo?: string | null;
  finTentativo?: string | null;
  diasRequeridos?: number | null;
  fechaFinProgramada?: string | null;
  prioridad?: Prioridad | null;
  coordinadoConCliente?: boolean;
  tanque: { id: number; serie: string; capacidadGal: string } | null;
  codigoServicio: RefCorta | null;
  activoActa: RefCorta | null;
  condicionHoraria: {
    id: number;
    codigo: string;
    nombre: string;
    recargoPorcentaje: string;
  } | null;
  cuadrilla: { id: number; codigo: string; nombre: string | null } | null;
  /** Datos de Solgas que trae la importación (REQ-050). */
  servicioSolgas?: RefCorta | null;
  clasificacion?: RefCorta | null;
  alcance?: RefCorta | null;
  historial: HistorialEntrada[];
  /** REQ-064: escalamiento por reprogramaciones según los umbrales vigentes (parámetros). */
  escalamiento?: NivelEscalamiento | null;
}

/** Referencia mínima del servicio que necesitan los diálogos de acción. */
export interface ServicioRef {
  id: number;
  baseId: number;
  /** Código de acta de Solgas: identifica al servicio en los diálogos. */
  codigoActa: string;
  /** Plazo en que se eligen los días al programar (REQ-057), si se conoce. */
  fechaAsignacion?: string | null;
  fechaLimite?: string | null;
  /** Programación actual, para precargar el diálogo «Programar» (si se conoce). */
  cuadrillaId?: number | null;
  fechaProgramada?: string | null;
  horaProgramada?: string | null;
  duracionHoras?: string | null;
  prioridad?: Prioridad | null;
  coordinadoConCliente?: boolean;
}

// ───────────── Etiquetas ─────────────

export const ETIQUETA_ESTADO: Record<EstadoServicio, string> = {
  PENDIENTE: 'Pendiente',
  PROGRAMADO: 'Programado',
  REPROGRAMADO: 'Reprogramado',
  EJECUTADO: 'Ejecutado',
  OBSERVADO: 'Observado',
  CANCELADO: 'Cancelado',
};

export const ETIQUETA_HOMOLOGACION: Record<EstadoHomologacion, string> = NOMBRE_ESTADO_HOMOLOGACION;

export const ETIQUETA_HISTORIAL: Record<string, string> = {
  CREACION: 'Registro',
  EDICION: 'Edición de datos',
  CAMBIO_ESTADO: 'Cambio de estado',
  PROGRAMACION: 'Programación',
  REPROGRAMACION: 'Reprogramación',
  CANCELACION: 'Cancelación',
  REASIGNACION: 'Reasignación',
  CULMINACION: 'Culminación',
  ANULACION: 'Anulación',
  IMPORTACION: 'Actualización desde Solgas',
  HOMOLOGACION: 'Homologación',
  CAMPO: 'App de campo',
  CONTACTO: 'Contacto con el cliente',
};

// ───────────── Reglas de presentación ─────────────

/** Estados en los que ya no se puede reprogramar, cancelar ni reasignar (coincide con la API). */
const ESTADOS_CERRADOS: EstadoServicio[] = ['EJECUTADO', 'CANCELADO'];

export function esActionable(servicio: {
  estado: EstadoServicio;
  anuladoEn: string | null;
}): boolean {
  return servicio.anuladoEn === null && !ESTADOS_CERRADOS.includes(servicio.estado);
}

/**
 * REQ-056: un servicio que requiere homologación no se programa, reprograma ni reasigna hasta
 * que esté concluida (la API lo valida igual).
 */
export function bloqueadoPorHomologacion(servicio: {
  requiereHomologacion?: boolean;
  estadoHomologacion?: EstadoHomologacion | null;
}): boolean {
  return bloqueaProgramacionPorHomologacion({
    requiereHomologacion: servicio.requiereHomologacion ?? false,
    estadoHomologacion: servicio.estadoHomologacion ?? null,
  });
}

/**
 * Se puede programar (personal, días y horas) un servicio abierto que aún no tiene cuadrilla,
 * ni del maestro ni armada (REQ-087). Si ya la tiene, el cambio de fecha va por «Reprogramar»
 * (con motivo y contador).
 */
export function puedeProgramar(servicio: {
  estado: EstadoServicio;
  anuladoEn: string | null;
  cuadrillaId: number | null;
  cuadrillaArmada?: boolean;
  requiereHomologacion?: boolean;
  estadoHomologacion?: EstadoHomologacion | null;
}): boolean {
  return (
    esActionable(servicio) &&
    servicio.cuadrillaId === null &&
    !servicio.cuadrillaArmada &&
    !bloqueadoPorHomologacion(servicio)
  );
}

/** Se puede quitar la programación de un servicio abierto con cuadrilla o fecha y sin iniciar. */
export function puedeDesprogramar(servicio: {
  estado: EstadoServicio;
  anuladoEn: string | null;
  cuadrillaId: number | null;
  fechaProgramada: string | null;
  inicioReal?: string | null;
}): boolean {
  return (
    esActionable(servicio) &&
    !servicio.inicioReal &&
    (servicio.cuadrillaId !== null || servicio.fechaProgramada !== null)
  );
}

/**
 * Días calendario entre hoy (Lima) y la fecha límite. Negativo si ya venció. `NaN` si no hay
 * fecha límite (REQ-054): así no cuenta como vencido ni por vencer.
 */
export function diasHastaLimite(fechaLimite: string | null): number {
  if (!fechaLimite) return Number.NaN;
  const limite = Date.parse(`${fechaLimite.slice(0, 10)}T00:00:00.000Z`);
  const hoy = Date.parse(`${hoyISO()}T00:00:00.000Z`);
  if (Number.isNaN(limite) || Number.isNaN(hoy)) return Number.NaN;
  return Math.round((limite - hoy) / 86_400_000);
}

/** Porcentaje decimal que llega como texto («20.00» → «20»), sin pasar por float. */
export function porcentajeLegible(valor: string): string {
  return valor.includes('.') ? valor.replace(/\.?0+$/, '') : valor;
}

/** Servicio con su historial, de `GET /api/servicios/:id`. Comparte caché con la prevalorización. */
export function useServicio(servicioId: number | null) {
  return useQuery({
    queryKey: ['servicio', servicioId],
    queryFn: () => api.get<ServicioDetalle>(`/servicios/${servicioId}`),
    enabled: servicioId !== null && Number.isFinite(servicioId),
  });
}

/** Espacio que no se parte (evita que «3 d» quede en dos líneas). */
const ESPACIO_FIJO = String.fromCharCode(160);

// ───────────── Componentes pequeños ─────────────

/**
 * Fecha límite con su alerta: vencido (rojo) o por vencer en ≤ 3 días (advertencia). Sin fecha
 * límite muestra la marca «Sin fecha límite» (REQ-054), sin semáforo.
 */
export function SemaforoLimite({
  servicio,
}: {
  servicio: Pick<ServicioLista, 'fechaLimite' | 'estado' | 'anuladoEn' | 'semaforo'>;
}) {
  const programacionVencida =
    servicio.semaforo === 'PROGRAMACION_VENCIDA' ? <ProgramacionVencidaBadge /> : null;
  if (!servicio.fechaLimite) {
    return (
      <span className="flex flex-col items-start gap-1">
        <SinFechaLimiteBadge />
        {programacionVencida}
      </span>
    );
  }
  const dias = diasHastaLimite(servicio.fechaLimite);
  const vigente = esActionable(servicio);
  return (
    <span className="flex flex-col items-start gap-1 whitespace-nowrap">
      <span className="cifras">{formatearFecha(servicio.fechaLimite)}</span>
      {vigente && !Number.isNaN(dias) && dias < 0 ? (
        <VencidoBadge dias={Math.abs(dias)} />
      ) : vigente && !Number.isNaN(dias) && dias <= (servicio.semaforo === undefined ? 3 : 7) ? (
        <span
          className="inline-flex items-center gap-1 text-xs text-advertencia"
          title={dias === 0 ? 'Vence hoy' : `Vence en ${dias} ${dias === 1 ? 'día' : 'días'}`}
        >
          <CircleAlertIcon aria-hidden="true" className="size-3.5" />
          {dias === 0 ? 'Hoy' : `${dias}${ESPACIO_FIJO}d`}
        </span>
      ) : null}
      {programacionVencida}
    </span>
  );
}

/**
 * Homologación del servicio en listas y fichas: «—» si no la requiere, «Homologación lista»
 * si está concluida y, si no, el estado en que va (REQ-056).
 */
export function HomologacionCelda({
  servicio,
}: {
  servicio: Pick<ServicioLista, 'requiereHomologacion' | 'estadoHomologacion'>;
}) {
  if (!servicio.requiereHomologacion) {
    return <span className="text-muted-foreground">—</span>;
  }
  if (homologacionLista(servicio)) return <HomologacionListaBadge />;
  return <HomologacionBadge estado={servicio.estadoHomologacion ?? 'ELABORADO'} />;
}

// ───────────── Dato con su etiqueta ─────────────

/** Va dentro de un `<dl>`. */
export function Dato({
  etiqueta,
  children,
  ancho = false,
  className,
}: {
  etiqueta: string;
  children: ReactNode;
  /** Toma la línea entera. Vacío no la necesita: queda en una columna como los demás. */
  ancho?: boolean;
  className?: string;
}) {
  const vacio = children === null || children === undefined || children === '';
  return (
    <div className={cn('min-w-0', ancho && !vacio && 'col-span-full', className)}>
      <dt className="text-xs text-muted-foreground">{etiqueta}</dt>
      <dd className="mt-0.5 text-sm break-words whitespace-pre-line">
        {vacio ? <span className="text-muted-foreground">—</span> : children}
      </dd>
    </div>
  );
}
