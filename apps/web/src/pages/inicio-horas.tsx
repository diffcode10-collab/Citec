import type { HorasActividad, ResumenHoras } from '@citec/shared';
import { useId, useMemo } from 'react';
import { formatearCantidad } from '@/lib/formato';

/**
 * Horas trabajadas del panel de inicio (REQ-047). Las horas llegan calculadas del servidor
 * (`resumirHoras` de `@citec/shared`): las ejecutadas salen del registro diario y se comparan con
 * las estimadas al programar.
 *
 * Forma (skill dataviz): tres cifras de cabecera y, por actividad, una lista de medidores: el
 * nombre, las cifras y una barra del promedio real con una marca en el estimado, todas en la
 * misma escala. Una sola medida (horas), así que un solo eje y un solo color; las cifras están
 * en la fila, de modo que la barra solo refuerza la lectura y queda oculta para el lector de
 * pantalla.
 */

/** «41.5 h». */
const horas = (valor: string | null) => (valor === null ? '—' : `${formatearCantidad(valor)} h`);

/** Desviación con signo («+20.00 %»). */
function textoDesviacion(desviacion: string | null): string {
  if (desviacion === null) return '—';
  const signo = desviacion.startsWith('-') || Number(desviacion) === 0 ? '' : '+';
  return `${signo}${desviacion} %`;
}

const CLASE_ENCABEZADO =
  'border-b py-2 pr-3 text-right text-xs font-medium whitespace-nowrap text-muted-foreground';
const CLASE_CELDA = 'cifras border-b py-2 pr-3 text-right align-top whitespace-nowrap tabular-nums';

/** Barra del promedio real con una marca vertical en el estimado (escala común `maximo`). */
function BarraFrenteAEstimado({ fila, maximo }: { fila: HorasActividad; maximo: number }) {
  if (fila.promedioEjecutadas === null || fila.promedioEstimadas === null) return null;
  // Solo para dibujar: las cifras que se leen salen del texto decimal.
  const real = (Number(fila.promedioEjecutadas) / maximo) * 100;
  const estimado = (Number(fila.promedioEstimadas) / maximo) * 100;
  return (
    <div aria-hidden="true" className="relative h-3.5 min-w-28">
      <div className="absolute inset-x-0 top-1/2 h-2 -translate-y-1/2 rounded-full bg-primary/10" />
      <div
        className="absolute top-1/2 left-0 h-2 -translate-y-1/2 rounded-full bg-primary"
        style={{ inlineSize: `${real}%` }}
      />
      <div
        className="absolute inset-y-0 w-0.5 -translate-x-1/2 rounded-full bg-foreground ring-2 ring-card"
        style={{ insetInlineStart: `${estimado}%` }}
      />
    </div>
  );
}

