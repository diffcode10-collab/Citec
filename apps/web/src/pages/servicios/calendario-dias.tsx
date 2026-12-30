import { dentroDelRango, fechaLarga } from '@citec/shared';
import { ChevronLeftIcon, ChevronRightIcon } from 'lucide-react';
import { useId } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

/**
 * Calendario para elegir los días de trabajo de un servicio (REQ-057). Los días no tienen que
 * ser seguidos: cada día del mes es una casilla nativa (selección múltiple accesible por teclado
 * y lector de pantalla). Solo se pueden marcar los días del plazo; el inicio y fin tentativos se
 * resaltan como guía.
 */

const DIAS_SEMANA = [
  ['Lu', 'lunes'],
  ['Ma', 'martes'],
  ['Mi', 'miércoles'],
  ['Ju', 'jueves'],
  ['Vi', 'viernes'],
  ['Sá', 'sábado'],
  ['Do', 'domingo'],
] as const;

const fmtMes = new Intl.DateTimeFormat('es-PE', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});
const fmtDiaLargo = new Intl.DateTimeFormat('es-PE', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});

const aFecha = (dia: string) => new Date(`${dia}T00:00:00.000Z`);
const aTexto = (fecha: Date) => fecha.toISOString().slice(0, 10);

/** `AAAA-MM` sumando meses. */
export function sumarMes(mes: string, delta: number): string {
  const [anio, numero] = mes.split('-').map(Number) as [number, number];
  const indice = anio * 12 + numero - 1 + delta;
  return `${Math.floor(indice / 12)}-${String((indice % 12) + 1).padStart(2, '0')}`;
}

/** Días del mes (`AAAA-MM-DD`) y cuántas celdas vacías van antes (la semana empieza el lunes). */
function diasDelMes(mes: string): { vacias: number; dias: string[] } {
  const primero = aFecha(`${mes}-01`);
  const vacias = (primero.getUTCDay() + 6) % 7;
  const dias: string[] = [];
  for (let fecha = primero; aTexto(fecha).startsWith(mes);) {
    dias.push(aTexto(fecha));
    fecha = new Date(fecha.getTime() + 86_400_000);
  }
  return { vacias, dias };
}

/** «miércoles, 2 de diciembre de 2026». */
export function nombreDia(dia: string): string {
  return fmtDiaLargo.format(aFecha(dia));
}

export function CalendarioDias({
  mes,
  onCambiarMes,
  desde,
  limite,
  tentativo,
  seleccion,
  onAlternar,
  disabled,
  invalido,
  descripcionId,
}: {
  /** Mes visible `AAAA-MM`. */
  mes: string;
  onCambiarMes: (mes: string) => void;
  /** Primer día que se puede elegir (`AAAA-MM-DD`). */
  desde: string;
  /** Fecha límite: los días que la pasan se marcan, pero se pueden elegir (REQ-136). */
  limite: string | null;
  /** Inicio y fin tentativos (días), para resaltarlos. */
  tentativo: { desde: string; hasta: string } | null;
  seleccion: readonly string[];
  onAlternar: (dia: string) => void;
  disabled?: boolean;
  invalido?: boolean;
  /** Id del texto de ayuda o error que describe el grupo. */
  descripcionId?: string;
}) {
  const tituloId = useId();
  const { vacias, dias } = diasDelMes(mes);
  const hayAnterior = sumarMes(mes, -1) >= desde.slice(0, 7);
  const pasaLimite = (dia: string) => limite !== null && dia > limite && dia >= desde;
  const titulo = fmtMes.format(aFecha(`${mes}-01`));

  return (
    <div className="flex flex-col gap-2" aria-describedby={descripcionId}>
      <div className="flex items-center justify-between gap-2">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-8"
          disabled={disabled || !hayAnterior}
          onClick={() => onCambiarMes(sumarMes(mes, -1))}
          aria-label="Mes anterior"
        >
          <ChevronLeftIcon aria-hidden="true" />
        </Button>
        <p id={tituloId} className="text-sm font-medium first-letter:uppercase" aria-live="polite">
          {titulo}
        </p>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-8"
          disabled={disabled}
          onClick={() => onCambiarMes(sumarMes(mes, 1))}
          aria-label="Mes siguiente"
        >
          <ChevronRightIcon aria-hidden="true" />
        </Button>
      </div>
      <div
        role="group"
        aria-labelledby={tituloId}
        aria-invalid={invalido || undefined}
        className="grid grid-cols-7 gap-1"
      >
        {DIAS_SEMANA.map(([corto, largo]) => (
          <abbr
            key={corto}
            title={largo}
            aria-hidden="true"
            className="pb-1 text-center text-xs font-medium text-muted-foreground no-underline"
          >
            {corto}
          </abbr>
        ))}
        {Array.from({ length: vacias }, (_, i) => (
          <span key={`vacia-${i}`} aria-hidden="true" />
        ))}
        {dias.map((dia) => {
          const permitido = dia >= desde;
          const marcado = seleccion.includes(dia);
          const enTentativo =
            tentativo !== null && dentroDelRango(dia, tentativo.desde, tentativo.hasta);
          return (
            <label
              key={dia}
              className={cn(
                'cifras relative flex h-9 items-center justify-center rounded-md border text-sm select-none',
                'has-focus-visible:ring-2 has-focus-visible:ring-ring has-focus-visible:ring-offset-1',
                permitido
                  ? 'cursor-pointer border-border hover:bg-accent hover:text-accent-foreground'
                  : 'cursor-not-allowed border-transparent text-muted-foreground/50 line-through',
                enTentativo && permitido && !marcado && 'bg-muted',
                pasaLimite(dia) && !marcado && 'font-medium text-advertencia',
                marcado &&
                  'border-primary bg-primary font-semibold text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground',
                disabled && 'pointer-events-none opacity-60',
              )}
            >
              <input
                type="checkbox"
                className="sr-only"
                checked={marcado}
                disabled={disabled || (!permitido && !marcado)}
                onChange={() => onAlternar(dia)}
                aria-label={nombreDia(dia)}
              />
              <span aria-hidden="true">{Number(dia.slice(8, 10))}</span>
            </label>
          );
        })}
      </div>
      {limite !== null && dias.some(pasaLimite) ? (
        <p className="text-xs text-muted-foreground">
          En <span className="font-medium text-advertencia">ámbar</span>, los días después de la
          fecha límite ({fechaLarga(limite)}).
        </p>
      ) : null}
    </div>
  );
}
