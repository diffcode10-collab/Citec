import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '@/lib/auth';
import { crearQueryClient } from '@/lib/query';
import { establecerSesion } from '@/lib/sesion';
import { simularApi, USUARIO_DE_PRUEBA } from '@/test/api-simulada';
import { PaginaReportes } from './index';

const HOY = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(new Date());

function mesActual() {
  const [anio, mes] = HOY.split('-').map(Number) as [number, number];
  const ultimo = new Date(Date.UTC(anio, mes, 0)).getUTCDate();
  return {
    desde: `${HOY.slice(0, 8)}01`,
    hasta: `${HOY.slice(0, 8)}${String(ultimo).padStart(2, '0')}`,
  };
}

const REPORTES = [
  {
    codigo: 'servicios',
    nombre: 'Servicios',
    descripcion: 'Bolsa de servicios con estado y montos de control.',
    ruta: '/reportes/servicios.xlsx',
    fechaFiltro: 'Fecha de asignación',
  },
  {
    codigo: 'diferencias',
    nombre: 'Diferencias',
    descripcion: 'Diferencias registradas, con su motivo.',
    ruta: '/reportes/diferencias.xlsx',
    fechaFiltro: 'Fecha de registro de la diferencia',
  },
];

const BASES = [
  { id: 2, codigo: 'CTL', nombre: 'Lima' },
  { id: 3, codigo: 'CTS', nombre: 'Sur' },
];

let clic: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  Object.defineProperty(URL, 'createObjectURL', {
    configurable: true,
    value: vi.fn(() => 'blob:prueba'),
  });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
  clic = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

function abrir(extra: Parameters<typeof simularApi>[0] = {}) {
  const fetchSimulado = simularApi({
    'GET /reportes': { status: 200, cuerpo: REPORTES },
    'GET /bases': { status: 200, cuerpo: BASES },
    'GET /reportes/servicios.xlsx': { status: 200, cuerpo: 'xlsx' },
    ...extra,
  });
  establecerSesion('token', { ...USUARIO_DE_PRUEBA, rol: 'COORDINACION', bases: [] });
  render(
    <QueryClientProvider client={crearQueryClient()}>
      <AuthProvider>
        <PaginaReportes />
      </AuthProvider>
    </QueryClientProvider>,
  );
  return fetchSimulado;
}

function llamadaA(fetchSimulado: ReturnType<typeof simularApi>, ruta: string) {
  return fetchSimulado.mock.calls.find(([url]) => String(url).startsWith(`/api${ruta}`));
}

describe('Reportes', () => {
  it('lista los reportes con su descripción y el mes actual como rango por defecto', async () => {
    abrir();

    expect(await screen.findByRole('heading', { name: 'Servicios' })).toBeInTheDocument();
    expect(
      screen.getByText('Bolsa de servicios con estado y montos de control.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Diferencias' })).toBeInTheDocument();
    const { desde, hasta } = mesActual();
    expect(screen.getByLabelText('Desde')).toHaveValue(desde);
    expect(screen.getByLabelText('Hasta')).toHaveValue(hasta);
  });

  it('descarga el Excel con el token y los filtros en la URL', async () => {
    const fetchSimulado = abrir();
    const { hasta } = mesActual();

    await screen.findByRole('heading', { name: 'Servicios' });
    fireEvent.change(screen.getByLabelText('Desde'), { target: { value: '2026-01-05' } });
    await userEvent.click(screen.getByRole('button', { name: /Descargar Excel de Servicios/ }));

    await waitFor(() => expect(clic).toHaveBeenCalledTimes(1));
    const llamada = llamadaA(fetchSimulado, '/reportes/servicios.xlsx');
    expect(String(llamada?.[0])).toBe(
      `/api/reportes/servicios.xlsx?desde=2026-01-05&hasta=${hasta}`,
    );
    expect(new Headers(llamada?.[1]?.headers).get('Authorization')).toBe('Bearer token');
  });

  it('filtra por la base elegida', async () => {
    const fetchSimulado = abrir();

    await screen.findByRole('heading', { name: 'Servicios' });
    await userEvent.click(screen.getByRole('combobox', { name: 'Base' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Sur' }));
    await userEvent.click(screen.getByRole('button', { name: /Descargar Excel de Servicios/ }));

    await waitFor(() => expect(clic).toHaveBeenCalledTimes(1));
    expect(String(llamadaA(fetchSimulado, '/reportes/servicios.xlsx')?.[0])).toContain('baseId=3');
  });

  it('muestra el error de la API junto al reporte si la descarga falla', async () => {
    abrir({
      'GET /reportes/diferencias.xlsx': {
        status: 403,
        cuerpo: { statusCode: 403, message: 'No tienes acceso a esa base' },
      },
    });

    await screen.findByRole('heading', { name: 'Diferencias' });
    await userEvent.click(screen.getByRole('button', { name: /Descargar Excel de Diferencias/ }));

    expect(await screen.findByText('No tienes acceso a esa base')).toBeInTheDocument();
    expect(clic).not.toHaveBeenCalled();
  });
});
