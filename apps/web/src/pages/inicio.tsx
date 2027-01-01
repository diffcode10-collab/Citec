import { Link } from '@tanstack/react-router';
import {
  CalendarCheckIcon,
  CalendarClockIcon,
  ChevronRightIcon,
  CircleCheckIcon,
  ClockIcon,
  HourglassIcon,
  type LucideIcon,
  TriangleAlertIcon,
} from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { EstadoBadge, SinFechaLimiteBadge, VencidoBadge } from '@/components/estado-badge';
import { PageHeader } from '@/components/page-header';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { mensajeDeError } from '@/lib/api';
import {
  useAlertas,
  useListaDeTarjeta,
  useTablero,
  type Alerta,
  type FiltroTablero,
  type Tablero,
  type TarjetaPanel,
} from '@/lib/datos';
import { formatearFecha, formatearFechaHora, hoyISO } from '@/lib/formato';

import { cn } from '@/lib/utils';
import { ServiciosPorAtender } from './inicio-atencion';
import { ReportesPorAtender } from './inicio-campo';
import { CumplimientoDelMes } from './inicio-cumplimiento';
import { DocumentosPorVencer } from './inicio-documentos';
import { VencimientosDeInstalaciones } from './inicio-instalaciones';
import { GestionDelMes } from './inicio-gestion';
import { HorasTrabajadas } from './inicio-horas';
import { LiquidacionPendiente } from './inicio-liquidacion';
import {
  IndicadoresProduccion,
  nombreMes,
  ProduccionPorBase,
  TendenciaValorizacion,
} from './inicio-produccion';

/** Marcador del selector para «todas las bases» (sin filtro). */
const TODAS = '__todas__';

/** Marcador del selector para «todos los lotes» (sin filtro de lote). */
const TODOS_LOS_LOTES = '__todos_lotes__';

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

// ───────────── Tarjetas del día (REQ-043) ─────────────

interface DefinicionTarjeta {
  tarjeta: TarjetaPanel;
  titulo: string;
  icono: LucideIcon;
  /** Color del ícono para las tarjetas de alerta. Por defecto, el de texto tenue. */
  acento?: string;
  /** Fondo, borde y texto secundario de la tarjeta (REQ-070): un tinte de la paleta por tarjeta. */
  tono: string;
  /** Alcance de la tarjeta, debajo del número. */
  nota: (tablero: Tablero) => string;
  /** Texto de la lista vacía. */
  vacia: string;
}

/**
 * Tarjetas acordadas con la jefatura (01/12/2026). Pendientes respeta el mes; las demás son del
 * día o del acumulado y no dependen del mes. Todas respetan el lote y la base.
 */
const TARJETAS: DefinicionTarjeta[] = [
  {
    tarjeta: 'PENDIENTES',
    tono: 'border-primary-700 bg-primary-700 text-white [--muted-foreground:var(--primary-100)] hover:bg-primary-800',
    titulo: 'Pendientes',
    icono: HourglassIcon,
    nota: (t) =>
      t.mes ? `Asignados en ${nombreMes(t.mes).toLowerCase()}` : 'Asignados en todos los meses',
    vacia: 'No hay servicios pendientes con este filtro.',
  },
  {
    tarjeta: 'PROGRAMADOS_HOY',
    tono: 'bg-card hover:bg-accent',
    titulo: 'Programados para hoy',
    icono: CalendarCheckIcon,
    nota: () => 'Aún por ejecutar hoy',
    vacia: 'No hay servicios programados para hoy por ejecutar.',
  },
  {
    tarjeta: 'VENCEN_HOY',
    tono: 'border-advertencia/30 bg-advertencia-fondo [--muted-foreground:var(--neutral-700)] hover:brightness-95',
    titulo: 'Vencen hoy',
    icono: CalendarClockIcon,
    acento: 'text-advertencia',
    nota: () => 'Abiertos con fecha límite hoy',
    vacia: 'Ningún servicio abierto vence hoy.',
  },
  {
    tarjeta: 'VENCIDOS',
    tono: 'border-error/30 bg-error-fondo [--muted-foreground:var(--neutral-700)] hover:brightness-95',
    titulo: 'Vencido acumulado',
    icono: TriangleAlertIcon,
    acento: 'text-alerta-vencido',
    // Los que no tienen fecha límite (REQ-054) no cuentan: se avisa cuántos faltan completar.
    nota: (t) =>
      t.abiertosSinFechaLimite > 0
        ? `Abiertos, de todos los meses. ${t.abiertosSinFechaLimite} sin fecha límite`
        : 'Abiertos, de todos los meses',
    vacia: 'No hay servicios abiertos vencidos.',
  },
  {
    tarjeta: 'EJECUTADOS_HOY',
    tono: 'bg-card hover:bg-accent',
    titulo: 'Ejecutados hoy',
    icono: CircleCheckIcon,
    acento: 'text-exito',
    nota: () => 'Culminados hoy',
    vacia: 'Aún no se culminó ningún servicio hoy.',
  },
];

