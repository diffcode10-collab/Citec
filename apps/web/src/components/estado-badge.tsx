import {
  type EstadoServicio,
  type RiesgoReprogramacion,
  TEXTO_SIN_FECHA_LIMITE,
} from '@citec/shared';
import {
  BanIcon,
  CalendarCheckIcon,
  CalendarClockIcon,
  CalendarOffIcon,
  CalendarXIcon,
  CircleAlertIcon,
  CircleCheckIcon,
  ClockIcon,
  EyeIcon,
  FileDiffIcon,
  MapPinIcon,
  type LucideIcon,
  ForkliftIcon,
  RepeatIcon,
} from 'lucide-react';
import { cn } from '@/lib/utils';

interface PresentacionEstado {
  etiqueta: string;
  icono: LucideIcon;
  /** Color pleno, para barras y gráficos. */
  clases: string;
  /** Fondo del mismo tono con texto oscuro, para las insignias. */
  insignia: string;
}

/**
 * Colores de docs/12-paleta-de-colores.md, sección 4. Nunca solo color:
 * cada estado lleva texto e ícono, y «Cancelado» además una textura rayada.
 */
export const PRESENTACION_ESTADO: Record<EstadoServicio, PresentacionEstado> = {
  EJECUTADO: {
    etiqueta: 'Ejecutado',
    icono: CircleCheckIcon,
    clases: 'bg-estado-ejecutado text-estado-tinta',
    insignia: 'bg-estado-ejecutado-fondo text-estado-ejecutado-texto',
  },
  PROGRAMADO: {
    etiqueta: 'Programado',
    icono: CalendarCheckIcon,
    clases: 'bg-estado-programado text-white',
    insignia: 'bg-estado-programado-fondo text-estado-programado-texto',
  },
  PENDIENTE: {
    etiqueta: 'Pendiente',
    icono: ClockIcon,
    clases: 'bg-estado-pendiente text-estado-tinta',
    insignia: 'bg-estado-pendiente-fondo text-estado-pendiente-texto',
  },
  REPROGRAMADO: {
    etiqueta: 'Reprogramado',
    icono: CalendarClockIcon,
    clases: 'bg-estado-reprogramado text-white',
    insignia: 'bg-estado-reprogramado-fondo text-estado-reprogramado-texto',
  },
  OBSERVADO: {
    etiqueta: 'Observado',
    icono: EyeIcon,
    clases: 'bg-estado-observado text-estado-tinta',
    insignia: 'bg-estado-observado-fondo text-estado-observado-texto',
  },
  CANCELADO: {
    etiqueta: 'Cancelado',
    icono: BanIcon,
    clases: 'bg-estado-cancelado text-estado-tinta estado-rayado',
    insignia: 'bg-estado-cancelado-fondo text-estado-cancelado-texto',
  },
};

/** Orden fijo de la leyenda: 1 → 5 y al final Cancelado. */
export const ORDEN_ESTADOS: readonly EstadoServicio[] = [
  'EJECUTADO',
  'PROGRAMADO',
  'PENDIENTE',
  'REPROGRAMADO',
  'OBSERVADO',
  'CANCELADO',
];

const BASE_INSIGNIA =
  'inline-flex w-fit shrink-0 items-center gap-1 rounded-sm px-2 py-1 text-xs leading-none font-semibold whitespace-nowrap [&>svg]:size-3.5 [&>svg]:shrink-0';

export function EstadoBadge({ estado, className }: { estado: EstadoServicio; className?: string }) {
  const { etiqueta, icono: Icono, insignia } = PRESENTACION_ESTADO[estado];
  return (
    <span data-estado={estado} className={cn(BASE_INSIGNIA, insignia, className)}>
      <Icono aria-hidden="true" />
      {etiqueta}
    </span>
  );
}

/** «Vencido» no es un estado: es una alerta que acompaña al estado. */
export function VencidoBadge({ dias, className }: { dias?: number; className?: string }) {
  return (
    <span className={cn(BASE_INSIGNIA, 'bg-alerta-vencido text-white', className)}>
      <CircleAlertIcon aria-hidden="true" />
      {dias === undefined ? 'Vencido' : `Vencido · ${dias} ${dias === 1 ? 'día' : 'días'}`}
    </span>
  );
}

/** La instalación suele reprogramarse (REQ-114). Las causas se leen al lado o en la ficha. */
export function RiesgoBadge({
  riesgo,
  className,
}: {
  riesgo: RiesgoReprogramacion;
  className?: string;
}) {
  return (
    <span
      title={riesgo.causas.join('. ')}
      className={cn(BASE_INSIGNIA, 'bg-advertencia-fondo text-advertencia', className)}
    >
      <RepeatIcon aria-hidden="true" />
      Riesgo de reprogramación
      <span className="sr-only">: {riesgo.causas.join('. ')}</span>
    </span>
  );
}

/** El trabajo necesita grúa, según la regla o lo que corrigió el analista (REQ-118). */
export function GruaBadge({ className }: { className?: string }) {
  return (
    <span className={cn(BASE_INSIGNIA, 'border text-foreground', className)}>
      <ForkliftIcon aria-hidden="true" />
      Necesita grúa
    </span>
  );
}

/** Los días programados ya pasaron y el servicio no se ejecutó (REQ-112). */
export function ProgramacionVencidaBadge({ className }: { className?: string }) {
  return (
    <span className={cn(BASE_INSIGNIA, 'bg-advertencia-fondo text-advertencia', className)}>
      <CalendarXIcon aria-hidden="true" />
      Programación vencida
    </span>
  );
}

/**
 * Marca de un servicio al que un lote de importación de Solgas le cambió datos (REQ-050): el
 * analista revisa el detalle en el historial de la ficha y lo marca como revisado.
 */
export function RevisarImportacionBadge({ className }: { className?: string }) {
  return (
    <span
      data-revisar-importacion=""
      className={cn(BASE_INSIGNIA, 'bg-advertencia-fondo text-advertencia', className)}
    >
      <FileDiffIcon aria-hidden="true" />
      Por revisar
    </span>
  );
}

/**
 * Marca de un servicio importado cuya base se sugirió desde el código de acta y falta
 * confirmar (REQ-050). Neutra, con borde punteado, como «Sin fecha límite».
 */
export function BaseSinConfirmarBadge({ className }: { className?: string }) {
  return (
    <span
      data-base-sin-confirmar=""
      className={cn(BASE_INSIGNIA, 'border border-dashed border-info/60 text-info', className)}
    >
      <MapPinIcon aria-hidden="true" />
      Base por confirmar
    </span>
  );
}

/**
 * Marca de un servicio que Solgas asignó sin fecha límite (REQ-054): el analista debe completarla.
 * No es una alerta de vencimiento: se ve neutra, con borde punteado, texto e ícono.
 */
export function SinFechaLimiteBadge({ className }: { className?: string }) {
  return (
    <span
      data-sin-fecha-limite=""
      className={cn(
        BASE_INSIGNIA,
        'border border-dashed border-muted-foreground/60 text-muted-foreground',
        className,
      )}
    >
      <CalendarOffIcon aria-hidden="true" />
      {TEXTO_SIN_FECHA_LIMITE}
    </span>
  );
}
