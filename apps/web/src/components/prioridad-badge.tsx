import { ETIQUETAS_PRIORIDAD, type Prioridad } from '@citec/shared';
import { SignalHighIcon, SignalLowIcon, SignalMediumIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

/** Barras de señal: el nivel se lee por la forma del ícono y por el texto, no por el color. */
export const ICONO_PRIORIDAD: Record<Prioridad, typeof SignalHighIcon> = {
  BAJA: SignalLowIcon,
  MEDIA: SignalMediumIcon,
  ALTA: SignalHighIcon,
};

/**
 * Marca sobria de la prioridad (REQ-055): borde neutro, ícono y texto. No usa los colores de
 * estado ni de alerta, que están reservados (docs/12-paleta-de-colores.md).
 */
export function PrioridadBadge({
  prioridad,
  className,
}: {
  prioridad: Prioridad;
  className?: string;
}) {
  const Icono = ICONO_PRIORIDAD[prioridad];
  return (
    <span
      className={cn(
        'inline-flex w-fit shrink-0 items-center gap-1 rounded-sm border border-border bg-background px-2 py-[3px] text-xs leading-none font-semibold whitespace-nowrap text-foreground [&>svg]:size-3.5 [&>svg]:shrink-0',
        className,
      )}
    >
      <Icono aria-hidden="true" />
      Prioridad {ETIQUETAS_PRIORIDAD[prioridad].toLowerCase()}
    </span>
  );
}
