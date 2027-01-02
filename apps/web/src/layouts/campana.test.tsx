import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { crearQueryClient } from '@/lib/query';
import type { Rol } from '@/lib/sesion';
import { simularApi } from '@/test/api-simulada';
import { Campana } from './campana';

function montar(rol: Rol, avisos: object[] = []) {
  const simulacion = simularApi({ 'GET /avisos': { status: 200, cuerpo: avisos } });
  const router = createRouter({
    routeTree: createRootRoute({ component: () => <Campana rol={rol} /> }),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  });
  render(
    <QueryClientProvider client={crearQueryClient()}>
      <RouterProvider router={router as never} />
    </QueryClientProvider>,
  );
  return simulacion;
}

describe('Campana de avisos (REQ-147)', () => {
  it('cuenta lo pendiente y lleva a la grúa en B.3', async () => {
    montar('GERENCIA', [
      {
        clave: 'GRUA:10',
        tipo: 'GRUA',
        titulo: 'Grúa por contratar',
        detalle: 'Cliente Ficticio · 000777 · CTL',
        servicioId: 10,
      },
    ]);
    await userEvent.click(await screen.findByRole('button', { name: 'Avisos: 1 pendiente' }));
    expect(await screen.findByRole('link', { name: /Grúa por contratar/ })).toHaveAttribute(
      'href',
      '/servicios/10/prevalorizacion#b3',
    );
  });

  it('REQ-151: el informe por aprobar abre la pestaña Ejecución', async () => {
    montar('ANALISTA', [
      {
        clave: 'INFORME:3',
        tipo: 'INFORME_CAMPO',
        titulo: 'Informe de campo por aprobar',
        detalle: 'Cliente Ficticio · 000777 · CTL',
        servicioId: 10,
      },
    ]);
    await userEvent.click(await screen.findByRole('button', { name: 'Avisos: 1 pendiente' }));
    expect(await screen.findByRole('link', { name: /Informe de campo/ })).toHaveAttribute(
      'href',
      '/servicios/10?pestana=ejecucion',
    );
  });

  it('sin pendientes lo dice, y a quien no recibe avisos no se le muestra', async () => {
    montar('GERENCIA');
    await userEvent.click(await screen.findByRole('button', { name: 'Avisos: nada pendiente' }));
    expect(await screen.findByText('No tienes nada pendiente.')).toBeInTheDocument();
  });

  it('un rol sin avisos ni siquiera los consulta', async () => {
    const simulacion = montar('SOMA');
    await new Promise((listo) => setTimeout(listo, 50));
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(simulacion).not.toHaveBeenCalled();
  });
});
