import { createMemoryHistory } from '@tanstack/react-router';
import { render, screen, within } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { App } from '@/App';
import { crearQueryClient } from '@/lib/query';
import { crearRouter } from '@/router';
import { simularApi, USUARIO_DE_PRUEBA } from '@/test/api-simulada';

/**
 * Liquidación con Solgas (REQ-068) fuera de la ficha: el filtro de la bolsa por estado de
 * liquidación y el bloque del panel de inicio que enlaza con las actas por enviar.
 * Valores ficticios.
 */

const BASES = [{ id: 1, codigo: 'CTL', nombre: 'Base Central' }];
const BOLSA_VACIA = { total: 0, pagina: 1, porPagina: 25, datos: [] };

function abrirBolsa(ruta: string, usuario: Record<string, unknown> = { ...USUARIO_DE_PRUEBA }) {
  const simulacion = simularApi({
    'POST /auth/refresh': { status: 200, cuerpo: { accessToken: 'token', usuario } },
    'GET /servicios': { status: 200, cuerpo: BOLSA_VACIA },
    'GET /bases': { status: 200, cuerpo: BASES },
    'GET /actividades': { status: 200, cuerpo: [] },
    'GET /cuadrillas': { status: 200, cuerpo: [] },
    'GET /lotes-importacion': { status: 200, cuerpo: { datos: [] } },
  });
  const router = crearRouter({ history: createMemoryHistory({ initialEntries: [ruta] }) });
  render(<App router={router} queryClient={crearQueryClient()} />);
  return { simulacion, router };
}

const consultas = (simulacion: ReturnType<typeof simularApi>) =>
  simulacion.mock.calls
    .map(([url]) => String(url))
    .filter((url) => /\/api\/servicios(\?|$)/.test(url));

/** El filtro está en «Más filtros» (REQ-156). */
async function abrirMasFiltros(usuario: UserEvent) {
  await usuario.click(await screen.findByRole('button', { name: /^Más filtros/ }));
  return screen.findByRole('combobox', { name: 'Liquidación' });
}

describe('Bolsa: filtro por estado de liquidación (REQ-068)', () => {
  it('filtra por cada estado de liquidación', async () => {
    const { simulacion } = abrirBolsa('/servicios');
    const usuario = userEvent.setup();
    await screen.findByRole('heading', { name: 'Bolsa de servicios' });

    const filtro = await abrirMasFiltros(usuario);
    await vi.waitFor(() => expect(filtro).toHaveTextContent('Cualquier liquidación'));
    await usuario.click(filtro);
    const opciones = await screen.findAllByRole('option');
    expect(opciones.map((o) => o.textContent)).toEqual([
      'Cualquier liquidación',
      'Por enviar',
      'Enviado',
      'Con orden de compra',
      'Con HES',
    ]);
    await usuario.click(screen.getByRole('option', { name: 'Con HES' }));
    await vi.waitFor(() =>
      expect(consultas(simulacion).some((url) => url.includes('liquidacion=CON_HES'))).toBe(true),
    );
  });

  it('abre filtrada desde el enlace del panel y «Limpiar» quita el filtro', async () => {
    const { simulacion, router } = abrirBolsa('/servicios?liquidacion=POR_ENVIAR');
    const usuario = userEvent.setup();

    // Aunque el filtro esté en «Más filtros», su etiqueta avisa que la lista está filtrada.
    expect(
      await screen.findByRole('button', { name: 'Quitar el filtro Liquidación: Por enviar' }),
    ).toBeInTheDocument();
    await vi.waitFor(() =>
      expect(consultas(simulacion).some((url) => url.includes('liquidacion=POR_ENVIAR'))).toBe(
        true,
      ),
    );

    await usuario.click(screen.getByRole('button', { name: 'Limpiar todo' }));
    expect(screen.queryByRole('group', { name: 'Filtros puestos' })).toBeNull();
    await vi.waitFor(() => expect(router.state.location.search).toEqual({}));
    await vi.waitFor(() => expect(consultas(simulacion).at(-1)).not.toContain('liquidacion='));
  });

  it('ignora un estado de liquidación desconocido en la URL', async () => {
    const { simulacion } = abrirBolsa('/servicios?liquidacion=PAGADO');

    const filtro = await abrirMasFiltros(userEvent.setup());
    await vi.waitFor(() => expect(filtro).toHaveTextContent('Cualquier liquidación'));
    await vi.waitFor(() => expect(consultas(simulacion).length).toBeGreaterThan(0));
    expect(consultas(simulacion).some((url) => url.includes('liquidacion='))).toBe(false);
  });

  it('el SOMA no ve el filtro de liquidación (no ve montos)', async () => {
    abrirBolsa('/servicios?liquidacion=POR_ENVIAR', { ...USUARIO_DE_PRUEBA, rol: 'SOMA' });

    await screen.findByRole('heading', { name: 'Bolsa de servicios' });
    await userEvent.click(await screen.findByRole('button', { name: 'Más filtros' }));
    await screen.findByRole('combobox', { name: 'Homologación' });
    expect(screen.queryByRole('combobox', { name: 'Liquidación' })).toBeNull();
  });
});

