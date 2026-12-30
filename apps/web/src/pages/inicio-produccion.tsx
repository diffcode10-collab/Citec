import { diferenciaFueraDeTolerancia } from '@citec/shared';
import { TriangleAlertIcon } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import type { PuntoTendencia, ResumenProduccion, Tablero } from '@/lib/datos';
import { formatearDinero, formatearMonto } from '@/lib/formato';
import { cn } from '@/lib/utils';

/**
 * Producción del panel de inicio (REQ-044 a REQ-046): indicadores, comparativa por base y
 * tendencia de cotizado frente a valorizado («cotizado» es el monto de la prevalorización). Los montos llegan calculados del servidor
 * (USD sin IGV).
 */

const fmtMes = new Intl.DateTimeFormat('es-PE', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});
const fmtMesCorto = new Intl.DateTimeFormat('es-PE', { month: 'short', timeZone: 'UTC' });

const aFechaMes = (mes: string) => new Date(`${mes}-01T00:00:00Z`);

/** «2026-11» → «Noviembre de 2026». */
export function nombreMes(mes: string): string {
  const texto = fmtMes.format(aFechaMes(mes));
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

/** «2026-11» → «nov.» (eje del gráfico). */
function mesCorto(mes: string): string {
  return fmtMesCorto.format(aFechaMes(mes));
}

/** Diferencia con signo y símbolo de porcentaje («+10.00 %»). */
function textoDiferencia(diferencia: string | null): string {
  if (diferencia === null) return '—';
  const signo = diferencia.startsWith('-') ? '' : '+';
  return `${signo}${diferencia} %`;
}

// ───────────── Indicadores de producción (REQ-044) ─────────────

interface DefinicionIndicador {
  clave: 'actasCargadas' | 'prevalorizado' | 'ejecutado' | 'valorizado';
  titulo: string;
  /** Qué cuenta y qué monto suma, en palabras del negocio. */
  ayuda: string;
  /** Color de la etapa: el mismo en la barra superior y en el avance (REQ-095). */
  color: string;
}

/**
 * Las cuatro etapas por las que pasa un acta, en orden. El color identifica la etapa (el azul y
 * el ámbar son los de la tendencia de cotizado frente a valorizado); los textos van siempre en
 * los colores de texto.
 */
const INDICADORES: DefinicionIndicador[] = [
  {
    clave: 'actasCargadas',
    titulo: 'Servicios asignados',
    ayuda: 'Importados desde Solgas',
    color: 'var(--estado-cancelado)',
  },
  {
    clave: 'prevalorizado',
    titulo: 'Cotizado',
    ayuda: 'Con cotización preliminar: lo estimado',
    color: '#306BB9',
  },
  {
    clave: 'ejecutado',
    titulo: 'Ejecutado',
    ayuda: 'Servicios culminados: el ingreso',
    color: 'var(--estado-ejecutado)',
  },
  {
    clave: 'valorizado',
    titulo: 'Valorizado',
    ayuda: 'Con valorización FINAL: lo real',
    color: '#C99D40',
  },
];

/**
 * Porcentaje entero de los servicios asignados que llegó a una etapa. Solo para dibujar el avance:
 * `null` si no hay actas o si la etapa tiene más servicios que actas (servicios registrados a
 * mano), porque ahí la comparación no dice nada.
 */
function avanceSobreActas(cantidad: number, actas: number): number | null {
  if (actas <= 0 || cantidad > actas) return null;
  return Math.round((cantidad * 100) / actas);
}

/**
 * Los cuatro indicadores del filtro elegido, en cantidad y en USD sin IGV, como etapas del acta:
 * cada tarjeta muestra cuánto de lo cargado llegó a esa etapa. Los montos llegan calculados del
 * servidor.
 */
export function IndicadoresProduccion({
  total,
  periodo,
  tolerancia,
}: {
  total: ResumenProduccion;
  /** Texto del filtro, p. ej. «L-20261128-01 · Todos los meses». */
  periodo: string;
  /** Tolerancia (%) de la diferencia entre valorizado y cotizado (Parámetros). */
  tolerancia?: string;
}) {
  const tituloId = useId();
  const actas = total.actasCargadas.cantidad;
  const fuera =
    tolerancia !== undefined && diferenciaFueraDeTolerancia(total.diferenciaPorcentaje, tolerancia);
  return (
    <section
      aria-labelledby={tituloId}
      className="flex flex-col gap-3 rounded-lg border bg-card p-4 text-card-foreground"
    >
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div>
          <h2 id={tituloId} className="text-sm font-semibold">
            Indicadores de producción
          </h2>
          <p className="text-xs text-muted-foreground">{periodo} · montos en USD sin IGV</p>
        </div>
        {total.diferenciaPorcentaje !== null ? (
          <p
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs',
              fuera ? 'bg-advertencia-fondo text-advertencia' : 'bg-muted text-muted-foreground',
            )}
          >
            {fuera ? <TriangleAlertIcon aria-hidden="true" className="size-3.5" /> : null}
            Valorizado frente a cotizado
            <span className="cifras text-sm font-semibold text-foreground tabular-nums">
              {textoDiferencia(total.diferenciaPorcentaje)}
            </span>
            {fuera ? (
              <span className="sr-only">, fuera de la tolerancia de {tolerancia} %</span>
            ) : null}
          </p>
        ) : null}
      </div>
      <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {INDICADORES.map((indicador) => {
          const valor = total[indicador.clave];
          const avance =
            indicador.clave === 'actasCargadas' ? null : avanceSobreActas(valor.cantidad, actas);
          return (
            <div
              key={indicador.clave}
              data-indicador={indicador.clave}
              className="relative flex flex-col gap-2 overflow-hidden rounded-md border bg-background px-3 pt-4 pb-3"
            >
              <span
                aria-hidden="true"
                className="absolute inset-x-0 top-0 h-1"
                style={{ backgroundColor: indicador.color }}
              />
              <dt>
                <span className="block text-sm font-semibold">{indicador.titulo}</span>
                <span className="block text-xs text-muted-foreground">{indicador.ayuda}</span>
              </dt>
              <dd className="flex items-baseline gap-1.5">
                <span className="cifras text-3xl leading-none font-semibold tabular-nums">
                  {valor.cantidad}
                </span>
                <span className="text-xs text-muted-foreground">
                  {valor.cantidad === 1 ? 'servicio' : 'servicios'}
                </span>
              </dd>
              <dd className="cifras text-base font-medium tabular-nums">
                {formatearDinero(valor.montoUsd, 'USD')}
              </dd>
              {avance !== null ? (
                <dd className="mt-auto flex flex-col gap-1">
                  <span
                    aria-hidden="true"
                    className="block h-1.5 overflow-hidden rounded-full bg-muted"
                  >
                    <span
                      className="block h-full rounded-full"
                      style={{ width: `${avance}%`, backgroundColor: indicador.color }}
                    />
                  </span>
                  <span className="text-xs text-muted-foreground">
                    <span className="cifras font-medium text-foreground tabular-nums">
                      {avance} %
                    </span>{' '}
                    de los servicios asignados
                  </span>
                </dd>
              ) : null}
            </div>
          );
        })}
      </dl>
    </section>
  );
}

