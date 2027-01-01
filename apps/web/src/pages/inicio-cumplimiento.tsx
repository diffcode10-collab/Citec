import { Link } from '@tanstack/react-router';
import {
  avanceALaFecha,
  nivelDePorcentaje,
  NOMBRE_CATEGORIA_MOTIVO,
  type NivelCumplimiento,
} from '@citec/shared';
import {
  CalendarCheckIcon,
  CalendarSyncIcon,
  ChevronRightIcon,
  CircleAlertIcon,
  CircleCheckIcon,
  HourglassIcon,
  MinusIcon,
  TriangleAlertIcon,
  type LucideIcon,
} from 'lucide-react';
import { useId, useState } from 'react';
import { EstadoBadge, SinFechaLimiteBadge } from '@/components/estado-badge';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { mensajeDeError } from '@/lib/api';
import {
  useCumplimiento,
  useListaCumplimiento,
  type Cumplimiento,
  type FiltroTablero,
  type IndicadorCumplimiento,
  type ResumenCumplimiento,
  type SegmentoCumplimiento,
} from '@/lib/datos';
import { formatearFecha, formatearFechaHora, formatearPorcentaje } from '@/lib/formato';
import { cn } from '@/lib/utils';
import { nombreMes } from './inicio-produccion';

/**
 * Indicadores de cumplimiento del panel de inicio (REQ-066, fuera del contrato): lo programado
 * en el mes frente a lo ejecutado, a tiempo, pendiente, reprogramado y vencido, con las
 * reprogramaciones por causa. La curva S está en «Gestión del mes» (REQ-109). Las cifras llegan calculadas del servidor (las
 * fórmulas están en `@citec/shared`, `cumplimiento.ts`).
 */

const formatoNumero = new Intl.NumberFormat('es-PE');

/**
 * Semáforo de los indicadores: verde va bien, ámbar hay que mirarlo, rojo hay que atenderlo. El
 * azul solo informa. El color siempre va con un ícono y con el número o una palabra que lo dice.
 */
type Tono = 'AZUL' | 'VERDE' | 'AMBAR' | 'ROJO' | 'NEUTRO';

const CLASES_TONO: Record<Tono, { caja: string; icono: string }> = {
  AZUL: {
    caja: 'border-estado-programado/25 bg-estado-programado-fondo',
    icono: 'text-estado-programado-texto',
  },
  VERDE: { caja: 'border-exito/25 bg-exito-fondo', icono: 'text-exito' },
  AMBAR: { caja: 'border-advertencia/30 bg-advertencia-fondo', icono: 'text-advertencia' },
  ROJO: { caja: 'border-error/30 bg-error-fondo', icono: 'text-error' },
  NEUTRO: { caja: 'bg-background', icono: 'text-muted-foreground' },
};

interface Senal {
  tono: Tono;
  icono: LucideIcon;
  /** Lo que dice el color, en palabras, cuando el número solo no basta. */
  lectura?: string;
}

const SENAL_DE_NIVEL: Record<NivelCumplimiento, Senal> = {
  BUENO: { tono: 'VERDE', icono: CircleCheckIcon, lectura: 'Va bien' },
  REGULAR: { tono: 'AMBAR', icono: CircleAlertIcon, lectura: 'Regular' },
  BAJO: { tono: 'ROJO', icono: TriangleAlertIcon, lectura: 'Bajo' },
};

const SIN_SENAL: Senal = { tono: 'NEUTRO', icono: MinusIcon };

/** Semáforo de un porcentaje (los límites están en `@citec/shared`). */
function senalDePorcentaje(porcentaje: number | null): Senal {
  const nivel = nivelDePorcentaje(porcentaje);
  return nivel ? SENAL_DE_NIVEL[nivel] : SIN_SENAL;
}

/** El mes en curso se mide contra lo que ya debía estar ejecutado, no contra todo el mes. */
function senalDeCumplimiento(r: ResumenCumplimiento, c: Cumplimiento): Senal {
  const avance = avanceALaFecha(c.curva.dias);
  const senal = senalDePorcentaje(avance);
  return avance === null || avance === r.cumplimiento
    ? senal
    : { ...senal, lectura: `${senal.lectura}: ${formatearPorcentaje(avance)} a la fecha` };
}

/** Lo que conviene que esté en cero: verde si lo está; si no, el tono que le toca. */
const senalDeConteo = (cantidad: number, tono: Tono, icono: LucideIcon): Senal =>
  cantidad > 0 ? { tono, icono } : { tono: 'VERDE', icono: CircleCheckIcon };

