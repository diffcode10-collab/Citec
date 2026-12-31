import { createMemoryHistory } from '@tanstack/react-router';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { App } from '@/App';
import { crearQueryClient } from '@/lib/query';
import { crearRouter } from '@/router';
import { simularApi, USUARIO_DE_PRUEBA } from '@/test/api-simulada';

// Valores ficticios.
const BASES = [{ id: 1, codigo: 'CTL', nombre: 'Base Central' }];

const SERVICIO = {
  id: 20,
  baseId: 1,
  codigoActa: 'ACTA-HOM-0001',
  estado: 'PENDIENTE',
  fechaAsignacion: '2026-03-01T00:00:00.000Z',
  fechaLimite: '2099-12-31T00:00:00.000Z',
  fechaProgramada: null,
  requiereHomologacion: true,
  estadoHomologacion: 'PENDIENTE_HOMOLOGACION',
  anuladoEn: null,
  instalacion: { id: 3, numero: '000777', razonSocial: 'Cliente Ficticio S.A.' },
  base: { id: 1, codigo: 'CTL', nombre: 'Base Central' },
  actividad: { id: 7, codigo: 'MANT', nombre: 'Mantenimiento' },
};

const LISTA = {
  total: 2,
  pagina: 1,
  porPagina: 25,
  datos: [
    { ...SERVICIO, requisitos: { total: 2, subsanados: 1 } },
    {
      ...SERVICIO,
      id: 21,
      codigoActa: 'ACTA-HOM-0002',
      estadoHomologacion: 'CONCLUIDO',
      requisitos: { total: 1, subsanados: 1 },
    },
  ],
};

const requisito = (id: number, descripcion: string, subsanado: boolean) => ({
  id,
  servicioId: 20,
  descripcion,
  observacion: null,
  estado: subsanado ? 'CONCLUIDO' : 'PENDIENTE_HOMOLOGACION',
  subsanado,
  subsanadoEn: subsanado ? '2026-03-02T10:00:00.000Z' : null,
  creadoEn: '2026-03-01T10:00:00.000Z',
  actualizadoEn: '2026-03-01T10:00:00.000Z',
  anuladoEn: null,
  motivoAnulacion: null,
  creadoPor: { id: 1, nombre: 'Ana Lista Demo' },
  subsanadoPor: subsanado ? { id: 2, nombre: 'Sofía SOMA' } : null,
  sustento: null,
});

const DETALLE = {
  ...SERVICIO,
  requisitos: [requisito(1, 'SCTR vigente', true), requisito(2, 'Charla de inducción', false)],
  historial: [
    {
      id: 9,
      comentario: null,
      antes: { estadoHomologacion: 'ELABORADO' },
      despues: { estadoHomologacion: 'PENDIENTE_HOMOLOGACION' },
      fecha: '2026-03-02T09:00:00.000Z',
      usuario: { id: 2, nombre: 'Sofía SOMA', rol: 'SOMA' },
    },
  ],
};

const SOMA = { ...USUARIO_DE_PRUEBA, rol: 'SOMA' };

type Manejadores = Parameters<typeof simularApi>[0];

function abrir(usuario: Record<string, unknown>, ruta: string, extra: Manejadores = {}) {
  const simulacion = simularApi({
    'POST /auth/refresh': { status: 200, cuerpo: { accessToken: 'token', usuario } },
    'GET /bases': { status: 200, cuerpo: BASES },
    'GET /homologacion': { status: 200, cuerpo: LISTA },
    'GET /homologacion/20': { status: 200, cuerpo: DETALLE },
    'GET /reportes-campo/pendientes': { status: 200, cuerpo: [] },
    ...extra,
  });
  const router = crearRouter({ history: createMemoryHistory({ initialEntries: [ruta] }) });
  render(<App router={router} queryClient={crearQueryClient()} />);
  return simulacion;
}

