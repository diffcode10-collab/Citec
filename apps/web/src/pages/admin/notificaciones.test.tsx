import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { AuthProvider } from '@/lib/auth';
import { crearQueryClient } from '@/lib/query';
import { establecerSesion, type Rol } from '@/lib/sesion';
import { simularApi, USUARIO_DE_PRUEBA } from '@/test/api-simulada';
import { PaginaNotificaciones } from './notificaciones';

const NOTIFICACIONES = [
  {
    id: 2,
    clave: 'FECHA_LIMITE:1',
    tipo: 'FECHA_LIMITE',
    destinatarios: 'analista@ejemplo.pe,coordinacion@ejemplo.pe',
    asunto: 'Servicios por vencer en Lima',
    cuerpo: '…',
    entidad: 'Base',
    entidadId: '2',
    estado: 'ERROR',
    intentos: 2,
    error: 'Conexión rechazada por el servidor SMTP',
    creadoEn: '2026-11-20T13:00:00.000Z',
    enviadoEn: null,
  },
  {
    id: 1,
    clave: 'VALORIZACION_12H:9',
    tipo: 'VALORIZACION_12H',
    destinatarios: 'analista@ejemplo.pe',
    asunto: 'Plazo de valorización vencido',
    cuerpo: '…',
    entidad: 'Servicio',
    entidadId: '9',
    estado: 'ENVIADA',
    intentos: 1,
    error: null,
    creadoEn: '2026-11-19T13:00:00.000Z',
    enviadoEn: '2026-11-19T13:00:05.000Z',
  },
];

function abrir(rol: Rol = 'COORDINACION', extra: Parameters<typeof simularApi>[0] = {}) {
  const fetchSimulado = simularApi({
    'GET /notificaciones': {
      status: 200,
      cuerpo: { total: 2, pagina: 1, porPagina: 50, datos: NOTIFICACIONES },
    },
    ...extra,
  });
  establecerSesion('token', { ...USUARIO_DE_PRUEBA, rol, bases: [] });
  render(
    <QueryClientProvider client={crearQueryClient()}>
      <AuthProvider>
        <PaginaNotificaciones />
      </AuthProvider>
    </QueryClientProvider>,
  );
  return fetchSimulado;
}

function urlsDe(fetchSimulado: ReturnType<typeof simularApi>, prefijo: string): string[] {
  return fetchSimulado.mock.calls.map(([url]) => String(url)).filter((u) => u.startsWith(prefijo));
}

describe('Notificaciones', () => {
  it('lista los envíos con estado (etiqueta, no solo color), tipo, destinatarios, intentos y error', async () => {
    abrir();

    const fila = (await screen.findByText('Servicios por vencer en Lima')).closest('tr');
    expect(fila).not.toBeNull();
    const enFila = within(fila as HTMLElement);
    expect(enFila.getByText('Error')).toBeInTheDocument();
    expect(enFila.getByText('Fecha límite')).toBeInTheDocument();
    expect(enFila.getByText(/analista@ejemplo\.pe, coordinacion@ejemplo\.pe/)).toBeInTheDocument();
    expect(enFila.getByText('2')).toBeInTheDocument();
    expect(enFila.getByText('Conexión rechazada por el servidor SMTP')).toBeInTheDocument();
    expect(screen.getByText('Enviada')).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Intentos' })).toBeInTheDocument();
    expect(screen.getByText('2 notificaciones')).toBeInTheDocument();
  });

  it('filtra por estado en el servidor y vuelve a la página 1', async () => {
    const fetchSimulado = abrir();

    await screen.findByText('Servicios por vencer en Lima');
    await userEvent.click(screen.getByRole('combobox', { name: 'Estado' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Error' }));

    await waitFor(() =>
      expect(urlsDe(fetchSimulado, '/api/notificaciones?')).toContain(
        '/api/notificaciones?estado=ERROR&pagina=1&porPagina=50',
      ),
    );
  });

  it('ejecuta un proceso a pedido y muestra el resumen que devuelve la API', async () => {
    abrir('GERENCIA', {
      'POST /notificaciones/ejecutar/plazos-12h': {
        status: 200,
        cuerpo: {
          horas: 12,
          revisados: 5,
          marcados: 3,
          notificaciones: { creadas: 2, enviadas: 0, omitidas: 2, conError: 0 },
        },
      },
    });

    await screen.findByText('Servicios por vencer en Lima');
    await userEvent.click(screen.getByRole('button', { name: /Ejecutar ahora: Plazos de 12 h/ }));

    const resultado = await screen.findByText('Resultado de Plazos de 12 h');
    const tarjeta = within(resultado.closest('section') as HTMLElement);
    expect(tarjeta.getByText('Marcados fuera de plazo').nextElementSibling).toHaveTextContent('3');
    expect(tarjeta.getByText('Servicios revisados').nextElementSibling).toHaveTextContent('5');
    expect(tarjeta.getByText('Omitidos').nextElementSibling).toHaveTextContent('2');
  });

  it('el correo de prueba muestra «omitido» con el motivo cuando no hay SMTP', async () => {
    let cuerpoEnviado: unknown;
    abrir('COORDINACION', {
      'POST /notificaciones/prueba': ({ cuerpo }) => {
        cuerpoEnviado = cuerpo;
        return {
          status: 200,
          cuerpo: {
            ...NOTIFICACIONES[1],
            id: 3,
            tipo: 'PRUEBA',
            destinatarios: 'yo@ejemplo.pe',
            estado: 'OMITIDA',
            intentos: 0,
            error: 'SMTP no configurado',
            enviadoEn: null,
          },
        };
      },
    });

    await screen.findByText('Servicios por vencer en Lima');
    await userEvent.click(screen.getByRole('button', { name: 'Enviar correo de prueba' }));
    const dialogo = within(await screen.findByRole('dialog'));
    await userEvent.type(dialogo.getByLabelText('Correo de destino'), 'yo@ejemplo.pe');
    await userEvent.click(dialogo.getByRole('button', { name: 'Enviar' }));

    expect(
      await dialogo.findByText('SMTP no configurado: el correo quedó omitido.'),
    ).toBeInTheDocument();
    expect(dialogo.getByText('Omitida')).toBeInTheDocument();
    expect(cuerpoEnviado).toEqual({ correo: 'yo@ejemplo.pe' });
  });

  it('un rol sin permiso no ve el registro ni consulta la API', async () => {
    const fetchSimulado = abrir('ANALISTA');

    expect(
      await screen.findByText(/Solo Gerencia y Coordinación pueden ver el registro/),
    ).toBeInTheDocument();
    expect(urlsDe(fetchSimulado, '/api/notificaciones')).toHaveLength(0);
  });
});
