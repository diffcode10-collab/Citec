import { useId, useState } from 'react';
import type { PuntoCurva } from '@/lib/datos';
import { formatearFecha } from '@/lib/formato';
import { cn } from '@/lib/utils';

/**
 * Curva S del cumplimiento (REQ-088): programado acumulado frente a ejecutado acumulado, por día
 * del mes o por mes del año. Los colores son los de estado de docs/12 (Programado azul, Ejecutado
 * verde), validados para daltonismo; además cada serie lleva su nombre en la leyenda y su valor
 * al final de la línea. La tabla oculta da los mismos datos al lector de pantalla.
 */

const SERIES = [
  {
    clave: 'programadoAcumulado',
    nombre: 'Programado acumulado',
    corto: 'Programado',
    trazo: 'stroke-estado-programado',
    relleno: 'fill-estado-programado',
    muestra: 'bg-estado-programado',
  },
  {
    clave: 'ejecutadoAcumulado',
    nombre: 'Ejecutado acumulado',
    corto: 'Ejecutado',
    trazo: 'stroke-estado-ejecutado',
    relleno: 'fill-estado-ejecutado',
    muestra: 'bg-estado-ejecutado',
  },
] as const;

const VISTAS = [
  { clave: 'dias', nombre: 'Por día' },
  { clave: 'meses', nombre: 'Por mes' },
] as const;
type Vista = (typeof VISTAS)[number]['clave'];

const MESES_CORTOS = [
  'Ene',
  'Feb',
  'Mar',
  'Abr',
  'May',
  'Jun',
  'Jul',
  'Ago',
  'Set',
  'Oct',
  'Nov',
  'Dic',
];
const MESES = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Setiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
];

const ANCHO = 520;
const ALTO = 220;
const MARGEN = { arriba: 16, derecha: 30, abajo: 26, izquierda: 30 };

/** Nombre completo del periodo: «17/12/2026» o «Diciembre de 2026». */
function nombrePeriodo(periodo: string, vista: Vista): string {
  if (vista === 'dias') return formatearFecha(periodo);
  return `${MESES[Number(periodo.slice(5, 7)) - 1]} de ${periodo.slice(0, 4)}`;
}

/** Rótulo del eje: el día del mes o el mes abreviado. */
function rotuloEje(periodo: string, vista: Vista): string {
  return vista === 'dias'
    ? String(Number(periodo.slice(8, 10)))
    : (MESES_CORTOS[Number(periodo.slice(5, 7)) - 1] ?? '');
}

/** Tope «redondo» del eje vertical y sus marcas (0, mitad y tope). */
function escalaVertical(maximo: number): number[] {
  const paso = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000].find(
    (p) => p * 2 >= maximo,
  );
  const tope = (paso ?? Math.ceil(maximo / 2)) * 2;
  return [0, tope / 2, tope];
}

/**
 * Trazo suave que pasa por todos los puntos sin pasarse de ellos (interpolación cúbica monótona
 * de Fritsch-Carlson): un acumulado nunca baja, y la curva tampoco.
 */
export function trazoSuave(puntos: readonly { x: number; y: number }[]): string {
  const n = puntos.length;
  if (n === 0) return '';
  const p = (i: number) => puntos[i]!;
  const r = (valor: number) => Math.round(valor * 100) / 100;
  if (n === 1) return `M${r(p(0).x)},${r(p(0).y)}`;
  const pendientes: number[] = [];
  for (let i = 0; i < n - 1; i += 1) {
    pendientes.push((p(i + 1).y - p(i).y) / (p(i + 1).x - p(i).x));
  }
  const tangentes: number[] = [pendientes[0]!];
  for (let i = 1; i < n - 1; i += 1) {
    const a = pendientes[i - 1]!;
    const b = pendientes[i]!;
    tangentes.push(a * b <= 0 ? 0 : (2 * a * b) / (a + b));
  }
  tangentes.push(pendientes[n - 2]!);
  let trazo = `M${r(p(0).x)},${r(p(0).y)}`;
  for (let i = 0; i < n - 1; i += 1) {
    const dx = (p(i + 1).x - p(i).x) / 3;
    trazo += `C${r(p(i).x + dx)},${r(p(i).y + tangentes[i]! * dx)} ${r(p(i + 1).x - dx)},${r(
      p(i + 1).y - tangentes[i + 1]! * dx,
    )} ${r(p(i + 1).x)},${r(p(i + 1).y)}`;
  }
  return trazo;
}

