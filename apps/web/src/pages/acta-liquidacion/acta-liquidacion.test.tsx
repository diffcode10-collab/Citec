import { elementosDelActa } from '@citec/shared';
import { createMemoryHistory } from '@tanstack/react-router';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { App } from '@/App';
import type { Expediente } from '@/lib/expediente-acta';
import { crearQueryClient } from '@/lib/query';
import { crearRouter } from '@/router';
import { simularApi, USUARIO_DE_PRUEBA } from '@/test/api-simulada';
import {
  aBorrador,
  aCuerpo,
  hayCambios,
  lineasDeConclusiones,
  tanquesEnPantalla,
} from './borrador';
import { faltaDeLegajo, resumenAdjuntos } from './editor';

// Valores ficticios.
const COORDINACION = { ...USUARIO_DE_PRUEBA, rol: 'COORDINACION' };

const FILA = {
  servicioId: 5,
  codigoActa: 'ACTA-DEMO-0005',
  base: 'CTL',
  actividad: 'Mantenimiento demo',
  numeroInstalacion: '000777',
  cliente: 'Cliente Ficticio S.A.',
  culminadoEn: '2026-03-02T15:00:00.000Z',
  montoFinal: '150.00',
  tieneFinal: true,
  ultimaVersion: null,
  estado: 'SIN_EMPEZAR',
  cierre: { vence: '2026-12-04', nivel: 'VENCIDO', dias: -3, umbral: null },
  porAprobar: 0,
  avance: null as object | null,
};

const campo = (clave: string, etiqueta: string, parte: string, automatico: string) => ({
  clave,
  etiqueta,
  parte,
  maximo: 120,
  opcional: false,
  ayuda: null,
  automatico,
  manual: null,
  valor: automatico,
  falta: automatico === '',
});

const VALORES_TANQUE = {
  capacidad: '1000',
  serie: 'SER-1',
  anio: '2015',
  tipo: 'Aéreo',
  fabricante: '',
  porcentaje: '',
};

const EXPEDIENTE = {
  servicioId: 5,
  codigoActa: 'ACTA-DEMO-0005',
  base: 'CTL',
  actividad: 'Mantenimiento demo',
  anulado: false,
  tieneFinal: true,
  culminado: true,
  estado: 'SIN_EMPEZAR',
  campos: [
    campo('clienteAtendido', 'Cliente atendido', 'CARATULA', 'Cliente Ficticio S.A.'),
    campo('ot', 'OT', 'CARATULA', ''),
    campo('numeroCotizacion', 'Número de cotización', 'COTIZACION', 'COT-1'),
    { ...campo('notaCotizacion', 'Nota al pie', 'COTIZACION', ''), opcional: true, falta: false },
    campo('tituloInforme', 'Título del informe', 'INFORME', 'INFORME TÉCNICO DEMO'),
  ],
  cotizacion: {
    versionId: 9,
    numeroVersion: 1,
    grupos: [
      {
        grupo: 'MANO_OBRA',
        titulo: 'MANO DE OBRA',
        lineas: [
          {
            id: 31,
            codigo: 'P-1',
            descripcion: 'Cambio de válvula demo',
            unidad: 'UND',
            cantidad: '1.00',
            precioUnitario: '150.00',
            total: '150.00',
            grupo: 'MANO_OBRA',
            grupoAutomatico: 'MANO_OBRA',
            conNota: false,
          },
        ],
      },
    ],
    total: '150.00',
    nota: '',
  },
  rotacion: null,
  tanques: [
    {
      id: 7,
      rol: null,
      automatico: VALORES_TANQUE,
      valores: VALORES_TANQUE,
      faltan: ['fabricante', 'porcentaje'],
      accesoriosTanque: {},
      accesorios: {},
      difiereDelTanque: false,
    },
  ],
  documentos: [
    { numero: 1, nombre: 'Cotización', automatico: true, marcado: true },
    { numero: 2, nombre: 'Informe técnico', automatico: false, marcado: false },
  ],
  formato: 'CORTO',
  formatoAutomatico: 'CORTO',
  elementos: elementosDelActa({}, {}),
  elementosInstalacion: elementosDelActa({}, {}),
  recomendaciones: [],
  observaciones: {},
  observacionesEquipos: {},
  conclusiones: null,
  grupos: [],
  anexos: [],
  responsable: null,
  cotizador: null,
  ingeniero: null,
  incluirLegajo: true,
  legajo: [],
  versiones: [],
  faltantes: ['OT', 'Conclusiones'],
  avisos: [],
} as unknown as Expediente;

const VACIO = {
  capacidad: '',
  serie: '',
  anio: '',
  tipo: '',
  fabricante: '',
  porcentaje: '',
};
const POR_ESCRIBIR = {
  ...EXPEDIENTE.tanques[0]!,
  id: 0,
  rol: 'NUEVO',
  automatico: VACIO,
  valores: VACIO,
};
/** El mismo expediente, pero de una rotación (REQ-149). */
const ROTACION = {
  ...EXPEDIENTE,
  tanques: [{ ...EXPEDIENTE.tanques[0]!, rol: 'RETIRADO', faltan: [] }, POR_ESCRIBIR],
  rotacion: { tanqueNuevoId: null, candidatos: [POR_ESCRIBIR] },
} as unknown as Expediente;

const FIRMANTE = {
  id: 3,
  nombre: 'Ingeniera Demo',
  cargo: 'Jefa de proyectos',
  documento: null,
  colegiatura: '000000',
  telefono: null,
  correo: null,
  activo: true,
  tieneFirma: false,
  documentos: [],
};

