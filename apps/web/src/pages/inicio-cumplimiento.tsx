import { Link } from '@tanstack/react-router';
import { NOMBRE_CATEGORIA_MOTIVO } from '@citec/shared';
import { ChevronRightIcon } from 'lucide-react';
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
  type SemanaAvance,
} from '@/lib/datos';
import { formatearFecha, formatearFechaHora, formatearPorcentaje } from '@/lib/formato';
import { cn } from '@/lib/utils';
import { nombreMes } from './inicio-produccion';

/**
 * Indicadores de cumplimiento del panel de inicio (REQ-066, fuera del contrato): lo programado
 * en el mes frente a lo ejecutado, a tiempo, pendiente, reprogramado y vencido, con el avance
 * semanal y las reprogramaciones por causa. Las cifras llegan calculadas del servidor (las
 * fórmulas están en `@citec/shared`, `cumplimiento.ts`).
 */

const formatoNumero = new Intl.NumberFormat('es-PE');

interface DefinicionIndicador {
  clave: string;
  titulo: string;
  /** Lista que abre (la de los servicios con que se calcula). */
  lista: IndicadorCumplimiento;
  valor: (r: ResumenCumplimiento) => string;
  nota: (r: ResumenCumplimiento, c: Cumplimiento) => string;
  /** Color del número para los indicadores de alerta. */
  acento?: (r: ResumenCumplimiento) => string | undefined;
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
  },
  {
    clave: 'ejecutados',
    titulo: 'Ejecutados',
    lista: 'EJECUTADOS',
    valor: (r) => formatoNumero.format(r.ejecutados),
    nota: () => 'De los programados, culminados en el mes',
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
  },
  {
    clave: 'pendientes',
    titulo: 'Pendientes',
    lista: 'PENDIENTES',
    valor: (r) => formatoNumero.format(r.pendientes),
    nota: () => 'Programados sin ejecutar en el mes',
  },
  {
    clave: 'reprogramaciones',
    titulo: 'Reprogramaciones',
    lista: 'REPROGRAMADOS',
    valor: (r) => formatoNumero.format(r.reprogramaciones),
    nota: () => 'De días programados en el mes',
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
    acento: (r) => (r.vencidos > 0 ? 'text-alerta-vencido' : undefined),
  },
];

/** Título de la lista de cada indicador. */
const TITULO_LISTA: Record<IndicadorCumplimiento, string> = {
  PROGRAMADOS: 'Programados del mes',
  EJECUTADOS: 'Ejecutados del mes',
  PENDIENTES: 'Pendientes del mes',
  REPROGRAMADOS: 'Reprogramados en el mes',
  VENCIDOS: 'Vencido acumulado',
};

const VACIA: Record<IndicadorCumplimiento, string> = {
  PROGRAMADOS: 'No hay servicios programados en el mes con este filtro.',
  EJECUTADOS: 'Aún no se ejecutó ningún servicio programado en el mes.',
  PENDIENTES: 'No quedan servicios programados sin ejecutar en el mes.',
  REPROGRAMADOS: 'No hay reprogramaciones en el mes.',
  VENCIDOS: 'No hay servicios vencidos al corte.',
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
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-7">
      {INDICADORES.map((indicador) => (
        <button
          key={indicador.clave}
          type="button"
          aria-haspopup="dialog"
          data-indicador={indicador.clave}
          onClick={() => onAbrir(indicador.lista, indicador.ayudaLista)}
          className="group flex flex-col gap-1 rounded-lg border bg-background px-3 py-3 text-left transition-colors hover:border-ring/60 hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <span className="flex items-center gap-1 text-sm text-muted-foreground">
            {indicador.titulo}
            <ChevronRightIcon
              aria-hidden="true"
              className="ml-auto size-4 shrink-0 transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none"
            />
          </span>
          <span className={cn('cifras text-2xl font-semibold tabular-nums', indicador.acento?.(r))}>
            {indicador.valor(r)}
          </span>
          <span className="text-xs text-muted-foreground">{indicador.nota(r, cumplimiento)}</span>
          <span className="sr-only">. Ver la lista de servicios.</span>
        </button>
      ))}
    </div>
  );
}

// ───────────── Avance semanal (programado acumulado frente a ejecutado acumulado) ─────────────

/** Colores de estado de docs/12 (Programado azul, Ejecutado verde), validados para daltonismo. */
const SERIES = [
  {
    clave: 'programadoAcumulado',
    nombre: 'Programado acumulado',
    clase: 'fill-estado-programado',
    muestra: 'bg-estado-programado',
  },
  {
    clave: 'ejecutadoAcumulado',
    nombre: 'Ejecutado acumulado',
    clase: 'fill-estado-ejecutado',
    muestra: 'bg-estado-ejecutado',
  },
] as const;

const ANCHO = 520;
const ALTO = 200;
const MARGEN = { arriba: 18, derecha: 8, abajo: 34, izquierda: 32 };

function textoSemana(semana: SemanaAvance): string {
  return `${formatearFecha(semana.desde).slice(0, 5)} al ${formatearFecha(semana.hasta).slice(0, 5)}`;
}

