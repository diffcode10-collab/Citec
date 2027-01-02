import { createMemoryHistory } from '@tanstack/react-router';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { App } from '@/App';
import { crearQueryClient } from '@/lib/query';
import { crearRouter } from '@/router';
import { simularApi, USUARIO_DE_PRUEBA } from '@/test/api-simulada';

// Valores ficticios.
const ACTIVIDADES = [
  {
    id: 7,
    codigo: 'MANT',
    nombre: 'Mantenimiento preventivo',
    usaSerieTanque: false,
    codigoServicioId: 21,
    activoActaId: 31,
    codigoServicio: { id: 21, codigo: 'MPV', nombre: 'Preventivo' },
    activoActa: { id: 31, codigo: 'INT', nombre: 'Instalación' },
  },
  {
    id: 8,
    codigo: 'ROT',
    nombre: 'Rotación',
    usaSerieTanque: true,
    codigoServicioId: 22,
    activoActaId: 32,
    codigoServicio: { id: 22, codigo: 'ROT', nombre: 'Rotación' },
    activoActa: { id: 32, codigo: 'TNQ', nombre: 'Tanque' },
  },
];

const LIMA = { id: 1, codigo: 'CTL', nombre: 'Lima' };
const NORTE = { id: 2, codigo: 'CTN', nombre: 'Norte' };
const SUR = { id: 3, codigo: 'CTS', nombre: 'Sur' };

const INSTALACION = {
  id: 3,
  numero: '60000001',
  razonSocial: 'Cliente Ficticio S.A.',
  activo: true,
  base: LIMA,
  tipo: { id: 4, codigo: 'IND', nombre: 'Industrial' },
  tanques: [
    { id: 11, serie: 'T1234567', capacidadGal: '1000', activo: true },
    { id: 12, serie: 'T7654321', capacidadGal: '500', activo: true },
  ],
};

const BOLSA_VACIA = { total: 0, pagina: 1, porPagina: 25, datos: [] };

type Manejador = Parameters<typeof simularApi>[0][string];

function abrir(crear: Manejador) {
  const simulacion = simularApi({
    'POST /auth/refresh': {
      status: 200,
      cuerpo: { accessToken: 'token', usuario: USUARIO_DE_PRUEBA },
    },
    'GET /servicios': { status: 200, cuerpo: BOLSA_VACIA },
    'GET /bases': { status: 200, cuerpo: [NORTE, LIMA, SUR] },
    'GET /actividades': { status: 200, cuerpo: ACTIVIDADES },
    'GET /condiciones-horarias': { status: 200, cuerpo: [] },
    'GET /instalaciones/por-numero/60000001': { status: 200, cuerpo: INSTALACION },
    'POST /servicios': crear,
  });
  const router = crearRouter({
    history: createMemoryHistory({ initialEntries: ['/servicios'] }),
  });
  render(<App router={router} queryClient={crearQueryClient()} />);
  return simulacion;
}

function llamadasA(simulacion: ReturnType<typeof simularApi>, metodo: string, ruta: string) {
  return simulacion.mock.calls.filter(
    ([url, opciones]) =>
      String(url).split('?')[0] === `/api${ruta}` && (opciones?.method ?? 'GET') === metodo,
  );
}

/** Lejana a propósito: no puede ser anterior a la asignación, que es el día en que corre la prueba. */
const FECHA_LIMITE = '2099-12-31';

/** Abre el formulario y completa instalación, actividad, código de acta y fecha límite. */
async function completarFormulario(
  codigoActa: string,
  actividad = 'MANT · Mantenimiento preventivo',
  fechaLimite = FECHA_LIMITE,
) {
  const usuario = userEvent.setup();
  await usuario.click(await screen.findByRole('button', { name: /Nuevo servicio/ }));
  const dialogo = await screen.findByRole('region', { name: 'Nuevo servicio' });
  const enDialogo = within(dialogo);

  await usuario.type(enDialogo.getByLabelText('N.° de instalación'), '60000001');
  await usuario.click(enDialogo.getByRole('button', { name: 'Buscar' }));
  expect(await enDialogo.findByText('Cliente Ficticio S.A.')).toBeInTheDocument();

  await usuario.click(enDialogo.getByRole('combobox', { name: 'Actividad principal' }));
  await usuario.click(await screen.findByRole('option', { name: actividad }));

  if (codigoActa) await usuario.type(enDialogo.getByLabelText('Código de acta'), codigoActa);
  if (fechaLimite) {
    fireEvent.change(enDialogo.getByLabelText('Fecha límite'), {
      target: { value: fechaLimite },
    });
  }
  return { usuario, enDialogo };
}

/** Respuesta de la API que guarda el cuerpo enviado en `destino.cuerpo`. */
function capturar(destino: { cuerpo: Record<string, unknown> }): Manejador {
  return ({ cuerpo }) => {
    destino.cuerpo = cuerpo as Record<string, unknown>;
    return { status: 201, cuerpo: { id: 99, codigoActa: destino.cuerpo.codigoActa } };
  };
}

