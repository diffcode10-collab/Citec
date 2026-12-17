/** REQ-067: stock de materiales por base en Maestros → Stock por base (datos ficticios). */
import { createMemoryHistory } from '@tanstack/react-router';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { App } from '@/App';
import { hoyISO } from '@/lib/formato';
import { crearQueryClient } from '@/lib/query';
import { crearRouter } from '@/router';
import { simularApi, USUARIO_DE_PRUEBA } from '@/test/api-simulada';

const BASE_LIMA = { id: 1, codigo: 'CTL', nombre: 'Base Lima' };
const BASE_NORTE = { id: 2, codigo: 'CTN', nombre: 'Base Norte' };

const material = (id: number, codigo: string, descripcion: string, unidad: string) => ({
  id,
  codigo,
  descripcion,
  unidad,
  activo: true,
});
const PINTURA = material(31, 'MAT-001', 'Pintura ficticia', 'GLN');
const EMPAQUE = material(32, 'MAT-002', 'Empaque ficticio', 'UND');
const VALVULA = material(33, 'MAT-003', 'Válvula ficticia', 'UND');

const EXISTENCIAS = [
  {
    materialId: 31,
    baseId: 1,
    material: PINTURA,
    base: BASE_LIMA,
    stock: '4',
    fechaConteo: '2026-12-10',
    conteoId: 501,
    minimo: '10',
    bajoMinimo: true,
  },
  {
    materialId: 32,
    baseId: 1,
    material: EMPAQUE,
    base: BASE_LIMA,
    stock: null,
    fechaConteo: null,
    conteoId: null,
    minimo: '2',
    bajoMinimo: true,
  },
  {
    materialId: 33,
    baseId: 1,
    material: VALVULA,
    base: BASE_LIMA,
    stock: '50',
    fechaConteo: '2026-12-01',
    conteoId: 520,
    minimo: null,
    bajoMinimo: false,
  },
];

const CONTEOS = [
  {
    id: 501,
    cantidad: '4',
    fechaConteo: '2026-12-10',
    creadoEn: '2026-12-10T15:00:00.000Z',
    anuladoEn: null,
    motivoAnulacion: null,
    registradoPor: { id: 1, nombre: 'Ana Lista Demo' },
    vigente: true,
  },
  {
    id: 500,
    cantidad: '6',
    fechaConteo: '2026-12-01',
    creadoEn: '2026-12-01T15:00:00.000Z',
    anuladoEn: '2026-12-02T10:00:00.000Z',
    motivoAnulacion: 'Conteo duplicado',
    registradoPor: { id: 1, nombre: 'Ana Lista Demo' },
    vigente: false,
  },
];

function abrir(
  usuario: Record<string, unknown> = USUARIO_DE_PRUEBA,
  rutas: Parameters<typeof simularApi>[0] = {},
) {
  const simulacion = simularApi({
    'POST /auth/refresh': { status: 200, cuerpo: { accessToken: 'token', usuario } },
    'GET /bases': { status: 200, cuerpo: [BASE_LIMA, BASE_NORTE] },
    'GET /stock-materiales': { status: 200, cuerpo: EXISTENCIAS },
    'GET /stock-materiales/conteos': { status: 200, cuerpo: CONTEOS },
    'GET /materiales': { status: 200, cuerpo: [PINTURA, EMPAQUE, VALVULA] },
    ...rutas,
  });
  const router = crearRouter({
    history: createMemoryHistory({ initialEntries: ['/maestros/stock'] }),
  });
  render(<App router={router} queryClient={crearQueryClient()} />);
  return simulacion;
}

const llamadas = (simulacion: ReturnType<typeof simularApi>, metodo: string, ruta: string) =>
  simulacion.mock.calls.filter(
    ([url, opciones]) =>
      String(url).split('?')[0] === `/api${ruta}` && (opciones?.method ?? 'GET') === metodo,
  );

