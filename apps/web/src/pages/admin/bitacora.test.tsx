import { createMemoryHistory } from '@tanstack/react-router';
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { App } from '@/App';
import { crearQueryClient } from '@/lib/query';
import { crearRouter } from '@/router';
import { simularApi, USUARIO_DE_PRUEBA } from '@/test/api-simulada';
import { nombreAccion, nombreEntidad, textoLegible } from './bitacora';

describe('Bitácora', () => {
  it('traduce entidades y acciones conocidas', () => {
    expect(nombreEntidad('VersionValorizacion')).toBe('Versión de valorización');
    expect(nombreEntidad('CatalogoItem')).toBe('Valor de catálogo');
    expect(nombreAccion('CERRAR_PRELIMINAR')).toBe('Cierre de la prevalorización');
    expect(nombreAccion('CAMBIO_CLAVE')).toBe('Cambio de contraseña');
  });

  it('convierte en texto legible los nombres que no conoce', () => {
    expect(textoLegible('OrdenDeCompra')).toBe('Orden de compra');
    expect(textoLegible('ENVIO_MASIVO')).toBe('Envio masivo');
    expect(nombreEntidad('NuevaEntidad')).toBe('Nueva entidad');
    expect(nombreAccion('ACCION_NUEVA')).toBe('Accion nueva');
  });

  it('lista los movimientos con etiquetas legibles', async () => {
    simularApi({
      'POST /auth/refresh': {
        status: 200,
        cuerpo: { accessToken: 'token', usuario: { ...USUARIO_DE_PRUEBA, rol: 'GERENCIA' } },
      },
      'GET /bitacora': {
        status: 200,
        cuerpo: {
          total: 1,
          pagina: 1,
          porPagina: 50,
          datos: [
            {
              id: '1',
              entidad: 'VersionValorizacion',
              entidadId: '7',
              accion: 'CERRAR_PRELIMINAR',
              antes: null,
              despues: null,
              motivo: null,
              usuarioId: 1,
              fecha: '2026-11-27T15:00:00.000Z',
              usuario: { id: 1, usuario: 'ana', nombre: 'Ana Prueba' },
            },
          ],
        },
      },
    });
    const router = crearRouter({
      history: createMemoryHistory({ initialEntries: ['/admin/bitacora'] }),
    });
    render(<App router={router} queryClient={crearQueryClient()} />);

    const fila = (await screen.findByText('Ana Prueba')).closest('tr') as HTMLElement;
    expect(within(fila).getByText('Versión de valorización')).toBeInTheDocument();
    expect(within(fila).getByText('Cierre de la prevalorización')).toBeInTheDocument();
    expect(screen.queryByText('VersionValorizacion')).not.toBeInTheDocument();
    expect(screen.queryByText('CERRAR_PRELIMINAR')).not.toBeInTheDocument();
  });
});