describe('Formulario de servicio', () => {
  it('registra el código de acta tal cual y sugiere la base que indica', async () => {
    const enviado = { cuerpo: {} as Record<string, unknown> };
    const simulacion = abrir(capturar(enviado));

    const { usuario, enDialogo } = await completarFormulario('60000001mpvintctn50000001');

    // Se escribe en mayúsculas y no se arma nada: queda como lo copió el usuario.
    expect(enDialogo.getByLabelText('Código de acta')).toHaveValue('60000001MPVINTCTN50000001');
    expect(enDialogo.queryByLabelText('OT')).not.toBeInTheDocument();
    expect(enDialogo.getByText(/Se lee: identificador/)).toBeInTheDocument();
    // La base sale del código (Norte), aunque la instalación sea de Lima.
    expect(enDialogo.getByRole('radio', { name: 'Norte' })).toBeChecked();
    expect(enDialogo.getByText(/Sugerida por el código de acta \(CTN\)/)).toBeInTheDocument();

    await usuario.click(enDialogo.getByRole('button', { name: 'Registrar servicio' }));

    expect(
      await screen.findByText('Servicio registrado · Acta 60000001MPVINTCTN50000001'),
    ).toBeInTheDocument();
    expect(llamadasA(simulacion, 'POST', '/servicios')).toHaveLength(1);
    expect(enviado.cuerpo).toMatchObject({
      codigoActa: '60000001MPVINTCTN50000001',
      instalacionId: 3,
      baseId: NORTE.id,
      actividadId: 7,
      fechaLimite: FECHA_LIMITE,
      requiereHomologacion: false,
    });
    expect(enviado.cuerpo).not.toHaveProperty('ot');
  });

  it('sugiere el tanque cuya serie es el identificador del acta', async () => {
    const enviado = { cuerpo: {} as Record<string, unknown> };
    abrir(capturar(enviado));

    const { usuario, enDialogo } = await completarFormulario(
      't1234567a_rottnqctl50000002',
      'ROT · Rotación',
    );

    expect(enDialogo.getByRole('combobox', { name: /Tanque/ })).toHaveTextContent(
      'T1234567 · 1000 gal',
    );
    expect(enDialogo.getByText(/Según el código de acta: T1234567/)).toBeInTheDocument();
    expect(enDialogo.getByRole('radio', { name: 'Lima' })).toBeChecked();

    await usuario.click(enDialogo.getByRole('button', { name: 'Registrar servicio' }));
    expect(await screen.findByText(/Servicio registrado/)).toBeInTheDocument();
    expect(enviado.cuerpo).toMatchObject({
      codigoActa: 'T1234567A_ROTTNQCTL50000002',
      tanqueId: 11,
      baseId: LIMA.id,
    });
  });

  it('registra sin fecha límite: es opcional y el analista la completa después (REQ-054)', async () => {
    const enviado = { cuerpo: {} as Record<string, unknown> };
    abrir(capturar(enviado));

    const { usuario, enDialogo } = await completarFormulario(
      '60000001mpvintctl50000003',
      undefined,
      '',
    );

    const campo = enDialogo.getByLabelText('Fecha límite');
    expect(campo).not.toBeRequired();
    expect(campo).toHaveAccessibleDescription(/Complétala cuando Solgas la confirme/);

    await usuario.click(enDialogo.getByRole('button', { name: 'Registrar servicio' }));
    expect(await screen.findByText(/Servicio registrado/)).toBeInTheDocument();
    expect(enviado.cuerpo).toMatchObject({ fechaLimite: null });
  });

  it('acepta un código que no se puede leer y deja elegir la base a mano', async () => {
    const enviado = { cuerpo: {} as Record<string, unknown> };
    abrir(capturar(enviado));

    const { usuario, enDialogo } = await completarFormulario('acta-libre-01');

    expect(enDialogo.getByText(/No se reconoce la forma del código/)).toBeInTheDocument();
    // Sin base en el código, se propone la de la instalación.
    expect(enDialogo.getByRole('radio', { name: 'Lima' })).toBeChecked();
    await usuario.click(enDialogo.getByRole('radio', { name: 'Sur' }));
    expect(enDialogo.getByText('Elegida a mano.')).toBeInTheDocument();

    await usuario.click(enDialogo.getByRole('button', { name: 'Registrar servicio' }));
    expect(await screen.findByText(/Servicio registrado/)).toBeInTheDocument();
    expect(enviado.cuerpo).toMatchObject({ codigoActa: 'ACTA-LIBRE-01', baseId: SUR.id });
  });

  it('no envía sin código de acta ni con espacios dentro', async () => {
    const simulacion = abrir({ status: 201, cuerpo: { id: 99, codigoActa: 'X' } });

    const { usuario, enDialogo } = await completarFormulario('');
    await usuario.click(enDialogo.getByRole('button', { name: 'Registrar servicio' }));
    expect(await enDialogo.findByText('Indica el código de acta')).toBeInTheDocument();
    expect(enDialogo.getByLabelText('Código de acta')).toHaveAttribute('aria-invalid', 'true');

    await usuario.type(enDialogo.getByLabelText('Código de acta'), '6000 0001');
    await usuario.click(enDialogo.getByRole('button', { name: 'Registrar servicio' }));
    expect(await enDialogo.findByText('El código de acta no lleva espacios')).toBeInTheDocument();
    expect(llamadasA(simulacion, 'POST', '/servicios')).toHaveLength(0);
  });

  it('muestra en el código de acta el duplicado (409) que devuelve la API', async () => {
    abrir({
      status: 409,
      cuerpo: {
        statusCode: 409,
        message: 'Ya existe un servicio con el código de acta 60000001MPVINTCTL50000001',
      },
    });

    const { usuario, enDialogo } = await completarFormulario('60000001MPVINTCTL50000001');
    await usuario.click(enDialogo.getByRole('button', { name: 'Registrar servicio' }));

    expect(
      await enDialogo.findByText(
        'Ya existe un servicio con el código de acta 60000001MPVINTCTL50000001',
      ),
    ).toBeInTheDocument();
    expect(enDialogo.getByLabelText('Código de acta')).toHaveAttribute('aria-invalid', 'true');
    // El diálogo sigue abierto para corregir.
    expect(screen.getByRole('region', { name: 'Nuevo servicio' })).toBeInTheDocument();
  });
});
