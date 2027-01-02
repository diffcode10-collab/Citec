import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { crearQueryClient } from '@/lib/query';
import { simularApi } from '@/test/api-simulada';
import { SeccionReglasGrua } from './reglas-grua';

describe('Reglas de grúa (REQ-118)', () => {
  it('lista la regla en palabras y crea una por capacidad', async () => {
    let enviado: unknown;
    simularApi({
      'GET /reglas-grua': {
        status: 200,
        cuerpo: [
          {
            id: 1,
            actividadId: 7,
            tipoTanqueId: null,
            capacidadMinGal: '500',
            capacidadMaxGal: null,
            activo: true,
            actividad: { id: 7, codigo: 'ROT', nombre: 'Rotación' },
            tipoTanque: null,
          },
        ],
      },
      'GET /actividades': { status: 200, cuerpo: [{ id: 7, codigo: 'ROT', nombre: 'Rotación' }] },
      'GET /catalogos/TIPO_TANQUE': { status: 200, cuerpo: [] },
      'POST /reglas-grua': ({ cuerpo }) => {
        enviado = cuerpo;
        return { status: 201, cuerpo: {} };
      },
    });
    const user = userEvent.setup();
    render(
      <QueryClientProvider client={crearQueryClient()}>
        <SeccionReglasGrua admin />
      </QueryClientProvider>,
    );
    expect(
      await screen.findByText('Rotación · cualquier tipo de tanque · desde 500 gal'),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Nueva regla' }));
    await user.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(
      await screen.findByText('Indica la actividad, el tipo de tanque o la capacidad'),
    ).toBeInTheDocument();
    await user.type(screen.getByLabelText('Capacidad mín (gal)'), '1000');
    await user.click(screen.getByRole('button', { name: 'Guardar' }));
    await vi.waitFor(() =>
      expect(enviado).toEqual({
        actividadId: null,
        tipoTanqueId: null,
        capacidadMinGal: '1000',
        capacidadMaxGal: null,
      }),
    );
  });
});