const ind = (cantidad: number, montoUsd = '0.00') => ({ cantidad, montoUsd });
const RESUMEN = {
  actasCargadas: ind(0),
  prevalorizado: ind(0),
  ejecutado: ind(0),
  valorizado: ind(0),
  diferenciaPorcentaje: null,
};

function tablero(liquidacion?: { actasPorEnviar: number; montoPorLiquidarUsd: string }) {
  return {
    fecha: '2026-12-01',
    mes: null,
    loteId: null,
    bases: BASES,
    lotes: [],
    total: 0,
    porEstado: {
      PENDIENTE: 0,
      PROGRAMADO: 0,
      REPROGRAMADO: 0,
      EJECUTADO: 0,
      OBSERVADO: 0,
      CANCELADO: 0,
    },
    tarjetas: {
      PENDIENTES: 0,
      PROGRAMADOS_HOY: 0,
      VENCEN_HOY: 0,
      VENCIDOS: 0,
      EJECUTADOS_HOY: 0,
    },
    abiertosSinFechaLimite: 0,
    produccion: { porBase: [{ base: BASES[0], ...RESUMEN }], total: RESUMEN },
    tendencia: [],
    horas: {
      horasEjecutadas: '0.00',
      horasEstimadas: '0.00',
      horasHombre: '0.00',
      serviciosConHoras: 0,
      porActividad: [],
    },
    toleranciaPorcentaje: '10',
    ...(liquidacion ? { liquidacion } : {}),
  };
}

function abrirInicio(cuerpo: unknown) {
  simularApi({
    'POST /auth/refresh': {
      status: 200,
      cuerpo: { accessToken: 'token', usuario: { ...USUARIO_DE_PRUEBA, rol: 'COORDINACION' } },
    },
    'GET /tablero': { status: 200, cuerpo },
    'GET /alertas': { status: 200, cuerpo: [] },
    'GET /alertas/instalaciones': { status: 200, cuerpo: [] },
    'GET /alertas/atencion': { status: 200, cuerpo: [] },
    'GET /bases': { status: 200, cuerpo: BASES },
  });
  const router = crearRouter({ history: createMemoryHistory({ initialEntries: ['/'] }) });
  render(<App router={router} queryClient={crearQueryClient()} />);
}

describe('Panel de inicio: liquidación con Solgas (REQ-068)', () => {
  it('muestra las actas por enviar y el monto por liquidar, con enlace a la bolsa', async () => {
    abrirInicio(tablero({ actasPorEnviar: 3, montoPorLiquidarUsd: '1234.50' }));

    const bloque = within(await screen.findByRole('region', { name: 'Liquidación con Solgas' }));
    const cifras = bloque.getAllByRole('definition').map((dd) => dd.textContent);
    expect(cifras).toEqual(['3', 'USD 1,234.50']);
    expect(bloque.getByRole('link', { name: 'Ver actas por enviar' })).toHaveAttribute(
      'href',
      '/servicios?liquidacion=POR_ENVIAR',
    );
  });

  it('sin actas por enviar no muestra el enlace', async () => {
    abrirInicio(tablero({ actasPorEnviar: 0, montoPorLiquidarUsd: '0.00' }));

    const bloque = within(await screen.findByRole('region', { name: 'Liquidación con Solgas' }));
    expect(bloque.getByText('USD 0.00')).toBeInTheDocument();
    expect(bloque.queryByRole('link')).toBeNull();
  });
});
