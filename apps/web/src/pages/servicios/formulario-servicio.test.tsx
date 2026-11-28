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

const INSTALACION = {
  id: 3,
  numero: '60000001',
  razonSocial: 'Cliente Ficticio S.A.',
  activo: true,
  base: { id: 1, codigo: 'CTL', nombre: 'Base Central' },
  tipo: { id: 4, codigo: 'IND', nombre: 'Industrial' },
  tanques: [{ id: 11, serie: 'TQ-0001', capacidadGal: '500', activo: true }],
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
    'GET /bases': { status: 200, cuerpo: [INSTALACION.base] },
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

/** Abre el formulario y completa instalación, actividad y OT. */
async function completarFormulario(ot: string) {
  const usuario = userEvent.setup();
  await usuario.click(await screen.findByRole('button', { name: /Nuevo servicio/ }));
  const dialogo = await screen.findByRole('dialog', { name: 'Nuevo servicio' });
  const enDialogo = within(dialogo);

  await usuario.type(enDialogo.getByLabelText('N.° de instalación'), '60000001');
  await usuario.click(enDialogo.getByRole('button', { name: 'Buscar' }));
  expect(await enDialogo.findByText('Cliente Ficticio S.A.')).toBeInTheDocument();

  await usuario.click(enDialogo.getByRole('combobox', { name: 'Actividad principal' }));
  await usuario.click(
    await screen.findByRole('option', { name: 'MANT · Mantenimiento preventivo' }),
  );

  await usuario.type(enDialogo.getByLabelText('OT'), ot);
  fireEvent.change(enDialogo.getByLabelText('Fecha límite'), {
    target: { value: '2026-12-31' },
  });
  return { usuario, enDialogo };
}

describe('Formulario de servicio', () => {
  it('registra el servicio con el código de acta armado con los catálogos', async () => {
    let cuerpo: Record<string, unknown> = {};
    const simulacion = abrir(({ cuerpo: recibido }) => {
      cuerpo = recibido as Record<string, unknown>;
      return { status: 201, cuerpo: { id: 99, ot: '50000001' } };
    });

    const { usuario, enDialogo } = await completarFormulario('50000001');

    expect(enDialogo.getByLabelText('Código de acta')).toHaveValue('60000001-MPV-INT-CTL-50000001');

    await usuario.click(enDialogo.getByRole('button', { name: 'Registrar servicio' }));

    expect(await screen.findByText(/Servicio registrado/)).toBeInTheDocument();
    expect(llamadasA(simulacion, 'POST', '/servicios')).toHaveLength(1);
    expect(cuerpo).toMatchObject({
      ot: '50000001',
      instalacionId: 3,
      actividadId: 7,
      // Con un solo tanque activo, se propone ese.
      tanqueId: 11,
      codigoActa: '60000001-MPV-INT-CTL-50000001',
      fechaLimite: '2026-12-31',
      requiereHomologacion: false,
    });
  });

  it('no envía si la OT no tiene 8 dígitos', async () => {
    const simulacion = abrir({ status: 201, cuerpo: { id: 99, ot: '00001234' } });

    const { usuario, enDialogo } = await completarFormulario('1234');
    // Sin OT completa no hay código sugerido.
    expect(enDialogo.getByLabelText('Código de acta')).toHaveValue('');

    await usuario.click(enDialogo.getByRole('button', { name: 'Registrar servicio' }));

    expect(
      await enDialogo.findByText('La OT debe tener exactamente 8 dígitos'),
    ).toBeInTheDocument();
    expect(enDialogo.getByLabelText('OT')).toHaveAttribute('aria-invalid', 'true');
    expect(llamadasA(simulacion, 'POST', '/servicios')).toHaveLength(0);
  });

  it('muestra en el campo OT el duplicado (409) que devuelve la API', async () => {
    abrir({
      status: 409,
      cuerpo: {
        statusCode: 409,
        message: 'Ya existe un servicio con la OT 50000001 para esta instalación',
      },
    });

    const { usuario, enDialogo } = await completarFormulario('50000001');
    await usuario.click(enDialogo.getByRole('button', { name: 'Registrar servicio' }));

    expect(
      await enDialogo.findByText('Ya existe un servicio con la OT 50000001 para esta instalación'),
    ).toBeInTheDocument();
    expect(enDialogo.getByLabelText('OT')).toHaveAttribute('aria-invalid', 'true');
    // El diálogo sigue abierto para corregir.
    expect(screen.getByRole('dialog', { name: 'Nuevo servicio' })).toBeInTheDocument();
  });
});
