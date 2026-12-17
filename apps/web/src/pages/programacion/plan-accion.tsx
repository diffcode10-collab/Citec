import { Link } from '@tanstack/react-router';
import {
  NOMBRE_CATEGORIA_MOTIVO,
  NOMBRE_SITUACION_PLAN,
  type NivelEscalamiento,
  rangoEscalamiento,
  type SituacionPlan,
  TEXTO_ESCALAMIENTO,
} from '@citec/shared';
import {
  CalendarClockIcon,
  CircleAlertIcon,
  OctagonAlertIcon,
  TriangleAlertIcon,
} from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { VencidoBadge } from '@/components/estado-badge';
import { crearColumnas, DataTable, type ColumnaTabla } from '@/components/data-table';
import { PageHeader } from '@/components/page-header';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { mensajeDeError } from '@/lib/api';
import { usePlanAccion, type PlanAccion, type ServicioPlanAccion } from '@/lib/datos';
import { formatearFecha } from '@/lib/formato';
import { cn } from '@/lib/utils';
import { useBasesVisibles } from './gantt';

/**
 * Plan de acción de las reprogramaciones (REQ-064, fuera del contrato): servicios abiertos que
 * requieren acción, con la acción sugerida del último motivo, el responsable, la fecha máxima
 * para reprogramar y el escalamiento. Las reglas viven en `@citec/shared` y la API.
 */

/** Marcador del selector para «todas mis bases» (sin filtro). */
const TODAS = '__todas__';

type Filtro =
  | 'TODOS'
  | 'VENCIDO'
  | 'PROGRAMACION_VENCIDA'
  | 'REPROGRAMADO'
  | 'ESCALADO'
  | 'SIN_MOTIVO'
  | 'FUERA_DE_PLAZO';

const FILTROS: {
  filtro: Filtro;
  titulo: string;
  total: (totales: PlanAccion['totales']) => number;
  aplica: (s: ServicioPlanAccion) => boolean;
}[] = [
  {
    filtro: 'TODOS',
    titulo: 'Requieren acción',
    total: (t) => t.requierenAccion,
    aplica: () => true,
  },
  {
    filtro: 'VENCIDO',
    titulo: 'Vencidos',
    total: (t) => t.vencidos,
    aplica: (s) => s.situaciones.includes('VENCIDO'),
  },
  {
    filtro: 'PROGRAMACION_VENCIDA',
    titulo: 'Programación vencida',
    total: (t) => t.programacionVencida,
    aplica: (s) => s.situaciones.includes('PROGRAMACION_VENCIDA'),
  },
  {
    filtro: 'REPROGRAMADO',
    titulo: 'Reprogramados abiertos',
    total: (t) => t.reprogramadosAbiertos,
    aplica: (s) => s.situaciones.includes('REPROGRAMADO'),
  },
  {
    filtro: 'ESCALADO',
    titulo: 'Con escalamiento',
    total: (t) => t.conEscalamiento,
    aplica: (s) => s.escalamiento !== null,
  },
  {
    filtro: 'FUERA_DE_PLAZO',
    titulo: 'Fuera de plazo',
    total: (t) => t.fueraDePlazo,
    aplica: (s) => s.fueraDePlazo,
  },
  {
    filtro: 'SIN_MOTIVO',
    titulo: 'Sin motivo',
    total: (t) => t.sinMotivo,
    aplica: (s) => s.motivo === null,
  },
];

const formatoNumero = new Intl.NumberFormat('es-PE');
const ordinal = (n: number) => `${n}.ª`;

// ───────────── Celdas ─────────────

function InsigniaSituacion({
  situacion,
  servicio,
}: {
  situacion: SituacionPlan;
  servicio: ServicioPlanAccion;
}) {
  if (situacion === 'VENCIDO') return <VencidoBadge />;
  const clases =
    situacion === 'PROGRAMACION_VENCIDA'
      ? 'bg-advertencia-fondo text-advertencia'
      : 'border border-estado-reprogramado/50 text-foreground';
  return (
    <span
      className={cn(
        'inline-flex w-fit shrink-0 items-center gap-1 rounded-sm px-1.5 py-0.5 text-xs font-medium whitespace-nowrap',
        clases,
      )}
    >
      <CalendarClockIcon aria-hidden="true" className="size-3 shrink-0" />
      {situacion === 'REPROGRAMADO'
        ? `${NOMBRE_SITUACION_PLAN.REPROGRAMADO} ×${servicio.reprogramaciones}`
        : NOMBRE_SITUACION_PLAN[situacion]}
    </span>
  );
}

