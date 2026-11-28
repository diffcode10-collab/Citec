import {
  CalendarCheckIcon,
  ClipboardListIcon,
  ClockIcon,
  type LucideIcon,
  TriangleAlertIcon,
} from 'lucide-react';
import { useEffect, useId, useMemo, useState } from 'react';
import {
  EstadoBadge,
  ORDEN_ESTADOS,
  PRESENTACION_ESTADO,
  VencidoBadge,
} from '@/components/estado-badge';
import { PageHeader } from '@/components/page-header';
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { mensajeDeError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useAlertas, useTablero, type Alerta, type Tablero } from '@/lib/datos';
import { puedeAdministrar } from '@/lib/permisos';
import { cn } from '@/lib/utils';

/** Marcador del selector para «todas las bases» (sin filtro). */
const TODAS = '__todas__';

/** Cuántas alertas se listan en el panel (las más urgentes). */
const MAX_ALERTAS = 6;

const fmtFechaLarga = new Intl.DateTimeFormat('es-PE', {
  weekday: 'long',
  day: '2-digit',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});

/** `AAAA-MM-DD` a texto largo, estable en UTC para no saltar de día por la zona horaria. */
function fechaLarga(iso: string): string {
  const fecha = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(fecha.getTime()) ? iso : fmtFechaLarga.format(fecha);
}

// ───────────── Tarjetas de indicadores (KPI) ─────────────

interface Kpi {
  titulo: string;
  valor: number;
  icono: LucideIcon;
  /** Color del ícono para los indicadores de alerta. Por defecto, el de texto tenue. */
  acento?: string;
}

function TarjetaKpi({ titulo, valor, icono: Icono, acento }: Kpi) {
  return (
    <Card className="gap-0 py-5">
      <CardHeader className="gap-1.5">
        <CardDescription className="flex items-center gap-1.5">
          <Icono aria-hidden="true" className={cn('size-4', acento ?? 'text-muted-foreground')} />
          {titulo}
        </CardDescription>
        <CardTitle className="cifras text-3xl font-semibold tabular-nums">{valor}</CardTitle>
      </CardHeader>
    </Card>
  );
}

/**
 * `GET /tablero` devuelve además `serviciosHoy`: los programados para hoy (fecha de Lima, sin
 * cancelados), incluidos los ya ejecutados. `programadosHoy` es la parte que falta ejecutar.
 */
type TableroDelDia = Tablero & { serviciosHoy?: number };

function Indicadores({ tablero }: { tablero: TableroDelDia }) {
  const kpis: Kpi[] = [
    // Nunca el total de la bolsa: solo lo que está en la agenda de hoy.
    { titulo: 'Servicios del día', valor: tablero.serviciosHoy ?? 0, icono: ClipboardListIcon },
    { titulo: 'Por ejecutar hoy', valor: tablero.programadosHoy, icono: CalendarCheckIcon },
    {
      titulo: 'Vencidos',
      valor: tablero.alertas.vencidos,
      icono: TriangleAlertIcon,
      acento: 'text-alerta-vencido',
    },
    {
      titulo: 'Por vencer',
      valor: tablero.alertas.porVencer,
      icono: ClockIcon,
      acento: 'text-advertencia',
    },
  ];
  return (
    <section aria-label="Indicadores del día" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {kpis.map((kpi) => (
        <TarjetaKpi key={kpi.titulo} {...kpi} />
      ))}
    </section>
  );
}

// ───────────── Gráfico de servicios por estado (barras accesibles) ─────────────

/**
 * Barras horizontales construidas con CSS. La tabla es la representación accesible:
 * cada fila lleva el estado (texto + ícono, nunca solo color) y su conteo; la barra
 * coloreada queda oculta a la tecnología de asistencia porque solo refuerza el dato.
 */
