import { CheckIcon, MinusIcon } from 'lucide-react';
import { Seccion } from '@/components/seccion';
import { mensajeDeError } from '@/lib/api';
import { formatearCantidad, useReportesCampo, type TrabajoCampo } from '@/lib/ejecucion';
import { formatearFechaHora } from '@/lib/formato';
import { ErrorRaiz } from './comun';

/**
 * Partidas cotizadas con lo que el líder marcó desde la app de campo (REQ-104). Solo informa: la
 * valorización la sigue decidiendo el analista. Sin marcas de campo no se muestra nada.
 */
export function TrabajosDeCampo({ servicioId }: { servicioId: number }) {
  const consulta = useReportesCampo(servicioId);
  if (consulta.isError) {
    return (
      <Seccion titulo="Trabajos marcados en campo">
        <ErrorRaiz>{mensajeDeError(consulta.error)}</ErrorRaiz>
      </Seccion>
    );
  }
  const trabajos = consulta.data?.trabajos ?? [];
  if (!trabajos.some((t) => t.realizado !== null)) return null;
  const hechos = trabajos.filter((t) => t.realizado).length;

  return (
    <Seccion
      titulo="Trabajos marcados en campo"
      descripcion={`El líder marcó ${hechos} de ${trabajos.length} partidas cotizadas. Es informativo: no cambia la valorización.`}
    >
      <ul className="flex flex-col divide-y rounded-md border bg-card">
        {trabajos.map((trabajo) => (
          <FilaTrabajo key={trabajo.lineaId} trabajo={trabajo} />
        ))}
      </ul>
    </Seccion>
  );
}

function FilaTrabajo({ trabajo }: { trabajo: TrabajoCampo }) {
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2 text-sm">
      <span className="min-w-0 flex-1 basis-56">{trabajo.descripcion}</span>
      <span className="cifras text-muted-foreground">
        {formatearCantidad(trabajo.cantidad)} {trabajo.unidad}
      </span>
      {trabajo.realizado ? (
        <span className="inline-flex items-center gap-1 font-medium text-exito">
          <CheckIcon aria-hidden="true" className="size-4" />
          Hecho
        </span>
      ) : (
        <span className="inline-flex items-center gap-1 text-muted-foreground">
          <MinusIcon aria-hidden="true" className="size-4" />
          Sin marcar
        </span>
      )}
      {trabajo.realizado && trabajo.marcadoEn ? (
        <span className="text-xs text-muted-foreground">
          {trabajo.marcadoPor} · {formatearFechaHora(trabajo.marcadoEn)}
        </span>
      ) : null}
    </li>
  );
}
