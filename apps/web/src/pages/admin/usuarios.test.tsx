import { createMemoryHistory } from '@tanstack/react-router';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { App } from '@/App';
import { crearQueryClient } from '@/lib/query';
import { crearRouter } from '@/router';
import { simularApi, USUARIO_DE_PRUEBA } from '@/test/api-simulada';

const ADMINISTRATIVO = {
  codigo: 'ADMINISTRATIVO',
  nombre: 'Control de cobro',
  descripcion: 'Control de cobro por servicio.',
  roles: ['GERENCIA', 'COORDINACION', 'ADMINISTRACION'],
};
const GASTOS = {
  codigo: 'GASTOS',
  nombre: 'Gastos',
  descripcion: 'Rendición de viáticos.',
  roles: ['GERENCIA', 'COORDINACION', 'ADMINISTRACION', 'ANALISTA'],
};
const MATRIZ = { rolFijo: 'GERENCIA', modulos: [ADMINISTRATIVO, GASTOS] };

function abrir(rol: 'GERENCIA' | 'COORDINACION') {
  const cambios: unknown[] = [];
  simularApi({
    'POST /auth/refresh': {
      status: 200,
      cuerpo: { accessToken: 'token', usuario: { ...USUARIO_DE_PRUEBA, rol } },
    },
    'GET /usuarios': { status: 200, cuerpo: [] },
    'GET /bases': { status: 200, cuerpo: [{ id: 1, codigo: 'CTL', nombre: 'Lima' }] },
    'GET /personas': { status: 200, cuerpo: [] },
    'GET /permisos-modulos/mios': { status: 200, cuerpo: { modulos: [] } },
    'GET /permisos-modulos': { status: 200, cuerpo: MATRIZ },
    'PUT /permisos-modulos': ({ cuerpo }) => {
      cambios.push(cuerpo);
      return {
        status: 200,
        cuerpo: {
          ...MATRIZ,
          modulos: [{ ...ADMINISTRATIVO, roles: [...ADMINISTRATIVO.roles, 'ANALISTA'] }, GASTOS],
        },
      };
    },
  });
  const router = crearRouter({
    history: createMemoryHistory({ initialEntries: ['/admin/usuarios'] }),
  });
  render(<App router={router} queryClient={crearQueryClient()} />);
  return cambios;
}

describe('Permisos de módulos (REQ-096)', () => {
  it('Gerencia marca el permiso de un rol y se guarda', async () => {
    const cambios = abrir('GERENCIA');

    const casilla = await screen.findByRole('checkbox', {
      name: 'Analista entra a Control de cobro',
    });
    expect(casilla).not.toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Analista entra a Gastos' })).toBeChecked();
    // Gerencia nunca pierde el acceso.
    expect(screen.getByRole('checkbox', { name: 'Gerencia entra a Gastos' })).toBeDisabled();

    await userEvent.click(casilla);

    expect(await screen.findByText('Analista ahora entra a Control de cobro')).toBeInTheDocument();
    expect(cambios).toEqual([{ rol: 'ANALISTA', modulo: 'ADMINISTRATIVO', permitido: true }]);
  });

  it('Coordinación ve los permisos pero no los cambia', async () => {
    abrir('COORDINACION');

    const casilla = await screen.findByRole('checkbox', {
      name: 'Analista entra a Control de cobro',
    });
    expect(casilla).toBeDisabled();
    expect(screen.getByText(/Solo Gerencia puede cambiarlos/)).toBeInTheDocument();
  });
});

describe('Nuevo usuario en pantalla completa (REQ-163)', () => {
  it('lleva el foco al primer dato que falta y pregunta al salir si solo se eligió una base', async () => {
    abrir('GERENCIA');
    await userEvent.click(await screen.findByRole('button', { name: 'Nuevo usuario' }));
    const pantalla = within(await screen.findByRole('region', { name: 'Nuevo usuario' }));
    await userEvent.click(pantalla.getByRole('button', { name: 'Crear usuario' }));
    await waitFor(() => expect(pantalla.getByLabelText('Usuario')).toHaveFocus());

    await userEvent.click(await pantalla.findByRole('button', { name: 'Lima' }));
    await userEvent.click(pantalla.getByRole('button', { name: 'Cancelar' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Salir sin guardar' }));
    await waitFor(() =>
      expect(screen.queryByRole('region', { name: 'Nuevo usuario' })).not.toBeInTheDocument(),
    );
  });
});
