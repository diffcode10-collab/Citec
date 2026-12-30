import { createMemoryHistory } from '@tanstack/react-router';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/App';
import { crearQueryClient } from '@/lib/query';
import { crearRouter } from '@/router';
import { simularApi, USUARIO_DE_PRUEBA } from '@/test/api-simulada';
import { construirNotas } from './nota';

/** Hoy en Lima (igual que `hoyISO`), que es la fecha por defecto del selector. */
const HOY = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(new Date());

const BASES = [{ id: 2, codigo: 'CTL', nombre: 'Lima' }];

const AGENDA = [
  {
    id: 10,
    codigoActa: 'ACTA-CTL-12345678',
    estado: 'PROGRAMADO',
    fechaLimite: '2099-12-31T00:00:00.000Z',
    fechaProgramada: `${HOY}T09:00:00.000Z`,
    horaProgramada: '09:00',
    duracionHoras: '2',
    prioridad: 'ALTA',
    coordinadoConCliente: false,
    requiereHomologacion: true,
    estadoHomologacion: 'PENDIENTE_HOMOLOGACION',
    cuadrillaId: 20,
    instalacion: { id: 3, numero: '000777', razonSocial: 'Cliente Ficticio S.A.' },
    base: { codigo: 'CTL', nombre: 'Lima' },
    actividad: { codigo: 'MANT', nombre: 'Mantenimiento' },
    cuadrilla: { id: 20, codigo: 'CTL-01', nombre: 'Alfa' },
    // REQ-059: personal asignado ese día (valores ficticios).
    personal: [
      {
        asignacionId: 1,
        personaId: 100,
        nombre: 'Juan Pérez',
        cargo: 'Técnico líder',
        esLider: true,
        base: { id: 2, codigo: 'CTL', nombre: 'Lima' },
      },
      {
        asignacionId: 2,
        personaId: 300,
        nombre: 'Elsa Díaz',
        cargo: null,
        esLider: false,
        base: { id: 2, codigo: 'CTL', nombre: 'Lima' },
      },
    ],
  },
  {
    id: 11,
    codigoActa: 'ACTA-CTL-22223333',
    estado: 'PROGRAMADO',
    fechaLimite: '2099-12-31T00:00:00.000Z',
    fechaProgramada: `${HOY}T13:00:00.000Z`,
    horaProgramada: '13:00',
    duracionHoras: '1',
    prioridad: null,
    coordinadoConCliente: true,
    requiereHomologacion: false,
    estadoHomologacion: null,
    cuadrillaId: 20,
    instalacion: { id: 4, numero: '000888', razonSocial: 'Otro Cliente S.A.' },
    base: { codigo: 'CTL', nombre: 'Lima' },
    actividad: { codigo: 'MANT', nombre: 'Mantenimiento' },
    cuadrilla: { id: 20, codigo: 'CTL-01', nombre: 'Alfa' },
  },
];

/** `GET /bases` devuelve todas las bases activas, sin filtrar por el usuario. */
const TRES_BASES = [
  { id: 1, codigo: 'CTN', nombre: 'Norte' },
  { id: 2, codigo: 'CTL', nombre: 'Lima' },
  { id: 3, codigo: 'CTS', nombre: 'Sur' },
];

function abrir(
  usuario: typeof USUARIO_DE_PRUEBA | Record<string, unknown> = USUARIO_DE_PRUEBA,
  bases: unknown[] = BASES,
) {
  const fetchSimulado = simularApi({
    'POST /auth/refresh': { status: 200, cuerpo: { accessToken: 'token', usuario } },
    'GET /bases': { status: 200, cuerpo: bases },
    'GET /programacion': { status: 200, cuerpo: AGENDA },
    'GET /programacion/material-del-dia': {
      status: 200,
      cuerpo: [
        {
          servicioId: 10,
          estado: 'FALTA',
          faltantes: [{ descripcion: 'Válvula ficticia', unidad: 'und', falta: '2' }],
          porVerificar: [],
        },
        { servicioId: 11, estado: 'COMPLETO', faltantes: [], porVerificar: [] },
      ],
    },
    'GET /programacion/formatos/diaria.pdf': { status: 200, cuerpo: 'pdf' },
    'GET /programacion/formatos/diaria.xlsx': { status: 200, cuerpo: 'xlsx' },
  });
  const router = crearRouter({
    history: createMemoryHistory({ initialEntries: ['/programacion/nota'] }),
  });
  render(<App router={router} queryClient={crearQueryClient()} />);
  return fetchSimulado;
}