function AvanceSemanal({ semanas }: { semanas: SemanaAvance[] }) {
  const tituloId = useId();
  const maximo = Math.max(
    1,
    ...semanas.map((s) => Math.max(s.programadoAcumulado, s.ejecutadoAcumulado ?? 0)),
  );
  const altoPlot = ALTO - MARGEN.arriba - MARGEN.abajo;
  const anchoPlot = ANCHO - MARGEN.izquierda - MARGEN.derecha;
  const anchoGrupo = anchoPlot / Math.max(semanas.length, 1);
  const anchoBarra = Math.min(26, (anchoGrupo - 18) / 2);
  const y = (valor: number) => MARGEN.arriba + altoPlot - (valor / maximo) * altoPlot;
  return (
    <figure
      aria-labelledby={tituloId}
      className="flex min-w-0 flex-col gap-3 rounded-lg border bg-background p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <figcaption id={tituloId}>
          <span className="block text-sm font-semibold">Avance semanal</span>
          <span className="block text-xs text-muted-foreground">
            Programado acumulado frente a ejecutado acumulado, por semana del mes
          </span>
        </figcaption>
        <ul className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
          {SERIES.map((serie) => (
            <li key={serie.clave} className="flex items-center gap-1.5">
              <span aria-hidden="true" className={cn('size-2.5 rounded-sm', serie.muestra)} />
              {serie.nombre}
            </li>
          ))}
        </ul>
      </div>
      <svg viewBox={`0 0 ${ANCHO} ${ALTO}`} className="block h-auto w-full" aria-hidden="true">
        <line
          x1={MARGEN.izquierda}
          x2={ANCHO - MARGEN.derecha}
          y1={y(0)}
          y2={y(0)}
          className="stroke-border"
        />
        {semanas.map((semana, indice) => {
          const centro = MARGEN.izquierda + anchoGrupo * indice + anchoGrupo / 2;
          return (
            <g key={semana.numero}>
              {SERIES.map((serie, i) => {
                const valor = semana[serie.clave];
                const x = centro - anchoBarra - 2 + i * (anchoBarra + 4);
                if (valor === null) {
                  return (
                    <text
                      key={serie.clave}
                      x={x + anchoBarra / 2}
                      y={y(0) - 4}
                      textAnchor="middle"
                      className="fill-muted-foreground text-[10px]"
                    >
                      —
                    </text>
                  );
                }
                return (
                  <g key={serie.clave}>
                    <rect
                      x={x}
                      y={y(valor)}
                      width={anchoBarra}
                      height={Math.max(0, y(0) - y(valor))}
                      rx={2}
                      className={serie.clase}
                    />
                    <text
                      x={x + anchoBarra / 2}
                      y={y(valor) - 4}
                      textAnchor="middle"
                      className="cifras fill-foreground text-[10px]"
                    >
                      {valor}
                    </text>
                  </g>
                );
              })}
              <text
                x={centro}
                y={ALTO - MARGEN.abajo + 14}
                textAnchor="middle"
                className="fill-foreground text-[11px] font-medium"
              >
                Sem. {semana.numero}
              </text>
              <text
                x={centro}
                y={ALTO - MARGEN.abajo + 27}
                textAnchor="middle"
                className="cifras fill-muted-foreground text-[10px]"
              >
                {textoSemana(semana)}
              </text>
            </g>
          );
        })}
      </svg>
      <div className="sr-only">
        <table>
          <caption>Avance semanal del mes: programado acumulado y ejecutado acumulado.</caption>
          <thead>
            <tr>
              <th scope="col">Semana</th>
              <th scope="col">Programado acumulado</th>
              <th scope="col">Ejecutado acumulado</th>
            </tr>
          </thead>
          <tbody>
            {semanas.map((semana) => (
              <tr key={semana.numero}>
                <th scope="row">
                  Semana {semana.numero}, {textoSemana(semana)}
                </th>
                <td>{semana.programadoAcumulado}</td>
                <td>{semana.ejecutadoAcumulado ?? 'Aún no empieza'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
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
              className="sticky left-0 border-b bg-card py-2 pr-3 text-left text-xs font-medium text-muted-foreground"
            >
              Indicador
            </th>
            {columnas.map((columna) => (
              <th
                key={columna.clave}
                scope="col"
                className={cn(
                  'border-b px-2 py-2 text-right text-xs font-semibold whitespace-nowrap',
                  columna.clave === 'total' && 'bg-muted/60',
                )}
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
                className="sticky left-0 border-b bg-card py-2 pr-3 text-left font-normal"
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

interface Abierta {
  indicador: IndicadorCumplimiento;
  ayuda: string | undefined;
}

function ListaCumplimiento({
  abierta,
  filtro,
  descripcion,
  onCerrar,
}: {
  abierta: Abierta | null;
  filtro: FiltroTablero;
  descripcion: string;
  onCerrar: () => void;
}) {
  const indicador = abierta?.indicador ?? null;
  const lista = useListaCumplimiento(indicador, filtro);
  const tablaId = useId();
  const datos = lista.data;
  const titulo = indicador ? TITULO_LISTA[indicador] : 'Servicios';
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
              className="relative min-h-0 overflow-auto overscroll-contain rounded-md border focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              <table className="w-full border-separate border-spacing-0 text-sm">
                <caption id={tablaId} className="sr-only">
                  {titulo}: {descripcion}
                </caption>
                <thead className="sticky top-0 z-10 bg-muted text-xs text-muted-foreground">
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
  const [abierta, setAbierta] = useState<Abierta | null>(null);
  const datos = cumplimiento.data;
  const descripcion = datos
    ? `${nombreMes(datos.mes)} · ${textoLote}${filtro.mes ? '' : ' · mes actual'}`
    : textoLote;

  return (
    <section
      aria-labelledby={tituloId}
      className="flex flex-col gap-4 rounded-lg border bg-card p-4 text-card-foreground"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 id={tituloId} className="text-sm font-semibold">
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
          <div className="grid gap-4 lg:grid-cols-2">
            <AvanceSemanal semanas={datos.semanas} />
            <CausasDelMes cumplimiento={datos} />
          </div>
          {datos.porBase.length > 1 ? <CumplimientoPorBase cumplimiento={datos} /> : null}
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
