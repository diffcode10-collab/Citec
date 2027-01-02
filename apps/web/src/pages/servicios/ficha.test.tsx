import { createMemoryHistory } from '@tanstack/react-router';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { App } from '@/App';
import { crearQueryClient } from '@/lib/query';
import { crearRouter } from '@/router';
import { simularApi, USUARIO_DE_PRUEBA } from '@/test/api-simulada';
import { DISPONIBILIDAD_SIMULADA } from '@/test/programar';

// Valores ficticios.
const SERVICIO = {
  id: 10,
  baseId: 1,
  codigoActa: '60000001-MPV-INT-CTL-50000001',
  estado: 'REPROGRAMADO',
  fechaAsignacion: '2026-03-01T00:00:00.000Z',
  fechaLimite: '2099-12-31T00:00:00.000Z',
  requiereHomologacion: true,
  estadoHomologacion: 'CONCLUIDO',
  reprogramaciones: 1,
  cuadrillaId: 5,
  fechaProgramada: '2026-03-15T00:00:00.000Z',
  anuladoEn: null,
  instalacion: { id: 3, numero: '60000001', razonSocial: 'Cliente Ficticio S.A.' },
  base: { id: 1, codigo: 'CTL', nombre: 'Base Central' },
  actividad: { id: 7, codigo: 'MANT', nombre: 'Mantenimiento preventivo' },
  tanqueId: null,
  codigoServicioId: 21,
  activoActaId: 31,
  condicionHorariaId: null,
  ingenieroSolgas: 'Ing. Ficticio',
  indicaciones: null,
  observaciones: null,
  motivoAnulacion: null,
  creadoEn: '2026-03-01T15:00:00.000Z',
  actualizadoEn: '2026-03-05T15:00:00.000Z',
  tanque: null,
  codigoServicio: { id: 21, codigo: 'MPV', nombre: 'Preventivo' },
  activoActa: { id: 31, codigo: 'INT', nombre: 'Instalación' },
  condicionHoraria: null,
  cuadrilla: { id: 5, codigo: 'CTL-01', nombre: null },
  escalamiento: null,
  historial: [
    {
      id: 2,
      tipo: 'REPROGRAMACION',
      comentario: 'El cliente pidió otra fecha',
      antes: { fechaProgramada: '2026-03-10' },
      despues: { fechaProgramada: '2026-03-15', accionTomada: 'Se coordinó con el cliente' },
      fecha: '2026-03-05T15:00:00.000Z',
      motivo: { id: 40, codigo: 'CLI', nombre: 'Cliente no disponible' },
      usuario: { id: 1, nombre: 'Ana Lista Demo' },
    },
    {
      id: 1,
      tipo: 'CREACION',
      comentario: null,
      antes: null,
      despues: { estado: 'PENDIENTE', codigoActa: '60000001-MPV-INT-CTL-50000001' },
      fecha: '2026-03-01T15:00:00.000Z',
      motivo: null,
      usuario: { id: 1, nombre: 'Ana Lista Demo' },
    },
  ],
};

/** Servicio sin programar: sin cuadrilla ni fecha. */
const SERVICIO_PENDIENTE = {
  ...SERVICIO,
  estado: 'PENDIENTE',
  reprogramaciones: 0,
  cuadrillaId: null,
  cuadrilla: null,
  fechaProgramada: null,
  horaProgramada: null,
  historial: [],
};

/** REQ-057: dos días de trabajo no seguidos; el primero ya se ejecutó. */
function dia(id: number, numero: number, fecha: string, estado: string, extra = {}) {
  return {
    id,
    servicioId: 10,
    numero,
    fecha: `${fecha}T00:00:00.000Z`,
    horaInicio: '08:00',
    horaFin: '12:00',
    horasEstimadas: '4.00',
    estado,
    inicioReal: null,
    finReal: null,
    reprogramadoDeId: null,
    anuladoEn: null,
    motivoAnulacion: null,
    creadoEn: '2026-03-01T15:00:00.000Z',
    motivo: null,
    creadoPor: { id: 1, nombre: 'Ana Lista Demo' },
    cerradoPor: null,
    reprogramadoA: null,
    ...extra,
  };
}
const DIAS = [
  dia(1, 1, '2099-03-10', 'EJECUTADO', {
    inicioReal: '2099-03-10T13:00:00.000Z',
    finReal: '2099-03-10T17:00:00.000Z',
  }),
  dia(3, 0, '2099-03-12', 'REPROGRAMADO', {
    motivo: { id: 40, codigo: 'CLI', nombre: 'Cliente no disponible' },
    reprogramadoA: { id: 2, fecha: '2099-03-15T00:00:00.000Z' },
  }),
  dia(2, 2, '2099-03-15', 'PROGRAMADO', {
    reprogramadoDeId: 3,
    // REQ-059: personal del día (valores ficticios).
    personal: [
      {
        asignacionId: 9,
        personaId: 101,
        nombre: 'Rosa Quispe',
        cargo: 'Técnico',
        esLider: true,
        base: { id: 1, codigo: 'CTL', nombre: 'Lima' },
      },
    ],
  }),
];