export function HorasTrabajadas({
  horas: resumen,
  periodo,
}: {
  horas: ResumenHoras;
  /** Texto del filtro, p. ej. «L-20261128-01 · Noviembre de 2026». */
  periodo: string;
}) {
  const tituloId = useId();
  const tablaId = useId();
  const maximo = useMemo(
    () =>
      Math.max(
        0,
        ...resumen.porActividad.flatMap((fila) => [
          Number(fila.promedioEjecutadas ?? 0),
          Number(fila.promedioEstimadas ?? 0),
        ]),
      ),
    [resumen.porActividad],
  );
  const conPromedios = maximo > 0;

  const cifras = [
    {
      titulo: 'Horas ejecutadas',
      valor: resumen.horasEjecutadas,
      ayuda: `Registro diario de ${resumen.serviciosConHoras} ${
        resumen.serviciosConHoras === 1 ? 'servicio' : 'servicios'
      }`,
    },
    {
      titulo: 'Horas estimadas',
      valor: resumen.horasEstimadas,
      ayuda: 'Al programar: días del plan vigente',
    },
    {
      titulo: 'Horas-hombre',
      valor: resumen.horasHombre,
      ayuda: 'Personas × horas registradas',
    },
  ];

  return (
    <section
      aria-labelledby={tituloId}
      className="flex min-w-0 flex-col gap-4 rounded-lg border bg-card p-4 text-card-foreground"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 id={tituloId} className="text-sm font-semibold">
          Horas trabajadas
        </h2>
        <p className="text-xs text-muted-foreground">
          {periodo} · del registro diario de ejecución
        </p>
      </div>

      <dl className="grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-3 sm:divide-x sm:divide-border">
        {cifras.map((cifra, i) => (
          <div key={cifra.titulo} className="flex flex-col gap-1 sm:px-4 sm:first:pl-0">
            <dt className="sm:flex-1">
              <span className="block text-sm font-medium">{cifra.titulo}</span>
              <span className="block text-xs text-muted-foreground">{cifra.ayuda}</span>
            </dt>
            <dd
              className={
                i === 0
                  ? 'cifras text-2xl font-semibold tabular-nums'
                  : 'cifras text-xl font-medium tabular-nums'
              }
            >
              {horas(cifra.valor)}
            </dd>
          </div>
        ))}
      </dl>

      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <h3 id={tablaId} className="text-sm font-medium">
            Promedio por servicio, por actividad principal
          </h3>
          {conPromedios ? (
            <ul className="flex items-center gap-3 text-xs text-muted-foreground">
              <li className="flex items-center gap-1.5">
                <span aria-hidden="true" className="h-2 w-3 rounded-full bg-primary" />
                Real
              </li>
              <li className="flex items-center gap-1.5">
                <span aria-hidden="true" className="h-3 w-0.5 rounded-full bg-foreground" />
                Estimado
              </li>
            </ul>
          ) : null}
        </div>

        {resumen.porActividad.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Aún no hay horas programadas ni registradas con este filtro.
          </p>
        ) : (
          // Contenedor con nombre y foco: con teclado también se puede desplazar en pantallas angostas.
          <div
            tabIndex={0}
            role="region"
            aria-labelledby={tablaId}
            className="relative overflow-x-auto rounded-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            <table className="w-full border-separate border-spacing-0 text-sm">
              <caption className="sr-only">
                Horas por servicio de cada actividad principal: {periodo}. Promedio de los servicios
                que terminaron su plan.
              </caption>
              <thead>
                <tr>
                  <th
                    scope="col"
                    className="sticky left-0 border-b bg-card py-2 pr-3 text-left text-xs font-medium text-muted-foreground"
                  >
                    Actividad
                  </th>
                  <th scope="col" className={CLASE_ENCABEZADO}>
                    Terminados
                  </th>
                  <th scope="col" className={CLASE_ENCABEZADO}>
                    Estimado
                  </th>
                  <th scope="col" className={CLASE_ENCABEZADO}>
                    Real
                  </th>
                  <th scope="col" className={CLASE_ENCABEZADO}>
                    Desviación
                  </th>
                  <th scope="col" className="w-2/5 border-b py-2">
                    <span className="sr-only">Real frente a estimado</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {resumen.porActividad.map((fila) => (
                  <tr key={fila.actividad.id}>
                    <th
                      scope="row"
                      className="sticky left-0 border-b bg-card py-2 pr-3 text-left align-top font-normal"
                    >
                      <span className="block min-w-36 font-medium">{fila.actividad.nombre}</span>
                      <span className="cifras block text-xs text-muted-foreground tabular-nums">
                        {horas(fila.horasEjecutadas)} ejecutadas · {fila.servicios}{' '}
                        {fila.servicios === 1 ? 'servicio' : 'servicios'}
                      </span>
                    </th>
                    <td className={CLASE_CELDA}>{fila.comparables}</td>
                    <td className={CLASE_CELDA}>{horas(fila.promedioEstimadas)}</td>
                    <td className={CLASE_CELDA}>{horas(fila.promedioEjecutadas)}</td>
                    <td className={CLASE_CELDA}>{textoDesviacion(fila.desviacionPorcentaje)}</td>
                    <td className="border-b py-2 align-middle">
                      {conPromedios ? <BarraFrenteAEstimado fila={fila} maximo={maximo} /> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <p className="text-xs text-muted-foreground">
        El promedio compara solo los servicios que terminaron su plan, con las horas estimadas y
        ejecutadas registradas en cada día. Desviación: (real − estimado) ÷ estimado. Las
        horas-hombre suman las horas de cada persona (dos técnicos 8 h son 16 horas-hombre).
      </p>
    </section>
  );
}