function GraficoPorEstado({ porEstado }: { porEstado: Tablero['porEstado'] }) {
  const tituloId = useId();
  const max = useMemo(
    () => Math.max(1, ...ORDEN_ESTADOS.map((estado) => porEstado[estado] ?? 0)),
    [porEstado],
  );
  return (
    <figure
      aria-labelledby={tituloId}
      className="flex flex-col gap-3 rounded-lg border bg-card p-4 text-card-foreground"
    >
      <figcaption id={tituloId} className="text-sm font-semibold">
        Servicios por estado
      </figcaption>
      <table className="w-full border-collapse">
        <caption className="sr-only">Cantidad de servicios por estado del día.</caption>
        <thead className="sr-only">
          <tr>
            <th scope="col">Estado</th>
            <th scope="col">Servicios</th>
          </tr>
        </thead>
        <tbody>
          {ORDEN_ESTADOS.map((estado) => {
            const cantidad = porEstado[estado] ?? 0;
            const ancho = cantidad === 0 ? 0 : Math.round((cantidad / max) * 100);
            return (
              <tr key={estado}>
                <th scope="row" className="py-1 pr-3 text-left align-middle font-normal">
                  <EstadoBadge estado={estado} />
                </th>
                <td className="py-1 align-middle">
                  <div className="flex items-center gap-2">
                    <div
                      aria-hidden="true"
                      className="h-2.5 min-w-0 flex-1 overflow-hidden rounded-full bg-muted"
                    >
                      <div
                        className={cn('h-full rounded-full', PRESENTACION_ESTADO[estado].clases)}
                        style={{ inlineSize: `${ancho}%` }}
                      />
                    </div>
                    <span className="cifras w-7 shrink-0 text-right text-sm font-medium tabular-nums">
                      {cantidad}
                    </span>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </figure>
  );
}

// ───────────── Lista corta de alertas ─────────────

function ChipSemaforo({ semaforo }: { semaforo: Alerta['semaforo'] }) {
  const dias = Math.abs(semaforo.dias);
  if (semaforo.nivel === 'VENCIDO') {
    return <VencidoBadge dias={dias} />;
  }
  if (semaforo.nivel === 'ALERTA') {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-medium text-advertencia">
        <ClockIcon aria-hidden="true" className="size-3.5" />
        {semaforo.dias === 0 ? 'Vence hoy' : `Vence en ${dias} ${dias === 1 ? 'día' : 'días'}`}
      </span>
    );
  }
  return (
    <span className="text-xs text-muted-foreground">
      {dias} {dias === 1 ? 'día' : 'días'}
    </span>
  );
}

function PanelAlertas({
  alertas,
  cargando,
  error,
}: {
  alertas: Alerta[];
  cargando: boolean;
  error: unknown;
}) {
  const tituloId = useId();
  const lista = alertas.slice(0, MAX_ALERTAS);
  return (
    <section
      aria-labelledby={tituloId}
      className="flex flex-col gap-3 rounded-lg border bg-card p-4 text-card-foreground"
    >
      <h2 id={tituloId} className="text-sm font-semibold">
        Alertas más urgentes
      </h2>
      {error ? (
        <p className="text-sm text-error">{mensajeDeError(error)}</p>
      ) : cargando ? (
        <Skeleton className="h-40 w-full" />
      ) : lista.length === 0 ? (
        <p className="text-sm text-muted-foreground">No hay servicios abiertos con alerta.</p>
      ) : (
        <ul className="flex flex-col divide-y divide-border">
          {lista.map((alerta) => (
            <li key={alerta.id} className="flex flex-col gap-1 py-2 first:pt-0 last:pb-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="cifras text-sm font-medium">OT {alerta.ot}</span>
                <EstadoBadge estado={alerta.estado} />
                <span className="ml-auto">
                  <ChipSemaforo semaforo={alerta.semaforo} />
                </span>
              </div>
              <p className="text-xs text-muted-foreground">
                <span className="cifras">{alerta.instalacion.numero}</span> ·{' '}
                {alerta.instalacion.razonSocial}
              </p>
              <p className="text-xs text-muted-foreground">
                {alerta.base.nombre} · {alerta.actividad.nombre}
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// ───────────── Página ─────────────

export function PaginaInicio() {
  const { usuario } = useAuth();
  const esAdmin = puedeAdministrar(usuario?.rol);

  // `null` = «todas» (sin filtro). Un rol no administrador no puede ver «todas»: en
  // cuanto se conocen sus bases, se fija la primera (el backend ya filtra por permisos).
  const [baseId, setBaseId] = useState<number | null>(null);

  const tablero = useTablero(baseId ?? undefined);
  const bases = useMemo(() => tablero.data?.bases ?? [], [tablero.data]);
  const alertas = useAlertas({ baseId: baseId ?? undefined });

  useEffect(() => {
    const primera = bases[0];
    if (!esAdmin && baseId === null && primera) {
      setBaseId(primera.id);
    }
  }, [esAdmin, baseId, bases]);

  const mostrarSelector = esAdmin || bases.length > 1;
  const valorSelector = baseId === null ? TODAS : String(baseId);
  const baseUnica = !mostrarSelector && bases.length === 1 ? bases[0] : null;

  return (
    <>
      <PageHeader
        titulo="Inicio"
        descripcion={
          tablero.data
            ? `Indicadores del ${fechaLarga(tablero.data.fecha)}.`
            : 'Panel con los indicadores del día, los servicios por estado y las alertas.'
        }
        acciones={
          mostrarSelector ? (
            <Select
              value={valorSelector}
              onValueChange={(valor) => setBaseId(valor === TODAS ? null : Number(valor))}
              disabled={bases.length === 0}
            >
              <SelectTrigger size="sm" className="w-48" aria-label="Base">
                <SelectValue placeholder="Elige la base" />
              </SelectTrigger>
              <SelectContent>
                {esAdmin ? <SelectItem value={TODAS}>Todas las bases</SelectItem> : null}
                {bases.map((base) => (
                  <SelectItem key={base.id} value={String(base.id)}>
                    {base.nombre}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : baseUnica ? (
            <p className="text-sm text-muted-foreground">
              Base <span className="font-medium text-foreground">{baseUnica.nombre}</span>
            </p>
          ) : null
        }
      />

      {tablero.isError ? (
        <div role="alert" className="rounded-md bg-error-fondo px-4 py-3 text-sm text-error">
          {mensajeDeError(tablero.error)}
        </div>
      ) : tablero.isLoading || !tablero.data ? (
        <div className="flex flex-col gap-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-24 w-full" />
          </div>
          <Skeleton className="h-64 w-full" />
        </div>
      ) : (
        <div className="flex flex-col gap-5">
          <Indicadores tablero={tablero.data} />
          <div className="grid gap-4 lg:grid-cols-2">
            <GraficoPorEstado porEstado={tablero.data.porEstado} />
            <PanelAlertas
              alertas={alertas.data ?? []}
              cargando={alertas.isLoading}
              error={alertas.isError ? alertas.error : null}
            />
          </div>
        </div>
      )}
    </>
  );
}
