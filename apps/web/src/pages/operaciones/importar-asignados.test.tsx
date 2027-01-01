import { createMemoryHistory } from '@tanstack/react-router';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { App } from '@/App';
import { crearQueryClient } from '@/lib/query';
import { crearRouter } from '@/router';
import { simularApi, USUARIO_DE_PRUEBA } from '@/test/api-simulada';

// Valores ficticios.
const LOTES = {
  total: 1,
  pagina: 1,
  porPagina: 100,
  datos: [
    {
      id: 4,
      codigo: 'L-20261201-01',
      archivoNombre: 'asignados-ficticio.xlsx',
      creadoEn: '2026-12-01T15:00:00.000Z',
      filas: 3,
      nuevos: 1,
      actualizados: 1,
      omitidos: 1,
      conError: 0,
      usuario: { id: 1, nombre: 'Coordinación Ficticia' },
    },
  ],
};

const VISTA_PREVIA = {
  simulado: true,
  cargado: false,
  lote: null,
  archivo: { nombre: 'asignados.xlsx', sha256: 'abc' },
  yaImportado: { id: 4, codigo: 'L-20261201-01', creadoEn: '2026-12-01T15:00:00.000Z' },
  resumen: { filas: 4, nuevos: 1, actualizados: 1, omitidos: 1, conError: 1 },
  nuevos: [
    {
      fila: 2,
      codigoActa: '60000001MPVINTCTN50000001',
      instalacion: '60000001',
      razonSocial: 'Cliente Ficticio S.A.C.',
      instalacionNueva: true,
      servicioSolgas: 'Mantenimiento Preventivo',
      actividad: 'Mantenimiento preventivo',
      base: 'CTN',
      tanque: null,
      fechaAsignacion: '2026-11-15',
      fechaLimite: null,
    },
  ],
  actualizados: [
    {
      fila: 3,
      codigoActa: '60000002MPVINTCTL50000002',
      servicioId: 9,
      instalacion: '60000002',
      cambios: [{ campo: 'fechaLimite', antes: '2026-12-20', despues: '2026-12-31' }],
    },
  ],
  omitidos: [
    {
      fila: 4,
      codigoActa: '60000003MPVINTCTS50000003',
      instalacion: '60000003',
      motivo: 'STAND_BY',
      servicioId: null,
    },
  ],
  errores: [{ fila: 5, codigoActa: 'SINBASE', motivos: ['El código de acta no trae una base'] }],
  instalacionesNuevas: ['60000001'],
  catalogosNuevos: [],
};

function abrir(
  rol = 'COORDINACION',
  extra: Parameters<typeof simularApi>[0] = {},
  ruta = '/operaciones/importar',
) {
  const simulacion = simularApi({
    'POST /auth/refresh': {
      status: 200,
      cuerpo: { accessToken: 'token', usuario: { ...USUARIO_DE_PRUEBA, rol } },
    },
    'GET /importaciones/lotes': { status: 200, cuerpo: LOTES },
    ...extra,
  });
  const router = crearRouter({
    history: createMemoryHistory({ initialEntries: [ruta] }),
  });
  render(<App router={router} queryClient={crearQueryClient()} />);
  return simulacion;
}

describe('Importar de Solgas', () => {
  it('lista los lotes cargados', async () => {
    abrir();
    expect(await screen.findByRole('heading', { name: 'Importar de Solgas' })).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'L-20261201-01' })).toBeInTheDocument();
    expect(screen.getByText('asignados-ficticio.xlsx')).toBeInTheDocument();
  });

  it('Operaciones enlaza la importación solo para Gerencia y Coordinación', async () => {
    abrir('COORDINACION', {}, '/operaciones');
    expect(await screen.findByRole('heading', { name: 'Alta de servicios' })).toBeInTheDocument();
    // Una en el menú lateral y otra en la cabecera de Operaciones.
    const enlaces = screen.getAllByRole('link', { name: 'Importar de Solgas' });
    expect(enlaces.some((e) => e.closest('main') !== null)).toBe(true);
    expect(enlaces.every((e) => e.getAttribute('href') === '/operaciones/importar')).toBe(true);
  });

  it('un analista no ve el enlace de importación en Operaciones', async () => {
    abrir('ANALISTA', {}, '/operaciones');
    expect(await screen.findByRole('heading', { name: 'Alta de servicios' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Importar de Solgas' })).not.toBeInTheDocument();
  });

  it('un analista no puede abrir la pantalla', async () => {
    abrir('ANALISTA');
    expect(
      await screen.findByRole('heading', { name: 'No tienes acceso a esta pantalla' }),
    ).toBeInTheDocument();
  });

  it('valida el archivo, muestra la vista previa por pestañas y luego carga', async () => {
    const usuario = userEvent.setup();
    const simulacion = abrir('COORDINACION', {
      'POST /importaciones/asignados': () => ({ status: 201, cuerpo: VISTA_PREVIA }),
    });

    await usuario.click(await screen.findByRole('button', { name: 'Importar archivo' }));
    const dialogo = within(
      await screen.findByRole('region', { name: 'Importar asignados de Solgas' }),
    );
    expect(dialogo.getByRole('button', { name: 'Cargar' })).toBeDisabled();
    const archivo = new File(['x'], 'asignados.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    await usuario.upload(dialogo.getByLabelText('Archivo Excel (.xlsx)'), archivo);
    await usuario.click(dialogo.getByRole('button', { name: 'Validar' }));

    expect(await dialogo.findByText(/ya se importó en el lote/)).toBeInTheDocument();
    expect(dialogo.getByText('60000001MPVINTCTN50000001')).toBeInTheDocument();
    expect(dialogo.getByText('Nueva')).toBeInTheDocument();

    await usuario.click(dialogo.getByRole('tab', { name: /Actualizados/ }));
    expect(await dialogo.findByText('20/12/2026')).toBeInTheDocument();
    expect(dialogo.getByText('31/12/2026')).toBeInTheDocument();

    await usuario.click(dialogo.getByRole('tab', { name: /Omitidos/ }));
    expect(await dialogo.findByText('En STAND_BY: no se carga')).toBeInTheDocument();

    await usuario.click(dialogo.getByRole('tab', { name: /Con error/ }));
    expect(await dialogo.findByText('El código de acta no trae una base')).toBeInTheDocument();

    await usuario.click(dialogo.getByRole('button', { name: 'Cargar' }));
    expect(
      simulacion.mock.calls.some(([url]) =>
        String(url).includes('/importaciones/asignados?simular=false'),
      ),
    ).toBe(true);
  });
});
