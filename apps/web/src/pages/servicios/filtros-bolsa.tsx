/**
 * Filtros de la bolsa de servicios (REQ-156). A la vista queda lo de todos los días: buscar, base,
 * estado, actividad y el rango de fechas. Los datos por completar van en un solo filtro y lo de uso
 * puntual en «Más filtros». Cada filtro puesto sale como etiqueta, para quitarlo de un clic.
 */
import {
  ESTADOS_HOMOLOGACION,
  ESTADOS_LIQUIDACION,
  ESTADOS_SERVICIO,
  ETIQUETAS_LIQUIDACION,
  type EstadoHomologacion,
  type EstadoLiquidacion,
  type EstadoServicio,
} from '@citec/shared';
import { ListChecksIcon, SearchIcon, SlidersHorizontalIcon, XIcon } from 'lucide-react';
import { type ReactNode, useEffect, useId, useState } from 'react';
import { OpcionesBase } from '@/components/selector-base';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import type { Base } from '@/lib/datos';
import { formatearFecha } from '@/lib/formato';
import { cn } from '@/lib/utils';
import { ETIQUETA_ESTADO, ETIQUETA_HOMOLOGACION } from './servicio-comun';

const TODAS = '__todas__';
const TODOS = '__todos__';
const LISTOS = '__listos__';
const ANULADOS = '__anulados__';
const REQUIERE = '__requiere__';
const NO_REQUIERE = '__no_requiere__';

/** Pausa al escribir antes de buscar. */
const PAUSA_BUSQUEDA_MS = 350;

type TipoFecha = 'PROGRAMADA' | 'LIMITE';

const ETIQUETA_FECHA: Record<TipoFecha, string> = {
  PROGRAMADA: 'Fecha programada',
  LIMITE: 'Fecha límite',
};

/** Datos que le faltan a un servicio: parámetro de la API y clave de su conteo. */
export const DATOS_POR_COMPLETAR = ['sinFicha', 'baseSinConfirmar', 'revisarImportacion'] as const;
export type DatoPorCompletar = (typeof DATOS_POR_COMPLETAR)[number];

const ETIQUETA_DATO: Record<DatoPorCompletar, string> = {
  sinFicha: 'Sin ficha',
  baseSinConfirmar: 'Base por confirmar',
  revisarImportacion: 'Cambios de Solgas por revisar',
};

export interface FiltrosBolsa {
  base: string;
  /** Un estado del servicio, «Listos para programar» o «Anulados» (REQ-137): solo uno a la vez. */
  estado: string;
  actividad: string;
  tipoFecha: TipoFecha;
  desde: string;
  hasta: string;
  porCompletar: DatoPorCompletar[];
  homologacion: string;
  liquidacion: string;
  lote: string;
}

export const SIN_FILTROS: FiltrosBolsa = {
  base: TODAS,
  estado: TODOS,
  actividad: TODAS,
  tipoFecha: 'PROGRAMADA',
  desde: '',
  hasta: '',
  porCompletar: [],
  homologacion: TODOS,
  liquidacion: TODOS,
  lote: TODOS,
};

export const verListos = (filtros: FiltrosBolsa) => filtros.estado === LISTOS;
export const verAnulados = (filtros: FiltrosBolsa) => filtros.estado === ANULADOS;
export const FILTRO_ANULADOS: Partial<FiltrosBolsa> = { estado: ANULADOS };

/** Hay un rango puesto por fecha programada: los servicios sin programar quedan fuera. */
export const porFechaProgramada = (filtros: FiltrosBolsa) =>
  filtros.tipoFecha === 'PROGRAMADA' && (filtros.desde !== '' || filtros.hasta !== '');

