import { createMemoryHistory } from '@tanstack/react-router';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { App } from '@/App';
import { crearQueryClient } from '@/lib/query';
import { crearRouter } from '@/router';
import { simularApi, USUARIO_DE_PRUEBA } from '@/test/api-simulada';

// Valores ficticios.
const SERVICIO = {
  id: 10,
  ot: '50000001',
  baseId: 1,
  codigoActa: '60000001-MPV-INT-CTL-50000001',
  estado: 'PROGRAMADO',
  fechaAsignacion: '2026-03-01T00:00:00.000Z',
  fechaLimite: '2099-12-31T00:00:00.000Z',
  requiereHomologacion: false,
  estadoHomologacion: null,
  reprogramaciones: 0,
  cuadrillaId: 5,
  fechaProgramada: '2026-03-15T00:00:00.000Z',
  anuladoEn: null,
  instalacion: { id: 3, numero: '60000001', razonSocial: 'Cliente Ficticio S.A.' },
  base: { id: 1, codigo: 'CTL', nombre: 'Base Central' },
  actividad: { id: 7, codigo: 'MANT', nombre: 'Mantenimiento preventivo' },
  tanqueId: null,
  codigoServicioId: null,
  activoActaId: null,
  condicionHorariaId: null,
  ingenieroSolgas: null,
  indicaciones: null,
  observaciones: null,
  motivoAnulacion: null,
  inicioReal: null,
  culminadoEn: null,
  valorizadoEn: null,
  fueraDePlazo: false,
  creadoEn: '2026-03-01T15:00:00.000Z',
  actualizadoEn: '2026-03-05T15:00:00.000Z',
  tanque: null,
  codigoServicio: null,
  activoActa: null,
  condicionHoraria: null,
  cuadrilla: { id: 5, codigo: 'CTL-01', nombre: null },
  historial: [],
};

const ADICIONAL_PENDIENTE = {
  id: 70,
  servicioId: 10,
  partidaId: null,
  descripcion: 'Cambio de válvula ficticia',
  cantidad: '1',
  montoUsd: '1250.5',
  estado: 'PENDIENTE',
  requiereAutorizacion: true,
  comentario: null,
  creadoEn: '2026-03-15T15:00:00.000Z',
  resueltoEn: null,
  anuladoEn: null,
  motivoAnulacion: null,
  partida: null,
  motivo: { id: 90, codigo: 'CLI', nombre: 'Pedido del cliente' },
  sustento: {
    id: 300,
    nombreOriginal: 'sustento.pdf',
    mime: 'application/pdf',
    tamanoBytes: 2048,
    anuladoEn: null,
  },
  autorizacion: null,
};

const MENSAJE_R1 =
  'Regla R1: el servicio no tiene la prevalorización cerrada (versión PRELIMINAR). ' +
  'Ciérrala antes de iniciar o culminar el servicio';

type Manejadores = Parameters<typeof simularApi>[0];

function abrir(extra: Manejadores = {}) {
  const simulacion = simularApi({
    'POST /auth/refresh': {
      status: 200,
      cuerpo: { accessToken: 'token', usuario: USUARIO_DE_PRUEBA },
    },
    'GET /servicios/10': { status: 200, cuerpo: SERVICIO },
    'GET /servicios/10/archivos': { status: 200, cuerpo: [] },
    'GET /servicios/10/adicionales': { status: 200, cuerpo: [] },
    'GET /cuadrillas': { status: 200, cuerpo: [] },
    'GET /parametros': {
      status: 200,
      cuerpo: [{ grupo: 'Plazos', parametros: [{ clave: 'HORAS_VALORIZACION', valor: '12' }] }],
    },
    'GET /catalogos/TIPO_DOCUMENTO': {
      status: 200,
      cuerpo: [{ id: 80, tipo: 'TIPO_DOCUMENTO', codigo: 'ACTA', nombre: 'Acta' }],
    },
    'GET /catalogos/MOTIVO_ADICIONAL': {
      status: 200,
      cuerpo: [{ id: 90, tipo: 'MOTIVO_ADICIONAL', codigo: 'CLI', nombre: 'Pedido del cliente' }],
    },
    'GET /partidas': { status: 200, cuerpo: [] },
    ...extra,
  });
  const router = crearRouter({
    history: createMemoryHistory({ initialEntries: ['/servicios/10?pestana=ejecucion'] }),
  });
  render(<App router={router} queryClient={crearQueryClient()} />);
  return simulacion;
}

function llamadas(simulacion: ReturnType<typeof simularApi>, metodo: string, ruta: string) {
  return simulacion.mock.calls.filter(
    ([url, opciones]) =>
      String(url).split('?')[0] === `/api${ruta}` && (opciones?.method ?? 'GET') === metodo,
  );
}

