import { createMemoryHistory } from '@tanstack/react-router';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { App } from '@/App';
import { crearQueryClient } from '@/lib/query';
import { crearRouter } from '@/router';
import { simularApi, USUARIO_DE_PRUEBA } from '@/test/api-simulada';

const PRECIO_ANTERIOR = {
  id: 11,
  materialId: 7,
  costo: '20',
  moneda: 'PEN',
  vigenteDesde: '2026-01-01',
  vigenteHasta: '2026-04-30',
  creadoEn: '2026-01-01T12:00:00.000Z',
};
const PRECIO_VIGENTE = {
  ...PRECIO_ANTERIOR,
  id: 12,
  costo: '22.5',
  vigenteDesde: '2026-05-01',
  vigenteHasta: null,
};

const MATERIAL = {
  id: 7,
  codigo: 'MAT-001',
  descripcion: 'Material ficticio de prueba',
  unidad: 'UND',
  familiaId: null,
  facturable: true,
  activo: true,
  creadoEn: '2026-01-01T12:00:00.000Z',
  familia: null,
  precioVigente: PRECIO_VIGENTE,
};

function abrir(
  usuario: Record<string, unknown> = USUARIO_DE_PRUEBA,
  rutas: Parameters<typeof simularApi>[0] = {},
) {
  const simulacion = simularApi({
    'POST /auth/refresh': { status: 200, cuerpo: { accessToken: 'token', usuario } },
    'GET /catalogos/FAMILIA_MATERIAL': { status: 200, cuerpo: [] },
    'GET /materiales': { status: 200, cuerpo: [MATERIAL] },
    'GET /materiales/7': {
      status: 200,
      cuerpo: { ...MATERIAL, precios: [PRECIO_VIGENTE, PRECIO_ANTERIOR] },
    },
    ...rutas,
  });
  const router = crearRouter({
    history: createMemoryHistory({ initialEntries: ['/maestros/materiales'] }),
  });
  render(<App router={router} queryClient={crearQueryClient()} />);
  return simulacion;
}

