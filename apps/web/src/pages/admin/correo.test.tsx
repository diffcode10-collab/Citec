import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { AuthProvider } from '@/lib/auth';
import { crearQueryClient } from '@/lib/query';
import { establecerSesion } from '@/lib/sesion';
import { simularApi, USUARIO_DE_PRUEBA } from '@/test/api-simulada';
import { PaginaNotificaciones } from './notificaciones';

const SERVIDOR = {
  activo: true,
  host: 'smtp.ejemplo.test',
  puerto: 587,
  usuario: 'avisos@ejemplo.test',
  remitenteNombre: 'CITEC Avisos',
  remitenteCorreo: 'avisos@ejemplo.test',
  tieneClave: true,
  claveLegible: true,
  actualizadoEn: '2026-12-28T15:00:00.000Z',
  actualizadoPor: 'Coordinación Demo',
};
const AVISOS = {
  avisos: [
    {
      tipo: 'FECHA_LIMITE',
      nombre: 'Fecha límite',
      descripcion: 'Servicios por vencer.',
      activo: true,
      correosAdicionales: '',
    },
  ],
  bases: [{ id: 2, codigo: 'CTL', nombre: 'Lima', correoSupervisorSolgas: null }],
};

function abrir(extra: Parameters<typeof simularApi>[0] = {}) {
  const simulada = simularApi({
    'GET /notificaciones': {
      status: 200,
      cuerpo: { total: 0, pagina: 1, porPagina: 50, datos: [] },
    },
    'GET /notificaciones/servidor': {
      status: 200,
      cuerpo: { origen: 'SISTEMA', puertos: [25, 465, 587, 2525], servidor: SERVIDOR },
    },
    'GET /notificaciones/avisos': { status: 200, cuerpo: AVISOS },
    ...extra,
  });
  establecerSesion('token', { ...USUARIO_DE_PRUEBA, rol: 'COORDINACION', bases: [] });
  render(
    <QueryClientProvider client={crearQueryClient()}>
      <AuthProvider>
        <PaginaNotificaciones />
      </AuthProvider>
    </QueryClientProvider>,
  );
  return simulada;
}

describe('Correo configurable (REQ-110)', () => {
  it('muestra la cuenta guardada sin la contraseña y guarda sin enviarla si no se escribió', async () => {
    let enviado: unknown;
    abrir({
      'PUT /notificaciones/servidor': ({ cuerpo }) => {
        enviado = cuerpo;
        return {
          status: 200,
          cuerpo: { origen: 'SISTEMA', puertos: [587], servidor: SERVIDOR },
        };
      },
    });
    await userEvent.click(screen.getByRole('tab', { name: 'Servidor de correo' }));
    expect(await screen.findByLabelText('Servidor SMTP')).toHaveValue('smtp.ejemplo.test');
    expect(screen.getByLabelText('Contraseña')).toHaveValue('');
    expect(screen.getByText(/Hay una guardada/)).toBeInTheDocument();

    const nombre = screen.getByLabelText('Nombre del remitente');
    await userEvent.clear(nombre);
    await userEvent.type(nombre, 'CITEC');
    await userEvent.click(screen.getByRole('button', { name: 'Guardar correo' }));
    await waitFor(() => expect(enviado).toMatchObject({ remitenteNombre: 'CITEC', puerto: 587 }));
    expect(enviado).not.toHaveProperty('clave');
  });

  it('activa y desactiva un aviso, y valida los correos adicionales antes de enviarlos', async () => {
    const enviados: unknown[] = [];
    abrir({
      'PATCH /notificaciones/avisos/FECHA_LIMITE': ({ cuerpo }) => {
        enviados.push(cuerpo);
        return {
          status: 200,
          cuerpo: { ...AVISOS, avisos: [{ ...AVISOS.avisos[0], ...(cuerpo as object) }] },
        };
      },
    });
    await userEvent.click(screen.getByRole('tab', { name: 'Avisos' }));
    await userEvent.click(await screen.findByRole('checkbox', { name: 'Fecha límite' }));
    await waitFor(() => expect(enviados).toEqual([{ activo: false }]));

    const correos = screen.getByLabelText('Con copia a: Fecha límite');
    await userEvent.type(correos, 'jefe@ejemplo.test; malo');
    const formulario = correos.closest('form') as HTMLElement;
    await userEvent.click(within(formulario).getByRole('button', { name: /Guardar/ }));
    expect(await screen.findByText('Revisa: malo')).toBeInTheDocument();
    expect(enviados).toHaveLength(1);

    await userEvent.type(correos, '@ejemplo.test');
    await userEvent.click(within(formulario).getByRole('button', { name: /Guardar/ }));
    await waitFor(() =>
      expect(enviados[1]).toEqual({
        correosAdicionales: 'jefe@ejemplo.test, malo@ejemplo.test',
      }),
    );
  });
});
