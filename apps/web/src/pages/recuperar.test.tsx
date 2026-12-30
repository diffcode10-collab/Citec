import { createMemoryHistory } from '@tanstack/react-router';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { App } from '@/App';
import { nombreEquipo } from '@/lib/accesos';
import { crearQueryClient } from '@/lib/query';
import { crearRouter } from '@/router';
import { simularApi, USUARIO_DE_PRUEBA } from '@/test/api-simulada';

function abrir(ruta: string) {
  const router = crearRouter({ history: createMemoryHistory({ initialEntries: [ruta] }) });
  render(<App router={router} queryClient={crearQueryClient()} />);
  return router;
}

const SESION = {
  ip: '10.0.0.1',
  creadaEn: '2026-12-29T15:00:00Z',
  ultimoUsoEn: '2026-12-29T16:00:00Z',
};
const CHROME =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/153.0 Safari/537.36';
const SESIONES = [
  { ...SESION, id: 's1', agente: CHROME, actual: true },
  { ...SESION, id: 's2', agente: 'Dart/3.9 (dart:io)', actual: false },
];

describe('Recuperar contraseña (REQ-128)', () => {
  it('se llega desde el login, envía el usuario y explica qué sigue', async () => {
    simularApi({
      'POST /auth/recuperar': ({ cuerpo }) => {
        expect(cuerpo).toEqual({ usuario: 'analista.demo' });
        return { status: 202, cuerpo: { ok: true } };
      },
    });
    abrir('/login');
    const teclado = userEvent.setup();
    await teclado.click(await screen.findByRole('link', { name: 'Olvidé mi contraseña' }));
    await teclado.type(await screen.findByLabelText('Usuario o correo'), ' analista.demo ');
    await teclado.click(screen.getByRole('button', { name: 'Enviar contraseña temporal' }));

    const titulo = await screen.findByRole('heading', { name: 'Revisa tu correo' });
    expect(titulo).toHaveFocus();
    expect(screen.getByRole('link', { name: 'Ir a iniciar sesión' })).toBeInTheDocument();
  });

  it('muestra el aviso cuando el correo no está configurado', async () => {
    simularApi({
      'POST /auth/recuperar': {
        status: 503,
        cuerpo: { statusCode: 503, message: 'La recuperación por correo todavía no está activa' },
      },
    });
    abrir('/recuperar');
    const teclado = userEvent.setup();
    await teclado.type(await screen.findByLabelText('Usuario o correo'), 'x{Enter}');
    // 503 de la API: su mensaje, no el genérico de servidor caído.
    expect(await screen.findByRole('alert')).toHaveTextContent('todavía no está activa');
  });
});

describe('Sesiones abiertas (REQ-128)', () => {
  it('Mi cuenta lista las sesiones y cierra la de otro equipo', async () => {
    let cerrada = false;
    simularApi({
      'POST /auth/refresh': {
        status: 200,
        cuerpo: { accessToken: 'token', usuario: USUARIO_DE_PRUEBA },
      },
      'GET /auth/sesiones': () => ({ status: 200, cuerpo: cerrada ? [SESIONES[0]] : SESIONES }),
      'POST /auth/sesiones/s2/cerrar': () => {
        cerrada = true;
        return { status: 204 };
      },
    });
    abrir('/cuenta');
    expect(await screen.findByText('Chrome en Windows')).toBeInTheDocument();
    expect(screen.getByText('Esta sesión')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Cerrar la sesión de App de campo' }));
    expect(await screen.findByText('Sesión cerrada')).toBeInTheDocument();
    expect(screen.queryByText('App de campo')).not.toBeInTheDocument();
  });

  it('Usuarios muestra los accesos de una persona y cierra sus sesiones', async () => {
    let cierres = 0;
    simularApi({
      'POST /auth/refresh': {
        status: 200,
        cuerpo: { accessToken: 'token', usuario: { ...USUARIO_DE_PRUEBA, rol: 'GERENCIA' } },
      },
      'GET /usuarios': {
        status: 200,
        cuerpo: [
          {
            id: 7,
            usuario: 'lima.demo',
            nombre: 'Persona Demo',
            rol: 'ANALISTA',
            activo: true,
            bases: [],
          },
        ],
      },
      'GET /permisos-modulos/mios': { status: 200, cuerpo: { modulos: [] } },
      'GET /permisos-modulos': { status: 200, cuerpo: { rolFijo: 'GERENCIA', modulos: [] } },
      'GET /usuarios/7/accesos': {
        status: 200,
        cuerpo: {
          sesiones: [{ ...SESIONES[0], actual: false }],
          registros: [
            {
              id: 1,
              resultado: 'CLAVE_INCORRECTA',
              ip: '10.0.0.1',
              agente: CHROME,
              fecha: SESION.creadaEn,
            },
          ],
        },
      },
      'POST /usuarios/7/cerrar-sesiones': () => {
        cierres += 1;
        return { status: 201, cuerpo: { cerradas: 1 } };
      },
    });
    abrir('/admin/usuarios');
    const teclado = userEvent.setup();
    await teclado.click(await screen.findByRole('button', { name: 'Ver accesos de Persona Demo' }));
    expect(await screen.findByText('Contraseña incorrecta')).toBeInTheDocument();
    await teclado.click(screen.getByRole('button', { name: 'Cerrar sesiones' }));
    const confirmar = await screen.findByRole('alertdialog', { name: 'Cerrar sesiones' });
    await teclado.click(within(confirmar).getByRole('button', { name: 'Cerrar sesiones' }));
    expect(await screen.findByText('Se cerró 1 sesión')).toBeInTheDocument();
    expect(cierres).toBe(1);
  });

  it('nombra el equipo de forma entendible', () => {
    expect(nombreEquipo(CHROME)).toBe('Chrome en Windows');
    expect(nombreEquipo(`${CHROME} Edg/153.0`)).toBe('Edge en Windows');
    expect(nombreEquipo(null)).toBe('Equipo desconocido');
  });
});
