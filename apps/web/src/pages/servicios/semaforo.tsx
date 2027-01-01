import { CATEGORIAS_SEMAFORO, ETIQUETA_SEMAFORO, type CategoriaSemaforo } from '@citec/shared';
import { cn } from '@/lib/utils';

/** Punto de color de cada categoría; el nombre siempre va escrito al lado. */
const PUNTO: Record<CategoriaSemaforo, string> = {
  VENCIDO: 'bg-alerta-vencido',
  // Hueco: está atrasada la programación, no la fecha límite.
  PROGRAMACION_VENCIDA: 'border-2 border-alerta-vencido',
  HASTA_7_DIAS: 'bg-estado-reprogramado',
  HASTA_30_DIAS: 'bg-estado-pendiente',
  EN_PLAZO: 'bg-estado-ejecutado',
  SIN_FECHA_LIMITE: 'bg-neutral-400',
};

/** «Vence en» solo se lee en voz alta: sin él, las seis categorías entran en una línea (REQ-156). */
const PREFIJO = 'Vence en ';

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
      className="flex flex-wrap gap-1.5"
    >
      {CATEGORIAS_SEMAFORO.map((categoria) => {
        const activa = elegida === categoria;
        const etiqueta = ETIQUETA_SEMAFORO[categoria];
        const conPrefijo = etiqueta.startsWith(PREFIJO);
        return (
          <button
            key={categoria}
            type="button"
            aria-pressed={activa}
            onClick={() => onElegir(activa ? null : categoria)}
            className={cn(
              'inline-flex min-h-9 items-center gap-1.5 rounded-md border bg-card px-2.5 text-sm transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
              activa && 'border-primary bg-primary-100 font-semibold',
            )}
          >
            <span
              aria-hidden="true"
              className={cn('size-2.5 shrink-0 rounded-full', PUNTO[categoria])}
            />
            <span>
              {conPrefijo ? <span className="sr-only">{PREFIJO}</span> : null}
              {conPrefijo ? etiqueta.slice(PREFIJO.length) : etiqueta}
            </span>{' '}
            <span className="cifras font-semibold tabular-nums">{conteo?.[categoria] ?? '–'}</span>
          </button>
        );
      })}
    </div>
  );
}
