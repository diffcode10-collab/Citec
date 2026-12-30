import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
} from '@tanstack/react-router';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { App } from '@/App';
import { crearQueryClient } from '@/lib/query';
import type { RouterApp } from '@/router';
import { simularApi, USUARIO_DE_PRUEBA } from '@/test/api-simulada';
import { PaginaRequerimientoMateriales } from './requerimiento';

// Valores ficticios.
const RESULTADO = {
  desde: '2026-11-23',
  hasta: '2026-11-29',
  baseId: null,
  totalServicios: 3,
  serviciosSinValorizacion: 1,
  serviciosSinProgramar: 1,
  fueraDeRango: { cantidad: 2, desde: '2026-11-02', hasta: '2099-02-10' },
  fechaCosto: '2026-11-23',
  tipoCambio: null,
  valorFaltanteUsd: '626.25',
  materialesSinPrecio: 0,
  items: [
    {
      materialId: 1,
      codigo: 'MAT-001',
      descripcion: 'Manguera ficticia 1/2"',
      unidad: 'M',
      cantidadTotal: '1250.5',
      cantidadKit: '12.5',
      servicios: [
        {
          servicioId: 10,
          codigoActa: '60000001MPVINTCTL50000001',
          instalacion: '60000001',
          razonSocial: 'Cliente Uno S.A.C.',
          baseId: 1,
          base: 'CTL',
          fechaProgramada: '2026-11-24',
          versionNumero: 1,
          origen: 'FICHA',
          cantidad: '1000',
        },
        {
          servicioId: 11,
          codigoActa: '60000002MCPINTCTL50000002',
          instalacion: '60000002',
          razonSocial: 'Cliente Dos S.A.C.',
          baseId: 1,
          base: 'CTL',
          fechaProgramada: null,
          versionNumero: 2,
          borrador: true,
          origen: 'FICHA',
          cantidad: '238',
        },
        {
          servicioId: 12,
          codigoActa: '60000003MPVINTCTL50000003',
          instalacion: '60000003',
          razonSocial: 'Cliente Tres S.A.C.',
          baseId: 1,
          base: 'CTL',
          fechaProgramada: '2026-11-26',
          versionNumero: null,
          origen: 'KIT',
          cantidad: '12.5',
        },
      ],
      stockBase: '1000',
      faltante: '250.5',
      valorFaltanteUsd: '626.25',
      solicitar: true,
      porBase: [
        {
          baseId: 1,
          base: 'CTL',
          requerido: '1250.5',
          stock: '1000',
          fechaConteo: '2026-11-20',
          minimo: '100',
          faltante: '250.5',
          valorFaltanteUsd: '626.25',
          bajoMinimo: true,
          solicitar: true,
        },
      ],
    },
    {
      materialId: null,
      codigo: null,
      descripcion: 'Válvula ficticia',
      unidad: 'UND',
      cantidadTotal: '2',
      cantidadKit: '0',
      servicios: [
        {
          servicioId: 11,
          codigoActa: '60000002MCPINTCTL50000002',
          instalacion: '60000002',
          razonSocial: 'Cliente Dos S.A.C.',
          baseId: 1,
          base: 'CTL',
          fechaProgramada: '2026-11-25',
          versionNumero: 2,
          origen: 'FICHA',
          cantidad: '2',
        },
      ],
      stockBase: null,
      faltante: null,
      valorFaltanteUsd: null,
      solicitar: false,
      porBase: [],
    },
  ],
  actividades: [
    {
      descripcion: 'Suministro e instalación de válvula ficticia',
      unidad: 'UND',
      bloque: 'Actividades',
      cantidadTotal: '3',
      servicios: [
        {
          servicioId: 11,
          codigoActa: '60000002MCPINTCTL50000002',
          instalacion: '60000002',
          razonSocial: 'Cliente Dos S.A.C.',
          baseId: 1,
          base: 'CTL',
          fechaProgramada: null,
          dias: [],
          versionNumero: 2,
          borrador: true,
          cantidad: '3',
        },
      ],
    },
  ],
};

/** Router mínimo: la ruta de la página aún no está en el menú. */
function abrir() {
  const simulacion = simularApi({
    'POST /auth/refresh': {
      status: 200,
      cuerpo: { accessToken: 'token', usuario: USUARIO_DE_PRUEBA },
    },
    'GET /bases': { status: 200, cuerpo: [{ id: 1, codigo: 'CTL', nombre: 'Base Central' }] },
    'GET /requerimiento-materiales': { status: 200, cuerpo: RESULTADO },
  });
  const raiz = createRootRoute({ component: Outlet });
  const router = createRouter({
    routeTree: raiz.addChildren([
      createRoute({
        getParentRoute: () => raiz,
        path: '/programacion/requerimiento',
        component: PaginaRequerimientoMateriales,
      }),
      createRoute({ getParentRoute: () => raiz, path: '/servicios/$servicioId' }),
    ]),
    history: createMemoryHistory({ initialEntries: ['/programacion/requerimiento'] }),
  });
  render(<App router={router as unknown as RouterApp} queryClient={crearQueryClient()} />);
  return simulacion;
}