describe('Pestaña Ejecución', () => {
  it('culmina el servicio y muestra el plazo de valorización', async () => {
    let culminado = false;
    const cuerpos: unknown[] = [];
    const simulacion = abrir({
      'GET /servicios/10': () => ({
        status: 200,
        cuerpo: culminado
          ? {
              ...SERVICIO,
              estado: 'EJECUTADO',
              inicioReal: new Date(Date.now() - 3_600_000).toISOString(),
              culminadoEn: new Date().toISOString(),
              historial: [
                {
                  id: 9,
                  tipo: 'CULMINACION',
                  comentario: 'Sin novedad',
                  antes: { estado: 'PROGRAMADO' },
                  despues: { estado: 'EJECUTADO' },
                  fecha: new Date().toISOString(),
                  motivo: null,
                  usuario: { id: 1, nombre: 'Ana Lista Demo' },
                },
              ],
            }
          : SERVICIO,
      }),
      'POST /servicios/10/culminar': ({ cuerpo }) => {
        cuerpos.push(cuerpo);
        culminado = true;
        return { status: 201, cuerpo: {} };
      },
    });
    const usuario = userEvent.setup();

    await usuario.click(await screen.findByRole('button', { name: 'Registrar culminación' }));
    const dialogo = within(await screen.findByRole('dialog', { name: 'Registrar culminación' }));
    expect(dialogo.getByLabelText('Fecha y hora de culminación')).not.toHaveValue('');
    await usuario.type(dialogo.getByLabelText('Comentario'), 'Sin novedad');
    await usuario.click(dialogo.getByRole('button', { name: 'Registrar culminación' }));

    const plazo = await screen.findByRole('status', { name: 'Plazo de valorización' });
    expect(plazo).toHaveTextContent(/Vence (hoy|mañana) \d{2}:\d{2}/);
    expect(plazo).toHaveTextContent(/Quedan 1[12] h/);
    expect(llamadas(simulacion, 'POST', '/servicios/10/culminar')).toHaveLength(1);
    expect(cuerpos[0]).toMatchObject({ comentario: 'Sin novedad' });
    expect((cuerpos[0] as { fechaHora: string }).fechaHora).toMatch(/Z$/);
    const bloque = within(screen.getByRole('region', { name: 'Inicio y culminación' }));
    expect(bloque.getByText('Ana Lista Demo')).toBeInTheDocument();
    expect(bloque.getByText('Ejecutado', { selector: 'span[data-estado]' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Registrar culminación' })).not.toBeInTheDocument();
  });

  it('si falta la prevalorización (regla R1) muestra el aviso y el enlace', async () => {
    abrir({
      'POST /servicios/10/culminar': {
        status: 409,
        cuerpo: { statusCode: 409, message: MENSAJE_R1 },
      },
    });
    const usuario = userEvent.setup();

    await usuario.click(await screen.findByRole('button', { name: 'Registrar culminación' }));
    const dialogo = within(await screen.findByRole('dialog', { name: 'Registrar culminación' }));
    await usuario.click(dialogo.getByRole('button', { name: 'Registrar culminación' }));

    expect(await dialogo.findByRole('alert')).toHaveTextContent('Regla R1');
    expect(dialogo.getByRole('link', { name: 'Ir a la prevalorización' })).toHaveAttribute(
      'href',
      '/servicios/10/prevalorizacion',
    );
  });

  it('no sube un archivo de más de 20 MB', async () => {
    const simulacion = abrir();
    const usuario = userEvent.setup();

    await usuario.click(await screen.findByRole('button', { name: 'Subir documento' }));
    const dialogo = within(await screen.findByRole('dialog', { name: 'Subir documento' }));
    await usuario.click(dialogo.getByRole('combobox', { name: 'Tipo de documento' }));
    await usuario.click(await screen.findByRole('option', { name: 'Acta' }));

    const grande = new File(['%PDF-'], 'acta-escaneada.pdf', { type: 'application/pdf' });
    Object.defineProperty(grande, 'size', { value: 21 * 1024 * 1024 });
    await usuario.upload(dialogo.getByLabelText('Archivo'), grande);

    expect(await dialogo.findByText(/el máximo es 20 MB/)).toBeInTheDocument();
    expect(dialogo.getByLabelText('Archivo')).toHaveAttribute('aria-invalid', 'true');
    await usuario.click(dialogo.getByRole('button', { name: 'Subir' }));

    expect(await dialogo.findByText(/el máximo es 20 MB/)).toBeInTheDocument();
    expect(llamadas(simulacion, 'POST', '/servicios/10/archivos')).toHaveLength(0);
  });

  it('un adicional sin sustento no se envía (regla R2)', async () => {
    const simulacion = abrir();
    const usuario = userEvent.setup();

    await usuario.click(await screen.findByRole('button', { name: 'Nuevo adicional' }));
    const dialogo = within(await screen.findByRole('dialog', { name: 'Nuevo adicional' }));
    await usuario.type(dialogo.getByLabelText('Descripción'), 'Cambio de manguera');
    await usuario.type(dialogo.getByLabelText('Monto total USD'), '150.50');
    await usuario.click(dialogo.getByRole('combobox', { name: 'Motivo' }));
    await usuario.click(await screen.findByRole('option', { name: 'Pedido del cliente' }));
    await usuario.click(dialogo.getByRole('button', { name: 'Guardar adicional' }));

    expect(
      await dialogo.findByText('Regla R2: adjunta el archivo de sustento del adicional.'),
    ).toBeInTheDocument();
    expect(llamadas(simulacion, 'POST', '/servicios/10/archivos')).toHaveLength(0);
    expect(llamadas(simulacion, 'POST', '/servicios/10/adicionales')).toHaveLength(0);
  });

  it('rechazar un adicional exige el comentario', async () => {
    const simulacion = abrir({
      'GET /servicios/10/adicionales': { status: 200, cuerpo: [ADICIONAL_PENDIENTE] },
    });
    const usuario = userEvent.setup();

    const tabla = within(await screen.findByRole('table', { name: 'Adicionales del servicio' }));
    expect(tabla.getByText('1,250.50')).toBeInTheDocument();
    expect(tabla.getByText('Pendiente')).toBeInTheDocument();
    await usuario.click(tabla.getByRole('button', { name: 'Rechazar' }));
    const dialogo = within(await screen.findByRole('dialog', { name: 'Rechazar adicional' }));
    await usuario.click(dialogo.getByRole('button', { name: 'Rechazar' }));

    expect(
      await dialogo.findByText('Indica el motivo del rechazo (mínimo 3 caracteres)'),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(llamadas(simulacion, 'POST', '/adicionales/70/rechazar')).toHaveLength(0),
    );
  });
});
