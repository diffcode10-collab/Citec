import { CATEGORIAS_SEMAFORO, ETIQUETA_SEMAFORO, type CategoriaSemaforo } from '@citec/shared';
import { cn } from '@/lib/utils';

/** Punto de color de cada categoría; el nombre siempre va escrito al lado. */
const PUNTO: Record<CategoriaSemaforo, string> = {
  VENCIDO: 'bg-alerta-vencido',
  PROGRAMACION_VENCIDA: 'bg-error',
  HASTA_7_DIAS: 'bg-advertencia',
  HASTA_30_DIAS: 'bg-brand-accent',
  EN_PLAZO: 'bg-exito',
  SIN_FECHA_LIMITE: 'bg-neutral-400',
};

/**
 * Semáforo del backlog (REQ-112): cuántos servicios abiertos hay en cada categoría. Elegir una
 * filtra la bolsa; volver a elegirla quita el filtro.
 */
export function FiltroSemaforo({
  conteo,
  elegida,
  onElegir,
}: {
  conteo?: Record<CategoriaSemaforo, number>;
  elegida: CategoriaSemaforo | null;
  onElegir: (categoria: CategoriaSemaforo | null) => void;
}) {
  return (
    <div
      role="group"
      aria-label="Semáforo de los servicios abiertos"
      className="flex flex-wrap gap-2"
    >
      {CATEGORIAS_SEMAFORO.map((categoria) => {
        const activa = elegida === categoria;
        return (
          <button
            key={categoria}
            type="button"
            aria-pressed={activa}
            onClick={() => onElegir(activa ? null : categoria)}
            className={cn(
              'inline-flex min-h-9 items-center gap-2 rounded-md border bg-card px-3 text-sm transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
              activa && 'border-primary bg-primary-50 font-medium',
            )}
          >
            <span
              aria-hidden="true"
              className={cn('size-2.5 shrink-0 rounded-full', PUNTO[categoria])}
            />
            {ETIQUETA_SEMAFORO[categoria]}{' '}
            <span className="cifras font-semibold tabular-nums">{conteo?.[categoria] ?? '–'}</span>
          </button>
        );
      })}
    </div>
  );
}
