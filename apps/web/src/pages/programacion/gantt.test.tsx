import { createMemoryHistory } from '@tanstack/react-router';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/App';
import { crearQueryClient } from '@/lib/query';
import { crearRouter } from '@/router';
import { simularApi, USUARIO_DE_PRUEBA } from '@/test/api-simulada';

/** Hoy en Lima (igual que `hoyISO`), para que el servicio caiga en la semana por defecto. */
const HOY = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(new Date());

const BASES = [{ id: 2, codigo: 'CTL', nombre: 'Lima' }];

const CUADRILLAS = [
  {
    id: 20,
    codigo: 'CTL-01',
    nombre: 'Alfa',
    baseId: 2,
    placaUnidad: 'ABC-123',
    activo: true,
    lider: {
      id: 100,
      nombres: 'Juan',
      apellidos: 'Pérez',
      documento: '12345678',
      cargo: { id: 1, codigo: 'LID', nombre: 'Técnico líder' },
      habilitado: true,
    },
    integrantes: [
      {
        id: 101,
        nombres: 'María',
        apellidos: 'Gómez',
        documento: '87654321',
        cargo: { id: 2, codigo: 'TEC', nombre: 'Técnico' },
        habilitado: true,
      },
    ],
  },
];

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
];

/** Ejecutado: programado hoy 09:00 por 2 h, ejecutado de 09:00 a 17:30 (Lima): 7 h de retraso. */
const EJECUTADO_CON_RETRASO = {
  ...AGENDA[0],
  id: 11,
  estado: 'EJECUTADO',
  requiereHomologacion: false,
  estadoHomologacion: null,
  instalacion: { id: 4, numero: '000888', razonSocial: 'Otro Cliente S.A.' },
  inicioReal: `${HOY}T14:00:00.000Z`,
  culminadoEn: `${HOY}T22:30:00.000Z`,
};

/** Lunes de la semana de hoy (la que muestra el Gantt por defecto). */
function lunesDeHoy(): string {
  const fecha = new Date(`${HOY}T00:00:00Z`);
  const atras = (fecha.getUTCDay() + 6) % 7;
  return new Date(fecha.getTime() - atras * 86_400_000).toISOString().slice(0, 10);
}

/** `GET /bases` devuelve todas las bases activas, sin filtrar por el usuario. */
const TRES_BASES = [
  { id: 1, codigo: 'CTN', nombre: 'Norte' },
  { id: 2, codigo: 'CTL', nombre: 'Lima' },
  { id: 3, codigo: 'CTS', nombre: 'Sur' },
];

