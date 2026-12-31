import { createMemoryHistory } from '@tanstack/react-router';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { App } from '@/App';
import { crearQueryClient } from '@/lib/query';
import { obtenerSesion } from '@/lib/sesion';
import { crearRouter } from '@/router';
import { simularApi, USUARIO_DE_PRUEBA } from '@/test/api-simulada';

const cero = { cantidad: 0, montoUsd: '0.00' };
const TABLERO = {
  fecha: '2026-11-27',
  mes: null,
  loteId: null,
  bases: [{ id: 2, codigo: 'CTL', nombre: 'Lima' }],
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
  tarjetas: { PENDIENTES: 0, PROGRAMADOS_HOY: 0, VENCEN_HOY: 0, VENCIDOS: 0, EJECUTADOS_HOY: 0 },
  abiertosSinFechaLimite: 0,
  produccion: {
    porBase: [],
    total: {
      actasCargadas: cero,
      prevalorizado: cero,
      ejecutado: cero,
      valorizado: cero,
      diferenciaPorcentaje: null,
    },
  },
  tendencia: [],
  horas: {
    horasEjecutadas: '0.00',
    horasEstimadas: '0.00',
    horasHombre: '0.00',
    serviciosConHoras: 0,
    porActividad: [],
  },
  toleranciaPorcentaje: '10',
};

function abrirApp(ruta: string) {
  const router = crearRouter({ history: createMemoryHistory({ initialEntries: [ruta] }) });
  render(<App router={router} queryClient={crearQueryClient()} />);
  return router;
}

async function llenarFormulario(actual: string, nueva: string, confirmacion = nueva) {
  const teclado = userEvent.setup();
  await teclado.type(await screen.findByLabelText('Contraseña actual'), actual);
  await teclado.type(screen.getByLabelText('Contraseña nueva'), nueva);
  await teclado.type(screen.getByLabelText('Confirma la contraseña nueva'), confirmacion);
  await teclado.click(screen.getByRole('button', { name: 'Cambiar contraseña' }));
  return teclado;
}

