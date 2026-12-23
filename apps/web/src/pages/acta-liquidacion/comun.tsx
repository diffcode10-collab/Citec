import { NOMBRE_ESTADO_EXPEDIENTE, type EstadoExpediente } from '@citec/shared';
import { cn } from '@/lib/utils';

const CLASES_ESTADO: Record<EstadoExpediente, string> = {
  SIN_EMPEZAR: 'bg-muted text-muted-foreground',
  EN_ARMADO: 'bg-advertencia-fondo text-advertencia',
  GENERADO: 'bg-info-fondo text-info',
  ENVIADO: 'bg-exito-fondo text-exito',
};

export function EstadoExpedienteBadge({
  estado,
  className,
}: {
  estado: EstadoExpediente;
  className?: string;
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap',
        CLASES_ESTADO[estado],
        className,
      )}
    >
      {NOMBRE_ESTADO_EXPEDIENTE[estado]}
    </span>
  );
}

/** Sombreado de un dato obligatorio que todavía falta (REQ-099). */
export const CLASE_FALTA = 'border-advertencia bg-advertencia-fondo';