// ───────────── Comparativa por base (REQ-045) ─────────────

interface FilaIndicador {
  titulo: string;
  ayuda?: string;
  /** Cantidad de servicios, o `null` si la fila es solo un porcentaje. */
  cantidad?: (r: ResumenProduccion) => number;
  /** Texto principal (diferencia) o monto debajo de la cantidad. */
  monto?: (r: ResumenProduccion) => string;
  diferencia?: boolean;
}

const FILAS: FilaIndicador[] = [
  {
    titulo: 'Servicios asignados',
    ayuda: 'Importados desde Solgas',
    cantidad: (r) => r.actasCargadas.cantidad,
    monto: (r) => formatearMonto(r.actasCargadas.montoUsd),
  },
  {
    titulo: 'Cotizado',
    ayuda: 'Monto preliminar',
    cantidad: (r) => r.prevalorizado.cantidad,
    monto: (r) => formatearMonto(r.prevalorizado.montoUsd),
  },
  {
    titulo: 'Ejecutados',
    ayuda: 'Cantidad e ingreso',
    cantidad: (r) => r.ejecutado.cantidad,
    monto: (r) => formatearMonto(r.ejecutado.montoUsd),
  },
  {
    titulo: 'Valorizado',
    ayuda: 'Monto final',
    cantidad: (r) => r.valorizado.cantidad,
    monto: (r) => formatearMonto(r.valorizado.montoUsd),
  },
  {
    titulo: 'Diferencia',
    ayuda: 'Valorizado frente a cotizado',
    monto: (r) => textoDiferencia(r.diferenciaPorcentaje),
    diferencia: true,
  },
];

