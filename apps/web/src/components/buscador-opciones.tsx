import { CheckIcon, SearchIcon } from 'lucide-react';
import { useId, useMemo, useRef, useState, type ComponentProps, type KeyboardEvent } from 'react';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

export interface OpcionBuscador {
  valor: string;
  /** Texto que se muestra y sobre el que se busca. */
  etiqueta: string;
}

/** Opciones que se muestran a la vez: con más, se pide seguir escribiendo. */
const MAXIMO_VISIBLE = 50;

/** Minúsculas y sin tildes, para que «valvula» encuentre «Válvula». */
function normalizar(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

/** Opciones cuya etiqueta contiene todas las palabras escritas, en cualquier orden. */
export function filtrarOpciones(opciones: OpcionBuscador[], texto: string): OpcionBuscador[] {
  const palabras = normalizar(texto).split(/\s+/).filter(Boolean);
  if (palabras.length === 0) return opciones;
  return opciones.filter((opcion) => {
    const etiqueta = normalizar(opcion.etiqueta);
    return palabras.every((palabra) => etiqueta.includes(palabra));
  });
}

type PropsInput = Omit<ComponentProps<'input'>, 'value' | 'onChange' | 'role' | 'type'>;

interface BuscadorOpcionesProps extends PropsInput {
  opciones: OpcionBuscador[];
  /** Valor elegido, o `null` si aún no se eligió. */
  valor: string | null;
  onCambiar: (valor: string | null) => void;
  /** Lo que se va escribiendo, para pedir las opciones al servidor. Vacío al elegir o salir. */
  onEscribir?: (texto: string) => void;
  /** Texto cuando nada coincide con lo escrito. */
  textoVacio?: string;
}

/**
 * Campo con buscador (REQ-095): se escribe y la lista se acota a lo que coincide. Sigue el patrón
 * de «combobox» con lista: flechas para moverse, Enter para elegir y Escape para cerrar. Al
 * escribir sobre una opción ya elegida se quita la elección, así el formulario no guarda un valor
 * que ya no se ve.
 */
export function BuscadorOpciones({
  opciones,
  valor,
  onCambiar,
  onEscribir,
  textoVacio = 'Nada coincide con lo escrito.',
  className,
  disabled,
  onBlur,
  ...props
}: BuscadorOpcionesProps) {
  const listaId = useId();
  const elegida = useMemo(
    () => opciones.find((opcion) => opcion.valor === valor) ?? null,
    [opciones, valor],
  );
  const [texto, setTexto] = useState<string | null>(null);
  const [abierto, setAbierto] = useState(false);
  const [activo, setActivo] = useState(0);
  const lista = useRef<HTMLUListElement>(null);

  // Mientras no se escribe, el campo muestra la opción elegida.
  const visible = texto ?? elegida?.etiqueta ?? '';
  const coincidencias = useMemo(() => filtrarOpciones(opciones, texto ?? ''), [opciones, texto]);
  const mostradas = coincidencias.slice(0, MAXIMO_VISIBLE);
  const indice = Math.min(activo, Math.max(mostradas.length - 1, 0));
  const idOpcion = (i: number) => `${listaId}-${i}`;

  function escribir(nuevo: string | null) {
    setTexto(nuevo);
    onEscribir?.(nuevo ?? '');
  }

  function elegir(opcion: OpcionBuscador) {
    onCambiar(opcion.valor);
    escribir(null);
    setAbierto(false);
  }

  function mover(nuevo: number) {
    setActivo(nuevo);
    lista.current?.children[nuevo]?.scrollIntoView?.({ block: 'nearest' });
  }

  function alTeclear(evento: KeyboardEvent<HTMLInputElement>) {
    // Con un método de entrada (IME) activo, Enter confirma el texto: no se interpreta.
    if (evento.nativeEvent.isComposing) return;
    switch (evento.key) {
      case 'ArrowDown':
        evento.preventDefault();
        if (!abierto) setAbierto(true);
        else if (mostradas.length > 0) mover((indice + 1) % mostradas.length);
        break;
      case 'ArrowUp':
        evento.preventDefault();
        if (!abierto) setAbierto(true);
        else if (mostradas.length > 0) mover((indice - 1 + mostradas.length) % mostradas.length);
        break;
      case 'Enter': {
        if (!abierto) return;
        // Que Enter elija la opción y no envíe el formulario.
        evento.preventDefault();
        const opcion = mostradas[indice];
        if (opcion) elegir(opcion);
        break;
      }
      case 'Escape':
        if (!abierto) return;
        // Cierra solo la lista, no el diálogo que la contiene.
        evento.stopPropagation();
        setAbierto(false);
        escribir(null);
        break;
    }
  }

  return (
    <div className="relative">
      <SearchIcon
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
      />
      <Input
        {...props}
        type="text"
        role="combobox"
        aria-expanded={abierto}
        aria-controls={listaId}
        aria-autocomplete="list"
        aria-activedescendant={abierto && mostradas.length > 0 ? idOpcion(indice) : undefined}
        autoComplete="off"
        spellCheck={false}
        disabled={disabled}
        value={visible}
        className={cn('pl-8', className)}
        onChange={(evento) => {
          escribir(evento.target.value);
          setActivo(0);
          setAbierto(true);
          // Lo escrito ya no corresponde a la opción elegida.
          if (valor !== null) onCambiar(null);
        }}
        onFocus={() => setAbierto(true)}
        onClick={() => setAbierto(true)}
        onKeyDown={alTeclear}
        onBlur={(evento) => {
          setAbierto(false);
          escribir(null);
          onBlur?.(evento);
        }}
      />
      <ul
        ref={lista}
        id={listaId}
        role="listbox"
        hidden={!abierto}
        className="absolute z-50 mt-1 max-h-60 w-full overflow-auto rounded-md border bg-popover p-1 text-sm text-popover-foreground shadow-md"
      >
        {mostradas.map((opcion, i) => (
          <li
            key={opcion.valor}
            id={idOpcion(i)}
            role="option"
            aria-selected={opcion.valor === valor}
            className={cn(
              'flex cursor-default items-start gap-2 rounded-sm px-2 py-1.5',
              i === indice && 'bg-accent text-accent-foreground',
            )}
            // Sin esto el campo pierde el foco antes del clic y la lista se cierra.
            onMouseDown={(evento) => evento.preventDefault()}
            onMouseEnter={() => setActivo(i)}
            onClick={() => elegir(opcion)}
          >
            <span className="min-w-0 flex-1 break-words">{opcion.etiqueta}</span>
            {opcion.valor === valor ? (
              <CheckIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            ) : null}
          </li>
        ))}
        {mostradas.length === 0 ? (
          <li role="presentation" className="px-2 py-1.5 text-muted-foreground">
            {textoVacio}
          </li>
        ) : null}
        {coincidencias.length > mostradas.length ? (
          <li role="presentation" className="px-2 py-1.5 text-xs text-muted-foreground">
            Se muestran {mostradas.length} de {coincidencias.length}. Sigue escribiendo para acotar.
          </li>
        ) : null}
      </ul>
    </div>
  );
}
