import { createMemoryHistory } from '@tanstack/react-router';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { App } from '@/App';
import { hoyISO } from '@/lib/formato';
import { crearQueryClient } from '@/lib/query';
import { crearRouter } from '@/router';
import { simularApi, USUARIO_DE_PRUEBA } from '@/test/api-simulada';
import { nombreMes } from './inicio-produccion';

const NORTE = { id: 1, codigo: 'CTN', nombre: 'Norte' };
const LIMA = { id: 2, codigo: 'CTL', nombre: 'Lima' };
const SUR = { id: 3, codigo: 'CTS', nombre: 'Sur' };
const BASES = [NORTE, LIMA, SUR];
const LOTES = [
  { id: 8, codigo: 'L-20261128-02', creadoEn: '2026-11-28T15:00:00.000Z' },
  { id: 7, codigo: 'L-20261128-01', creadoEn: '2026-11-28T14:00:00.000Z' },
];

const ind = (cantidad: number, montoUsd = '0.00') => ({ cantidad, montoUsd });
const resumen = (datos: Partial<Record<string, unknown>> = {}) => ({
  actasCargadas: ind(0),
  prevalorizado: ind(0),
  ejecutado: ind(0),
  valorizado: ind(0),
  diferenciaPorcentaje: null,
  ...datos,
});

const TENDENCIA = ['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11'].map(
  (mes, i) => ({ mes, prevalorizadoUsd: `${(i + 1) * 100}.00`, valorizadoUsd: `${i * 100}.00` }),
);

/** Horas trabajadas (REQ-047), como las calcula `resumirHoras` en el servidor. */
const HORAS = {
  horasEjecutadas: '41.50',
  horasEstimadas: '50.00',
  horasHombre: '83.00',
  serviciosConHoras: 4,
  porActividad: [
    {
      actividad: { id: 1, codigo: 'MANT', nombre: 'Mantenimiento de tanque' },
      servicios: 3,
      horasEjecutadas: '29.50',
      horasEstimadas: '32.00',
      horasHombre: '59.00',
      comparables: 2,
      promedioEstimadas: '12.00',
      promedioEjecutadas: '12.25',
      desviacionPorcentaje: '2.08',
    },
    {
      actividad: { id: 2, codigo: 'PRU', nombre: 'Prueba hidrostática' },
      servicios: 1,
      horasEjecutadas: '12.00',
      horasEstimadas: '18.00',
      horasHombre: '24.00',
      comparables: 0,
      promedioEstimadas: null,
      promedioEjecutadas: null,
      desviacionPorcentaje: null,
    },
  ],
};

/** Tablero con las tres bases (lo que ve Gerencia / Coordinación). Conteos distintos entre sí. */
const TABLERO_TODAS = {
  fecha: '2026-12-01',
  mes: null,
  loteId: null,
  bases: BASES,
  lotes: LOTES,
  total: 42,
  porEstado: {
    PENDIENTE: 7,
    PROGRAMADO: 11,
    REPROGRAMADO: 3,
    EJECUTADO: 15,
    OBSERVADO: 4,
    CANCELADO: 2,
  },
  tarjetas: {
    PENDIENTES: 17,
    PROGRAMADOS_HOY: 9,
    VENCEN_HOY: 5,
    VENCIDOS: 6,
    EJECUTADOS_HOY: 3,
  },
  abiertosSinFechaLimite: 4,
  produccion: {
    porBase: [
      {
        base: NORTE,
        ...resumen({
          actasCargadas: ind(21, '9000.00'),
          prevalorizado: ind(12, '1500.00'),
          ejecutado: ind(5, '1700.00'),
          valorizado: ind(2, '1700.00'),
          diferenciaPorcentaje: '13.33',
        }),
      },
      {
        base: LIMA,
        ...resumen({
          actasCargadas: ind(23, '8000.00'),
          prevalorizado: ind(14, '2500.50'),
          ejecutado: ind(6, '2400.00'),
          valorizado: ind(4, '2400.00'),
          diferenciaPorcentaje: '-4.02',
        }),
      },
      { base: SUR, ...resumen({ actasCargadas: ind(25), ejecutado: ind(4) }) },
    ],
    total: resumen({
      actasCargadas: ind(69, '17000.00'),
      prevalorizado: ind(26, '4000.50'),
      ejecutado: ind(15, '4100.00'),
      valorizado: ind(6, '4100.00'),
      diferenciaPorcentaje: '2.49',
    }),
  },
  tendencia: TENDENCIA,
  horas: HORAS,
  toleranciaPorcentaje: '10',
};

