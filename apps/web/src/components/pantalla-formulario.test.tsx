import {
  createBrowserHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Link,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode, useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cn } from '@/lib/utils';
import {
  BarraAcciones,
  PantallaFormulario,
  ProveedorPantallas,
  usePantallasAbiertas,
} from './pantalla-formulario';

/** Marco mínimo: lo mismo que hace la aplicación con las pantallas. */
function Marco() {
  const [contenedor, setContenedor] = useState<HTMLElement | null>(null);
  return (
    <ProveedorPantallas contenedor={contenedor}>
      <nav>
        <Link to={'/otra' as '/'}>Otra página</Link>
      </nav>
      <Pagina />
      <div ref={setContenedor} />
    </ProveedorPantallas>
  );
}

function Pagina() {
  const tapada = usePantallasAbiertas().length > 0;
  return (
    <div data-testid="pagina" className={cn(tapada && 'invisible')}>
      <Outlet />
    </div>
  );
}

function Lista() {
  const [abierta, setAbierta] = useState(false);
  const [filtro, setFiltro] = useState('');
  return (
    <>
      <h1>Lista</h1>
      <input aria-label="Filtro" value={filtro} onChange={(e) => setFiltro(e.target.value)} />
      <button type="button" onClick={() => setAbierta(true)}>
        Abrir
      </button>
      {abierta ? (
        <PantallaFormulario titulo="Formulario grande" onCerrar={() => setAbierta(false)}>
          <form
            onSubmit={(evento) => {
              evento.preventDefault();
              setAbierta(false);
            }}
          >
            <input aria-label="Nombre" />
            <BarraAcciones textoConfirmar="Guardar" />
          </form>
        </PantallaFormulario>
      ) : null}
    </>
  );
}

function abrir() {
  const raiz = createRootRoute({ component: Marco });
  const ruta = (path: string, component: () => React.ReactNode) =>
    createRoute({ getParentRoute: () => raiz, path, component });
  // El historial del navegador de verdad: el de memoria no pasa por los bloqueos al volver.
  window.history.replaceState(null, '', '/otra');
  window.history.pushState(null, '', '/');
  const history = (historial = createBrowserHistory());
  const router = createRouter({
    routeTree: raiz.addChildren([ruta('/', Lista), ruta('/otra', () => <h1>Otra</h1>)]),
    history,
  });
  render(
    <StrictMode>
      <RouterProvider router={router as never} />
    </StrictMode>,
  );
  return { history, usuario: userEvent.setup() };
}

const pantalla = () => screen.findByRole('region', { name: 'Formulario grande' });
const atras = (history: ReturnType<typeof createBrowserHistory>) => act(async () => history.back());

let historial: ReturnType<typeof createBrowserHistory> | undefined;
afterEach(() => historial?.destroy());

describe('PantallaFormulario (REQ-163)', () => {
  it('cubre la página sin desmontarla y «Atrás» vuelve a ella con su filtro', async () => {
    const { history, usuario } = abrir();
    await usuario.type(await screen.findByLabelText('Filtro'), 'acta');
    const entradas = history.length;
    await usuario.click(screen.getByRole('button', { name: 'Abrir' }));
    await pantalla();
    expect(screen.getByRole('heading', { name: 'Formulario grande' })).toHaveFocus();
    expect(screen.getByTestId('pagina')).toHaveClass('invisible');
    // Una sola entrada en el historial, también en modo estricto.
    expect(history.length).toBe(entradas + 1);

    await atras(history);
    await waitFor(() => expect(screen.queryByRole('region')).not.toBeInTheDocument());
    expect(history.location.pathname).toBe('/');
    expect(screen.getByLabelText('Filtro')).toHaveValue('acta');
    expect(screen.getByTestId('pagina')).not.toHaveClass('invisible');
  });

  it('al cerrar con un botón retira su entrada del historial y devuelve el foco', async () => {
    const { history, usuario } = abrir();
    for (const boton of ['Volver', 'Cancelar', 'Guardar']) {
      const abridor = await screen.findByRole('button', { name: 'Abrir' });
      await usuario.click(abridor);
      await usuario.click(within(await pantalla()).getByRole('button', { name: boton }));
      await waitFor(() => expect(screen.queryByRole('region')).not.toBeInTheDocument());
      await waitFor(() => expect(history.location.state).not.toHaveProperty('pantallas'));
      await waitFor(() => expect(abridor).toHaveFocus());
      expect(history.location.pathname).toBe('/');
    }
  });

  it('con algo escrito pide confirmación antes de salir, por el botón o por el navegador', async () => {
    const { history, usuario } = abrir();
    await usuario.click(await screen.findByRole('button', { name: 'Abrir' }));
    await usuario.type(within(await pantalla()).getByLabelText('Nombre'), 'Ana');

    await usuario.click(screen.getByRole('button', { name: 'Cancelar' }));
    await usuario.click(await screen.findByRole('button', { name: 'Seguir editando' }));
    expect(screen.getByLabelText('Nombre')).toHaveValue('Ana');

    await atras(history);
    await usuario.click(await screen.findByRole('button', { name: 'Seguir editando' }));
    expect(screen.getByLabelText('Nombre')).toHaveValue('Ana');

    await usuario.click(screen.getByRole('link', { name: 'Otra página' }));
    await usuario.click(await screen.findByRole('button', { name: 'Salir sin guardar' }));
    expect(await screen.findByRole('heading', { name: 'Otra' })).toBeInTheDocument();
    expect(screen.queryByRole('region')).not.toBeInTheDocument();
  });
});
