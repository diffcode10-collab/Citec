import { createMemoryHistory } from '@tanstack/react-router';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/App';
import { crearQueryClient } from '@/lib/query';
import { crearRouter } from '@/router';
import { simularApi, USUARIO_DE_PRUEBA } from '@/test/api-simulada';

// Datos ficticios.
const BASE = { id: 2, codigo: 'CTL', nombre: 'Lima' };
const CUADRILLA = {
  id: 1,
  codigo: 'CQ-01',
  nombre: 'Cuadrilla Uno',
  baseId: 2,
  liderId: null,
  placaUnidad: null,
  capacidadDia: 3,
  vehiculoId: null,
  vehiculo: null,
  activo: true,
  base: { id: 2, codigo: 'CTL', nombre: 'Lima' },
  lider: null,
  integrantes: [],
};
const CUADRILLAS = [
  CUADRILLA,
  { ...CUADRILLA, id: 2, codigo: 'CQ-02', nombre: 'Cuadrilla Dos', capacidadDia: null },
];

let enviados: { ruta: string; cuerpo: unknown }[] = [];

function abrir() {
  enviados = [];
  simularApi({
    'POST /auth/refresh': {
      status: 200,
      cuerpo: { accessToken: 'token', usuario: USUARIO_DE_PRUEBA },
    },
    'GET /bases': { status: 200, cuerpo: [BASE] },
    'GET /personas': { status: 200, cuerpo: [] },
    'GET /catalogos/CARGO': { status: 200, cuerpo: [] },
    'GET /perfiles-mano-obra': { status: 200, cuerpo: [] },
    'GET /cuadrillas': { status: 200, cuerpo: CUADRILLAS },
    'GET /vehiculos': {
      status: 200,
      cuerpo: [{ id: 5, placa: 'ABC-123', marca: 'Marca ficticia', modelo: 'Modelo Uno' }],
    },
    'GET /parametros': {
      status: 200,
      cuerpo: [
        {
          grupo: 'programacion',
          parametros: [{ clave: 'CAPACIDAD_CUADRILLA_DIA', valor: '2' }],
        },
      ],
    },
    'PATCH /cuadrillas/1': ({ cuerpo }) => {
      enviados.push({ ruta: 'PATCH /cuadrillas/1', cuerpo });
      return { status: 200, cuerpo: CUADRILLA };
    },
  });
  render(
    <App
      router={crearRouter({
        history: createMemoryHistory({ initialEntries: ['/maestros/cuadrillas'] }),
      })}
      queryClient={crearQueryClient()}
    />,
  );
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Maestro de cuadrillas: capacidad (REQ-065)', () => {
  it('muestra la capacidad de cada cuadrilla o la general', async () => {
    const usuario = userEvent.setup();
    abrir();
    await usuario.click(await screen.findByRole('tab', { name: 'Cuadrillas' }));

    const tabla = await screen.findByRole('table');
    expect(within(tabla).getByRole('columnheader', { name: 'Capacidad' })).toBeInTheDocument();
    const filaUno = (await within(tabla).findByText('CQ-01')).closest('tr')!;
    expect(within(filaUno).getByText('3 por día')).toBeInTheDocument();
    const filaDos = within(tabla).getByText('CQ-02').closest('tr')!;
    expect(filaDos).toHaveTextContent('General (2)');
  });

  it('edita la capacidad: valida el rango y vacía para usar la general', async () => {
    const usuario = userEvent.setup();
    abrir();
    await usuario.click(await screen.findByRole('tab', { name: 'Cuadrillas' }));
    const filaUno = (await screen.findByText('CQ-01')).closest('tr')!;
    await usuario.click(within(filaUno).getByRole('button', { name: 'Editar' }));

    const dialogo = await screen.findByRole('region', { name: 'Editar cuadrilla' });
    const campo = within(dialogo).getByLabelText('Capacidad (servicios por día)');
    expect(campo).toHaveValue(3);
    expect(within(dialogo).getByText(/Vacío: la general \(2 por día\)/)).toBeInTheDocument();

    await usuario.clear(campo);
    await usuario.type(campo, '0');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Guardar cambios' }));
    expect(
      await within(dialogo).findByText('Indica un número entero de 1 a 20, o déjalo vacío'),
    ).toBeInTheDocument();
    expect(campo).toHaveAttribute('aria-invalid', 'true');
    expect(enviados).toHaveLength(0);

    await usuario.clear(campo);
    await usuario.click(within(dialogo).getByRole('button', { name: 'Guardar cambios' }));
    await vi.waitFor(() => expect(enviados).toHaveLength(1));
    expect(enviados[0]!.cuerpo).toMatchObject({ codigo: 'CQ-01', capacidadDia: null });
  });

  it('guarda una capacidad propia', async () => {
    const usuario = userEvent.setup();
    abrir();
    await usuario.click(await screen.findByRole('tab', { name: 'Cuadrillas' }));
    const filaUno = (await screen.findByText('CQ-01')).closest('tr')!;
    await usuario.click(within(filaUno).getByRole('button', { name: 'Editar' }));
    const dialogo = await screen.findByRole('region', { name: 'Editar cuadrilla' });
    const campo = within(dialogo).getByLabelText('Capacidad (servicios por día)');
    await usuario.clear(campo);
    await usuario.type(campo, '4');
    // REQ-083: la cuadrilla puede llevar un vehículo; sin elegirlo, se guarda sin vehículo.
    expect(within(dialogo).getByRole('combobox', { name: 'Vehículo' })).toBeInTheDocument();
    await usuario.click(within(dialogo).getByRole('button', { name: 'Guardar cambios' }));
    await vi.waitFor(() => expect(enviados).toHaveLength(1));
    expect(enviados[0]!.cuerpo).toMatchObject({ capacidadDia: 4, vehiculoId: null });
  });
});
