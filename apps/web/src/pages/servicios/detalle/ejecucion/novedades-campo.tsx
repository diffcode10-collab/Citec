import { useQueryClient } from '@tanstack/react-query';
import { CalendarClockIcon, CheckIcon, ClockIcon, TriangleAlertIcon } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Seccion } from '@/components/seccion';
import { MotivoDialog } from '@/components/motivo-dialog';
import { Button } from '@/components/ui/button';
import { mensajeDeError } from '@/lib/api';
import {
  atenderReporteCampo,
  refrescarServicio,
  TITULO_REPORTE,
  useReportesCampo,
  type ReporteCampo,
} from '@/lib/ejecucion';
import { formatearFechaHora } from '@/lib/formato';
import { cn } from '@/lib/utils';
import { BotonDescargar } from './comun';

/** Plazo del informe escrito de un incidente (contrato con Solgas). */
export function PlazoInforme({ limite }: { limite: string }) {
  const vencido = new Date(limite) < new Date();
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 text-xs font-medium',
        vencido ? 'text-error' : 'text-advertencia',
      )}
    >
      <ClockIcon aria-hidden="true" className="size-3.5" />
      {vencido ? 'Informe escrito vencido el' : 'Informe escrito hasta el'}{' '}
      {formatearFechaHora(limite)}
    </span>
  );
}

/** Pide qué se hizo y marca el reporte como atendido. */
export function DialogoAtender({
  reporte,
  onCerrar,
}: {
  reporte: ReporteCampo | null;
  onCerrar: () => void;
}) {
  const queryClient = useQueryClient();

  async function confirmar(nota: string) {
    if (!reporte) return;
    try {
      await atenderReporteCampo(reporte.id, nota);
    } catch (error) {
      toast.error(mensajeDeError(error));
      throw error;
    }
    toast.success('Marcado como atendido');
    await refrescarServicio(queryClient, reporte.servicioId);
  }

  return (
    <MotivoDialog
      abierto={reporte !== null}
      onAbiertoChange={(abierto) => (abierto ? undefined : onCerrar())}
      titulo="Marcar como atendido"
      descripcion={reporte ? `«${reporte.descripcion}»` : undefined}
      etiqueta="Qué se hizo"
      textoConfirmar="Marcar atendido"
      destructivo={false}
      onConfirmar={confirmar}
    />
  );
}

/**
 * Incidentes y días que el líder no pudo ejecutar (REQ-105). Los adicionales van en su propio
 * bloque. Sin novedades no se muestra nada.
 */
export function NovedadesDeCampo({
  servicioId,
  puedeAtender,
}: {
  servicioId: number;
  puedeAtender: boolean;
}) {
  const [aAtender, setAAtender] = useState<ReporteCampo | null>(null);
  const novedades = (useReportesCampo(servicioId).data?.reportes ?? []).filter(
    (r) => r.tipo !== 'ADICIONAL',
  );
  if (novedades.length === 0) return null;

  return (
    <Seccion
      titulo="Novedades de campo"
      descripcion="Lo que la cuadrilla informó desde la app. Un día sin ejecutar se resuelve al reprogramarlo o anularlo."
    >
      <ul className="flex flex-col divide-y rounded-md border bg-card">
        {novedades.map((novedad) => (
          <FilaNovedad
            key={novedad.id}
            novedad={novedad}
            onAtender={puedeAtender ? () => setAAtender(novedad) : undefined}
          />
        ))}
      </ul>
      <DialogoAtender reporte={aAtender} onCerrar={() => setAAtender(null)} />
    </Seccion>
  );
}

function FilaNovedad({ novedad, onAtender }: { novedad: ReporteCampo; onAtender?: () => void }) {
  const pendiente = novedad.estado === 'PENDIENTE';
  const Icono = novedad.tipo === 'INCIDENTE' ? TriangleAlertIcon : CalendarClockIcon;
  const textoId = `novedad-${novedad.id}`;
  return (
    <li className="flex flex-wrap items-start gap-x-4 gap-y-2 px-3 py-3 text-sm">
      <div className="flex min-w-0 flex-1 basis-72 flex-col gap-1">
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span
            className={cn(
              'inline-flex items-center gap-1 font-medium',
              pendiente && (novedad.tipo === 'INCIDENTE' ? 'text-error' : 'text-advertencia'),
            )}
          >
            <Icono aria-hidden="true" className="size-4" />
            {TITULO_REPORTE[novedad.tipo]}
          </span>
          {pendiente && novedad.limiteInforme ? (
            <PlazoInforme limite={novedad.limiteInforme} />
          ) : null}
        </p>
        <p id={textoId}>{novedad.descripcion}</p>
        <p className="text-xs text-muted-foreground">
          {novedad.creadoPor.nombre} · {formatearFechaHora(novedad.ocurridoEn)}
        </p>
        {pendiente ? null : (
          <p className="text-xs text-muted-foreground">
            <CheckIcon aria-hidden="true" className="mr-1 inline size-3.5 text-exito" />
            Atendido{novedad.respuesta ? `: ${novedad.respuesta}` : ''}
            {novedad.atendidoPor
              ? ` · ${novedad.atendidoPor.nombre} · ${formatearFechaHora(novedad.atendidoEn)}`
              : ''}
          </p>
        )}
      </div>
      {novedad.archivo ? <BotonDescargar archivo={novedad.archivo} texto="Ver foto" /> : null}
      {pendiente && onAtender ? (
        <Button
          type="button"
          size="xs"
          variant="outline"
          aria-describedby={textoId}
          onClick={onAtender}
        >
          <CheckIcon aria-hidden="true" />
          Marcar atendido
        </Button>
      ) : null}
    </li>
  );
}
