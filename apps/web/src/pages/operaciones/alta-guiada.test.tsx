import { createMemoryHistory } from '@tanstack/react-router';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { App } from '@/App';
import { crearQueryClient } from '@/lib/query';
import { crearRouter } from '@/router';
import { simularApi, USUARIO_DE_PRUEBA } from '@/test/api-simulada';

// Datos ficticios.
const BASES = [
  { id: 1, codigo: 'CTL', nombre: 'Lima' },
  { id: 2, codigo: 'CTN', nombre: 'Norte' },
];

const ACTIVIDADES = [
  { id: 1, codigo: 'PREVENTIVO', nombre: 'Mantenimiento preventivo', usaSerieTanque: false },
  { id: 2, codigo: 'CAMBIO_VALVULAS', nombre: 'Cambio de válvulas', usaSerieTanque: true },
  { id: 8, codigo: 'OTROS', nombre: 'Otros', usaSerieTanque: false },
].map((a) => ({ ...a, codigoServicioId: null, activoActaId: null }));

const tanque = (id: number, serie: string, capacidadGal: string) => ({
  id,
  instalacionId: 3,
  serie,
  capacidadGal,
  tipoId: null,
  anioFabricacion: null,
  activo: true,
  tipo: null,
});

const INSTALACION = {
  id: 3,
  numero: '60000001',
  razonSocial: 'Cliente Ficticio S.A.',
  tipoId: null,
  baseId: 1,
  direccion: null,
  distrito: null,
  provincia: null,
  departamento: null,
  ubigeo: null,
  latitud: null,
  longitud: null,
  enlaceMapa: null,
  zonaMovilizacion: null,
  contactoNombre: null,
  contactoTelefono: null,
  observaciones: null,
  activo: true,
  tipo: null,
  base: BASES[0],
  tanques: [tanque(11, 'T1000001', '500.00')],
};

const ACTA_PREVENTIVO = '60000001MPVINTCTL00000001';
const ACTA_VALVULAS = 'T1000001CVLTNQCTL00000002';

const ACTAS_SIN_FICHA = [
  {
    actividad: ACTIVIDADES[0],
    actas: [
      {
        servicioId: 101,
        codigoActa: ACTA_PREVENTIVO,
        estado: 'PENDIENTE',
        // Solgas la asignó sin fecha límite (REQ-054).
        fechaLimite: null,
        base: BASES[0],
        baseSugerida: BASES[0],
        identificador: '60000001',
        tanque: null,
        tanqueSugerido: false,
      },
    ],
  },
  {
    actividad: ACTIVIDADES[1],
    actas: [
      {
        servicioId: 102,
        codigoActa: ACTA_VALVULAS,
        estado: 'PENDIENTE',
        fechaLimite: '2026-12-20T00:00:00.000Z',
        base: BASES[0],
        baseSugerida: BASES[0],
        identificador: 'T1000001',
        tanque: { id: 11, serie: 'T1000001', capacidadGal: '500.00' },
        tanqueSugerido: true,
      },
    ],
  },
];

const AYUDA_MEMORIA = {
  grupos: [{ capacidadGal: '500.00', tanques: 1 }],
  partidas: [
    {
      partidaId: 201,
      codigo: 'P-01',
      descripcion: 'Pintado de tanque ficticio',
      unidad: 'UND',
      obligatoria: true,
      cantidadPropuesta: '1.0000',
      tarifaVigente: { monto: '10.0000', moneda: 'USD' },
    },
    {
      partidaId: 202,
      codigo: 'P-02',
      descripcion: 'Cambio de empaquetadura ficticio',
      unidad: 'UND',
      obligatoria: false,
      cantidadPropuesta: '2.0000',
      tarifaVigente: null,
    },
  ],
};