/** El texto de las notas del día, una detrás de otra. */
const textoDeNotas = (servicios: unknown) =>
  construirNotas(servicios as Parameters<typeof construirNotas>[0], 'Lima', HOY)
    .map((nota) => nota.texto)
    .join('\n\n');

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Nota diaria para WhatsApp', () => {
  it('muestra una nota por servicio, sin la nota resumen del día (REQ-145)', async () => {
    abrir();

    expect(await screen.findByRole('heading', { name: 'Nota diaria' })).toBeInTheDocument();
    const notas = within(
      await screen.findByRole('list', { name: 'Notas por servicio' }),
    ).getAllByRole('listitem');
    expect(notas).toHaveLength(2);
    const [primera, segunda] = notas as [HTMLElement, HTMLElement];
    expect(primera).toHaveTextContent('CTL-01 · Alfa');
    expect(primera).toHaveTextContent('Inst. 000777');
    expect(primera).toHaveTextContent('Mantenimiento · Acta ACTA-CTL-12345678');
    // La prioridad se lee como texto (REQ-055) y se ve quién va ese día (REQ-059).
    expect(primera).toHaveTextContent('Prioridad alta');
    expect(primera).toHaveTextContent('Requiere homologación');
    expect(primera).toHaveTextContent('Personal: Juan Pérez (líder), Elsa Díaz');
    expect(primera).not.toHaveTextContent('000888');
    expect(segunda).toHaveTextContent('Inst. 000888');
    expect(segunda).toHaveTextContent('Coordinado con cliente');
    // La nota que reunía todos los servicios ya no existe.
    expect(screen.queryByLabelText('Nota para WhatsApp')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Copiar' })).not.toBeInTheDocument();
    expect(screen.queryByText(/Resumen:/)).not.toBeInTheDocument();
  });

  it('dice a qué servicio le falta material y a cuál le alcanza (REQ-113)', async () => {
    abrir();
    const notas = await screen.findByRole('list', { name: 'Notas por servicio' });
    expect(notas).toHaveTextContent('⚠️ Falta material: Válvula ficticia (2 und)');
    expect(notas).toHaveTextContent('📦 Material: Completo');
    expect(screen.getByText('A 1 servicio le falta material.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ver el requerimiento' })).toHaveAttribute(
      'href',
      '/programacion/requerimiento',
    );
  });

  it('REQ-093: copia la nota de un servicio, solo con lo suyo', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    abrir();

    const lista = within(await screen.findByRole('list', { name: 'Notas por servicio' }));
    const notas = lista.getAllByRole('listitem');

    const nota = within(
      notas.find((item) => within(item).queryByRole('heading', { name: /000777/ }))!,
    );
    fireEvent.click(nota.getByRole('button', { name: /^Copiar la nota de Inst\. 000777/ }));
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    const texto = String(writeText.mock.calls[0]?.[0]);
    // Solo lo de ese servicio, con su cuadrilla y su personal.
    expect(texto).toContain('📋 Programación — ');
    expect(texto).toContain('👥 CTL-01');
    expect(texto).toContain('Inst. 000777');
    expect(texto).toContain('Personal: Juan Pérez (líder), Elsa Díaz');
    expect(texto).not.toContain('000888');
    expect(await nota.findByRole('button', { name: /^Copiar la nota de/ })).toHaveTextContent(
      'Copiado',
    );
  });

  it('comparte por WhatsApp la nota de un solo servicio (REQ-145)', async () => {
    abrir();
    const enlace = await screen.findByRole('link', {
      name: /^Compartir por WhatsApp la nota de Inst\. 000777/,
    });
    const url = new URL(enlace.getAttribute('href')!);
    expect(url.origin).toBe('https://wa.me');
    expect(url.searchParams.get('text')).toContain('Inst. 000777');
    expect(url.searchParams.get('text')).not.toContain('000888');
  });

  it('respeta permisos: un analista solo ve su base, no las demás', async () => {
    // El backend solo devuelve la base permitida (Lima) para este analista.
    abrir(USUARIO_DE_PRUEBA);

    await screen.findByRole('list', { name: 'Notas por servicio' });
    expect(screen.getByText('Lima')).toBeInTheDocument();
    expect(screen.queryByText('Norte')).not.toBeInTheDocument();
    expect(screen.queryByText('Sur')).not.toBeInTheDocument();
  });

  it('arranca en la base del analista (no en «Norte») y solo ofrece las suyas', async () => {
    const fetchSimulado = abrir({ ...USUARIO_DE_PRUEBA, bases: ['CTL'] }, TRES_BASES);

    const selector = await screen.findByRole('combobox', { name: 'Base' });
    await waitFor(() => expect(selector).toHaveTextContent('Lima'));
    await waitFor(() =>
      expect(
        fetchSimulado.mock.calls.some(([url]) =>
          /^\/api\/programacion\?.*baseId=2/.test(String(url)),
        ),
      ).toBe(true),
    );
    expect(
      fetchSimulado.mock.calls.some(([url]) =>
        /^\/api\/programacion\?.*baseId=1/.test(String(url)),
      ),
    ).toBe(false);

    await userEvent.click(selector);
    expect(await screen.findByRole('option', { name: 'Lima' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'Norte' })).not.toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'Sur' })).not.toBeInTheDocument();
  });

  it('Coordinación arranca en todas las bases, con las notas de cada una (REQ-143)', async () => {
    abrir({ ...USUARIO_DE_PRUEBA, rol: 'COORDINACION', bases: [] }, TRES_BASES);

    const selector = await screen.findByRole('combobox', { name: 'Base' });
    expect(selector).toHaveTextContent('Todas las bases');
    for (const base of ['Norte', 'Lima', 'Sur']) {
      const seccion = within(await screen.findByRole('region', { name: base }));
      const notas = await seccion.findByRole('list', { name: `Notas de ${base}` });
      expect(notas).toHaveTextContent(`Programación — ${base}`);
      expect(
        seccion.getByRole('button', { name: 'Programación diaria (PDF)' }),
      ).toBeInTheDocument();
    }

    await userEvent.click(selector);
    expect(await screen.findAllByRole('option')).toHaveLength(4);
    await userEvent.click(screen.getByRole('option', { name: 'Sur' }));
    expect(await screen.findByRole('list', { name: 'Notas por servicio' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Norte' })).not.toBeInTheDocument();
  });

  it('descarga la programación diaria (FO-OP-08) con el token, para la base y la fecha', async () => {
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      value: vi.fn(() => 'blob:prueba'),
    });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
    const clic = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const fetchSimulado = abrir();

    await screen.findByRole('list', { name: 'Notas por servicio' });
    fireEvent.click(screen.getByRole('button', { name: 'Programación diaria (PDF)' }));

    await waitFor(() => expect(clic).toHaveBeenCalledTimes(1));
    const llamada = fetchSimulado.mock.calls.find(([url]) =>
      String(url).includes('/programacion/formatos/diaria.pdf'),
    );
    expect(String(llamada?.[0])).toBe(
      `/api/programacion/formatos/diaria.pdf?baseId=2&fecha=${HOY}`,
    );
    expect(new Headers(llamada?.[1]?.headers).get('Authorization')).toBe('Bearer token');

    // REQ-126: el mismo formato en Excel.
    fireEvent.click(screen.getByRole('button', { name: 'Programación diaria (Excel)' }));
    await waitFor(() => expect(clic).toHaveBeenCalledTimes(2));
    expect(fetchSimulado.mock.calls.map(([url]) => String(url))).toContain(
      `/api/programacion/formatos/diaria.xlsx?baseId=2&fecha=${HOY}`,
    );
  });
});