describe('Mi cuenta', () => {
  it('se abre desde el menú de usuario y muestra los datos, el rol y la base', async () => {
    simularApi({
      'POST /auth/refresh': {
        status: 200,
        cuerpo: { accessToken: 'token', usuario: USUARIO_DE_PRUEBA },
      },
      'GET /tablero': { status: 200, cuerpo: TABLERO },
      'GET /alertas': { status: 200, cuerpo: [] },
      'GET /alertas/instalaciones': { status: 200, cuerpo: [] },
      'GET /alertas/atencion': { status: 200, cuerpo: [] },
    });
    const router = abrirApp('/');
    const teclado = userEvent.setup();

    await teclado.click(await screen.findByRole('button', { name: /Cuenta de Ana Lista Demo/ }));
    await teclado.click(await screen.findByRole('menuitem', { name: 'Mi cuenta' }));

    expect(await screen.findByRole('heading', { name: 'Mi cuenta' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/cuenta');
    const datos = within(
      screen.getByText('Tus datos').closest('[data-slot="card"]') as HTMLElement,
    );
    expect(datos.getByText('analista.demo')).toBeInTheDocument();
    expect(datos.getByText('Analista')).toBeInTheDocument();
    expect(datos.getByText('Lima')).toBeInTheDocument();
    // Sin cambio obligatorio no hay aviso ni bloqueo.
    expect(screen.queryByText('Cambia tu contraseña para continuar.')).not.toBeInTheDocument();
  });

  it('usa autocomplete de contraseña actual y nueva, y permite mostrar lo escrito', async () => {
    simularApi({
      'POST /auth/refresh': {
        status: 200,
        cuerpo: { accessToken: 'token', usuario: USUARIO_DE_PRUEBA },
      },
    });
    abrirApp('/cuenta');

    const actual = await screen.findByLabelText('Contraseña actual');
    expect(actual).toHaveAttribute('autocomplete', 'current-password');
    expect(actual).toHaveAttribute('type', 'password');
    expect(screen.getByLabelText('Contraseña nueva')).toHaveAttribute(
      'autocomplete',
      'new-password',
    );
    expect(screen.getByLabelText('Confirma la contraseña nueva')).toHaveAttribute(
      'autocomplete',
      'new-password',
    );

    const [mostrar] = screen.getAllByRole('button', { name: 'Mostrar la contraseña' });
    await userEvent.click(mostrar!);
    expect(actual).toHaveAttribute('type', 'text');
  });

  it('valida el largo mínimo y la confirmación antes de llamar a la API', async () => {
    const api = simularApi({
      'POST /auth/refresh': {
        status: 200,
        cuerpo: { accessToken: 'token', usuario: USUARIO_DE_PRUEBA },
      },
    });
    abrirApp('/cuenta');

    await llenarFormulario('clave-actual-1', 'corta', 'otra');

    expect(
      await screen.findByText('La contraseña nueva debe tener al menos 10 caracteres.'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Las contraseñas no coinciden. Escríbela igual en los dos campos.'),
    ).toBeInTheDocument();
    expect(api.mock.calls.some(([url]) => String(url).includes('/auth/cambiar-clave'))).toBe(false);
  });

  it('si la clave actual es incorrecta lo marca en el campo y no cierra la sesión', async () => {
    simularApi({
      'POST /auth/refresh': {
        status: 200,
        cuerpo: { accessToken: 'token', usuario: USUARIO_DE_PRUEBA },
      },
      'POST /auth/cambiar-clave': {
        status: 400,
        cuerpo: { statusCode: 400, message: 'La contraseña actual no es correcta' },
      },
    });
    const router = abrirApp('/cuenta');

    await llenarFormulario('no-es-la-clave', 'clave-nueva-segura');

    expect(await screen.findByText('La contraseña actual no es correcta.')).toBeInTheDocument();
    expect(screen.getByLabelText('Contraseña actual')).toHaveValue('');
    expect(router.state.location.pathname).toBe('/cuenta');
    expect(obtenerSesion().usuario).not.toBeNull();
  });

  it('con debeCambiarClave obliga a ir a /cuenta, bloquea el resto y luego sigue a la ruta pedida', async () => {
    simularApi({
      'POST /auth/login': {
        status: 200,
        cuerpo: {
          accessToken: 'token-1',
          usuario: { ...USUARIO_DE_PRUEBA, debeCambiarClave: true },
        },
      },
      'POST /auth/cambiar-clave': ({ cuerpo }) => {
        expect(cuerpo).toEqual({
          claveActual: 'clave-temporal-1',
          claveNueva: 'clave-nueva-segura',
        });
        return { status: 204 };
      },
    });
    const router = abrirApp('/servicios');
    const teclado = userEvent.setup();
    await teclado.type(await screen.findByLabelText('Usuario'), 'analista.demo');
    await teclado.type(screen.getByLabelText('Contraseña'), 'clave-temporal-1');
    await teclado.click(screen.getByRole('button', { name: 'Ingresar' }));

    expect(await screen.findByText('Cambia tu contraseña para continuar.')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/cuenta');
    // Sin menú mientras tanto y, si intenta otra ruta, vuelve a /cuenta.
    const menu = screen.getByRole('navigation', { name: 'Principal' });
    expect(within(menu).queryByRole('link')).not.toBeInTheDocument();
    await router.navigate({ to: '/servicios' });
    await waitFor(() => expect(router.state.location.pathname).toBe('/cuenta'));

    await llenarFormulario('clave-temporal-1', 'clave-nueva-segura');

    expect(await screen.findByRole('heading', { name: 'Bolsa de servicios' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/servicios');
    expect(obtenerSesion().usuario?.debeCambiarClave).toBe(false);
  });

  it('al recuperar la sesión con debeCambiarClave también lleva a /cuenta', async () => {
    simularApi({
      'POST /auth/refresh': {
        status: 200,
        cuerpo: {
          accessToken: 'token',
          usuario: { ...USUARIO_DE_PRUEBA, debeCambiarClave: true },
        },
      },
    });
    const router = abrirApp('/reportes');

    expect(await screen.findByText('Cambia tu contraseña para continuar.')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/cuenta');
  });
});