function abrir(rutas: Parameters<typeof simularApi>[0] = {}) {
  const simulacion = simularApi({
    'POST /auth/refresh': {
      status: 200,
      cuerpo: { accessToken: 'token', usuario: USUARIO_DE_PRUEBA },
    },
    'GET /bases': { status: 200, cuerpo: BASES },
    'GET /actividades': { status: 200, cuerpo: ACTIVIDADES },
    'GET /catalogos/TIPO_INSTALACION': { status: 200, cuerpo: [] },
    'GET /catalogos/TIPO_TANQUE': { status: 200, cuerpo: [] },
    'GET /instalaciones': {
      status: 200,
      cuerpo: {
        total: 1,
        pagina: 1,
        porPagina: 20,
        datos: [{ ...INSTALACION, tanquesActivos: 1 }],
      },
    },
    'GET /instalaciones/3': { status: 200, cuerpo: INSTALACION },
    'GET /operaciones/instalaciones/3/actas-sin-ficha': { status: 200, cuerpo: ACTAS_SIN_FICHA },
    // «Otros» (8) no tiene ayuda memoria.
    'GET /operaciones/ayuda-memoria': ({ consulta }) => ({
      status: 200,
      cuerpo: consulta.get('actividadId') === '8' ? { grupos: [], partidas: [] } : AYUDA_MEMORIA,
    }),
    ...rutas,
  });
  const router = crearRouter({
    history: createMemoryHistory({ initialEntries: ['/operaciones'] }),
  });
  render(<App router={router} queryClient={crearQueryClient()} />);
  return { simulacion, router };
}

async function elegirInstalacion(usuario: ReturnType<typeof userEvent.setup>) {
  await usuario.type(await screen.findByLabelText('N.° de instalación o razón social'), 'Ficticio');
  await usuario.click(screen.getByRole('button', { name: 'Buscar' }));
  await usuario.click(await screen.findByRole('radio', { name: /60000001/ }));
  expect(await screen.findByText(/Instalación elegida:/)).toBeInTheDocument();
  await usuario.click(screen.getByRole('button', { name: /Siguiente/ }));
}

async function siguiente(usuario: ReturnType<typeof userEvent.setup>) {
  await usuario.click(screen.getByRole('button', { name: /Siguiente/ }));
}

