import { createMemoryHistory } from '@tanstack/react-router';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { App } from '@/App';
import { hoyISO } from '@/lib/formato';
import { crearQueryClient } from '@/lib/query';
import { crearRouter } from '@/router';
import { simularApi, USUARIO_DE_PRUEBA } from '@/test/api-simulada';

const NORTE = { id: 1, codigo: 'CTN', nombre: 'Norte' };
const LIMA = { id: 2, codigo: 'CTL', nombre: 'Lima' };
const SUR = { id: 3, codigo: 'CTS', nombre: 'Sur' };
const BASES = [NORTE, LIMA, SUR];

const resumen = (datos: Partial<Record<string, unknown>> = {}) => ({
  servicios: 0,
  ejecutados: 0,
  valorizados: 0,
  prevalorizadoUsd: '0.00',
  valorizadoUsd: '0.00',
  diferenciaPorcentaje: null,
  ...datos,
});

const TENDENCIA = ['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11'].map(
  (mes, i) => ({ mes, prevalorizadoUsd: `${(i + 1) * 100}.00`, valorizadoUsd: `${i * 100}.00` }),
);

/** Tablero con las tres bases (lo que ve Gerencia / Coordinación). Conteos distintos entre sí. */
const TABLERO_TODAS = {
  fecha: '2026-11-27',
  mes: '2026-11',
  bases: BASES,
  total: 42,
  serviciosHoy: 13,
  porEstado: {
    PENDIENTE: 7,
    PROGRAMADO: 11,
    REPROGRAMADO: 3,
    EJECUTADO: 15,
    OBSERVADO: 4,
    CANCELADO: 2,
  },
  pendientes: 7,
  programadosHoy: 9,
  alertas: { vencidos: 6, porVencer: 8, sinFechaLimite: 4 },
  produccion: {
    porBase: [
      {
        base: NORTE,
        ...resumen({
          servicios: 21,
          ejecutados: 5,
          valorizados: 2,
          prevalorizadoUsd: '1500.00',
          valorizadoUsd: '1700.00',
          diferenciaPorcentaje: '13.33',
        }),
      },
      {
        base: LIMA,
        ...resumen({
          servicios: 23,
          ejecutados: 6,
          valorizados: 4,
          prevalorizadoUsd: '2500.50',
          valorizadoUsd: '2400.00',
          diferenciaPorcentaje: '-4.02',
        }),
      },
      { base: SUR, ...resumen({ servicios: 25, ejecutados: 4 }) },
    ],
    total: resumen({
      servicios: 69,
      ejecutados: 15,
      valorizados: 6,
      prevalorizadoUsd: '4000.50',
      valorizadoUsd: '4100.00',
      diferenciaPorcentaje: '2.49',
    }),
  },
  tendencia: TENDENCIA,
  toleranciaPorcentaje: '10',
};

/** Tablero de un analista: el backend solo devuelve su base. Conteos distintos a los KPI. */
const TABLERO_ANALISTA = {
  ...TABLERO_TODAS,
  bases: [LIMA],
  total: 12,
  serviciosHoy: 11,
  porEstado: {
    PENDIENTE: 5,
    PROGRAMADO: 7,
    REPROGRAMADO: 3,
    EJECUTADO: 9,
    OBSERVADO: 6,
    CANCELADO: 0,
  },
  pendientes: 5,
  programadosHoy: 4,
  alertas: { vencidos: 1, porVencer: 2, sinFechaLimite: 0 },
  produccion: {
    porBase: [{ base: LIMA, ...resumen({ servicios: 31, ejecutados: 9 }) }],
    total: resumen({ servicios: 31, ejecutados: 9 }),
  },
};

function abrir(
  usuario: typeof USUARIO_DE_PRUEBA | Record<string, unknown>,
  tablero: typeof TABLERO_TODAS,
) {
  const simulacion = simularApi({
    'POST /auth/refresh': { status: 200, cuerpo: { accessToken: 'token', usuario } },
    'GET /tablero': { status: 200, cuerpo: tablero },
    'GET /alertas': { status: 200, cuerpo: [] },
  });
  const router = crearRouter({ history: createMemoryHistory({ initialEntries: ['/'] }) });
  render(<App router={router} queryClient={crearQueryClient()} />);
  return simulacion;
}

/** URLs pedidas a `GET /tablero`. */
const pedidosTablero = (simulacion: ReturnType<typeof simularApi>) =>
  simulacion.mock.calls.map(([url]) => String(url)).filter((url) => url.includes('/tablero'));

