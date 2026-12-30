import type { ReactNode } from 'react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { TODAS_LAS_BASES } from '@/lib/bases';
import type { Base } from '@/lib/datos';
import { BotonDescarga } from './boton-descarga';

/**
 * Opciones de un filtro de base (REQ-143). La primera es «Todas las bases»; con una sola base a
 * la vista, la única opción es esa base (sin filtro, la API ya devuelve solo lo suyo).
 */
export function OpcionesBase({
  bases,
  todas = TODAS_LAS_BASES,
}: {
  bases: Base[];
  todas?: string;
}) {
  const [unica] = bases;
  if (bases.length === 1 && unica) return <SelectItem value={todas}>{unica.nombre}</SelectItem>;
  return (
    <>
      <SelectItem value={todas}>Todas las bases</SelectItem>
      {bases.map((base) => (
        <SelectItem key={base.id} value={String(base.id)}>
          {base.nombre}
        </SelectItem>
      ))}
    </>
  );
}

/** Selector de base de una pantalla: «Todas las bases» o una. Ver `useFiltroBase`. */
export function SelectorBase({
  id,
  bases,
  elegida,
  onElegir,
}: {
  id?: string;
  bases: Base[];
  elegida: Base | null;
  onElegir: (baseId: number | null) => void;
}) {
  return (
    <Select
      value={elegida && bases.length > 1 ? String(elegida.id) : TODAS_LAS_BASES}
      onValueChange={(valor) => onElegir(valor === TODAS_LAS_BASES ? null : Number(valor))}
      disabled={bases.length === 0}
    >
      <SelectTrigger id={id} size="sm" className="w-44" aria-label="Base">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <OpcionesBase bases={bases} />
      </SelectContent>
    </Select>
  );
}

/**
 * Descarga de un formato que es por base: con una base a la vista descarga directo; con varias,
 * pregunta de cuál.
 */
export function DescargaPorBase({
  bases,
  descargando,
  onDescargar,
  children,
}: {
  bases: Base[];
  descargando: boolean;
  onDescargar: (base: Base) => void;
  children: ReactNode;
}) {
  const [unica] = bases;
  if (bases.length <= 1) {
    return (
      <BotonDescarga
        descargando={descargando}
        disabled={!unica}
        onClick={() => unica && onDescargar(unica)}
      >
        {children}
      </BotonDescarga>
    );
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <BotonDescarga descargando={descargando}>{children}</BotonDescarga>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {bases.map((base) => (
          <DropdownMenuItem key={base.id} onSelect={() => onDescargar(base)}>
            {base.nombre}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
