import {
  CalendarCheckIcon,
  ClockIcon,
  HourglassIcon,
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
import { hoyISO } from '@/lib/formato';
import { puedeAdministrar } from '@/lib/permisos';
import { cn } from '@/lib/utils';
import { nombreMes, ProduccionPorBase, TendenciaValorizacion } from './inicio-produccion';

/** Marcador del selector para «todas las bases» (sin filtro). */
const TODAS = '__todas__';

/** Marcador del selector para «todos los meses» (sin filtro de mes). */
const TODOS_LOS_MESES = '__todos__';

/** Meses que ofrece el selector, hacia atrás desde el actual. */
const MESES_EN_SELECTOR = 12;

/** Los últimos meses (`AAAA-MM`) desde el actual de Lima, del más reciente al más antiguo. */
function mesesRecientes(): string[] {
  const [anio, mes] = hoyISO().slice(0, 7).split('-').map(Number) as [number, number];
  return Array.from({ length: MESES_EN_SELECTOR }, (_, i) => {
    const indice = anio * 12 + (mes - 1) - i;
    return `${Math.floor(indice / 12)}-${String((indice % 12) + 1).padStart(2, '0')}`;
  });
}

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
  /** Alcance del indicador (del mes, de hoy, de todos los abiertos). */
  nota: string;
  /** Color del ícono para los indicadores de alerta. Por defecto, el de texto tenue. */
  acento?: string;
}

function TarjetaKpi({ titulo, valor, icono: Icono, acento, nota }: Kpi) {
  return (
    <Card className="gap-0 py-5">
      <CardHeader className="gap-1.5">
        <CardDescription className="flex items-center gap-1.5">
          <Icono aria-hidden="true" className={cn('size-4', acento ?? 'text-muted-foreground')} />
          {titulo}
        </CardDescription>
        <CardTitle className="cifras text-3xl font-semibold tabular-nums">{valor}</CardTitle>
        <p className="text-xs text-muted-foreground">{nota}</p>
      </CardHeader>
    </Card>
  );
}

/**
 * Tarjetas acordadas en la primera presentación (REQ-043): Pendientes (del mes elegido),
 * Programados para hoy (lo de hoy que falta ejecutar) y las alertas de fecha límite, que cuentan
 * todos los servicios abiertos para que un vencido de otro mes no se oculte.
 */
function Indicadores({ tablero }: { tablero: Tablero }) {
  const kpis: Kpi[] = [
    {
      titulo: 'Pendientes',
      valor: tablero.pendientes,
      icono: HourglassIcon,
      nota: tablero.mes
        ? `Asignados en ${nombreMes(tablero.mes).toLowerCase()}`
        : 'Asignados en todos los meses',
    },
    {
      titulo: 'Programados para hoy',
      valor: tablero.programadosHoy,
      icono: CalendarCheckIcon,
      nota: 'Aún por ejecutar hoy',
    },
    {
      titulo: 'Vencidos',
      valor: tablero.alertas.vencidos,
      icono: TriangleAlertIcon,
      acento: 'text-alerta-vencido',
      nota: 'Abiertos, de todos los meses',
    },
    {
      titulo: 'Por vencer',
      valor: tablero.alertas.porVencer,
      icono: ClockIcon,
      acento: 'text-advertencia',
      // Los que no tienen fecha límite (REQ-054) no cuentan: se avisa cuántos faltan completar.
      nota:
        tablero.alertas.sinFechaLimite > 0
          ? `Abiertos, de todos los meses. ${tablero.alertas.sinFechaLimite} sin fecha límite`
          : 'Abiertos, de todos los meses',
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
        <caption className="sr-only">Cantidad de servicios por estado del período elegido.</caption>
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
                <span className="cifras text-sm font-medium break-all">{alerta.codigoActa}</span>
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
  // Mes de asignación (REQ-042): por defecto el actual; `null` = todos los meses.
  const meses = useMemo(mesesRecientes, []);
  const [mes, setMes] = useState<string | null>(() => meses[0] ?? null);

  const tablero = useTablero(baseId ?? undefined, mes ?? undefined);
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
  const periodo = mes ? nombreMes(mes) : 'Todos los meses';

  return (
    <>
      <PageHeader
        titulo="Inicio"
        descripcion={
          tablero.data
            ? `Hoy es ${fechaLarga(tablero.data.fecha)}. Producción de: ${periodo.toLowerCase()}.`
            : 'Panel con los indicadores del mes, la producción por base y las alertas.'
        }
        acciones={
          <div className="flex flex-wrap items-center gap-2">
            <Select
              value={mes ?? TODOS_LOS_MESES}
              onValueChange={(valor) => setMes(valor === TODOS_LOS_MESES ? null : valor)}
            >
              <SelectTrigger size="sm" className="w-48" aria-label="Mes">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {meses.map((opcion) => (
                  <SelectItem key={opcion} value={opcion}>
                    {nombreMes(opcion)}
                  </SelectItem>
                ))}
                <SelectItem value={TODOS_LOS_MESES}>Todos los meses</SelectItem>
              </SelectContent>
            </Select>
            {mostrarSelector ? (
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
            ) : null}
          </div>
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
            <ProduccionPorBase
              produccion={tablero.data.produccion}
              tolerancia={tablero.data.toleranciaPorcentaje}
              periodo={periodo}
            />
            <TendenciaValorizacion tendencia={tablero.data.tendencia} />
          </div>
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
