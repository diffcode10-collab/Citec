import { createMemoryHistory } from '@tanstack/react-router';
import { render, screen, within } from '@testing-library/react';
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
  estado: 'EJECUTADO',
  fechaAsignacion: '2026-03-01T00:00:00.000Z',
  fechaLimite: '2099-12-31T00:00:00.000Z',
  requiereHomologacion: false,
  estadoHomologacion: null,
  reprogramaciones: 0,
  cuadrillaId: null,
  fechaProgramada: null,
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
  creadoEn: '2026-03-01T15:00:00.000Z',
  actualizadoEn: '2026-03-05T15:00:00.000Z',
  tanque: null,
  codigoServicio: null,
  activoActa: null,
  condicionHoraria: null,
  cuadrilla: null,
  historial: [],
};

const TOTALES_SIN_CAMBIO = { desde: '130.00', hasta: '130.00', diferencia: '0' };

const COORDINACION = { ...USUARIO_DE_PRUEBA, rol: 'COORDINACION' };

const V1 = {
  id: 50,
  numero: 1,
  estado: 'PRELIMINAR',
  ingresoUsd: '130.00',
  totalUsd: '153.40',
  comentario: null,
  creadoEn: '2026-03-01T12:00:00.000Z',
  cerradoEn: '2026-03-02T12:00:00.000Z',
  validadoEn: null,
  noEliminable: 'Las versiones posteriores se comparan con la preliminar',
};

/** Respuesta de `GET /servicios/10/valorizacion` con la versión 2 en el estado indicado. */
function valorizacion(
  estado: string,
  montos: Partial<Record<'montoFinal' | 'montoPresentado' | 'montoAprobado', string>> = {},
  diferencias: unknown[] = [],
) {
  const v2 = {
    id: 51,
    numero: 2,
    estado,
    ingresoUsd: '130.00',
    totalUsd: '153.40',
    comentario: null,
    creadoEn: '2026-03-03T12:00:00.000Z',
    cerradoEn: null,
    validadoEn: null,
  };
  return {
    ...v2,
    servicioId: 10,
    numeroCotizacion: 'COT-CTL-2026-001',
    tipoCambio: '3.7500',
    fechaTipoCambio: '2026-03-01T00:00:00.000Z',
    factorRentabilidad: '1.3000',
    recargoPorcentaje: '0',
    igvPorcentaje: '18',
    costoUsd: '100.00',
    margenUsd: '30.00',
    igvUsd: '23.40',
    validadoPor: null,
    lineas: [],
    servicio: {
      servicioId: 10,
      montoPreliminar: '130.00',
      montoFinal: montos.montoFinal ?? null,
      montoPresentado: montos.montoPresentado ?? null,
      montoAprobado: montos.montoAprobado ?? null,
      paraRevision: false,
      culminadoEn: '2026-03-03T10:00:00.000Z',
      valorizadoEn: '2026-03-03T15:00:00.000Z',
      fueraDePlazo: false,
    },
    diferencias,
    versiones: [V1, v2],
  };
}

/** `GET /servicios/10/control-solgas` (REQ-068): sin FINAL no hay acta ni datos de Solgas. */
function controlSolgas(datos: Record<string, unknown> = {}) {
  return {
    servicioId: 10,
    codigoActa: SERVICIO.codigoActa,
    anulado: false,
    valorizado: false,
    montoFinal: null,
    montoPresentado: null,
    montoAprobado: null,
    versionFinal: null,
    clasificacion: null,
    estado: null,
    control: null,
    ...datos,
  };
}

const CONTROL_CON_FINAL = controlSolgas({
  valorizado: true,
  montoFinal: '130.00',
  versionFinal: { id: 51, numero: 2, ingresoUsd: '130.00', validadoEn: '2026-03-04T15:00:00.000Z' },
  clasificacion: { codigo: 'AFI', nombre: 'AFI' },
  estado: 'CON_ORDEN_COMPRA',
  control: {
    fechaEnvio: '2026-03-10',
    numeroAfiGasto: 'AFI-DEMO-01',
    tipoTrabajo: null,
    solped: null,
    ordenCompra: 'OC-DEMO-1',
    hes: null,
    actualizadoEn: '2026-03-11T15:00:00.000Z',
  },
});