describe('Operaciones: alta guiada', () => {
  it('no avanza sin instalación', async () => {
    const usuario = userEvent.setup();
    abrir();
    expect(
      await screen.findByRole('heading', { name: 'Paso 1 de 5: Instalación' }),
    ).toBeInTheDocument();
    await siguiente(usuario);
    expect(await screen.findByRole('alert')).toHaveTextContent('Busca y elige la instalación');
  });

  it('arma varias fichas con las actas importadas y las actividades secundarias marcadas', async () => {
    const usuario = userEvent.setup();
    let cuerpo: unknown;
    const { router } = abrir({
      'POST /operaciones/fichas': (peticion) => {
        cuerpo = peticion.cuerpo;
        return {
          status: 201,
          cuerpo: [
            { servicioId: 101, versionId: 501, codigoActa: ACTA_PREVENTIVO },
            { servicioId: 102, versionId: 502, codigoActa: ACTA_VALVULAS },
          ],
        };
      },
    });
    await elegirInstalacion(usuario);

    // Paso 2: actividades principales con el conteo de actas sin ficha.
    await usuario.click(
      await screen.findByRole('checkbox', { name: /Mantenimiento preventivo \(1 por registrar\)/ }),
    );
    await usuario.click(screen.getByRole('checkbox', { name: /Cambio de válvulas/ }));
    await siguiente(usuario);

    // Paso 3: sin elegir actas no se avanza.
    expect(await screen.findByRole('heading', { name: /Paso 3 de 5/ })).toBeInTheDocument();
    await siguiente(usuario);
    expect((await screen.findAllByRole('alert'))[0]).toHaveTextContent(
      'Elige al menos un acta de Mantenimiento preventivo',
    );
    await usuario.click(screen.getByRole('checkbox', { name: new RegExp(ACTA_PREVENTIVO) }));
    await usuario.click(screen.getByRole('checkbox', { name: new RegExp(ACTA_VALVULAS) }));
    // El acta sin fecha límite lleva la marca de REQ-054.
    const filaPreventivo = screen
      .getByRole('checkbox', { name: new RegExp(ACTA_PREVENTIVO) })
      .closest('li')!;
    expect(within(filaPreventivo).getByText('Sin fecha límite')).toBeInTheDocument();
    // El tanque del acta de válvulas se leyó de la serie.
    expect(screen.getByText(/T1000001 \(500 gal\) · leído del acta/)).toBeInTheDocument();
    await siguiente(usuario);

    // Paso 4: ayuda memoria por acta; lo obligatorio viene marcado.
    expect(await screen.findByRole('heading', { name: /Paso 4 de 5/ })).toBeInTheDocument();
    const seccionPreventivo = (
      await screen.findByRole('heading', { name: new RegExp(ACTA_PREVENTIVO) })
    ).closest('section')!;
    const pintado = await within(seccionPreventivo).findByRole('checkbox', { name: /Pintado/ });
    expect(pintado).toBeChecked();
    const empaquetadura = within(seccionPreventivo).getByRole('checkbox', {
      name: /empaquetadura/,
    });
    expect(empaquetadura).not.toBeChecked();
    await usuario.click(empaquetadura);
    const cantidad = within(seccionPreventivo).getAllByLabelText('Cantidad')[1]!;
    expect(cantidad).toHaveValue('2');
    await usuario.clear(cantidad);
    await usuario.type(cantidad, '3');
    await siguiente(usuario);

    // Paso 5: resumen y alta.
    expect(await screen.findByRole('heading', { name: /Paso 5 de 5/ })).toBeInTheDocument();
    await usuario.click(screen.getByRole('button', { name: 'Crear 2 fichas' }));

    await waitFor(() =>
      expect(router.state.location.pathname).toBe('/servicios/101/prevalorizacion'),
    );
    expect(cuerpo).toEqual({
      instalacionId: 3,
      fichas: [
        {
          servicioId: 101,
          partidas: [
            { partidaId: 201, cantidad: '1' },
            { partidaId: 202, cantidad: '3' },
          ],
        },
        { servicioId: 102, tanqueId: 11, partidas: [{ partidaId: 201, cantidad: '1' }] },
      ],
    });
    // Enlace a la otra ficha creada.
    expect(
      await screen.findByRole('button', { name: `Ficha del acta ${ACTA_VALVULAS}` }),
    ).toBeInTheDocument();
  });

  it('agrega actas a mano, registra el tanque que falta y avisa que «Otros» no tiene ayuda memoria', async () => {
    const usuario = userEvent.setup();
    let instalacion = INSTALACION;
    let cuerpo: unknown;
    abrir({
      'GET /instalaciones/3': () => ({ status: 200, cuerpo: instalacion }),
      'POST /instalaciones/3/tanques': (peticion) => {
        expect(peticion.cuerpo).toMatchObject({ serie: 'T9999999', capacidadGal: '1000' });
        const nuevo = tanque(12, 'T9999999', '1000.00');
        instalacion = { ...INSTALACION, tanques: [...INSTALACION.tanques, nuevo] };
        return { status: 201, cuerpo: nuevo };
      },
      'POST /operaciones/fichas': (peticion) => {
        cuerpo = peticion.cuerpo;
        return {
          status: 201,
          cuerpo: [
            { servicioId: 301, versionId: 601, codigoActa: 'T9999999CVLTNQCTN00000010' },
            { servicioId: 302, versionId: 602, codigoActa: '60000001OTSINTCTL00000009' },
          ],
        };
      },
    });
    await elegirInstalacion(usuario);
    await usuario.click(await screen.findByRole('checkbox', { name: /Cambio de válvulas/ }));
    await usuario.click(screen.getByRole('checkbox', { name: /^Otros/ }));
    await siguiente(usuario);

    // Acta de válvulas con una serie que no está en la instalación.
    const valvulas = (await screen.findByRole('heading', { name: 'Cambio de válvulas' })).closest(
      'section',
    )!;
    // Hay actas importadas: el formulario «a mano» se abre a pedido.
    await usuario.click(
      within(valvulas).getByRole('button', { name: 'Agregar un código de acta a mano' }),
    );
    await usuario.type(
      within(valvulas).getByLabelText('Código de acta de Solgas'),
      't9999999cvltnqctn00000010',
    );
    fireEvent.change(within(valvulas).getByLabelText('Fecha límite'), {
      target: { value: '2027-01-31' },
    });
    expect(
      within(valvulas).getByText(/La serie T9999999 del acta no está registrada/),
    ).toBeInTheDocument();
    await usuario.click(within(valvulas).getByRole('button', { name: 'Agregar acta' }));
    expect(within(valvulas).getByRole('alert')).toHaveTextContent('Registra el tanque T9999999');

    await usuario.click(
      within(valvulas).getByRole('button', { name: 'Registrar tanque T9999999' }),
    );
    const dialogo = await screen.findByRole('dialog', { name: 'Agregar tanque' });
    expect(within(dialogo).getByLabelText('Serie')).toHaveValue('T9999999');
    await usuario.type(within(dialogo).getByLabelText('Capacidad (gal)'), '1000');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Agregar' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await usuario.click(within(valvulas).getByRole('button', { name: 'Agregar acta' }));
    expect(
      within(valvulas).getByRole('list', { name: /Actas agregadas a mano/ }),
    ).toHaveTextContent('T9999999CVLTNQCTN00000010');

    // Acta de «Otros», sin tanque.
    const otros = screen.getByRole('heading', { name: 'Otros' }).closest('section')!;
    await usuario.type(
      within(otros).getByLabelText('Código de acta de Solgas'),
      '60000001OTSINTCTL00000009',
    );
    // La fecha límite es opcional (REQ-054): esta acta va sin ella.
    expect(
      within(otros).getByText('Opcional. Complétala cuando Solgas la confirme.'),
    ).toBeInTheDocument();
    await usuario.click(within(otros).getByRole('button', { name: 'Agregar acta' }));
    await siguiente(usuario);

    // Paso 4: «Otros» no tiene actividades secundarias predeterminadas.
    expect(
      await screen.findByText(/no tiene actividades secundarias predeterminadas/),
    ).toBeInTheDocument();
    expect(await screen.findByRole('checkbox', { name: /Pintado/ })).toBeChecked();
    await siguiente(usuario);
    await usuario.click(await screen.findByRole('button', { name: 'Crear 2 fichas' }));

    await waitFor(() => expect(cuerpo).toBeDefined());
    expect(cuerpo).toEqual({
      instalacionId: 3,
      fichas: [
        {
          codigoActa: 'T9999999CVLTNQCTN00000010',
          actividadId: 2,
          // La base se leyó del acta (CTN).
          baseId: 2,
          tanqueId: 12,
          fechaLimite: '2027-01-31',
          partidas: [{ partidaId: 201, cantidad: '1' }],
        },
        {
          codigoActa: '60000001OTSINTCTL00000009',
          actividadId: 8,
          baseId: 1,
          tanqueId: null,
          fechaLimite: null,
          partidas: [],
        },
      ],
    });
  });

  it('muestra el error de la API y no sale del asistente', async () => {
    const usuario = userEvent.setup();
    const { router } = abrir({
      'POST /operaciones/fichas': {
        status: 409,
        cuerpo: {
          statusCode: 409,
          message: `Acta ${ACTA_PREVENTIVO}: ya tiene ficha; ábrela desde la bolsa de servicios`,
        },
      },
    });
    await elegirInstalacion(usuario);
    await usuario.click(await screen.findByRole('checkbox', { name: /Mantenimiento preventivo/ }));
    await siguiente(usuario);
    await usuario.click(await screen.findByRole('checkbox', { name: new RegExp(ACTA_PREVENTIVO) }));
    await siguiente(usuario);
    await screen.findByRole('checkbox', { name: /Pintado/ });
    await siguiente(usuario);
    await usuario.click(await screen.findByRole('button', { name: 'Crear la ficha' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      `No se crearon las fichas. Acta ${ACTA_PREVENTIVO}: ya tiene ficha`,
    );
    expect(router.state.location.pathname).toBe('/operaciones');
    // Se puede volver atrás a corregir.
    await usuario.click(screen.getByRole('button', { name: /Atrás/ }));
    expect(await screen.findByRole('heading', { name: /Paso 4 de 5/ })).toBeInTheDocument();
  });

  it('solo aparece en el menú para los roles de operación', async () => {
    simularApi({
      'POST /auth/refresh': {
        status: 200,
        cuerpo: { accessToken: 'token', usuario: { ...USUARIO_DE_PRUEBA, rol: 'ALMACEN' } },
      },
    });
    const router = crearRouter({
      history: createMemoryHistory({ initialEntries: ['/operaciones'] }),
    });
    render(<App router={router} queryClient={crearQueryClient()} />);
    expect(
      await screen.findByRole('heading', { name: 'No tienes acceso a esta pantalla' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Alta de servicios' })).not.toBeInTheDocument();
  });
});