interface DefinicionIndicador {
  clave: string;
  titulo: string;
  /** Lista que abre (la de los servicios con que se calcula). */
  lista: IndicadorCumplimiento;
  valor: (r: ResumenCumplimiento) => string;
  nota: (r: ResumenCumplimiento, c: Cumplimiento) => string;
  /** Color e ícono según el valor. */
  senal: (r: ResumenCumplimiento, c: Cumplimiento) => Senal;
  /** Para los porcentajes: cómo se lee la lista que abren. */
  ayudaLista?: string;
}

const INDICADORES: DefinicionIndicador[] = [
  {
    clave: 'programados',
    titulo: 'Programados',
    lista: 'PROGRAMADOS',
    valor: (r) => formatoNumero.format(r.programados),
    nota: () => 'Con algún día del plan en el mes',
    senal: () => ({ tono: 'AZUL', icono: CalendarCheckIcon }),
  },
  {
    clave: 'ejecutados',
    titulo: 'Ejecutados',
    lista: 'EJECUTADOS',
    valor: (r) => formatoNumero.format(r.ejecutados),
    nota: () => 'De los programados, culminados en el mes',
    senal: (r) => (r.ejecutados > 0 ? { tono: 'VERDE', icono: CircleCheckIcon } : SIN_SENAL),
  },
  {
    clave: 'cumplimiento',
    titulo: 'Cumplimiento',
    lista: 'PROGRAMADOS',
    valor: (r) => formatearPorcentaje(r.cumplimiento),
    ayudaLista:
      'El % de cumplimiento se calcula con estos servicios: los que tienen «Ejecutado en el mes» cuentan como cumplidos.',
    nota: (r) =>
      `${formatoNumero.format(r.ejecutados)} de ${formatoNumero.format(r.programados)} programados`,
    senal: senalDeCumplimiento,
  },
  {
    clave: 'aTiempo',
    titulo: 'Ejecutados a tiempo',
    lista: 'EJECUTADOS',
    valor: (r) => formatearPorcentaje(r.porcentajeATiempo),
    ayudaLista:
      'El % a tiempo se calcula con estos servicios: «A tiempo» indica si culminaron hasta su fecha límite.',
    nota: (r) =>
      `${formatoNumero.format(r.aTiempo)} de ${formatoNumero.format(r.ejecutados)}, hasta su fecha límite`,
    senal: (r) => senalDePorcentaje(r.porcentajeATiempo),
  },
  {
    clave: 'pendientes',
    titulo: 'Pendientes',
    lista: 'PENDIENTES',
    valor: (r) => formatoNumero.format(r.pendientes),
    nota: () => 'Programados sin ejecutar en el mes',
    senal: (r) => senalDeConteo(r.pendientes, 'AMBAR', HourglassIcon),
  },
  {
    clave: 'reprogramaciones',
    titulo: 'Reprogramaciones',
    lista: 'REPROGRAMADOS',
    valor: (r) => formatoNumero.format(r.reprogramaciones),
    nota: () => 'De días programados en el mes',
    senal: (r) => senalDeConteo(r.reprogramaciones, 'AMBAR', CalendarSyncIcon),
  },
  {
    clave: 'vencidos',
    titulo: 'Vencido acumulado',
    lista: 'VENCIDOS',
    valor: (r) => formatoNumero.format(r.vencidos),
    nota: (_r, c) =>
      c.corte === c.fecha
        ? 'Abiertos con la fecha límite pasada, hoy'
        : `Al cierre del mes (${formatearFecha(c.corte)})`,
    senal: (r) => senalDeConteo(r.vencidos, 'ROJO', TriangleAlertIcon),
  },
];

/** Título de la lista de cada indicador. */
const TITULO_LISTA: Record<IndicadorCumplimiento, string> = {
  PROGRAMADOS: 'Programados del mes',
  EJECUTADOS: 'Ejecutados del mes',
  PENDIENTES: 'Pendientes del mes',
  REPROGRAMADOS: 'Reprogramados en el mes',
  VENCIDOS: 'Vencido acumulado',
  DEL_MES: 'Servicios del mes',
  SIN_PROGRAMAR: 'Pendientes sin programar',
};