/** Valor del selector «Homologación» → parámetros de `GET /servicios` (REQ-056). */
function consultaHomologacion(valor: string): {
  requiereHomologacion?: boolean;
  estadoHomologacion?: string;
} {
  if (valor === TODOS) return {};
  if (valor === REQUIERE) return { requiereHomologacion: true };
  if (valor === NO_REQUIERE) return { requiereHomologacion: false };
  return { estadoHomologacion: valor };
}

/** Filtros → parámetros de `GET /servicios`. */
export function consultaDeFiltros(f: FiltrosBolsa) {
  const conRango = f.desde !== '' || f.hasta !== '';
  return {
    baseId: f.base === TODAS ? undefined : Number(f.base),
    actividadId: f.actividad === TODAS ? undefined : Number(f.actividad),
    estado: [TODOS, LISTOS, ANULADOS].includes(f.estado) ? undefined : f.estado,
    listos: verListos(f) || undefined,
    soloAnulados: verAnulados(f) || undefined,
    desde: f.desde || undefined,
    hasta: f.hasta || undefined,
    porFecha: conRango ? f.tipoFecha : undefined,
    ...Object.fromEntries(f.porCompletar.map((dato) => [dato, true])),
    ...consultaHomologacion(f.homologacion),
    liquidacion: f.liquidacion === TODOS ? undefined : f.liquidacion,
    loteId: f.lote === TODOS ? undefined : Number(f.lote),
  };
}

function textoRango({ tipoFecha, desde, hasta }: FiltrosBolsa): string {
  const nombre = tipoFecha === 'PROGRAMADA' ? 'Programado' : 'Límite';
  if (desde && hasta) return `${nombre}: ${formatearFecha(desde)} al ${formatearFecha(hasta)}`;
  return desde
    ? `${nombre}: desde el ${formatearFecha(desde)}`
    : `${nombre}: hasta el ${formatearFecha(hasta)}`;
}

function textoEstado(estado: string): string {
  if (estado === LISTOS) return 'Listos para programar';
  if (estado === ANULADOS) return 'Anulados';
  return `Estado: ${ETIQUETA_ESTADO[estado as EstadoServicio]}`;
}

function textoHomologacion(valor: string): string {
  if (valor === REQUIERE) return 'Requiere homologación';
  if (valor === NO_REQUIERE) return 'No requiere homologación';
  return `Homologación: ${ETIQUETA_HOMOLOGACION[valor as EstadoHomologacion]}`;
}

interface Opcion {
  id: number;
  nombre: string;
}

interface Catalogos {
  bases: Base[];
  actividades: (Opcion & { codigo: string })[];
  lotes: { id: number; codigo: string }[];
}

interface Etiqueta {
  clave: string;
  texto: string;
  quitar: Partial<FiltrosBolsa>;
}

/** Un filtro puesto → la etiqueta que lo muestra y lo que hace al quitarla. */
function etiquetasDe(f: FiltrosBolsa, { bases, actividades, lotes }: Catalogos): Etiqueta[] {
  const etiquetas: (Etiqueta | false)[] = [
    f.base !== TODAS && {
      clave: 'base',
      texto: `Base: ${bases.find((b) => String(b.id) === f.base)?.nombre ?? '…'}`,
      quitar: { base: TODAS },
    },
    f.estado !== TODOS && {
      clave: 'estado',
      texto: textoEstado(f.estado),
      quitar: { estado: TODOS },
    },
    f.actividad !== TODAS && {
      clave: 'actividad',
      texto: `Actividad: ${actividades.find((a) => String(a.id) === f.actividad)?.nombre ?? '…'}`,
      quitar: { actividad: TODAS },
    },
    (f.desde !== '' || f.hasta !== '') && {
      clave: 'fechas',
      texto: textoRango(f),
      quitar: { desde: '', hasta: '' },
    },
    ...f.porCompletar.map((dato) => ({
      clave: dato,
      texto: ETIQUETA_DATO[dato],
      quitar: { porCompletar: f.porCompletar.filter((d) => d !== dato) },
    })),
    f.homologacion !== TODOS && {
      clave: 'homologacion',
      texto: textoHomologacion(f.homologacion),
      quitar: { homologacion: TODOS },
    },
    f.liquidacion !== TODOS && {
      clave: 'liquidacion',
      texto: `Liquidación: ${ETIQUETAS_LIQUIDACION[f.liquidacion as EstadoLiquidacion]}`,
      quitar: { liquidacion: TODOS },
    },
    f.lote !== TODOS && {
      clave: 'lote',
      texto: `Lote: ${lotes.find((l) => String(l.id) === f.lote)?.codigo ?? '…'}`,
      quitar: { lote: TODOS },
    },
  ];
  return etiquetas.filter((e) => e !== false);
}

