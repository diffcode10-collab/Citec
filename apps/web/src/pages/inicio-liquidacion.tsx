import { Link } from '@tanstack/react-router';
import { ChevronRightIcon } from 'lucide-react';
import { useId } from 'react';
import type { Tablero } from '@/lib/datos';
import { formatearDinero } from '@/lib/formato';

/**
 * Liquidación con Solgas en el panel de inicio (REQ-068): servicios con valorización FINAL
 * cuya acta aún no se envía y la suma de su monto final. Es un acumulado: respeta la base y el
 * lote, no el mes. Enlaza a la bolsa filtrada por «Por enviar».
 */
export function LiquidacionPendiente({
  liquidacion,
}: {
  liquidacion: NonNullable<Tablero['liquidacion']>;
}) {
  const tituloId = useId();
  const { actasPorEnviar, montoPorLiquidarUsd } = liquidacion;
  return (
    <section
      aria-labelledby={tituloId}
      className="flex flex-col gap-3 sombra-tarjeta rounded-lg border bg-card p-4 text-card-foreground"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 id={tituloId} className="text-base font-semibold">
          Liquidación con Solgas
        </h2>
        <p className="text-xs text-muted-foreground">
          Acumulado (no depende del mes) · montos en USD sin IGV
        </p>
      </div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <dl className="grid grid-cols-2 gap-x-8 gap-y-3">
          <div className="flex flex-col gap-1">
            <dt>
              <span className="block text-sm font-medium">Actas por enviar</span>
              <span className="block text-xs text-muted-foreground">
                Valorización FINAL sin envío a Solgas
              </span>
            </dt>
            <dd className="cifras text-2xl font-semibold tabular-nums">{actasPorEnviar}</dd>
          </div>
          <div className="flex flex-col gap-1">
            <dt>
              <span className="block text-sm font-medium">Monto por liquidar</span>
              <span className="block text-xs text-muted-foreground">Monto final de esas actas</span>
            </dt>
            <dd className="cifras text-2xl font-semibold tabular-nums">
              {formatearDinero(montoPorLiquidarUsd, 'USD')}
            </dd>
          </div>
        </dl>
        {actasPorEnviar > 0 ? (
          <Link
            to="/servicios"
            search={{ liquidacion: 'POR_ENVIAR' }}
            className="inline-flex items-center gap-1 text-sm font-medium text-primary underline-offset-4 hover:underline"
          >
            Ver actas por enviar
            <ChevronRightIcon aria-hidden="true" className="size-4" />
          </Link>
        ) : null}
      </div>
    </section>
  );
}
