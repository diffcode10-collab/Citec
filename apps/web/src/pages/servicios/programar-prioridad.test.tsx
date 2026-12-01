import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { crearQueryClient } from '@/lib/query';
import { simularApi } from '@/test/api-simulada';
import { DialogoProgramar } from './acciones-servicio';
import type { ServicioRef } from './servicio-comun';

// Valores ficticios.
const CUADRILLAS = [{ id: 5, codigo: 'CTL-01', nombre: 'Alfa', baseId: 1 }];

function abrir(servicio: Partial<ServicioRef> = {}) {
  const enviados: Record<string, unknown>[] = [];
  simularApi({
    'GET /cuadrillas': { status: 200, cuerpo: CUADRILLAS },
    'POST /servicios/10/programar': ({ cuerpo }) => {
      enviados.push(cuerpo as Record<string, unknown>);
      return { status: 201, cuerpo: { servicio: { id: 10 }, advertencias: [] } };
    },
  });
  const onCerrar = vi.fn();
  render(
    <QueryClientProvider client={crearQueryClient()}>
      <DialogoProgramar
        servicio={{ id: 10, baseId: 1, codigoActa: 'ACTA-CTL-12345678', ...servicio }}
        onCerrar={onCerrar}
      />
    </QueryClientProvider>,
  );
  const dialogo = within(screen.getByRole('dialog', { name: 'Programar servicio' }));
  return { dialogo, enviados, onCerrar, usuario: userEvent.setup() };
}

async function completarObligatorios(
  dialogo: ReturnType<typeof within>,
  usuario: ReturnType<typeof userEvent.setup>,
) {
  await usuario.click(dialogo.getByRole('combobox', { name: 'Cuadrilla' }));
  await usuario.click(await screen.findByRole('option', { name: 'CTL-01 · Alfa' }));
  fireEvent.change(dialogo.getByLabelText('Día'), { target: { value: '2099-01-20' } });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Programar servicio: prioridad (REQ-055)', () => {
  it('ofrece solo Baja, Media y Alta como radios, sin campo numérico', () => {
    const { dialogo } = abrir();

    const grupo = dialogo.getByRole('group', { name: 'Prioridad' });
    const radios = within(grupo).getAllByRole('radio');
    expect(radios.map((radio) => radio.getAttribute('value'))).toEqual(['BAJA', 'MEDIA', 'ALTA']);
    expect(within(grupo).getByRole('radio', { name: 'Baja' })).not.toBeChecked();
    expect(within(grupo).getByRole('radio', { name: 'Media' })).not.toBeChecked();
    expect(within(grupo).getByRole('radio', { name: 'Alta' })).not.toBeChecked();
    expect(dialogo.queryByRole('textbox', { name: 'Prioridad' })).not.toBeInTheDocument();
  });

  it('envía la prioridad elegida', async () => {
    const { dialogo, enviados, usuario } = abrir();
    await completarObligatorios(dialogo, usuario);

    await usuario.click(dialogo.getByRole('radio', { name: 'Media' }));
    await usuario.click(dialogo.getByRole('button', { name: 'Programar' }));

    await vi.waitFor(() => expect(enviados).toHaveLength(1));
    expect(enviados[0]).toMatchObject({ cuadrillaId: 5, prioridad: 'MEDIA' });
  });

  it('precarga la prioridad del servicio y permite quitarla', async () => {
    const { dialogo, enviados, usuario } = abrir({ prioridad: 'ALTA' });
    expect(dialogo.getByRole('radio', { name: 'Alta' })).toBeChecked();

    await completarObligatorios(dialogo, usuario);
    await usuario.click(dialogo.getByRole('button', { name: 'Quitar prioridad' }));
    expect(dialogo.getByRole('radio', { name: 'Alta' })).not.toBeChecked();
    expect(dialogo.queryByRole('button', { name: 'Quitar prioridad' })).not.toBeInTheDocument();

    await usuario.click(dialogo.getByRole('button', { name: 'Programar' }));
    await vi.waitFor(() => expect(enviados).toHaveLength(1));
    expect(enviados[0]).toMatchObject({ prioridad: null });
  });
});
