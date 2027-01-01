import {
  type EstadoHomologacion,
  ETIQUETA_HOMOLOGACION_LISTA,
  NOMBRE_ESTADO_HOMOLOGACION,
} from '@citec/shared';
import {
  FilePenLineIcon,
  HourglassIcon,
  MessageSquareWarningIcon,
  ShieldCheckIcon,
  WrenchIcon,
  type LucideIcon,
} from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * Estado de la homologación (REQ-056). Siempre con texto e ícono, no solo color: «Observado»
 * en advertencia, «Concluido» en éxito y el resto neutros.
 */
const PRESENTACION: Record<EstadoHomologacion, { icono: LucideIcon; clases: string }> = {
  ELABORADO: { icono: FilePenLineIcon, clases: 'border border-border text-foreground' },
  PENDIENTE_HOMOLOGACION: { icono: HourglassIcon, clases: 'bg-info-fondo text-info' },
  OBSERVADO: {
    icono: MessageSquareWarningIcon,
    clases: 'bg-advertencia-fondo text-advertencia',
  },
  LEVANTAMIENTO_OBSERVACIONES: { icono: WrenchIcon, clases: 'bg-info-fondo text-info' },
  CONCLUIDO: { icono: ShieldCheckIcon, clases: 'bg-exito-fondo text-exito' },
};

const BASE_INSIGNIA =
  'inline-flex w-fit shrink-0 items-center gap-1 rounded-sm px-2 py-1 text-xs leading-none font-semibold whitespace-nowrap [&>svg]:size-3 [&>svg]:shrink-0';

export function HomologacionBadge({
  estado,
  className,
}: {
  estado: EstadoHomologacion;
  className?: string;
}) {
  const { icono: Icono, clases } = PRESENTACION[estado];
  return (
    <span data-homologacion={estado} className={cn(BASE_INSIGNIA, clases, className)}>
      <Icono aria-hidden="true" />
      {NOMBRE_ESTADO_HOMOLOGACION[estado]}
    </span>
  );
}

/** Etiqueta «Homologación lista»: el servicio requiere homologación y ya está concluida. */
export function HomologacionListaBadge({ className }: { className?: string }) {
  return (
    <span
      data-homologacion="lista"
      className={cn(BASE_INSIGNIA, 'bg-exito-fondo text-exito', className)}
    >
      <ShieldCheckIcon aria-hidden="true" />
      {ETIQUETA_HOMOLOGACION_LISTA}
    </span>
  );
}
