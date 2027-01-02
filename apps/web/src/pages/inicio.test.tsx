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

/** Indicadores de cumplimiento (REQ-066), como los calcula el servidor. Datos ficticios. */
const resumenCumplimiento = (datos: Partial<Record<string, unknown>> = {}) => ({
  programados: 40,
  ejecutados: 30,
  cumplimiento: 75,
  aTiempo: 24,
  porcentajeATiempo: 80,
  pendientes: 10,
  reprogramaciones: 6,
  vencidos: 7,
  ...datos,
});

const semanaFicticia = (
  numero: number,
  desde: string,
  hasta: string,
  programados: number,
  ejecutados: number,
  cumplimiento: number | null,
) => ({ numero, desde, hasta, programados, ejecutados, cumplimiento });

const CUMPLIMIENTO = {
  mes: '2026-12',
  fecha: '2026-12-17',
  corte: '2026-12-17',
  total: resumenCumplimiento(),
  porBase: [
    { base: NORTE, ...resumenCumplimiento({ programados: 15, ejecutados: 12, cumplimiento: 80 }) },
    { base: LIMA, ...resumenCumplimiento({ programados: 13, ejecutados: 9, cumplimiento: 69.2 }) },
    { base: SUR, ...resumenCumplimiento({ programados: 12, ejecutados: 9, cumplimiento: 75 }) },
  ],
  curva: {
    dias: Array.from({ length: 31 }, (_, i) => ({
      periodo: `2026-12-${String(i + 1).padStart(2, '0')}`,
      programadoAcumulado: Math.min(40, (i + 1) * 2),
      ejecutadoAcumulado: i < 17 ? i + 1 : null,
    })),
    meses: Array.from({ length: 12 }, (_, i) => ({
      periodo: `2026-${String(i + 1).padStart(2, '0')}`,
      programadoAcumulado: (i + 1) * 30,
      ejecutadoAcumulado: (i + 1) * 25,
    })),
  },
  porCausa: [
    { motivoId: 3, nombre: 'Clima adverso', categoria: 'EXTERNO', cantidad: 4 },
    { motivoId: 1, nombre: 'Cliente no disponible', categoria: 'CLIENTE_FINAL', cantidad: 2 },
  ],
  // Gráficos de «Gestión del mes» (REQ-109).
  graficos: {
    estados: [
      { estado: 'EJECUTADO', cantidad: 30 },
      { estado: 'EJECUTADO_OTRO_MES', cantidad: 0 },
      { estado: 'PROGRAMADO', cantidad: 8 },
      { estado: 'PENDIENTE', cantidad: 0 },
      { estado: 'REPROGRAMADO', cantidad: 2 },
      { estado: 'OBSERVADO', cantidad: 0 },
      { estado: 'CANCELADO', cantidad: 1 },
    ],
    sinProgramar: { total: 19, vencidos: 7 },
    semanas: [
      semanaFicticia(49, '2026-12-01', '2026-12-06', 0, 0, null),
      semanaFicticia(50, '2026-12-07', '2026-12-13', 20, 18, 90),
      semanaFicticia(51, '2026-12-14', '2026-12-20', 12, 12, 100),
      semanaFicticia(52, '2026-12-21', '2026-12-27', 8, 0, 0),
      semanaFicticia(53, '2026-12-28', '2026-12-31', 0, 0, null),
    ],
    actividades: [
      {
        id: 1,
        codigo: 'PREV',
        nombre: 'Mantenimiento preventivo',
        programados: 40,
        ejecutados: 30,
      },
      { id: 2, codigo: 'ROT', nombre: 'Rotación', programados: 0, ejecutados: 0 },
    ],
    cuadrillas: [
      { clave: '11', codigo: 'C-1', base: NORTE, programados: 25, ejecutados: 20 },
      { clave: 'ARMADA', codigo: null, base: null, programados: 14, ejecutados: 10 },
      { clave: 'SIN_ASIGNAR', codigo: null, base: null, programados: 1, ejecutados: 0 },
    ],
  },
};

