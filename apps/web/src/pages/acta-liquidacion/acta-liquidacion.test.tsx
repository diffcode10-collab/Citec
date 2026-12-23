import { createMemoryHistory } from '@tanstack/react-router';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { App } from '@/App';
import type { Expediente } from '@/lib/expediente-acta';
import { crearQueryClient } from '@/lib/query';
import { crearRouter } from '@/router';
import { simularApi, USUARIO_DE_PRUEBA } from '@/test/api-simulada';
import { aBorrador, aCuerpo, hayCambios, lineasDeConclusiones } from './borrador';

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
  estado: 'SIN_EMPEZAR',
  campos: [
    campo('clienteAtendido', 'Cliente atendido', 'CARATULA', 'Cliente Ficticio S.A.'),
    campo('ot', 'OT', 'CARATULA', ''),
    campo('numeroCotizacion', 'Número de cotización', 'COTIZACION', 'COT-1'),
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
          },
        ],
      },
    ],
    total: '150.00',
  },
  tanques: [
    {
      id: 7,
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
    const menu = screen.getByRole('navigation', { name: 'Principal' });
    expect(within(menu).getByRole('link', { name: 'Acta de liquidación' })).toBeInTheDocument();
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
    const dialogo = within(await screen.findByRole('dialog'));
    await usuario.type(dialogo.getByRole('textbox', { name: 'Nombre completo' }), 'Persona Demo');
    await usuario.click(dialogo.getByRole('button', { name: 'Guardar' }));

    await expect.poll(() => creados.length).toBe(1);
    expect(creados[0]).toMatchObject({ nombre: 'Persona Demo', activo: true });
  });
});

describe('Borrador del acta', () => {
  it('no manda nada si no se cambió nada', () => {
    const borrador = aBorrador(EXPEDIENTE);
    expect(hayCambios(EXPEDIENTE, borrador)).toBe(false);
    expect(aCuerpo(EXPEDIENTE, borrador).datos).toEqual({
      campos: {},
      documentos: {},
      conclusiones: null,
      tanques: {},
      gruposLinea: {},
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
    });
  });

  it('separa las conclusiones por línea y quita las viñetas', () => {
    expect(lineasDeConclusiones(' • Uno\n\n* Dos \n  ')).toEqual(['Uno', 'Dos']);
  });
});