const VACIA: Record<IndicadorCumplimiento, string> = {
  PROGRAMADOS: 'No hay servicios programados en el mes con este filtro.',
  EJECUTADOS: 'Aún no se ejecutó ningún servicio programado en el mes.',
  PENDIENTES: 'No quedan servicios programados sin ejecutar en el mes.',
  REPROGRAMADOS: 'No hay reprogramaciones en el mes.',
  VENCIDOS: 'No hay servicios vencidos al corte.',
  DEL_MES: 'No hay servicios en el mes con este filtro.',
  SIN_PROGRAMAR: 'No hay servicios pendientes de programar.',
};

// ───────────── Indicadores (botones que abren la lista) ─────────────

function Indicadores({
  cumplimiento,
  onAbrir,
}: {
  cumplimiento: Cumplimiento;
  onAbrir: (indicador: IndicadorCumplimiento, ayuda: string | undefined) => void;
}) {
  const r = cumplimiento.total;
  // Las columnas salen del ancho de la sección: con siete, el título más largo todavía entra. Al
  // pasar a cuatro o a dos, el último toma el lugar que sobra.
  return (
    <div className="@container">
      <div className="grid grid-cols-2 gap-3 @2xl:grid-cols-4 @5xl:grid-cols-7 @5xl:gap-2">
        {INDICADORES.map((indicador) => {
          const { tono, icono: Icono, lectura } = indicador.senal(r, cumplimiento);
          const clases = CLASES_TONO[tono];
          return (
            <button
              key={indicador.clave}
              type="button"
              aria-haspopup="dialog"
              data-indicador={indicador.clave}
              data-tono={tono}
              onClick={() => onAbrir(indicador.lista, indicador.ayudaLista)}
              className={cn(
                'group flex min-w-0 flex-col gap-1 rounded-lg border px-2.5 py-3 text-left @5xl:px-2 transition-[filter,border-color] [--muted-foreground:var(--neutral-700)] last:col-span-2 hover:brightness-95 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none @5xl:last:col-span-1',
                clases.caja,
              )}
            >
              <span className="text-sm wrap-anywhere text-muted-foreground @5xl:text-[0.8125rem] @6xl:text-sm">
                {indicador.titulo}
              </span>
              <span className="flex items-center gap-1.5">
                <Icono aria-hidden="true" className={cn('size-5 shrink-0', clases.icono)} />
                <span className="cifras text-2xl font-semibold whitespace-nowrap tabular-nums">
                  {indicador.valor(r)}
                </span>
                <ChevronRightIcon
                  aria-hidden="true"
                  className="ml-auto hidden size-4 shrink-0 text-muted-foreground transition-transform @xs:block group-hover:translate-x-0.5 motion-reduce:transition-none"
                />
              </span>
              {lectura ? (
                <span className={cn('text-xs font-medium', clases.icono)}>{lectura}</span>
              ) : null}
              <span className="text-xs text-muted-foreground">
                {indicador.nota(r, cumplimiento)}
              </span>
              <span className="sr-only">. Ver la lista de servicios.</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

// ───────────── Reprogramaciones por causa ─────────────

function CausasDelMes({ cumplimiento }: { cumplimiento: Cumplimiento }) {
  const tituloId = useId();
  const causas = cumplimiento.porCausa;
  const max = Math.max(1, ...causas.map((c) => c.cantidad));
  return (
    <figure
      aria-labelledby={tituloId}
      className="flex min-w-0 flex-col gap-3 rounded-lg border bg-background p-4"
    >
      <figcaption id={tituloId}>
        <span className="block text-sm font-semibold">Reprogramaciones por causa</span>
        <span className="block text-xs text-muted-foreground">De mayor a menor</span>
      </figcaption>
      {causas.length === 0 ? (
        <p className="text-sm text-muted-foreground">No hay reprogramaciones en el mes.</p>
      ) : (
        <table className="w-full border-collapse">
          <caption className="sr-only">
            Cantidad de reprogramaciones del mes por motivo, de mayor a menor.
          </caption>
          <thead className="sr-only">
            <tr>
              <th scope="col">Motivo</th>
              <th scope="col">Reprogramaciones</th>
            </tr>
          </thead>
          <tbody>
            {causas.map((causa) => (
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
                        style={{ inlineSize: `${Math.round((causa.cantidad / max) * 100)}%` }}
                      />
                    </div>
                    <span className="cifras w-8 shrink-0 text-right text-sm font-medium">
                      {formatoNumero.format(causa.cantidad)}
                    </span>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </figure>
  );
}

// ───────────── Por base ─────────────

const FILAS_BASE: { titulo: string; valor: (r: ResumenCumplimiento) => string }[] = [
  { titulo: 'Programados', valor: (r) => formatoNumero.format(r.programados) },
  { titulo: 'Ejecutados', valor: (r) => formatoNumero.format(r.ejecutados) },
  { titulo: 'Cumplimiento', valor: (r) => formatearPorcentaje(r.cumplimiento) },
  { titulo: 'Ejecutados a tiempo', valor: (r) => formatearPorcentaje(r.porcentajeATiempo) },
  { titulo: 'Pendientes', valor: (r) => formatoNumero.format(r.pendientes) },
  { titulo: 'Reprogramaciones', valor: (r) => formatoNumero.format(r.reprogramaciones) },
  { titulo: 'Vencido acumulado', valor: (r) => formatoNumero.format(r.vencidos) },
];

function CumplimientoPorBase({ cumplimiento }: { cumplimiento: Cumplimiento }) {
  const tituloId = useId();
  const columnas = [
    ...cumplimiento.porBase.map((fila) => ({
      clave: String(fila.base.id),
      nombre: fila.base.nombre,
      resumen: fila,
    })),
    { clave: 'total', nombre: 'Total', resumen: cumplimiento.total },
  ];
  return (
    <div
      tabIndex={0}
      role="region"
      aria-labelledby={tituloId}
      className="relative overflow-x-auto rounded-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
    >
      <table className="w-full border-separate border-spacing-0 text-sm">
        <caption id={tituloId} className="mb-1 text-left text-sm font-semibold">
          Por base
        </caption>
        <thead>
          <tr>
            <th
              scope="col"
              className="sticky left-0 bg-tabla-cabecera py-2 pr-3 pl-2 text-left text-xs font-semibold"
            >
              Indicador
            </th>
            {columnas.map((columna) => (
              <th
                key={columna.clave}
                scope="col"
                className={'px-2 py-2 text-right text-xs font-semibold whitespace-nowrap'}
              >
                {columna.nombre}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {FILAS_BASE.map((fila) => (
            <tr key={fila.titulo}>
              <th
                scope="row"
                className="sticky left-0 border-b bg-card py-2 pr-3 pl-2 text-left font-normal"
              >
                {fila.titulo}
              </th>
              {columnas.map((columna) => (
                <td
                  key={columna.clave}
                  className={cn(
                    'cifras border-b px-2 py-2 text-right whitespace-nowrap tabular-nums',
                    columna.clave === 'total' && 'bg-muted/60 font-semibold',
                  )}
                >
                  {fila.valor(columna.resumen)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ───────────── Lista de un indicador ─────────────

const CLASE_ENCABEZADO = 'border-b px-3 py-2 text-left font-medium whitespace-nowrap';

export interface ListaAbierta {
  indicador: IndicadorCumplimiento;
  ayuda: string | undefined;
  /** Parte de un gráfico (REQ-109) y su nombre: «Norte C-1», «Semana 49». */
  segmento?: SegmentoCumplimiento;
  nombre?: string;
}

export function ListaCumplimiento({
  abierta,
  filtro,
  descripcion,
  onCerrar,
}: {
  abierta: ListaAbierta | null;
  filtro: FiltroTablero;
  descripcion: string;
  onCerrar: () => void;
}) {
  const indicador = abierta?.indicador ?? null;
  const lista = useListaCumplimiento(indicador, filtro, abierta?.segmento);
  const tablaId = useId();
  const datos = lista.data;
  const titulo = indicador
    ? `${TITULO_LISTA[indicador]}${abierta?.nombre ? `: ${abierta.nombre}` : ''}`
    : 'Servicios';
  return (
    <Dialog open={abierta !== null} onOpenChange={(abrir) => (abrir ? undefined : onCerrar())}>
      <DialogContent className="flex max-h-[85dvh] flex-col sm:max-w-6xl">
        <DialogHeader>
          <DialogTitle>{titulo}</DialogTitle>
          <DialogDescription>
            {datos ? `${datos.total} ${datos.total === 1 ? 'servicio' : 'servicios'} · ` : ''}
            {descripcion}
          </DialogDescription>
        </DialogHeader>
        {abierta?.ayuda ? <p className="text-sm text-muted-foreground">{abierta.ayuda}</p> : null}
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
          <p className="text-sm text-muted-foreground">{indicador ? VACIA[indicador] : ''}</p>
        ) : (
          <>
            <div
              tabIndex={0}
              role="region"
              aria-labelledby={tablaId}
              className="relative min-h-0 overflow-auto overscroll-contain rounded-md border bg-card focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              <table className="w-full border-separate border-spacing-0 text-sm">
                <caption id={tablaId} className="sr-only">
                  {titulo}: {descripcion}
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
                      Estado
                    </th>
                    <th scope="col" className={CLASE_ENCABEZADO}>
                      Programado en el mes
                    </th>
                    <th scope="col" className={CLASE_ENCABEZADO}>
                      Culminado
                    </th>
                    <th scope="col" className={CLASE_ENCABEZADO}>
                      Fecha límite
                    </th>
                    <th scope="col" className={CLASE_ENCABEZADO}>
                      A tiempo
                    </th>
                    <th scope="col" className={CLASE_ENCABEZADO}>
                      Reprogramaciones del mes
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
                        <EstadoBadge estado={servicio.estado} />
                      </td>
                      <td className="cifras border-b px-3 py-2 whitespace-nowrap tabular-nums">
                        {servicio.programadoEnMes ? formatearFecha(servicio.programadoEnMes) : '—'}
                      </td>
                      <td className="cifras border-b px-3 py-2 whitespace-nowrap tabular-nums">
                        {servicio.culminadoEn ? formatearFechaHora(servicio.culminadoEn) : '—'}
                      </td>
                      <td className="border-b px-3 py-2 whitespace-nowrap">
                        {servicio.fechaLimite ? (
                          <span className="cifras tabular-nums">
                            {formatearFecha(servicio.fechaLimite)}
                          </span>
                        ) : (
                          <SinFechaLimiteBadge />
                        )}
                      </td>
                      <td className="border-b px-3 py-2 whitespace-nowrap">
                        {servicio.aTiempo === null ? (
                          '—'
                        ) : servicio.aTiempo ? (
                          'Sí'
                        ) : (
                          <span className="font-medium text-alerta-vencido">No</span>
                        )}
                      </td>
                      <td className="cifras border-b px-3 py-2 text-right tabular-nums">
                        {servicio.reprogramacionesDelMes}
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

// ───────────── Sección ─────────────

/**
 * Cumplimiento del mes en el panel. Usa el mes elegido arriba (sin él, el actual); aquí el mes es
 * el de la programación y la ejecución, no el de asignación.
 */
export function CumplimientoDelMes({
  filtro,
  textoLote,
}: {
  filtro: FiltroTablero;
  /** «Todos los lotes» o «Lote …». */
  textoLote: string;
}) {
  const tituloId = useId();
  const cumplimiento = useCumplimiento(filtro);
  const [abierta, setAbierta] = useState<ListaAbierta | null>(null);
  const datos = cumplimiento.data;
  const descripcion = datos
    ? `${nombreMes(datos.mes)} · ${textoLote}${filtro.mes ? '' : ' · mes actual'}`
    : textoLote;

  return (
    <section
      aria-labelledby={tituloId}
      className="@container flex flex-col gap-4 sombra-tarjeta rounded-lg border bg-card p-4 text-card-foreground"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 id={tituloId} className="text-base font-semibold">
          Cumplimiento{datos ? ` de ${nombreMes(datos.mes).toLowerCase()}` : ''}
        </h2>
        <p className="text-xs text-muted-foreground">
          {textoLote} · lo programado en el mes frente a lo ejecutado
          {filtro.mes ? '' : ' (mes actual; elige otro arriba)'}
        </p>
      </div>
      {cumplimiento.isError ? (
        <p role="alert" className="rounded-md bg-error-fondo px-4 py-3 text-sm text-error">
          {mensajeDeError(cumplimiento.error)}
        </p>
      ) : cumplimiento.isLoading || !datos ? (
        <div className="flex flex-col gap-3" aria-busy="true">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-48 w-full" />
        </div>
      ) : (
        <>
          <Indicadores
            cumplimiento={datos}
            onAbrir={(indicador, ayuda) => setAbierta({ indicador, ayuda })}
          />
          <div className={cn('grid gap-4', datos.porBase.length > 1 && '@3xl:grid-cols-2')}>
            {datos.porBase.length > 1 ? <CumplimientoPorBase cumplimiento={datos} /> : null}
            <CausasDelMes cumplimiento={datos} />
          </div>
        </>
      )}
      <ListaCumplimiento
        abierta={abierta}
        filtro={filtro}
        descripcion={descripcion}
        onCerrar={() => setAbierta(null)}
      />
    </section>
  );
}
