import { useId, useMemo, useState } from 'react';
import { SearchIcon } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

export interface OpcionSelector {
  id: string;
  /** Texto principal: sobre él filtra la búsqueda junto con `detalle`. */
  etiqueta: string;
  /** Texto secundario a la derecha (precio, unidad…). */
  detalle?: string;
}

/** Minúsculas y sin tildes, para que «valvula» encuentre «VÁLVULA». */
function normalizar(texto: string): string {
  return texto.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

/**
 * Lista con búsqueda y selección múltiple, dentro del formulario (sin menú flotante que se
 * desborde). Escribir filtra por todas las palabras; lo marcado se conserva aunque el filtro lo
 * oculte.
 */
export function SelectorMultiple({
  opciones,
  seleccion,
  onCambiar,
  etiqueta,
  placeholder = 'Buscar…',
  vacio = 'Sin resultados.',
  disabled,
}: {
  opciones: OpcionSelector[];
  seleccion: string[];
  onCambiar: (ids: string[]) => void;
  /** Nombre accesible de la lista y del buscador. */
  etiqueta: string;
  placeholder?: string;
  vacio?: string;
  disabled?: boolean;
}) {
  const [consulta, setConsulta] = useState('');
  const idLista = useId();

  const visibles = useMemo(() => {
    const palabras = normalizar(consulta).split(/\s+/).filter(Boolean);
    if (palabras.length === 0) return opciones;
    return opciones.filter((o) => {
      const texto = normalizar(`${o.etiqueta} ${o.detalle ?? ''}`);
      return palabras.every((p) => texto.includes(p));
    });
  }, [opciones, consulta]);

  function alternar(id: string) {
    onCambiar(seleccion.includes(id) ? seleccion.filter((s) => s !== id) : [...seleccion, id]);
  }

  const todosVisiblesMarcados =
    visibles.length > 0 && visibles.every((o) => seleccion.includes(o.id));

  function marcarVisibles() {
    if (todosVisiblesMarcados) {
      const ocultar = new Set(visibles.map((o) => o.id));
      onCambiar(seleccion.filter((s) => !ocultar.has(s)));
    } else {
      onCambiar([
        ...seleccion,
        ...visibles.map((o) => o.id).filter((id) => !seleccion.includes(id)),
      ]);
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="relative">
        <SearchIcon
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
        />
        <Input
          type="search"
          role="searchbox"
          aria-label={`Buscar: ${etiqueta}`}
          aria-controls={idLista}
          autoComplete="off"
          placeholder={placeholder}
          value={consulta}
          disabled={disabled}
          onChange={(evento) => setConsulta(evento.target.value)}
          className="pl-9"
        />
      </div>

      <ul
        id={idLista}
        aria-label={etiqueta}
        className="max-h-52 overflow-y-auto rounded-md border bg-background"
      >
        {visibles.length === 0 ? (
          <li className="px-3 py-3 text-sm text-muted-foreground">{vacio}</li>
        ) : (
          visibles.map((opcion) => {
            const marcada = seleccion.includes(opcion.id);
            return (
              <li key={opcion.id} className="border-b last:border-b-0">
                <label
                  className={cn(
                    'flex cursor-pointer items-start gap-2.5 px-3 py-2 text-sm hover:bg-primary-50',
                    marcada && 'bg-primary-50',
                    disabled && 'cursor-not-allowed opacity-60',
                  )}
                >
                  <input
                    type="checkbox"
                    checked={marcada}
                    disabled={disabled}
                    onChange={() => alternar(opcion.id)}
                    className="mt-0.5 size-4 shrink-0 accent-primary"
                  />
                  <span className="min-w-0 flex-1 break-words">{opcion.etiqueta}</span>
                  {opcion.detalle ? (
                    <span className="cifras shrink-0 text-xs whitespace-nowrap text-muted-foreground">
                      {opcion.detalle}
                    </span>
                  ) : null}
                </label>
              </li>
            );
          })
        )}
      </ul>

      <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
        <span aria-live="polite">
          {seleccion.length === 0
            ? 'Ninguno seleccionado'
            : seleccion.length === 1
              ? '1 seleccionado'
              : `${seleccion.length} seleccionados`}
        </span>
        <span className="flex gap-3">
          {visibles.length > 1 && consulta.trim() ? (
            <button
              type="button"
              disabled={disabled}
              onClick={marcarVisibles}
              className="text-primary underline-offset-2 hover:underline"
            >
              {todosVisiblesMarcados ? 'Quitar los de la búsqueda' : 'Marcar los de la búsqueda'}
            </button>
          ) : null}
          {seleccion.length > 0 ? (
            <button
              type="button"
              disabled={disabled}
              onClick={() => onCambiar([])}
              className="text-primary underline-offset-2 hover:underline"
            >
              Limpiar
            </button>
          ) : null}
        </span>
      </div>
    </div>
  );
}