/** Gerencia en rojo y el supervisor de Solgas en ámbar; siempre con texto e ícono. */
const CLASES_ESCALAMIENTO: Record<NivelEscalamiento, string> = {
  SUPERVISOR_SOLGAS: 'text-advertencia',
  GERENCIA: 'text-error',
};

function Escalamiento({ nivel }: { nivel: NivelEscalamiento | null }) {
  if (!nivel) return <span className="text-muted-foreground">—</span>;
  const Icono = nivel === 'GERENCIA' ? OctagonAlertIcon : TriangleAlertIcon;
  return (
    <span className={cn('inline-flex items-start gap-1 font-medium', CLASES_ESCALAMIENTO[nivel])}>
      <Icono aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
      {TEXTO_ESCALAMIENTO[nivel]}
    </span>
  );
}

function AccionSugerida({ servicio }: { servicio: ServicioPlanAccion }) {
  return (
    <div className="flex min-w-56 max-w-sm flex-col gap-0.5 whitespace-normal">
      {servicio.accionSugerida ? (
        <span>{servicio.accionSugerida}</span>
      ) : (
        <span className="text-advertencia">Motivo sin plan de acción: complétalo en Catálogos</span>
      )}
      {servicio.motivo ? (
        <span className="text-xs text-muted-foreground">
          Motivo: {servicio.motivo.nombre}
          {servicio.categoria ? ` · ${NOMBRE_CATEGORIA_MOTIVO[servicio.categoria]}` : ''}
        </span>
      ) : (
        <span className="text-xs text-muted-foreground">Sin reprogramaciones</span>
      )}
    </div>
  );
}

function FechaMaxima({ servicio }: { servicio: ServicioPlanAccion }) {
  if (!servicio.fechaMaxima) return <span className="text-muted-foreground">—</span>;
  return (
    <div className="flex flex-col">
      <span className={cn('cifras', servicio.fueraDePlazo && 'font-medium text-error')}>
        {formatearFecha(servicio.fechaMaxima)}
      </span>
      <span
        className={cn('text-xs', servicio.fueraDePlazo ? 'text-error' : 'text-muted-foreground')}
      >
        {servicio.fueraDePlazo ? (
          <span className="inline-flex items-center gap-1">
            <CircleAlertIcon aria-hidden="true" className="size-3" />
            Fuera de plazo
          </span>
        ) : (
          `Plazo de ${servicio.plazoDias} ${servicio.plazoDias === 1 ? 'día' : 'días'}`
        )}
      </span>
    </div>
  );
}

// ───────────── Columnas ─────────────

const col = crearColumnas<ServicioPlanAccion>();

const COLUMNAS: ColumnaTabla<ServicioPlanAccion>[] = [
  col.accessor((s) => `${s.codigoActa} ${s.instalacion.numero} ${s.instalacion.razonSocial}`, {
    id: 'servicio',
    header: 'Servicio',
    enableSorting: false,
    cell: (ctx) => {
      const s = ctx.row.original;
      return (
        <div className="flex max-w-64 flex-col gap-0.5 whitespace-normal">
          <Link
            to="/servicios/$servicioId"
            params={{ servicioId: String(s.id) }}
            className="cifras font-medium break-all text-primary underline-offset-2 hover:underline"
          >
            {s.codigoActa}
          </Link>
          <span className="text-xs text-muted-foreground">
            <span className="cifras">{s.instalacion.numero}</span> · {s.instalacion.razonSocial}
          </span>
          <span className="text-xs text-muted-foreground">
            {s.base.codigo} · {s.actividad.nombre}
            {s.cuadrilla ? ` · ${s.cuadrilla.codigo}` : ''}
          </span>
        </div>
      );
    },
  }),
  col.accessor((s) => s.situaciones.map((x) => NOMBRE_SITUACION_PLAN[x]).join(' '), {
    id: 'situacion',
    header: 'Situación',
    enableSorting: false,
    cell: (ctx) => (
      <div className="flex flex-col items-start gap-1">
        {ctx.row.original.situaciones.map((situacion) => (
          <InsigniaSituacion key={situacion} situacion={situacion} servicio={ctx.row.original} />
        ))}
      </div>
    ),
  }),
  col.accessor((s) => s.fechaProgramada ?? '', {
    id: 'fechas',
    header: 'Programado · límite',
    cell: (ctx) => {
      const s = ctx.row.original;
      return (
        <div className="flex flex-col">
          <span className="cifras">{formatearFecha(s.fechaProgramada)}</span>
          <span className="cifras text-xs text-muted-foreground">
            Límite {formatearFecha(s.fechaLimite)}
          </span>
        </div>
      );
    },
  }),
  col.accessor((s) => `${s.accionSugerida ?? ''} ${s.motivo?.nombre ?? ''}`, {
    id: 'accion',
    header: 'Acción sugerida',
    enableSorting: false,
    cell: (ctx) => <AccionSugerida servicio={ctx.row.original} />,
  }),
  col.accessor((s) => s.responsable ?? '', {
    id: 'responsable',
    header: 'Responsable',
    cell: (ctx) => ctx.row.original.responsable ?? <span className="text-muted-foreground">—</span>,
  }),
  col.accessor((s) => s.fechaMaxima ?? '9999-12-31', {
    id: 'fechaMaxima',
    header: 'Reprogramar a más tardar',
    cell: (ctx) => <FechaMaxima servicio={ctx.row.original} />,
  }),
  col.accessor((s) => rangoEscalamiento(s.escalamiento), {
    id: 'escalamiento',
    header: 'Escalamiento',
    sortDescFirst: true,
    cell: (ctx) => <Escalamiento nivel={ctx.row.original.escalamiento} />,
  }),
  col.accessor((s) => s.ultimaReprogramacion?.accionTomada ?? '', {
    id: 'accionTomada',
    header: 'Última acción tomada',
    enableSorting: false,
    cell: (ctx) => {
      const ultima = ctx.row.original.ultimaReprogramacion;
      if (!ultima) return <span className="text-muted-foreground">—</span>;
      return (
        <div className="flex min-w-48 max-w-xs flex-col gap-0.5 whitespace-normal">
          <span className="line-clamp-3">{ultima.accionTomada ?? 'No se registró'}</span>
          <span className="cifras text-xs text-muted-foreground">
            {formatearFecha(ultima.fecha)}
          </span>
        </div>
      );
    },
  }),
];