describe('Nota diaria: prioridad (REQ-055)', () => {
  it('a igual hora pone primero la prioridad Alta y al final los que no tienen prioridad', () => {
    const base = AGENDA[0]!;
    const servicio = (id: number, numero: string, prioridad: 'BAJA' | 'ALTA' | null) => ({
      ...base,
      id,
      prioridad,
      horaProgramada: '08:00',
      instalacion: { id, numero, razonSocial: `Cliente ${numero}` },
    });
    const nota = textoDeNotas([
      servicio(1, '000001', null),
      servicio(2, '000002', 'BAJA'),
      servicio(3, '000003', 'ALTA'),
    ]);
    const orden = ['000003', '000002', '000001'].map((numero) => nota.indexOf(numero));
    expect(orden).toEqual([...orden].sort((a, b) => a - b));
    expect(nota).toContain('Prioridad baja');
  });
});

describe('Nota diaria: turnos del día (REQ-080)', () => {
  it('un día con dos turnos muestra los dos horarios', () => {
    const nota = textoDeNotas([
      {
        ...AGENDA[0]!,
        horaProgramada: '08:00',
        horaFin: '18:00',
        turnos: [
          { horaInicio: '08:00', horaFin: '12:00' },
          { horaInicio: '14:00', horaFin: '18:00' },
        ],
      },
    ]);
    expect(nota).toContain('• 08:00–12:00 y 14:00–18:00');
  });
});

