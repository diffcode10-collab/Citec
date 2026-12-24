import { Link } from '@tanstack/react-router';
import { useId } from 'react';
import { TITULO_REPORTE, useReportesPendientes } from '@/lib/ejecucion';
import { formatearFechaHora } from '@/lib/formato';
import { cn } from '@/lib/utils';
import { PlazoInforme } from './servicios/detalle/ejecucion/novedades-campo';

/** Cuántos reportes se listan en el panel. */
const MAXIMO = 5;

/**
 * Lo que los líderes informaron desde la app y espera a la oficina (REQ-105): incidentes, días sin
 * ejecutar y adicionales. Si no hay nada, el panel no ocupa lugar.
 */
export function ReportesPorAtender() {
  const tituloId = useId();
  const pendientes = useReportesPendientes().data ?? [];
  if (pendientes.length === 0) return null;
  return (
    <section
      aria-labelledby={tituloId}
      className="flex flex-col gap-2 rounded-lg border bg-card p-4 text-card-foreground"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 id={tituloId} className="text-sm font-semibold">
          Reportes de campo por atender ({pendientes.length})
        </h2>
        <p className="text-xs text-muted-foreground">
          Informados por los líderes desde la app · todas tus bases
        </p>
      </div>
      <ul className="flex flex-col divide-y divide-border">
        {pendientes.slice(0, MAXIMO).map((reporte) => (
          <li key={reporte.id} className="flex flex-col gap-0.5 py-2 text-sm">
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span
                className={cn(
                  'font-medium',
                  reporte.tipo === 'INCIDENTE' ? 'text-error' : 'text-advertencia',
                )}
              >
                {TITULO_REPORTE[reporte.tipo]}
              </span>
              <Link
                to="/servicios/$servicioId"
                params={{ servicioId: String(reporte.servicio.id) }}
                search={{ pestana: 'ejecucion' }}
                className="font-medium text-primary underline-offset-4 hover:underline"
              >
                {reporte.servicio.instalacion.razonSocial}
              </Link>
              {reporte.limiteInforme ? <PlazoInforme limite={reporte.limiteInforme} /> : null}
            </p>
            <p className="line-clamp-2">{reporte.descripcion}</p>
            <p className="text-xs text-muted-foreground">
              {reporte.creadoPor.nombre} · {formatearFechaHora(reporte.ocurridoEn)}
            </p>
          </li>
        ))}
      </ul>
      {pendientes.length > MAXIMO ? (
        <p className="text-xs text-muted-foreground">
          Se muestran los {MAXIMO} primeros; al atenderlos aparecen los demás.
        </p>
      ) : null}
    </section>
  );
}
