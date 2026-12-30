import { createMemoryHistory } from '@tanstack/react-router';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/App';
import { crearQueryClient } from '@/lib/query';
import { crearRouter } from '@/router';
import { olvidarFiltrosDelGantt } from './gantt';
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

/** Días de la semana de hoy, de lunes a domingo. */
function diasDeLaSemana(): string[] {
  const lunes = Date.parse(`${lunesDeHoy()}T00:00:00Z`);
  return Array.from({ length: 7 }, (_, i) =>
    new Date(lunes + i * 86_400_000).toISOString().slice(0, 10),
  );
}

/**
 * REQ-065: capacidad de la semana (como la arma la API) con `serviciosLunes` servicios de la
 * cuadrilla CTL-01 el lunes, capacidad general 2 y 6 días laborables.
 */
function capacidadSemanal(serviciosLunes = 0, porAsignar: unknown[] = []) {
  const dias = diasDeLaSemana();
  const porDia = dias.map((fecha, indice) => {
    const servicios = indice === 0 ? serviciosLunes : 0;
    const laborable = indice < 6;
    const nivel = !laborable
      ? 'NO_LABORABLE'
      : servicios > 2
        ? 'SOBRECARGA'
        : servicios === 2
          ? 'LLENO'
          : 'LIBRE';
    return { fecha, servicios, capacidad: laborable ? 2 : 0, laborable, nivel };
  });
  const utilizacion = Math.round((serviciosLunes / 12) * 1000) / 10;
  return {
    semana: { desde: dias[0], hasta: dias[6], dias },
    capacidadPorDefecto: 2,
    diasLaborables: 6,
    cuadrillas: [
      {
        id: 20,
        codigo: 'CTL-01',
        nombre: 'Alfa',
        capacidadDia: null,
        activo: true,
        capacidad: 2,
        porDia,
        total: serviciosLunes,
        capacidadSemana: 12,
        utilizacion,
        sobrecarga: serviciosLunes > 2,
      },
    ],
    totales: {
      total: serviciosLunes,
      capacidadSemana: 12,
      utilizacion,
      cuadrillasConSobrecarga: serviciosLunes > 2 ? 1 : 0,
      porAsignar: porAsignar.length,
    },
    porAsignar,
  };
}

function abrir(
  usuario: typeof USUARIO_DE_PRUEBA | Record<string, unknown> = USUARIO_DE_PRUEBA,
  agenda: unknown[] = AGENDA,
  bases: unknown[] = BASES,
  capacidad: { status: number; cuerpo: unknown } = { status: 200, cuerpo: capacidadSemanal() },
  seguimiento: unknown[] = [],
) {
  const fetchSimulado = simularApi({
    'POST /auth/refresh': { status: 200, cuerpo: { accessToken: 'token', usuario } },
    'GET /bases': { status: 200, cuerpo: bases },
    'GET /cuadrillas': { status: 200, cuerpo: CUADRILLAS },
    'GET /programacion': { status: 200, cuerpo: agenda },
    'GET /programacion/seguimiento': { status: 200, cuerpo: seguimiento },
    'GET /programacion/capacidad': capacidad,
    'GET /programacion/formatos/semanal.pdf': { status: 200, cuerpo: 'pdf' },
    'GET /programacion/formatos/semanal.xlsx': { status: 200, cuerpo: 'xlsx' },
  });
  const router = crearRouter({
    history: createMemoryHistory({ initialEntries: ['/programacion'] }),
  });
  render(<App router={router} queryClient={crearQueryClient()} />);
  return fetchSimulado;
}

afterEach(() => {
  vi.restoreAllMocks();
  olvidarFiltrosDelGantt();
});

/**
 * Barra de un servicio: toda ella es un enlace a su ficha, y su nombre accesible es la
 * descripción completa (REQ-089: ya no hay etiqueta al pasar el cursor).
 */
async function barraDe(nombre: RegExp): Promise<HTMLElement> {
  const enlace = await screen.findByRole('link', { name: nombre });
  return enlace.closest('[data-servicio]') as HTMLElement;
}

/** Muestra los servicios de todos los estados (por defecto, solo los programados). */
async function verTodosLosEstados() {
  await userEvent.click(await screen.findByRole('button', { name: 'Todos' }));
}

