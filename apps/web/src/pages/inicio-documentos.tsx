import { Link } from '@tanstack/react-router';
import { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { useDocumentosPorVencer } from '@/lib/datos';
import { formatearFecha } from '@/lib/formato';
import { cn } from '@/lib/utils';

/** Personas que se listan antes de «Ver todas». */
const MAXIMO = 6;

function textoPlazo(dias: number): string {
  const n = Math.abs(dias);
  if (dias === 0) return 'vence hoy';
  const cuenta = `${n} ${n === 1 ? 'día' : 'días'}`;
  return dias < 0 ? `vencido hace ${cuenta}` : `vence en ${cuenta}`;
}

/**
 * SCTR, examen médico e inducción vencidos o por vencer (REQ-111). Con uno vencido la persona no se
 * puede programar. Si no hay ninguno, el panel no ocupa lugar.
 */
export function DocumentosPorVencer({ baseId }: { baseId?: number }) {
  const tituloId = useId();
  const [todas, setTodas] = useState(false);
  const personas = useDocumentosPorVencer(baseId).data ?? [];
  if (personas.length === 0) return null;
  const visibles = todas ? personas : personas.slice(0, MAXIMO);
  return (
    <section
      aria-labelledby={tituloId}
      className="flex flex-col gap-2 sombra-tarjeta rounded-lg border bg-card p-4 text-card-foreground"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 id={tituloId} className="text-base font-semibold">
          Documentos del personal por vencer ({personas.length}{' '}
          {personas.length === 1 ? 'persona' : 'personas'})
        </h2>
        <Link
          to="/maestros/cuadrillas"
          className="text-sm font-medium text-primary underline-offset-4 hover:underline"
        >
          Ir a Cuadrillas y personal
        </Link>
      </div>
      <ul className="grid gap-x-6 md:grid-cols-2">
        {visibles.map((persona) => (
          <li key={persona.id} className="flex flex-col gap-0.5 border-t py-2 text-sm">
            <p>
              <span className="font-medium">
                {persona.nombres} {persona.apellidos}
              </span>
              <span className="text-xs text-muted-foreground"> · {persona.base.nombre}</span>
            </p>
            {persona.documentos.map((d) => (
              <p
                key={d.campo}
                className={cn(
                  'text-xs',
                  d.nivel === 'VENCIDO' ? 'font-medium text-error' : 'text-advertencia',
                )}
              >
                {d.nombre}: {textoPlazo(d.dias)}{' '}
                <span className="cifras tabular-nums">({formatearFecha(d.vence)})</span>
              </p>
            ))}
          </li>
        ))}
      </ul>
      {personas.length > MAXIMO ? (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="self-start"
          aria-expanded={todas}
          onClick={() => setTodas(!todas)}
        >
          {todas ? 'Ver menos' : `Ver las ${personas.length} personas`}
        </Button>
      ) : null}
    </section>
  );
}
