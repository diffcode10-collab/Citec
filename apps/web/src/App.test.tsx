import { createMemoryHistory } from '@tanstack/react-router';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { App } from './App';
import { crearQueryClient } from './lib/query';
import { crearRouter } from './router';
import { simularApi, USUARIO_DE_PRUEBA } from './test/api-simulada';

function abrirApp(ruta: string) {
  const router = crearRouter({ history: createMemoryHistory({ initialEntries: [ruta] }) });
  render(<App router={router} queryClient={crearQueryClient()} />);
  return router;
}

async function ingresar(usuario: string, clave: string) {
  const teclado = userEvent.setup();
  await teclado.type(await screen.findByLabelText('Usuario'), usuario);
  await teclado.type(screen.getByLabelText('Contraseña'), clave);
  await teclado.click(screen.getByRole('button', { name: 'Ingresar' }));
  return teclado;
}

describe('acceso a la app', () => {
  it('lleva al login cuando se abre una ruta protegida sin sesión', async () => {
    simularApi({});

    const router = abrirApp('/maestros/instalaciones');

    expect(await screen.findByRole('heading', { name: 'Iniciar sesión' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/login');
    expect(router.state.location.search).toEqual({ redirect: '/maestros/instalaciones' });
  });

  it('muestra un error cuando las credenciales no son válidas', async () => {
    simularApi({
      'POST /auth/login': {
        status: 401,
        cuerpo: { statusCode: 401, message: 'Credenciales inválidas' },
      },
    });

    const router = abrirApp('/login');
    await ingresar('analista.demo', 'clave-incorrecta');

    expect(await screen.findByRole('alert')).toHaveTextContent('Usuario o contraseña incorrectos');
    expect(router.state.location.pathname).toBe('/login');
    expect(screen.getByLabelText('Contraseña')).toHaveValue('');
  });

  it('pide usuario y contraseña antes de llamar a la API', async () => {
    const api = simularApi({});

    abrirApp('/login');
    const teclado = userEvent.setup();
    await teclado.click(await screen.findByRole('button', { name: 'Ingresar' }));

    expect(await screen.findByText('Escribe tu usuario.')).toBeInTheDocument();
    expect(screen.getByText('Escribe tu contraseña.')).toBeInTheDocument();
    expect(api.mock.calls.some(([url]) => String(url).includes('/auth/login'))).toBe(false);
  });

  it('entra, vuelve a la ruta que se pidió y permite cerrar sesión', async () => {
    simularApi({
      'POST /auth/login': ({ cuerpo }) => {
        expect(cuerpo).toEqual({ usuario: 'analista.demo', clave: 'clave-de-prueba' });
        return { status: 200, cuerpo: { accessToken: 'token-1', usuario: USUARIO_DE_PRUEBA } };
      },
      'POST /auth/logout': { status: 204 },
    });

    const router = abrirApp('/servicios');
    const teclado = await ingresar('analista.demo', 'clave-de-prueba');

    expect(await screen.findByRole('heading', { name: 'Servicios' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/servicios');
    expect(screen.getByRole('link', { name: 'Servicios' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByText('Analista')).toBeInTheDocument();

    await teclado.click(screen.getByRole('button', { name: /Cuenta de Ana Lista Demo/ }));
    await teclado.click(await screen.findByRole('menuitem', { name: 'Cerrar sesión' }));

    expect(await screen.findByRole('heading', { name: 'Iniciar sesión' })).toBeInTheDocument();
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'));
  });

  it('recupera la sesión con la cookie de refresco al abrir la app', async () => {
    simularApi({
      'POST /auth/refresh': {
        status: 200,
        cuerpo: { accessToken: 'token-2', usuario: USUARIO_DE_PRUEBA },
      },
    });

    abrirApp('/admin/bitacora');

    expect(await screen.findByRole('heading', { name: 'Bitácora' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Iniciar sesión' })).not.toBeInTheDocument();
  });
});