let parches: Record<string, unknown>[] = [];
let accionesDia: { ruta: string; cuerpo: unknown }[] = [];
let desprogramaciones: unknown[] = [];
let marcas: { ruta: string; cuerpo: unknown }[] = [];

function abrir(
  usuario: unknown = USUARIO_DE_PRUEBA,
  ruta = '/servicios/10',
  servicio: Record<string, unknown> = SERVICIO,
) {
  parches = [];
  accionesDia = [];
  desprogramaciones = [];
  marcas = [];
  const simulacion = simularApi({
    'POST /auth/refresh': { status: 200, cuerpo: { accessToken: 'token', usuario } },
    'GET /servicios/10': { status: 200, cuerpo: servicio },
    'GET /servicios/10/dias': {
      status: 200,
      cuerpo: servicio.cuadrillaId === null ? [] : DIAS,
    },
    'POST /servicios/10/dias/2/anular': ({ cuerpo }) => {
      accionesDia.push({ ruta: 'anular', cuerpo });
      return { status: 201, cuerpo: { ...DIAS[2], estado: 'ANULADO' } };
    },
    ...DISPONIBILIDAD_SIMULADA,
    'PUT /servicios/10/dias/2/personal': ({ cuerpo }) => {
      accionesDia.push({ ruta: 'personal', cuerpo });
      return { status: 200, cuerpo: { dia: DIAS[2], advertencias: [] } };
    },
    'POST /servicios/10/dias': ({ cuerpo }) => {
      accionesDia.push({ ruta: 'agregar', cuerpo });
      return { status: 201, cuerpo: { dia: DIAS[2], advertencias: [] } };
    },
    'POST /servicios/10/desprogramar': ({ cuerpo }) => {
      desprogramaciones.push(cuerpo);
      return { status: 201, cuerpo: { ...servicio, estado: 'PENDIENTE' } };
    },
    'POST /servicios/10/reasignar': {
      status: 409,
      cuerpo: {
        statusCode: 409,
        message:
          'Regla R1: el servicio no tiene la prevalorización cerrada (versión PRELIMINAR). ' +
          'Ciérrala antes de iniciar o culminar el servicio',
      },
    },
    'GET /catalogos/MOTIVO_REASIGNACION': {
      status: 200,
      cuerpo: [{ id: 41, tipo: 'MOTIVO_REASIGNACION', codigo: 'CAR', nombre: 'Carga de trabajo' }],
    },
    'GET /cuadrillas': {
      status: 200,
      cuerpo: [{ id: 5, codigo: 'CTL-01', nombre: null, baseId: 1 }],
    },
    'GET /catalogos/MOTIVO_REPROGRAMACION': {
      status: 200,
      cuerpo: [
        {
          id: 40,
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
      ],
    },
    'POST /servicios/10/reprogramar': ({ cuerpo }) => {
      accionesDia.push({ ruta: 'reprogramar', cuerpo });
      return {
        status: 201,
        cuerpo: {
          ...SERVICIO,
          advertencias: ['El día 05/01 pasa la fecha límite (31/12/2099)'],
        },
      };
    },
    'POST /servicios/10/revision-importacion': ({ cuerpo }) => {
      marcas.push({ ruta: 'revision-importacion', cuerpo });
      return { status: 201, cuerpo: servicio };
    },
    'POST /servicios/10/confirmar-base': ({ cuerpo }) => {
      marcas.push({ ruta: 'confirmar-base', cuerpo });
      return { status: 201, cuerpo: servicio };
    },
    'GET /bases': {
      status: 200,
      cuerpo: [
        { id: 1, codigo: 'CTL', nombre: 'Base Central' },
        { id: 2, codigo: 'CTN', nombre: 'Base Norte' },
      ],
    },
    'GET /actividades': {
      status: 200,
      cuerpo: [
        {
          id: 7,
          codigo: 'MANT',
          nombre: 'Mantenimiento preventivo',
          usaSerieTanque: false,
          codigoServicioId: 21,
          activoActaId: 31,
        },
      ],
    },
    'GET /instalaciones/por-numero/60000001': {
      status: 200,
      cuerpo: {
        id: 3,
        numero: '60000001',
        razonSocial: 'Cliente Ficticio S.A.',
        activo: true,
        base: { id: 1, codigo: 'CTL', nombre: 'Base Central' },
        tipo: null,
        tanques: [],
      },
    },
    'GET /condiciones-horarias': { status: 200, cuerpo: [] },
    'PATCH /servicios/10': ({ cuerpo }) => {
      parches.push(cuerpo as Record<string, unknown>);
      return { status: 200, cuerpo: SERVICIO };
    },
  });
  const router = crearRouter({ history: createMemoryHistory({ initialEntries: [ruta] }) });
  render(<App router={router} queryClient={crearQueryClient()} />);
  return simulacion;
}

describe('Ficha del servicio', () => {
  it('muestra la cabecera y el historial con motivo, usuario y la fecha anterior', async () => {
    abrir();

    expect(
      await screen.findByRole('heading', { name: 'Acta 60000001-MPV-INT-CTL-50000001' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Reprogramado', { selector: 'span[data-estado]' })).toBeInTheDocument();

    const historial = within(screen.getByRole('region', { name: 'Historial' }));
    expect(historial.getByText('Reprogramación')).toBeInTheDocument();
    expect(historial.getByText('Cliente no disponible')).toBeInTheDocument();
    expect(historial.getByText('El cliente pidió otra fecha')).toBeInTheDocument();
    // REQ-064: la acción tomada al reprogramar queda en el historial.
    expect(historial.getByText('Se coordinó con el cliente')).toBeInTheDocument();
    expect(historial.getByText('Acción tomada:')).toBeInTheDocument();
    // La fecha anterior nunca se pierde.
    expect(historial.getByText('10/03/2026')).toBeInTheDocument();
    expect(historial.getByText('15/03/2026')).toBeInTheDocument();
    expect(historial.getAllByText('Ana Lista Demo')).toHaveLength(2);
    expect(historial.getByText('Registro')).toBeInTheDocument();
    // La grúa se maneja en B.3 de la prevalorización, no aquí.
    expect(screen.queryByRole('region', { name: 'Grúa' })).not.toBeInTheDocument();
  });

  it('REQ-161: el historial dice de qué fecha a qué fecha pasó cada día y el rango', async () => {
    const entrada = SERVICIO.historial[0]!;
    abrir(USUARIO_DE_PRUEBA, '/servicios/10', {
      ...SERVICIO,
      historial: [
        {
          ...entrada,
          antes: {
            fechaProgramada: '2026-03-10',
            dias: [
              { dia: 1, fecha: '2026-03-10', horaInicio: '08:00', horaFin: '17:00' },
              { dia: 2, fecha: '2026-03-11', horaInicio: '08:00', horaFin: '17:00' },
            ],
            inicioTentativo: '2026-03-10T08:00',
            finTentativo: '2026-03-11T17:00',
          },
          despues: {
            fechaProgramada: '2026-03-15',
            dias: [
              { dia: 1, fecha: '2026-03-15', horaInicio: '08:00', horaFin: '17:00' },
              { dia: 2, fecha: '2026-03-16', horaInicio: '13:00', horaFin: '18:00' },
            ],
            inicioTentativo: '2026-03-15T08:00',
            finTentativo: '2026-03-16T18:00',
          },
        },
      ],
    });
    const historial = await screen.findByRole('region', { name: 'Historial' });
    const filas = [...historial.querySelectorAll('li > p')].map((p) =>
      p.textContent?.replace(/\s/g, ' '),
    );
    expect(filas).toContain('Día 1: 10/03/2026 → 15/03/2026');
    // El horario solo aparece en el día en que también cambió.
    expect(filas).toContain('Día 2: 11/03/2026 08:00–17:00 → 16/03/2026 13:00–18:00');
    expect(filas).toContain('Inicio tentativo: 10/03/2026 → 15/03/2026');
    expect(filas).toContain('Fin tentativo: 11/03/2026 17:00 → 16/03/2026 18:00');
    expect(historial).not.toHaveTextContent('Fecha programada');
  });

  it('REQ-064: el escalamiento lo indica la API según los parámetros', async () => {
    abrir(USUARIO_DE_PRUEBA, '/servicios/10', {
      ...SERVICIO,
      reprogramaciones: 2,
      escalamiento: 'GERENCIA',
    });
    expect(await screen.findByText('Escalar a Gerencia')).toBeInTheDocument();
  });

  it('REQ-114: avisa el riesgo de reprogramación con su causa', async () => {
    abrir(USUARIO_DE_PRUEBA, '/servicios/10', {
      ...SERVICIO,
      riesgo: { reprogramaciones: 3, causas: ['Motivo repetido 2 veces: Lluvia'] },
    });
    expect(await screen.findByText('Riesgo de reprogramación.')).toBeInTheDocument();
    expect(screen.getByText(/Motivo repetido 2 veces: Lluvia/)).toBeInTheDocument();
  });

  it('REQ-073: el bloque «Instalación» muestra los datos de Solgas con el enlace a Google Maps', async () => {
    abrir(USUARIO_DE_PRUEBA, '/servicios/10', {
      ...SERVICIO,
      instalacion: {
        ...SERVICIO.instalacion,
        latitud: '-12.1200000',
        longitud: '-77.0300000',
        solgas: {
          latitud: '-13.1200000',
          longitud: '-77.0300000',
          nombreInstalacion: 'CONT-CLIENTE FICTICIO',
          canal: 'DC',
          fichaSap: '00000-400-2020',
          direccionOsinergmin: 'AV. FICTICIA 123',
          distritoOsinergmin: 'DISTRITO DEMO',
          provinciaOsinergmin: 'PROVINCIA DEMO',
          departamentoOsinergmin: 'DEPARTAMENTO DEMO',
          tanquesSap: [
            { serie: 'TQ-0001', capacidadGal: '1000' },
            { serie: null, capacidadGal: '500' },
          ],
        },
      },
    });

    const bloque = within(await screen.findByRole('region', { name: 'Instalación' }));
    for (const texto of [
      'CONT-CLIENTE FICTICIO',
      'DC',
      '00000-400-2020',
      'AV. FICTICIA 123',
      'DISTRITO DEMO · PROVINCIA DEMO · DEPARTAMENTO DEMO',
      'TQ-0001 · 1000 gal',
      'Sin serie · 500 gal',
    ]) {
      expect(bloque.getByText(texto)).toBeInTheDocument();
    }
    const enlace = bloque.getByRole('link', { name: /Ver en Google Maps/ });
    expect(enlace).toHaveAttribute('href', 'https://www.google.com/maps?q=-12.12,-77.03');
    expect(enlace).toHaveAttribute('target', '_blank');
    // REQ-132: Solgas la tiene en otro lugar.
    expect(bloque.getByText(/Está a 111 km de la ubicación que tiene Solgas/)).toBeInTheDocument();
  });

  it('REQ-131: la ubicación de la instalación se ve aunque Solgas no la tenga', async () => {
    abrir(USUARIO_DE_PRUEBA, '/servicios/10', {
      ...SERVICIO,
      instalacion: {
        ...SERVICIO.instalacion,
        solgas: null,
        latitud: '-16.4000000',
        longitud: '-71.5000000',
      },
    });
    const bloque = within(await screen.findByRole('region', { name: 'Instalación' }));
    expect(bloque.getByText('-16.4, -71.5')).toBeInTheDocument();
    expect(bloque.getByRole('link', { name: /Ver en Google Maps/ })).toHaveAttribute(
      'href',
      'https://www.google.com/maps?q=-16.4,-71.5',
    );
    expect(bloque.queryByText(/Revisa/)).not.toBeInTheDocument();
  });

  it('REQ-073: sin datos de Solgas lo indica en una línea', async () => {
    abrir(USUARIO_DE_PRUEBA, '/servicios/10', {
      ...SERVICIO,
      instalacion: { ...SERVICIO.instalacion, solgas: null },
    });
    const bloque = within(await screen.findByRole('region', { name: 'Instalación' }));
    expect(
      bloque.getByText('La base de Solgas no tiene datos de esta instalación.'),
    ).toBeInTheDocument();
    expect(bloque.queryByText('Ficha según SAP')).not.toBeInTheDocument();
  });

  it('reprogramar desde la ficha exige el motivo y la acción tomada', async () => {
    const simulacion = abrir();
    const usuario = userEvent.setup();

    await usuario.click(await screen.findByRole('button', { name: 'Reprogramar' }));
    const dialogo = within(await screen.findByRole('region', { name: 'Reprogramar servicio' }));
    fireEvent.change(await dialogo.findByLabelText('Nueva fecha'), {
      target: { value: '2099-01-20' },
    });
    await usuario.click(dialogo.getByRole('button', { name: 'Reprogramar' }));

    expect(
      await dialogo.findByText('Elige el motivo', { selector: '[data-slot="form-message"]' }),
    ).toBeInTheDocument();
    expect(dialogo.getByRole('combobox', { name: 'Motivo' })).toHaveAttribute(
      'aria-invalid',
      'true',
    );
    expect(dialogo.getByLabelText('Acción tomada o compromiso')).toHaveAttribute(
      'aria-invalid',
      'true',
    );
    expect(
      dialogo.getByText('Indica la acción tomada o el compromiso', {
        selector: '[data-slot="form-message"]',
      }),
    ).toBeInTheDocument();
    expect(
      simulacion.mock.calls.filter(([url]) => String(url).endsWith('/reprogramar')),
    ).toHaveLength(0);
  });

  it('edita el servicio y envía también la instalación, la base, la actividad y el tanque', async () => {
    abrir();
    const usuario = userEvent.setup();

    await usuario.click(await screen.findByRole('button', { name: 'Editar' }));
    const dialogo = within(await screen.findByRole('region', { name: 'Editar servicio' }));
    // La instalación y la actividad se pueden corregir (REQ-071) y la OT ya no existe.
    expect(dialogo.getByLabelText('N.° de instalación')).toHaveValue('60000001');
    expect(dialogo.queryByLabelText('OT')).not.toBeInTheDocument();
    expect(dialogo.getByLabelText('Código de acta')).toHaveValue('60000001-MPV-INT-CTL-50000001');
    const ingeniero = dialogo.getByLabelText('Ingeniero de Solgas');
    await usuario.clear(ingeniero);
    await usuario.type(ingeniero, 'Ing. Nuevo');
    await usuario.click(dialogo.getByRole('button', { name: 'Guardar cambios' }));

    expect(await screen.findByText('Cambios guardados')).toBeInTheDocument();
    expect(parches).toHaveLength(1);
    expect(parches[0]).toMatchObject({
      instalacionId: 3,
      baseId: 1,
      actividadId: 7,
      tanqueId: null,
      fechaAsignacion: '2026-03-01',
      codigoActa: '60000001-MPV-INT-CTL-50000001',
      fechaLimite: '2099-12-31',
      ingenieroSolgas: 'Ing. Nuevo',
      requiereHomologacion: true,
    });
    expect(parches[0]).not.toHaveProperty('ot');
    // REQ-056: el estado de la homologación lo mueve su módulo, no la ficha.
    expect(parches[0]).not.toHaveProperty('estadoHomologacion');
  });

  it('marca «Sin fecha límite» y el analista la completa al editar (REQ-054)', async () => {
    abrir(USUARIO_DE_PRUEBA, '/servicios/10', {
      ...SERVICIO_PENDIENTE,
      fechaLimite: null,
      historial: [
        {
          id: 3,
          tipo: 'EDICION',
          comentario: null,
          antes: { fechaLimite: null },
          despues: { fechaLimite: '2099-06-30T00:00:00.000Z' },
          fecha: '2026-03-03T10:00:00.000Z',
          motivo: null,
          usuario: { id: 1, nombre: 'Ana Lista Demo' },
        },
      ],
    });
    const usuario = userEvent.setup();

    await screen.findByRole('heading', { name: 'Acta 60000001-MPV-INT-CTL-50000001' });
    // En la cabecera (servicio abierto) y en el bloque de fechas.
    expect(
      screen.getAllByText('Sin fecha límite', { selector: '[data-sin-fecha-limite]' }),
    ).toHaveLength(2);
    expect(screen.queryByText(/Vencido/)).not.toBeInTheDocument();
    // El historial muestra que se completó: «Sin fecha límite → 30/06/2099».
    const historial = within(screen.getByRole('region', { name: 'Historial' }));
    expect(historial.getByText('Sin fecha límite')).toBeInTheDocument();
    expect(historial.getByText('30/06/2099')).toBeInTheDocument();

    await usuario.click(screen.getByRole('button', { name: 'Editar' }));
    const dialogo = within(await screen.findByRole('region', { name: 'Editar servicio' }));
    const campo = dialogo.getByLabelText('Fecha límite');
    expect(campo).toHaveValue('');
    expect(campo).toHaveAccessibleDescription(/Complétala cuando Solgas la confirme/);

    // Guardar sin completarla no envía fecha límite.
    await usuario.click(dialogo.getByRole('button', { name: 'Guardar cambios' }));
    expect(await screen.findByText('Cambios guardados')).toBeInTheDocument();
    expect(parches[0]).not.toHaveProperty('fechaLimite');
  });

  it('completa la fecha límite sin motivo y no deja vaciar una ya registrada', async () => {
    abrir(USUARIO_DE_PRUEBA, '/servicios/10', { ...SERVICIO_PENDIENTE, fechaLimite: null });
    const usuario = userEvent.setup();

    await usuario.click(await screen.findByRole('button', { name: 'Editar' }));
    const dialogo = within(await screen.findByRole('region', { name: 'Editar servicio' }));
    fireEvent.change(dialogo.getByLabelText('Fecha límite'), { target: { value: '2099-06-30' } });
    expect(dialogo.queryByLabelText(/Motivo/)).not.toBeInTheDocument();
    await usuario.click(dialogo.getByRole('button', { name: 'Guardar cambios' }));
    expect(await screen.findByText('Cambios guardados')).toBeInTheDocument();
    expect(parches[0]).toMatchObject({ fechaLimite: '2099-06-30' });
  });

  it('una fecha límite registrada se puede cambiar pero no dejar vacía', async () => {
    abrir();
    const usuario = userEvent.setup();

    await usuario.click(await screen.findByRole('button', { name: 'Editar' }));
    const dialogo = within(await screen.findByRole('region', { name: 'Editar servicio' }));
    const campo = dialogo.getByLabelText('Fecha límite');
    expect(campo).toBeRequired();
    fireEvent.change(campo, { target: { value: '' } });
    await usuario.click(dialogo.getByRole('button', { name: 'Guardar cambios' }));

    expect(await dialogo.findByText(/no dejarla vacía/)).toBeInTheDocument();
    expect(parches).toHaveLength(0);
  });

  it('oculta las acciones de escritura a un rol sin permiso de operación', async () => {
    abrir({ ...USUARIO_DE_PRUEBA, rol: 'ALMACEN' });

    expect(
      await screen.findByRole('heading', { name: 'Acta 60000001-MPV-INT-CTL-50000001' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Editar' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reprogramar' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Más acciones' })).not.toBeInTheDocument();
  });

  it('REQ-056: muestra «Homologación lista» y al SOMA no le muestra ejecución ni valorización', async () => {
    abrir({ ...USUARIO_DE_PRUEBA, rol: 'SOMA' }, '/servicios/10?pestana=valorizacion');

    await screen.findByRole('heading', { name: 'Acta 60000001-MPV-INT-CTL-50000001' });
    expect(screen.getAllByText('Homologación lista').length).toBeGreaterThan(0);
    expect(screen.queryByRole('tab', { name: 'Valorización' })).not.toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Ejecución' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ver requisitos' })).toBeInTheDocument();
  });

  it('REQ-056: sin homologación concluida deshabilita programar, reprogramar y reasignar', async () => {
    abrir(USUARIO_DE_PRUEBA, '/servicios/10', {
      ...SERVICIO_PENDIENTE,
      estadoHomologacion: 'ELABORADO',
    });

    await screen.findByRole('heading', { name: 'Acta 60000001-MPV-INT-CTL-50000001' });
    const programar = screen.getByRole('button', { name: 'Programar' });
    expect(programar).toBeDisabled();
    expect(programar).toHaveAttribute('title', expect.stringContaining('requiere homologación'));
    expect(screen.getByRole('button', { name: 'Reprogramar' })).toBeDisabled();
    expect(screen.getByText('Elaborado')).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Más acciones' }));
    const menu = within(await screen.findByRole('menu'));
    expect(menu.getByRole('menuitem', { name: 'Reasignar' })).toHaveAttribute('aria-disabled');
    expect(menu.getByText(/requiere homologación/i)).toBeInTheDocument();
  });

  it('a un servicio sin cuadrilla le ofrece «Programar» (y no «Quitar programación»)', async () => {
    abrir(USUARIO_DE_PRUEBA, '/servicios/10', SERVICIO_PENDIENTE);
    const usuario = userEvent.setup();

    await usuario.click(await screen.findByRole('button', { name: 'Más acciones' }));
    expect(await screen.findByRole('menuitem', { name: 'Reasignar' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Quitar programación' })).not.toBeInTheDocument();
    await usuario.keyboard('{Escape}');
    await usuario.click(screen.getByRole('button', { name: 'Programar' }));
    const dialogo = within(await screen.findByRole('region', { name: 'Programar servicio' }));
    // REQ-087: ya no se elige primero la cuadrilla.
    expect(dialogo.queryByRole('combobox', { name: 'Cuadrilla' })).not.toBeInTheDocument();
    expect(dialogo.getByLabelText('Inicio tentativo')).toHaveValue('');
    expect(dialogo.getByLabelText('Cantidad de días')).toHaveValue('1');
    // El calendario deja marcar días desde hoy.
    expect(dialogo.getByRole('group', { name: /\d{4}/ })).toBeInTheDocument();
    // Sin días programados no aparece la lista de días.
    expect(screen.queryByRole('heading', { name: 'Días de trabajo' })).not.toBeInTheDocument();
  });

  it('quita la programación de un servicio programado, con motivo opcional', async () => {
    abrir();
    const usuario = userEvent.setup();

    expect(
      await screen.findByRole('heading', { name: 'Acta 60000001-MPV-INT-CTL-50000001' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Programar' })).not.toBeInTheDocument();
    await usuario.click(screen.getByRole('button', { name: 'Más acciones' }));
    await usuario.click(await screen.findByRole('menuitem', { name: 'Quitar programación' }));
    const dialogo = within(await screen.findByRole('dialog', { name: 'Quitar programación' }));
    await usuario.type(dialogo.getByLabelText('Motivo'), 'Lluvia');
    await usuario.click(dialogo.getByRole('button', { name: 'Quitar programación' }));

    expect(await screen.findByText('Se quitó la programación')).toBeInTheDocument();
    expect(desprogramaciones).toEqual([{ motivo: 'Lluvia' }]);
  });

  it('si reasignar choca con la regla R1, muestra el mensaje y el enlace a la prevalorización', async () => {
    abrir();
    const usuario = userEvent.setup();

    await usuario.click(await screen.findByRole('button', { name: 'Más acciones' }));
    await usuario.click(await screen.findByRole('menuitem', { name: 'Reasignar' }));
    const dialogo = within(await screen.findByRole('dialog', { name: 'Reasignar cuadrilla' }));
    await usuario.click(dialogo.getByRole('combobox', { name: 'Cuadrilla' }));
    await usuario.click(await screen.findByRole('option', { name: 'CTL-01' }));
    await usuario.click(dialogo.getByRole('combobox', { name: 'Motivo' }));
    await usuario.click(await screen.findByRole('option', { name: 'Carga de trabajo' }));
    await usuario.click(dialogo.getByRole('button', { name: 'Reasignar' }));

    const alerta = within(await dialogo.findByRole('alert'));
    expect(alerta.getByText(/Regla R1/)).toBeInTheDocument();
    expect(alerta.getByRole('link', { name: 'Ir a la prevalorización' })).toHaveAttribute(
      'href',
      '/servicios/10/prevalorizacion',
    );
  });

  it('importado de Solgas: muestra lo que cambió, marca como revisado y confirma la base', async () => {
    abrir(USUARIO_DE_PRUEBA, '/servicios/10', {
      ...SERVICIO_PENDIENTE,
      revisarImportacion: true,
      baseConfirmada: false,
      lote: { id: 4, codigo: 'L-20261201-01' },
      servicioSolgas: {
        id: 50,
        codigo: 'MANTENIMIENTO_PREVENTIVO',
        nombre: 'Mantenimiento Preventivo',
      },
      clasificacion: { id: 51, codigo: 'AFI', nombre: 'AFI' },
      alcance: null,
      historial: [
        {
          id: 3,
          tipo: 'IMPORTACION',
          comentario: 'Lote L-20261202-01',
          antes: null,
          despues: [
            { campo: 'fechaLimite', antes: '2026-12-20', despues: '2026-12-31' },
            { campo: 'clasificacion', antes: null, despues: 'AFI' },
          ],
          fecha: '2026-12-02T15:00:00.000Z',
          motivo: null,
          usuario: { id: 1, nombre: 'Coordinación Ficticia' },
        },
      ],
    });
    const usuario = userEvent.setup();

    const historial = within(await screen.findByRole('region', { name: 'Historial' }));
    expect(historial.getByText('Actualización desde Solgas')).toBeInTheDocument();
    expect(historial.getByText('20/12/2026')).toBeInTheDocument();
    expect(historial.getByText('31/12/2026')).toBeInTheDocument();
    expect(historial.getByText('Lote L-20261202-01')).toBeInTheDocument();
    expect(screen.getByText('L-20261201-01')).toBeInTheDocument();

    await usuario.click(screen.getByRole('button', { name: 'Marcar como revisado' }));
    expect(await screen.findByText('Cambios marcados como revisados')).toBeInTheDocument();

    await usuario.click(screen.getByRole('button', { name: 'Confirmar base' }));
    const dialogo = within(await screen.findByRole('dialog', { name: 'Confirmar base' }));
    await usuario.click(dialogo.getByRole('combobox', { name: 'Base' }));
    await usuario.click(await screen.findByRole('option', { name: 'Base Norte (CTN)' }));
    await usuario.click(dialogo.getByRole('button', { name: 'Confirmar base' }));
    expect(await screen.findByText('Base confirmada')).toBeInTheDocument();
    expect(marcas).toEqual([
      { ruta: 'revision-importacion', cuerpo: undefined },
      { ruta: 'confirmar-base', cuerpo: { baseId: 2 } },
    ]);
  });

  it('abre la pestaña indicada en la dirección', async () => {
    abrir(USUARIO_DE_PRUEBA, '/servicios/10?pestana=ejecucion');

    expect(
      await screen.findByRole('tab', { name: 'Ejecución', selected: true }),
    ).toBeInTheDocument();
    expect(await screen.findByRole('region', { name: 'Inicio y culminación' })).toBeInTheDocument();
  });

  it('REQ-057: muestra los días de trabajo con su estado y aparte los reprogramados', async () => {
    abrir();
    const seccion = within(
      (await screen.findByRole('heading', { name: 'Días de trabajo' })).closest('section')!,
    );
    const plan = within(await seccion.findByRole('table', { name: 'Días del plan' }));
    const filas = plan.getAllByRole('row').slice(1);
    expect(filas).toHaveLength(2);
    expect(filas[0]).toHaveTextContent('1/2');
    expect(filas[0]).toHaveTextContent('Ejecutado');
    expect(filas[1]).toHaveTextContent('2/2');
    expect(filas[1]).toHaveTextContent('08:00–12:00');
    expect(filas[1]).toHaveTextContent('Programado');
    // REQ-059: el personal de cada día.
    expect(filas[1]).toHaveTextContent('Rosa Quispe · líder');
    expect(filas[0]).toHaveTextContent('Sin personal');
    // Solo el día pendiente se puede reprogramar o anular.
    expect(within(filas[0]!).queryByRole('button')).not.toBeInTheDocument();
    expect(seccion.getByText('Días reprogramados o anulados (1)')).toBeInTheDocument();
    expect(
      seccion.getByText(/Se movió al 15\/03\/2099 · Cliente no disponible/),
    ).toBeInTheDocument();
  });

  it('REQ-057: reprograma un día con motivo del catálogo y muestra la advertencia de la API', async () => {
    abrir();
    const usuario = userEvent.setup();
    await usuario.click(
      await screen.findByRole('button', { name: /^Reprogramar el domingo, 15 de marzo de 2099/ }),
    );
    const dialogo = within(await screen.findByRole('region', { name: 'Reprogramar servicio' }));
    expect(dialogo.getByLabelText('Inicio')).toHaveValue('08:00');
    // Se abre en la fecha del día elegido.
    expect(dialogo.getByLabelText('Nueva fecha')).toHaveFocus();
    fireEvent.change(dialogo.getByLabelText('Nueva fecha'), { target: { value: '2100-01-05' } });
    // Pasar la fecha límite se permite, con aviso.
    expect(dialogo.getByRole('status')).toHaveTextContent('pasa la fecha límite (31/12/2099)');
    await usuario.click(dialogo.getByRole('combobox', { name: 'Motivo' }));
    await usuario.click(await screen.findByRole('option', { name: 'Cliente no disponible' }));
    // REQ-064: el motivo muestra su plan de acción como guía.
    expect(dialogo.getByText('Cliente final · Coordinador CITEC')).toBeInTheDocument();
    expect(dialogo.getByText('Coordinar una nueva fecha con el cliente')).toBeInTheDocument();
    expect(dialogo.getByText(/Plazo para reprogramar: 3 días/)).toBeInTheDocument();
    await usuario.type(
      dialogo.getByLabelText('Acción tomada o compromiso'),
      'El cliente confirmó la nueva fecha',
    );
    await usuario.type(dialogo.getByLabelText('Comentario'), 'Falta el repuesto');
    await usuario.click(dialogo.getByRole('button', { name: 'Reprogramar' }));

    expect(
      await screen.findByText('El día 05/01 pasa la fecha límite (31/12/2099)'),
    ).toBeInTheDocument();
    expect(accionesDia).toEqual([
      {
        ruta: 'reprogramar',
        cuerpo: {
          dias: [{ diaId: 2, fecha: '2100-01-05' }],
          motivoId: 40,
          accionTomada: 'El cliente confirmó la nueva fecha',
          comentario: 'Falta el repuesto',
        },
      },
    ]);
  });

  it('REQ-057: anula un día con motivo y agrega un día', async () => {
    abrir();
    const usuario = userEvent.setup();
    await usuario.click(
      await screen.findByRole('button', { name: /^Anular el domingo, 15 de marzo de 2099/ }),
    );
    const anular = within(await screen.findByRole('dialog', { name: 'Anular día' }));
    await usuario.type(anular.getByLabelText('Motivo de la anulación'), 'Ya no se necesita');
    await usuario.click(anular.getByRole('button', { name: 'Anular día' }));
    await vi.waitFor(() =>
      expect(accionesDia).toEqual([{ ruta: 'anular', cuerpo: { motivo: 'Ya no se necesita' } }]),
    );

    await usuario.click(screen.getByRole('button', { name: 'Agregar día' }));
    const agregar = within(await screen.findByRole('dialog', { name: 'Agregar día' }));
    fireEvent.change(agregar.getByLabelText('Fecha'), { target: { value: '2099-03-20' } });
    // Fin igual al inicio: no dura nada. (Un fin anterior sería un turno de madrugada, REQ-091.)
    const inicio = (agregar.getByLabelText('Hora de inicio') as HTMLInputElement).value;
    fireEvent.change(agregar.getByLabelText('Hora de fin'), { target: { value: inicio } });
    await usuario.type(agregar.getByLabelText('Motivo'), 'Falta terminar el pintado');
    await usuario.click(agregar.getByRole('button', { name: 'Agregar día' }));
    expect(
      await agregar.findByText('La hora de fin no puede ser igual a la de inicio'),
    ).toBeInTheDocument();
    fireEvent.change(agregar.getByLabelText('Hora de fin'), { target: { value: '16:00' } });
    await usuario.click(agregar.getByRole('button', { name: 'Agregar día' }));
    await vi.waitFor(() => expect(accionesDia).toHaveLength(2));
    expect(accionesDia[1]).toEqual({
      ruta: 'agregar',
      cuerpo: {
        fecha: '2099-03-20',
        horaInicio: '08:00',
        horaFin: '16:00',
        motivo: 'Falta terminar el pintado',
      },
    });
  });

  it('REQ-059: cambia el personal de un día y marca otro líder', async () => {
    abrir();
    const usuario = userEvent.setup();
    await usuario.click(
      await screen.findByRole('button', {
        name: /^Cambiar el personal del domingo, 15 de marzo de 2099/,
      }),
    );
    const dialogo = within(await screen.findByRole('region', { name: 'Personal del día' }));
    expect(await dialogo.findByRole('checkbox', { name: /Rosa Quispe/ })).toBeChecked();
    await usuario.click(dialogo.getByRole('checkbox', { name: /Luis Ramos/ }));
    await usuario.click(dialogo.getByRole('radio', { name: 'Líder: Luis Ramos' }));
    await usuario.type(dialogo.getByLabelText('Motivo del cambio'), 'Refuerzo');
    await usuario.click(dialogo.getByRole('button', { name: 'Guardar personal' }));
    await vi.waitFor(() =>
      expect(accionesDia).toEqual([
        {
          ruta: 'personal',
          cuerpo: {
            personal: [
              { personaId: 101, esLider: false },
              { personaId: 102, esLider: true },
            ],
            motivo: 'Refuerzo',
          },
        },
      ]),
    );
  });
});