/** Tablero de un analista: el backend solo devuelve su base. */
const TABLERO_ANALISTA = {
  ...TABLERO_TODAS,
  bases: [LIMA],
  tarjetas: { ...TABLERO_TODAS.tarjetas, PENDIENTES: 5 },
  produccion: {
    porBase: [{ base: LIMA, ...resumen({ actasCargadas: ind(31), ejecutado: ind(9) }) }],
    total: resumen({ actasCargadas: ind(31), ejecutado: ind(9) }),
  },
};

const LISTA_VENCIDOS = {
  tarjeta: 'VENCIDOS',
  total: 2,
  servicios: [
    {
      id: 501,
      codigoActa: 'ACTA-FICT-001',
      estado: 'PENDIENTE',
      fechaAsignacion: '2026-11-01T00:00:00.000Z',
      fechaLimite: '2026-11-28T00:00:00.000Z',
      fechaProgramada: null,
      culminadoEn: null,
      instalacion: { id: 1, numero: '900001', razonSocial: 'Comercial Ficticia S.A.C.' },
      base: LIMA,
      actividad: { codigo: 'MANT', nombre: 'Mantenimiento de tanque' },
      lote: { id: 7, codigo: 'L-20261128-01' },
    },
    {
      id: 502,
      codigoActa: 'ACTA-FICT-002',
      estado: 'OBSERVADO',
      fechaAsignacion: '2026-11-01T00:00:00.000Z',
      fechaLimite: '2026-11-30T00:00:00.000Z',
      fechaProgramada: null,
      culminadoEn: null,
      instalacion: { id: 2, numero: '900002', razonSocial: 'Industrias Ejemplo S.A.' },
      base: NORTE,
      actividad: { codigo: 'PRU', nombre: 'Prueba hidrostática' },
      lote: { id: 7, codigo: 'L-20261128-01' },
    },
  ],
};

function abrir(
  usuario: typeof USUARIO_DE_PRUEBA | Record<string, unknown>,
  tablero: typeof TABLERO_TODAS,
) {
  const simulacion = simularApi({
    'POST /auth/refresh': { status: 200, cuerpo: { accessToken: 'token', usuario } },
    'GET /tablero': { status: 200, cuerpo: tablero },
    'GET /tablero/tarjetas/VENCIDOS': { status: 200, cuerpo: LISTA_VENCIDOS },
    'GET /tablero/tarjetas/EJECUTADOS_HOY': {
      status: 200,
      cuerpo: { tarjeta: 'EJECUTADOS_HOY', total: 0, servicios: [] },
    },
    'GET /alertas': { status: 200, cuerpo: [] },
  });
  const router = crearRouter({ history: createMemoryHistory({ initialEntries: ['/'] }) });
  render(<App router={router} queryClient={crearQueryClient()} />);
  return simulacion;
}

/** URLs pedidas que contienen el texto. */
const pedidos = (simulacion: ReturnType<typeof simularApi>, texto: string) =>
  simulacion.mock.calls.map(([url]) => String(url)).filter((url) => url.includes(texto));

const tarjeta = async (titulo: RegExp) =>
  within(await screen.findByRole('region', { name: 'Tarjetas del día' })).getByRole('button', {
    name: titulo,
  });

