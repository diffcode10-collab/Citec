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
  const [segunda, setSegunda] = useState(false);
  const [cantidad, setCantidad] = useState(1);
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
            <input aria-label="Cantidad" value={cantidad} readOnly />
            <button type="button" onClick={() => setCantidad((n) => n + 1)}>
              Sumar
            </button>
            <button
              type="button"
              onClick={() => {
                setAbierta(false);
                setSegunda(true);
              }}
            >
              Seguir con otra
            </button>
            <BarraAcciones textoConfirmar="Guardar" />
          </form>
        </PantallaFormulario>
      ) : null}
      {segunda ? (
        <PantallaFormulario titulo="Segunda pantalla" onCerrar={() => setSegunda(false)}>
          <p>Otra</p>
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

  it('un botón que cambia un dato también cuenta como cambio sin guardar', async () => {
    const { usuario } = abrir();
    await usuario.click(await screen.findByRole('button', { name: 'Abrir' }));
    await usuario.click(within(await pantalla()).getByRole('button', { name: 'Sumar' }));
    await act(async () => new Promise<void>((listo) => requestAnimationFrame(() => listo())));
    await usuario.click(screen.getByRole('button', { name: 'Volver' }));
    await usuario.click(await screen.findByRole('button', { name: 'Salir sin guardar' }));
    await waitFor(() => expect(screen.queryByRole('region')).not.toBeInTheDocument());
    await waitFor(() => expect(historial!.location.state).not.toHaveProperty('pantallas'));
  });

  it('al pasar de una pantalla a otra usa la misma entrada: un solo «Atrás» vuelve a la lista', async () => {
    const { history, usuario } = abrir();
    const abridor = await screen.findByRole('button', { name: 'Abrir' });
    const entradas = history.length;
    await usuario.click(abridor);
    await usuario.click(within(await pantalla()).getByRole('button', { name: 'Seguir con otra' }));
    await screen.findByRole('region', { name: 'Segunda pantalla' });
    // Da tiempo a que se cumpla el retiro de la primera: no debe cerrar la segunda.
    await act(async () => new Promise((listo) => setTimeout(listo, 20)));
    expect(screen.getByRole('region', { name: 'Segunda pantalla' })).toBeInTheDocument();
    expect(history.length).toBe(entradas + 1);

    await atras(history);
    await waitFor(() => expect(screen.queryByRole('region')).not.toBeInTheDocument());
    expect(history.location.state).not.toHaveProperty('pantallas');
    await waitFor(() => expect(abridor).toHaveFocus());
  });

  it('si sigue abierta después de guardar, pregunta solo cuando quedan cambios', async () => {
    const usuario = userEvent.setup();
    function QueSigueAbierta() {
      const [abierta, setAbierta] = useState(true);
      const [texto, setTexto] = useState('');
      const [guardado, setGuardado] = useState('');
      if (!abierta) return <p>Cerrada</p>;
      return (
        <PantallaFormulario
          titulo="Registro"
          hayCambios={texto !== guardado}
          onCerrar={() => setAbierta(false)}
        >
          <input aria-label="Nota" value={texto} onChange={(e) => setTexto(e.target.value)} />
          <button type="button" onClick={() => setGuardado(texto)}>
            Guardar
          </button>
        </PantallaFormulario>
      );
    }
    render(<QueSigueAbierta />);
    await usuario.type(screen.getByLabelText('Nota'), 'Pagado');
    await usuario.click(screen.getByRole('button', { name: 'Volver' }));
    await usuario.click(await screen.findByRole('button', { name: 'Seguir editando' }));
    await usuario.click(screen.getByRole('button', { name: 'Guardar' }));
    await usuario.click(screen.getByRole('button', { name: 'Volver' }));
    expect(await screen.findByText('Cerrada')).toBeInTheDocument();
  });
});
