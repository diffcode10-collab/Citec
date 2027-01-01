import type { EstadoDelMes } from '@citec/shared';
import { ChevronRightIcon } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { Skeleton } from '@/components/ui/skeleton';
import { mensajeDeError } from '@/lib/api';
import {
  useCumplimiento,
  type Cumplimiento,
  type FiltroTablero,
  type IndicadorCumplimiento,
  type SegmentoCumplimiento,
} from '@/lib/datos';
import { formatearPorcentaje } from '@/lib/formato';
import { cn } from '@/lib/utils';
import { ListaCumplimiento, type ListaAbierta } from './inicio-cumplimiento';
import { CurvaS } from './inicio-curva-s';
import { nombreMes } from './inicio-produccion';

/**
 * «Gestión del mes» (REQ-109): los seis gráficos del Dashboard del Planificador de CITEC, en su
 * mismo orden, con los datos del sistema. Son barras de HTML y una dona en SVG: cada barra es un
 * botón con su valor, que abre la lista de los servicios que cuenta. Los colores son los de estado
 * de docs/12 (Programado azul, Ejecutado verde).
 */

const formatoNumero = new Intl.NumberFormat('es-PE');

/** Abre la lista de una parte de un gráfico. `baseId` limita a la base de esa barra. */
type Abrir = (
  lista: IndicadorCumplimiento,
  segmento: { nombre: string; baseId?: number } & SegmentoCumplimiento,
) => void;

const SERIES = {
  programados: {
    nombre: 'Programados',
    singular: 'programado',
    color: 'bg-estado-programado',
    lista: 'PROGRAMADOS',
  },
  ejecutados: {
    nombre: 'Ejecutados',
    singular: 'ejecutado',
    color: 'bg-estado-ejecutado',
    lista: 'EJECUTADOS',
  },
  pendientes: {
    nombre: 'Pendientes',
    singular: 'pendiente',
    color: 'bg-(--neutral-400)',
    lista: 'PENDIENTES',
  },
} as const satisfies Record<
  string,
  { nombre: string; singular: string; color: string; lista: IndicadorCumplimiento }
>;
type Serie = keyof typeof SERIES;

const PLAN_Y_EJECUTADO: readonly Serie[] = ['programados', 'ejecutados'];
const CON_PENDIENTES: readonly Serie[] = ['programados', 'ejecutados', 'pendientes'];

interface Grupo {
  clave: string;
  rotulo: string;
  /** Segunda línea del rótulo (la base de una cuadrilla, los días de una semana). */
  detalle?: string;
  /** Cumplimiento sobre las barras; `null` sin programados. */
  cumplimiento?: number | null;
  valores: Partial<Record<Serie, number>>;
  segmento: { nombre: string; baseId?: number } & SegmentoCumplimiento;
}

function Grafico({
  titulo,
  nota,
  series,
  children,
}: {
  titulo: string;
  nota: string;
  series?: readonly Serie[];
  children: ReactNode;
}) {
  const tituloId = useId();
  return (
    <figure
      aria-labelledby={tituloId}
      className="flex min-w-0 flex-col gap-3 rounded-lg border bg-background p-4"
    >
      <figcaption>
        <span id={tituloId} className="block text-sm font-semibold">
          {titulo}
        </span>
        <span className="block text-xs text-muted-foreground">{nota}</span>
      </figcaption>
      {series ? (
        <ul
          aria-label="Leyenda"
          className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground"
        >
          {series.map((serie) => (
            <li key={serie} className="flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className={cn('size-2.5 rounded-[2px]', SERIES[serie].color)}
              />
              {SERIES[serie].nombre}
            </li>
          ))}
        </ul>
      ) : null}
      {children}
    </figure>
  );
}

/** «Norte: 15 programados», el nombre accesible de una barra. */
const nombreDeBarra = (grupo: Grupo, serie: Serie, valor: number) =>
  `${grupo.segmento.nombre}: ${formatoNumero.format(valor)} ${SERIES[serie].singular}${valor === 1 ? '' : 's'}`;

const CLASE_BARRA =
  'rounded-sm outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring';