function abrir(rutas: Parameters<typeof simularApi>[0], usuario: unknown = USUARIO_DE_PRUEBA) {
  const simulacion = simularApi({
    'POST /auth/refresh': { status: 200, cuerpo: { accessToken: 'token', usuario } },
    'GET /servicios/10': { status: 200, cuerpo: SERVICIO },
    'GET /servicios/10/control-solgas': { status: 200, cuerpo: controlSolgas() },
    'GET /cuadrillas': { status: 200, cuerpo: [] },
    'GET /servicios/10/valorizacion/comparar': {
      status: 200,
      cuerpo: {
        desde: V1,
        hasta: V1,
        lineas: { agregadas: [], quitadas: [], cambiadas: [] },
        totales: Object.fromEntries(
          ['ingresoUsd', 'costoUsd', 'margenUsd', 'igvUsd', 'totalUsd'].map((c) => [
            c,
            TOTALES_SIN_CAMBIO,
          ]),
        ),
      },
    },
    'GET /catalogos/MOTIVO_DIFERENCIA': {
      status: 200,
      cuerpo: [{ id: 7, tipo: 'MOTIVO_DIFERENCIA', codigo: 'ALC', nombre: 'Cambio de alcance' }],
    },
    ...rutas,
  });
  const router = crearRouter({
    history: createMemoryHistory({ initialEntries: ['/servicios/10?pestana=valorizacion'] }),
  });
  render(<App router={router} queryClient={crearQueryClient()} />);
  return simulacion;
}

