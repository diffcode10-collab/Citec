import { createMemoryHistory } from '@tanstack/react-router';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { App } from '@/App';
import { crearQueryClient } from '@/lib/query';
import { crearRouter } from '@/router';
import { simularApi, USUARIO_DE_PRUEBA } from '@/test/api-simulada';

const TIPOS = [{ tipo: 'CODIGO_SERVICIO', nombre: 'Códigos de servicio', cantidad: 1, activos: 1 }];

const ITEMS = [
  {
    id: 1,
    tipo: 'CODIGO_SERVICIO',
    codigo: 'DC',
    nombre: 'Despacho',
    descripcion: null,
    orden: 0,
    activo: true,
    creadoEn: '2026-01-01T00:00:00.000Z',
    enUso: false,
  },
];

function abrir(usuario: typeof USUARIO_DE_PRUEBA | Record<string, unknown>) {
  simularApi({
    'POST /auth/refresh': { status: 200, cuerpo: { accessToken: 'token', usuario } },
    'GET /catalogos': { status: 200, cuerpo: TIPOS },
    'GET /catalogos/CODIGO_SERVICIO': { status: 200, cuerpo: ITEMS },
  });
  const router = crearRouter({
    history: createMemoryHistory({ initialEntries: ['/maestros/catalogos'] }),
  });
  render(<App router={router} queryClient={crearQueryClient()} />);
}

describe('Página de catálogos', () => {
  it('lista los valores del catálogo elegido', async () => {
    abrir(USUARIO_DE_PRUEBA);

    expect(await screen.findByRole('heading', { name: 'Catálogos' })).toBeInTheDocument();
    expect(await screen.findByText('Despacho')).toBeInTheDocument();
    expect(screen.getByText('DC')).toBeInTheDocument();
  });

  it('oculta las acciones de administración a un analista', async () => {
    abrir(USUARIO_DE_PRUEBA);

    await screen.findByText('Despacho');
    expect(screen.queryByRole('button', { name: /Nuevo valor/ })).not.toBeInTheDocument();
  });

  it('muestra «Nuevo valor» a un rol administrador', async () => {
    abrir({ ...USUARIO_DE_PRUEBA, rol: 'GERENCIA' });

    expect(await screen.findByRole('button', { name: /Nuevo valor/ })).toBeInTheDocument();
  });
});