describe('Materiales: historial de precios y corrección (REQ-062)', () => {
  it('un analista consulta el historial de precios, sin registrar ni corregir', async () => {
    const usuario = userEvent.setup();
    abrir();

    const tabla = within(await screen.findByRole('table', { name: /Materiales/ }));
    expect(await tabla.findByText('MAT-001')).toBeInTheDocument();
    expect(tabla.queryByRole('button', { name: 'Editar' })).not.toBeInTheDocument();

    await usuario.click(tabla.getByRole('button', { name: /Precios/ }));
    const historial = within(await screen.findByRole('region', { name: 'Historial de vigencias' }));
    expect(historial.getByText('PEN 22.50')).toBeInTheDocument();
    expect(historial.getByText('Cerrada')).toBeInTheDocument();
    expect(historial.queryByRole('button', { name: /Corregir/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Nuevo precio/ })).not.toBeInTheDocument();
  });

  it('Gerencia corrige el costo y la moneda de un precio con motivo', async () => {
    const cuerpos: unknown[] = [];
    const usuario = userEvent.setup();
    abrir(
      { ...USUARIO_DE_PRUEBA, rol: 'GERENCIA' },
      {
        'PATCH /materiales/7/precios/11': ({ cuerpo }) => {
          cuerpos.push(cuerpo);
          return {
            status: 200,
            cuerpo: {
              ...MATERIAL,
              precios: [PRECIO_VIGENTE, { ...PRECIO_ANTERIOR, costo: '19.9', moneda: 'USD' }],
            },
          };
        },
      },
    );

    await usuario.click(await screen.findByRole('button', { name: /Precios/ }));
    expect(await screen.findByRole('button', { name: /Nuevo precio/ })).toBeInTheDocument();
    const historial = within(await screen.findByRole('region', { name: 'Historial de vigencias' }));
    await usuario.click(
      historial.getByRole('button', { name: 'Corregir el precio desde el 01/01/2026' }),
    );

    const dialogo = within(await screen.findByRole('dialog', { name: 'Corregir precio' }));
    const costo = dialogo.getByLabelText('Costo');
    expect(costo).toHaveValue('20');
    // Es la primera vigencia: no tiene anterior y debe empezar antes de la siguiente.
    expect(dialogo.getByLabelText('Vigente desde')).toHaveAttribute('max', '2026-04-30');
    expect(dialogo.queryByLabelText(/Referencia/)).not.toBeInTheDocument();

    await usuario.clear(costo);
    await usuario.type(costo, '19.9');
    await usuario.click(dialogo.getByRole('combobox', { name: 'Moneda' }));
    await usuario.click(await screen.findByRole('option', { name: 'USD' }));
    await usuario.type(dialogo.getByLabelText('Motivo de la corrección'), 'Factura en dólares');
    await usuario.click(dialogo.getByRole('button', { name: 'Guardar corrección' }));

    expect(await screen.findByText('Precio corregido')).toBeInTheDocument();
    // El costo viaja como `costo`, no como `monto`.
    expect(cuerpos).toEqual([{ costo: '19.9', moneda: 'USD', motivo: 'Factura en dólares' }]);
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Corregir precio' })).not.toBeInTheDocument(),
    );
  });

  it('al cancelar y volver a abrir, el formulario de corrección empieza de cero', async () => {
    const usuario = userEvent.setup();
    abrir({ ...USUARIO_DE_PRUEBA, rol: 'COORDINACION' });

    await usuario.click(await screen.findByRole('button', { name: /Precios/ }));
    const historial = within(await screen.findByRole('region', { name: 'Historial de vigencias' }));
    const corregir = historial.getByRole('button', {
      name: 'Corregir el precio desde el 01/05/2026',
    });
    await usuario.click(corregir);
    let dialogo = within(await screen.findByRole('dialog', { name: 'Corregir precio' }));
    await usuario.clear(dialogo.getByLabelText('Costo'));
    await usuario.type(dialogo.getByLabelText('Costo'), '99');
    await usuario.type(dialogo.getByLabelText('Motivo de la corrección'), 'Borrador');
    await usuario.click(dialogo.getByRole('button', { name: 'Cancelar' }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Corregir precio' })).not.toBeInTheDocument(),
    );

    await usuario.click(corregir);
    dialogo = within(await screen.findByRole('dialog', { name: 'Corregir precio' }));
    expect(dialogo.getByLabelText('Costo')).toHaveValue('22.5');
    expect(dialogo.getByLabelText('Motivo de la corrección')).toHaveValue('');
  });

  it('si la API rechaza la corrección, el diálogo sigue abierto con lo escrito', async () => {
    const usuario = userEvent.setup();
    abrir(
      { ...USUARIO_DE_PRUEBA, rol: 'COORDINACION' },
      {
        'PATCH /materiales/7/precios/12': {
          status: 409,
          cuerpo: {
            statusCode: 409,
            message:
              'La fecha de inicio debe ser posterior al 2026-01-01, inicio de la vigencia anterior',
          },
        },
      },
    );

    await usuario.click(await screen.findByRole('button', { name: /Precios/ }));
    const historial = within(await screen.findByRole('region', { name: 'Historial de vigencias' }));
    await usuario.click(
      historial.getByRole('button', { name: 'Corregir el precio desde el 01/05/2026' }),
    );
    const dialogo = within(await screen.findByRole('dialog', { name: 'Corregir precio' }));
    const desde = dialogo.getByLabelText('Vigente desde');
    await usuario.clear(desde);
    await usuario.type(desde, '2026-03-01');
    await usuario.type(dialogo.getByLabelText('Motivo de la corrección'), 'Fecha mal cargada');
    await usuario.click(dialogo.getByRole('button', { name: 'Guardar corrección' }));

    expect(await screen.findByText(/inicio de la vigencia anterior/)).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Corregir precio' })).toBeInTheDocument();
    expect(dialogo.getByLabelText('Motivo de la corrección')).toHaveValue('Fecha mal cargada');
  });
});
