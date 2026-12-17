/** REQ-063: kit de materiales en Maestros → Actividades (datos ficticios). */
import { createMemoryHistory } from '@tanstack/react-router';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { App } from '@/App';
import { crearQueryClient } from '@/lib/query';
import { crearRouter } from '@/router';
import { simularApi, USUARIO_DE_PRUEBA } from '@/test/api-simulada';

const ACTIVIDAD = {
  id: 7,
  codigo: 'PREVENTIVO',
  nombre: 'Mantenimiento ficticio',
  usaSerieTanque: false,
  orden: 1,
  activo: true,
  codigoServicioId: null,
  activoActaId: null,
  codigoServicio: null,
  activoActa: null,
  partidasSugeridas: 0,
  materialesKit: 2,
};

const PINTURA = {
  id: 31,
  codigo: 'MAT-001',
  descripcion: 'Pintura ficticia',
  unidad: 'GLN',
  facturable: true,
  activo: true,
};
const EMPAQUE = {
  ...PINTURA,
  id: 32,
  codigo: 'MAT-002',
  descripcion: 'Empaque ficticio',
  unidad: 'UND',
};
const VALVULA = {
  ...PINTURA,
  id: 33,
  codigo: 'MAT-003',
  descripcion: 'Válvula ficticia',
  unidad: 'UND',
  facturable: false,
};

const FILA_PINTURA = {
  id: 101,
  actividadId: 7,
  materialId: 31,
  capacidadMinGal: '0',
  capacidadMaxGal: '500',
  cantidadPorTanque: '0.25',
  facturable: false,
  activo: true,
  material: PINTURA,
};
const FILA_EMPAQUE = {
  ...FILA_PINTURA,
  id: 102,
  materialId: 32,
  capacidadMinGal: null,
  capacidadMaxGal: null,
  cantidadPorTanque: '2',
  facturable: true,
  material: EMPAQUE,
};
const FILA_INACTIVA = {
  ...FILA_PINTURA,
  id: 103,
  capacidadMinGal: '501',
  capacidadMaxGal: null,
  activo: false,
};

function abrir(
  usuario: Record<string, unknown> = { ...USUARIO_DE_PRUEBA, rol: 'COORDINACION' },
  rutas: Parameters<typeof simularApi>[0] = {},
) {
  const simulacion = simularApi({
    'POST /auth/refresh': { status: 200, cuerpo: { accessToken: 'token', usuario } },
    'GET /actividades': { status: 200, cuerpo: [ACTIVIDAD] },
    'GET /catalogos/CODIGO_SERVICIO': { status: 200, cuerpo: [] },
    'GET /catalogos/ACTIVO_ACTA': { status: 200, cuerpo: [] },
    'GET /actividades/7/kit-materiales': ({ consulta }) => ({
      status: 200,
      cuerpo: consulta.get('capacidadGal')
        ? [FILA_EMPAQUE]
        : [FILA_PINTURA, FILA_EMPAQUE, FILA_INACTIVA],
    }),
    'GET /materiales': { status: 200, cuerpo: [PINTURA, EMPAQUE, VALVULA] },
    ...rutas,
  });
  const router = crearRouter({
    history: createMemoryHistory({ initialEntries: ['/maestros/actividades'] }),
  });
  render(<App router={router} queryClient={crearQueryClient()} />);
  return simulacion;
}

async function abrirKit(usuario: ReturnType<typeof userEvent.setup>) {
  const tabla = within(await screen.findByRole('table', { name: /Actividades/ }));
  await usuario.click(await tabla.findByRole('button', { name: 'Kit de materiales' }));
  return within(await screen.findByRole('dialog', { name: /PREVENTIVO/ }));
}

