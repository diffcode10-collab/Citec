import { createMemoryHistory } from '@tanstack/react-router';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { App } from '@/App';
import { crearQueryClient } from '@/lib/query';
import { crearRouter } from '@/router';
import { simularApi, USUARIO_DE_PRUEBA } from '@/test/api-simulada';

const SERVICIO = {
  id: 10,
  baseId: 1,
  codigoActa: 'ACTA-CTL-12345678',
  estado: 'PENDIENTE',
  fechaLimite: '2026-12-31T00:00:00.000Z',
  anuladoEn: null,
  instalacion: { id: 3, numero: '000777', razonSocial: 'Cliente Ficticio S.A.' },
  base: { id: 1, codigo: 'CTL', nombre: 'Base Central' },
  actividad: { id: 7, codigo: 'MANT', nombre: 'Mantenimiento' },
  tanque: null,
};

function versionBase(estado: string, numeroCotizacion: string | null) {
  return {
    id: 50,
    servicioId: 10,
    numero: 1,
    estado,
    numeroCotizacion,
    tipoCambio: '3.7500',
    fechaTipoCambio: '2026-03-01T00:00:00.000Z',
    factorRentabilidad: '1.3000',
    recargoPorcentaje: '0',
    igvPorcentaje: '18',
    ingresoUsd: '130.00',
    costoUsd: '100.00',
    margenUsd: '30.00',
    igvUsd: '23.40',
    totalUsd: '153.40',
    creadoEn: '2026-03-01T12:00:00.000Z',
    cerradoEn: estado === 'BORRADOR' ? null : '2026-03-02T12:00:00.000Z',
    lineas: [
      {
        id: 1,
        seccion: 'SUMINISTRO',
        origen: 'MANUAL',
        orden: 0,
        partidaId: null,
        materialId: null,
        perfilId: null,
        tipoOtroId: null,
        descripcion: 'Válvula de prueba',
        unidad: 'UND',
        cantidad: '2',
        moneda: 'USD',
        costoUnitario: '50',
        precioUnitario: '65',
        montoPropuesto: null,
        cobrable: true,
        aplicaRecargo: false,
        costoUsd: '100.00',
        ingresoUsd: '130.00',
      },
    ],
  };
}

function abrir(rutas: Parameters<typeof simularApi>[0], usuario: unknown = USUARIO_DE_PRUEBA) {
  const simulacion = simularApi({
    'POST /auth/refresh': { status: 200, cuerpo: { accessToken: 'token', usuario } },
    'GET /servicios/10': { status: 200, cuerpo: SERVICIO },
    'GET /partidas': { status: 200, cuerpo: [] },
    'GET /materiales': { status: 200, cuerpo: [] },
    // Ayuda memoria de la actividad: con al menos una partida se ofrece «Sugerir partidas».
    'GET /actividades/7/sugerencias': { status: 200, cuerpo: [{ id: 1, partidaId: 101 }] },
    'GET /valorizaciones/50/sugerencias': { status: 200, cuerpo: [] },
    // Kit de materiales (REQ-063): con al menos una fila se ofrece «Sugerir materiales».
    'GET /actividades/7/kit-materiales': { status: 200, cuerpo: [{ id: 1 }] },
    'GET /actividades/8/kit-materiales': { status: 200, cuerpo: [] },
    'GET /valorizaciones/50/sugerencias-materiales': { status: 200, cuerpo: [] },
    ...rutas,
  });
  const router = crearRouter({
    history: createMemoryHistory({ initialEntries: ['/servicios/10/prevalorizacion'] }),
  });
  render(<App router={router} queryClient={crearQueryClient()} />);
  return simulacion;
}

/** Versión de actualización (v2) con la línea de la v1 y una línea de adicional. */
function versionActualizacion(realizada = true) {
  const base = versionBase('EN_ACTUALIZACION', 'COT-CTL-2026-001');
  return {
    ...base,
    numero: 2,
    lineas: [
      {
        ...base.lineas[0],
        realizada,
        costoUsd: realizada ? '100.00' : '0.00',
        ingresoUsd: realizada ? '130.00' : '0.00',
      },
      {
        ...base.lineas[0],
        id: 2,
        seccion: 'OTRO',
        origen: 'ADICIONAL',
        descripcion: 'Adicional #4: Andamio ficticio',
        realizada: true,
      },
    ],
  };
}

function sugerencia(id: number, codigo: string, cantidadPropuesta: string) {
  return {
    id,
    partidaId: 100 + id,
    cantidadPropuesta,
    aceptada: null,
    cantidadAceptada: null,
    usuarioId: null,
    creadoEn: '2026-03-03T12:00:00.000Z',
    resueltoEn: null,
    partida: { codigo, descripcion: `Partida ficticia ${codigo}`, unidad: 'UND' },
  };
}

function sugerenciaMaterial(
  id: number,
  codigo: string,
  cantidadPropuesta: string,
  opciones: { facturable?: boolean; sinPrecio?: boolean } = {},
) {
  return {
    id,
    materialId: 200 + id,
    cantidadPropuesta,
    facturable: opciones.facturable ?? true,
    aceptada: null,
    cantidadAceptada: null,
    usuarioId: null,
    creadoEn: '2026-03-03T12:00:00.000Z',
    resueltoEn: null,
    sinPrecio: opciones.sinPrecio ?? false,
    material: { codigo, descripcion: `Material ficticio ${codigo}`, unidad: 'GLN' },
  };
}