// ───────────── Totales (también filtran la lista) ─────────────

function Totales({
  plan,
  filtro,
  onFiltro,
}: {
  plan: PlanAccion | undefined;
  filtro: Filtro;
  onFiltro: (filtro: Filtro) => void;
}) {
  return (
    <div
      role="group"
      aria-label="Totales; elige uno para filtrar la lista"
      className="mb-4 flex flex-wrap gap-2"
    >
      {FILTROS.map(({ filtro: opcion, titulo, total }) => {
        const activo = filtro === opcion;
        return (
          <button
            key={opcion}
            type="button"
            aria-pressed={activo}
            onClick={() => onFiltro(activo && opcion !== 'TODOS' ? 'TODOS' : opcion)}
            className={cn(
              'flex min-w-32 flex-col items-start rounded-md border px-3 py-2 text-left transition-colors outline-none hover:bg-muted/60 focus-visible:ring-[3px] focus-visible:ring-ring/50 motion-reduce:transition-none',
              activo && 'border-primary bg-primary/5 hover:bg-primary/10',
            )}
          >
            <span className="text-xs text-muted-foreground">{titulo}</span>
            {plan ? (
              <span className="cifras text-xl font-semibold">
                {formatoNumero.format(total(plan.totales))}
              </span>
            ) : (
              <Skeleton className="my-1 h-5 w-8" />
            )}
          </button>
        );
      })}
    </div>
  );
}

// ───────────── Reprogramaciones por causa ─────────────