describe('Kit de materiales por actividad (REQ-063)', () => {
  it('lista el kit por rango, con «facturable», y filtra por capacidad', async () => {
    const usuario = userEvent.setup();
    const simulacion = abrir();

    const tabla = within(await screen.findByRole('table', { name: /Actividades/ }));
    expect(await tabla.findByRole('columnheader', { name: 'Kit' })).toBeInTheDocument();

    const panel = await abrirKit(usuario);
    const lista = within(await panel.findByRole('list', { name: 'Materiales del kit' }));
    expect(lista.getAllByRole('listitem')).toHaveLength(2);
    expect(lista.getByText('0–500 gal')).toBeInTheDocument();
    expect(lista.getByText('0.25 GLN por tanque')).toBeInTheDocument();
    expect(lista.getByText('No facturable')).toBeInTheDocument();
    expect(lista.getByText('Cualquier capacidad')).toBeInTheDocument();
    expect(panel.getByText('Inactivos (1)')).toBeInTheDocument();

    await usuario.type(panel.getByLabelText('Probar por capacidad de tanque'), '1000');
    await usuario.click(panel.getByRole('button', { name: 'Filtrar' }));
    expect(
      await panel.findByText('Materiales activos que lleva un tanque de 1000 gal.'),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(
        simulacion.mock.calls.some(([url]) =>
          String(url).includes('/actividades/7/kit-materiales?capacidadGal=1000'),
        ),
      ).toBe(true),
    );
  });

  it('Coordinación agrega un material (propone «facturable» del maestro) e inactiva otro con motivo', async () => {
    const usuario = userEvent.setup();
    const altas: unknown[] = [];
    const bajas: unknown[] = [];
    abrir(undefined, {
      'POST /actividades/7/kit-materiales': ({ cuerpo }) => {
        altas.push(cuerpo);
        return { status: 201, cuerpo: { ...FILA_EMPAQUE, id: 104 } };
      },
      'POST /actividades/kit-materiales/101/inactivar': ({ cuerpo }) => {
        bajas.push(cuerpo);
        return { status: 201, cuerpo: { ...FILA_PINTURA, activo: false } };
      },
    });

    const panel = await abrirKit(usuario);
    await usuario.click(await panel.findByRole('button', { name: 'Agregar material' }));
    const dialogo = within(await screen.findByRole('dialog', { name: 'Agregar material al kit' }));

    // Sin cantidad no se envía.
    await usuario.click(dialogo.getByRole('button', { name: 'Agregar' }));
    expect(await dialogo.findByText('Indica la cantidad por tanque')).toBeInTheDocument();
    // El texto del selector vacío y el error del campo.
    expect(dialogo.getAllByText('Elige el material')).toHaveLength(2);

    await usuario.click(dialogo.getByRole('combobox', { name: 'Material' }));
    await usuario.click(await screen.findByRole('option', { name: 'MAT-003 · Válvula ficticia' }));
    // La válvula no es facturable en el maestro: se propone «No (costo CITEC)».
    expect(dialogo.getByRole('combobox', { name: 'Facturable a Solgas' })).toHaveTextContent(
      'No (costo CITEC)',
    );
    await usuario.type(dialogo.getByLabelText('Capacidad mín (gal)'), '501');
    await usuario.type(dialogo.getByLabelText('Cantidad por tanque'), '1.5');
    await usuario.click(dialogo.getByRole('button', { name: 'Agregar' }));

    await waitFor(() =>
      expect(altas).toEqual([
        {
          materialId: 33,
          capacidadMinGal: '501',
          capacidadMaxGal: null,
          cantidadPorTanque: '1.5',
          facturable: false,
        },
      ]),
    );
    expect(await screen.findByText('Material agregado al kit')).toBeInTheDocument();

    const lista = within(panel.getByRole('list', { name: 'Materiales del kit' }));
    const filaPintura = lista.getByText(/Pintura ficticia/).closest('li')!;
    await usuario.click(within(filaPintura).getByRole('button', { name: 'Inactivar' }));
    const motivo = within(
      await screen.findByRole('dialog', { name: 'Inactivar material del kit' }),
    );
    await usuario.type(motivo.getByLabelText('Motivo'), 'Ya no se usa en campo');
    await usuario.click(motivo.getByRole('button', { name: 'Inactivar' }));
    await waitFor(() => expect(bajas).toEqual([{ motivo: 'Ya no se usa en campo' }]));
  });

  it('un analista consulta el kit pero no lo edita ni lo importa', async () => {
    const usuario = userEvent.setup();
    abrir(USUARIO_DE_PRUEBA);
    expect(screen.queryByRole('button', { name: /Importar kit/ })).not.toBeInTheDocument();
    const panel = await abrirKit(usuario);
    expect(await panel.findByRole('list', { name: 'Materiales del kit' })).toBeInTheDocument();
    expect(panel.queryByRole('button', { name: 'Agregar material' })).not.toBeInTheDocument();
    expect(panel.queryByRole('button', { name: 'Inactivar' })).not.toBeInTheDocument();
  });

  it('importa el kit: valida (simulación) y luego carga', async () => {
    const usuario = userEvent.setup();
    const simulacion = abrir(undefined, {
      'POST /actividades/kit-materiales/importar': ({ consulta }) => {
        const simulado = consulta.get('simular') === 'true';
        return {
          status: 201,
          cuerpo: {
            filas: 3,
            nuevas: 2,
            existentes: 1,
            actualizadas: 0,
            sinCambios: 0,
            inactivadas: 1,
            errores: [],
            simulado,
            cargado: !simulado,
          },
        };
      },
    });

    await usuario.click(await screen.findByRole('button', { name: /Importar kit/ }));
    const dialogo = within(
      await screen.findByRole('dialog', { name: 'Importar kit de materiales' }),
    );
    await usuario.upload(
      dialogo.getByLabelText('Archivo Excel (.xlsx)'),
      new File(['x'], 'kit.xlsx', {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      }),
    );
    await usuario.click(dialogo.getByRole('button', { name: 'Validar' }));
    expect(await dialogo.findByText('Materiales por agregar: 2')).toBeInTheDocument();
    expect(dialogo.getByText('Materiales por quitar (se inactivan): 1')).toBeInTheDocument();
    const cargar = dialogo.getByRole('button', { name: 'Cargar' });
    await waitFor(() => expect(cargar).toBeEnabled());
    await usuario.click(cargar);
    expect(await screen.findByText(/Kit importado: 2 agregados/)).toBeInTheDocument();
    const rutas = simulacion.mock.calls.map(([url]) => String(url));
    expect(rutas.some((url) => url.includes('/kit-materiales/importar?simular=true'))).toBe(true);
    expect(rutas.some((url) => url.includes('/kit-materiales/importar?simular=false'))).toBe(true);
  });
});