/** Cantidad de filtros puestos dentro de un botón que los esconde. */
function Cantidad({ valor }: { valor: number }) {
  if (valor === 0) return null;
  return (
    <span className="cifras inline-flex size-5 items-center justify-center rounded-full bg-primary text-xs font-medium text-primary-foreground">
      {valor}
      <span className="sr-only"> {valor === 1 ? 'puesto' : 'puestos'}</span>
    </span>
  );
}

function CampoSelect({
  id,
  etiqueta,
  valor,
  onCambiar,
  children,
}: {
  id: string;
  etiqueta: string;
  valor: string;
  onCambiar: (valor: string) => void;
  children: ReactNode;
}) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{etiqueta}</Label>
      <Select value={valor} onValueChange={onCambiar}>
        <SelectTrigger id={id} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>{children}</SelectContent>
      </Select>
    </div>
  );
}

export function BarraFiltros({
  filtros,
  onCambiar,
  busqueda,
  onBuscar,
  catalogos,
  conteoPorCompletar,
  verLiquidacion,
  verLotes,
  fechasBloqueadas,
  hayOtros,
  onLimpiar,
}: {
  filtros: FiltrosBolsa;
  onCambiar: (cambio: Partial<FiltrosBolsa>) => void;
  busqueda: string;
  onBuscar: (texto: string) => void;
  catalogos: Catalogos;
  conteoPorCompletar?: Record<DatoPorCompletar, number>;
  verLiquidacion: boolean;
  verLotes: boolean;
  /** «Sin fecha límite» elegido: el rango por fecha límite no aplica. */
  fechasBloqueadas: boolean;
  /** Algo filtra fuera de esta barra (el semáforo): «Limpiar» también lo quita. */
  hayOtros: boolean;
  onLimpiar: () => void;
}) {
  const id = useId();
  const [q, setQ] = useState(busqueda);
  // En móvil los filtros se pliegan; en escritorio siempre están a la vista.
  const [abiertos, setAbiertos] = useState(false);

  // Busca mientras se escribe, tras una pausa; Enter busca de inmediato.
  useEffect(() => {
    if (q.trim() === busqueda) return;
    const espera = window.setTimeout(() => onBuscar(q.trim()), PAUSA_BUSQUEDA_MS);
    return () => window.clearTimeout(espera);
  }, [q, busqueda, onBuscar]);

  const etiquetas = etiquetasDe(filtros, catalogos);
  const enMas = [filtros.homologacion, filtros.liquidacion, filtros.lote].filter(
    (valor) => valor !== TODOS,
  ).length;

  return (
    <form
      role="search"
      aria-label="Filtros de servicios"
      className="mb-3 flex flex-col gap-2 sombra-tarjeta rounded-lg border bg-card p-3"
      onSubmit={(evento) => {
        evento.preventDefault();
        onBuscar(q.trim());
      }}
    >
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1 basis-56">
          <SearchIcon
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            type="search"
            aria-label="Buscar"
            value={q}
            onChange={(evento) => setQ(evento.target.value)}
            placeholder="Acta, N.° o nombre de la instalación"
            autoComplete="off"
            className="w-full pl-9"
          />
        </div>
        <Button
          type="button"
          variant="outline"
          className="md:hidden"
          aria-expanded={abiertos}
          aria-controls={`${id}-principales ${id}-otros`}
          onClick={() => setAbiertos(!abiertos)}
        >
          <SlidersHorizontalIcon aria-hidden="true" />
          Filtros
          <Cantidad valor={etiquetas.length} />
        </Button>
        <div
          id={`${id}-principales`}
          className={cn(
            'w-full gap-2 sm:grid-cols-3 md:flex md:w-auto',
            abiertos ? 'grid' : 'hidden',
          )}
        >
          <Select value={filtros.base} onValueChange={(base) => onCambiar({ base })}>
            <SelectTrigger aria-label="Base" className="w-full md:w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <OpcionesBase bases={catalogos.bases} todas={TODAS} />
            </SelectContent>
          </Select>
          <Select value={filtros.estado} onValueChange={(estado) => onCambiar({ estado })}>
            <SelectTrigger aria-label="Estado" className="w-full md:w-48">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={TODOS}>Todos los estados</SelectItem>
              <SelectItem value={LISTOS}>Listos para programar</SelectItem>
              <SelectSeparator />
              {ESTADOS_SERVICIO.map((e) => (
                <SelectItem key={e} value={e}>
                  {ETIQUETA_ESTADO[e]}
                </SelectItem>
              ))}
              <SelectSeparator />
              <SelectItem value={ANULADOS}>Anulados</SelectItem>
            </SelectContent>
          </Select>
          <Select value={filtros.actividad} onValueChange={(actividad) => onCambiar({ actividad })}>
            <SelectTrigger aria-label="Actividad" className="w-full md:w-52">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={TODAS}>Todas las actividades</SelectItem>
              {catalogos.actividades.map((a) => (
                <SelectItem key={a.id} value={String(a.id)}>
                  {a.codigo} · {a.nombre}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div
        id={`${id}-otros`}
        className={cn('flex-wrap items-center gap-2 md:flex', abiertos ? 'flex' : 'hidden')}
      >
        <div
          role="group"
          aria-label="Rango de fechas"
          className="grid w-full grid-cols-[auto_minmax(0,1fr)] items-center gap-2 md:flex md:w-auto"
        >
          <Select
            value={filtros.tipoFecha}
            onValueChange={(valor) => onCambiar({ tipoFecha: valor as TipoFecha })}
          >
            <SelectTrigger aria-label="Fecha que se filtra" className="col-span-2 w-full md:w-44">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {(Object.keys(ETIQUETA_FECHA) as TipoFecha[]).map((tipo) => (
                <SelectItem key={tipo} value={tipo}>
                  {ETIQUETA_FECHA[tipo]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Label htmlFor={`${id}-desde`} className="md:ml-1">
            Desde
          </Label>
          <Input
            id={`${id}-desde`}
            type="date"
            value={filtros.desde}
            max={filtros.hasta || undefined}
            disabled={fechasBloqueadas}
            onChange={(evento) => onCambiar({ desde: evento.target.value })}
            className="w-full md:w-36"
          />
          <Label htmlFor={`${id}-hasta`} className="md:ml-1">
            Hasta
          </Label>
          <Input
            id={`${id}-hasta`}
            type="date"
            value={filtros.hasta}
            min={filtros.desde || undefined}
            disabled={fechasBloqueadas}
            onChange={(evento) => onCambiar({ hasta: evento.target.value })}
            className="w-full md:w-36"
          />
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button type="button" variant="outline" className="font-normal md:ml-auto">
              <ListChecksIcon aria-hidden="true" />
              Por completar
              <Cantidad valor={filtros.porCompletar.length} />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-72">
            {DATOS_POR_COMPLETAR.map((dato) => (
              <DropdownMenuCheckboxItem
                key={dato}
                checked={filtros.porCompletar.includes(dato)}
                // El menú sigue abierto: se pueden marcar varios.
                onSelect={(evento) => evento.preventDefault()}
                onCheckedChange={(marcado) =>
                  onCambiar({
                    porCompletar: DATOS_POR_COMPLETAR.filter((d) =>
                      d === dato ? marcado : filtros.porCompletar.includes(d),
                    ),
                  })
                }
              >
                <span className="flex-1">{ETIQUETA_DATO[dato]}</span>
                <span className="cifras text-muted-foreground">
                  {conteoPorCompletar?.[dato] ?? '–'}
                </span>
              </DropdownMenuCheckboxItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <Popover>
          <PopoverTrigger asChild>
            <Button type="button" variant="outline" className="font-normal">
              <SlidersHorizontalIcon aria-hidden="true" />
              Más filtros
              <Cantidad valor={enMas} />
            </Button>
          </PopoverTrigger>
          <PopoverContent align="end" aria-label="Más filtros" className="grid gap-3">
            <CampoSelect
              id={`${id}-homologacion`}
              etiqueta="Homologación"
              valor={filtros.homologacion}
              onCambiar={(homologacion) => onCambiar({ homologacion })}
            >
              <SelectItem value={TODOS}>Con o sin homologación</SelectItem>
              <SelectItem value={REQUIERE}>Requiere homologación</SelectItem>
              <SelectItem value={NO_REQUIERE}>No requiere homologación</SelectItem>
              {ESTADOS_HOMOLOGACION.map((e) => (
                <SelectItem key={e} value={e}>
                  {ETIQUETA_HOMOLOGACION[e]}
                </SelectItem>
              ))}
            </CampoSelect>
            {verLiquidacion ? (
              <CampoSelect
                id={`${id}-liquidacion`}
                etiqueta="Liquidación"
                valor={filtros.liquidacion}
                onCambiar={(liquidacion) => onCambiar({ liquidacion })}
              >
                <SelectItem value={TODOS}>Cualquier liquidación</SelectItem>
                {ESTADOS_LIQUIDACION.map((e) => (
                  <SelectItem key={e} value={e}>
                    {ETIQUETAS_LIQUIDACION[e]}
                  </SelectItem>
                ))}
              </CampoSelect>
            ) : null}
            {verLotes ? (
              <CampoSelect
                id={`${id}-lote`}
                etiqueta="Lote de Solgas"
                valor={filtros.lote}
                onCambiar={(lote) => onCambiar({ lote })}
              >
                <SelectItem value={TODOS}>Todos los lotes</SelectItem>
                {catalogos.lotes.map((l) => (
                  <SelectItem key={l.id} value={String(l.id)}>
                    {l.codigo}
                  </SelectItem>
                ))}
              </CampoSelect>
            ) : null}
          </PopoverContent>
        </Popover>
      </div>

      {etiquetas.length > 0 || busqueda !== '' || hayOtros ? (
        <div
          role="group"
          aria-label="Filtros puestos"
          className="flex flex-wrap items-center gap-1.5"
        >
          {etiquetas.map(({ clave, texto, quitar }) => (
            <button
              key={clave}
              type="button"
              aria-label={`Quitar el filtro ${texto}`}
              onClick={() => onCambiar(quitar)}
              className="inline-flex min-h-7 max-w-full items-center gap-1 rounded-md bg-primary-50 py-0.5 pr-1.5 pl-2.5 text-left text-xs font-medium text-primary outline-none hover:bg-primary-100 focus-visible:ring-[3px] focus-visible:ring-ring/50"
            >
              <span className="min-w-0 truncate">{texto}</span>
              <XIcon aria-hidden="true" className="size-3.5 shrink-0" />
            </button>
          ))}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 px-2 text-xs"
            onClick={() => {
              setQ('');
              onLimpiar();
            }}
          >
            Limpiar todo
          </Button>
        </div>
      ) : null}
    </form>
  );
}
