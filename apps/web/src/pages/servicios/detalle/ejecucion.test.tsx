import { createMemoryHistory } from '@tanstack/react-router';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { App } from '@/App';
import { crearQueryClient } from '@/lib/query';
import { crearRouter } from '@/router';
import { simularApi, USUARIO_DE_PRUEBA } from '@/test/api-simulada';

// Valores ficticios.
const SERVICIO = {
  id: 10,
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
    'GET /servicios/10/registro-diario': { status: 200, cuerpo: [] },
    'GET /servicios/10/gastos-asociados': { status: 200, cuerpo: [] },
    'GET /servicios/10/reportes-campo': { status: 200, cuerpo: { trabajos: [], reportes: [] } },
    'GET /servicios/10/informe-campo': {
      status: 200,
      cuerpo: { totalDias: 1, dias: [], puntos: [] },
    },
    'GET /servicios/10/evidencias-pendientes': { status: 200, cuerpo: { faltan: [] } },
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

/** Informe enviado por la cuadrilla, con una foto (REQ-151). */
const INFORME = {
  totalDias: 1,
  dias: [
    {
      id: 21,
      numero: 1,
      fecha: '2026-03-15',
      estado: 'EN_CURSO',
      vigente: true,
      puedeResolver: true,
      envios: [
        {
          id: 3,
          estado: 'ENVIADO',
          enviadoPor: { id: 8, nombre: 'Marco Demo' },
          enviadoEn: '2026-03-15T20:00:00.000Z',
          okInternoDe: null as string | null,
          okInternoEn: null as string | null,
          okInternoPor: null as object | null,
          resueltoPor: null as object | null,
          resueltoEn: null as string | null,
          nota: null as string | null,
        },
      ],
    },
  ],
  puntos: [
    {
      clave: 'p1',
      descripcion: 'Cambio de manguera ficticia',
      agregado: true,
      verificado: null,
      falta: null,
      fotos: [
        {
          adjuntoId: 40,
          momento: 'DESPUES',
          descripcion: 'Manguera nueva',
          tomadaEn: '2026-03-15T19:00:00.000Z',
          por: 'Marco Demo',
          diaId: 21,
        },
      ],
    },
  ],
};

describe('Pestaña Ejecución', () => {
  it('REQ-151: el analista revisa el informe de campo, y lo devuelve', async () => {
    const informe = structuredClone(INFORME);
    const cuerpos: unknown[] = [];
    const ana = { id: 1, nombre: 'Ana Demo' };
    abrir({
      'GET /servicios/10/informe-campo': () => ({ status: 200, cuerpo: informe }),
      'POST /informes-campo/3/devolver': ({ cuerpo }) => {
        cuerpos.push(cuerpo);
        Object.assign(informe.dias[0]!.envios[0]!, {
          estado: 'DEVUELTO',
          resueltoPor: ana,
          resueltoEn: '2026-03-15T21:00:00.000Z',
          nota: 'Falta la placa',
        });
        informe.dias[0]!.puedeResolver = false;
        return { status: 201, cuerpo: {} };
      },
    });
    const bloque = await screen.findByRole('region', { name: 'Informe de campo' });
    expect(within(bloque).getByText('Espera el OK del analista')).toBeInTheDocument();
    expect(within(bloque).getByText(/Lo envió Marco Demo/)).toBeInTheDocument();
    await userEvent.click(within(bloque).getByRole('button', { name: /Ampliar la foto 1/ }));
    expect(await screen.findByRole('dialog')).toHaveTextContent('Manguera nueva · Marco Demo');
    await userEvent.keyboard('{Escape}');

    await userEvent.click(within(bloque).getByRole('button', { name: 'Devolver' }));
    await userEvent.type(await screen.findByLabelText(/Qué hay que corregir/), 'Falta la placa');
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Devolver' }),
    );
    expect(await within(bloque).findByText(/Devuelto por Ana Demo/)).toBeInTheDocument();
    expect(within(bloque).getByText('Por corregir: Falta la placa')).toBeInTheDocument();
    expect(cuerpos).toEqual([{ motivo: 'Falta la placa' }]);
    expect(within(bloque).queryByRole('button', { name: 'Devolver' })).not.toBeInTheDocument();
  });

  it('REQ-151: confirma el OK que se dio sin señal', async () => {
    const informe = structuredClone(INFORME);
    Object.assign(informe.dias[0]!.envios[0]!, {
      okInternoDe: 'Ana Demo',
      okInternoEn: '2026-03-15T20:30:00.000Z',
      okInternoPor: { id: 8, nombre: 'Marco Demo' },
    });
    abrir({
      'GET /servicios/10/informe-campo': () => ({ status: 200, cuerpo: informe }),
      'POST /informes-campo/3/aprobar': () => {
        Object.assign(informe.dias[0]!.envios[0]!, {
          estado: 'APROBADO',
          resueltoPor: { id: 1, nombre: 'Ana Demo' },
          resueltoEn: '2026-03-15T22:00:00.000Z',
        });
        informe.dias[0]!.puedeResolver = false;
        return { status: 201, cuerpo: {} };
      },
    });
    const bloque = await screen.findByRole('region', { name: 'Informe de campo' });
    expect(within(bloque).getByText(/Marco Demo registró el OK de Ana Demo/)).toBeInTheDocument();
    await userEvent.click(within(bloque).getByRole('button', { name: 'Confirmar el OK' }));
    expect(await within(bloque).findByText(/Ana Demo dio el OK/)).toBeInTheDocument();
  });

  it('REQ-158: en un servicio de varios días, cada día va con sus fotos y su propio OK', async () => {
    const informe = structuredClone(INFORME);
    const [dia2] = informe.dias;
    const foto = informe.puntos[0]!.fotos[0]!;
    informe.totalDias = 3;
    informe.dias = [
      {
        ...dia2!,
        id: 20,
        fecha: '2026-03-14',
        estado: 'EJECUTADO',
        puedeResolver: false,
        envios: [
          {
            ...dia2!.envios[0]!,
            id: 2,
            estado: 'APROBADO',
            resueltoPor: { id: 1, nombre: 'Ana Demo' },
            resueltoEn: '2026-03-14T22:00:00.000Z',
          },
        ],
      },
      { ...dia2!, numero: 2 },
      {
        ...dia2!,
        id: 22,
        numero: 3,
        fecha: '2026-03-16',
        estado: 'PROGRAMADO',
        puedeResolver: false,
        envios: [],
      },
    ];
    informe.puntos[0]!.fotos = [
      { ...foto, adjuntoId: 39, descripcion: 'Manguera vieja', diaId: 20 },
      foto,
    ];
    const aprobados: string[] = [];
    abrir({
      'GET /servicios/10/informe-campo': () => ({ status: 200, cuerpo: informe }),
      'POST /informes-campo/3/aprobar': () => {
        aprobados.push('3');
        Object.assign(informe.dias[1]!.envios[0]!, {
          estado: 'APROBADO',
          resueltoPor: { id: 1, nombre: 'Ana Demo' },
          resueltoEn: '2026-03-15T22:00:00.000Z',
        });
        informe.dias[1]!.puedeResolver = false;
        return { status: 201, cuerpo: {} };
      },
    });
    const bloque = await screen.findByRole('region', { name: 'Informe de campo' });
    const [primero, segundo, tercero] = within(
      within(bloque).getByRole('list', { name: 'Días de trabajo' }),
    ).getAllByText(/^Día \d de 3 · /);
    expect(primero!.closest('li')).toHaveTextContent('Día 1 de 3 · 14/03/2026Con el OK1 foto');
    expect(segundo!.closest('li')).toHaveTextContent('Día 2 de 3 · 15/03/2026Espera el OK1 foto');
    expect(tercero!.closest('li')).toHaveTextContent(
      'Día 3 de 3 · 16/03/2026Por trabajarSin fotos',
    );

    // El que espera respuesta llega abierto, solo con sus fotos; el aprobado, plegado.
    expect(within(bloque).getByText('Manguera nueva')).toBeInTheDocument();
    expect(within(bloque).queryByText('Manguera vieja')).not.toBeInTheDocument();
    await userEvent.click(primero!);
    expect(await within(bloque).findByText('Manguera vieja')).toBeInTheDocument();

    await userEvent.click(within(bloque).getByRole('button', { name: 'Dar el OK al día 2' }));
    await waitFor(() =>
      expect(segundo!.closest('li')).toHaveTextContent('Día 2 de 3 · 15/03/2026Con el OK'),
    );
    expect(aprobados).toEqual(['3']);
  });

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
    const dialogo = within(await screen.findByRole('region', { name: 'Registrar culminación' }));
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

  it('REQ-125: si faltan fotos obligatorias dice cuáles y exige el motivo', async () => {
    const cuerpos: unknown[] = [];
    abrir({
      'GET /servicios/10/evidencias-pendientes': {
        status: 200,
        cuerpo: { faltan: [{ descripcion: 'Fachada demo', falta: 'falta 1 foto' }] },
      },
      'POST /servicios/10/culminar': ({ cuerpo }) => {
        cuerpos.push(cuerpo);
        return { status: 201, cuerpo: { ...SERVICIO, estado: 'EJECUTADO' } };
      },
    });
    await userEvent.click(await screen.findByRole('button', { name: 'Registrar culminación' }));
    const dialogo = await screen.findByRole('region', { name: 'Registrar culminación' });
    expect(await within(dialogo).findByText('Falta 1 evidencia obligatoria')).toBeInTheDocument();
    expect(within(dialogo).getByText('Fachada demo: falta 1 foto')).toBeInTheDocument();

    const confirmar = within(dialogo).getByRole('button', { name: 'Registrar culminación' });
    await userEvent.click(confirmar);
    const motivo = within(dialogo).getByRole('textbox', {
      name: 'Motivo para culminar sin esas fotos',
    });
    expect(motivo).toBeInvalid();
    expect(cuerpos).toEqual([]);

    await userEvent.type(motivo, 'El líder las envía hoy');
    await userEvent.click(confirmar);
    await waitFor(() =>
      expect(cuerpos).toEqual([
        expect.objectContaining({ motivoSinFotos: 'El líder las envía hoy' }),
      ]),
    );
  });

  it('al culminar pide el odómetro del vehículo de la cuadrilla y no acepta uno menor (REQ-083)', async () => {
    const cuerpos: unknown[] = [];
    abrir({
      'GET /servicios/10/vehiculo': {
        status: 200,
        cuerpo: {
          vehiculo: {
            id: 4,
            placa: 'ABC-123',
            marca: 'Marca ficticia',
            modelo: 'Modelo Uno',
            odometroKm: 20000,
          },
        },
      },
      'POST /servicios/10/culminar': ({ cuerpo }) => {
        cuerpos.push(cuerpo);
        return { status: 201, cuerpo: {} };
      },
    });
    const usuario = userEvent.setup();

    await usuario.click(await screen.findByRole('button', { name: 'Registrar culminación' }));
    const dialogo = within(await screen.findByRole('region', { name: 'Registrar culminación' }));
    const odometro = await dialogo.findByLabelText('Odómetro del vehículo ABC-123 (km)');
    await usuario.type(odometro, '19500');
    await usuario.click(dialogo.getByRole('button', { name: 'Registrar culminación' }));
    expect(await dialogo.findByText(/No puede ser menor que el anterior/)).toBeInTheDocument();
    expect(cuerpos).toEqual([]);

    await usuario.clear(odometro);
    await usuario.type(odometro, '20180');
    await usuario.click(dialogo.getByRole('button', { name: 'Registrar culminación' }));
    await vi.waitFor(() => expect(cuerpos).toHaveLength(1));
    expect(cuerpos[0]).toMatchObject({ odometroKm: 20180 });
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
    const dialogo = within(await screen.findByRole('region', { name: 'Registrar culminación' }));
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

  it('muestra lo marcado en campo y registra el adicional que informó el líder (REQ-104)', async () => {
    const cuerpos: unknown[] = [];
    const foto = {
      id: 501,
      nombreOriginal: 'foto.jpg',
      mime: 'image/jpeg',
      tamanoBytes: 1024,
      anuladoEn: null,
    };
    abrir({
      'GET /servicios/10/archivos': {
        status: 200,
        cuerpo: [{ ...foto, tipoDocumento: null, creadoEn: '2026-03-15T15:00:00.000Z' }],
      },
      'GET /servicios/10/reportes-campo': {
        status: 200,
        cuerpo: {
          trabajos: [
            {
              lineaId: 1,
              descripcion: 'Cambio de válvula demo',
              cantidad: '2',
              unidad: 'UND',
              realizado: true,
              marcadoEn: '2026-03-15T15:00:00.000Z',
              marcadoPor: 'Líder Demo',
            },
            {
              lineaId: 2,
              descripcion: 'Pintado demo',
              cantidad: '1',
              unidad: 'UND',
              realizado: null,
              marcadoEn: null,
              marcadoPor: null,
            },
          ],
          reportes: [
            {
              id: 33,
              servicioId: 10,
              tipo: 'ADICIONAL',
              descripcion: 'Manguera ficticia',
              cantidad: '3',
              estado: 'PENDIENTE',
              respuesta: null,
              ocurridoEn: '2026-03-15T15:00:00.000Z',
              atendidoEn: null,
              archivo: foto,
              limiteInforme: null,
              creadoPor: { id: 8, nombre: 'Líder Demo' },
              atendidoPor: null,
            },
          ],
        },
      },
      'POST /servicios/10/adicionales': ({ cuerpo }) => {
        cuerpos.push(cuerpo);
        return { status: 201, cuerpo: ADICIONAL_PENDIENTE };
      },
      'POST /reportes-campo/33/descartar': ({ cuerpo }) => {
        cuerpos.push(cuerpo);
        return { status: 201, cuerpo: {} };
      },
    });
    const usuario = userEvent.setup();

    const marcados = within(
      await screen.findByRole('region', { name: 'Trabajos marcados en campo' }),
    );
    expect(marcados.getByText(/marcó 1 de 2 partidas/)).toBeInTheDocument();
    expect(marcados.getByText('Hecho')).toBeInTheDocument();
    expect(marcados.getByText('Sin marcar')).toBeInTheDocument();

    const propuestas = within(
      screen.getByRole('region', { name: 'Informados desde campo, por atender' }),
    );
    await usuario.click(propuestas.getByRole('button', { name: 'Registrar' }));
    const dialogo = within(
      await screen.findByRole('region', { name: 'Registrar adicional informado en campo' }),
    );
    expect(dialogo.getByLabelText('Descripción')).toHaveValue('Manguera ficticia');
    expect(dialogo.getByLabelText('Cantidad')).toHaveValue('3');
    await usuario.type(dialogo.getByLabelText('Monto total USD'), '90');
    await usuario.click(dialogo.getByRole('combobox', { name: 'Motivo' }));
    await usuario.click(await screen.findByRole('option', { name: 'Pedido del cliente' }));
    await usuario.click(dialogo.getByRole('button', { name: 'Guardar adicional' }));
    await vi.waitFor(() => expect(cuerpos).toHaveLength(1));
    expect(cuerpos[0]).toMatchObject({
      sustentoArchivoId: 501,
      reporteCampoId: 33,
      requiereAutorizacion: true,
      montoUsd: '90',
    });

    await usuario.click(await propuestas.findByRole('button', { name: 'Descartar' }));
    const descarte = within(
      await screen.findByRole('dialog', { name: 'Descartar adicional informado' }),
    );
    await usuario.type(descarte.getByLabelText('Motivo'), 'Ya estaba cotizado');
    await usuario.click(descarte.getByRole('button', { name: 'Descartar' }));
    await vi.waitFor(() => expect(cuerpos[1]).toEqual({ motivo: 'Ya estaba cotizado' }));
  });

  it('muestra las novedades de campo y las marca como atendidas (REQ-105)', async () => {
    const cuerpos: unknown[] = [];
    const base = {
      servicioId: 10,
      cantidad: null,
      ocurridoEn: '2026-03-15T15:00:00.000Z',
      archivo: null,
      creadoPor: { id: 8, nombre: 'Líder Demo' },
    };
    abrir({
      'GET /servicios/10/reportes-campo': {
        status: 200,
        cuerpo: {
          trabajos: [],
          reportes: [
            {
              ...base,
              id: 41,
              tipo: 'INCIDENTE',
              descripcion: 'Fuga ficticia controlada',
              estado: 'PENDIENTE',
              respuesta: null,
              atendidoEn: null,
              atendidoPor: null,
              limiteInforme: '2099-03-16T03:00:00.000Z',
            },
            {
              ...base,
              id: 40,
              tipo: 'REPROGRAMAR',
              descripcion: 'El cliente no dio acceso',
              estado: 'ATENDIDO',
              respuesta: null,
              atendidoEn: null,
              atendidoPor: null,
              limiteInforme: null,
            },
          ],
        },
      },
      'POST /reportes-campo/41/atender': ({ cuerpo }) => {
        cuerpos.push(cuerpo);
        return { status: 201, cuerpo: {} };
      },
    });
    const usuario = userEvent.setup();

    const novedades = within(await screen.findByRole('region', { name: 'Novedades de campo' }));
    expect(novedades.getByText(/Informe escrito hasta el/)).toBeInTheDocument();
    expect(novedades.getByText('Pide reprogramar')).toBeInTheDocument();
    // Lo ya atendido no se vuelve a atender.
    await usuario.click(novedades.getByRole('button', { name: 'Marcar atendido' }));
    const dialogo = within(await screen.findByRole('dialog', { name: 'Marcar como atendido' }));
    await usuario.type(dialogo.getByLabelText('Qué se hizo'), 'Informe enviado');
    await usuario.click(dialogo.getByRole('button', { name: 'Marcar atendido' }));
    await vi.waitFor(() => expect(cuerpos).toEqual([{ nota: 'Informe enviado' }]));
  });

  it('un adicional sin sustento no se envía (regla R2)', async () => {
    const simulacion = abrir();
    const usuario = userEvent.setup();

    await usuario.click(await screen.findByRole('button', { name: 'Nuevo adicional' }));
    const dialogo = within(await screen.findByRole('region', { name: 'Nuevo adicional' }));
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

  const PREVISTO = {
    id: 90,
    previsto: true,
    codigoTipo: 'MOVILIZACION',
    tipo: 'Movilización',
    fecha: '2026-03-16',
    concepto: 'Movilidad ficticia',
    detalle: null,
    moneda: 'PEN',
    montoEstimado: '100.00',
    montoDepositado: '100.00',
    responsable: null,
  };

  it('antes de ejecutar registra un gasto previsto y lo elimina con motivo (REQ-140)', async () => {
    const cuerpos: unknown[] = [];
    const previstos: unknown[] = [];
    abrir({
      'GET /personas': { status: 200, cuerpo: [] },
      'GET /servicios/10/gastos-asociados': () => ({ status: 200, cuerpo: [...previstos] }),
      'POST /servicios/10/gastos-previstos': ({ cuerpo }) => {
        cuerpos.push(cuerpo);
        previstos.push(PREVISTO);
        return { status: 201, cuerpo: PREVISTO };
      },
      'POST /servicios/10/gastos-previstos/90/eliminar': ({ cuerpo }) => {
        cuerpos.push(cuerpo);
        previstos.pop();
        return { status: 201, cuerpo: { id: 90, eliminado: true } };
      },
    });
    const usuario = userEvent.setup();
    const seccion = within(await screen.findByRole('region', { name: 'Gastos previstos' }));
    expect(await seccion.findByText('Sin gastos previstos.')).toBeInTheDocument();

    await usuario.click(seccion.getByRole('button', { name: 'Registrar gasto previsto' }));
    const dialogo = within(await screen.findByRole('region', { name: 'Registrar gasto previsto' }));
    // La fecha propuesta es la programada.
    expect(dialogo.getByLabelText('Fecha prevista')).toHaveValue('2026-03-15');
    await usuario.click(dialogo.getByRole('button', { name: 'Registrar gasto previsto' }));
    expect(await dialogo.findByText('Indica el concepto')).toBeInTheDocument();
    await usuario.type(dialogo.getByLabelText('Concepto'), 'Movilidad ficticia');
    await usuario.type(dialogo.getByLabelText('Monto previsto'), '100');
    await usuario.click(dialogo.getByRole('button', { name: 'Registrar gasto previsto' }));

    const tabla = within(await seccion.findByRole('table', { name: 'Gastos previstos' }));
    expect(tabla.getByText('Movilidad ficticia')).toBeInTheDocument();
    expect(cuerpos[0]).toMatchObject({ tipo: 'OTRO', montoEstimado: '100', responsableId: null });

    await usuario.click(tabla.getByRole('button', { name: /Eliminar el gasto previsto/ }));
    const eliminar = within(await screen.findByRole('dialog', { name: 'Eliminar gasto previsto' }));
    await usuario.type(eliminar.getByLabelText('Motivo de la eliminación'), 'No hará falta');
    await usuario.click(eliminar.getByRole('button', { name: 'Eliminar gasto' }));
    expect(await seccion.findByText('Sin gastos previstos.')).toBeInTheDocument();
    expect(cuerpos[1]).toEqual({ motivo: 'No hará falta' });
  });

  describe('Registro diario (REQ-058)', () => {
    const DIA = {
      horaInicio: '08:00',
      horaFin: '17:00',
      horasEstimadas: '9',
      inicioReal: null,
      finReal: null,
      horasEjecutadas: null,
      realizado: null,
      anuladoEn: null,
      motivoAnulacion: null,
      cerradoPor: null,
      gastos: [],
      costoTotal: {},
    };
    const GASTO = {
      id: 80,
      servicioDiaId: 1,
      tipo: 'HORAS_HOMBRE',
      seccion: 'MANO_OBRA',
      descripcion: 'Técnico — Persona Ficticia',
      unidad: 'H-H',
      cantidad: '8',
      moneda: 'USD',
      costoUnitario: '20',
      costoTotal: '160.00',
      cobrable: true,
      creadoEn: '2026-03-15T20:00:00.000Z',
      anuladoEn: null,
      motivoAnulacion: null,
      persona: { id: 4, nombres: 'Persona', apellidos: 'Ficticia' },
      perfil: { id: 3, codigo: 'TEC', nombre: 'Técnico' },
      material: null,
      tipoOtro: null,
      archivo: null,
      creadoPor: { id: 1, nombre: 'Ana Lista Demo' },
      lineas: [{ realizada: null, version: { id: 51, numero: 2, estado: 'EN_ACTUALIZACION' } }],
    };
    const DIAS = [
      {
        ...DIA,
        id: 1,
        numero: 1,
        fecha: '2026-03-15T00:00:00.000Z',
        estado: 'EJECUTADO',
        inicioReal: '2026-03-15T13:00:00.000Z',
        finReal: '2026-03-15T22:00:00.000Z',
        horasEjecutadas: '9',
        realizado: 'Cambio de válvulas del tanque 1',
        cerradoPor: { id: 1, nombre: 'Ana Lista Demo' },
        gastos: [GASTO],
        costoTotal: { USD: '160.00' },
      },
      {
        ...DIA,
        id: 2,
        numero: 2,
        fecha: '2026-03-16T00:00:00.000Z',
        estado: 'EN_CURSO',
        inicioReal: new Date(Date.now() - 3_600_000).toISOString(),
      },
    ];
    // `GET /servicios/10/dias` (programación) con los mismos días, sin gastos.
    const DIAS_PLAN = DIAS.map((dia) => ({
      id: dia.id,
      numero: dia.numero,
      fecha: dia.fecha,
      horaInicio: dia.horaInicio,
      horaFin: dia.horaFin,
      horasEstimadas: dia.horasEstimadas,
      estado: dia.estado,
      inicioReal: dia.inicioReal,
      finReal: dia.finReal,
      anuladoEn: null,
      motivoAnulacion: null,
      servicioId: 10,
      reprogramadoDeId: null,
      creadoEn: '2026-03-01T15:00:00.000Z',
      motivo: null,
      creadoPor: null,
      cerradoPor: null,
      reprogramadoA: null,
    }));

    function abrirConDias(extra: Manejadores = {}) {
      return abrir({
        'GET /servicios/10/dias': { status: 200, cuerpo: DIAS_PLAN },
        'GET /servicios/10/registro-diario': { status: 200, cuerpo: DIAS },
        'GET /perfiles-mano-obra': {
          status: 200,
          cuerpo: [
            {
              id: 3,
              codigo: 'TEC',
              nombre: 'Técnico',
              unidad: 'H-H',
              costo: '20',
              moneda: 'USD',
              activo: true,
            },
          ],
        },
        'GET /personas': { status: 200, cuerpo: [] },
        'GET /catalogos/TIPO_OTRO': { status: 200, cuerpo: [] },
        ...extra,
      });
    }

    it('muestra la línea de tiempo con lo realizado, lo gastado y la versión que lo incluye', async () => {
      abrirConDias();

      const dias = within(await screen.findByRole('list', { name: 'Días de trabajo' }));
      const dia1 = within(dias.getByRole('listitem', { name: /Día 1 de 2/ }));
      expect(dia1.getByText('Cambio de válvulas del tanque 1')).toBeInTheDocument();
      expect(dia1.getByText('Ejecutado')).toBeInTheDocument();
      const tabla = within(dia1.getByRole('table', { name: 'Gastos del día 1' }));
      expect(tabla.getByText('Horas-hombre')).toBeInTheDocument();
      expect(tabla.getByText('USD 160.00')).toBeInTheDocument();
      expect(tabla.getByText('v2')).toBeInTheDocument();
      expect(dia1.getByText('USD 160.00', { selector: 'span' })).toBeInTheDocument();
      // Con días, el inicio y el cierre van en cada día, no arriba.
      const bloque = within(screen.getByRole('region', { name: 'Inicio y culminación' }));
      expect(
        bloque.queryByRole('button', { name: 'Registrar culminación' }),
      ).not.toBeInTheDocument();
      const dia2 = within(dias.getByRole('listitem', { name: /Día 2 de 2/ }));
      expect(dia2.getByRole('button', { name: 'Cerrar último día' })).toBeInTheDocument();
    });

    it('al cerrar el día exige lo realizado y envía las horas ejecutadas', async () => {
      const cuerpos: unknown[] = [];
      const simulacion = abrirConDias({
        'POST /servicios/10/culminar': ({ cuerpo }) => {
          cuerpos.push(cuerpo);
          return {
            status: 201,
            cuerpo: {
              plazoValorizacion: new Date().toISOString(),
              diasPorTrabajar: 0,
              valorizacion: {
                versionId: 51,
                numero: 2,
                estado: 'EN_ACTUALIZACION',
                agregadas: 1,
                versionNueva: false,
              },
            },
          };
        },
      });
      const usuario = userEvent.setup();

      await usuario.click(await screen.findByRole('button', { name: 'Cerrar último día' }));
      const dialogo = within(await screen.findByRole('region', { name: /Cerrar último día/ }));
      await usuario.click(dialogo.getByRole('button', { name: 'Cerrar último día' }));
      expect(await dialogo.findByText(/Describe lo realizado/)).toBeInTheDocument();
      expect(llamadas(simulacion, 'POST', '/servicios/10/culminar')).toHaveLength(0);

      await usuario.type(dialogo.getByLabelText('Lo realizado en el día'), 'Izaje y cierre');
      await usuario.type(dialogo.getByLabelText('Horas ejecutadas'), '7.5');
      await usuario.click(dialogo.getByRole('button', { name: 'Cerrar último día' }));

      await waitFor(() => expect(cuerpos).toHaveLength(1));
      expect(cuerpos[0]).toMatchObject({ realizado: 'Izaje y cierre', horasEjecutadas: '7.5' });
    });

    it('trae un gasto previsto al registrar el del día (REQ-140)', async () => {
      const cuerpos: unknown[] = [];
      abrirConDias({
        'GET /servicios/10/gastos-asociados': { status: 200, cuerpo: [PREVISTO] },
        'POST /servicios/10/dias/2/gastos': ({ cuerpo }) => {
          cuerpos.push(cuerpo);
          return { status: 201, cuerpo: { gasto: GASTO, valorizacion: null } };
        },
      });
      const usuario = userEvent.setup();
      const dias = within(await screen.findByRole('list', { name: 'Días de trabajo' }));
      const dia2 = within(dias.getByRole('listitem', { name: /Día 2 de 2/ }));
      await usuario.click(dia2.getByRole('button', { name: 'Registrar gasto' }));
      const dialogo = within(await screen.findByRole('region', { name: 'Registrar gasto' }));

      await usuario.click(
        await dialogo.findByRole('combobox', { name: 'Traer de un gasto previsto' }),
      );
      await usuario.click(await screen.findByRole('option', { name: /Movilidad ficticia/ }));
      expect(dialogo.getByRole('radio', { name: 'Movilización' })).toBeChecked();
      expect(dialogo.getByLabelText('Descripción')).toHaveValue('Movilidad ficticia');
      const costo = dialogo.getByLabelText('Costo unitario');
      expect(costo).toHaveValue('100.00');
      await usuario.clear(costo);
      await usuario.type(costo, '85');
      await usuario.click(dialogo.getByRole('button', { name: 'Registrar gasto' }));
      await waitFor(() => expect(cuerpos).toHaveLength(1));
      expect(cuerpos[0]).toMatchObject({
        tipo: 'MOVILIZACION',
        previstoId: 90,
        costoUnitario: '85',
        moneda: 'PEN',
      });
    });

    it('registra horas-hombre con el perfil y anula un gasto con motivo', async () => {
      const cuerpos: unknown[] = [];
      const simulacion = abrirConDias({
        'POST /servicios/10/dias/2/gastos': ({ cuerpo }) => {
          cuerpos.push(cuerpo);
          return { status: 201, cuerpo: { gasto: GASTO, valorizacion: null } };
        },
        'POST /servicios/10/gastos/80/anular': {
          status: 201,
          cuerpo: { gasto: { ...GASTO, anuladoEn: new Date().toISOString() }, valorizacion: null },
        },
      });
      const usuario = userEvent.setup();

      const dias = within(await screen.findByRole('list', { name: 'Días de trabajo' }));
      const dia2 = within(dias.getByRole('listitem', { name: /Día 2 de 2/ }));
      await usuario.click(dia2.getByRole('button', { name: 'Registrar gasto' }));
      const dialogo = within(await screen.findByRole('region', { name: 'Registrar gasto' }));
      expect(dialogo.getByRole('radio', { name: 'Horas-hombre' })).toBeChecked();
      await usuario.click(dialogo.getByRole('button', { name: 'Registrar gasto' }));
      expect(await dialogo.findByText('Elige el perfil de mano de obra')).toBeInTheDocument();

      await usuario.click(dialogo.getByRole('combobox', { name: 'Perfil de mano de obra' }));
      await usuario.click(await screen.findByRole('option', { name: /Técnico/ }));
      await usuario.type(dialogo.getByLabelText('Horas'), '8');
      await usuario.click(dialogo.getByRole('button', { name: 'Registrar gasto' }));
      await waitFor(() => expect(cuerpos).toHaveLength(1));
      expect(cuerpos[0]).toMatchObject({
        tipo: 'HORAS_HOMBRE',
        perfilId: 3,
        cantidad: '8',
        cobrable: true,
      });

      const dia1 = within(dias.getByRole('listitem', { name: /Día 1 de 2/ }));
      await usuario.click(dia1.getByRole('button', { name: 'Anular' }));
      const anular = within(await screen.findByRole('dialog', { name: 'Anular gasto' }));
      await usuario.type(anular.getByLabelText('Motivo de la anulación'), 'Cargado dos veces');
      await usuario.click(anular.getByRole('button', { name: 'Anular' }));
      await waitFor(() =>
        expect(llamadas(simulacion, 'POST', '/servicios/10/gastos/80/anular')).toHaveLength(1),
      );
    });
  });
});