describe('Requerimiento de materiales', () => {
  it('muestra las cantidades agrupadas por material y el aviso de servicios sin valorizar', async () => {
    const simulacion = abrir();
    const usuario = userEvent.setup();

    const tabla = within(
      await screen.findByRole('table', { name: 'Materiales requeridos, agrupados por material' }),
    );
    expect(tabla.getByText('Manguera ficticia 1/2"')).toBeInTheDocument();
    expect(tabla.getByText('1,250.5')).toBeInTheDocument();
    expect(tabla.getByText('Válvula ficticia')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('1 servicio sin prevalorización');

    // La consulta sale con las próximas 4 semanas, desde el lunes de la actual.
    const url = new URL(
      String(simulacion.mock.calls.find(([u]) => String(u).includes('/requerimiento'))?.[0]),
      'http://x',
    );
    const desde = new Date(`${url.searchParams.get('desde')}T00:00:00Z`);
    const hasta = new Date(`${url.searchParams.get('hasta')}T00:00:00Z`);
    expect(desde.getUTCDay()).toBe(1);
    expect((hasta.getTime() - desde.getTime()) / 86_400_000).toBe(27);
    expect(url.searchParams.has('baseId')).toBe(false);

    // El detalle por servicio se despliega en la fila.
    const alternar = tabla.getByRole('button', { name: /servicios de Manguera/ });
    expect(alternar).toHaveAttribute('aria-expanded', 'false');
    await usuario.click(alternar);
    expect(alternar).toHaveAttribute('aria-expanded', 'true');
    const detalle = within(
      tabla.getByRole('table', { name: 'Servicios que requieren Manguera ficticia 1/2"' }),
    );
    // REQ-060: cada servicio se identifica por su código de acta y el nombre de la instalación.
    expect(detalle.getByRole('link', { name: '60000001MPVINTCTL50000001' })).toHaveAttribute(
      'href',
      '/servicios/10',
    );
    expect(detalle.getByText('Cliente Uno S.A.C.')).toBeInTheDocument();
    expect(detalle.getByRole('columnheader', { name: 'Código de acta' })).toBeInTheDocument();
    expect(detalle.queryByRole('columnheader', { name: 'OT' })).not.toBeInTheDocument();
    expect(detalle.getByText('1,000')).toBeInTheDocument();
    expect(detalle.getByText('238')).toBeInTheDocument();
    // REQ-063: el origen dice si la cantidad sale de la ficha o del kit de materiales.
    expect(detalle.getByRole('columnheader', { name: 'Origen' })).toBeInTheDocument();
    expect(detalle.getByText('Ficha v1')).toBeInTheDocument();
    // REQ-141: también lo que sigue en borrador o aún no tiene fecha.
    expect(detalle.getByText('Ficha v2 (borrador)')).toBeInTheDocument();
    expect(detalle.getByText('Sin fecha')).toBeInTheDocument();
    const filaKit = detalle.getByRole('link', { name: '60000003MPVINTCTL50000003' }).closest('tr')!;
    expect(within(filaKit).getByText('Kit de materiales')).toBeInTheDocument();
    expect(within(filaKit).getByText('12.5')).toBeInTheDocument();
  });

  it('lista las actividades de las fichas y permite incluir lo que está fuera del rango (REQ-141)', async () => {
    const simulacion = abrir();
    const tabla = within(
      await screen.findByRole('table', { name: 'Actividades y facilidades por atender' }),
    );
    const fila = tabla.getByText('Suministro e instalación de válvula ficticia').closest('tr')!;
    expect(within(fila).getByText('3')).toBeInTheDocument();
    expect(within(fila).getByRole('link', { name: '60000002MCPINTCTL50000002' })).toHaveAttribute(
      'href',
      '/servicios/11',
    );
    expect(within(fila).getByText(/Sin fecha · Ficha v2 \(borrador\)/)).toBeInTheDocument();
    expect(screen.getByText(/2 servicios programados.*y 1 sin fecha/)).toBeInTheDocument();

    expect(screen.getByText(/Hay 2 servicios con prevalorización/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Incluirlos' }));
    expect(screen.getByLabelText('Desde')).toHaveValue('2026-11-02');
    expect(screen.getByLabelText('Hasta')).toHaveValue('2099-02-10');
    expect(
      simulacion.mock.calls.some(([u]) => String(u).includes('desde=2026-11-02&hasta=2099-02-10')),
    ).toBe(true);
  });

  it('compara con el stock de la base: faltante, su valor en USD y «Solicitar» (REQ-067)', async () => {
    abrir();
    const usuario = userEvent.setup();
    const tabla = within(
      await screen.findByRole('table', { name: 'Materiales requeridos, agrupados por material' }),
    );
    for (const columna of ['Stock base', 'Faltante', 'Valor faltante (USD)', 'Solicitar']) {
      expect(tabla.getByRole('columnheader', { name: columna })).toBeInTheDocument();
    }
    const fila = tabla.getByText('Manguera ficticia 1/2"').closest('tr')!;
    expect(within(fila).getByText('1,000')).toBeInTheDocument();
    expect(within(fila).getByText('250.5')).toBeInTheDocument();
    expect(within(fila).getByText('626.25')).toBeInTheDocument();
    expect(within(fila).getByText('Solicitar')).toBeInTheDocument();
    // Una línea sin material del maestro no se compara con el stock.
    const libre = tabla.getByText('Válvula ficticia').closest('tr')!;
    expect(within(libre).queryByText('Solicitar')).not.toBeInTheDocument();
    expect(screen.getByText(/1 por solicitar/)).toBeInTheDocument();
    expect(screen.getByText('USD 626.25')).toBeInTheDocument();

    // El detalle muestra el stock de cada base.
    await usuario.click(tabla.getByRole('button', { name: /servicios de Manguera/ }));
    const porBase = within(
      tabla.getByRole('table', { name: 'Stock de Manguera ficticia 1/2" por base' }),
    );
    const filaBase = porBase.getByText('CTL').closest('tr')!;
    expect(within(filaBase).getByText('20/11/2026')).toBeInTheDocument();
    expect(within(filaBase).getByText('100')).toBeInTheDocument();
    expect(within(filaBase).getByText('Sí')).toBeInTheDocument();
  });
});