type Manejadores = Parameters<typeof simularApi>[0];

function abrir(usuario: Record<string, unknown>, ruta: string, extra: Manejadores = {}) {
  const simulacion = simularApi({
    'POST /auth/refresh': { status: 200, cuerpo: { accessToken: 'token', usuario } },
    'GET /bases': { status: 200, cuerpo: [{ id: 1, codigo: 'CTL', nombre: 'Base Central' }] },
    'GET /permisos-modulos/mios': {
      status: 200,
      cuerpo: { modulos: usuario.rol === 'COORDINACION' ? ['ACTA_LIQUIDACION'] : [] },
    },
    'GET /expedientes-acta': { status: 200, cuerpo: [FILA] },
    'GET /expedientes-acta/5': { status: 200, cuerpo: EXPEDIENTE },
    'GET /firmantes': { status: 200, cuerpo: [FIRMANTE] },
    ...extra,
  });
  const router = crearRouter({ history: createMemoryHistory({ initialEntries: [ruta] }) });
  render(<App router={router} queryClient={crearQueryClient()} />);
  return simulacion;
}

describe('Módulo Acta de liquidación (REQ-099)', () => {
  it('lista los servicios ejecutados con el estado de su expediente', async () => {
    abrir(COORDINACION, '/acta-liquidacion');

    expect(await screen.findByRole('heading', { name: 'Acta de liquidación' })).toBeInTheDocument();
    const fila = (await screen.findByText('ACTA-DEMO-0005')).closest('tr')!;
    expect(within(fila).getByText('Sin empezar')).toBeInTheDocument();
    expect(within(fila).getByText('USD 150.00')).toBeInTheDocument();
    expect(within(fila).getByText('Vencido hace 3 días')).toBeInTheDocument();
    const menu = screen.getByRole('navigation', { name: 'Principal' });
    expect(within(menu).getByRole('link', { name: 'Acta de liquidación' })).toBeInTheDocument();
  });

  it('REQ-158: lista el servicio en ejecución con su avance y deja ir armando el acta', async () => {
    abrir(COORDINACION, '/acta-liquidacion', {
      'GET /expedientes-acta': {
        status: 200,
        cuerpo: [
          {
            ...FILA,
            culminadoEn: null,
            montoFinal: null,
            tieneFinal: false,
            cierre: null,
            porAprobar: 1,
            avance: { diasCerrados: 1, dias: 2, fotos: 22 },
          },
        ],
      },
      'GET /expedientes-acta/5': {
        status: 200,
        cuerpo: { ...EXPEDIENTE, tieneFinal: false, culminado: false },
      },
    });
    const enlace = await screen.findByRole('link', { name: 'Armar el acta ACTA-DEMO-0005' });
    const fila = enlace.closest('tr')!;
    expect(within(fila).getByText('En ejecución')).toBeInTheDocument();
    expect(within(fila).getByText('1 de 2 días cerrados · 22 fotos')).toBeInTheDocument();
    expect(within(fila).getByText('1 informe espera el OK')).toBeInTheDocument();
    await userEvent.click(enlace);
    expect(await screen.findByText(/La cuadrilla todavía trabaja/)).toBeInTheDocument();
  });

  it('un rol sin permiso del módulo no lo ve en el menú ni entra por URL', async () => {
    abrir(USUARIO_DE_PRUEBA, '/acta-liquidacion/5');

    expect(
      await screen.findByRole('heading', { name: 'No tienes acceso a esta pantalla' }),
    ).toBeInTheDocument();
    const menu = screen.getByRole('navigation', { name: 'Principal' });
    expect(
      within(menu).queryByRole('link', { name: 'Acta de liquidación' }),
    ).not.toBeInTheDocument();
  });

  it('sombrea lo que falta y guarda solo lo que se corrigió', async () => {
    const guardados: unknown[] = [];
    abrir(COORDINACION, '/acta-liquidacion/5', {
      'PUT /expedientes-acta/5': ({ cuerpo }) => {
        guardados.push(cuerpo);
        return { status: 200, cuerpo: { ...EXPEDIENTE, estado: 'EN_ARMADO' } };
      },
    });
    const usuario = userEvent.setup();

    expect(await screen.findByRole('heading', { name: 'ACTA-DEMO-0005' })).toBeInTheDocument();
    expect(screen.getByText(/Faltan 2 datos/)).toBeInTheDocument();
    const ot = screen.getByRole('textbox', { name: 'OT' });
    expect(ot).toHaveAccessibleDescription('Falta llenar');
    expect(screen.getByRole('button', { name: 'Guardado' })).toBeDisabled();

    await usuario.type(ot, 'OT-123');
    await usuario.click(screen.getByRole('button', { name: 'Guardar' }));

    await expect.poll(() => guardados.length).toBe(1);
    expect(guardados[0]).toMatchObject({
      datos: { campos: { ot: 'OT-123' }, documentos: {}, conclusiones: null, tanques: {} },
      responsableId: null,
      incluirLegajo: true,
    });
  });

  it('REQ-146: sube el anexo al elegirlo, lo confirma y la vista previa muestra dónde empieza', async () => {
    const consultas: (string | null)[] = [];
    const anexo = { id: 8, titulo: 'PSSR', archivo: { id: 80, nombre: 'pssr-demo.pdf' } };
    abrir(COORDINACION, '/acta-liquidacion/5', {
      'POST /expedientes-acta/5/anexos': {
        status: 201,
        cuerpo: { ...EXPEDIENTE, anexos: [anexo] },
      },
      'GET /expedientes-acta/5/vista-previa.pdf': ({ consulta }) => {
        consultas.push(consulta.get('legajo'));
        return { status: 200, cuerpo: {} };
      },
    });
    const usuario = userEvent.setup();
    await usuario.click(await screen.findByRole('tab', { name: 'Anexos y firmas' }));
    await usuario.upload(
      screen.getByLabelText('Archivo del anexo'),
      new File(['%PDF-'], 'pssr-demo.pdf', { type: 'application/pdf' }),
    );

    expect((await screen.findAllByText('Anexo subido: pssr-demo.pdf')).length).toBeGreaterThan(0);
    expect(within(screen.getByRole('list', { name: 'Anexos subidos' })).getByText('PSSR'));
    expect(screen.getByRole('checkbox', { name: 'Ver también anexos y legajo' })).toBeChecked();
    await expect.poll(() => consultas.at(-1)).toBe('true');
    const resumen = screen.getByTestId('resumen-adjuntos');
    expect(resumen).toHaveTextContent('Anexos (1): PSSR.');
    expect(resumen).not.toHaveTextContent('Legajo');
  });

  it('REQ-160: avisa que el acta sale sin legajo y lleva a donde se corrige', async () => {
    abrir(COORDINACION, '/acta-liquidacion/5');
    const usuario = userEvent.setup();
    const aviso = await screen.findByText('El acta sale sin legajo:');
    expect(aviso.parentElement).toHaveTextContent('falta elegir al ingeniero que firma el informe');

    await usuario.click(screen.getByRole('button', { name: 'Elegir ingeniero' }));
    expect(screen.getByRole('tab', { name: 'Anexos y firmas' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(screen.getByRole('combobox', { name: 'Ingeniero que firma el informe' })).toHaveFocus();
  });

  it('REQ-160: el motivo es el que toca, y con legajo no hay aviso', () => {
    const ingeniero = { id: 3, nombre: 'Ingeniera Demo' } as Expediente['ingeniero'];
    const legajo = [{ id: 1, titulo: 'CIP' }] as unknown as Expediente['legajo'];
    expect(faltaDeLegajo({ ingeniero, legajo: [], incluirLegajo: true })?.texto).toContain(
      'Ingeniera Demo no tiene documentos',
    );
    expect(faltaDeLegajo({ ingeniero, legajo, incluirLegajo: false })?.texto).toContain(
      'está desmarcado',
    );
    expect(faltaDeLegajo({ ingeniero, legajo, incluirLegajo: true })).toBeNull();
    expect(
      resumenAdjuntos({ anexos: [], ingeniero, legajo, incluirLegajo: true } as never).at(-1),
    ).toBe('Legajo de Ingeniera Demo (1): CIP.');
  });

  it('REQ-146: si el anexo no sube, dice cuál y por qué', async () => {
    abrir(COORDINACION, '/acta-liquidacion/5', {
      'POST /expedientes-acta/5/anexos': {
        status: 400,
        cuerpo: { statusCode: 400, message: 'El archivo no es un PDF válido' },
      },
    });
    const usuario = userEvent.setup();
    await usuario.click(await screen.findByRole('tab', { name: 'Anexos y firmas' }));
    await usuario.upload(
      screen.getByLabelText('Archivo del anexo'),
      new File(['x'], 'roto.pdf', { type: 'application/pdf' }),
    );
    expect(
      await screen.findByText('No se subió roto.pdf. El archivo no es un PDF válido'),
    ).toBeInTheDocument();
  });

  it('REQ-149: marca una línea de la cotización y pide la nota al pie', async () => {
    const guardados: { datos: object }[] = [];
    abrir(COORDINACION, '/acta-liquidacion/5', {
      'PUT /expedientes-acta/5': ({ cuerpo }) => {
        guardados.push(cuerpo as { datos: object });
        return { status: 200, cuerpo: EXPEDIENTE };
      },
    });
    const usuario = userEvent.setup();
    await usuario.click(await screen.findByRole('tab', { name: 'Cotización' }));
    await usuario.click(
      screen.getByRole('checkbox', { name: 'Marcar con nota: Cambio de válvula demo' }),
    );
    expect(screen.getByText('Marcaste 1 línea con ( * ): escribe la nota al pie.')).toBeVisible();
    await usuario.type(screen.getByRole('textbox', { name: /Nota al pie/ }), 'Incluye traslado');
    expect(screen.queryByText(/escribe la nota al pie/)).not.toBeInTheDocument();
    await usuario.click(screen.getByRole('button', { name: 'Guardar' }));
    await expect.poll(() => guardados.length).toBe(1);
    expect(guardados[0]!.datos).toMatchObject({
      campos: { notaCotizacion: 'Incluye traslado' },
      lineasConNota: ['31'],
    });
  });

  it('REQ-149: en una rotación pide el tanque nuevo y guarda lo escrito', async () => {
    const guardados: { datos: object }[] = [];
    abrir(COORDINACION, '/acta-liquidacion/5', {
      'GET /expedientes-acta/5': { status: 200, cuerpo: ROTACION },
      'PUT /expedientes-acta/5': ({ cuerpo }) => {
        guardados.push(cuerpo as { datos: object });
        return { status: 200, cuerpo: ROTACION };
      },
    });
    const usuario = userEvent.setup();
    await usuario.click(await screen.findByRole('tab', { name: 'Informe' }));
    expect(screen.getByRole('heading', { name: /Tanque retirado.*SER-1/ })).toBeInTheDocument();
    const nuevo = screen.getByRole('heading', { name: 'Tanque nuevo' }).parentElement!;
    // Los accesorios son solo los del nuevo, y no se guardan en el maestro si no está ahí.
    expect(screen.getAllByRole('region', { name: /^Accesorios del/ })).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Actualizar en el tanque' })).toBeNull();
    expect(within(nuevo).getByText(/todavía no está en la instalación/)).toBeInTheDocument();
    await usuario.type(within(nuevo).getByRole('textbox', { name: 'N.° de serie' }), 'NUEVO-1');
    await usuario.click(screen.getByRole('button', { name: 'Guardar' }));
    await expect.poll(() => guardados.length).toBe(1);
    expect(guardados[0]!.datos).toMatchObject({
      tanques: { '0': { serie: 'NUEVO-1' } },
      tanqueNuevoId: null,
    });
  });

  it('REQ-149: el sustento económico se anuncia aparte de los demás anexos', () => {
    const anexo = (id: number, tipo: string, titulo: string) => ({ id, tipo, titulo });
    const lineas = resumenAdjuntos({
      ...EXPEDIENTE,
      anexos: [
        anexo(1, 'HERMETICIDAD', 'Acta de hermeticidad'),
        anexo(2, 'SUSTENTO_ECONOMICO', 'Sustento'),
      ] as unknown as Expediente['anexos'],
    });
    expect(lineas[0]).toBe('Sustento económico: va después de la cotización.');
    expect(lineas[1]).toBe('Anexos (1): Acta de hermeticidad.');
  });

  it('sin valorización FINAL deja armar pero no generar el PDF', async () => {
    abrir(COORDINACION, '/acta-liquidacion/5', {
      'GET /expedientes-acta/5': { status: 200, cuerpo: { ...EXPEDIENTE, tieneFinal: false } },
    });

    expect(await screen.findByText(/se genera cuando el servicio tenga/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Generar PDF' })).toBeDisabled();
  });

  it('registra un firmante y avisa del que no tiene firma escaneada', async () => {
    const creados: unknown[] = [];
    abrir(COORDINACION, '/acta-liquidacion/firmantes', {
      'POST /firmantes': ({ cuerpo }) => {
        creados.push(cuerpo);
        return { status: 201, cuerpo: { ...FIRMANTE, id: 4 } };
      },
    });
    const usuario = userEvent.setup();

    expect(await screen.findByRole('heading', { name: 'Ingeniera Demo' })).toBeInTheDocument();
    expect(screen.getByText('Falta la firma escaneada')).toBeInTheDocument();

    await usuario.click(screen.getByRole('button', { name: 'Nuevo firmante' }));
    const dialogo = within(await screen.findByRole('region', { name: 'Nuevo firmante' }));
    await usuario.type(dialogo.getByRole('textbox', { name: 'Nombre completo' }), 'Persona Demo');
    await usuario.click(dialogo.getByRole('button', { name: 'Guardar' }));

    await expect.poll(() => creados.length).toBe(1);
    expect(creados[0]).toMatchObject({ nombre: 'Persona Demo', activo: true });
  });
});

describe('Borrador del acta', () => {
  /** Lo del informe largo (REQ-153), sin tocar. */
  const SIN_LARGO = {
    formatoInforme: null,
    elementos: {},
    recomendaciones: [],
    observaciones: {},
    observacionesEquipos: {},
  };

  it('no manda nada si no se cambió nada', () => {
    const borrador = aBorrador(EXPEDIENTE);
    expect(hayCambios(EXPEDIENTE, borrador)).toBe(false);
    expect(aCuerpo(EXPEDIENTE, borrador).datos).toEqual({
      campos: {},
      documentos: {},
      conclusiones: null,
      tanques: {},
      gruposLinea: {},
      lineasConNota: [],
      tanqueNuevoId: null,
      ...SIN_LARGO,
    });
  });

  it('manda solo lo que difiere de lo automático', () => {
    const base = aBorrador(EXPEDIENTE);
    const borrador = {
      ...base,
      campos: { ...base.campos, clienteAtendido: 'Otro Cliente S.A.' },
      conclusiones: '• Se realizó la prueba demo.\n\n- Sin observaciones.',
      tanques: {
        '7': {
          valores: { ...VALORES_TANQUE, fabricante: 'Fabricante Demo' },
          accesorios: { LLENADO: { marca: 'Marca Demo' } },
        },
      },
    };
    expect(hayCambios(EXPEDIENTE, borrador)).toBe(true);
    expect(aCuerpo(EXPEDIENTE, borrador).datos).toEqual({
      campos: { clienteAtendido: 'Otro Cliente S.A.' },
      documentos: {},
      conclusiones: ['Se realizó la prueba demo.', 'Sin observaciones.'],
      tanques: {
        '7': { fabricante: 'Fabricante Demo', accesorios: { LLENADO: { marca: 'Marca Demo' } } },
      },
      gruposLinea: {},
      lineasConNota: [],
      tanqueNuevoId: null,
      ...SIN_LARGO,
    });
  });

  it('REQ-149: al elegir el tanque nuevo del maestro cambia el que se muestra', () => {
    const delMaestro = { ...EXPEDIENTE.tanques[0]!, id: 9, rol: 'NUEVO' };
    const conDos = {
      ...ROTACION,
      rotacion: { tanqueNuevoId: null, candidatos: [POR_ESCRIBIR, delMaestro] },
    } as unknown as Expediente;
    const ids = (elegido: number | null) => tanquesEnPantalla(conDos, elegido).map((t) => t.id);
    expect(ids(null)).toEqual([7, 0]);
    expect(ids(9)).toEqual([7, 9]);
    const borrador = aBorrador(conDos);
    expect(hayCambios(conDos, borrador)).toBe(false);
    expect(hayCambios(conDos, { ...borrador, tanqueNuevoId: 9 })).toBe(true);
    expect(aCuerpo(conDos, { ...borrador, tanqueNuevoId: 9 }).datos).toMatchObject({
      tanqueNuevoId: 9,
      tanques: {},
    });
  });

  it('separa las conclusiones por línea y quita las viñetas', () => {
    expect(lineasDeConclusiones(' • Uno\n\n* Dos \n  ')).toEqual(['Uno', 'Dos']);
  });
});

describe('Plantillas de informe por actividad (REQ-100)', () => {
  const grupo = (id: number, descripcion: string, extra: object = {}) => ({
    id,
    descripcion,
    modo: 'FOTO',
    fotosMinimas: 1,
    obligatorio: true,
    verificado: false,
    completo: false,
    falta: 'falta 1 foto',
    fotos: [],
    ...extra,
  });
  const PLANTILLA = {
    id: 2,
    nombre: 'Cambio de válvulas demo',
    titulo: 'INFORME DEMO',
    formato: 'CORTO',
    conclusiones: ['Se cambiaron las válvulas demo.'],
    activo: true,
    actividades: [{ id: 4, nombre: 'Cambio de válvulas' }],
    items: [
      {
        id: 11,
        descripcion: 'Fachada demo',
        modo: 'FOTO',
        fotosMinimas: 1,
        porTanque: false,
        obligatorio: true,
        seccion: 'ESTABLECIMIENTO',
      },
      {
        id: 12,
        descripcion: 'Video demo',
        modo: 'VIDEO',
        fotosMinimas: 0,
        porTanque: false,
        obligatorio: true,
        seccion: 'TRABAJOS',
      },
    ],
  };
  const MAESTRO = {
    plantillas: [PLANTILLA],
    actividades: [
      { id: 4, nombre: 'Cambio de válvulas', plantillaInformeId: 2 },
      { id: 6, nombre: 'Rotación', plantillaInformeId: null },
    ],
  };

  it('REQ-148: muestra lo que escribió el técnico al pie de su foto y deja corregirlo', async () => {
    const grupo = (descripcion: string | null) => ({
      ...EXPEDIENTE,
      plantilla: null,
      grupos: [
        {
          id: 31,
          descripcion: 'Cambio de manguera ficticia',
          modo: 'LIBRE',
          fotosMinimas: 0,
          obligatorio: false,
          verificado: false,
          completo: true,
          falta: null,
          deCampo: true,
          fotos: [
            {
              id: 7,
              archivo: { id: 7, nombre: 'foto-7.jpg', mime: 'image/jpeg' },
              momento: 'Antes',
              descripcion,
              campo: {
                tomadaEn: '2026-12-31T15:30:00.000Z',
                por: 'Técnica de prueba',
                texto: 'A 18 m',
                revisar: false,
              },
            },
          ],
        },
      ],
    });
    const usuario = userEvent.setup();
    const enviados: unknown[] = [];
    abrir(COORDINACION, '/acta-liquidacion/5', {
      'GET /expedientes-acta/5': { status: 200, cuerpo: grupo('Manguera agrietada') },
      'GET /expedientes-acta/adjuntos/7/archivo': { status: 200, cuerpo: 'jpg' },
      'PUT /expedientes-acta/adjuntos/7': ({ cuerpo }) => {
        enviados.push(cuerpo);
        return { status: 200, cuerpo: grupo('Manguera cambiada') };
      },
    });
    await usuario.click(await screen.findByRole('tab', { name: 'Fotos' }));
    const pie = await screen.findByRole('textbox', { name: 'Texto de la foto 1 del grupo 1' });
    expect(pie).toHaveValue('Manguera agrietada');
    expect(screen.getByText('Agregado desde campo')).toBeInTheDocument();
    expect(screen.getByText('Técnica de prueba')).toBeInTheDocument();
    expect(screen.getByText('Antes')).toBeInTheDocument();
    await usuario.clear(pie);
    await usuario.type(pie, 'Manguera cambiada');
    await usuario.tab();
    await waitFor(() => expect(enviados).toEqual([{ descripcion: 'Manguera cambiada' }]));
    expect(pie).toHaveValue('Manguera cambiada');
  });

  it('REQ-125: dice cuándo y a qué distancia se tomó cada foto de la app', async () => {
    const foto = (id: number, campo: object | null) => ({
      id,
      archivo: { id, nombre: `foto-${id}.jpg`, mime: 'image/jpeg' },
      campo,
    });
    const tomadaEn = '2026-12-28T15:30:00.000Z';
    abrir(COORDINACION, '/acta-liquidacion/5', {
      'GET /expedientes-acta/5': {
        status: 200,
        cuerpo: {
          ...EXPEDIENTE,
          plantilla: null,
          grupos: [
            grupo(21, 'Fachada demo', {
              completo: true,
              falta: null,
              fotos: [
                foto(1, { tomadaEn, texto: 'A 18 m', revisar: false }),
                foto(2, { tomadaEn, texto: 'A 2.4 km', revisar: true }),
                foto(3, null),
              ],
            }),
          ],
        },
      },
      ...Object.fromEntries(
        [1, 2, 3].map((id) => [
          `GET /expedientes-acta/adjuntos/${id}/archivo`,
          { status: 200, cuerpo: 'jpg' },
        ]),
      ),
    });
    await userEvent.click(await screen.findByRole('tab', { name: 'Fotos' }));

    expect(await screen.findByText('A 18 m')).toBeInTheDocument();
    expect(screen.getByText('A 2.4 km')).toBeInTheDocument();
    expect(screen.getAllByText(/28\/12\/2026/)).toHaveLength(2);
    expect(screen.getByText(/Revisa 1 foto de la app/)).toHaveTextContent('más de 150 m');
  });

  it('aplica la plantilla en el acta y deja verificar el video', async () => {
    const CON_CASILLEROS = {
      ...EXPEDIENTE,
      plantilla: { id: 2, nombre: 'Cambio de válvulas demo', porAplicar: 0 },
      grupos: [
        grupo(21, 'Fachada demo'),
        grupo(22, 'Tablero demo', { obligatorio: false, falta: null }),
        grupo(23, 'Video demo', {
          modo: 'VIDEO',
          fotosMinimas: 0,
          falta: 'falta verificar el video',
        }),
      ],
    };
    const verificados: unknown[] = [];
    abrir(COORDINACION, '/acta-liquidacion/5', {
      'GET /expedientes-acta/5': {
        status: 200,
        cuerpo: {
          ...EXPEDIENTE,
          plantilla: { id: 2, nombre: 'Cambio de válvulas demo', porAplicar: 3 },
        },
      },
      'POST /expedientes-acta/5/aplicar-plantilla': { status: 201, cuerpo: CON_CASILLEROS },
      'PUT /expedientes-acta/grupos/23': ({ cuerpo }) => {
        verificados.push(cuerpo);
        return { status: 200, cuerpo: CON_CASILLEROS };
      },
    });
    const usuario = userEvent.setup();

    await usuario.click(await screen.findByRole('tab', { name: 'Fotos' }));
    expect(await screen.findByText(/Crea los 3 casilleros de foto/)).toBeInTheDocument();
    await usuario.click(screen.getByRole('button', { name: 'Aplicar plantilla' }));

    expect(await screen.findByDisplayValue('Fachada demo')).toBeInTheDocument();
    expect(screen.getByText(/0 de 3/)).toBeInTheDocument();
    expect(screen.getByText(/faltan 2 obligatorios/)).toBeInTheDocument();
    expect(screen.getByText('Si aplica')).toBeInTheDocument();

    await usuario.click(screen.getByRole('checkbox', { name: 'Ver solo lo que falta' }));
    expect(screen.queryByDisplayValue('Tablero demo')).not.toBeInTheDocument();

    await usuario.click(screen.getByRole('checkbox', { name: /Video verificado/ }));
    await expect.poll(() => verificados.length).toBe(1);
    expect(verificados[0]).toEqual({ descripcion: 'Video demo', verificado: true });
  });

  it('edita una plantilla: agrega una foto, la ordena y asigna otra actividad', async () => {
    const guardados: unknown[] = [];
    abrir(COORDINACION, '/acta-liquidacion/plantillas', {
      'GET /plantillas-informe': { status: 200, cuerpo: MAESTRO },
      'PUT /plantillas-informe/2': ({ cuerpo }) => {
        guardados.push(cuerpo);
        return { status: 200, cuerpo: PLANTILLA };
      },
    });
    const usuario = userEvent.setup();

    expect(
      await screen.findByRole('heading', { name: 'Plantillas de informe' }),
    ).toBeInTheDocument();
    expect(
      await screen.findByText('Informe corto · 1 foto · 1 video · 1 conclusión'),
    ).toBeInTheDocument();
    expect(screen.getByText(/Sin plantilla: Rotación/)).toBeInTheDocument();

    await usuario.click(
      screen.getByRole('button', { name: 'Editar la plantilla Cambio de válvulas demo' }),
    );
    await usuario.click(screen.getByRole('button', { name: 'Agregar foto' }));
    const nueva = screen.getByRole('textbox', { name: 'Qué se fotografía en la foto 3' });
    expect(nueva).toHaveFocus();
    await usuario.type(nueva, 'Placa demo');
    await usuario.selectOptions(
      screen.getByRole('combobox', { name: 'Tipo de la foto 3' }),
      'Antes y después',
    );
    await usuario.click(screen.getByRole('checkbox', { name: 'La foto 3 se repite por tanque' }));
    // REQ-153: la sección solo se pide en el informe largo.
    expect(screen.queryByRole('combobox', { name: /Sección/ })).not.toBeInTheDocument();
    await usuario.click(screen.getByRole('radio', { name: 'Largo (13 secciones)' }));
    await usuario.selectOptions(
      screen.getByRole('combobox', { name: 'Sección de la foto 3' }),
      '8. Elementos',
    );
    await usuario.click(screen.getByRole('button', { name: 'Subir la foto 3' }));
    await usuario.click(screen.getByRole('checkbox', { name: 'Rotación' }));
    await usuario.click(screen.getByRole('button', { name: 'Guardar plantilla' }));

    await expect.poll(() => guardados.length).toBe(1);
    expect(guardados[0]).toEqual({
      nombre: 'Cambio de válvulas demo',
      titulo: 'INFORME DEMO',
      formato: 'LARGO',
      conclusiones: ['Se cambiaron las válvulas demo.'],
      activo: true,
      actividadIds: [4, 6],
      items: [
        {
          id: 11,
          descripcion: 'Fachada demo',
          modo: 'FOTO',
          fotosMinimas: 1,
          porTanque: false,
          obligatorio: true,
          seccion: 'ESTABLECIMIENTO',
        },
        {
          descripcion: 'Placa demo',
          modo: 'ANTES_DESPUES',
          fotosMinimas: 2,
          porTanque: true,
          obligatorio: true,
          seccion: 'ELEMENTOS',
        },
        {
          id: 12,
          descripcion: 'Video demo',
          modo: 'VIDEO',
          fotosMinimas: 0,
          porTanque: false,
          obligatorio: true,
          seccion: 'TRABAJOS',
        },
      ],
    });
  });

  it('las plantillas piden el permiso del módulo', async () => {
    abrir(USUARIO_DE_PRUEBA, '/acta-liquidacion/plantillas');
    expect(
      await screen.findByRole('heading', { name: 'No tienes acceso a esta pantalla' }),
    ).toBeInTheDocument();
  });
});

describe('Avisos antes de generar (REQ-154)', () => {
  const AVISOS = [
    {
      tipo: 'COTIZACION_REPETIDA',
      texto: 'El número de cotización COT-1 ya está en otra acta',
      detalle: ['ACTA-DEMO-0009'],
    },
    {
      tipo: 'PRECIO_SOBRE_CONTRATO',
      texto: '1 precio supera el del contrato',
      detalle: ['Trasiego demo: USD 70.00; el contrato dice USD 60.00'],
    },
  ];

  it('los muestra con su detalle, los repite al generar y no detiene el PDF', async () => {
    let generados = 0;
    abrir(COORDINACION, '/acta-liquidacion/5', {
      'GET /expedientes-acta/5': { status: 200, cuerpo: { ...EXPEDIENTE, avisos: AVISOS } },
      'POST /expedientes-acta/5/generar': () => {
        generados += 1;
        return { status: 201, cuerpo: { ...EXPEDIENTE, avisos: AVISOS } };
      },
    });
    const usuario = userEvent.setup();
    const avisos = await screen.findByRole('region', { name: 'Avisos del acta' });
    expect(within(avisos).getByText('ACTA-DEMO-0009')).toBeInTheDocument();
    expect(within(avisos).getByText(/el contrato dice USD 60\.00/)).toBeInTheDocument();

    await usuario.click(screen.getByRole('button', { name: 'Generar PDF' }));
    const dialogo = await screen.findByRole('alertdialog');
    expect(dialogo).toHaveTextContent('Revisa antes de enviarla a Solgas');
    expect(dialogo).toHaveTextContent('1 precio supera el del contrato');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Generar PDF' }));
    await expect.poll(() => generados).toBe(1);
  });

  it('sin avisos no muestra nada', async () => {
    abrir(COORDINACION, '/acta-liquidacion/5');
    expect(await screen.findByRole('heading', { name: 'ACTA-DEMO-0005' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Avisos del acta' })).not.toBeInTheDocument();
  });
});

describe('Informe largo de 13 secciones (REQ-153)', () => {
  const LARGO = {
    ...EXPEDIENTE,
    formato: 'LARGO',
    formatoAutomatico: 'LARGO',
    plantilla: { id: 2, nombre: 'Mantenimiento demo', porAplicar: 0 },
  } as unknown as Expediente;
  const grupo = (id: number, descripcion: string, seccion: string, extra: object = {}) => ({
    id,
    descripcion,
    modo: 'FOTO',
    fotosMinimas: 1,
    obligatorio: false,
    verificado: false,
    completo: false,
    falta: null,
    deCampo: false,
    seccion,
    tanqueId: null,
    sinFoto: null,
    fotos: [],
    ...extra,
  });

  it('el informe corto no pide nada de esto; al elegir el largo aparecen sus secciones', async () => {
    const guardados: { datos: Record<string, unknown> }[] = [];
    abrir(COORDINACION, '/acta-liquidacion/5', {
      'PUT /expedientes-acta/5': ({ cuerpo }) => {
        guardados.push(cuerpo as { datos: Record<string, unknown> });
        return { status: 200, cuerpo: EXPEDIENTE };
      },
    });
    const usuario = userEvent.setup();
    await usuario.click(await screen.findByRole('tab', { name: 'Informe' }));
    expect(screen.getByRole('heading', { name: '6. Conclusiones' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: '12. Recomendaciones' })).not.toBeInTheDocument();

    await usuario.click(screen.getByRole('radio', { name: 'Largo (13 secciones)' }));
    expect(screen.getByText(/Cambiado solo en esta acta/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '11. Conclusiones' })).toBeInTheDocument();

    await usuario.click(screen.getByRole('button', { name: 'Agregar extintor' }));
    const marca = screen.getByRole('textbox', { name: 'Marca de extintor 1' });
    expect(marca).toHaveFocus();
    await usuario.type(marca, 'Marca Demo');
    // Una fila vacía no viaja.
    await usuario.click(screen.getByRole('button', { name: 'Agregar bomba' }));
    await usuario.type(
      screen.getByRole('textbox', { name: 'Una recomendación por línea' }),
      'Cambiar el regulador demo',
    );
    await usuario.type(
      screen.getByRole('textbox', { name: '13.3. Observaciones en zona de tanque' }),
      'Pintura gastada demo',
    );
    // Lo que se imprimirá si queda vacío: hay extintor, pero no vaporizador.
    expect(screen.getByRole('textbox', { name: 'Extintor' })).toHaveAttribute(
      'placeholder',
      'NINGUNA',
    );
    expect(screen.getByRole('textbox', { name: 'Vaporizador' })).toHaveAttribute(
      'placeholder',
      'NO APLICA',
    );
    await usuario.click(screen.getByRole('button', { name: 'Guardar' }));
    await expect.poll(() => guardados.length).toBe(1);
    expect(guardados[0]!.datos).toMatchObject({
      formatoInforme: 'LARGO',
      elementos: { EXTINTOR: [{ marca: 'Marca Demo' }] },
      recomendaciones: ['Cambiar el regulador demo'],
      observaciones: { TANQUES: ['Pintura gastada demo'] },
      observacionesEquipos: {},
    });
    expect(Object.keys(guardados[0]!.datos.elementos as object)).toEqual(['EXTINTOR']);
  });

  it('solo manda los accesorios que difieren de los de la instalación', () => {
    const deInstalacion = elementosDelActa({ BOMBA: [{ marca: 'Bomba Demo' }] }, {});
    const expediente = {
      ...LARGO,
      elementos: deInstalacion,
      elementosInstalacion: deInstalacion,
    };
    const borrador = aBorrador(expediente);
    expect(hayCambios(expediente, borrador)).toBe(false);
    expect(aCuerpo(expediente, borrador).datos).toMatchObject({
      formatoInforme: null,
      elementos: {},
    });
    // Quitar la única bomba dice que no hay; no es lo mismo que no tocarla.
    borrador.elementos.BOMBA = [];
    expect(aCuerpo(expediente, borrador).datos.elementos).toEqual({ BOMBA: [] });
    expect(hayCambios(expediente, borrador)).toBe(true);
  });

  it('las fotos van por sección y se dice por qué un elemento no lleva foto', async () => {
    const CON_FOTOS = {
      ...LARGO,
      grupos: [
        grupo(41, 'Pintado demo', 'TRABAJOS', { modo: 'LIBRE' }),
        grupo(42, 'Vaporizador demo', 'ELEMENTOS'),
        grupo(43, 'Bomba demo', 'ELEMENTOS'),
        grupo(44, 'Fachada demo', 'ESTABLECIMIENTO', { obligatorio: true, falta: 'falta 1 foto' }),
      ],
    };
    const cambios: unknown[] = [];
    const responder = ({ cuerpo }: { cuerpo: unknown }) => {
      cambios.push(cuerpo);
      return { status: 200, cuerpo: CON_FOTOS };
    };
    let marcados = 0;
    abrir(COORDINACION, '/acta-liquidacion/5', {
      'GET /expedientes-acta/5': { status: 200, cuerpo: CON_FOTOS },
      'PUT /expedientes-acta/grupos/41': responder,
      'PUT /expedientes-acta/grupos/42': responder,
      'POST /expedientes-acta/5/grupos/no-cuenta': () => {
        marcados += 1;
        return {
          status: 201,
          cuerpo: {
            ...CON_FOTOS,
            grupos: CON_FOTOS.grupos.map((g) =>
              g.seccion === 'ELEMENTOS' ? { ...g, sinFoto: 'NO_CUENTA', completo: true } : g,
            ),
          },
        };
      },
    });
    const usuario = userEvent.setup();
    await usuario.click(await screen.findByRole('tab', { name: 'Fotos' }));
    expect((await screen.findAllByRole('heading', { level: 3 })).map((h) => h.textContent)).toEqual(
      ['7. Establecimiento (1)', '8. Elementos (2)', '9. Trabajos realizados (1)'],
    );

    await usuario.selectOptions(
      screen.getByRole('combobox', { name: 'Tanque del grupo 1' }),
      'Tanque 1 · SER-1',
    );
    // El motivo solo se pide en los elementos; el tanque, en lo agregado a mano.
    expect(screen.queryByRole('combobox', { name: 'Tanque del grupo 2' })).not.toBeInTheDocument();
    expect(
      screen.queryByRole('combobox', { name: 'Por qué el grupo 4 no lleva foto' }),
    ).not.toBeInTheDocument();
    await usuario.selectOptions(
      screen.getByRole('combobox', { name: 'Por qué el grupo 2 no lleva foto' }),
      'Elemento inaccesible',
    );
    await waitFor(() =>
      expect(cambios).toEqual([
        { descripcion: 'Pintado demo', tanqueId: 7 },
        { descripcion: 'Vaporizador demo', sinFoto: 'INACCESIBLE' },
      ]),
    );

    await usuario.click(screen.getByRole('button', { name: 'Marcar que no cuenta con ellos' }));
    const dialogo = await screen.findByRole('alertdialog');
    expect(dialogo).toHaveTextContent('Vaporizador demo, Bomba demo');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Marcar que no cuenta' }));
    await expect.poll(() => marcados).toBe(1);
    expect(
      await screen.findAllByText('Saldrá en el informe con ese texto en vez de la foto.'),
    ).toHaveLength(2);
    expect(
      screen.queryByRole('button', { name: 'Marcar que no cuenta con ellos' }),
    ).not.toBeInTheDocument();
  });
});