/** Columnas según el ancho del panel, no de la ventana; la última toma el lugar que sobra. */
const CLASE_TARJETAS = 'grid grid-cols-2 gap-3 @xl:grid-cols-3 @4xl:grid-cols-5';

/**
 * Cada tarjeta es un botón que abre la lista de los servicios que cuenta. Todo su contenido es
 * texto, sin otros controles adentro, así que el botón puede envolver la tarjeta completa.
 */
function TarjetasDelDia({
  tablero,
  onAbrir,
}: {
  tablero: Tablero;
  onAbrir: (tarjeta: TarjetaPanel) => void;
}) {
  return (
    <section aria-label="Tarjetas del día" className="@container">
      <div className={CLASE_TARJETAS}>
        {TARJETAS.map(({ tarjeta, titulo, icono: Icono, acento, nota, tono }) => (
          <button
            key={tarjeta}
            type="button"
            aria-haspopup="dialog"
            onClick={() => onAbrir(tarjeta)}
            data-tarjeta={tarjeta}
            className={cn(
              'group sombra-tarjeta flex min-w-0 flex-col gap-1.5 rounded-lg border px-3 py-4 text-left transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none last:col-span-2 @xs:px-4 @md:px-5 @4xl:last:col-span-1',
              tono,
            )}
          >
            <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
              <Icono
                aria-hidden="true"
                className={cn('size-4 shrink-0', acento ?? 'text-muted-foreground')}
              />
              {titulo}
              <ChevronRightIcon
                aria-hidden="true"
                className="ml-auto hidden size-4 shrink-0 transition-transform @xs:block group-hover:translate-x-0.5 motion-reduce:transition-none"
              />
            </span>
            <span className="cifras text-3xl font-semibold tabular-nums">
              {tablero.tarjetas[tarjeta]}
            </span>
            <span className="text-xs text-muted-foreground">{nota(tablero)}</span>
            <span className="sr-only">. Ver la lista de servicios.</span>
          </button>
        ))}
      </div>
    </section>
  );
}

/** Fecha límite en la lista: sin ella, la marca neutra de REQ-054. */
function CeldaFechaLimite({ fecha }: { fecha: string | null }) {
  if (!fecha) return <SinFechaLimiteBadge />;
  return <span className="cifras tabular-nums">{formatearFecha(fecha)}</span>;
}

const CLASE_ENCABEZADO = 'border-b px-3 py-2 text-left font-medium whitespace-nowrap';