/** Barras verticales agrupadas. Si no entran, se desplazan dentro del gráfico. */
function BarrasVerticales({
  titulo,
  grupos,
  series,
  onAbrir,
}: {
  titulo: string;
  grupos: Grupo[];
  series: readonly Serie[];
  onAbrir: Abrir;
}) {
  const max = Math.max(1, ...grupos.flatMap((g) => series.map((s) => g.valores[s] ?? 0)));
  const conCumplimiento = grupos.some((g) => g.cumplimiento !== undefined);
  return (
    <div
      role="region"
      aria-label={`${titulo}: barras`}
      tabIndex={0}
      className="relative flex flex-1 flex-col overflow-x-auto rounded-sm pb-1 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
    >
      <ul className="flex min-w-fit flex-1">
        {grupos.map((grupo) => (
          <li key={grupo.clave} className="flex min-w-fit flex-1 flex-col items-stretch">
            {conCumplimiento ? (
              <span className="cifras pb-1 text-center text-xs font-medium tabular-nums">
                <span className="sr-only">Cumplimiento: </span>
                {formatearPorcentaje(grupo.cumplimiento)}
              </span>
            ) : null}
            <div className="flex min-h-44 flex-1 items-stretch justify-center border-b px-1 sm:px-2">
              {series.map((serie) => {
                const valor = grupo.valores[serie] ?? 0;
                const contenido = (
                  <>
                    {/* El espacio y la barra se reparten el alto en proporción al máximo. */}
                    <span aria-hidden="true" style={{ flex: `${max - valor} 0 0px` }} />
                    <span
                      className={cn(
                        'cifras text-xs leading-5 tabular-nums',
                        valor === 0 ? 'text-muted-foreground' : 'font-medium',
                      )}
                    >
                      {formatoNumero.format(valor)}
                    </span>
                    {valor > 0 ? (
                      <span
                        aria-hidden="true"
                        className={cn('w-full max-w-7 rounded-t-[3px]', SERIES[serie].color)}
                        style={{ flex: `${valor} 0 0px` }}
                      />
                    ) : null}
                  </>
                );
                const clase = 'flex min-w-6 max-w-10 flex-1 flex-col items-center px-px';
                return valor === 0 ? (
                  <span key={serie} className={clase}>
                    <span className="sr-only">{SERIES[serie].nombre}: </span>
                    {contenido}
                  </span>
                ) : (
                  <button
                    key={serie}
                    type="button"
                    aria-haspopup="dialog"
                    aria-label={nombreDeBarra(grupo, serie, valor)}
                    onClick={() => onAbrir(SERIES[serie].lista, grupo.segmento)}
                    className={cn(clase, CLASE_BARRA)}
                  >
                    {contenido}
                  </button>
                );
              })}
            </div>
            <span className="px-1 pt-1.5 text-center text-xs leading-tight">
              <span className="block font-medium">{grupo.rotulo}</span>
              {grupo.detalle ? (
                <span className="block whitespace-nowrap text-muted-foreground">
                  {grupo.detalle}
                </span>
              ) : null}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Barras horizontales, para nombres largos (actividades). */
function BarrasHorizontales({
  grupos,
  series,
  onAbrir,
}: {
  grupos: Grupo[];
  series: readonly Serie[];
  onAbrir: Abrir;
}) {
  const max = Math.max(1, ...grupos.flatMap((g) => series.map((s) => g.valores[s] ?? 0)));
  return (
    <ul className="flex flex-col divide-y">
      {grupos.map((grupo) => {
        const vacio = series.every((s) => !grupo.valores[s]);
        return (
          <li
            key={grupo.clave}
            className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] items-center gap-3 py-1"
          >
            <span className="text-sm leading-snug">{grupo.rotulo}</span>
            {vacio ? (
              <span className="text-xs text-muted-foreground">Sin servicios en el mes</span>
            ) : (
              <div className="flex flex-col">
                {series.map((serie) => {
                  const valor = grupo.valores[serie] ?? 0;
                  const contenido = (
                    <>
                      {valor > 0 ? (
                        <span
                          aria-hidden="true"
                          className={cn('h-3 rounded-r-[3px]', SERIES[serie].color)}
                          style={{ inlineSize: `calc((100% - 2.5rem) * ${valor / max})` }}
                        />
                      ) : null}
                      <span
                        className={cn(
                          'cifras text-xs tabular-nums',
                          valor === 0 ? 'text-muted-foreground' : 'font-medium',
                        )}
                      >
                        {formatoNumero.format(valor)}
                      </span>
                    </>
                  );
                  const clase = 'flex h-6 w-full items-center gap-1.5 text-left';
                  return valor === 0 ? (
                    <span key={serie} className={clase}>
                      <span className="sr-only">{SERIES[serie].nombre}: </span>
                      {contenido}
                    </span>
                  ) : (
                    <button
                      key={serie}
                      type="button"
                      aria-haspopup="dialog"
                      aria-label={nombreDeBarra(grupo, serie, valor)}
                      onClick={() => onAbrir(SERIES[serie].lista, grupo.segmento)}
                      className={cn(clase, CLASE_BARRA)}
                    >
                      {contenido}
                    </button>
                  );
                })}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

// ───────────── Dona de estados ─────────────

const ESTADOS: Record<EstadoDelMes, { nombre: string; trazo: string; muestra: string }> = {
  EJECUTADO: {
    nombre: 'Ejecutado',
    trazo: 'stroke-estado-ejecutado',
    muestra: 'bg-estado-ejecutado',
  },
  EJECUTADO_OTRO_MES: {
    nombre: 'Ejecutado en otro mes',
    trazo: 'stroke-estado-ejecutado/45',
    muestra: 'bg-estado-ejecutado/45',
  },
  PROGRAMADO: {
    nombre: 'Programado',
    trazo: 'stroke-estado-programado',
    muestra: 'bg-estado-programado',
  },
  PENDIENTE: {
    nombre: 'Pendiente',
    trazo: 'stroke-estado-pendiente',
    muestra: 'bg-estado-pendiente',
  },
  REPROGRAMADO: {
    nombre: 'Reprogramado',
    trazo: 'stroke-estado-reprogramado',
    muestra: 'bg-estado-reprogramado',
  },
  OBSERVADO: {
    nombre: 'Observado',
    trazo: 'stroke-estado-observado',
    muestra: 'bg-estado-observado',
  },
  CANCELADO: {
    nombre: 'Cancelado',
    trazo: 'stroke-estado-cancelado',
    muestra: 'bg-estado-cancelado',
  },
};

/** Separación entre tramos, en % de la circunferencia. */
const SEPARACION = 0.7;

function DonaDeEstados({
  estados,
  onAbrir,
}: {
  estados: Cumplimiento['graficos']['estados'];
  onAbrir: Abrir;
}) {
  const total = estados.reduce((suma, e) => suma + e.cantidad, 0);
  // Estos dos solo aparecen cuando hay alguno. Un pendiente casi nunca tiene fecha en el mes: al
  // programarlo pasa a «Programado»; los que esperan fecha van en `SinProgramar`.
  const filas = estados.filter(
    (e) => e.cantidad > 0 || (e.estado !== 'EJECUTADO_OTRO_MES' && e.estado !== 'PENDIENTE'),
  );
  const conDatos = filas.filter((e) => e.cantidad > 0);
  const tramos = conDatos.map((e, indice) => {
    const antes = conDatos.slice(0, indice).reduce((suma, x) => suma + x.cantidad, 0);
    return { ...e, inicio: (antes / total) * 100, largo: (e.cantidad / total) * 100 };
  });
  return (
    <div className="my-auto flex flex-wrap items-center justify-center gap-x-8 gap-y-4">
      <svg viewBox="0 0 120 120" className="size-44 shrink-0" aria-hidden="true">
        <g transform="rotate(-90 60 60)">
          {tramos.map((tramo) => (
            <circle
              key={tramo.estado}
              cx={60}
              cy={60}
              r={47}
              fill="none"
              strokeWidth={18}
              pathLength={100}
              strokeDasharray={`${
                tramos.length > 1 ? Math.max(0.5, tramo.largo - SEPARACION) : 100
              } 100`}
              strokeDashoffset={-tramo.inicio}
              className={ESTADOS[tramo.estado].trazo}
            />
          ))}
        </g>
        <text
          x={60}
          y={62}
          textAnchor="middle"
          className="cifras fill-foreground text-[22px] font-semibold"
        >
          {formatoNumero.format(total)}
        </text>
        <text x={60} y={75} textAnchor="middle" className="fill-muted-foreground text-[9px]">
          {total === 1 ? 'servicio' : 'servicios'}
        </text>
      </svg>
      <ul className="flex w-full max-w-72 min-w-56 flex-1 flex-col">
        {filas.map(({ estado, cantidad }) => {
          const { nombre, muestra } = ESTADOS[estado];
          const contenido = (
            <>
              <span aria-hidden="true" className={cn('size-2.5 shrink-0 rounded-[2px]', muestra)} />
              <span className="min-w-0 flex-1">{nombre}</span>
              <span className="cifras w-8 text-right font-medium tabular-nums">
                {formatoNumero.format(cantidad)}
              </span>
              <span className="cifras w-14 text-right tabular-nums">
                {formatearPorcentaje((cantidad / total) * 100)}
              </span>
            </>
          );
          const clase = 'flex min-h-7 w-full items-center gap-2 px-1.5 text-left text-sm';
          return (
            <li key={estado}>
              {cantidad === 0 ? (
                <span className={cn(clase, 'text-muted-foreground')}>{contenido}</span>
              ) : (
                <button
                  type="button"
                  aria-haspopup="dialog"
                  onClick={() => onAbrir('DEL_MES', { nombre, estadoMes: estado })}
                  className={cn(clase, CLASE_BARRA)}
                >
                  {contenido}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Pendientes que esperan fecha: fuera de los gráficos, porque no son de ningún mes. */
function SinProgramar({
  sinProgramar: { total, vencidos },
  onAbrir,
}: {
  sinProgramar: Cumplimiento['graficos']['sinProgramar'];
  onAbrir: () => void;
}) {
  if (total === 0) {
    return (
      <p className="border-t pt-3 text-sm text-muted-foreground">
        No hay servicios pendientes de programar.
      </p>
    );
  }
  return (
    <div className="border-t pt-2">
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={onAbrir}
        className={cn('flex w-full items-center gap-2 px-1.5 py-1 text-left text-sm', CLASE_BARRA)}
      >
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap gap-x-2">
            <span className="font-medium">Sin programar:</span>
            <span className="cifras tabular-nums">
              {formatoNumero.format(total)} {total === 1 ? 'servicio' : 'servicios'}
            </span>
            {vencidos > 0 ? (
              <span className="cifras font-medium text-alerta-vencido tabular-nums">
                {formatoNumero.format(vencidos)} {vencidos === 1 ? 'vencido' : 'vencidos'}
              </span>
            ) : null}
          </span>
          <span className="block text-xs text-muted-foreground">
            Pendientes sin fecha, hoy y de cualquier mes. Entran a los gráficos al programarlos.
          </span>
        </span>
        <ChevronRightIcon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
      </button>
    </div>
  );
}

// ───────────── Datos de cada gráfico ─────────────

const diaDelMes = (fecha: string) => String(Number(fecha.slice(8, 10)));

/** «2 al 8» o «30», los días de la semana dentro del mes. */
const diasDeSemana = (desde: string, hasta: string) =>
  desde === hasta ? diaDelMes(desde) : `${diaDelMes(desde)} al ${diaDelMes(hasta)}`;

const NOMBRE_SIN_CODIGO = { ARMADA: 'Cuadrilla armada', SIN_ASIGNAR: 'Por asignar' } as const;

function gruposDe(datos: Cumplimiento) {
  const { semanas, actividades, cuadrillas } = datos.graficos;
  const bases: Grupo[] = datos.porBase.map((fila) => ({
    clave: String(fila.base.id),
    rotulo: fila.base.nombre,
    valores: fila,
    segmento: { nombre: fila.base.nombre, baseId: fila.base.id },
  }));
  const porSemana: Grupo[] = semanas.map((semana) => ({
    clave: semana.desde,
    rotulo: `S${semana.numero}`,
    detalle: diasDeSemana(semana.desde, semana.hasta),
    cumplimiento: semana.cumplimiento,
    valores: semana,
    segmento: { nombre: `Semana ${semana.numero}`, semana: semana.desde },
  }));
  const porActividad: Grupo[] = actividades.map((actividad) => ({
    clave: String(actividad.id),
    rotulo: actividad.nombre,
    valores: actividad,
    segmento: { nombre: actividad.nombre, actividadId: actividad.id },
  }));
  const variasBases = datos.porBase.length > 1;
  const porCuadrilla: Grupo[] = cuadrillas.map((c) => {
    const rotulo =
      c.clave === 'ARMADA' || c.clave === 'SIN_ASIGNAR'
        ? NOMBRE_SIN_CODIGO[c.clave]
        : (c.codigo ?? c.clave);
    const detalle = variasBases ? c.base?.nombre : undefined;
    return {
      clave: c.clave,
      rotulo,
      detalle,
      valores: c,
      segmento: { nombre: detalle ? `${detalle} ${rotulo}` : rotulo, cuadrilla: c.clave },
    };
  });
  return { bases, porSemana, porActividad, porCuadrilla };
}

export function GestionDelMes({
  filtro,
  textoLote,
}: {
  filtro: FiltroTablero;
  /** «Todos los lotes» o «Lote …». */
  textoLote: string;
}) {
  const tituloId = useId();
  const cumplimiento = useCumplimiento(filtro);
  const [abierta, setAbierta] = useState<(ListaAbierta & { baseId?: number }) | null>(null);
  const datos = cumplimiento.data;
  const abrir: Abrir = (indicador, { nombre, baseId, ...segmento }) =>
    setAbierta({ indicador, ayuda: undefined, segmento, baseId, nombre });
  const grupos = datos ? gruposDe(datos) : null;
  const delMes = datos ? datos.graficos.estados.reduce((suma, e) => suma + e.cantidad, 0) : 0;
  const mes = datos ? nombreMes(datos.mes) : '';
  const sinProgramar = datos ? (
    <SinProgramar
      sinProgramar={datos.graficos.sinProgramar}
      onAbrir={() => setAbierta({ indicador: 'SIN_PROGRAMAR', ayuda: undefined })}
    />
  ) : null;
  const curva = datos ? <CurvaS curva={datos.curva} mes={datos.mes} hoy={datos.fecha} /> : null;

  return (
    <section
      aria-labelledby={tituloId}
      className="flex flex-col gap-4 sombra-tarjeta rounded-lg border bg-card p-4 text-card-foreground"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 id={tituloId} className="text-base font-semibold">
          Gestión del mes{datos ? `: ${mes.toLowerCase()}` : ''}
        </h2>
        <p className="text-xs text-muted-foreground">
          {textoLote} · haz clic en una barra para ver sus servicios
          {filtro.mes ? '' : ' (mes actual; elige otro arriba)'}
        </p>
      </div>
      {cumplimiento.isError ? (
        <p role="alert" className="rounded-md bg-error-fondo px-4 py-3 text-sm text-error">
          {mensajeDeError(cumplimiento.error)}
        </p>
      ) : cumplimiento.isLoading || !datos || !grupos ? (
        <div className="grid gap-4 lg:grid-cols-2" aria-busy="true">
          <Skeleton className="h-64 w-full" />
          <Skeleton className="h-64 w-full" />
        </div>
      ) : delMes === 0 ? (
        <>
          <p className="text-sm text-muted-foreground">
            Aún no hay servicios programados en {mes.toLowerCase()} con este filtro. Los gráficos se
            llenan al programar servicios.
          </p>
          {sinProgramar}
          {datos.curva.meses.some((m) => m.programadoAcumulado > 0) ? curva : null}
        </>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          <Grafico
            titulo="Programados y ejecutados por base"
            nota="Servicios del mes en cada base"
            series={CON_PENDIENTES}
          >
            <BarrasVerticales
              titulo="Por base"
              grupos={grupos.bases}
              series={CON_PENDIENTES}
              onAbrir={abrir}
            />
          </Grafico>
          <Grafico
            titulo="Estado de los servicios del mes"
            nota="Los programados en el mes, también los cancelados"
          >
            <DonaDeEstados estados={datos.graficos.estados} onAbrir={abrir} />
            {sinProgramar}
          </Grafico>
          <Grafico
            titulo="Avance semanal"
            nota="Lo programado en cada semana, cuánto se ejecutó y su % de cumplimiento"
            series={PLAN_Y_EJECUTADO}
          >
            <BarrasVerticales
              titulo="Por semana"
              grupos={grupos.porSemana}
              series={PLAN_Y_EJECUTADO}
              onAbrir={abrir}
            />
          </Grafico>
          {curva}
          <Grafico
            titulo="Servicios por actividad"
            nota="De más a menos programados"
            series={PLAN_Y_EJECUTADO}
          >
            <BarrasHorizontales
              grupos={grupos.porActividad}
              series={PLAN_Y_EJECUTADO}
              onAbrir={abrir}
            />
          </Grafico>
          <Grafico
            titulo="Servicios por cuadrilla"
            nota="Un servicio con dos cuadrillas en el mes cuenta en ambas"
            series={PLAN_Y_EJECUTADO}
          >
            {grupos.porCuadrilla.length > 0 ? (
              <BarrasVerticales
                titulo="Por cuadrilla"
                grupos={grupos.porCuadrilla}
                series={PLAN_Y_EJECUTADO}
                onAbrir={abrir}
              />
            ) : (
              <p className="text-sm text-muted-foreground">
                Los servicios del mes están cancelados: ninguna cuadrilla los tiene.
              </p>
            )}
          </Grafico>
        </div>
      )}
      <ListaCumplimiento
        abierta={abierta}
        filtro={abierta?.baseId ? { ...filtro, baseId: abierta.baseId } : filtro}
        descripcion={
          abierta?.indicador === 'SIN_PROGRAMAR'
            ? `A hoy, de cualquier mes · ${textoLote}`
            : `${mes} · ${textoLote}`
        }
        onCerrar={() => setAbierta(null)}
      />
    </section>
  );
}