function abrir(
  usuario: typeof USUARIO_DE_PRUEBA | Record<string, unknown> = USUARIO_DE_PRUEBA,
  agenda: unknown[] = AGENDA,
  bases: unknown[] = BASES,
) {
  const fetchSimulado = simularApi({
    'POST /auth/refresh': { status: 200, cuerpo: { accessToken: 'token', usuario } },
    'GET /bases': { status: 200, cuerpo: bases },
    'GET /cuadrillas': { status: 200, cuerpo: CUADRILLAS },
    'GET /programacion': { status: 200, cuerpo: agenda },
    'GET /programacion/formatos/semanal.pdf': { status: 200, cuerpo: 'pdf' },
  });
  const router = crearRouter({
    history: createMemoryHistory({ initialEntries: ['/programacion'] }),
  });
  render(<App router={router} queryClient={crearQueryClient()} />);
  return fetchSimulado;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Gantt de programación', () => {
  it('muestra las filas de cuadrilla y las barras de los servicios del rango', async () => {
    abrir();

    expect(await screen.findByRole('heading', { name: 'Programación' })).toBeInTheDocument();
    // Fila de la cuadrilla.
    expect(await screen.findByRole('button', { name: /CTL-01/ })).toBeInTheDocument();
    // Barra del servicio: hora y N.° de instalación completos a la vista (sin OT).
    expect(await screen.findByText('000777')).toBeInTheDocument();
    expect(screen.queryByText(/\bOT\b/)).not.toBeInTheDocument();
    expect(screen.getByText('09:00')).toBeInTheDocument();
  });

  it('la barra lleva el detalle completo para el mouse y para lectores de pantalla', async () => {
    abrir();

    const barra = await screen.findByTitle(/^Acta ACTA-CTL-12345678 · /);
    expect(barra).toHaveAttribute('title', expect.stringContaining('09:00'));
    expect(barra).toHaveAttribute('title', expect.stringContaining('Inst. 000777'));
    expect(barra).toHaveAttribute('title', expect.stringContaining('2 h'));
    // REQ-059: el personal asignado ese día, no la plantilla de la cuadrilla.
    expect(barra).toHaveAttribute(
      'title',
      expect.stringContaining('Personal: Juan Pérez (líder), Elsa Díaz'),
    );
    // La instalación se ve en la barra (REQ-049) y el detalle completo queda para lectores.
    expect(within(barra).getByText('Cliente Ficticio S.A.')).not.toHaveClass('sr-only');
    expect(within(barra).getByText(/Inst\. 000777 · Cliente Ficticio S\.A\./)).toHaveClass(
      'sr-only',
    );
    expect(within(barra).getByText('· 2 h')).toBeInTheDocument();
  });

  it('REQ-057: dibuja una barra por día del servicio con «Día n/total» y su horario', async () => {
    const manana = new Date(Date.parse(`${HOY}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
    const lunes = lunesDeHoy();
    // Dos días del mismo servicio dentro de la semana visible (el segundo, ya ejecutado).
    const dia1 = { ...AGENDA[0], fechaProgramada: `${lunes}T00:00:00.000Z` };
    const otroDia = HOY === lunes ? manana : HOY;
    abrir(USUARIO_DE_PRUEBA, [
      {
        ...dia1,
        horaProgramada: '08:00',
        horaFin: '12:00',
        duracionHoras: '4.00',
        dia: { id: 51, numero: 1, total: 2, estado: 'EJECUTADO' },
        inicioReal: null,
        culminadoEn: null,
      },
      {
        ...dia1,
        fechaProgramada: `${otroDia}T00:00:00.000Z`,
        horaProgramada: '13:00',
        horaFin: '17:00',
        duracionHoras: '4.00',
        dia: { id: 52, numero: 2, total: 2, estado: 'PROGRAMADO' },
        inicioReal: null,
        culminadoEn: null,
      },
    ]);

    const barras = await screen.findAllByTitle(/^Acta ACTA-CTL-12345678 · Día /);
    expect(barras.map((b) => b.getAttribute('title')?.split(' · ').slice(1, 4))).toEqual([
      ['Día 1/2', 'Ejecutado', '08:00–12:00'],
      ['Día 2/2', 'Programado', '13:00–17:00'],
    ]);
    expect(within(barras[1]!).getByText('Día 2/2')).toBeInTheDocument();
    expect(within(barras[1]!).getByText('13:00–17:00')).toBeInTheDocument();
  });

  it('un servicio sin fecha límite se dibuja y no se marca vencido (REQ-054)', async () => {
    abrir(USUARIO_DE_PRUEBA, [{ ...AGENDA[0], fechaLimite: null }]);

    const barra = await screen.findByTitle(/^Acta ACTA-CTL-12345678 · /);
    expect(barra).not.toHaveAttribute('title', expect.stringContaining('Vencido'));
  });

  it('arranca en la base del analista y solo ofrece las bases que puede ver', async () => {
    const fetchSimulado = abrir({ ...USUARIO_DE_PRUEBA, bases: ['CTS'] }, [], TRES_BASES);

    const selector = await screen.findByRole('combobox', { name: 'Base' });
    await waitFor(() => expect(selector).toHaveTextContent('Sur'));
    await waitFor(() =>
      expect(
        fetchSimulado.mock.calls.some(([url]) =>
          /^\/api\/programacion\?.*baseId=3/.test(String(url)),
        ),
      ).toBe(true),
    );
    expect(
      fetchSimulado.mock.calls.some(([url]) =>
        /^\/api\/programacion\?.*baseId=1/.test(String(url)),
      ),
    ).toBe(false);

    await userEvent.click(selector);
    expect(await screen.findByRole('option', { name: 'Sur' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'Norte' })).not.toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'Lima' })).not.toBeInTheDocument();
  });

  it('Gerencia ve todas las bases y arranca en la primera', async () => {
    abrir({ ...USUARIO_DE_PRUEBA, rol: 'GERENCIA', bases: [] }, [], TRES_BASES);

    const selector = await screen.findByRole('combobox', { name: 'Base' });
    await waitFor(() => expect(selector).toHaveTextContent('Norte'));
    await userEvent.click(selector);
    expect(await screen.findAllByRole('option')).toHaveLength(3);
  });

  it('distingue el servicio que requiere homologación', async () => {
    abrir();

    // La barra del servicio homologado lleva su distintivo con texto visible, no solo un ícono.
    const barra = await screen.findByTitle(/ACTA-CTL-12345678.*Requiere homologación/);
    expect(within(barra).getByText('Homolog.')).toBeInTheDocument();
  });

  it('REQ-056: con la homologación concluida muestra «Homologación lista»', async () => {
    abrir(USUARIO_DE_PRUEBA, [{ ...AGENDA[0], estadoHomologacion: 'CONCLUIDO' }]);

    const barra = await screen.findByTitle(/ACTA-CTL-12345678.*Homologación lista/);
    expect(within(barra).getByText('Homolog. lista')).toBeInTheDocument();
  });

  it('muestra la prioridad con su etiqueta, no con un número (REQ-055)', async () => {
    abrir();

    const barra = await screen.findByTitle(/^Acta ACTA-CTL-12345678 · /);
    expect(barra).toHaveAttribute('title', expect.stringContaining('Prioridad alta'));
    expect(within(barra).getByText('Alta')).toBeInTheDocument();
  });

  it('muestra el personal de la cuadrilla al pulsarla', async () => {
    abrir();

    const boton = await screen.findByRole('button', { name: /CTL-01/ });
    await userEvent.click(boton);

    expect(await screen.findByText('Pérez, Juan')).toBeInTheDocument();
    expect(screen.getByText('Gómez, María')).toBeInTheDocument();
  });

  it('respeta permisos: un analista de una base no ve las demás bases', async () => {
    // El backend solo devuelve la base permitida (CTL) para este analista.
    abrir(USUARIO_DE_PRUEBA);

    await screen.findByRole('button', { name: /CTL-01/ });
    // Su base está disponible…
    expect(screen.getByText('Lima')).toBeInTheDocument();
    // …y no aparecen las otras bases.
    expect(screen.queryByText('Norte')).not.toBeInTheDocument();
    expect(screen.queryByText('Sur')).not.toBeInTheDocument();
  });

  it('dibuja la barra de ejecución real y marca el retraso frente a lo programado', async () => {
    abrir(USUARIO_DE_PRUEBA, [AGENDA[0], EJECUTADO_CON_RETRASO]);

    // Barra real (inicio a culminación), con su descripción accesible.
    expect(
      await screen.findByRole('img', { name: /Ejecución real: del .* al / }),
    ).toBeInTheDocument();
    // La barra programada lleva la marca de retraso (culminó 6 h 30 min después de lo previsto).
    // Se busca dentro de su barra: el otro servicio de la agenda también puede ir con retraso
    // según la hora en que corra la prueba.
    const barra = screen.getByTitle(/Inst\. 000888.*Retraso de 7 h/);
    expect(within(barra).getByText('+7 h')).toBeInTheDocument();
    // La leyenda explica las dos capas.
    expect(screen.getByText('Ejecución real (inicio a culminación)')).toBeInTheDocument();
  });

  it('el interruptor «Mostrar real» oculta la barra real (el retraso sigue marcado)', async () => {
    abrir(USUARIO_DE_PRUEBA, [EJECUTADO_CON_RETRASO]);

    await screen.findByRole('img', { name: /Ejecución real/ });
    const interruptor = screen.getByRole('switch', { name: 'Mostrar real' });
    expect(interruptor).toBeChecked();

    await userEvent.click(interruptor);

    expect(interruptor).not.toBeChecked();
    expect(screen.queryByRole('img', { name: /Ejecución real/ })).not.toBeInTheDocument();
    expect(screen.getByTitle(/Inst\. 000888.*Retraso/)).toBeInTheDocument();
  });

  it('descarga la programación semanal (FO-OP-07) con el token, para la base y la semana visibles', async () => {
    const crearUrl = vi.fn(() => 'blob:prueba');
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: crearUrl });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
    const clic = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const fetchSimulado = abrir();

    await screen.findByText('000777');
    await userEvent.click(screen.getByRole('button', { name: 'Programación semanal (PDF)' }));

    await waitFor(() => expect(clic).toHaveBeenCalledTimes(1));
    const llamada = fetchSimulado.mock.calls.find(([url]) =>
      String(url).includes('/programacion/formatos/semanal.pdf'),
    );
    expect(llamada).toBeDefined();
    expect(String(llamada?.[0])).toBe(
      `/api/programacion/formatos/semanal.pdf?baseId=2&semana=${lunesDeHoy()}`,
    );
    expect(new Headers(llamada?.[1]?.headers).get('Authorization')).toBe('Bearer token');
    expect(crearUrl).toHaveBeenCalledTimes(1);
  });
});