describe('Nota diaria: datos de la instalación (REQ-086)', () => {
  it('cada servicio lleva los datos de la instalación, «---» y el servicio con su comentario', () => {
    const nota = textoDeNotas([
      {
        ...AGENDA[0]!,
        nota: {
          numeroInstalacion: '000777',
          nombreInstalacion: 'AGRICOLA FICTICIA S.A.',
          direccion: 'Carretera Ficticia km 1',
          mapa: 'https://maps.example/abc',
          ubigeo: 'DISTRITO - PROVINCIA - DEPARTAMENTO',
          contacto: 'Persona Ficticia - 900 000 001 / contacto@example.com',
          serie: 'T1234567 - 1000',
          servicio: 'Mantenimiento',
          comentario: null,
        },
      },
    ]);
    expect(nota).toContain(
      [
        'N° Instalación: 000777',
        'Nombre de Instalación: AGRICOLA FICTICIA S.A.',
        'Dirección: Carretera Ficticia km 1',
        'Maps: https://maps.example/abc',
        'Ubigeo: DISTRITO - PROVINCIA - DEPARTAMENTO',
        'Contacto: Persona Ficticia - 900 000 001 / contacto@example.com',
        'Serie: T1234567 - 1000',
        '---',
        'Servicio: Mantenimiento',
      ].join('\n'),
    );
    // Sin comentario, la etiqueta no aparece.
    expect(nota).not.toContain('Comentario:');
  });
});

describe('Nota diaria: programación por días (REQ-057)', () => {
  it('cada día de un servicio de varios días dice qué día del plan es y su horario', () => {
    const base = AGENDA[0]!;
    const nota = textoDeNotas([
      {
        ...base,
        horaProgramada: '08:00',
        horaFin: '12:00',
        dia: { id: 51, numero: 2, total: 4, estado: 'PROGRAMADO' },
      },
      {
        ...base,
        id: 11,
        horaProgramada: '13:00',
        instalacion: { id: 4, numero: '000888', razonSocial: 'Otro Cliente S.A.' },
        dia: { id: 52, numero: 1, total: 1, estado: 'PROGRAMADO' },
      },
    ]);
    expect(nota).toContain('• 08:00–12:00 · Día 2/4 · Inst. 000777');
    // Un servicio de un solo día no lleva el número de día.
    expect(nota).toContain('• 13:00 · Inst. 000888');
  });
});