/** Lista de los servicios de una tarjeta, con el mismo filtro del panel. */
function ListaDeTarjeta({
  tarjeta,
  filtro,
  filtroTexto,
  onCerrar,
}: {
  tarjeta: TarjetaPanel | null;
  filtro: FiltroTablero;
  filtroTexto: string;
  onCerrar: () => void;
}) {
  const lista = useListaDeTarjeta(tarjeta, filtro);
  const definicion = TARJETAS.find((t) => t.tarjeta === tarjeta);
  const tablaId = useId();
  const datos = lista.data;
  const ejecutados = tarjeta === 'EJECUTADOS_HOY';

  return (
    <Dialog open={tarjeta !== null} onOpenChange={(abierto) => (abierto ? undefined : onCerrar())}>
      <DialogContent className="flex max-h-[85dvh] flex-col sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle>{definicion?.titulo ?? 'Servicios'}</DialogTitle>
          <DialogDescription>
            {datos ? `${datos.total} ${datos.total === 1 ? 'servicio' : 'servicios'} · ` : ''}
            {filtroTexto}
          </DialogDescription>
        </DialogHeader>
        {lista.isError ? (
          <p role="alert" className="rounded-md bg-error-fondo px-4 py-3 text-sm text-error">
            {mensajeDeError(lista.error)}
          </p>
        ) : lista.isLoading || !datos ? (
          <div className="flex flex-col gap-2" aria-busy="true">
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-8 w-full" />
          </div>
        ) : datos.servicios.length === 0 ? (
          <p className="text-sm text-muted-foreground">{definicion?.vacia}</p>
        ) : (
          <>
            {/* Región con nombre y foco: la tabla también se desplaza con el teclado. */}
            <div
              tabIndex={0}
              role="region"
              aria-labelledby={tablaId}
              className="relative min-h-0 overflow-auto overscroll-contain rounded-md border bg-card focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              <table className="w-full border-separate border-spacing-0 text-sm">
                <caption id={tablaId} className="sr-only">
                  Servicios de la tarjeta {definicion?.titulo}
                </caption>
                <thead className="sticky top-0 z-10 text-xs">
                  <tr>
                    <th scope="col" className={CLASE_ENCABEZADO}>
                      Código de acta
                    </th>
                    <th scope="col" className={CLASE_ENCABEZADO}>
                      Instalación
                    </th>
                    <th scope="col" className={CLASE_ENCABEZADO}>
                      Base
                    </th>
                    <th scope="col" className={CLASE_ENCABEZADO}>
                      Actividad
                    </th>
                    <th scope="col" className={CLASE_ENCABEZADO}>
                      Estado
                    </th>
                    <th scope="col" className={CLASE_ENCABEZADO}>
                      {ejecutados ? 'Culminado' : 'Fecha límite'}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {datos.servicios.map((servicio) => (
                    <tr key={servicio.id} className="align-top hover:bg-muted/40">
                      <th
                        scope="row"
                        className="border-b px-3 py-2 text-left font-medium whitespace-nowrap"
                      >
                        <Link
                          to="/servicios/$servicioId"
                          params={{ servicioId: String(servicio.id) }}
                          className="cifras text-primary underline-offset-2 hover:underline"
                        >
                          {servicio.codigoActa}
                        </Link>
                      </th>
                      <td className="border-b px-3 py-2">
                        <span className="block min-w-40">{servicio.instalacion.razonSocial}</span>
                        <span className="cifras block text-xs text-muted-foreground">
                          {servicio.instalacion.numero}
                        </span>
                      </td>
                      <td className="border-b px-3 py-2 whitespace-nowrap">
                        {servicio.base.nombre}
                      </td>
                      <td className="border-b px-3 py-2">
                        <span className="block min-w-32">{servicio.actividad.nombre}</span>
                      </td>
                      <td className="border-b px-3 py-2">
                        <EstadoBadge estado={servicio.estado} />
                      </td>
                      <td className="border-b px-3 py-2 whitespace-nowrap">
                        {ejecutados ? (
                          <span className="cifras tabular-nums">
                            {formatearFechaHora(servicio.culminadoEn)}
                          </span>
                        ) : (
                          <CeldaFechaLimite fecha={servicio.fechaLimite} />
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {datos.total > datos.servicios.length ? (
              <p className="text-xs text-muted-foreground">
                Se muestran los primeros {datos.servicios.length} de {datos.total}. Para ver el
                resto, usa la bolsa de servicios.
              </p>
            ) : null}
          </>
        )}
      </DialogContent>
    </Dialog>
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
      className="@container flex min-w-0 flex-col gap-2 sombra-tarjeta rounded-lg border bg-card p-4 text-card-foreground"
    >
      <h2 id={tituloId} className="text-base font-semibold">
        Alertas más urgentes
      </h2>
      {error ? (
        <p className="text-sm text-error">{mensajeDeError(error)}</p>
      ) : cargando ? (
        <Skeleton className="h-40 w-full" />
      ) : lista.length === 0 ? (
        <p className="text-sm text-muted-foreground">No hay servicios abiertos con alerta.</p>
      ) : (
        <ul className="grid gap-x-6 @3xl:grid-cols-2">
          {lista.map((alerta) => (
            <li key={alerta.id} className="flex flex-col gap-1 border-t py-2">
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
  // `null` = todas las bases que el usuario puede ver (la API filtra por permisos).
  const [baseId, setBaseId] = useState<number | null>(null);
  // Lote importado (REQ-042), el filtro principal: `null` = todos los lotes.
  const [loteId, setLoteId] = useState<number | null>(null);
  // Mes de asignación, filtro secundario: `null` = todos los meses.
  const meses = useMemo(mesesRecientes, []);
  const [mes, setMes] = useState<string | null>(null);
  const [tarjetaAbierta, setTarjetaAbierta] = useState<TarjetaPanel | null>(null);

  const filtro: FiltroTablero = {
    baseId: baseId ?? undefined,
    loteId: loteId ?? undefined,
    mes: mes ?? undefined,
  };
  const tablero = useTablero(filtro);
  const bases = useMemo(() => tablero.data?.bases ?? [], [tablero.data]);
  const lotes = useMemo(() => tablero.data?.lotes ?? [], [tablero.data]);
  const alertas = useAlertas({ baseId: filtro.baseId, loteId: filtro.loteId });

  const mostrarSelector = bases.length > 1;
  const valorSelector = baseId === null ? TODAS : String(baseId);
  const baseUnica = !mostrarSelector && bases.length === 1 ? bases[0] : null;
  const loteElegido = lotes.find((lote) => lote.id === loteId);
  const textoLote =
    loteId === null ? 'Todos los lotes' : `Lote ${loteElegido?.codigo ?? 'elegido'}`;
  const textoFiltro = `${textoLote} · ${mes ? nombreMes(mes) : 'Todos los meses'}`;

  return (
    <>
      <PageHeader
        titulo="Inicio"
        descripcion={
          tablero.data
            ? `Hoy es ${fechaLarga(tablero.data.fecha)}. ${textoFiltro}.`
            : 'Panel con las tarjetas del día, los indicadores por lote, la producción por base, las horas trabajadas y las alertas.'
        }
        acciones={
          <div className="flex flex-wrap items-center gap-2">
            <Select
              value={loteId === null ? TODOS_LOS_LOTES : String(loteId)}
              onValueChange={(valor) => setLoteId(valor === TODOS_LOS_LOTES ? null : Number(valor))}
            >
              <SelectTrigger className="w-44" aria-label="Lote">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={TODOS_LOS_LOTES}>Todos los lotes</SelectItem>
                {lotes.map((lote) => (
                  <SelectItem key={lote.id} value={String(lote.id)}>
                    {lote.codigo}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select
              value={mes ?? TODOS_LOS_MESES}
              onValueChange={(valor) => setMes(valor === TODOS_LOS_MESES ? null : valor)}
            >
              <SelectTrigger className="w-44" aria-label="Mes">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={TODOS_LOS_MESES}>Todos los meses</SelectItem>
                {meses.map((opcion) => (
                  <SelectItem key={opcion} value={opcion}>
                    {nombreMes(opcion)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {mostrarSelector ? (
              <Select
                value={valorSelector}
                onValueChange={(valor) => setBaseId(valor === TODAS ? null : Number(valor))}
                disabled={bases.length === 0}
              >
                <SelectTrigger className="w-40" aria-label="Base">
                  <SelectValue placeholder="Elige la base" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={TODAS}>Todas las bases</SelectItem>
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
          <div className="@container">
            <div className={CLASE_TARJETAS}>
              {TARJETAS.map((t) => (
                <Skeleton
                  key={t.tarjeta}
                  className="h-28 w-full last:col-span-2 @4xl:last:col-span-1"
                />
              ))}
            </div>
          </div>
          <Skeleton className="h-28 w-full" />
          <Skeleton className="h-64 w-full" />
        </div>
      ) : (
        <div className="flex flex-col gap-5">
          <ReportesPorAtender />
          <ServiciosPorAtender baseId={filtro.baseId} />
          <TarjetasDelDia tablero={tablero.data} onAbrir={setTarjetaAbierta} />
          <GestionDelMes filtro={filtro} textoLote={textoLote} />
          <CumplimientoDelMes filtro={filtro} textoLote={textoLote} />
          <IndicadoresProduccion
            total={tablero.data.produccion.total}
            periodo={textoFiltro}
            tolerancia={tablero.data.toleranciaPorcentaje}
          />
          {tablero.data.liquidacion ? (
            <LiquidacionPendiente liquidacion={tablero.data.liquidacion} />
          ) : null}
          <div className="grid gap-4 lg:grid-cols-2">
            <ProduccionPorBase
              produccion={tablero.data.produccion}
              tolerancia={tablero.data.toleranciaPorcentaje}
              periodo={textoFiltro}
            />
            <TendenciaValorizacion tendencia={tablero.data.tendencia} />
          </div>
          <HorasTrabajadas horas={tablero.data.horas} periodo={textoFiltro} />
          <DocumentosPorVencer baseId={filtro.baseId} />
          {/* En paralelo cuando entran; sin instalaciones por vencer, las alertas toman el ancho. */}
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,26rem),1fr))] gap-5">
            <VencimientosDeInstalaciones baseId={filtro.baseId} />
            <PanelAlertas
              alertas={alertas.data ?? []}
              cargando={alertas.isLoading}
              error={alertas.isError ? alertas.error : null}
            />
          </div>
        </div>
      )}

      <ListaDeTarjeta
        tarjeta={tarjetaAbierta}
        filtro={filtro}
        filtroTexto={textoFiltro}
        onCerrar={() => setTarjetaAbierta(null)}
      />
    </>
  );
}