describe('Panel de inicio', () => {
  it('muestra las cinco tarjetas acordadas y ya no «Servicios del día»', async () => {
    abrir({ ...USUARIO_DE_PRUEBA, rol: 'GERENCIA' }, TABLERO_TODAS);

    expect(await tarjeta(/^Pendientes/)).toHaveTextContent('17');
    expect(await tarjeta(/^Pendientes/)).toHaveTextContent('Asignados en todos los meses');
    expect(await tarjeta(/^Programados para hoy/)).toHaveTextContent('9');
    expect(await tarjeta(/^Vencen hoy/)).toHaveTextContent('5');
    expect(await tarjeta(/^Vencido acumulado/)).toHaveTextContent('6');
    // Los que no tienen fecha límite no cuentan; se informa cuántos faltan (REQ-054).
    expect(await tarjeta(/^Vencido acumulado/)).toHaveTextContent('4 sin fecha límite');
    expect(await tarjeta(/^Ejecutados hoy/)).toHaveTextContent('3');

    const region = within(screen.getByRole('region', { name: 'Tarjetas del día' }));
    expect(region.getAllByRole('button')).toHaveLength(5);
    expect(screen.queryByText('Servicios del día')).not.toBeInTheDocument();
    expect(screen.queryByText('Por vencer')).not.toBeInTheDocument();
  });

  it('al hacer clic en una tarjeta abre la lista de sus servicios con enlace a la ficha', async () => {
    const simulacion = abrir({ ...USUARIO_DE_PRUEBA, rol: 'GERENCIA' }, TABLERO_TODAS);

    await userEvent.click(await tarjeta(/^Vencido acumulado/));
    const dialogo = within(await screen.findByRole('dialog', { name: 'Vencido acumulado' }));
    expect(
      await dialogo.findByText('2 servicios · Todos los lotes · Todos los meses'),
    ).toBeVisible();

    const enlace = dialogo.getByRole('link', { name: 'ACTA-FICT-001' });
    expect(enlace).toHaveAttribute('href', '/servicios/501');
    const fila = enlace.closest('tr')!;
    expect(fila).toHaveTextContent('Comercial Ficticia S.A.C.');
    expect(fila).toHaveTextContent('900001');
    expect(fila).toHaveTextContent('Lima');
    expect(fila).toHaveTextContent('Mantenimiento de tanque');
    expect(fila).toHaveTextContent('Pendiente');
    expect(fila).toHaveTextContent('28/11/2026');
    expect(pedidos(simulacion, '/tablero/tarjetas/VENCIDOS')).toHaveLength(1);

    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    // Una tarjeta sin servicios lo dice en lugar de mostrar una tabla vacía.
    await userEvent.click(await tarjeta(/^Ejecutados hoy/));
    const vacia = within(await screen.findByRole('dialog', { name: 'Ejecutados hoy' }));
    expect(await vacia.findByText('Aún no se culminó ningún servicio hoy.')).toBeVisible();
  });

  it('filtra por lote con «Todos los lotes» por defecto, y el mes es un filtro adicional', async () => {
    const simulacion = abrir({ ...USUARIO_DE_PRUEBA, rol: 'GERENCIA' }, TABLERO_TODAS);

    const lote = await screen.findByRole('combobox', { name: 'Lote' });
    expect(lote).toHaveTextContent('Todos los lotes');
    expect(screen.getByRole('combobox', { name: 'Mes' })).toHaveTextContent('Todos los meses');
    await waitFor(() => expect(pedidos(simulacion, '/tablero').length).toBeGreaterThan(0));
    expect(pedidos(simulacion, '/tablero').every((url) => !url.includes('loteId='))).toBe(true);

    await userEvent.click(lote);
    await userEvent.click(await screen.findByRole('option', { name: 'L-20261128-01' }));
    await waitFor(() => expect(pedidos(simulacion, '/tablero?loteId=7').length).toBe(1));
    // Las alertas del panel también respetan el lote.
    await waitFor(() => expect(pedidos(simulacion, '/alertas?loteId=7').length).toBe(1));

    const mesActual = hoyISO().slice(0, 7);
    await userEvent.click(screen.getByRole('combobox', { name: 'Mes' }));
    await userEvent.click(await screen.findByRole('option', { name: nombreMes(mesActual) }));
    await waitFor(() =>
      expect(
        pedidos(simulacion, '/tablero?').some(
          (url) => url.includes('loteId=7') && url.includes(`mes=${mesActual}`),
        ),
      ).toBe(true),
    );

    // La lista de una tarjeta usa el mismo filtro.
    await userEvent.click(await tarjeta(/^Vencido acumulado/));
    await screen.findByRole('dialog', { name: 'Vencido acumulado' });
    const [urlLista] = pedidos(simulacion, '/tablero/tarjetas/VENCIDOS');
    expect(urlLista).toContain('loteId=7');
    expect(urlLista).toContain(`mes=${mesActual}`);
  });

  it('muestra actas cargadas, prevalorizado, ejecutado y valorizado en cantidad y USD', async () => {
    abrir({ ...USUARIO_DE_PRUEBA, rol: 'GERENCIA' }, TABLERO_TODAS);

    const seccion = within(
      await screen.findByRole('region', { name: 'Indicadores de producción' }),
    );
    const valor = (titulo: string) =>
      seccion.getByText(titulo, { selector: 'span' }).closest('div')?.textContent;
    expect(valor('Actas cargadas')).toContain('69');
    expect(valor('Actas cargadas')).toContain('USD 17,000.00');
    expect(valor('Prevalorizado')).toContain('26');
    expect(valor('Prevalorizado')).toContain('USD 4,000.50');
    expect(valor('Ejecutado')).toContain('15');
    expect(valor('Valorizado')).toContain('6');
    expect(valor('Valorizado')).toContain('USD 4,100.00');
  });

  it('compara la producción por base con una columna por base y el total', async () => {
    abrir({ ...USUARIO_DE_PRUEBA, rol: 'GERENCIA' }, TABLERO_TODAS);

    const seccion = within(await screen.findByRole('region', { name: 'Producción por base' }));
    const encabezados = seccion.getAllByRole('columnheader').map((th) => th.textContent);
    expect(encabezados).toEqual(['Indicador', 'Norte', 'Lima', 'Sur', 'Total']);

    const celdas = (titulo: string) =>
      Array.from(
        seccion
          .getByRole('rowheader', { name: new RegExp(`^${titulo}`) })
          .closest('tr')!
          .querySelectorAll('td'),
      ).map((td) => td.textContent);
    expect(celdas('Actas cargadas')).toEqual([
      '21 servicios, USD9,000.00',
      '23 servicios, USD8,000.00',
      '25 servicios, USD0.00',
      '69 servicios, USD17,000.00',
    ]);
    // Ejecutados en cantidad y su ingreso.
    expect(celdas('Ejecutados')[3]).toBe('15 servicios, USD4,100.00');
    expect(celdas('Prevalorizado')[1]).toContain('2,500.50');
    // Norte supera la tolerancia del 10 %: se anuncia, Lima no.
    expect(celdas('Diferencia')[0]).toBe('+13.33 %, fuera de la tolerancia de 10 %');
    expect(celdas('Diferencia')[1]).toBe('-4.02 %');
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

  it('muestra las horas ejecutadas y, por actividad, el promedio real frente al estimado', async () => {
    abrir({ ...USUARIO_DE_PRUEBA, rol: 'GERENCIA' }, TABLERO_TODAS);

    const seccion = within(await screen.findByRole('region', { name: 'Horas trabajadas' }));
    const cifra = (titulo: string) =>
      seccion.getByText(titulo, { selector: 'span' }).closest('div')?.textContent;
    expect(cifra('Horas ejecutadas')).toContain('41.5 h');
    expect(cifra('Horas ejecutadas')).toContain('Registro diario de 4 servicios');
    expect(cifra('Horas estimadas')).toContain('50 h');
    expect(cifra('Horas-hombre')).toContain('83 h');
    expect(cifra('Horas-hombre')).toContain('Personas × horas');

    const tabla = within(
      seccion.getByRole('region', { name: 'Promedio por servicio, por actividad principal' }),
    );
    expect(tabla.getAllByRole('columnheader').map((th) => th.textContent)).toEqual([
      'Actividad',
      'Terminados',
      'Estimado',
      'Real',
      'Desviación',
      'Real frente a estimado',
    ]);
    const celdas = (actividad: string) =>
      Array.from(
        tabla
          .getByRole('rowheader', { name: new RegExp(`^${actividad}`) })
          .closest('tr')!
          .querySelectorAll('td'),
      ).map((td) => td.textContent);
    expect(tabla.getByRole('rowheader', { name: /^Mantenimiento de tanque/ })).toHaveTextContent(
      '29.5 h ejecutadas · 3 servicios',
    );
    expect(celdas('Mantenimiento de tanque').slice(0, 4)).toEqual([
      '2',
      '12 h',
      '12.25 h',
      '+2.08 %',
    ]);
    // Sin servicios terminados no hay promedio que comparar.
    expect(celdas('Prueba hidrostática').slice(0, 4)).toEqual(['0', '—', '—', '—']);
  });

  it('las horas sin datos lo dicen en lugar de mostrar una tabla vacía', async () => {
    abrir(
      { ...USUARIO_DE_PRUEBA, rol: 'GERENCIA' },
      {
        ...TABLERO_TODAS,
        horas: {
          horasEjecutadas: '0.00',
          horasEstimadas: '0.00',
          horasHombre: '0.00',
          serviciosConHoras: 0,
          porActividad: [],
        },
      },
    );

    const seccion = within(await screen.findByRole('region', { name: 'Horas trabajadas' }));
    expect(
      seccion.getByText('Aún no hay horas programadas ni registradas con este filtro.'),
    ).toBeVisible();
    expect(seccion.queryByRole('table')).not.toBeInTheDocument();
  });

  it('dibuja el gráfico de servicios por estado con el conteo de cada estado', async () => {
    abrir({ ...USUARIO_DE_PRUEBA, rol: 'GERENCIA' }, TABLERO_TODAS);

    const figura = await screen.findByRole('figure', { name: 'Servicios por estado' });
    const grafico = within(figura);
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
    expect(await tarjeta(/^Pendientes/)).toHaveTextContent('5');
    // Sí puede filtrar por lote.
    expect(screen.getByRole('combobox', { name: 'Lote' })).toBeInTheDocument();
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
