import type { ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';
import { nombreEquipo, type SesionAbierta } from '@/lib/accesos';
import { formatearFechaHora } from '@/lib/formato';

/** Sesiones abiertas: equipo, conexión y último uso. */
export function ListaSesiones({
  sesiones,
  accion,
}: {
  sesiones: SesionAbierta[];
  accion?: (sesion: SesionAbierta) => ReactNode;
}) {
  return (
    <ul className="divide-y">
      {sesiones.map((sesion) => (
        <li key={sesion.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
          <div className="min-w-0">
            <p className="flex flex-wrap items-center gap-2 font-medium">
              {nombreEquipo(sesion.agente)}
              {sesion.actual ? <Badge variant="outline">Esta sesión</Badge> : null}
            </p>
            <p className="text-xs break-words text-muted-foreground tabular-nums">
              Último uso {formatearFechaHora(sesion.ultimoUsoEn)} · desde{' '}
              {formatearFechaHora(sesion.creadaEn)}
              {sesion.ip ? (
                <>
                  {' · '}
                  <span className="whitespace-nowrap">IP {sesion.ip}</span>
                </>
              ) : null}
            </p>
          </div>
          {accion?.(sesion)}
        </li>
      ))}
    </ul>
  );
}
