import { NOMBRE_VENCIMIENTO_INSTALACION } from '@citec/shared';
import { Link } from '@tanstack/react-router';
import { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { useVencimientosInstalacion } from '@/lib/datos';
import { formatearFecha } from '@/lib/formato';
import { cn } from '@/lib/utils';

/** Vencimientos que se listan antes de «Ver todos». */
const MAXIMO = 6;

function textoPlazo(dias: number): string {
  if (dias === 0) return 'vence hoy';
  const n = Math.abs(dias);
  const cuenta = `${n} ${n === 1 ? 'día' : 'días'}`;
  return dias < 0 ? `venció hace ${cuenta}` : `vence en ${cuenta}`;
}

/**
 * Preventivo, recertificación o inspección por vencer (REQ-121). Si no hay ninguno, el panel no
 * ocupa lugar.
 */
export function VencimientosDeInstalaciones({ baseId }: { baseId?: number }) {
  const tituloId = useId();
  const [todos, setTodos] = useState(false);
  const vencimientos = useVencimientosInstalacion(baseId).data ?? [];
  if (vencimientos.length === 0) return null;
  const visibles = todos ? vencimientos : vencimientos.slice(0, MAXIMO);
  return (
    <section
      aria-labelledby={tituloId}
      className="@container flex min-w-0 flex-col gap-2 sombra-tarjeta rounded-lg border bg-card p-4 text-card-foreground"
    >
      <h2 id={tituloId} className="text-base font-semibold">
        Instalaciones por vencer ({vencimientos.length})
      </h2>
      <ul className="grid gap-x-6 @3xl:grid-cols-2">
        {visibles.map((v) => (
          <li key={v.id} className="flex flex-col gap-0.5 border-t py-2 text-sm">
            <p>
              <Link
                to="/instalaciones/$instalacionId"
                params={{ instalacionId: String(v.instalacion.id) }}
                className="cifras font-medium text-primary underline-offset-4 hover:underline"
              >
                {v.instalacion.numero}
              </Link>
              <span className="text-xs text-muted-foreground"> · {v.instalacion.razonSocial}</span>
            </p>
            <p
              className={cn(
                'text-xs',
                v.nivel === 'VENCIDO' ? 'font-medium text-error' : 'text-advertencia',
              )}
            >
              {NOMBRE_VENCIMIENTO_INSTALACION[v.tipo]}
              {v.tanque ? ` (tanque ${v.tanque.serie})` : ''}: {textoPlazo(v.dias)}{' '}
              <span className="cifras">({formatearFecha(v.vence)})</span>
            </p>
          </li>
        ))}
      </ul>
      {vencimientos.length > MAXIMO ? (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="self-start"
          aria-expanded={todos}
          onClick={() => setTodos(!todos)}
        >
          {todos ? 'Ver menos' : `Ver los ${vencimientos.length} vencimientos`}
        </Button>
      ) : null}
    </section>
  );
}