export function ProduccionPorBase({
  produccion,
  tolerancia,
  periodo,
}: {
  produccion: Tablero['produccion'];
  tolerancia: string;
  /** Texto del filtro, p. ej. «L-20261128-01 · Noviembre de 2026». */
  periodo: string;
}) {
  const tituloId = useId();
  const columnas: Array<{ clave: string; nombre: string; resumen: ResumenProduccion }> =
    produccion.porBase.map((fila) => ({
      clave: String(fila.base.id),
      nombre: fila.base.nombre,
      resumen: fila,
    }));
  if (columnas.length > 1) {
    columnas.push({ clave: 'total', nombre: 'Total', resumen: produccion.total });
  }

  return (
    <section
      aria-labelledby={tituloId}
      className="flex min-w-0 flex-col gap-3 rounded-lg border bg-card p-4 text-card-foreground"
    >
      <div>
        <h2 id={tituloId} className="text-sm font-semibold">
          Producción por base
        </h2>
        <p className="text-xs text-muted-foreground">
          {periodo} · cantidad de servicios y, debajo, monto en USD sin IGV
        </p>
      </div>
      {columnas.length === 0 ? (
        <p className="text-sm text-muted-foreground">No hay bases para mostrar.</p>
      ) : (
        // Contenedor con nombre y foco: con teclado también se puede desplazar en pantallas angostas.
        <div
          tabIndex={0}
          role="region"
          aria-label="Tabla de producción por base"
          className="relative overflow-x-auto rounded-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <table className="w-full border-separate border-spacing-0 text-sm">
            <caption className="sr-only">
              Producción por base: {periodo}, montos en USD sin IGV.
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
              {FILAS.map((fila) => (
                <tr key={fila.titulo}>
                  <th
                    scope="row"
                    className="sticky left-0 border-b bg-card py-2 pr-3 text-left align-top font-normal"
                  >
                    <span className="block font-medium">{fila.titulo}</span>
                    {fila.ayuda ? (
                      <span className="block text-xs text-muted-foreground">{fila.ayuda}</span>
                    ) : null}
                  </th>
                  {columnas.map((columna) => {
                    const fuera =
                      fila.diferencia &&
                      diferenciaFueraDeTolerancia(columna.resumen.diferenciaPorcentaje, tolerancia);
                    return (
                      <td
                        key={columna.clave}
                        className={cn(
                          'cifras border-b px-2 py-2 text-right align-top whitespace-nowrap tabular-nums',
                          columna.clave === 'total' && 'bg-muted/60 font-semibold',
                        )}
                      >
                        {fila.cantidad ? (
                          <>
                            <span className="block">
                              {fila.cantidad(columna.resumen)}
                              <span className="sr-only"> servicios, USD</span>
                            </span>
                            <span className="block text-xs font-normal text-muted-foreground">
                              {fila.monto?.(columna.resumen)}
                            </span>
                          </>
                        ) : (
                          <span
                            className={cn(
                              'inline-flex items-center gap-1',
                              fuera && 'font-semibold text-advertencia',
                            )}
                          >
                            {fuera ? (
                              <TriangleAlertIcon aria-hidden="true" className="size-3.5" />
                            ) : null}
                            {fila.monto?.(columna.resumen)}
                            {fuera ? (
                              <span className="sr-only">
                                , fuera de la tolerancia de {tolerancia} %
                              </span>
                            ) : null}
                          </span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-xs text-muted-foreground">
        La diferencia compara solo los servicios que ya tienen ambos montos. Se resalta cuando
        supera la tolerancia de {tolerancia} % (Parámetros).
      </p>
    </section>
  );
}

// ───────────── Tendencia: cotizado frente a valorizado ─────────────

/**
 * Colores de las dos series (azul CITEC 600 y ámbar 400 de docs/12), validados con el
 * validador de la skill dataviz: separables con daltonismo y sin daltonismo. El ámbar tiene poco
 * contraste con el fondo, por eso hay leyenda, detalle al pasar el cursor y tabla accesible.
 */
const SERIES = [
  { clave: 'prevalorizadoUsd', nombre: 'Cotizado', color: '#306BB9' },
  { clave: 'valorizadoUsd', nombre: 'Valorizado', color: '#C99D40' },
] as const;

const ANCHO = 560;
const ALTO = 220;
const MARGEN = { arriba: 12, derecha: 8, abajo: 26, izquierda: 52 };
const fmtEje = new Intl.NumberFormat('es-PE', { notation: 'compact', maximumFractionDigits: 1 });

/** Máximo «redondo» del eje (1, 2, 2.5 o 5 por potencia de 10) para 4 divisiones limpias. */
function maximoRedondo(valor: number): number {
  if (valor <= 0) return 100;
  const potencia = 10 ** Math.floor(Math.log10(valor / 4));
  for (const paso of [1, 2, 2.5, 5, 10]) {
    if (paso * potencia * 4 >= valor) return paso * potencia * 4;
  }
  return valor;
}

export function TendenciaValorizacion({ tendencia }: { tendencia: PuntoTendencia[] }) {
  const tituloId = useId();
  const [activo, setActivo] = useState<number | null>(null);

  // Solo para dibujar: la geometría usa números; las cifras que se leen salen del texto decimal.
  const maximo = useMemo(
    () =>
      maximoRedondo(
        Math.max(
          0,
          ...tendencia.flatMap((p) => [Number(p.prevalorizadoUsd), Number(p.valorizadoUsd)]),
        ),
      ),
    [tendencia],
  );
  const altoPlot = ALTO - MARGEN.arriba - MARGEN.abajo;
  const anchoPlot = ANCHO - MARGEN.izquierda - MARGEN.derecha;
  const anchoGrupo = anchoPlot / Math.max(tendencia.length, 1);
  const anchoBarra = Math.min(22, (anchoGrupo - 16) / 2);
  const y = (valor: number) => MARGEN.arriba + altoPlot - (valor / maximo) * altoPlot;
  const marcas = [0, 0.25, 0.5, 0.75, 1].map((f) => f * maximo);
  const sinDatos = tendencia.every(
    (p) => Number(p.prevalorizadoUsd) === 0 && Number(p.valorizadoUsd) === 0,
  );
  const puntoActivo = activo === null ? null : tendencia[activo];

  return (
    <figure
      aria-labelledby={tituloId}
      className="flex min-w-0 flex-col gap-3 rounded-lg border bg-card p-4 text-card-foreground"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <figcaption id={tituloId}>
          <span className="block text-sm font-semibold">Cotizado frente a valorizado</span>
          <span className="block text-xs text-muted-foreground">
            Últimos {tendencia.length} meses · USD sin IGV
          </span>
        </figcaption>
        <ul className="flex items-center gap-3 text-xs text-muted-foreground">
          {SERIES.map((serie) => (
            <li key={serie.clave} className="flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="size-2.5 rounded-sm"
                style={{ backgroundColor: serie.color }}
              />
              {serie.nombre}
            </li>
          ))}
        </ul>
      </div>

      <div className="relative">
        <svg
          viewBox={`0 0 ${ANCHO} ${ALTO}`}
          className="block h-auto w-full"
          aria-hidden="true"
          onMouseLeave={() => setActivo(null)}
        >
          {marcas.map((marca) => (
            <g key={marca}>
              <line
                x1={MARGEN.izquierda}
                x2={ANCHO - MARGEN.derecha}
                y1={y(marca)}
                y2={y(marca)}
                className={marca === 0 ? 'stroke-border' : 'stroke-border/60'}
                strokeDasharray={marca === 0 ? undefined : '2 4'}
              />
              <text
                x={MARGEN.izquierda - 6}
                y={y(marca)}
                textAnchor="end"
                dominantBaseline="middle"
                className="fill-muted-foreground text-[10px]"
              >
                {fmtEje.format(marca)}
              </text>
            </g>
          ))}
          {tendencia.map((punto, i) => {
            const centro = MARGEN.izquierda + anchoGrupo * i + anchoGrupo / 2;
            return (
              <g key={punto.mes} onMouseEnter={() => setActivo(i)}>
                {/* Zona de detección más grande que las barras. */}
                <rect
                  x={centro - anchoGrupo / 2}
                  y={MARGEN.arriba}
                  width={anchoGrupo}
                  height={altoPlot}
                  className={activo === i ? 'fill-muted/70' : 'fill-transparent'}
                />
                {SERIES.map((serie, s) => {
                  const valor = Number(punto[serie.clave]);
                  const alto = Math.max(0, y(0) - y(valor));
                  const x = centro + (s === 0 ? -anchoBarra - 1 : 1);
                  // Barra con la punta redondeada (4 px) y la base recta sobre el eje.
                  const r = Math.min(4, alto, anchoBarra / 2);
                  return alto <= 0 ? null : (
                    <path
                      key={serie.clave}
                      fill={serie.color}
                      d={`M${x},${y(0)} V${y(valor) + r} Q${x},${y(valor)} ${x + r},${y(valor)} H${x + anchoBarra - r} Q${x + anchoBarra},${y(valor)} ${x + anchoBarra},${y(valor) + r} V${y(0)} Z`}
                    />
                  );
                })}
                <text
                  x={centro}
                  y={ALTO - 8}
                  textAnchor="middle"
                  className="fill-muted-foreground text-[11px]"
                >
                  {mesCorto(punto.mes)}
                </text>
              </g>
            );
          })}
        </svg>

        {sinDatos ? (
          <p className="absolute inset-0 grid place-items-center text-sm text-muted-foreground">
            Aún no hay montos en estos meses.
          </p>
        ) : null}

        {puntoActivo && activo !== null ? (
          <div
            aria-hidden="true"
            className={cn(
              'pointer-events-none absolute top-0 z-10 w-max rounded-md border bg-popover px-2.5 py-1.5 text-xs text-popover-foreground shadow-md',
              // Centrado sobre el mes, salvo en los extremos, donde se apoya en el borde para no cortarse.
              activo > 0 && activo < tendencia.length - 1 && '-translate-x-1/2',
            )}
            style={
              activo === tendencia.length - 1
                ? { right: 0 }
                : activo === 0
                  ? { left: `${(MARGEN.izquierda / ANCHO) * 100}%` }
                  : {
                      left: `${((MARGEN.izquierda + anchoGrupo * activo + anchoGrupo / 2) / ANCHO) * 100}%`,
                    }
            }
          >
            <p className="font-medium">{nombreMes(puntoActivo.mes)}</p>
            {SERIES.map((serie) => (
              <p key={serie.clave} className="flex items-center gap-1.5">
                <span className="size-2 rounded-sm" style={{ backgroundColor: serie.color }} />
                <span className="text-muted-foreground">{serie.nombre}</span>
                <span className="cifras ml-auto pl-3 tabular-nums">
                  {formatearDinero(puntoActivo[serie.clave], 'USD')}
                </span>
              </p>
            ))}
          </div>
        ) : null}
      </div>

      {/* Representación accesible del gráfico. */}
      <div className="sr-only">
        <table>
          <caption>Cotizado y valorizado por mes, en USD sin IGV.</caption>
          <thead>
            <tr>
              <th scope="col">Mes</th>
              {SERIES.map((serie) => (
                <th key={serie.clave} scope="col">
                  {serie.nombre}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {tendencia.map((punto) => (
              <tr key={punto.mes}>
                <th scope="row">{nombreMes(punto.mes)}</th>
                {SERIES.map((serie) => (
                  <td key={serie.clave}>{formatearDinero(punto[serie.clave], 'USD')}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  );
}
