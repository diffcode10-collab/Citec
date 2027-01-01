import { MoreHorizontalIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

export interface AccionDeFila {
  texto: string;
  onElegir: () => void;
  /** En rojo: inactivar, eliminar. */
  destructiva?: boolean;
  deshabilitada?: boolean;
}

/**
 * Acciones menos usadas de una fila, detrás de «…» (REQ-162). Las que se usan a diario quedan a la
 * vista; así la tabla entra completa y no hay que desplazarla para llegar a los botones.
 */
export function MenuDeFila({ etiqueta, acciones }: { etiqueta: string; acciones: AccionDeFila[] }) {
  if (acciones.length === 0) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" aria-label={etiqueta}>
          <MoreHorizontalIcon aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {acciones.map(({ texto, onElegir, destructiva, deshabilitada }) => (
          <DropdownMenuItem
            key={texto}
            variant={destructiva ? 'destructive' : 'default'}
            disabled={deshabilitada}
            onSelect={onElegir}
          >
            {texto}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