/** Día de la semana visible, por índice (0 = lunes). */
const diaSemana = (indice: number) => diasDeLaSemana()[indice]!;
const sumar = (dia: string, dias: number) =>
  new Date(Date.parse(`${dia}T00:00:00Z`) + dias * 86_400_000).toISOString().slice(0, 10);

/** Servicio del seguimiento (REQ-089) como lo devuelve la API, con valores ficticios. */
function seguimientoDe(cambios: Record<string, unknown> = {}, tramo: Record<string, unknown> = {}) {
  return {
    id: 10,
    baseId: 2,
    codigoActa: 'ACTA-CTL-12345678',
    estado: 'PROGRAMADO',
    fechaLimite: '2099-12-31T00:00:00.000Z',
    reprogramaciones: 0,
    prioridad: 'ALTA',
    coordinadoConCliente: false,
    requiereHomologacion: false,
    estadoHomologacion: null,
    cuadrillaId: 20,
    cuadrilla: { id: 20, codigo: 'CTL-01', nombre: 'Alfa' },
    armada: false,
    personal: [],
    vehiculo: { id: 7, placa: 'XYZ-987', marca: 'Marca', modelo: 'Modelo' },
    diasProgramados: [HOY],
    inicioReal: null,
    culminadoEn: null,
    instalacion: { id: 3, numero: '000777', razonSocial: 'Cliente Ficticio S.A.' },
    base: { id: 2, codigo: 'CTL', nombre: 'Lima' },
    actividad: { codigo: 'MANT', nombre: 'Mantenimiento' },
    ...cambios,
    tramo: {
      desde: HOY,
      hasta: HOY,
      conPlan: true,
      plazo: HOY,
      motivoPlazo: 'PLAN',
      vencidoDesde: null,
      diasVencido: 0,
      ...tramo,
    },
  };
}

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

  it('la barra lleva el detalle completo para lectores de pantalla, sin etiqueta al pasar el cursor', async () => {
    abrir();

    const barra = await barraDe(/^Acta ACTA-CTL-12345678 · /);
    // REQ-089: sin etiqueta al pasar el cursor; el detalle está en el panel de información.
    expect(barra).not.toHaveAttribute('title');
    expect(barra.querySelector('[title]')).toBeNull();
    const descripcion = within(barra).getByRole('link').textContent ?? '';
    expect(descripcion).toContain('09:00');
    expect(descripcion).toContain('Inst. 000777');
    expect(descripcion).toContain('2 h');
    // La cuadrilla y el personal ya están en la columna «Cuadrilla»: no se repiten en la barra.
    expect(descripcion).not.toContain('Personal:');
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

    const enlaces = await screen.findAllByRole('link', { name: /^Acta ACTA-CTL-12345678 · Día / });
    const barras = enlaces.map((e) => e.closest('[data-servicio]') as HTMLElement);
    expect(
      enlaces.map((e) =>
        within(e)
          .getByText(/^Acta /)
          .textContent?.split(' · ')
          .slice(1, 4),
      ),
    ).toEqual([
      ['Día 1/2', 'Ejecutado', '08:00–12:00'],
      ['Día 2/2', 'Programado', '13:00–17:00'],
    ]);
    expect(within(barras[1]!).getByText('Día 2/2')).toBeInTheDocument();
    expect(within(barras[1]!).getByText('13:00–17:00')).toBeInTheDocument();
  });

  it('REQ-087: una cuadrilla armada tiene su fila, con sus integrantes y su capacidad', async () => {
    const armada = {
      ...AGENDA[0],
      id: 12,
      codigoActa: 'ACTA-CTL-ARMADA',
      instalacion: { id: 5, numero: '000999', razonSocial: 'Cliente Armado S.A.' },
      cuadrillaId: null,
      cuadrilla: null,
      armada: true,
    };
    // Dos días con el mismo personal son la misma cuadrilla: una sola fila.
    const otroDia = { ...armada, id: 13, instalacion: { ...armada.instalacion, numero: '001000' } };
    abrir(USUARIO_DE_PRUEBA, [AGENDA[0], armada, otroDia]);

    const filas = await screen.findAllByRole('button', { name: /Cuadrilla armada/ });
    expect(filas).toHaveLength(1);
    expect(filas[0]).toHaveTextContent('Juan Pérez, Elsa Díaz');
    expect(filas[0]).toHaveTextContent('Capacidad: 2 personas');
    expect(await screen.findByText('000999')).toBeInTheDocument();
    expect(screen.getByText('001000')).toBeInTheDocument();
    // La cuadrilla del maestro conserva su fila.
    expect(screen.getByRole('button', { name: /CTL-01/ })).toBeInTheDocument();
    await userEvent.setup().click(filas[0]!);
    expect(await screen.findByText(/no está en el maestro de cuadrillas/)).toBeInTheDocument();
  });

  it('un servicio sin fecha límite se dibuja y no se marca vencido (REQ-054)', async () => {
    abrir(USUARIO_DE_PRUEBA, [{ ...AGENDA[0], fechaLimite: null }]);

    const barra = await barraDe(/^Acta ACTA-CTL-12345678 · /);
    expect(barra).not.toHaveTextContent('Vencido');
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

  it('Gerencia arranca en «Todas las bases» (REQ-143)', async () => {
    abrir({ ...USUARIO_DE_PRUEBA, rol: 'GERENCIA', bases: [] }, [], TRES_BASES);

    const selector = await screen.findByRole('combobox', { name: 'Base' });
    expect(selector).toHaveTextContent('Todas las bases');
    await waitFor(() => expect(selector).toBeEnabled());
    await userEvent.click(selector);
    // Las tres bases y «Todas las bases» (REQ-089).
    expect(await screen.findAllByRole('option')).toHaveLength(4);
    expect(screen.getByRole('option', { name: 'Todas las bases' })).toBeInTheDocument();
  });

  it('REQ-144: el rango de fechas se edita y un rango inválido no cambia lo que se ve', async () => {
    const fetchSimulado = abrir();
    const pidio = (rango: string) =>
      fetchSimulado.mock.calls.some(([url]) =>
        String(url).startsWith(`/api/programacion?${rango}`),
      );
    await barraDe(/^Acta ACTA-CTL-12345678 · /);
    const desde = screen.getByLabelText('Desde');
    const hasta = screen.getByLabelText('Hasta');

    fireEvent.change(hasta, { target: { value: '2027-02-10' } });
    fireEvent.change(desde, { target: { value: '2027-02-01' } });
    await waitFor(() => expect(pidio('desde=2027-02-01&hasta=2027-02-10')).toBe(true));
    await waitFor(() => expect(screen.getAllByRole('columnheader')).toHaveLength(11));
    for (const vista of ['Día', 'Semana', 'Mes']) {
      expect(screen.getByRole('button', { name: vista })).toHaveAttribute('aria-pressed', 'false');
    }

    // Las flechas mueven el rango por su mismo largo.
    await userEvent.click(screen.getByRole('button', { name: 'Rango siguiente' }));
    expect(desde).toHaveValue('2027-02-11');
    expect(hasta).toHaveValue('2027-02-20');

    fireEvent.change(desde, { target: { value: '2027-03-01' } });
    expect(await screen.findByText(/no puede ser posterior/)).toBeInTheDocument();
    expect(pidio('desde=2027-03-01')).toBe(false);
    fireEvent.change(desde, { target: { value: '2026-01-01' } });
    expect(await screen.findByText(/como máximo 186 días/)).toBeInTheDocument();
    expect(pidio('desde=2026-01-01')).toBe(false);
  });

  it('REQ-144: la vista Mes va del primer al último día y avanza de mes en mes', async () => {
    abrir();
    await barraDe(/^Acta ACTA-CTL-12345678 · /);
    fireEvent.change(screen.getByLabelText('Desde'), { target: { value: '2026-01-31' } });
    fireEvent.change(screen.getByLabelText('Hasta'), { target: { value: '2026-01-31' } });
    fireEvent.change(screen.getByLabelText('Desde'), { target: { value: '2026-01-31' } });
    await userEvent.click(screen.getByRole('button', { name: 'Mes' }));
    expect(screen.getByLabelText('Desde')).toHaveValue('2026-01-01');
    expect(screen.getByLabelText('Hasta')).toHaveValue('2026-01-31');
    await userEvent.click(screen.getByRole('button', { name: 'Mes siguiente' }));
    expect(screen.getByLabelText('Desde')).toHaveValue('2026-02-01');
    expect(screen.getByLabelText('Hasta')).toHaveValue('2026-02-28');
    expect(screen.getByText('febrero de 2026')).toBeInTheDocument();
    expect(await screen.findByText(/se ven por semana/)).toBeInTheDocument();
  });

  it('distingue el servicio que requiere homologación', async () => {
    abrir();

    // La barra del servicio homologado lleva su distintivo con texto visible, no solo un ícono.
    const barra = await barraDe(/ACTA-CTL-12345678.*Requiere homologación/);
    expect(within(barra).getByText('Homolog.')).toBeInTheDocument();
  });

  it('REQ-056: con la homologación concluida muestra «Homologación lista»', async () => {
    abrir(USUARIO_DE_PRUEBA, [{ ...AGENDA[0], estadoHomologacion: 'CONCLUIDO' }]);

    const barra = await barraDe(/ACTA-CTL-12345678.*Homologación lista/);
    expect(within(barra).getByText('Homolog. lista')).toBeInTheDocument();
  });

  it('muestra la prioridad con su etiqueta, no con un número (REQ-055)', async () => {
    abrir();

    const barra = await barraDe(/^Acta ACTA-CTL-12345678 · /);
    expect(barra).toHaveTextContent('Prioridad alta');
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
    await verTodosLosEstados();

    // Barra real (inicio a culminación), con su descripción accesible.
    expect(
      await screen.findByRole('img', { name: /Ejecución real: del .* al / }),
    ).toBeInTheDocument();
    // La barra programada lleva la marca de retraso (culminó 6 h 30 min después de lo previsto).
    // Se busca dentro de su barra: el otro servicio de la agenda también puede ir con retraso
    // según la hora en que corra la prueba.
    const barra = await barraDe(/Inst\. 000888.*Retraso de 7 h/);
    expect(within(barra).getByText('+7 h')).toBeInTheDocument();
    // La leyenda explica las dos capas.
    expect(screen.getByText('Ejecución real (inicio a culminación)')).toBeInTheDocument();
  });

  it('el interruptor «Mostrar real» oculta la barra real (el retraso sigue marcado)', async () => {
    abrir(USUARIO_DE_PRUEBA, [EJECUTADO_CON_RETRASO]);
    await verTodosLosEstados();

    await screen.findByRole('img', { name: /Ejecución real/ });
    const interruptor = screen.getByRole('switch', { name: 'Mostrar real' });
    expect(interruptor).toBeChecked();

    await userEvent.click(interruptor);

    expect(interruptor).not.toBeChecked();
    expect(screen.queryByRole('img', { name: /Ejecución real/ })).not.toBeInTheDocument();
    expect(await barraDe(/Inst\. 000888.*Retraso/)).toBeInTheDocument();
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

    // REQ-126: el mismo formato en Excel.
    await userEvent.click(screen.getByRole('button', { name: 'Programación semanal (Excel)' }));
    await waitFor(() => expect(clic).toHaveBeenCalledTimes(2));
    expect(fetchSimulado.mock.calls.map(([url]) => String(url))).toContain(
      `/api/programacion/formatos/semanal.xlsx?baseId=2&semana=${lunesDeHoy()}`,
    );
  });
  it('REQ-065: muestra los servicios por día frente a la capacidad y resalta la sobrecarga', async () => {
    const fetchSimulado = abrir(USUARIO_DE_PRUEBA, AGENDA, BASES, {
      status: 200,
      cuerpo: capacidadSemanal(3),
    });

    expect(await screen.findByText(/Uso de la capacidad en la semana/)).toHaveTextContent(
      'Uso de la capacidad en la semana: 3 de 12 servicios-día (25 %)',
    );
    expect(screen.getByText('1 cuadrilla con sobrecarga')).toBeInTheDocument();
    expect(screen.getByText(/Capacidad general:/)).toHaveTextContent(
      'Capacidad general: 2 servicios por cuadrilla por día, 6 días laborables',
    );

    // El lunes pasa la capacidad: se marca con ícono y texto, no solo con color.
    const lunes = screen.getByTitle(/3 servicio\(s\) de una capacidad de 2, sobrecarga$/);
    expect(lunes).toHaveTextContent('3/2');
    expect(lunes).toHaveClass('text-advertencia');
    // Los demás días laborables, libres; el domingo sin servicios no muestra nada.
    expect(screen.getAllByTitle(/: 0 servicio\(s\) de una capacidad de 2$/)).toHaveLength(5);
    expect(screen.queryByText(/no laborable/)).not.toBeInTheDocument();

    // Total y % de la semana bajo el nombre de la cuadrilla.
    const fila = screen.getByRole('rowheader', { name: /CTL-01/ });
    expect(fila).toHaveTextContent('Semana 3/12');
    expect(fila).toHaveTextContent('25 %');
    expect(fila).toHaveTextContent('capacidad de 2 por día (general); con sobrecarga');

    const llamada = fetchSimulado.mock.calls.find(([url]) =>
      String(url).includes('/programacion/capacidad'),
    );
    expect(String(llamada?.[0])).toBe(
      `/api/programacion/capacidad?baseId=2&semana=${lunesDeHoy()}`,
    );
  });

  it('REQ-065: lista aparte los servicios programados sin cuadrilla («por asignar»)', async () => {
    const lunes = lunesDeHoy();
    abrir(USUARIO_DE_PRUEBA, AGENDA, BASES, {
      status: 200,
      cuerpo: capacidadSemanal(1, [
        {
          id: 12,
          codigoActa: 'ACTA-CTL-99999999',
          estado: 'PROGRAMADO',
          prioridad: null,
          fechaLimite: '2099-12-31T00:00:00.000Z',
          fechaProgramada: `${lunes}T00:00:00.000Z`,
          instalacion: { id: 5, numero: '000999', razonSocial: 'Cliente Sin Cuadrilla S.A.' },
          actividad: { codigo: 'MANT', nombre: 'Mantenimiento' },
          fechas: [lunes],
        },
      ]),
    });

    const seccion = await screen.findByRole('region', { name: 'Por asignar (1)' });
    const enlace = within(seccion).getByRole('link', { name: 'ACTA-CTL-99999999' });
    expect(enlace).toHaveAttribute('href', '/servicios/12');
    expect(within(seccion).getByText('Cliente Sin Cuadrilla S.A.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Por asignar (1)' })).toBeInTheDocument();
    // Sin sobrecarga no hay aviso.
    expect(screen.queryByText(/con sobrecarga/)).not.toBeInTheDocument();
  });

  it('REQ-065: sin servicios por asignar lo dice', async () => {
    abrir();
    expect(
      await screen.findByText('No hay servicios por asignar en la semana.'),
    ).toBeInTheDocument();
  });

  it('REQ-065: si la capacidad no carga, el Gantt se muestra igual', async () => {
    abrir(USUARIO_DE_PRUEBA, AGENDA, BASES, {
      status: 500,
      cuerpo: { statusCode: 500, message: 'Error de prueba' },
    });
    expect(await screen.findByText('000777')).toBeInTheDocument();
    expect(
      await screen.findByText(/No se pudo cargar la capacidad de las cuadrillas/),
    ).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /Por asignar/ })).not.toBeInTheDocument();
  });
  // ───────────── REQ-089: Gantt de seguimiento ─────────────

  it('REQ-089: la barra abre la ficha del servicio', async () => {
    abrir();

    const barra = await barraDe(/^Acta ACTA-CTL-12345678 · /);
    expect(within(barra).getByRole('link')).toHaveAttribute('href', '/servicios/10');
  });

  it('REQ-089: el ícono abre la información ordenada, con el vehículo y sin la cuadrilla', async () => {
    abrir(USUARIO_DE_PRUEBA, AGENDA, BASES, undefined, [
      seguimientoDe(
        { diasProgramados: [diaSemana(1), diaSemana(3)] },
        { desde: diaSemana(0), hasta: diaSemana(4), plazo: diaSemana(4) },
      ),
    ]);

    await userEvent.click(
      await screen.findByRole('button', { name: 'Información del servicio ACTA-CTL-12345678' }),
    );
    const panel = await screen.findByRole('dialog');
    const dato = (etiqueta: string) =>
      within(panel).getByText(etiqueta, { selector: 'dt' }).nextElementSibling;
    expect(within(panel).getByText('ACTA-CTL-12345678')).toBeInTheDocument();
    expect(dato('Instalación')).toHaveTextContent('000777' + 'Cliente Ficticio S.A.');
    expect(dato('Actividad')).toHaveTextContent('Mantenimiento');
    expect(dato('Día')).toHaveTextContent('09:00 · 2 h');
    expect(dato('Rango')).toHaveTextContent(/^Del \d{2}\/\d{2}\/\d{4} al \d{2}\/\d{2}\/\d{4}$/);
    expect(dato('Días de trabajo')).toHaveTextContent(/^\d{2}\/\d{2}, \d{2}\/\d{2}$/);
    expect(dato('Fecha límite')).toHaveTextContent('31/12/2099');
    expect(dato('Vehículo')).toHaveTextContent('XYZ-987 · Marca Modelo');
    expect(dato('Prioridad')).toHaveTextContent('Alta');
    // Lo que ya está en la columna «Cuadrilla» no se repite.
    expect(panel).not.toHaveTextContent(/Cuadrilla|Personal|Juan Pérez/);
    expect(within(panel).getByRole('link', { name: 'Abrir el servicio' })).toHaveAttribute(
      'href',
      '/servicios/10',
    );
  });

  it('REQ-089: por defecto solo los programados; los botones muestran los demás estados', async () => {
    abrir(USUARIO_DE_PRUEBA, [AGENDA[0], EJECUTADO_CON_RETRASO]);

    await barraDe(/Inst\. 000777/);
    const grupo = screen.getByRole('group', { name: 'Estados que se muestran' });
    const boton = (nombre: RegExp | string) => within(grupo).getByRole('button', { name: nombre });
    expect(boton('Programados')).toHaveAttribute('aria-pressed', 'true');
    // Cada estado dice cuántos servicios tiene en el rango, se vean o no.
    expect(boton(/^Programado \d/)).toHaveTextContent('Programado 1');
    expect(boton(/^Ejecutado/)).toHaveTextContent('Ejecutado 1');
    expect(boton(/^Ejecutado/)).toHaveAttribute('aria-pressed', 'false');
    expect(screen.queryByRole('link', { name: /Inst\. 000888/ })).not.toBeInTheDocument();

    // Sumar un estado.
    await userEvent.click(boton(/^Ejecutado/));
    expect(await barraDe(/Inst\. 000888/)).toBeInTheDocument();
    expect(boton('Programados')).toHaveAttribute('aria-pressed', 'false');
    // Quitar otro.
    await userEvent.click(boton(/^Programado \d/));
    expect(screen.queryByRole('link', { name: /Inst\. 000777/ })).not.toBeInTheDocument();
    // «Todos» y de vuelta a «Programados».
    await userEvent.click(boton('Todos'));
    expect(within(grupo).getAllByRole('button', { pressed: true })).toHaveLength(7);
    await userEvent.click(boton('Programados'));
    expect(screen.queryByRole('link', { name: /Inst\. 000888/ })).not.toBeInTheDocument();
    expect(await barraDe(/Inst\. 000777/)).toBeInTheDocument();
  });

  it('REQ-089: filtra por el número o el nombre de la instalación, sin tildes', async () => {
    const otra = {
      ...AGENDA[0],
      id: 12,
      codigoActa: 'ACTA-CTL-00000012',
      instalacion: { id: 5, numero: '000999', razonSocial: 'Estación Río Azul S.A.C.' },
    };
    abrir(USUARIO_DE_PRUEBA, [AGENDA[0], otra]);

    await barraDe(/Inst\. 000999/);
    const filtro = screen.getByRole('searchbox', { name: 'Filtrar por instalación' });
    await userEvent.type(filtro, 'rio azul');
    await waitFor(() =>
      expect(screen.queryByRole('link', { name: /Inst\. 000777/ })).not.toBeInTheDocument(),
    );
    expect(await barraDe(/Inst\. 000999/)).toBeInTheDocument();

    await userEvent.clear(filtro);
    await userEvent.type(filtro, '0007');
    expect(await barraDe(/Inst\. 000777/)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Inst\. 000999/ })).not.toBeInTheDocument();

    // Sin coincidencias lo dice.
    await userEvent.clear(filtro);
    await userEvent.type(filtro, 'no existe');
    expect(await screen.findByText(/Ninguna instalación coincide/)).toBeInTheDocument();
  });

  it('REQ-089: dibuja el rango completo del servicio y los días que lleva vencido', async () => {
    const lunes = diaSemana(0);
    // Rango de lunes a viernes; trabaja el martes. Otro servicio venció antes de esta semana.
    const martes = { ...AGENDA[0], fechaProgramada: `${diaSemana(1)}T00:00:00.000Z` };
    abrir(USUARIO_DE_PRUEBA, [martes], BASES, undefined, [
      seguimientoDe(
        { diasProgramados: [diaSemana(1)] },
        { desde: lunes, hasta: diaSemana(4), plazo: diaSemana(4) },
      ),
      seguimientoDe(
        {
          id: 30,
          codigoActa: 'ACTA-CTL-00000030',
          instalacion: { id: 9, numero: '000555', razonSocial: 'Cliente Vencido S.A.' },
          diasProgramados: [sumar(lunes, -4)],
        },
        {
          desde: sumar(lunes, -5),
          hasta: sumar(lunes, -4),
          plazo: sumar(lunes, -4),
          vencidoDesde: sumar(lunes, -3),
          diasVencido: 9,
        },
      ),
    ]);

    // El rango, aunque solo se trabaje un día.
    const barra = await barraDe(/Inst\. 000777/);
    const item = barra.parentElement!.parentElement!;
    const rango = item.querySelector('[data-rango]') as HTMLElement;
    expect(rango).toHaveTextContent(/^Rango del servicio: del .* al .*\./);
    expect(rango.style.gridColumn).toBe('1 / 6');
    // REQ-091: el primer día del rango dice «Inicio» y el último, «Fin».
    expect(rango.querySelector('[data-rotulo="inicio"]')).toHaveTextContent('Inicio');
    expect(rango.querySelector('[data-rotulo="fin"]')).toHaveTextContent('Fin');
    expect(item.querySelector('[data-vencido]')).toBeNull();

    // El vencido no tiene días en la semana: sale su resumen y el rayado hasta hoy.
    const vencido = await barraDe(/Inst\. 000555/);
    expect(vencido).toHaveTextContent('Vencido · 9 d');
    const rayado = vencido.parentElement!.parentElement!.querySelector('[data-vencido]');
    expect(rayado).toHaveTextContent(/Vencido hace 9 días: debía culminar el/);
    const columnaDeHoy = diasDeLaSemana().indexOf(HOY) + 2;
    expect((rayado as HTMLElement).style.gridColumn).toBe(`1 / ${columnaDeHoy}`);
  });

  it('REQ-089: un pendiente sin cuadrilla va en «Sin programar», en su fecha límite', async () => {
    abrir(USUARIO_DE_PRUEBA, [], BASES, undefined, [
      seguimientoDe(
        {
          id: 40,
          estado: 'PENDIENTE',
          codigoActa: 'ACTA-CTL-00000040',
          cuadrillaId: null,
          cuadrilla: null,
          vehiculo: null,
          diasProgramados: [],
          fechaLimite: `${HOY}T00:00:00.000Z`,
          instalacion: { id: 8, numero: '000444', razonSocial: 'Cliente Pendiente S.A.' },
        },
        { conPlan: false, motivoPlazo: 'FECHA_LIMITE' },
      ),
    ]);

    await screen.findByRole('button', { name: /CTL-01/ });
    // Con el filtro inicial no se ve; el botón de su estado dice que hay uno.
    expect(screen.queryByText('Sin programar')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /^Pendiente/ }));

    const barra = await barraDe(/Inst\. 000444/);
    expect(barra).toHaveTextContent('Pendiente');
    expect(barra).toHaveTextContent(/Límite \d{2}\/\d{2}/);
    expect(barra.closest('tr')).toHaveTextContent('Sin programar');
    // Su panel dice que no tiene vehículo.
    await userEvent.click(
      screen.getByRole('button', { name: 'Información del servicio ACTA-CTL-00000040' }),
    );
    expect(await screen.findByRole('dialog')).toHaveTextContent('Sin vehículo asignado');
  });

  it('REQ-089: «Todas las bases» consulta sin base y agrupa las cuadrillas por base', async () => {
    const cuadrillaSur = { ...CUADRILLAS[0], id: 30, codigo: 'CTS-01', nombre: 'Sur 1', baseId: 3 };
    const fetchSimulado = simularApi({
      'POST /auth/refresh': {
        status: 200,
        cuerpo: {
          accessToken: 'token',
          usuario: { ...USUARIO_DE_PRUEBA, rol: 'GERENCIA', bases: [] },
        },
      },
      'GET /bases': { status: 200, cuerpo: TRES_BASES },
      'GET /cuadrillas': { status: 200, cuerpo: [cuadrillaSur, ...CUADRILLAS] },
      'GET /programacion': { status: 200, cuerpo: AGENDA },
      'GET /programacion/seguimiento': { status: 200, cuerpo: [] },
      'GET /programacion/capacidad': { status: 200, cuerpo: capacidadSemanal() },
    });
    const router = crearRouter({
      history: createMemoryHistory({ initialEntries: ['/programacion'] }),
    });
    render(<App router={router} queryClient={crearQueryClient()} />);

    // Un encabezado por base, en el orden de las bases, con sus cuadrillas debajo.
    expect(await screen.findByRole('columnheader', { name: 'Base Lima' })).toBeInTheDocument();
    const filas = screen.getAllByRole('row').map((fila) => fila.textContent ?? '');
    const lima = filas.findIndex((texto) => texto === 'Base Lima');
    const sur = filas.findIndex((texto) => texto === 'Base Sur');
    expect(lima).toBeGreaterThan(0);
    expect(sur).toBeGreaterThan(lima);
    expect(filas[lima + 1]).toContain('CTL-01');
    expect(filas[sur + 1]).toContain('CTS-01');
    // Las consultas van sin base, también al arrancar: nada pide solo la primera.
    const sinBase = (ruta: string) =>
      fetchSimulado.mock.calls.some(([url]) => {
        const texto = String(url);
        return texto.startsWith(`/api${ruta}?`) && !texto.includes('baseId=');
      });
    expect(sinBase('/programacion')).toBe(true);
    expect(sinBase('/programacion/seguimiento')).toBe(true);
    expect(sinBase('/cuadrillas')).toBe(true);
    // La capacidad se ve por cada base y la descarga pregunta de cuál (REQ-143).
    expect(await screen.findAllByText(/Uso de la capacidad en la semana/)).toHaveLength(3);
    await userEvent.click(screen.getByRole('button', { name: 'Programación semanal (PDF)' }));
    expect((await screen.findAllByRole('menuitem')).map((opcion) => opcion.textContent)).toEqual([
      'Norte',
      'Lima',
      'Sur',
    ]);
  });

  it('REQ-089: si el seguimiento no carga, las barras se muestran igual', async () => {
    simularApi({
      'POST /auth/refresh': {
        status: 200,
        cuerpo: { accessToken: 'token', usuario: USUARIO_DE_PRUEBA },
      },
      'GET /bases': { status: 200, cuerpo: BASES },
      'GET /cuadrillas': { status: 200, cuerpo: CUADRILLAS },
      'GET /programacion': { status: 200, cuerpo: AGENDA },
      'GET /programacion/seguimiento': {
        status: 500,
        cuerpo: { statusCode: 500, message: 'Error interno (prueba)' },
      },
      'GET /programacion/capacidad': { status: 200, cuerpo: capacidadSemanal() },
    });
    const router = crearRouter({
      history: createMemoryHistory({ initialEntries: ['/programacion'] }),
    });
    render(<App router={router} queryClient={crearQueryClient()} />);

    expect(await barraDe(/Inst\. 000777/)).toBeInTheDocument();
    expect(await screen.findByText(/No se pudo cargar el seguimiento/)).toBeInTheDocument();
  });
});