const LISTA_PROGRAMADOS = {
  indicador: 'PROGRAMADOS',
  mes: '2026-12',
  total: 2,
  servicios: [
    {
      ...LISTA_VENCIDOS.servicios[0],
      id: 601,
      codigoActa: 'ACTA-FICT-101',
      estado: 'EJECUTADO',
      fechaLimite: '2026-12-10T00:00:00.000Z',
      culminadoEn: '2026-12-12T20:00:00.000Z',
      reprogramaciones: 1,
      programadoEnMes: '2026-12-09',
      ejecutadoEnMes: '2026-12-12',
      aTiempo: false,
      reprogramacionesDelMes: 1,
    },
    {
      ...LISTA_VENCIDOS.servicios[1],
      id: 602,
      codigoActa: 'ACTA-FICT-102',
      estado: 'PROGRAMADO',
      fechaLimite: null,
      reprogramaciones: 0,
      programadoEnMes: '2026-12-22',
      ejecutadoEnMes: null,
      aTiempo: null,
      reprogramacionesDelMes: 0,
    },
  ],
};

function abrir(
  usuario: typeof USUARIO_DE_PRUEBA | Record<string, unknown>,
  tablero: typeof TABLERO_TODAS,
  // El servidor solo devuelve las bases que el usuario ve.
  cumplimiento: unknown = {
    ...CUMPLIMIENTO,
    porBase: CUMPLIMIENTO.porBase.filter((f) => tablero.bases.some((b) => b.id === f.base.id)),
  },
  reportes: unknown[] = [],
) {
  const simulacion = simularApi({
    'POST /auth/refresh': { status: 200, cuerpo: { accessToken: 'token', usuario } },
    'GET /tablero': { status: 200, cuerpo: tablero },
    'GET /tablero/cumplimiento': { status: 200, cuerpo: cumplimiento },
    'GET /tablero/cumplimiento/PROGRAMADOS': { status: 200, cuerpo: LISTA_PROGRAMADOS },
    'GET /tablero/cumplimiento/SIN_PROGRAMAR': {
      status: 200,
      cuerpo: { ...LISTA_PROGRAMADOS, indicador: 'SIN_PROGRAMAR' },
    },
    'GET /tablero/cumplimiento/DEL_MES': {
      status: 200,
      cuerpo: { ...LISTA_PROGRAMADOS, indicador: 'DEL_MES' },
    },
    'GET /tablero/cumplimiento/VENCIDOS': {
      status: 200,
      cuerpo: { indicador: 'VENCIDOS', mes: '2026-12', total: 0, servicios: [] },
    },
    'GET /tablero/tarjetas/VENCIDOS': { status: 200, cuerpo: LISTA_VENCIDOS },
    'GET /tablero/tarjetas/EJECUTADOS_HOY': {
      status: 200,
      cuerpo: { tarjeta: 'EJECUTADOS_HOY', total: 0, servicios: [] },
    },
    'GET /alertas': { status: 200, cuerpo: [] },
    'GET /alertas/instalaciones': { status: 200, cuerpo: [] },
    'GET /alertas/atencion': { status: 200, cuerpo: [] },
    'GET /alertas/documentos': { status: 200, cuerpo: [] },
    'GET /reportes-campo/pendientes': { status: 200, cuerpo: reportes },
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

  it('lista lo que los líderes informaron desde la app (REQ-105)', async () => {
    abrir({ ...USUARIO_DE_PRUEBA, rol: 'GERENCIA' }, TABLERO_TODAS, undefined, [
      {
        id: 5,
        servicioId: 10,
        tipo: 'INCIDENTE',
        descripcion: 'Fuga ficticia controlada',
        cantidad: null,
        estado: 'PENDIENTE',
        respuesta: null,
        ocurridoEn: '2026-03-15T15:00:00.000Z',
        atendidoEn: null,
        archivo: null,
        limiteInforme: '2026-03-16T03:00:00.000Z',
        creadoPor: { id: 8, nombre: 'Líder Demo' },
        atendidoPor: null,
        servicio: {
          id: 10,
          codigoActa: 'ACTA-1',
          instalacion: { razonSocial: 'Cliente Ficticio S.A.' },
        },
      },
    ]);
    const panel = within(
      await screen.findByRole('region', { name: 'Reportes de campo por atender (1)' }),
    );
    expect(panel.getByText('Incidente')).toBeInTheDocument();
    expect(panel.getByText(/Informe escrito vencido/)).toBeInTheDocument();
    expect(panel.getByRole('link', { name: 'Cliente Ficticio S.A.' })).toHaveAttribute(
      'href',
      '/servicios/10?pestana=ejecucion',
    );
  });

  it('muestra servicios asignados, prevalorizado, ejecutado y valorizado en cantidad y USD', async () => {
    abrir({ ...USUARIO_DE_PRUEBA, rol: 'GERENCIA' }, TABLERO_TODAS);

    const seccion = within(
      await screen.findByRole('region', { name: 'Indicadores de producción' }),
    );
    const valor = (titulo: string) =>
      seccion.getByText(titulo, { selector: 'span' }).closest('div')?.textContent;
    expect(valor('Servicios asignados')).toContain('69');
    expect(valor('Servicios asignados')).toContain('USD 17,000.00');
    expect(valor('Cotizado')).toContain('26');
    expect(valor('Cotizado')).toContain('USD 4,000.50');
    expect(valor('Ejecutado')).toContain('15');
    expect(valor('Valorizado')).toContain('6');
    expect(valor('Valorizado')).toContain('USD 4,100.00');
    // REQ-095: cada etapa dice cuánto de lo cargado llegó hasta ahí, y la diferencia va arriba.
    expect(valor('Cotizado')).toContain('38 % de los servicios asignados');
    expect(valor('Valorizado')).toContain('9 % de los servicios asignados');
    expect(valor('Servicios asignados')).not.toContain('de los servicios asignados');
    expect(seccion.getByText('Valorizado frente a cotizado').textContent).toContain('+2.49 %');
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
    expect(celdas('Servicios asignados')).toEqual([
      '21 servicios, USD9,000.00',
      '23 servicios, USD8,000.00',
      '25 servicios, USD0.00',
      '69 servicios, USD17,000.00',
    ]);
    // Ejecutados en cantidad y su ingreso.
    expect(celdas('Ejecutados')[3]).toBe('15 servicios, USD4,100.00');
    expect(celdas('Cotizado')[1]).toContain('2,500.50');
    // Norte supera la tolerancia del 10 %: se anuncia, Lima no.
    expect(celdas('Diferencia')[0]).toBe('+13.33 %, fuera de la tolerancia de 10 %');
    expect(celdas('Diferencia')[1]).toBe('-4.02 %');
  });

  it('dibuja la tendencia de cotizado frente a valorizado con su tabla accesible', async () => {
    abrir({ ...USUARIO_DE_PRUEBA, rol: 'GERENCIA' }, TABLERO_TODAS);

    const figura = within(
      await screen.findByRole('figure', { name: /Cotizado frente a valorizado/ }),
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
    // REQ-162: la cabecera es azul marino; el gris del texto secundario ahí no se lee.
    for (const th of tabla.getAllByRole('columnheader')) {
      expect(th).not.toHaveClass('text-muted-foreground');
    }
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

  it('REQ-109: «Gestión del mes» dibuja los seis gráficos en el orden del Planificador', async () => {
    abrir({ ...USUARIO_DE_PRUEBA, rol: 'GERENCIA' }, TABLERO_TODAS);
    const seccion = within(
      await screen.findByRole('region', { name: 'Gestión del mes: diciembre de 2026' }),
    );
    const figura = (name: string) => within(seccion.getByRole('figure', { name }));
    expect(seccion.getAllByRole('figure')).toHaveLength(6);

    const porBase = figura('Programados y ejecutados por base');
    expect(porBase.getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual([
      'Norte: 15 programados',
      'Norte: 12 ejecutados',
      'Norte: 10 pendientes',
      'Lima: 13 programados',
      'Lima: 9 ejecutados',
      'Lima: 10 pendientes',
      'Sur: 12 programados',
      'Sur: 9 ejecutados',
      'Sur: 10 pendientes',
    ]);

    // Estados: con su % del total; «Pendiente» y «Ejecutado en otro mes», solo cuando hay alguno.
    const estados = figura('Estado de los servicios del mes');
    expect(estados.getAllByRole('listitem').map((f) => f.textContent)).toEqual([
      'Ejecutado3073.2 %',
      'Programado819.5 %',
      'Reprogramado24.9 %',
      'Observado00 %',
      'Cancelado12.4 %',
    ]);

    // Los pendientes sin fecha van aparte, con los vencidos.
    expect(estados.getByRole('button', { name: /^Sin programar/ })).toHaveTextContent(
      /19 servicios\s*7 vencidos/,
    );

    // Por semana: el % va escrito sobre las barras; sin programados no hay %.
    const semanas = figura('Avance semanal');
    expect(semanas.getByText('S50').closest('li')).toHaveTextContent('Cumplimiento: 90 %');
    expect(semanas.getByText('S50').closest('li')).toHaveTextContent('7 al 13');
    expect(semanas.getByText('S49').closest('li')).toHaveTextContent('Cumplimiento: —');

    const actividades = figura('Servicios por actividad');
    expect(actividades.getByText('Rotación').closest('li')).toHaveTextContent(
      'Sin servicios en el mes',
    );
    const cuadrillas = figura('Servicios por cuadrilla');
    expect(cuadrillas.getByRole('button', { name: 'Norte C-1: 25 programados' })).toBeVisible();
    expect(cuadrillas.getByRole('button', { name: 'Por asignar: 1 programado' })).toBeVisible();

    // Curva S (REQ-088): por día del mes; los días que no llegan no tienen ejecutado.
    const curva = within(seccion.getByRole('figure', { name: /curva S/ }));
    expect(curva.getByRole('button', { name: 'Por día' })).toHaveAttribute('aria-pressed', 'true');
    let filas = curva.getAllByRole('row');
    expect(filas).toHaveLength(32);
    expect(filas[1]).toHaveTextContent('01/12/2026' + '2' + '1');
    expect(filas[18]).toHaveTextContent('18/12/2026' + '36' + 'Aún no llega');
    // Por mes: los doce meses del año, acumulados.
    await userEvent.click(curva.getByRole('button', { name: 'Por mes' }));
    filas = curva.getAllByRole('row');
    expect(filas).toHaveLength(13);
    expect(filas[1]).toHaveTextContent('Enero de 2026' + '30' + '25');
    expect(filas[12]).toHaveTextContent('Diciembre de 2026' + '360' + '300');
    expect(curva.getByText(/por mes de 2026/)).toBeInTheDocument();
  });

  it('REQ-109: cada barra abre la lista de sus servicios', async () => {
    const simulacion = abrir({ ...USUARIO_DE_PRUEBA, rol: 'GERENCIA' }, TABLERO_TODAS);
    const seccion = within(await screen.findByRole('region', { name: /^Gestión del mes: / }));
    const casos: [RegExp | string, string, string][] = [
      ['Norte: 15 programados', 'Programados del mes: Norte', `PROGRAMADOS?baseId=${NORTE.id}`],
      [
        'Semana 50: 20 programados',
        'Programados del mes: Semana 50',
        'PROGRAMADOS?semana=2026-12-07',
      ],
      [
        'Mantenimiento preventivo: 40 programados',
        'Programados del mes: Mantenimiento preventivo',
        'PROGRAMADOS?actividadId=1',
      ],
      [
        'Cuadrilla armada: 14 programados',
        'Programados del mes: Cuadrilla armada',
        'PROGRAMADOS?cuadrilla=ARMADA',
      ],
      [/^Cancelado/, 'Servicios del mes: Cancelado', 'DEL_MES?estadoMes=CANCELADO'],
      [/^Sin programar/, 'Pendientes sin programar', 'SIN_PROGRAMAR'],
    ];
    for (const [barra, titulo, url] of casos) {
      await userEvent.click(seccion.getByRole('button', { name: barra }));
      const dialogo = within(await screen.findByRole('dialog', { name: titulo }));
      expect(await dialogo.findByRole('link', { name: 'ACTA-FICT-101' })).toBeVisible();
      expect(pedidos(simulacion, `/tablero/cumplimiento/${url}`)).toHaveLength(1);
      await userEvent.keyboard('{Escape}');
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    }
  });

  it('REQ-109: sin servicios programados lo dice en lugar de dibujar gráficos vacíos', async () => {
    abrir({ ...USUARIO_DE_PRUEBA, rol: 'GERENCIA' }, TABLERO_TODAS, {
      ...CUMPLIMIENTO,
      curva: { dias: [], meses: [] },
      graficos: {
        ...CUMPLIMIENTO.graficos,
        estados: CUMPLIMIENTO.graficos.estados.map((e) => ({ ...e, cantidad: 0 })),
      },
    });
    const seccion = within(await screen.findByRole('region', { name: /^Gestión del mes: / }));
    expect(
      seccion.getByText(/Aún no hay servicios programados en diciembre de 2026/),
    ).toBeVisible();
    expect(seccion.queryByRole('figure')).not.toBeInTheDocument();
    // Los que esperan fecha se ven igual: son los que hay que programar.
    expect(seccion.getByRole('button', { name: /^Sin programar/ })).toBeVisible();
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
  it('REQ-066: muestra los indicadores de cumplimiento del mes, por base y con su avance', async () => {
    abrir({ ...USUARIO_DE_PRUEBA, rol: 'GERENCIA' }, TABLERO_TODAS);

    const seccion = within(
      await screen.findByRole('region', { name: 'Cumplimiento de diciembre de 2026' }),
    );
    const boton = (nombre: RegExp) => seccion.getByRole('button', { name: nombre });
    expect(boton(/^Programados/)).toHaveTextContent('40');
    expect(boton(/^Ejecutados a tiempo/)).toHaveTextContent('80 %');
    expect(boton(/^Ejecutados a tiempo/)).toHaveTextContent('24 de 30, hasta su fecha límite');
    expect(boton(/^Ejecutados\s?30/)).toHaveTextContent('De los programados, culminados en el mes');
    expect(boton(/^Cumplimiento/)).toHaveTextContent('75 %');
    expect(boton(/^Cumplimiento/)).toHaveTextContent('30 de 40 programados');
    expect(boton(/^Pendientes/)).toHaveTextContent('10');
    expect(boton(/^Reprogramaciones/)).toHaveTextContent('6');
    expect(boton(/^Vencido acumulado/)).toHaveTextContent('7');
    // Semáforo (REQ-162). De lo que ya debía estar ejecutado al 17 (34), van 17: 50 %, bajo.
    expect(boton(/^Cumplimiento/)).toHaveAttribute('data-tono', 'ROJO');
    expect(boton(/^Cumplimiento/)).toHaveTextContent('Bajo: 50 % a la fecha');
    expect(boton(/^Ejecutados a tiempo/)).toHaveAttribute('data-tono', 'AMBAR');
    expect(boton(/^Ejecutados a tiempo/)).toHaveTextContent('Regular');
    expect(boton(/^Programados/)).toHaveAttribute('data-tono', 'AZUL');
    expect(boton(/^Pendientes/)).toHaveAttribute('data-tono', 'AMBAR');
    expect(boton(/^Vencido acumulado/)).toHaveAttribute('data-tono', 'ROJO');
    // Siete indicadores.
    expect(seccion.getAllByRole('button')).toHaveLength(7);
    // Sin mes elegido, el actual.
    expect(seccion.getByText(/mes actual; elige otro arriba/)).toBeInTheDocument();

    // Reprogramaciones por causa, de mayor a menor.
    const causas = within(seccion.getByRole('figure', { name: /Reprogramaciones por causa/ }));
    expect(causas.getAllByRole('rowheader').map((c) => c.textContent)).toEqual([
      'Clima adverso' + 'Externo',
      'Cliente no disponible' + 'Cliente final',
    ]);

    // Por base: una columna por base y el total.
    const porBase = within(seccion.getByRole('region', { name: 'Por base' }));
    expect(porBase.getAllByRole('columnheader').map((c) => c.textContent)).toEqual([
      'Indicador',
      'Norte',
      'Lima',
      'Sur',
      'Total',
    ]);
    expect(porBase.getByRole('row', { name: /^Cumplimiento/ })).toHaveTextContent(
      'Cumplimiento80 %69.2 %75 %75 %',
    );
  });

  it('REQ-066: cada indicador abre la lista de sus servicios con el mismo filtro', async () => {
    const simulacion = abrir({ ...USUARIO_DE_PRUEBA, rol: 'GERENCIA' }, TABLERO_TODAS);
    const seccion = within(
      await screen.findByRole('region', { name: 'Cumplimiento de diciembre de 2026' }),
    );

    await userEvent.click(seccion.getByRole('button', { name: /^Cumplimiento/ }));
    const dialogo = within(await screen.findByRole('dialog', { name: 'Programados del mes' }));
    expect(
      await dialogo.findByText('2 servicios · Diciembre de 2026 · Todos los lotes · mes actual'),
    ).toBeVisible();
    expect(dialogo.getByText(/El % de cumplimiento se calcula con estos servicios/)).toBeVisible();
    const fila = dialogo.getByRole('link', { name: 'ACTA-FICT-101' }).closest('tr')!;
    expect(fila).toHaveTextContent('09/12/2026');
    expect(fila).toHaveTextContent('10/12/2026');
    expect(within(fila).getByText('No')).toHaveClass('text-alerta-vencido');
    const sinFecha = dialogo.getByRole('link', { name: 'ACTA-FICT-102' }).closest('tr')!;
    expect(sinFecha).toHaveTextContent('Sin fecha límite');
    expect(pedidos(simulacion, '/tablero/cumplimiento/PROGRAMADOS')).toHaveLength(1);

    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await userEvent.click(seccion.getByRole('button', { name: /^Vencido acumulado/ }));
    const vacia = within(await screen.findByRole('dialog', { name: 'Vencido acumulado' }));
    expect(await vacia.findByText('No hay servicios vencidos al corte.')).toBeVisible();

    // Con un lote elegido, el resumen y las listas lo usan.
    await userEvent.keyboard('{Escape}');
    await userEvent.click(screen.getByRole('combobox', { name: 'Lote' }));
    await userEvent.click(await screen.findByRole('option', { name: 'L-20261128-01' }));
    await waitFor(() =>
      expect(pedidos(simulacion, '/tablero/cumplimiento?loteId=7').length).toBe(1),
    );
  });

  it('REQ-066: un analista ve su base sin la tabla por base', async () => {
    abrir(USUARIO_DE_PRUEBA, TABLERO_ANALISTA, {
      ...CUMPLIMIENTO,
      porBase: [CUMPLIMIENTO.porBase[1]],
      porCausa: [],
      total: resumenCumplimiento({
        programados: 0,
        ejecutados: 0,
        cumplimiento: null,
        aTiempo: 0,
        porcentajeATiempo: null,
      }),
    });
    const seccion = within(
      await screen.findByRole('region', { name: 'Cumplimiento de diciembre de 2026' }),
    );
    expect(seccion.getByRole('button', { name: /^Cumplimiento/ })).toHaveTextContent('—');
    expect(seccion.queryByRole('region', { name: 'Por base' })).not.toBeInTheDocument();
    expect(seccion.getByText('No hay reprogramaciones en el mes.')).toBeInTheDocument();
  });
});
