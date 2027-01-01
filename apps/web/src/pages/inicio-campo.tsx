import { Link } from '@tanstack/react-router';
import { CheckIcon } from 'lucide-react';
import { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { TITULO_REPORTE, useReportesPendientes, type ReporteCampo } from '@/lib/ejecucion';
import { formatearFechaHora } from '@/lib/formato';
import { cn } from '@/lib/utils';
import { BotonDescargar } from './servicios/detalle/ejecucion/comun';
import { DialogoAtender, PlazoInforme } from './servicios/detalle/ejecucion/novedades-campo';

/** Cuántos reportes se listan en el panel. */
const MAXIMO = 5;

/**
 * Lo que los técnicos informaron desde la app y espera a la oficina (REQ-105): incidentes, días sin
 * ejecutar y adicionales. Si no hay nada, el panel no ocupa lugar.
 */
export function ReportesPorAtender() {
  const tituloId = useId();
  const pendientes = useReportesPendientes().data ?? [];
  if (pendientes.length === 0) return null;
  return (
    <section
      aria-labelledby={tituloId}
      className="flex flex-col gap-2 sombra-tarjeta rounded-lg border bg-card p-4 text-card-foreground"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 id={tituloId} className="text-base font-semibold">
          Reportes de campo por atender ({pendientes.length})
        </h2>
        <p className="text-xs text-muted-foreground">
          Informados por los técnicos desde la app · todas tus bases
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

/**
 * Incidentes por atender en Homologación, que es el inicio del SOMA (REQ-105). El SOMA no entra a
 * la ejecución del servicio (lleva montos): los atiende desde aquí.
 */
export function IncidentesPorAtender() {
  const tituloId = useId();
  const [aAtender, setAAtender] = useState<ReporteCampo | null>(null);
  const incidentes = (useReportesPendientes().data ?? []).filter((r) => r.tipo === 'INCIDENTE');
  // El diálogo sigue montado al atender el último, para que se cierre con normalidad.
  if (incidentes.length === 0 && aAtender === null) return null;
  return (
    <section
      aria-labelledby={tituloId}
      className="mb-4 flex flex-col gap-2 sombra-tarjeta rounded-lg border bg-card p-4 text-card-foreground"
    >
      <h2 id={tituloId} className="text-base font-semibold">
        Incidentes de campo por atender ({incidentes.length})
      </h2>
      <ul className="flex flex-col divide-y divide-border">
        {incidentes.map((incidente) => {
          const textoId = `incidente-${incidente.id}`;
          return (
            <li
              key={incidente.id}
              className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 py-2 text-sm"
            >
              <div className="flex min-w-0 flex-1 basis-72 flex-col gap-0.5">
                <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="font-medium">{incidente.servicio.instalacion.razonSocial}</span>
                  {incidente.limiteInforme ? (
                    <PlazoInforme limite={incidente.limiteInforme} />
                  ) : null}
                </p>
                <p id={textoId}>{incidente.descripcion}</p>
                <p className="text-xs text-muted-foreground">
                  Acta {incidente.servicio.codigoActa} · {incidente.creadoPor.nombre} ·{' '}
                  {formatearFechaHora(incidente.ocurridoEn)}
                </p>
              </div>
              {incidente.archivo ? (
                <BotonDescargar archivo={incidente.archivo} texto="Ver foto" />
              ) : null}
              <Button
                type="button"
                size="xs"
                variant="outline"
                aria-describedby={textoId}
                onClick={() => setAAtender(incidente)}
              >
                <CheckIcon aria-hidden="true" />
                Marcar atendido
              </Button>
            </li>
          );
        })}
      </ul>
      <DialogoAtender reporte={aAtender} onCerrar={() => setAAtender(null)} />
    </section>
  );
}
