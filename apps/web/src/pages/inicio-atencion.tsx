import { NOMBRE_ATENCION, TIPOS_ATENCION, type TipoAtencion } from '@citec/shared';
import { Link } from '@tanstack/react-router';
import { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { type AlertaAtencion, useAtencion } from '@/lib/datos';
import { formatearFecha } from '@/lib/formato';

/** Servicios que se listan antes de «Ver todos». */
const MAXIMO = 6;

function cuando({ tipo, desde, hora }: AlertaAtencion): string | null {
  if (!desde) return null;
  const dia = formatearFecha(desde);
  if (tipo !== 'SIN_INICIO') return `ejecutado el ${dia}`;
  return hora ? `programado el ${dia} a las ${hora}` : `programado el ${dia}`;
}

/**
 * Servicios sin inicio, sin evidencias o con el acta pendiente (REQ-120). Si no hay ninguno, el
 * panel no ocupa lugar.
 */
export function ServiciosPorAtender({ baseId }: { baseId?: number }) {
  const tituloId = useId();
  const [elegido, setElegido] = useState<TipoAtencion | null>(null);
  const [todos, setTodos] = useState(false);
  const alertas = useAtencion(baseId).data ?? [];
  const grupos = TIPOS_ATENCION.map((tipo) => ({
    tipo,
    alertas: alertas.filter((a) => a.tipo === tipo),
  })).filter((g) => g.alertas.length > 0);
  // Al atender lo último de un tipo, se pasa al siguiente que tenga algo.
  const grupo = grupos.find((g) => g.tipo === elegido) ?? grupos[0];
  if (!grupo) return null;
  const visibles = todos ? grupo.alertas : grupo.alertas.slice(0, MAXIMO);
  return (
    <section
      aria-labelledby={tituloId}
      className="flex flex-col gap-3 sombra-tarjeta rounded-lg border bg-card p-4 text-card-foreground"
    >
      <h2 id={tituloId} className="text-base font-semibold">
        Servicios por atender
      </h2>
      <div role="group" aria-label="Tipo de alerta" className="flex flex-wrap gap-2">
        {grupos.map(({ tipo, alertas: delTipo }) => (
          <Button
            key={tipo}
            type="button"
            size="sm"
            variant={tipo === grupo.tipo ? 'default' : 'outline'}
            aria-pressed={tipo === grupo.tipo}
            onClick={() => {
              setElegido(tipo);
              setTodos(false);
            }}
          >
            {NOMBRE_ATENCION[tipo]}
            <span className="cifras">({delTipo.length})</span>
          </Button>
        ))}
      </div>
      <ul className="grid gap-x-6 md:grid-cols-2">
        {visibles.map((alerta) => {
          const { servicio } = alerta;
          return (
            <li key={servicio.id} className="flex flex-col gap-0.5 border-t py-2 text-sm">
              <Link
                to="/servicios/$servicioId"
                params={{ servicioId: String(servicio.id) }}
                className="cifras self-start font-medium break-all text-primary underline-offset-4 hover:underline"
              >
                {servicio.codigoActa}
              </Link>
              <p className="text-xs">
                {[alerta.detalle, cuando(alerta)].filter(Boolean).join(' · ')}
              </p>
              <p className="text-xs text-muted-foreground">
                <span className="cifras">{servicio.instalacion.numero}</span> ·{' '}
                {servicio.instalacion.razonSocial} · {servicio.base.nombre}
              </p>
            </li>
          );
        })}
      </ul>
      {grupo.alertas.length > MAXIMO ? (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="self-start"
          aria-expanded={todos}
          onClick={() => setTodos(!todos)}
        >
          {todos ? 'Ver menos' : `Ver los ${grupo.alertas.length} servicios`}
        </Button>
      ) : null}
    </section>
  );
}