describe('Pestaña Valorización', () => {
  it('sin versiones (la API responde sin cuerpo) muestra el estado vacío y no un error', async () => {
    abrir({ 'GET /servicios/10/valorizacion': { status: 200 } });

    expect(
      await screen.findByText('Este servicio aún no tiene prevalorización'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('elimina la versión que sobra con motivo y dice por qué otra no se puede (REQ-142)', async () => {
    const cuerpos: unknown[] = [];
    abrir({
      'GET /servicios/10/valorizacion': { status: 200, cuerpo: valorizacion('EN_ACTUALIZACION') },
      'POST /valorizaciones/51/eliminar': ({ cuerpo }) => {
        cuerpos.push(cuerpo);
        return { status: 201, cuerpo: { id: 51, eliminada: true } };
      },
    });
    await userEvent.click(await screen.findByRole('button', { name: 'Eliminar la versión 1' }));
    expect(await screen.findByText('La versión 1 no se puede eliminar')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Eliminar la versión 2' }));
    const dialogo = within(await screen.findByRole('dialog', { name: 'Eliminar la versión 2' }));
    await userEvent.type(dialogo.getByLabelText('Motivo de la eliminación'), 'Está de más');
    await userEvent.click(dialogo.getByRole('button', { name: 'Eliminar versión' }));
    expect(await screen.findByText('Versión 2 eliminada')).toBeInTheDocument();
    expect(cuerpos).toEqual([{ motivo: 'Está de más' }]);
  });

  it('un analista no ve «Validar» ni «Observar» en una versión por validar', async () => {
    abrir({
      'GET /servicios/10/valorizacion': { status: 200, cuerpo: valorizacion('POR_VALIDAR') },
    });

    expect(
      await screen.findByText('La versión 2 espera la validación de Coordinación.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Validar/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Observar/ })).not.toBeInTheDocument();
  });

  it('Coordinación valida y, si la API exige el sustento de Δ1, pide motivo y comentario', async () => {
    const cuerpos: unknown[] = [];
    abrir(
      {
        'GET /servicios/10/valorizacion': { status: 200, cuerpo: valorizacion('POR_VALIDAR') },
        'POST /valorizaciones/51/validar': ({ cuerpo }) => {
          cuerpos.push(cuerpo);
          return cuerpos.length === 1
            ? {
                status: 400,
                cuerpo: {
                  statusCode: 400,
                  message:
                    'La diferencia Δ1 (final − preliminar) es de 5.00 USD: indica el motivo (motivoId) y un comentario',
                },
              }
            : { status: 200, cuerpo: valorizacion('FINAL') };
        },
      },
      COORDINACION,
    );
    const usuario = userEvent.setup();

    await usuario.click(await screen.findByRole('button', { name: 'Validar' }));
    const dialogo = within(await screen.findByRole('dialog', { name: 'Validar valorización' }));
    // Con Δ1 = 0 en pantalla no se pide motivo.
    expect(dialogo.queryByRole('combobox', { name: 'Motivo de la diferencia' })).toBeNull();
    await usuario.click(dialogo.getByRole('button', { name: 'Validar como FINAL' }));

    expect(await dialogo.findByRole('alert')).toHaveTextContent('indica el motivo');
    const motivo = await dialogo.findByRole('combobox', { name: 'Motivo de la diferencia' });
    expect(
      dialogo.getByText('Obligatorio: la diferencia no es cero (regla R5).'),
    ).toBeInTheDocument();

    // Sin motivo ni comentario no vuelve a llamar a la API.
    await usuario.click(dialogo.getByRole('button', { name: 'Validar como FINAL' }));
    expect(await dialogo.findByText('Elige el motivo de la diferencia')).toBeInTheDocument();
    expect(cuerpos).toHaveLength(1);

    await usuario.click(motivo);
    await usuario.click(await screen.findByRole('option', { name: 'Cambio de alcance' }));
    await usuario.type(dialogo.getByLabelText('Comentario'), 'Se agregó un andamio');
    await usuario.click(dialogo.getByRole('button', { name: 'Validar como FINAL' }));

    expect(await screen.findByText('Versión 2 validada como FINAL')).toBeInTheDocument();
    expect(cuerpos[1]).toEqual({ motivoId: 7, comentario: 'Se agregó un andamio' });
  });

  it('sin versión FINAL el monto presentado está deshabilitado', async () => {
    abrir({
      'GET /servicios/10/valorizacion': { status: 200, cuerpo: valorizacion('EN_ACTUALIZACION') },
    });

    const presentado = await screen.findByRole('button', { name: 'Registrar monto presentado' });
    expect(presentado).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Registrar monto aprobado' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Enviar a validación' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Nueva versión' })).not.toBeInTheDocument();
  });

  it('con FINAL registra el monto presentado y exige el sustento si Δ2 no es cero', async () => {
    let cuerpo: unknown;
    abrir({
      'GET /servicios/10/valorizacion': {
        status: 200,
        cuerpo: valorizacion('FINAL', { montoFinal: '130.00' }),
      },
      'POST /servicios/10/montos/presentado': ({ cuerpo: recibido }) => {
        cuerpo = recibido;
        return { status: 200, cuerpo: {} };
      },
    });
    const usuario = userEvent.setup();

    await usuario.click(await screen.findByRole('button', { name: 'Registrar monto presentado' }));
    const dialogo = within(
      await screen.findByRole('dialog', { name: 'Registrar monto presentado' }),
    );
    await usuario.type(dialogo.getByLabelText('Monto (USD sin IGV)'), '120');
    expect(dialogo.getByText('USD −10.00')).toBeInTheDocument();
    await usuario.click(dialogo.getByRole('combobox', { name: 'Motivo de la diferencia' }));
    await usuario.click(await screen.findByRole('option', { name: 'Cambio de alcance' }));
    await usuario.type(dialogo.getByLabelText('Comentario'), 'Descuento acordado');
    await usuario.click(dialogo.getByRole('button', { name: 'Registrar' }));

    expect(await screen.findByText('Monto presentado registrado')).toBeInTheDocument();
    expect(cuerpo).toEqual({ monto: '120', motivoId: 7, comentario: 'Descuento acordado' });
  });

  it('compara dos versiones y muestra las líneas cambiadas', async () => {
    const linea = {
      id: 1,
      seccion: 'SUMINISTRO',
      origen: 'PREVALORIZADA',
      descripcion: 'Válvula de prueba',
      unidad: 'UND',
      cantidad: '2',
      moneda: 'USD',
      costoUnitario: '50',
      precioUnitario: '65',
      cobrable: true,
      realizada: true,
      costoUsd: '100.00',
      ingresoUsd: '130.00',
    };
    abrir({
      'GET /servicios/10/valorizacion': {
        status: 200,
        cuerpo: valorizacion('FINAL', { montoFinal: '195.00' }),
      },
      'GET /servicios/10/valorizacion/comparar': {
        status: 200,
        cuerpo: {
          desde: { id: 50, numero: 1, estado: 'PRELIMINAR' },
          hasta: { id: 51, numero: 2, estado: 'FINAL' },
          lineas: {
            agregadas: [
              { ...linea, id: 9, seccion: 'OTRO', origen: 'ADICIONAL', descripcion: 'Andamio' },
            ],
            quitadas: [],
            cambiadas: [
              {
                seccion: 'SUMINISTRO',
                descripcion: 'Válvula de prueba',
                cambios: ['cantidad'],
                antes: linea,
                despues: { ...linea, id: 2, cantidad: '3', ingresoUsd: '195.00' },
                diferenciaIngresoUsd: '65',
              },
            ],
          },
          totales: {
            ingresoUsd: { desde: '130.00', hasta: '195.00', diferencia: '65' },
            costoUsd: TOTALES_SIN_CAMBIO,
            margenUsd: TOTALES_SIN_CAMBIO,
            igvUsd: TOTALES_SIN_CAMBIO,
            totalUsd: TOTALES_SIN_CAMBIO,
          },
        },
      },
    });

    const cambiadas = within(await screen.findByRole('region', { name: 'Líneas cambiadas' }));
    expect(cambiadas.getByText('Válvula de prueba')).toBeInTheDocument();
    expect(cambiadas.getByText('Cantidad:')).toBeInTheDocument();
    expect(cambiadas.getByText('2')).toBeInTheDocument();
    expect(cambiadas.getByText('3')).toBeInTheDocument();
    expect(cambiadas.getByText('USD +65.00')).toBeInTheDocument();
    const agregadas = within(screen.getByRole('region', { name: 'Líneas agregadas' }));
    expect(agregadas.getByText('Andamio')).toBeInTheDocument();
    expect(screen.getByText('No se quitaron líneas.')).toBeInTheDocument();
  });

  it('marca las líneas del registro diario con su día (REQ-058)', async () => {
    const linea = (id: number, descripcion: string, extra: object) => ({
      id,
      seccion: 'MANO_OBRA',
      origen: 'REGISTRO_DIARIO',
      orden: id,
      partidaId: null,
      materialId: null,
      perfilId: 3,
      tipoOtroId: null,
      descripcion,
      unidad: 'H-H',
      cantidad: '8',
      moneda: 'USD',
      costoUnitario: '20',
      precioUnitario: '26',
      montoPropuesto: null,
      cobrable: true,
      aplicaRecargo: true,
      realizada: null,
      costoUsd: '160',
      ingresoUsd: '208',
      ...extra,
    });
    abrir({
      'GET /servicios/10/valorizacion': {
        status: 200,
        cuerpo: {
          ...valorizacion('EN_ACTUALIZACION'),
          lineas: [
            linea(1, 'Día 1 (20/11): Técnico', {
              gastoDiaId: 70,
              gastoDia: { id: 70, anuladoEn: null, dia: { id: 5, numero: 1, fecha: '2026-11-20' } },
            }),
            linea(2, 'Día 2 (21/11): Ayudante', {
              gastoDiaId: 71,
              realizada: false,
              costoUsd: '0',
              ingresoUsd: '0',
              gastoDia: {
                id: 71,
                anuladoEn: '2026-11-22T10:00:00.000Z',
                dia: { id: 6, numero: 2, fecha: '2026-11-21' },
              },
            }),
          ],
        },
      },
    });

    const lista = within(await screen.findByRole('list', { name: 'Líneas del registro diario' }));
    expect(lista.getByText('Registro diario · Día 1')).toBeInTheDocument();
    expect(lista.getByText('Registro diario · Día 2')).toBeInTheDocument();
    expect(lista.getByText('USD 208.00', { exact: false })).toBeInTheDocument();
    expect(lista.getByText('(no realizada)', { exact: false })).toBeInTheDocument();
  });
});

describe('Liquidación con Solgas (REQ-068)', () => {
  const conFinal = {
    'GET /servicios/10/valorizacion': {
      status: 200,
      cuerpo: valorizacion('FINAL', { montoFinal: '130.00' }),
    },
  };

  it('sin valorización FINAL no ofrece el acta ni los datos de Solgas', async () => {
    abrir({
      'GET /servicios/10/valorizacion': { status: 200, cuerpo: valorizacion('EN_ACTUALIZACION') },
    });

    const bloque = within(await screen.findByRole('region', { name: 'Liquidación con Solgas' }));
    expect(
      await bloque.findByText(/se habilitan cuando Coordinación valida la valorización FINAL/),
    ).toBeInTheDocument();
    expect(bloque.queryByRole('button', { name: /acta de liquidación/ })).toBeNull();
    expect(bloque.queryByRole('button', { name: /datos de Solgas/ })).toBeNull();
  });

  it('muestra el estado y los datos, y corrige la orden de compra con motivo', async () => {
    const cuerpos: unknown[] = [];
    abrir({
      ...conFinal,
      'GET /servicios/10/control-solgas': { status: 200, cuerpo: CONTROL_CON_FINAL },
      'PATCH /servicios/10/control-solgas': ({ cuerpo }) => {
        cuerpos.push(cuerpo);
        return { status: 200, cuerpo: CONTROL_CON_FINAL };
      },
    });
    const usuario = userEvent.setup();

    const region = await screen.findByRole('region', { name: /Liquidación con Solgas/ });
    const bloque = within(region);
    expect(await bloque.findByText('Con orden de compra')).toBeInTheDocument();
    expect(bloque.getByText('10/03/2026')).toBeInTheDocument();
    expect(bloque.getByText('N.° de AFI o gasto (AFI)')).toBeInTheDocument();
    expect(bloque.getByText('AFI-DEMO-01')).toBeInTheDocument();
    expect(bloque.getByText('OC-DEMO-1')).toBeInTheDocument();
    expect(bloque.getAllByText('Sin registrar')).toHaveLength(3);
    expect(bloque.getByText('El acta usa la versión FINAL 2.')).toBeInTheDocument();

    await usuario.click(bloque.getByRole('button', { name: 'Editar datos de Solgas' }));
    const dialogo = within(await screen.findByRole('dialog', { name: 'Datos de Solgas' }));
    // Agregar un dato nuevo no pide motivo; corregir uno registrado sí.
    await usuario.type(dialogo.getByLabelText('Hoja de entrada (HES)'), ' HES-9 ');
    expect(dialogo.queryByLabelText('Motivo de la corrección')).toBeNull();
    const oc = dialogo.getByLabelText('Orden de compra');
    await usuario.clear(oc);
    await usuario.type(oc, 'OC-DEMO-2');
    expect(
      dialogo.getByText(/corriges o quitas un dato ya registrado \(Orden de compra\)/),
    ).toBeInTheDocument();

    await usuario.click(dialogo.getByRole('button', { name: 'Guardar' }));
    expect(
      await dialogo.findByText('Escribe el motivo de la corrección (al menos 3 caracteres).'),
    ).toBeInTheDocument();
    expect(cuerpos).toHaveLength(0);

    await usuario.type(dialogo.getByLabelText('Motivo de la corrección'), 'Solgas reemitió la OC');
    await usuario.click(dialogo.getByRole('button', { name: 'Guardar' }));

    expect(await screen.findByText('Datos de Solgas guardados')).toBeInTheDocument();
    expect(cuerpos).toEqual([
      { ordenCompra: 'OC-DEMO-2', hes: 'HES-9', motivo: 'Solgas reemitió la OC' },
    ]);
  });

  it('muestra el error de la API sin cerrar el diálogo', async () => {
    abrir({
      ...conFinal,
      'GET /servicios/10/control-solgas': { status: 200, cuerpo: CONTROL_CON_FINAL },
      'PATCH /servicios/10/control-solgas': {
        status: 400,
        cuerpo: { statusCode: 400, message: 'La fecha de envío no puede ser posterior a hoy' },
      },
    });
    const usuario = userEvent.setup();

    await usuario.click(await screen.findByRole('button', { name: 'Editar datos de Solgas' }));
    const dialogo = within(await screen.findByRole('dialog', { name: 'Datos de Solgas' }));
    await usuario.type(dialogo.getByLabelText('Solped'), '1000');
    await usuario.click(dialogo.getByRole('button', { name: 'Guardar' }));

    expect(await dialogo.findByRole('alert')).toHaveTextContent(
      'La fecha de envío no puede ser posterior a hoy',
    );
  });

  it('descarga el acta de liquidación en PDF', async () => {
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      value: vi.fn(() => 'blob:prueba'),
    });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
    const clic = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const simulacion = abrir({
      ...conFinal,
      'GET /servicios/10/control-solgas': { status: 200, cuerpo: CONTROL_CON_FINAL },
      'GET /servicios/10/acta-liquidacion/pdf': { status: 200, cuerpo: 'pdf' },
    });
    const usuario = userEvent.setup();

    await usuario.click(
      await screen.findByRole('button', { name: 'Descargar acta de liquidación' }),
    );

    await vi.waitFor(() => expect(clic).toHaveBeenCalledTimes(1));
    expect(
      simulacion.mock.calls.some(([url]) =>
        String(url).endsWith('/servicios/10/acta-liquidacion/pdf'),
      ),
    ).toBe(true);
    clic.mockRestore();
  });

  it('Administración ve el bloque pero no edita los datos de Solgas', async () => {
    abrir(
      {
        ...conFinal,
        'GET /servicios/10/control-solgas': { status: 200, cuerpo: CONTROL_CON_FINAL },
      },
      { ...USUARIO_DE_PRUEBA, rol: 'ADMINISTRACION' },
    );

    expect(
      await screen.findByRole('button', { name: 'Descargar acta de liquidación' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Editar datos de Solgas' })).toBeNull();
  });
});