describe('Ficha de prevalorización', () => {
  it('muestra el encabezado del servicio y la versión preliminar en solo lectura', async () => {
    abrir({
      'GET /servicios/10/valorizacion': {
        status: 200,
        cuerpo: versionBase('PRELIMINAR', 'COT-CTL-2026-001'),
      },
    });

    expect(
      await screen.findByRole('heading', { name: 'Prevalorización · Acta ACTA-CTL-12345678' }),
    ).toBeInTheDocument();
    expect(await screen.findByText('Válvula de prueba')).toBeInTheDocument();
    expect(screen.getAllByText(/COT-CTL-2026-001/).length).toBeGreaterThan(0);
    // En solo lectura no se puede agregar ni cerrar.
    expect(screen.queryByRole('button', { name: /Agregar línea/ })).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Cerrar como preliminar/ }),
    ).not.toBeInTheDocument();
  });

  it('ofrece iniciar la prevalorización cuando no hay versión', async () => {
    abrir({
      'GET /servicios/10/valorizacion': { status: 200, cuerpo: null },
    });

    expect(
      await screen.findByRole('button', { name: /Iniciar prevalorización/ }),
    ).toBeInTheDocument();
  });

  it('permite agregar líneas y cerrar cuando la versión es borrador', async () => {
    abrir({
      'GET /servicios/10/valorizacion': { status: 200, cuerpo: versionBase('BORRADOR', null) },
    });

    expect(await screen.findByText('Válvula de prueba')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /Agregar línea/ }).length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: /Cerrar como preliminar/ })).toBeInTheDocument();
    // Totales que llegan del servidor.
    expect(screen.getByText('USD 153.40')).toBeInTheDocument();
  });

  it('en una versión de actualización marca la línea como no realizada', async () => {
    let cuerpo: unknown;
    let realizada = true;
    const simulacion = abrir({
      'GET /servicios/10/valorizacion': () => ({
        status: 200,
        cuerpo: versionActualizacion(realizada),
      }),
      'POST /valorizaciones/50/lineas/1/realizada': ({ cuerpo: recibido }) => {
        cuerpo = recibido;
        realizada = false;
        return { status: 200, cuerpo: versionActualizacion(false) };
      },
    });
    const usuario = userEvent.setup();

    // Las líneas de adicional se marcan con su origen.
    expect(await screen.findByText('Adicional', { selector: '[data-origen]' })).toBeInTheDocument();
    const casilla = screen.getByRole('checkbox', { name: 'Realizada: Válvula de prueba' });
    expect(casilla).toBeChecked();
    await usuario.click(casilla);

    expect(await screen.findByText('Partida marcada como no realizada')).toBeInTheDocument();
    expect(cuerpo).toEqual({ realizada: false });
    expect(
      simulacion.mock.calls.some(([url]) =>
        String(url).endsWith('/valorizaciones/50/lineas/1/realizada'),
      ),
    ).toBe(true);
    // La no realizada se ve tachada.
    const fila = screen.getByText('Válvula de prueba').closest('tr');
    expect(fila).toHaveAttribute('data-realizada', 'no');
    expect(screen.getByText('Válvula de prueba')).toHaveClass('line-through');
  });

  it('sugerencias: aplicar envía solo las aceptadas con la cantidad editada', async () => {
    let cuerpo: { items: Record<string, unknown>[] } | undefined;
    const sugerencias = [
      sugerencia(1, 'P-001', '2'),
      sugerencia(2, 'P-002', '1'),
      sugerencia(3, 'P-003', '4'),
    ];
    abrir({
      'GET /servicios/10/valorizacion': { status: 200, cuerpo: versionActualizacion() },
      'POST /valorizaciones/50/sugerencias': { status: 200, cuerpo: sugerencias },
      'POST /valorizaciones/50/sugerencias/resolver': ({ cuerpo: recibido }) => {
        cuerpo = recibido as typeof cuerpo;
        return {
          status: 200,
          cuerpo: {
            version: versionActualizacion(),
            sugerencias: [
              { ...sugerencias[0], aceptada: true, cantidadAceptada: '3' },
              { ...sugerencias[1], aceptada: false },
              sugerencias[2],
            ],
          },
        };
      },
    });
    const usuario = userEvent.setup();

    await usuario.click(await screen.findByRole('button', { name: /Sugerir partidas/ }));
    const lista = within(await screen.findByRole('list', { name: 'Partidas sugeridas' }));
    const cantidad = lista.getByLabelText('Cantidad de P-001');
    expect(cantidad).toHaveValue('2');
    await usuario.clear(cantidad);
    await usuario.type(cantidad, '3');
    await usuario.click(
      within(lista.getByRole('group', { name: 'Decisión sobre P-001' })).getByRole('button', {
        name: 'Aceptar',
      }),
    );
    await usuario.click(
      within(lista.getByRole('group', { name: 'Decisión sobre P-002' })).getByRole('button', {
        name: 'Descartar',
      }),
    );
    await usuario.click(screen.getByRole('button', { name: 'Aplicar' }));

    expect(await screen.findByText('1 partida agregada')).toBeInTheDocument();
    const items = cuerpo?.items ?? [];
    // Solo P-001 entra como línea, con la cantidad corregida; P-003 (sin decidir) no se envía.
    expect(items.filter((item) => item.aceptada === true)).toEqual([
      { sugerenciaId: 1, aceptada: true, cantidad: '3' },
    ]);
    expect(items).toContainEqual({ sugerenciaId: 2, aceptada: false });
    expect(items.some((item) => item.sugerenciaId === 3)).toBe(false);
  });

  it('kit de materiales: propone en Suministros, marca lo no facturable y aplica lo decidido', async () => {
    let cuerpo: { items: Record<string, unknown>[] } | undefined;
    const sugerencias = [
      sugerenciaMaterial(1, 'MAT-001', '1.25', { facturable: false }),
      sugerenciaMaterial(2, 'MAT-002', '6'),
      sugerenciaMaterial(3, 'MAT-003', '2', { sinPrecio: true }),
    ];
    const simulacion = abrir({
      'GET /servicios/10/valorizacion': { status: 200, cuerpo: versionBase('BORRADOR', null) },
      'POST /valorizaciones/50/sugerencias-materiales': { status: 201, cuerpo: sugerencias },
      'POST /valorizaciones/50/sugerencias-materiales/resolver': ({ cuerpo: recibido }) => {
        cuerpo = recibido as typeof cuerpo;
        return {
          status: 201,
          cuerpo: {
            version: versionBase('BORRADOR', null),
            sugerencias: [
              { ...sugerencias[0], aceptada: true, cantidadAceptada: '1.5' },
              { ...sugerencias[1], aceptada: false },
              { ...sugerencias[2], aceptada: false },
            ],
          },
        };
      },
    });
    const usuario = userEvent.setup();

    const seccion = within(
      (await screen.findByRole('heading', { name: 'A. Suministros' })).closest('section')!,
    );
    await usuario.click(await seccion.findByRole('button', { name: /Sugerir materiales/ }));
    const lista = within(
      await seccion.findByRole('list', { name: 'Materiales del kit sugeridos' }),
    );
    expect(lista.getByText('Costo CITEC (no facturable)')).toBeInTheDocument();
    expect(lista.getAllByText('Facturable')).toHaveLength(2);
    // Sin precio vigente no se puede aceptar: solo descartar.
    expect(lista.getByText(/Sin precio vigente/)).toBeInTheDocument();
    const decisionSinPrecio = within(lista.getByRole('group', { name: 'Decisión sobre MAT-003' }));
    expect(decisionSinPrecio.getByRole('button', { name: 'Aceptar' })).toBeDisabled();

    const cantidad = lista.getByLabelText('Cantidad de MAT-001');
    expect(cantidad).toHaveValue('1.25');
    await usuario.clear(cantidad);
    await usuario.type(cantidad, '1.5');
    await usuario.click(
      within(lista.getByRole('group', { name: 'Decisión sobre MAT-001' })).getByRole('button', {
        name: 'Aceptar',
      }),
    );
    await usuario.click(
      within(lista.getByRole('group', { name: 'Decisión sobre MAT-002' })).getByRole('button', {
        name: 'Descartar',
      }),
    );
    await usuario.click(decisionSinPrecio.getByRole('button', { name: 'Descartar' }));
    await usuario.click(seccion.getByRole('button', { name: 'Aplicar' }));

    expect(await screen.findByText('1 material agregado')).toBeInTheDocument();
    expect(cuerpo?.items).toEqual([
      { sugerenciaId: 1, aceptada: true, cantidad: '1.5' },
      { sugerenciaId: 2, aceptada: false },
      { sugerenciaId: 3, aceptada: false },
    ]);
    expect(
      simulacion.mock.calls.some(([url]) =>
        String(url).endsWith('/valorizaciones/50/sugerencias-materiales/resolver'),
      ),
    ).toBe(true);
  });

  it('kit de materiales: sin kit en la actividad avisa que los suministros se agregan a mano', async () => {
    abrir({
      'GET /actividades/7/kit-materiales': { status: 200, cuerpo: [] },
      'GET /servicios/10/valorizacion': { status: 200, cuerpo: versionBase('BORRADOR', null) },
    });
    const seccion = within(
      (await screen.findByRole('heading', { name: 'A. Suministros' })).closest('section')!,
    );
    expect(await seccion.findByRole('status')).toHaveTextContent(
      'Esta actividad no tiene kit de materiales',
    );
    expect(seccion.queryByRole('button', { name: /Sugerir materiales/ })).not.toBeInTheDocument();
  });

  it('«Otros» (sin ayuda memoria): avisa que las líneas se agregan a mano y deja agregarlas', async () => {
    let cuerpo: Record<string, unknown> | undefined;
    abrir({
      'GET /servicios/10': {
        status: 200,
        cuerpo: { ...SERVICIO, actividad: { id: 8, codigo: 'OTROS', nombre: 'Otros' } },
      },
      'GET /actividades/8/sugerencias': { status: 200, cuerpo: [] },
      'GET /servicios/10/valorizacion': { status: 200, cuerpo: versionBase('BORRADOR', null) },
      'GET /partidas': {
        status: 200,
        cuerpo: [
          {
            id: 31,
            codigo: 'P-031',
            descripcion: 'Partida ficticia de otros',
            unidad: 'GLB',
            tarifaVigente: { monto: '40', moneda: 'USD' },
          },
        ],
      },
      'POST /valorizaciones/50/lineas': ({ cuerpo: recibido }) => {
        cuerpo = recibido as Record<string, unknown>;
        return { status: 201, cuerpo: versionBase('BORRADOR', null) };
      },
    });
    const usuario = userEvent.setup();

    const seccion = within(
      (await screen.findByRole('heading', { name: 'B.2 Actividades' })).closest('section')!,
    );
    expect(await seccion.findByRole('status')).toHaveTextContent(
      'Esta actividad principal no tiene actividades predeterminadas: agrégalas manualmente',
    );
    // No hay nada que sugerir: no se ofrece el botón.
    expect(seccion.queryByRole('button', { name: /Sugerir partidas/ })).not.toBeInTheDocument();

    await usuario.click(seccion.getByRole('button', { name: /Agregar línea/ }));
    const dialogo = within(await screen.findByRole('region', { name: /Agregar línea/ }));
    await usuario.click(dialogo.getByRole('checkbox', { name: /P-031/ }));
    const cantidad = dialogo.getByLabelText('Cantidad');
    await usuario.clear(cantidad);
    await usuario.type(cantidad, '2');
    await usuario.click(dialogo.getByRole('button', { name: 'Agregar línea' }));

    expect(await screen.findByText('Línea agregada')).toBeInTheDocument();
    expect(cuerpo).toMatchObject({ seccion: 'ACTIVIDAD_SECUNDARIA', partidaId: 31, cantidad: '2' });
  });

  it('muestra los montos de las líneas con 2 decimales y separador de miles', async () => {
    const base = versionBase('BORRADOR', null);
    const version = {
      ...base,
      lineas: base.lineas.map((linea) => ({
        ...linea,
        cantidad: '2.5000',
        costoUnitario: '51.9308',
        costoUsd: '1234.5678',
      })),
    };
    abrir({ 'GET /servicios/10/valorizacion': { status: 200, cuerpo: version } });

    const fila = (await screen.findByText('Válvula de prueba')).closest('tr')!;
    expect(within(fila).getByText('2.5')).toBeInTheDocument();
    expect(within(fila).getByText('USD 51.93')).toBeInTheDocument();
    expect(within(fila).getByText('1,234.57')).toBeInTheDocument();
    expect(within(fila).queryByText(/51\.9308/)).not.toBeInTheDocument();
  });

  it('mano de obra: el perfil propone unidad y costo, y se envía su perfilId', async () => {
    let cuerpo: Record<string, unknown> | undefined;
    abrir(
      {
        'GET /servicios/10/valorizacion': { status: 200, cuerpo: versionBase('BORRADOR', null) },
        'GET /perfiles-mano-obra': {
          status: 200,
          cuerpo: [
            {
              id: 7,
              codigo: 'TEC',
              nombre: 'Técnico ficticio',
              tipo: 'DIRECTA',
              unidad: 'H-H',
              costo: '25.5000',
              moneda: 'PEN',
              activo: true,
            },
          ],
        },
        'POST /valorizaciones/50/lineas': ({ cuerpo: recibido }) => {
          cuerpo = recibido as Record<string, unknown>;
          return { status: 201, cuerpo: versionBase('BORRADOR', null) };
        },
      },
      { ...USUARIO_DE_PRUEBA, rol: 'COORDINACION' },
    );
    const usuario = userEvent.setup();

    const seccion = (await screen.findByRole('heading', { name: 'B.1 Mano de obra' })).closest(
      'section',
    )!;
    await usuario.click(within(seccion).getByRole('button', { name: /Agregar línea/ }));
    const dialogo = within(await screen.findByRole('region', { name: /Agregar línea/ }));
    await usuario.click(dialogo.getByRole('checkbox', { name: /Técnico ficticio/ }));

    expect(dialogo.getByLabelText('Unidad')).toHaveValue('H-H');
    const costo = dialogo.getByLabelText('Costo unitario');
    expect(costo).toHaveValue('25.5000');
    // El costo propuesto es editable.
    await usuario.clear(costo);
    await usuario.type(costo, '30');
    await usuario.click(dialogo.getByRole('button', { name: 'Agregar línea' }));

    expect(await screen.findByText('Línea agregada')).toBeInTheDocument();
    expect(cuerpo).toMatchObject({
      seccion: 'MANO_OBRA',
      perfilId: 7,
      descripcion: 'Técnico ficticio',
      unidad: 'H-H',
      moneda: 'PEN',
      costoUnitario: '30',
    });
  });

  it('mano de obra: busca por texto y agrega varios perfiles a la vez, una línea por cada uno (REQ-071)', async () => {
    const cuerpos: Record<string, unknown>[] = [];
    const perfil = (id: number, nombre: string, costo: string) => ({
      id,
      codigo: `P${id}`,
      nombre,
      tipo: 'DIRECTA',
      unidad: 'H-H',
      costo,
      moneda: 'USD',
      activo: true,
    });
    abrir(
      {
        'GET /servicios/10/valorizacion': { status: 200, cuerpo: versionBase('BORRADOR', null) },
        'GET /perfiles-mano-obra': {
          status: 200,
          cuerpo: [
            perfil(1, 'Técnico ficticio', '10.0000'),
            perfil(2, 'Ayudante ficticio', '6.0000'),
            perfil(3, 'Prevencionista ficticio', '8.0000'),
          ],
        },
        'POST /valorizaciones/50/lineas': ({ cuerpo: recibido }) => {
          cuerpos.push(recibido as Record<string, unknown>);
          return { status: 201, cuerpo: versionBase('BORRADOR', null) };
        },
      },
      { ...USUARIO_DE_PRUEBA, rol: 'COORDINACION' },
    );
    const usuario = userEvent.setup();

    const seccion = (await screen.findByRole('heading', { name: 'B.1 Mano de obra' })).closest(
      'section',
    )!;
    await usuario.click(within(seccion).getByRole('button', { name: /Agregar línea/ }));
    const dialogo = within(await screen.findByRole('region', { name: /Agregar línea/ }));

    // Escribir filtra la lista (sin importar tildes ni mayúsculas).
    await usuario.type(dialogo.getByRole('searchbox'), 'AYUDANTE');
    expect(dialogo.queryByRole('checkbox', { name: /Técnico/ })).not.toBeInTheDocument();
    await usuario.click(dialogo.getByRole('checkbox', { name: /Ayudante/ }));
    await usuario.clear(dialogo.getByRole('searchbox'));
    await usuario.click(dialogo.getByRole('checkbox', { name: /Técnico/ }));

    expect(dialogo.getByText('2 seleccionados')).toBeInTheDocument();
    // Con varios se ocultan los campos propios de una sola línea.
    expect(dialogo.queryByLabelText('Costo unitario')).not.toBeInTheDocument();
    await usuario.click(dialogo.getByRole('button', { name: 'Agregar línea' }));

    expect(await screen.findByText('2 líneas agregadas')).toBeInTheDocument();
    expect(cuerpos).toHaveLength(2);
    expect(cuerpos.map((c) => c.perfilId).sort()).toEqual([1, 2]);
    expect(cuerpos[0]).toMatchObject({ seccion: 'MANO_OBRA', cantidad: '1', unidad: 'H-H' });
  });

  it('REQ-076: lo que aplica al tanque va primero como «Recomendado» y lo demás sigue disponible', async () => {
    const material = (id: number, codigo: string) => ({
      id,
      codigo,
      descripcion: `Material ficticio ${codigo}`,
      unidad: 'UND',
      precioVigente: { costo: '10.0000', moneda: 'USD' },
    });
    abrir({
      'GET /servicios/10/valorizacion': { status: 200, cuerpo: versionBase('BORRADOR', null) },
      'GET /materiales': { status: 200, cuerpo: [material(1, 'AAA'), material(2, 'BBB')] },
      'GET /servicios/10/recomendaciones-tanque': {
        status: 200,
        cuerpo: {
          tanque: { serie: 'T0000001', capacidadGal: '1000.00' },
          partidaIds: [],
          materialIds: [2],
        },
      },
    });
    const usuario = userEvent.setup();

    const seccion = (await screen.findByRole('heading', { name: 'A. Suministros' })).closest(
      'section',
    )!;
    await usuario.click(within(seccion).getByRole('button', { name: /Agregar línea/ }));
    const dialogo = within(await screen.findByRole('region', { name: /Agregar línea/ }));

    const opciones = await dialogo.findAllByRole('checkbox');
    // El recomendado (BBB) pasa adelante del que venía primero.
    expect(opciones[0]).toHaveAccessibleName(/BBB.*Recomendado/);
    expect(opciones[1]).toHaveAccessibleName(/AAA/);
    expect(opciones[1]).not.toHaveAccessibleName(/Recomendado/);
    expect(dialogo.getByText(/aplica al tanque T0000001 \(1000 gal\)/)).toBeInTheDocument();
    // No bloquea: el no recomendado se puede marcar.
    await usuario.click(opciones[1]!);
    expect(opciones[1]).toBeChecked();
    // Un analista no administra maestros: no se le ofrece crear materiales.
    expect(dialogo.queryByRole('button', { name: /Agregar nuevo material/ })).toBeNull();
  });

  it('REQ-075: crea un material desde la lista, lo guarda en el maestro y queda marcado', async () => {
    const materiales: Record<string, unknown>[] = [];
    let creado: Record<string, unknown> | undefined;
    abrir(
      {
        'GET /servicios/10/valorizacion': { status: 200, cuerpo: versionBase('BORRADOR', null) },
        'GET /materiales': () => ({ status: 200, cuerpo: materiales }),
        'POST /materiales': ({ cuerpo }) => {
          creado = cuerpo as Record<string, unknown>;
          const nuevo = {
            id: 31,
            codigo: 'NUEVO-01',
            descripcion: 'Empaque ficticio',
            unidad: 'UND',
            precioVigente: { costo: '12.5000', moneda: 'PEN' },
          };
          materiales.push(nuevo);
          return { status: 201, cuerpo: nuevo };
        },
      },
      { ...USUARIO_DE_PRUEBA, rol: 'COORDINACION' },
    );
    const usuario = userEvent.setup();

    const seccion = (await screen.findByRole('heading', { name: 'A. Suministros' })).closest(
      'section',
    )!;
    await usuario.click(within(seccion).getByRole('button', { name: /Agregar línea/ }));
    const dialogo = within(await screen.findByRole('region', { name: /Agregar línea/ }));
    await usuario.type(dialogo.getByRole('searchbox'), 'Empaque ficticio');
    await usuario.click(dialogo.getByRole('button', { name: /Agregar nuevo material/ }));

    const nuevo = within(await screen.findByRole('dialog', { name: 'Nuevo material' }));
    // Lo escrito en el buscador se propone como descripción.
    expect(nuevo.getByLabelText('Descripción')).toHaveValue('Empaque ficticio');
    await usuario.type(nuevo.getByLabelText('Código'), 'nuevo-01');
    await usuario.type(nuevo.getByLabelText('Costo vigente (opcional)'), '12.5');
    await usuario.click(nuevo.getByRole('button', { name: 'Crear material' }));

    expect(await screen.findByText('Material creado en el maestro')).toBeInTheDocument();
    expect(creado).toMatchObject({
      codigo: 'NUEVO-01',
      descripcion: 'Empaque ficticio',
      unidad: 'UND',
      precio: { costo: '12.5', moneda: 'PEN' },
    });
    // De vuelta en «Agregar línea»: el material nuevo está en la lista, marcado.
    const linea = within(await screen.findByRole('region', { name: /Agregar línea/ }));
    expect(await linea.findByRole('checkbox', { name: /NUEVO-01/ })).toBeChecked();
    expect(linea.getByLabelText('Unidad')).toHaveValue('UND');
  });

  it('REQ-090: crea una actividad desde B.2 y queda en el tarifario como no contractual', async () => {
    const partidas: Record<string, unknown>[] = [];
    let creada: Record<string, unknown> | undefined;
    abrir(
      {
        'GET /servicios/10/valorizacion': { status: 200, cuerpo: versionBase('BORRADOR', null) },
        'GET /partidas': () => ({ status: 200, cuerpo: partidas }),
        'POST /partidas': ({ cuerpo }) => {
          creada = cuerpo as Record<string, unknown>;
          const nueva = {
            id: 41,
            codigo: 'SEC-NUEVA',
            descripcion: 'Pintado ficticio',
            unidad: 'UND',
            tarifaVigente: { monto: '25.0000', moneda: 'USD' },
          };
          partidas.push(nueva);
          return { status: 201, cuerpo: nueva };
        },
      },
      { ...USUARIO_DE_PRUEBA, rol: 'COORDINACION' },
    );
    const usuario = userEvent.setup();

    const seccion = (await screen.findByRole('heading', { name: 'B.2 Actividades' })).closest(
      'section',
    )!;
    await usuario.click(within(seccion).getByRole('button', { name: /Agregar línea/ }));
    const dialogo = within(await screen.findByRole('region', { name: /Agregar línea/ }));
    await usuario.type(dialogo.getByRole('searchbox'), 'Pintado ficticio');
    await usuario.click(dialogo.getByRole('button', { name: /Agregar nueva actividad/ }));

    const nueva = within(await screen.findByRole('dialog', { name: 'Nueva actividad' }));
    expect(nueva.getByLabelText('Descripción')).toHaveValue('Pintado ficticio');
    await usuario.type(nueva.getByLabelText('Código'), 'sec-nueva');
    // Sin tarifa no se crea: el precio de B.2 sale del tarifario.
    await usuario.click(nueva.getByRole('button', { name: 'Crear actividad' }));
    expect(await nueva.findByText('Indica la tarifa')).toBeInTheDocument();
    await usuario.type(nueva.getByLabelText('Tarifa (precio al cliente)'), '25');
    await usuario.click(nueva.getByRole('button', { name: 'Crear actividad' }));

    expect(await screen.findByText('Actividad creada en el tarifario')).toBeInTheDocument();
    expect(creada).toMatchObject({
      codigo: 'SEC-NUEVA',
      descripcion: 'Pintado ficticio',
      unidad: 'UND',
      contractual: false,
      tarifa: { monto: '25', moneda: 'USD' },
    });
    const linea = within(await screen.findByRole('region', { name: /Agregar línea/ }));
    expect(await linea.findByRole('checkbox', { name: /SEC-NUEVA/ })).toBeChecked();
  });

  it('REQ-090: la vista previa deja editar solo las firmas y continúa al cierre', async () => {
    const crearUrl = vi.fn(() => 'blob:documento-ficticio');
    vi.stubGlobal(
      'URL',
      Object.assign(URL, { createObjectURL: crearUrl, revokeObjectURL: vi.fn() }),
    );
    let firmas: Record<string, unknown> | undefined;
    abrir({
      'GET /servicios/10/valorizacion': { status: 200, cuerpo: versionBase('BORRADOR', null) },
      'GET /valorizaciones/50/pdf': { status: 200, cuerpo: 'PDF' },
      'GET /valorizaciones/50/firmas': {
        status: 200,
        cuerpo: {
          elaborado: { nombre: 'Elabora Ficticio', cargo: 'Analista' },
          revisado: { nombre: null, cargo: 'Ingeniero del cliente' },
        },
      },
      'POST /valorizaciones/50/firmas': ({ cuerpo }) => {
        firmas = cuerpo as Record<string, unknown>;
        return {
          status: 201,
          cuerpo: {
            elaborado: { nombre: 'Elabora Ficticio', cargo: 'Analista' },
            revisado: { nombre: 'Revisa Ficticio', cargo: 'Ingeniero del cliente' },
          },
        };
      },
    });
    const usuario = userEvent.setup();

    await usuario.click(await screen.findByRole('button', { name: 'Vista previa' }));
    const dialogo = within(
      await screen.findByRole('dialog', { name: 'Vista previa del documento' }),
    );
    expect(await dialogo.findByTitle('Documento de la prevalorización')).toHaveAttribute(
      'src',
      'blob:documento-ficticio',
    );
    const revisado = within(dialogo.getByRole('group', { name: 'Revisado por' }));
    await vi.waitFor(() =>
      expect(revisado.getByLabelText('Cargo')).toHaveValue('Ingeniero del cliente'),
    );
    const guardar = dialogo.getByRole('button', { name: 'Guardar firmas y actualizar' });
    expect(guardar).toBeDisabled();
    await usuario.type(revisado.getByLabelText('Nombre'), 'Revisa Ficticio');
    await usuario.click(guardar);
    await vi.waitFor(() =>
      expect(firmas).toMatchObject({
        elaboradoNombre: 'Elabora Ficticio',
        revisadoNombre: 'Revisa Ficticio',
      }),
    );
    // El documento se vuelve a generar con las firmas nuevas.
    await vi.waitFor(() => expect(crearUrl).toHaveBeenCalledTimes(2));

    await usuario.click(dialogo.getByRole('button', { name: 'Cerrar como preliminar' }));
    expect(
      await screen.findByRole('alertdialog', { name: 'Cerrar como preliminar' }),
    ).toBeInTheDocument();
    vi.unstubAllGlobals();
  });

  it('REQ-077: B.3 muestra los adicionales usados en la actividad y elegir uno llena descripción y unidad', async () => {
    let cuerpo: Record<string, unknown> | undefined;
    abrir({
      'GET /servicios/10/valorizacion': { status: 200, cuerpo: versionBase('BORRADOR', null) },
      'GET /servicios/10/historial-otros': {
        status: 200,
        cuerpo: [
          {
            descripcion: 'Andamio ficticio',
            unidad: 'DIA',
            veces: 3,
            ultimoCosto: '120',
            moneda: 'PEN',
          },
          {
            descripcion: 'Obra civil ficticia',
            unidad: null,
            veces: 1,
            ultimoCosto: '80',
            moneda: 'USD',
          },
        ],
      },
      'POST /valorizaciones/50/lineas': ({ cuerpo: recibido }) => {
        cuerpo = recibido as Record<string, unknown>;
        return { status: 201, cuerpo: versionBase('BORRADOR', null) };
      },
    });
    const usuario = userEvent.setup();

    const seccion = (
      await screen.findByRole('heading', { name: 'B.3 Facilidades y otras actividades' })
    ).closest('section')!;
    await usuario.click(within(seccion).getByRole('button', { name: /Agregar línea/ }));
    const dialogo = within(await screen.findByRole('region', { name: /Agregar línea/ }));

    expect(
      await dialogo.findByRole('heading', { name: 'Usados en servicios de esta actividad' }),
    ).toBeInTheDocument();
    expect(dialogo.getByRole('button', { name: /Obra civil ficticia.*1 vez/ })).toBeInTheDocument();
    await usuario.click(dialogo.getByRole('button', { name: /Andamio ficticio.*3 veces/ }));

    expect(dialogo.getByLabelText('Descripción')).toHaveValue('Andamio ficticio');
    expect(dialogo.getByLabelText('Unidad')).toHaveValue('DIA');
    // El costo no se copia: se registra de nuevo.
    const costo = dialogo.getByLabelText('Costo unitario');
    expect(costo).toHaveValue('');
    await usuario.type(costo, '150');
    await usuario.click(dialogo.getByRole('button', { name: 'Agregar línea' }));

    expect(await screen.findByText('Línea agregada')).toBeInTheDocument();
    expect(cuerpo).toMatchObject({
      seccion: 'OTRO',
      descripcion: 'Andamio ficticio',
      unidad: 'DIA',
      costoUnitario: '150',
    });
  });

  it('REQ-147: contrata una grúa con la tarifa del contrato y muestra el margen', async () => {
    let enviado: unknown;
    const base = versionBase('BORRADOR', null);
    const linea = {
      ...base.lineas[0],
      id: 9,
      seccion: 'GRUA',
      descripcion: 'TR-900 · Servicio de grúa ficticio',
      tipoContratacion: 'GRUA',
      proveedor: 'Grúas Uno',
      detalle: 'Turno noche',
      cantidad: '1',
      costoUnitario: '375',
      monedaCosto: 'PEN',
      precioUnitario: '200',
      costoUsd: '100.00',
      ingresoUsd: '200.00',
    };
    abrir({
      'GET /servicios/10/valorizacion': () => ({
        status: 200,
        cuerpo: enviado ? { ...base, lineas: [...base.lineas, linea] } : base,
      }),
      'GET /servicios/10/historial-otros': { status: 200, cuerpo: [] },
      'GET /servicios/10/grua': () => ({
        status: 200,
        cuerpo: {
          pedida: enviado ? { descripciones: [linea.descripcion], detalle: linea.detalle } : null,
          contratacion: null,
        },
      }),
      'GET /partidas': {
        status: 200,
        cuerpo: [
          {
            id: 90,
            codigo: 'TR-900',
            descripcion: 'Servicio de grúa ficticio',
            unidad: 'DIA',
            tarifaVigente: { monto: '200', moneda: 'USD' },
          },
          { id: 91, codigo: 'PT-1', descripcion: 'Pintado', unidad: 'UND', tarifaVigente: null },
        ],
      },
      'POST /valorizaciones/50/lineas': ({ cuerpo }) => {
        enviado = cuerpo;
        return { status: 201, cuerpo: { ...base, lineas: [...base.lineas, linea] } };
      },
    });
    const usuario = userEvent.setup();
    await usuario.click(await screen.findByRole('button', { name: 'Contratar servicio' }));
    const dialogo = within(await screen.findByRole('region', { name: 'Contratar servicio' }));
    expect(dialogo.getByRole('radio', { name: /Alquiler de grúa/ })).toBeChecked();

    // Solo se ofrecen las partidas de grúa.
    await usuario.click(await dialogo.findByRole('combobox', { name: 'Partida del tarifario' }));
    expect(screen.queryByRole('option', { name: /Pintado/ })).not.toBeInTheDocument();
    await usuario.click(screen.getByRole('option', { name: /TR-900/ }));
    const resumen = dialogo.getByRole('status');
    expect(resumen).toHaveTextContent('Por negociar');
    await usuario.type(dialogo.getByLabelText('Costo del proveedor'), '375');
    expect(resumen.textContent).toMatch(/Margen.*100\.00.*\(50 %\)/);
    await usuario.type(dialogo.getByLabelText('Proveedor (opcional)'), 'Grúas Uno');
    await usuario.type(dialogo.getByLabelText('Descripción adicional (opcional)'), 'Turno noche');
    await usuario.click(dialogo.getByRole('button', { name: 'Agregar' }));

    await vi.waitFor(() =>
      expect(enviado).toMatchObject({
        seccion: 'GRUA',
        tipoContratacion: 'GRUA',
        partidaId: 90,
        descripcion: 'TR-900 · Servicio de grúa ficticio',
        detalle: 'Turno noche',
        proveedor: 'Grúas Uno',
        costoUnitario: '375',
        monedaCosto: 'PEN',
        precioUnitario: '200',
        moneda: 'USD',
      }),
    );
    const tabla = within(await screen.findByRole('table', { name: /B\.3/ }));
    const fila = tabla.getByText('TR-900 · Servicio de grúa ficticio').closest('tr')!;
    expect(fila).toHaveTextContent('Alquiler de grúa · Grúas Uno · Turno noche');
    expect(fila).toHaveTextContent('PEN 375.00');
    expect(fila).toHaveTextContent('50 %');
    // Al pedirla, en el mismo bloque se puede dejar como contratada.
    expect(await screen.findByText('Grúa por contratar')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Marcar como contratada' })).toBeInTheDocument();
  });

  it('REQ-147: otra empresa exige el costo de CITEC', async () => {
    abrir({
      'GET /servicios/10/valorizacion': { status: 200, cuerpo: versionBase('BORRADOR', null) },
    });
    const usuario = userEvent.setup();
    await usuario.click(await screen.findByRole('button', { name: 'Contratar servicio' }));
    const dialogo = within(await screen.findByRole('region', { name: 'Contratar servicio' }));
    await usuario.click(dialogo.getByRole('radio', { name: /otra empresa/ }));
    await usuario.type(dialogo.getByLabelText('Descripción'), 'Obra civil ficticia');
    await usuario.click(dialogo.getByRole('button', { name: 'Agregar' }));
    expect(await dialogo.findByText('Indica cuánto le cuesta a CITEC')).toBeInTheDocument();
  });

  it('descarga el PDF de la versión con el token en Authorization', async () => {
    let autorizacion: string | null = null;
    abrir({
      'GET /servicios/10/valorizacion': {
        status: 200,
        cuerpo: versionBase('PRELIMINAR', 'COT-CTL-2026-001'),
      },
      'GET /valorizaciones/50/pdf': ({ cabeceras }) => {
        autorizacion = cabeceras.get('Authorization');
        return { status: 200, cuerpo: 'pdf' };
      },
    });
    const crear = vi.fn(() => 'blob:ficticio');
    const revocar = vi.fn();
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: crear, revokeObjectURL: revocar }));
    const clic = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const usuario = userEvent.setup();

    await usuario.click(
      await screen.findByRole('button', { name: 'Descargar PDF de la versión 1' }),
    );

    await vi.waitFor(() => expect(clic).toHaveBeenCalled());
    expect(autorizacion).toBe('Bearer token');
    expect(crear).toHaveBeenCalled();
    clic.mockRestore();
  });
});
