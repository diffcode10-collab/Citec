import { createMemoryHistory } from '@tanstack/react-router';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { App } from '@/App';
import { crearQueryClient } from '@/lib/query';
import { crearRouter } from '@/router';
import { simularApi, USUARIO_DE_PRUEBA } from '@/test/api-simulada';
import { nombreGrupo } from './parametros';

const parametro = (clave: string, grupo: string, nombre: string) => ({
  clave,
  grupo,
  nombre,
  descripcion: null,
  tipo: 'NUMERO',
  valor: '1',
  actualizadoEn: '2026-11-27T10:00:00.000Z',
});

describe('Parámetros', () => {
  it('traduce las claves de grupo y arma un nombre legible para las desconocidas', () => {
    expect(nombreGrupo('calculo')).toBe('Cálculo');
    expect(nombreGrupo('alertas')).toBe('Alertas');
    expect(nombreGrupo('programacion')).toBe('Programación');
    expect(nombreGrupo('cotizacion')).toBe('Cotización');
    expect(nombreGrupo('tipo_de_cambio')).toBe('Tipo de cambio');
  });

  it('muestra los títulos de grupo con nombre legible, no la clave cruda', async () => {
    simularApi({
      'POST /auth/refresh': {
        status: 200,
        cuerpo: { accessToken: 'token', usuario: USUARIO_DE_PRUEBA },
      },
      'GET /parametros': {
        status: 200,
        cuerpo: [
          { grupo: 'calculo', parametros: [parametro('IGV', 'calculo', 'IGV (%)')] },
          {
            grupo: 'programacion',
            parametros: [parametro('CAP', 'programacion', 'Servicios por cuadrilla')],
          },
        ],
      },
    });
    const router = crearRouter({
      history: createMemoryHistory({ initialEntries: ['/maestros/parametros'] }),
    });
    render(<App router={router} queryClient={crearQueryClient()} />);

    expect(await screen.findByText('Cálculo')).toBeInTheDocument();
    expect(
      screen.getByText('Programación', { selector: '[data-slot="card-title"]' }),
    ).toBeInTheDocument();
    expect(screen.queryByText('calculo')).not.toBeInTheDocument();
    expect(screen.queryByText('programacion')).not.toBeInTheDocument();
  });
});