function ReprogramacionesPorCausa({ plan }: { plan: PlanAccion }) {
  const tituloId = useId();
  const max = Math.max(1, ...plan.porCausa.map((c) => c.cantidad));
  const total = plan.totales.totalReprogramaciones;
  return (
    <figure
      aria-labelledby={tituloId}
      className="flex max-w-3xl flex-col gap-3 rounded-lg border bg-card p-4 text-card-foreground"
    >
      <figcaption id={tituloId} className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="text-sm font-semibold">Reprogramaciones por causa</span>
        <span className="text-xs text-muted-foreground">
          {formatoNumero.format(total)} {total === 1 ? 'reprogramación' : 'reprogramaciones'} de los
          servicios que requieren acción
        </span>
      </figcaption>
      {plan.porCausa.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Ninguno de estos servicios se ha reprogramado.
        </p>
      ) : (
        <table className="w-full border-collapse">
          <caption className="sr-only">
            Cantidad de reprogramaciones por motivo, de mayor a menor.
          </caption>
          <thead className="sr-only">
            <tr>
              <th scope="col">Motivo</th>
              <th scope="col">Reprogramaciones</th>
            </tr>
          </thead>
          <tbody>
            {plan.porCausa.map((causa) => {
              const ancho = Math.round((causa.cantidad / max) * 100);
              return (
                <tr key={causa.motivoId ?? 'sin-motivo'}>
                  <th
                    scope="row"
                    className="w-[45%] py-1.5 pr-3 text-left align-middle text-sm font-normal"
                  >
                    <span className="block">{causa.nombre}</span>
                    {causa.categoria ? (
                      <span className="block text-xs text-muted-foreground">
                        {NOMBRE_CATEGORIA_MOTIVO[causa.categoria]}
                      </span>
                    ) : null}
                  </th>
                  <td className="py-1.5 align-middle">
                    <div className="flex items-center gap-2">
                      <div
                        aria-hidden="true"
                        className="h-2.5 min-w-0 flex-1 overflow-hidden rounded-full bg-muted"
                      >
                        <div
                          className="h-full rounded-full bg-estado-reprogramado"
                          style={{ inlineSize: `${ancho}%` }}
                        />
                      </div>
                      <span className="cifras w-8 shrink-0 text-right text-sm font-medium">
                        {formatoNumero.format(causa.cantidad)}
                      </span>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </figure>
  );
}

// ───────────── Página ─────────────

export function PaginaPlanAccion() {
  const bases = useBasesVisibles();
  // `null` = todas las bases del usuario (la API ya filtra por permisos).
  const [baseId, setBaseId] = useState<number | null>(null);
  const [filtro, setFiltro] = useState<Filtro>('TODOS');
  const plan = usePlanAccion(baseId);

  const filas = useMemo(() => {
    const servicios = plan.data?.servicios ?? [];
    const aplica = FILTROS.find((f) => f.filtro === filtro)!.aplica;
    return servicios.filter(aplica);
  }, [plan.data, filtro]);

  const umbrales = plan.data?.umbrales;
  const nombreFiltro = FILTROS.find((f) => f.filtro === filtro)!.titulo.toLowerCase();
  const baseElegida = bases.lista.find((base) => base.id === baseId);
  const textoBase = baseElegida ? `la base ${baseElegida.nombre}` : 'tus bases';

  return (
    <>
      <PageHeader
        titulo="Plan de acción"
        descripcion={
          <>
            Servicios abiertos vencidos, con la programación vencida o reprogramados, con la acción
            sugerida por el motivo de su última reprogramación.
            {umbrales && (umbrales.supervisor > 0 || umbrales.gerencia > 0)
              ? ` Se escala al supervisor de Solgas desde la ${ordinal(umbrales.supervisor)} reprogramación y a Gerencia desde la ${ordinal(umbrales.gerencia)}.`
              : null}
          </>
        }
        acciones={
          bases.lista.length > 1 ? (
            <Select
              value={baseId === null ? TODAS : String(baseId)}
              onValueChange={(valor) => setBaseId(valor === TODAS ? null : Number(valor))}
            >
              <SelectTrigger size="sm" className="w-48" aria-label="Base">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={TODAS}>Todas las bases</SelectItem>
                {bases.lista.map((base) => (
                  <SelectItem key={base.id} value={String(base.id)}>
                    {base.nombre}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : null
        }
      />

      {plan.isError ? (
        <div role="alert" className="rounded-md bg-error-fondo px-4 py-3 text-sm text-error">
          {mensajeDeError(plan.error)}
        </div>
      ) : (
        <div className="flex flex-col gap-6">
          <div>
            <Totales plan={plan.data} filtro={filtro} onFiltro={setFiltro} />
            <DataTable
              titulo="Servicios que requieren acción"
              columnas={COLUMNAS}
              datos={filas}
              cargando={plan.isLoading}
              textoBusqueda="Buscar por acta, instalación o motivo"
              obtenerIdFila={(fila) => String(fila.id)}
              filasPorPagina={25}
              barra={
                filtro !== 'TODOS' ? (
                  <Button variant="outline" size="sm" onClick={() => setFiltro('TODOS')}>
                    Ver todos
                  </Button>
                ) : null
              }
              vacio={
                filtro === 'TODOS'
                  ? {
                      titulo: 'Nada requiere acción',
                      descripcion: `No hay servicios abiertos vencidos, con la programación vencida ni reprogramados en ${textoBase}.`,
                    }
                  : {
                      titulo: `Sin servicios en «${nombreFiltro}»`,
                      descripcion: 'Elige otro total o «Ver todos».',
                    }
              }
            />
          </div>
          {plan.data ? <ReprogramacionesPorCausa plan={plan.data} /> : null}
        </div>
      )}
    </>
  );
}