describe('Stock por base (REQ-067)', () => {
  it('lista el stock vigente, avisa lo que está bajo el mínimo y lo filtra', async () => {
    const usuario = userEvent.setup();
    abrir();

    const tabla = within(await screen.findByRole('table', { name: /Stock por base/ }));
    expect(await tabla.findByText('Pintura ficticia')).toBeInTheDocument();
    const fila = tabla.getByText('Pintura ficticia').closest('tr')!;
    expect(within(fila).getByText('10/12/2026')).toBeInTheDocument();
    expect(within(fila).getByText('10')).toBeInTheDocument();
    expect(within(fila).getByText('Bajo el mínimo')).toBeInTheDocument();
    // Sin conteo: el stock cuenta como cero.
    const sinConteo = tabla.getByText('Empaque ficticio').closest('tr')!;
    expect(within(sinConteo).getByText('Sin conteo')).toBeInTheDocument();
    const enOrden = tabla.getByText('Válvula ficticia').closest('tr')!;
    expect(within(enOrden).getByText('En orden')).toBeInTheDocument();

    // El aviso es una región de estado propia (la tabla tiene otra con el conteo de filas).
    const aviso = screen
      .getAllByRole('status')
      .find((e) => e.textContent?.includes('2 materiales bajo el stock mínimo'))!;
    expect(aviso).toBeDefined();
    await usuario.click(within(aviso).getByRole('button', { name: 'Ver solo esos' }));
    await waitFor(() => expect(tabla.queryByText('Válvula ficticia')).not.toBeInTheDocument());
    expect(tabla.getByText('Pintura ficticia')).toBeInTheDocument();
    expect(tabla.getByText('Empaque ficticio')).toBeInTheDocument();
  });

  it('registra un conteo: valida los datos y envía material, base, cantidad y fecha', async () => {
    const usuario = userEvent.setup();
    const simulacion = abrir(USUARIO_DE_PRUEBA, {
      'POST /stock-materiales/conteos': { status: 201, cuerpo: EXISTENCIAS[0] },
    });

    await screen.findByRole('table', { name: /Stock por base/ });
    await usuario.click(screen.getByRole('button', { name: 'Registrar conteo' }));
    const dialogo = within(await screen.findByRole('dialog', { name: 'Registrar conteo' }));

    // Sin datos: los errores aparecen al enviar.
    await usuario.click(dialogo.getByRole('button', { name: 'Registrar' }));
    expect(await dialogo.findByText('Dato obligatorio')).toBeInTheDocument();
    expect(dialogo.getAllByText('Elige el material')).toHaveLength(2);
    expect(llamadas(simulacion, 'POST', '/stock-materiales/conteos')).toHaveLength(0);

    await usuario.click(dialogo.getByRole('combobox', { name: 'Material' }));
    await usuario.click(await screen.findByRole('option', { name: 'MAT-001 · Pintura ficticia' }));
    // El analista de una sola base la tiene elegida.
    expect(dialogo.getByRole('combobox', { name: 'Base' })).toHaveTextContent('Base Lima (CTL)');
    await usuario.type(dialogo.getByLabelText('Stock contado'), '7.5');
    expect(dialogo.getByText('En GLN.')).toBeInTheDocument();
    await usuario.type(dialogo.getByLabelText('Stock mínimo (opcional)'), '3');
    await usuario.click(dialogo.getByRole('button', { name: 'Registrar' }));

    await waitFor(() =>
      expect(llamadas(simulacion, 'POST', '/stock-materiales/conteos')).toHaveLength(1),
    );
    const [, opciones] = llamadas(simulacion, 'POST', '/stock-materiales/conteos')[0]!;
    expect(JSON.parse(String(opciones?.body))).toEqual({
      materialId: 31,
      baseId: 1,
      cantidad: '7.5',
      fechaConteo: hoyISO(),
      stockMinimo: '3',
    });
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Registrar conteo' })).not.toBeInTheDocument(),
    );
  });

  it('muestra el historial de conteos y anula uno con motivo', async () => {
    const usuario = userEvent.setup();
    const simulacion = abrir(USUARIO_DE_PRUEBA, {
      'POST /stock-materiales/conteos/501/anular': { status: 201, cuerpo: EXISTENCIAS[0] },
    });

    const tabla = within(await screen.findByRole('table', { name: /Stock por base/ }));
    await usuario.click(await tabla.findByRole('button', { name: 'Historial de MAT-001 (CTL)' }));
    const panel = within(await screen.findByRole('dialog', { name: 'MAT-001 · Pintura ficticia' }));
    const conteos = within(await panel.findByRole('table', { name: 'Historial de conteos' }));
    expect(conteos.getByText('Vigente')).toBeInTheDocument();
    expect(conteos.getByText('Anulado')).toBeInTheDocument();
    expect(conteos.getByText('Conteo duplicado')).toBeInTheDocument();
    // Lo anulado no se vuelve a anular.
    expect(
      conteos.queryByRole('button', { name: 'Anular el conteo del 01/12/2026' }),
    ).not.toBeInTheDocument();

    await usuario.click(conteos.getByRole('button', { name: 'Anular el conteo del 10/12/2026' }));
    const confirmar = within(await screen.findByRole('dialog', { name: 'Anular conteo' }));
    await usuario.type(confirmar.getByLabelText('Motivo'), 'Se contó en la bodega equivocada');
    await usuario.click(confirmar.getByRole('button', { name: 'Anular' }));

    await waitFor(() =>
      expect(llamadas(simulacion, 'POST', '/stock-materiales/conteos/501/anular')).toHaveLength(1),
    );
    const [, opciones] = llamadas(simulacion, 'POST', '/stock-materiales/conteos/501/anular')[0]!;
    expect(JSON.parse(String(opciones?.body))).toEqual({
      motivo: 'Se contó en la bodega equivocada',
    });
  });

  it('quita el stock mínimo dejando el campo vacío', async () => {
    const usuario = userEvent.setup();
    const simulacion = abrir(USUARIO_DE_PRUEBA, {
      'PUT /stock-materiales/minimo': {
        status: 200,
        cuerpo: { ...EXISTENCIAS[0], minimo: null, bajoMinimo: false },
      },
    });

    const tabla = within(await screen.findByRole('table', { name: /Stock por base/ }));
    await usuario.click(
      await tabla.findByRole('button', { name: 'Stock mínimo de MAT-001 (CTL)' }),
    );
    const dialogo = within(await screen.findByRole('dialog', { name: 'Stock mínimo' }));
    const campo = dialogo.getByLabelText('Stock mínimo (GLN)');
    expect(campo).toHaveValue('10');
    await usuario.clear(campo);
    await usuario.click(dialogo.getByRole('button', { name: 'Guardar' }));

    await waitFor(() =>
      expect(llamadas(simulacion, 'PUT', '/stock-materiales/minimo')).toHaveLength(1),
    );
    const [, opciones] = llamadas(simulacion, 'PUT', '/stock-materiales/minimo')[0]!;
    expect(JSON.parse(String(opciones?.body))).toEqual({
      materialId: 31,
      baseId: 1,
      minimo: null,
    });
  });

  it('Administración solo consulta: sin registrar, importar ni anular', async () => {
    const usuario = userEvent.setup();
    abrir({ ...USUARIO_DE_PRUEBA, rol: 'ADMINISTRACION', bases: [] });

    const tabla = within(await screen.findByRole('table', { name: /Stock por base/ }));
    expect(await tabla.findByText('Pintura ficticia')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Registrar conteo' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Importar stock' })).not.toBeInTheDocument();
    expect(
      tabla.queryByRole('button', { name: 'Stock mínimo de MAT-001 (CTL)' }),
    ).not.toBeInTheDocument();

    await usuario.click(tabla.getByRole('button', { name: 'Historial de MAT-001 (CTL)' }));
    const panel = within(await screen.findByRole('dialog', { name: 'MAT-001 · Pintura ficticia' }));
    await panel.findByRole('table', { name: 'Historial de conteos' });
    expect(panel.queryByRole('button', { name: /Anular/ })).not.toBeInTheDocument();
  });

  it('abre la importación con su plantilla', async () => {
    const usuario = userEvent.setup();
    abrir();

    await screen.findByRole('table', { name: /Stock por base/ });
    await usuario.click(screen.getByRole('button', { name: 'Importar stock' }));
    const dialogo = within(await screen.findByRole('dialog', { name: 'Importar stock' }));
    expect(dialogo.getByText(/Una fila por material, base y fecha de conteo/)).toBeInTheDocument();
  });
});
