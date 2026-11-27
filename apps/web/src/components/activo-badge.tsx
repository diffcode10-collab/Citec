import { CircleCheckIcon, CircleSlashIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

const BASE =
  'inline-flex w-fit shrink-0 items-center gap-1 rounded-sm px-1.5 py-0.5 text-xs font-medium whitespace-nowrap [&>svg]:size-3 [&>svg]:shrink-0';

/** Insignia de estado activo/inactivo para los maestros. Nunca solo color: lleva texto e ícono. */
export function ActivoBadge({ activo, className }: { activo: boolean; className?: string }) {
  return (
    <span
      className={cn(
        BASE,
        activo ? 'bg-exito-fondo text-exito' : 'bg-secondary text-muted-foreground',
        className,
      )}
    >
      {activo ? (
        <CircleCheckIcon aria-hidden="true" />
      ) : (
        <CircleSlashIcon aria-hidden="true" />
      )}
      {activo ? 'Activo' : 'Inactivo'}
    </span>
  );
}