describe('Panel de inicio', () => {
  it('muestra las tarjetas acordadas: pendientes, programados para hoy, vencidos y por vencer', async () => {
    abrir({ ...USUARIO_DE_PRUEBA, rol: 'GERENCIA' }, TABLERO_TODAS);

    const indicadores = within(await screen.findByRole('region', { name: 'Indicadores del día' }));
    const valorDe = (titulo: string) =>
      indicadores.getByText(titulo).closest('[data-slot="card"]')?.textContent;
    expect(valorDe('Pendientes')).toContain('7');
    expect(valorDe('Pendientes')).toContain('Asignados en noviembre de 2026');
    expect(valorDe('Programados para hoy')).toContain('9');
    expect(valorDe('Vencidos')).toContain('6');
    expect(valorDe('Por vencer')).toContain('8');
    // Los que no tienen fecha límite no cuentan; se informa cuántos faltan (REQ-054).
    expect(valorDe('Por vencer')).toContain('4 sin fecha límite');
    // Ya no están las tarjetas redundantes.
    expect(indicadores.queryByText('Servicios del día')).not.toBeInTheDocument();
    expect(indicadores.queryByText('Por ejecutar hoy')).not.toBeInTheDocument();
  });

  it('pide por defecto el mes actual y permite ver todos los meses', async () => {
    const simulacion = abrir({ ...USUARIO_DE_PRUEBA, rol: 'GERENCIA' }, TABLERO_TODAS);
    const mesActual = hoyISO().slice(0, 7);

    const selector = await screen.findByRole('combobox', { name: 'Mes' });
    await waitFor(() =>
      expect(pedidosTablero(simulacion).some((url) => url.includes(`mes=${mesActual}`))).toBe(true),
    );

    await userEvent.click(selector);
    await userEvent.click(await screen.findByRole('option', { name: 'Todos los meses' }));
    await waitFor(() =>
      expect(pedidosTablero(simulacion).some((url) => !url.includes('mes='))).toBe(true),
    );
  });

  it('compara la producción por base con una columna por base y el total', async () => {
    abrir({ ...USUARIO_DE_PRUEBA, rol: 'GERENCIA' }, TABLERO_TODAS);

    const seccion = within(await screen.findByRole('region', { name: 'Producción por base' }));
    const encabezados = seccion.getAllByRole('columnheader').map((th) => th.textContent);
    expect(encabezados).toEqual(['Indicador', 'Norte', 'Lima', 'Sur', 'Total']);

    const fila = (titulo: string) =>
      seccion.getByRole('rowheader', { name: new RegExp(`^${titulo}(?!s)`) }).closest('tr')!
        .textContent;
    expect(fila('Ejecutados')).toContain('15');
    expect(fila('Valorizados')).toContain('6');
    expect(fila('Prevalorizado')).toContain('2,500.50');
    expect(fila('Valorizado')).toContain('4,100.00');
    // Norte supera la tolerancia del 10 %: se anuncia, Lima no.
    expect(fila('Diferencia')).toContain('+13.33 %, fuera de la tolerancia de 10 %');
    expect(fila('Diferencia')).toContain('-4.02 %');
    expect(fila('Diferencia')).not.toContain('-4.02 %, fuera');
  });

  it('dibuja la tendencia de prevalorizado frente a valorizado con su tabla accesible', async () => {
    abrir({ ...USUARIO_DE_PRUEBA, rol: 'GERENCIA' }, TABLERO_TODAS);

    const figura = within(
      await screen.findByRole('figure', { name: /Prevalorizado frente a valorizado/ }),
    );
    expect(
      figura.getByRole('rowheader', { name: 'Noviembre de 2026' }).closest('tr'),
    ).toHaveTextContent('USD 600.00USD 500.00');
    expect(figura.getAllByRole('row')).toHaveLength(7); // encabezado + 6 meses
  });

  it('dibuja el gráfico de servicios por estado con el conteo de cada estado', async () => {
    abrir({ ...USUARIO_DE_PRUEBA, rol: 'GERENCIA' }, TABLERO_TODAS);

    const figura = await screen.findByRole('figure', { name: 'Servicios por estado' });
    const grafico = within(figura);
    // Cada estado aparece con su etiqueta (texto, no solo color) y su conteo.
    const esperado: Array<[string, string]> = [
      ['Ejecutado', '15'],
      ['Programado', '11'],
      ['Pendiente', '7'],
      ['Reprogramado', '3'],
      ['Observado', '4'],
      ['Cancelado', '2'],
    ];
    for (const [etiqueta, conteo] of esperado) {
      expect(grafico.getByText(etiqueta, { selector: 'span[data-estado]' })).toBeInTheDocument();
      expect(grafico.getByText(conteo)).toBeInTheDocument();
    }
  });

  it('Gerencia ve el selector de base con «Todas» y las tres bases', async () => {
    abrir({ ...USUARIO_DE_PRUEBA, rol: 'GERENCIA' }, TABLERO_TODAS);

    const selector = await screen.findByRole('combobox', { name: 'Base' });
    // Sin filtro: muestra «Todas las bases» por defecto.
    expect(selector).toHaveTextContent('Todas las bases');

    await userEvent.click(selector);
    expect(await screen.findByRole('option', { name: 'Norte' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Lima' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Sur' })).toBeInTheDocument();
  });

  it('un analista no ve el selector para elegir otras bases: solo su base', async () => {
    // USUARIO_DE_PRUEBA es ANALISTA con una sola base (CTL); el backend solo devuelve esa.
    abrir(USUARIO_DE_PRUEBA, TABLERO_ANALISTA);

    expect(await screen.findByRole('heading', { name: 'Inicio' })).toBeInTheDocument();
    const indicadores = within(await screen.findByRole('region', { name: 'Indicadores del día' }));
    expect(
      indicadores.getByText('Pendientes').closest('[data-slot="card"]')?.textContent,
    ).toContain('5');
    // Su base se muestra como etiqueta, sin posibilidad de elegir otras.
    expect(screen.queryByRole('combobox', { name: 'Base' })).not.toBeInTheDocument();
    expect(screen.queryByText('Todas las bases')).not.toBeInTheDocument();
    // La comparativa trae solo su base, sin columna de total.
    const seccion = within(screen.getByRole('region', { name: 'Producción por base' }));
    expect(seccion.getAllByRole('columnheader').map((th) => th.textContent)).toEqual([
      'Indicador',
      'Lima',
    ]);
    expect(screen.queryByText('Norte')).not.toBeInTheDocument();
    expect(screen.queryByText('Sur')).not.toBeInTheDocument();
  });
});
