import { NOMBRE_ESTADO_EXPEDIENTE, type EstadoExpediente, type PlazoCierre } from '@citec/shared';
import { formatearFecha } from '@/lib/formato';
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

const dias = (n: number) => `${n} ${n === 1 ? 'día' : 'días'}`;

/** Días que quedan para completar el informe y el acta (REQ-119). */
export function TextoPlazoCierre({ cierre }: { cierre: PlazoCierre | null }) {
  if (!cierre) return <span className="text-muted-foreground">—</span>;
  return (
    <span
      className={cn(
        cierre.nivel === 'VENCIDO' && 'font-medium text-error',
        cierre.nivel === 'ALERTA' && 'font-medium text-advertencia',
      )}
    >
      {cierre.dias < 0
        ? `Vencido hace ${dias(-cierre.dias)}`
        : cierre.dias === 0
          ? 'Vence hoy'
          : `${cierre.dias === 1 ? 'Queda' : 'Quedan'} ${dias(cierre.dias)}`}
      <span className="block text-xs font-normal text-muted-foreground">
        {formatearFecha(cierre.vence)}
      </span>
    </span>
  );
}

/** Sombreado de un dato obligatorio que todavía falta (REQ-099). */
export const CLASE_FALTA = 'border-advertencia bg-advertencia-fondo';

/** Lista nativa con el aspecto de los demás campos, para filas y tarjetas densas. */
export const CLASE_SELECT_NATIVO =
  'h-9 w-full rounded-md border border-input bg-background px-2 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50';
