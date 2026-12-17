import { createMemoryHistory } from '@tanstack/react-router';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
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

// Motivos ficticios: uno con plan de acción (REQ-064) y otro sin él.
const MOTIVOS = [
  {
    ...ITEMS[0],
    id: 2,
    tipo: 'MOTIVO_REPROGRAMACION',
    codigo: 'CLI',
    nombre: 'Cliente no disponible',
    accion: {
      categoria: 'CLIENTE_FINAL',
      responsable: 'Coordinador CITEC',
      accionSugerida: 'Coordinar una nueva fecha con el cliente',
      plazoDias: 3,
    },
  },
  {
    ...ITEMS[0],
    id: 3,
    tipo: 'MOTIVO_REPROGRAMACION',
    codigo: 'MAT',
    nombre: 'Falta de material',
    orden: 1,
    accion: null,
  },
];

let enviados: { ruta: string; cuerpo: unknown }[] = [];

function abrir(
  usuario: typeof USUARIO_DE_PRUEBA | Record<string, unknown>,
  tipos: Record<string, unknown>[] = TIPOS,
) {
  enviados = [];
  simularApi({
    'POST /auth/refresh': { status: 200, cuerpo: { accessToken: 'token', usuario } },
    'GET /catalogos': { status: 200, cuerpo: tipos },
    'GET /catalogos/CODIGO_SERVICIO': { status: 200, cuerpo: ITEMS },
    'GET /catalogos/MOTIVO_REPROGRAMACION': { status: 200, cuerpo: MOTIVOS },
    'PATCH /catalogos/items/3': ({ cuerpo }) => {
      enviados.push({ ruta: 'items/3', cuerpo });
      return { status: 200, cuerpo: MOTIVOS[1] };
    },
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

  it('REQ-064: en los motivos de reprogramación muestra y edita el plan de acción', async () => {
    abrir({ ...USUARIO_DE_PRUEBA, rol: 'COORDINACION' }, [
      {
        tipo: 'MOTIVO_REPROGRAMACION',
        nombre: 'Motivos de reprogramación',
        cantidad: 2,
        activos: 2,
      },
    ]);
    const usuario = userEvent.setup();

    expect(await screen.findByText('Cliente final · Coordinador CITEC')).toBeInTheDocument();
    expect(screen.getByText('Coordinar una nueva fecha con el cliente')).toBeInTheDocument();
    expect(screen.getByText('3 días')).toBeInTheDocument();
    expect(screen.getByText('Sin plan de acción')).toBeInTheDocument();

    // El motivo sin plan no se guarda hasta completarlo.
    const fila = screen.getByText('Falta de material').closest('tr')!;
    await usuario.click(within(fila).getByRole('button', { name: 'Editar' }));
    const dialogo = within(await screen.findByRole('dialog', { name: 'Editar valor' }));
    await usuario.click(dialogo.getByRole('button', { name: 'Guardar cambios' }));
    expect(
      await dialogo.findByText('Elige la categoría', { selector: '[data-slot="form-message"]' }),
    ).toBeInTheDocument();
    expect(dialogo.getByText('Indica el responsable de la acción')).toBeInTheDocument();
    expect(enviados).toEqual([]);

    await usuario.click(dialogo.getByRole('combobox', { name: 'Categoría' }));
    await usuario.click(await screen.findByRole('option', { name: 'CITEC interno' }));
    await usuario.type(dialogo.getByLabelText('Plazo (días)'), '5');
    await usuario.type(dialogo.getByLabelText('Responsable de la acción'), 'Almacén CITEC');
    await usuario.type(dialogo.getByLabelText('Acción sugerida'), 'Reponer el material');
    await usuario.click(dialogo.getByRole('button', { name: 'Guardar cambios' }));

    await screen.findByText('Valor actualizado');
    expect(enviados).toEqual([
      {
        ruta: 'items/3',
        cuerpo: expect.objectContaining({
          codigo: 'MAT',
          accion: {
            categoria: 'CITEC_INTERNO',
            responsable: 'Almacén CITEC',
            accionSugerida: 'Reponer el material',
            plazoDias: 5,
          },
        }),
      },
    ]);
  });
});