describe('Módulo de Homologación (REQ-056)', () => {
  it('lista los servicios con su estado, el avance de requisitos y «Homologación lista»', async () => {
    abrir(USUARIO_DE_PRUEBA, '/homologacion');

    expect(await screen.findByRole('heading', { name: 'Homologación' })).toBeInTheDocument();
    const tabla = within(
      await screen.findByRole('table', { name: 'Servicios que requieren homologación' }),
    );
    const pendiente = (await tabla.findByText('ACTA-HOM-0001')).closest('tr')!;
    expect(within(pendiente).getByText('Pendiente de homologación')).toBeInTheDocument();
    expect(within(pendiente).getByText('1 de 2')).toBeInTheDocument();
    const concluido = tabla.getByText('ACTA-HOM-0002').closest('tr')!;
    expect(within(concluido).getByText('Homologación lista')).toBeInTheDocument();
  });

  it('el SOMA atiende desde aquí los incidentes de campo (REQ-105)', async () => {
    const cuerpos: unknown[] = [];
    const reporte = {
      servicioId: 10,
      descripcion: 'Fuga ficticia controlada',
      cantidad: null,
      estado: 'PENDIENTE',
      respuesta: null,
      ocurridoEn: '2026-03-15T15:00:00.000Z',
      atendidoEn: null,
      archivo: null,
      limiteInforme: '2099-03-16T03:00:00.000Z',
      creadoPor: { id: 8, nombre: 'Líder Demo' },
      atendidoPor: null,
      servicio: {
        id: 10,
        codigoActa: 'ACTA-1',
        instalacion: { razonSocial: 'Cliente Ficticio S.A.' },
      },
    };
    abrir(SOMA, '/homologacion', {
      'GET /reportes-campo/pendientes': {
        status: 200,
        cuerpo: [
          { ...reporte, id: 5, tipo: 'INCIDENTE' },
          { ...reporte, id: 6, tipo: 'ADICIONAL', descripcion: 'Manguera ficticia' },
        ],
      },
      'POST /reportes-campo/5/atender': ({ cuerpo }) => {
        cuerpos.push(cuerpo);
        return { status: 201, cuerpo: {} };
      },
    });
    const usuario = userEvent.setup();
    const panel = within(
      await screen.findByRole('region', { name: 'Incidentes de campo por atender (1)' }),
    );
    // Los adicionales los ve la oficina, no el SOMA.
    expect(panel.queryByText('Manguera ficticia')).not.toBeInTheDocument();
    await usuario.click(panel.getByRole('button', { name: 'Marcar atendido' }));
    const dialogo = within(await screen.findByRole('dialog', { name: 'Marcar como atendido' }));
    await usuario.type(dialogo.getByLabelText('Qué se hizo'), 'Informe enviado');
    await usuario.click(dialogo.getByRole('button', { name: 'Marcar atendido' }));
    await waitFor(() => expect(cuerpos).toEqual([{ nota: 'Informe enviado' }]));
  });

  it('filtra por estado', async () => {
    const simulacion = abrir(USUARIO_DE_PRUEBA, '/homologacion');
    const usuario = userEvent.setup();
    await screen.findByText('ACTA-HOM-0001');

    await usuario.click(screen.getByRole('combobox', { name: 'Estado' }));
    await usuario.click(await screen.findByRole('option', { name: 'Observado' }));
    await expect
      .poll(() => simulacion.mock.calls.some(([url]) => String(url).includes('estado=OBSERVADO')))
      .toBe(true);
  });

  it('el SOMA ve Homologación en el menú, no el tablero ni los reportes, y su inicio es el módulo', async () => {
    abrir(SOMA, '/');

    expect(await screen.findByRole('heading', { name: 'Homologación' })).toBeInTheDocument();
    const menu = screen.getByRole('navigation', { name: 'Principal' });
    expect(within(menu).getByRole('link', { name: 'Homologación' })).toBeInTheDocument();
    expect(within(menu).queryByRole('link', { name: 'Inicio' })).not.toBeInTheDocument();
    expect(within(menu).queryByRole('link', { name: 'Reportes en Excel' })).not.toBeInTheDocument();
    expect(
      within(menu).queryByRole('link', { name: 'Actividades y partidas' }),
    ).not.toBeInTheDocument();
  });

  it('un rol sin acceso al módulo no lo ve en el menú y, por URL, ve un aviso', async () => {
    abrir({ ...USUARIO_DE_PRUEBA, rol: 'PRACTICANTE' }, '/homologacion/20');

    expect(
      await screen.findByRole('heading', { name: 'No tienes acceso a esta pantalla' }),
    ).toBeInTheDocument();
    const menu = screen.getByRole('navigation', { name: 'Principal' });
    expect(within(menu).queryByRole('link', { name: 'Homologación' })).not.toBeInTheDocument();
  });

  it('el SOMA mueve el estado: no se concluye a mano y «Observado» exige comentario', async () => {
    const cambios: unknown[] = [];
    abrir(SOMA, '/homologacion/20', {
      'POST /homologacion/20/estado': ({ cuerpo }) => {
        cambios.push(cuerpo);
        return { status: 201, cuerpo: { ...DETALLE, estadoHomologacion: 'OBSERVADO' } };
      },
    });
    const usuario = userEvent.setup();

    expect(
      await screen.findByRole('heading', { name: 'Homologación · Acta ACTA-HOM-0001' }),
    ).toBeInTheDocument();
    expect(screen.getByText('1 de 2 concluidos')).toBeInTheDocument();
    // El SOMA no registra requisitos.
    expect(screen.queryByRole('button', { name: /Agregar requisito/ })).not.toBeInTheDocument();

    // La homologación concluye sola cuando todos sus requisitos están concluidos.
    expect(screen.queryByRole('button', { name: 'Concluir homologación' })).not.toBeInTheDocument();
    expect(screen.getByText(/concluye sola cuando todos están concluidos/)).toBeInTheDocument();

    await usuario.click(screen.getByRole('button', { name: 'Registrar observación' }));
    const dialogo = within(await screen.findByRole('dialog', { name: 'Registrar observación' }));
    await usuario.click(dialogo.getByRole('button', { name: 'Registrar observación' }));
    expect(await dialogo.findByText(/Indica qué observó la homologación/)).toBeInTheDocument();
    expect(cambios).toHaveLength(0);

    await usuario.type(
      dialogo.getByLabelText('Observación de la homologación'),
      'Falta el SCTR del ayudante',
    );
    await usuario.click(dialogo.getByRole('button', { name: 'Registrar observación' }));
    await expect.poll(() => cambios.length).toBe(1);
    expect(cambios[0]).toEqual({ estado: 'OBSERVADO', comentario: 'Falta el SCTR del ayudante' });
  });

  it('el analista registra requisitos pero no mueve el estado', async () => {
    const nuevos: unknown[] = [];
    abrir(USUARIO_DE_PRUEBA, '/homologacion/20', {
      'POST /homologacion/20/requisitos': ({ cuerpo }) => {
        nuevos.push(cuerpo);
        return { status: 201, cuerpo: requisito(3, 'Póliza vigente', false) };
      },
    });
    const usuario = userEvent.setup();

    await screen.findByRole('heading', { name: 'Homologación · Acta ACTA-HOM-0001' });
    expect(screen.queryByRole('button', { name: 'Registrar observación' })).not.toBeInTheDocument();
    expect(screen.getByText(/El SOMA mueve el estado/)).toBeInTheDocument();

    await usuario.type(screen.getByLabelText('Requisito'), 'Póliza vigente');
    await usuario.click(screen.getByRole('button', { name: 'Agregar requisito' }));
    await expect.poll(() => nuevos.length).toBe(1);
    expect(nuevos[0]).toEqual({ descripcion: 'Póliza vigente', observacion: null });
  });

  it('el SOMA cambia el estado de cada requisito; observar exige comentario', async () => {
    const cambios: unknown[] = [];
    abrir(SOMA, '/homologacion/20', {
      'POST /homologacion/requisitos/2/estado': ({ cuerpo }) => {
        cambios.push(cuerpo);
        return { status: 201, cuerpo: requisito(2, 'Charla de inducción', true) };
      },
    });
    const usuario = userEvent.setup();
    await screen.findByRole('heading', { name: 'Homologación · Acta ACTA-HOM-0001' });

    // Cada requisito muestra su propio estado.
    const filas = screen
      .getAllByRole('listitem')
      .filter((f) => f.textContent?.includes('SCTR vigente') || f.textContent?.includes('Charla'));
    expect(within(filas[0]!).getByText('Concluido')).toBeInTheDocument();
    expect(within(filas[1]!).getByText('Pendiente de homologación')).toBeInTheDocument();
    // Lo concluido solo lo reabren Gerencia y Coordinación: el SOMA no ve esa opción.
    expect(
      screen.queryByRole('button', { name: 'Cambiar estado del requisito SCTR vigente' }),
    ).not.toBeInTheDocument();
    // REQ-079: el selector muestra el estado actual del requisito.
    expect(
      screen.getByRole('button', { name: 'Cambiar estado del requisito Charla de inducción' }),
    ).toHaveTextContent('Estado:Pendiente de homologación');

    await usuario.click(
      screen.getByRole('button', { name: 'Cambiar estado del requisito Charla de inducción' }),
    );
    await usuario.click(await screen.findByRole('menuitem', { name: 'Marcar observado' }));
    let dialogo = within(await screen.findByRole('dialog', { name: 'Marcar observado' }));
    await usuario.click(dialogo.getByRole('button', { name: 'Marcar observado' }));
    expect(await dialogo.findByText(/Indica qué se observó/)).toBeInTheDocument();
    expect(cambios).toHaveLength(0);
    await usuario.keyboard('{Escape}');

    await usuario.click(
      screen.getByRole('button', { name: 'Cambiar estado del requisito Charla de inducción' }),
    );
    await usuario.click(await screen.findByRole('menuitem', { name: 'Marcar concluido' }));
    dialogo = within(await screen.findByRole('dialog', { name: 'Marcar concluido' }));
    await usuario.click(dialogo.getByRole('button', { name: 'Marcar concluido' }));
    await expect.poll(() => cambios.length).toBe(1);
    expect(cambios[0]).toEqual({ estado: 'CONCLUIDO', comentario: null });
  });

  it('Coordinación reabre un requisito concluido, con motivo', async () => {
    const cambios: unknown[] = [];
    const concluida = {
      ...DETALLE,
      estadoHomologacion: 'CONCLUIDO',
      requisitos: [requisito(1, 'SCTR vigente', true)],
    };
    abrir({ ...USUARIO_DE_PRUEBA, rol: 'COORDINACION' }, '/homologacion/20', {
      'GET /homologacion/20': { status: 200, cuerpo: concluida },
      'POST /homologacion/requisitos/1/estado': ({ cuerpo }) => {
        cambios.push(cuerpo);
        return { status: 201, cuerpo: requisito(1, 'SCTR vigente', false) };
      },
    });
    const usuario = userEvent.setup();
    await screen.findByRole('heading', { name: 'Homologación · Acta ACTA-HOM-0001' });

    await usuario.click(
      screen.getByRole('button', { name: 'Cambiar estado del requisito SCTR vigente' }),
    );
    await usuario.click(await screen.findByRole('menuitem', { name: 'Reabrir requisito' }));
    const dialogo = within(await screen.findByRole('dialog', { name: 'Reabrir requisito' }));
    await usuario.click(dialogo.getByRole('button', { name: 'Reabrir requisito' }));
    expect(await dialogo.findByText(/Indica el motivo/)).toBeInTheDocument();
    await usuario.type(dialogo.getByLabelText('Motivo de la reapertura'), 'Solgas pidió otro SCTR');
    await usuario.click(dialogo.getByRole('button', { name: 'Reabrir requisito' }));
    await expect.poll(() => cambios.length).toBe(1);
    expect(cambios[0]).toEqual({
      estado: 'LEVANTAMIENTO_OBSERVACIONES',
      comentario: 'Solgas pidió otro SCTR',
    });
    // También se puede reabrir la homologación completa.
    expect(screen.getByRole('button', { name: 'Reabrir homologación' })).toBeEnabled();
  });

  it('REQ-079: el historial se lee como una conversación, con autor, rol y acción', async () => {
    abrir({ ...SOMA, id: 2 }, '/homologacion/20', {
      'GET /homologacion/20': {
        status: 200,
        cuerpo: {
          ...DETALLE,
          historial: [
            {
              id: 10,
              comentario: 'Falta el SCTR del ayudante',
              antes: null,
              despues: null,
              fecha: '2026-03-02T10:00:00.000Z',
              usuario: { id: 7, nombre: 'Carla Coordina', rol: 'COORDINACION' },
            },
            ...DETALLE.historial,
          ],
        },
      },
    });
    const historial = within(
      await screen.findByRole('list', { name: 'Historial de la homologación' }),
    );
    const mensajes = historial.getAllByRole('listitem');
    // Lo más antiguo arriba; lo propio se firma como «Tú».
    expect(mensajes[0]).toHaveTextContent('Tú · SOMA');
    expect(mensajes[0]).toHaveTextContent('Homologación: Elaborado → Pendiente de homologación');
    expect(mensajes[1]).toHaveTextContent('Carla Coordina · Coordinación');
    expect(mensajes[1]).toHaveTextContent('Falta el SCTR del ayudante');
  });
});
