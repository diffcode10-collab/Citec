import { createMemoryHistory } from '@tanstack/react-router';
import { render, screen, waitFor, within } from '@testing-library/react';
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
        cuerpo: { statusCode: 401, message: 'Usuario o contraseña incorrectos. Espera' },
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

    expect(await screen.findByRole('heading', { name: 'Bolsa de servicios' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/servicios');
    expect(screen.getByRole('link', { name: 'Bolsa de servicios' })).toHaveAttribute(
      'aria-current',
      'page',
    );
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
        cuerpo: { accessToken: 'token-2', usuario: { ...USUARIO_DE_PRUEBA, rol: 'GERENCIA' } },
      },
    });

    abrirApp('/admin/bitacora');

    expect(await screen.findByRole('heading', { name: 'Bitácora' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Iniciar sesión' })).not.toBeInTheDocument();
  });
});

describe('menú y permisos por rol', () => {
  function abrirComo(rol: string, ruta: string) {
    simularApi({
      'POST /auth/refresh': {
        status: 200,
        cuerpo: { accessToken: 'token', usuario: { ...USUARIO_DE_PRUEBA, rol } },
      },
    });
    return abrirApp(ruta);
  }

  it.each(['PRACTICANTE', 'ALMACEN', 'ANALISTA'])(
    '%s no ve Usuarios ni Bitácora y, si entra por URL, ve un aviso (no un 403)',
    async (rol) => {
      const api = simularApi({
        'POST /auth/refresh': {
          status: 200,
          cuerpo: { accessToken: 'token', usuario: { ...USUARIO_DE_PRUEBA, rol } },
        },
      });
      abrirApp('/admin/bitacora');

      expect(
        await screen.findByRole('heading', { name: 'No tienes acceso a esta pantalla' }),
      ).toBeInTheDocument();
      const menu = screen.getByRole('navigation', { name: 'Principal' });
      // `hidden: true`: también cuenta lo que está en un grupo contraído, que no debe existir.
      const enMenu = { hidden: true } as const;
      expect(within(menu).queryByRole('link', { name: 'Usuarios', ...enMenu })).toBeNull();
      expect(within(menu).queryByRole('link', { name: 'Bitácora', ...enMenu })).toBeNull();
      expect(within(menu).queryByRole('link', { name: 'Notificaciones', ...enMenu })).toBeNull();
      // El tipo de cambio y los parámetros los lee cualquier rol: siguen en Configuración.
      await userEvent.click(within(menu).getByRole('button', { name: 'Configuración' }));
      expect(within(menu).getByRole('link', { name: 'Tipo de cambio' })).toBeInTheDocument();
      expect(within(menu).getByRole('link', { name: 'Parámetros' })).toBeInTheDocument();
      expect(api.mock.calls.some(([url]) => String(url).includes('/bitacora'))).toBe(false);
    },
  );

  it('Coordinación ve Usuarios, Bitácora y Notificaciones en el menú', async () => {
    abrirComo('COORDINACION', '/servicios');

    const menu = await screen.findByRole('navigation', { name: 'Principal' });
    await userEvent.click(await within(menu).findByRole('button', { name: 'Configuración' }));
    expect(await within(menu).findByRole('link', { name: 'Usuarios' })).toBeInTheDocument();
    expect(within(menu).getByRole('link', { name: 'Bitácora' })).toBeInTheDocument();
    expect(within(menu).getByRole('link', { name: 'Notificaciones' })).toBeInTheDocument();
  });

  it.each([
    ['/programacion/nota', 'Nota diaria'],
    ['/programacion/requerimiento', 'Requerimiento'],
  ])('en %s solo se resalta su entrada, no también «Programación»', async (ruta, titulo) => {
    abrirComo('COORDINACION', ruta);

    const menu = await screen.findByRole('navigation', { name: 'Principal' });
    expect(await within(menu).findByRole('link', { name: titulo })).toHaveAttribute(
      'aria-current',
      'page',
    );
    // «Requerimiento» está en Almacén: «Programación» queda en su grupo, contraído (REQ-155).
    expect(
      within(menu).getByRole('link', { name: 'Programación', hidden: true }),
    ).not.toHaveAttribute('aria-current');
    expect(menu.querySelectorAll('[aria-current="page"]')).toHaveLength(1);
  });

  it('REQ-155: ordena el menú por el flujo del trabajo', async () => {
    abrirComo('COORDINACION', '/servicios');

    const menu = await screen.findByRole('navigation', { name: 'Principal' });
    await within(menu).findByRole('button', { name: 'Servicios' });
    const grupos = within(menu)
      .getAllByRole('button')
      .map((boton) => boton.textContent);
    expect(grupos).toEqual([
      'Servicios',
      'Planificación',
      'Almacén',
      'Reportes',
      'Maestros',
      'Configuración',
    ]);
    await userEvent.click(within(menu).getByRole('button', { name: 'Almacén' }));
    expect(within(menu).getByRole('link', { name: 'Entregas y movimientos' })).toBeInTheDocument();
    expect(within(menu).getByRole('link', { name: 'Stock por base' })).toBeInTheDocument();
    expect(within(menu).getByRole('link', { name: 'Requerimiento' })).toBeInTheDocument();
    await userEvent.click(within(menu).getByRole('button', { name: 'Configuración' }));
    expect(within(menu).getByRole('link', { name: 'Tipo de cambio' })).toBeInTheDocument();
  });

  it('REQ-155: un grupo con una sola pantalla visible sale como entrada suelta', async () => {
    // El Analista no ve «Reporte de personal»: le queda solo «Reportes en Excel».
    abrirComo('ANALISTA', '/servicios');

    const menu = await screen.findByRole('navigation', { name: 'Principal' });
    expect(
      await within(menu).findByRole('link', { name: 'Reportes en Excel' }),
    ).toBeInTheDocument();
    expect(within(menu).queryByRole('button', { name: 'Reportes' })).toBeNull();
  });

  it('en Importar de Solgas solo se resalta esa entrada, no también «Alta de servicios»', async () => {
    abrirComo('COORDINACION', '/operaciones/importar');

    const menu = await screen.findByRole('navigation', { name: 'Principal' });
    expect(await within(menu).findByRole('link', { name: 'Importar de Solgas' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(within(menu).getByRole('link', { name: 'Alta de servicios' })).not.toHaveAttribute(
      'aria-current',
    );
    expect(menu.querySelectorAll('[aria-current="page"]')).toHaveLength(1);
  });

  it('las categorías arrancan contraídas salvo la de la pantalla actual y se despliegan a mano', async () => {
    abrirComo('COORDINACION', '/servicios');

    const menu = await screen.findByRole('navigation', { name: 'Principal' });
    const gestion = await within(menu).findByRole('button', { name: 'Servicios' });
    const maestros = within(menu).getByRole('button', { name: 'Maestros' });
    expect(gestion).toHaveAttribute('aria-expanded', 'true');
    expect(maestros).toHaveAttribute('aria-expanded', 'false');
    expect(within(menu).queryByRole('link', { name: 'Materiales' })).toBeNull();

    await userEvent.click(maestros);
    expect(maestros).toHaveAttribute('aria-expanded', 'true');
    expect(within(menu).getByRole('link', { name: 'Materiales' })).toBeInTheDocument();

    await userEvent.click(gestion);
    expect(gestion).toHaveAttribute('aria-expanded', 'false');
    expect(within(menu).queryByRole('link', { name: 'Bolsa de servicios' })).toBeNull();
  });

  it('las iniciales del avatar solo toman letras', async () => {
    simularApi({
      'POST /auth/refresh': {
        status: 200,
        cuerpo: {
          accessToken: 'token',
          usuario: { ...USUARIO_DE_PRUEBA, nombre: 'Julia Ñique (demo)' },
        },
      },
    });
    abrirApp('/servicios');

    const boton = await screen.findByRole('button', { name: /Cuenta de Julia Ñique/ });
    expect(boton).toHaveTextContent(/^JÑ/);
  });
});