export function CurvaS({
  curva,
  mes,
  hoy,
}: {
  curva: { dias: PuntoCurva[]; meses: PuntoCurva[] };
  /** Mes de los indicadores, `AAAA-MM`. */
  mes: string;
  /** Hoy en Lima, `AAAA-MM-DD`. */
  hoy: string;
}) {
  const tituloId = useId();
  const [vista, setVista] = useState<Vista>('dias');
  const [senalado, setSenalado] = useState<number | null>(null);
  const puntos = curva[vista];
  const anio = mes.slice(0, 4);
  const periodoDeHoy = vista === 'dias' ? hoy : hoy.slice(0, 7);

  const marcas = escalaVertical(
    Math.max(1, ...puntos.map((p) => Math.max(p.programadoAcumulado, p.ejecutadoAcumulado ?? 0))),
  );
  const tope = marcas[marcas.length - 1]!;
  const anchoPlot = ANCHO - MARGEN.izquierda - MARGEN.derecha;
  const altoPlot = ALTO - MARGEN.arriba - MARGEN.abajo;
  const x = (indice: number) =>
    MARGEN.izquierda + (puntos.length > 1 ? (indice / (puntos.length - 1)) * anchoPlot : 0);
  const y = (valor: number) => MARGEN.arriba + altoPlot - (valor / tope) * altoPlot;

  const lineas = SERIES.map((serie) => {
    const tramo = puntos.flatMap((punto, indice) => {
      const valor = punto[serie.clave];
      return valor === null ? [] : [{ x: x(indice), y: y(valor), valor }];
    });
    return { serie, tramo, ultimo: tramo[tramo.length - 1] ?? null };
  });
  // Si los dos valores finales quedan pegados, el de arriba sube y el de abajo baja.
  const finales = lineas.flatMap((l) => (l.ultimo ? [l.ultimo] : []));
  const pegados =
    finales.length === 2 &&
    Math.abs(finales[0]!.x - finales[1]!.x) < 24 &&
    Math.abs(finales[0]!.y - finales[1]!.y) < 12;

  // Rótulos del eje horizontal: todos los meses; de los días, el 1, cada 5 y el último.
  const conRotulo = (indice: number) =>
    vista === 'meses' ||
    indice === 0 ||
    indice === puntos.length - 1 ||
    ((indice + 1) % 5 === 0 && indice < puntos.length - 3);
  const indiceDeHoy = puntos.findIndex((p) => p.periodo === periodoDeHoy);
  const activo = senalado !== null ? (puntos[senalado] ?? null) : null;

  const senalar = (evento: React.PointerEvent<SVGRectElement>) => {
    const caja = evento.currentTarget.getBoundingClientRect();
    if (caja.width === 0 || puntos.length === 0) return;
    const proporcion = (evento.clientX - caja.left) / caja.width;
    setSenalado(
      Math.min(puntos.length - 1, Math.max(0, Math.round(proporcion * (puntos.length - 1)))),
    );
  };

  return (
    <figure
      aria-labelledby={tituloId}
      className="flex min-w-0 flex-col gap-3 rounded-lg border bg-background p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <figcaption id={tituloId}>
          <span className="block text-sm font-semibold">Avance acumulado (curva S)</span>
          <span className="block text-xs text-muted-foreground">
            Programado acumulado frente a ejecutado acumulado,{' '}
            {vista === 'dias' ? 'por día del mes' : `por mes de ${anio}`}
          </span>
        </figcaption>
        <div
          role="group"
          aria-label="Periodo de la curva"
          className="flex rounded-md border bg-card p-0.5 text-xs"
        >
          {VISTAS.map((opcion) => (
            <button
              key={opcion.clave}
              type="button"
              aria-pressed={vista === opcion.clave}
              onClick={() => {
                setVista(opcion.clave);
                setSenalado(null);
              }}
              className={cn(
                'min-h-8 rounded px-2.5 font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring',
                vista === opcion.clave
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {opcion.nombre}
            </button>
          ))}
        </div>
      </div>
      <ul className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
        {SERIES.map((serie) => (
          <li key={serie.clave} className="flex items-center gap-1.5">
            <span aria-hidden="true" className={cn('h-0.5 w-4 rounded-full', serie.muestra)} />
            {serie.nombre}
          </li>
        ))}
      </ul>
      <div className="relative">
        <svg viewBox={`0 0 ${ANCHO} ${ALTO}`} className="block h-auto w-full" aria-hidden="true">
          {marcas.map((marca) => (
            <g key={marca}>
              <line
                x1={MARGEN.izquierda}
                x2={ANCHO - MARGEN.derecha}
                y1={y(marca)}
                y2={y(marca)}
                className={marca === 0 ? 'stroke-border' : 'stroke-border/60'}
                strokeDasharray={marca === 0 ? undefined : '2 3'}
              />
              <text
                x={MARGEN.izquierda - 6}
                y={y(marca) + 3}
                textAnchor="end"
                className="cifras fill-muted-foreground text-[10px]"
              >
                {marca}
              </text>
            </g>
          ))}
          {puntos.map((punto, indice) =>
            conRotulo(indice) ? (
              <text
                key={punto.periodo}
                x={x(indice)}
                y={ALTO - MARGEN.abajo + 15}
                textAnchor="middle"
                className="cifras fill-muted-foreground text-[10px]"
              >
                {rotuloEje(punto.periodo, vista)}
              </text>
            ) : null,
          )}
          {indiceDeHoy >= 0 ? (
            <g>
              <line
                x1={x(indiceDeHoy)}
                x2={x(indiceDeHoy)}
                y1={MARGEN.arriba}
                y2={y(0)}
                className="stroke-muted-foreground/50"
                strokeDasharray="3 3"
              />
              <text
                x={x(indiceDeHoy)}
                y={MARGEN.arriba - 5}
                textAnchor="middle"
                className="fill-muted-foreground text-[10px]"
              >
                {vista === 'dias' ? 'Hoy' : 'Este mes'}
              </text>
            </g>
          ) : null}
          {lineas.map(({ serie, tramo, ultimo }, indice) => (
            <g key={serie.clave}>
              <path
                d={trazoSuave(tramo)}
                fill="none"
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
                className={serie.trazo}
              />
              {ultimo ? (
                <>
                  <circle
                    cx={ultimo.x}
                    cy={ultimo.y}
                    r={4}
                    strokeWidth={2}
                    className={cn(serie.relleno, 'stroke-background')}
                  />
                  <text
                    x={ultimo.x + 7}
                    y={ultimo.y + 3 + (pegados ? (indice === 0 ? -7 : 7) : 0)}
                    className="cifras fill-foreground text-[11px] font-medium"
                  >
                    {ultimo.valor}
                  </text>
                </>
              ) : null}
            </g>
          ))}
          {activo && senalado !== null ? (
            <g>
              <line
                x1={x(senalado)}
                x2={x(senalado)}
                y1={MARGEN.arriba}
                y2={y(0)}
                className="stroke-foreground/40"
              />
              {SERIES.map((serie) => {
                const valor = activo[serie.clave];
                return valor === null ? null : (
                  <circle
                    key={serie.clave}
                    cx={x(senalado)}
                    cy={y(valor)}
                    r={4}
                    strokeWidth={2}
                    className={cn(serie.relleno, 'stroke-background')}
                  />
                );
              })}
            </g>
          ) : null}
          <rect
            x={MARGEN.izquierda}
            y={MARGEN.arriba}
            width={anchoPlot}
            height={altoPlot}
            fill="transparent"
            onPointerMove={senalar}
            onPointerDown={senalar}
            onPointerLeave={() => setSenalado(null)}
          />
        </svg>
        {activo && senalado !== null ? (
          <div
            className={cn(
              'pointer-events-none absolute top-0 z-10 rounded-md border bg-popover px-2.5 py-1.5 text-xs text-popover-foreground shadow-md',
              senalado > (puntos.length - 1) / 2 ? '-translate-x-full' : '',
            )}
            style={{
              left: `calc(${(x(senalado) / ANCHO) * 100}% + ${
                senalado > (puntos.length - 1) / 2 ? -8 : 8
              }px)`,
            }}
          >
            <p className="font-medium">{nombrePeriodo(activo.periodo, vista)}</p>
            {SERIES.map((serie) => (
              <p key={serie.clave} className="flex items-center gap-1.5 whitespace-nowrap">
                <span aria-hidden="true" className={cn('h-0.5 w-3 rounded-full', serie.muestra)} />
                {serie.corto}
                <span className="cifras ml-auto pl-3 font-medium tabular-nums">
                  {activo[serie.clave] ?? '—'}
                </span>
              </p>
            ))}
            {activo.ejecutadoAcumulado !== null ? (
              <p className="flex whitespace-nowrap text-muted-foreground">
                Por ejecutar
                <span className="cifras ml-auto pl-3 tabular-nums">
                  {activo.programadoAcumulado - activo.ejecutadoAcumulado}
                </span>
              </p>
            ) : null}
          </div>
        ) : null}
      </div>
      <div className="sr-only">
        <table>
          <caption>
            Curva S {vista === 'dias' ? 'del mes, por día' : `de ${anio}, por mes`}: programado
            acumulado y ejecutado acumulado.
          </caption>
          <thead>
            <tr>
              <th scope="col">{vista === 'dias' ? 'Día' : 'Mes'}</th>
              <th scope="col">Programado acumulado</th>
              <th scope="col">Ejecutado acumulado</th>
            </tr>
          </thead>
          <tbody>
            {puntos.map((punto) => (
              <tr key={punto.periodo}>
                <th scope="row">{nombrePeriodo(punto.periodo, vista)}</th>
                <td>{punto.programadoAcumulado}</td>
                <td>{punto.ejecutadoAcumulado ?? 'Aún no llega'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  );
}
