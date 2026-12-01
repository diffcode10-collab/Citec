import { createMemoryHistory } from '@tanstack/react-router';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { App } from '@/App';
import { crearQueryClient } from '@/lib/query';
import { crearRouter } from '@/router';
import { simularApi, USUARIO_DE_PRUEBA } from '@/test/api-simulada';

// Valores ficticios.
const BASES = [{ id: 1, codigo: 'CTL', nombre: 'Base Central' }];

const ACTIVIDADES = [
  {
    id: 7,
    codigo: 'MANT',
    nombre: 'Mantenimiento',
    usaSerieTanque: false,
    codigoServicioId: null,
    activoActaId: null,
  },
];

const BOLSA = {
  total: 1,
  pagina: 1,
  porPagina: 25,
  datos: [
    {
      id: 10,
      baseId: 1,
      codigoActa: 'ACTA-CTL-12345678',
      estado: 'PENDIENTE',
      fechaAsignacion: '2026-03-01T00:00:00.000Z',
      fechaLimite: '2026-12-31T00:00:00.000Z',
      requiereHomologacion: true,
      estadoHomologacion: 'CONCLUIDO',
      reprogramaciones: 0,
      cuadrillaId: null,
      fechaProgramada: null,
      inicioReal: null,
      anuladoEn: null,
      instalacion: { id: 3, numero: '000777', razonSocial: 'Cliente Ficticio S.A.' },
      base: { id: 1, codigo: 'CTL', nombre: 'Base Central' },
      actividad: { id: 7, codigo: 'MANT', nombre: 'Mantenimiento' },
    },
  ],
};

const CUADRILLAS = [{ id: 5, codigo: 'CTL-01', nombre: 'Alfa', baseId: 1 }];

const MENSAJE_R1 = 'No se puede programar sin la prevalorización cerrada (versión PRELIMINAR)';

type Manejadores = Parameters<typeof simularApi>[0];

function abrir(
  usuario: typeof USUARIO_DE_PRUEBA | Record<string, unknown> = USUARIO_DE_PRUEBA,
  extra: Manejadores = {},
) {
  const simulacion = simularApi({
    'POST /auth/refresh': { status: 200, cuerpo: { accessToken: 'token', usuario } },
    'GET /servicios': { status: 200, cuerpo: BOLSA },
    'GET /bases': { status: 200, cuerpo: BASES },
    'GET /actividades': { status: 200, cuerpo: ACTIVIDADES },
    'GET /cuadrillas': { status: 200, cuerpo: CUADRILLAS },
    ...extra,
  });
  const router = crearRouter({
    history: createMemoryHistory({ initialEntries: ['/servicios'] }),
  });
  render(<App router={router} queryClient={crearQueryClient()} />);
  return simulacion;
}

/** Abre «Programar» desde la vista «Listos para programar» y devuelve el diálogo. */
async function abrirProgramar() {
  const usuario = userEvent.setup();
  await usuario.click(await screen.findByRole('button', { name: 'Listos para programar' }));
  await usuario.click(
    await screen.findByRole('button', { name: 'Programar el servicio ACTA-CTL-12345678' }),
  );
  const dialogo = within(await screen.findByRole('dialog', { name: 'Programar servicio' }));
  return { usuario, dialogo };
}

describe('Bolsa de servicios', () => {
  it('lista los servicios de la bolsa', async () => {
    abrir(USUARIO_DE_PRUEBA);

    expect(await screen.findByRole('heading', { name: 'Servicios' })).toBeInTheDocument();
    expect(await screen.findByText('ACTA-CTL-12345678')).toBeInTheDocument();
    // El código de acta identifica al servicio; la columna OT ya no existe.
    expect(screen.getByRole('columnheader', { name: 'Código de acta' })).toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'OT' })).not.toBeInTheDocument();
    expect(screen.getByText('Cliente Ficticio S.A.')).toBeInTheDocument();
    expect(screen.getByText('Pendiente', { selector: 'span[data-estado]' })).toBeInTheDocument();
    // REQ-056: concluida, el servicio muestra la etiqueta «Homologación lista».
    expect(screen.getByText('Homologación lista')).toBeInTheDocument();
  });

  it('muestra el nombre de la actividad, no su código', async () => {
    abrir(USUARIO_DE_PRUEBA);

    const tabla = within(await screen.findByRole('table', { name: 'Bolsa de servicios' }));
    expect(await tabla.findByText('Mantenimiento')).toBeInTheDocument();
    expect(tabla.queryByText('MANT')).not.toBeInTheDocument();
  });

  it('marca «Sin fecha límite» y la filtra (REQ-054)', async () => {
    const sinFecha = {
      ...BOLSA.datos[0]!,
      id: 11,
      codigoActa: 'ACTA-CTL-SIN-FECHA',
      fechaLimite: null,
    };
    const simulacion = abrir(USUARIO_DE_PRUEBA, {
      'GET /servicios': {
        status: 200,
        cuerpo: { ...BOLSA, total: 2, datos: [...BOLSA.datos, sinFecha] },
      },
    });

    const tabla = within(await screen.findByRole('table', { name: 'Bolsa de servicios' }));
    const fila = (await tabla.findByText('ACTA-CTL-SIN-FECHA')).closest('tr')!;
    expect(within(fila).getByText('Sin fecha límite')).toBeInTheDocument();
    // El servicio con fecha muestra su fecha, sin la marca.
    const conFecha = tabla.getByText('ACTA-CTL-12345678').closest('tr')!;
    expect(within(conFecha).queryByText('Sin fecha límite')).not.toBeInTheDocument();

    const filtro = screen.getByRole('button', { name: 'Sin fecha límite' });
    expect(filtro).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(filtro);
    expect(filtro).toHaveAttribute('aria-pressed', 'true');
    // El rango de fecha límite no aplica a quien no la tiene.
    expect(screen.getByLabelText('Límite desde')).toBeDisabled();
    expect(screen.getByLabelText('Límite hasta')).toBeDisabled();
    await vi.waitFor(() =>
      expect(
        simulacion.mock.calls.some(([url]) => String(url).includes('sinFechaLimite=true')),
      ).toBe(true),
    );
  });

  it('filtra por «requiere homologación» y por su estado (REQ-056)', async () => {
    const simulacion = abrir(USUARIO_DE_PRUEBA);
    const usuario = userEvent.setup();
    await screen.findByText('ACTA-CTL-12345678');

    await usuario.click(screen.getByRole('combobox', { name: 'Homologación' }));
    await usuario.click(await screen.findByRole('option', { name: 'Requiere homologación' }));
    await vi.waitFor(() =>
      expect(
        simulacion.mock.calls.some(([url]) => String(url).includes('requiereHomologacion=true')),
      ).toBe(true),
    );

    await usuario.click(screen.getByRole('combobox', { name: 'Homologación' }));
    await usuario.click(await screen.findByRole('option', { name: 'Observado' }));
    await vi.waitFor(() =>
      expect(
        simulacion.mock.calls.some(([url]) => String(url).includes('estadoHomologacion=OBSERVADO')),
      ).toBe(true),
    );
  });

  it('no ofrece «Programar» mientras la homologación no esté concluida (REQ-056)', async () => {
    abrir(USUARIO_DE_PRUEBA, {
      'GET /servicios': {
        status: 200,
        cuerpo: {
          ...BOLSA,
          datos: [{ ...BOLSA.datos[0]!, estadoHomologacion: 'OBSERVADO' }],
        },
      },
    });
    const usuario = userEvent.setup();
    const fila = (await screen.findByText('ACTA-CTL-12345678')).closest('tr')!;
    // Muestra el estado, no la etiqueta de lista.
    expect(within(fila).getByText('Observado')).toBeInTheDocument();
    expect(within(fila).queryByText('Homologación lista')).not.toBeInTheDocument();

    await usuario.click(screen.getByRole('button', { name: 'Listos para programar' }));
    expect(
      screen.queryByRole('button', { name: 'Programar el servicio ACTA-CTL-12345678' }),
    ).not.toBeInTheDocument();
    await usuario.click(
      screen.getByRole('button', { name: 'Acciones del servicio ACTA-CTL-12345678' }),
    );
    expect(await screen.findByRole('menuitem', { name: 'Programar' })).toHaveAttribute(
      'data-disabled',
    );
    expect(screen.getByRole('menuitem', { name: 'Reprogramar' })).toHaveAttribute('data-disabled');
    expect(screen.getByText(/se programa cuando esté concluida/)).toBeInTheDocument();
  });

  it('muestra «Nuevo servicio» a un rol de operación', async () => {
    abrir(USUARIO_DE_PRUEBA);

    expect(await screen.findByRole('button', { name: /Nuevo servicio/ })).toBeInTheDocument();
  });

  it('oculta «Nuevo servicio» y «Programar» a un rol sin permiso de operación', async () => {
    abrir({ ...USUARIO_DE_PRUEBA, rol: 'ALMACEN' });

    await screen.findByText('ACTA-CTL-12345678');
    expect(screen.queryByRole('button', { name: /Nuevo servicio/ })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Listos para programar' }));
    await screen.findByText('ACTA-CTL-12345678');
    expect(
      screen.queryByRole('button', { name: 'Programar el servicio ACTA-CTL-12345678' }),
    ).not.toBeInTheDocument();
  });

  it('en «Listos para programar» programa con cuadrilla, día, hora, duración y prioridad, y muestra el aviso de capacidad', async () => {
    const enviados: unknown[] = [];
    abrir(USUARIO_DE_PRUEBA, {
      'POST /servicios/10/programar': ({ cuerpo }) => {
        enviados.push(cuerpo);
        return {
          status: 201,
          cuerpo: {
            servicio: { id: 10 },
            advertencias: [
              'La cuadrilla ya tiene 2 servicio(s) ese día y supera su capacidad de 2',
            ],
          },
        };
      },
    });
    const { usuario, dialogo } = await abrirProgramar();

    await usuario.click(dialogo.getByRole('combobox', { name: 'Cuadrilla' }));
    await usuario.click(await screen.findByRole('option', { name: 'CTL-01 · Alfa' }));
    fireEvent.change(dialogo.getByLabelText('Día'), { target: { value: '2099-01-20' } });
    fireEvent.change(dialogo.getByLabelText('Hora'), { target: { value: '09:00' } });
    await usuario.type(dialogo.getByLabelText('Duración (horas)'), '1,5');
    await usuario.click(dialogo.getByRole('radio', { name: 'Alta' }));
    await usuario.click(dialogo.getByRole('button', { name: 'Programar' }));

    expect(
      await dialogo.findByText(/supera su capacidad de 2/, { selector: 'li' }),
    ).toBeInTheDocument();
    expect(dialogo.getByRole('status')).toHaveTextContent('Se programó con avisos');
    expect(enviados).toEqual([
      {
        cuadrillaId: 5,
        fechaProgramada: '2099-01-20',
        horaProgramada: '09:00',
        duracionHoras: '1.5',
        prioridad: 'ALTA',
      },
    ]);

    await usuario.click(dialogo.getByRole('button', { name: 'Entendido' }));
    expect(screen.queryByRole('dialog', { name: 'Programar servicio' })).not.toBeInTheDocument();
  });

  it('marca «Coordinado con el cliente» solo si se pide', async () => {
    const enviados: Record<string, unknown>[] = [];
    abrir(USUARIO_DE_PRUEBA, {
      'POST /servicios/10/programar': ({ cuerpo }) => {
        enviados.push(cuerpo as Record<string, unknown>);
        return { status: 201, cuerpo: { servicio: { id: 10 }, advertencias: [] } };
      },
    });
    const { usuario, dialogo } = await abrirProgramar();

    await usuario.click(dialogo.getByRole('combobox', { name: 'Cuadrilla' }));
    await usuario.click(await screen.findByRole('option', { name: 'CTL-01 · Alfa' }));
    fireEvent.change(dialogo.getByLabelText('Día'), { target: { value: '2099-01-20' } });
    fireEvent.change(dialogo.getByLabelText('Hora'), { target: { value: '20:00' } });
    await usuario.click(dialogo.getByRole('checkbox', { name: 'Coordinado con el cliente' }));
    await usuario.click(dialogo.getByRole('button', { name: 'Programar' }));

    expect(await screen.findByText('Servicio programado')).toBeInTheDocument();
    expect(enviados[0]).toMatchObject({ horaProgramada: '20:00', coordinadoConCliente: true });
    // Sin avisos, el diálogo se cierra.
    expect(screen.queryByRole('dialog', { name: 'Programar servicio' })).not.toBeInTheDocument();
  });

  it('exige la cuadrilla y el día antes de llamar a la API', async () => {
    const simulacion = abrir(USUARIO_DE_PRUEBA);
    const { usuario, dialogo } = await abrirProgramar();

    await usuario.click(dialogo.getByRole('button', { name: 'Programar' }));

    expect(
      await dialogo.findByText('Elige la cuadrilla', { selector: '[data-slot="form-message"]' }),
    ).toBeInTheDocument();
    expect(
      dialogo.getByText('Indica el día', { selector: '[data-slot="form-message"]' }),
    ).toBeInTheDocument();
    expect(
      simulacion.mock.calls.filter(([url]) => String(url).endsWith('/programar')),
    ).toHaveLength(0);
  });

  it('si falta la prevalorización (regla R1) muestra el mensaje y el enlace a ella', async () => {
    abrir(USUARIO_DE_PRUEBA, {
      'POST /servicios/10/programar': {
        status: 409,
        cuerpo: { statusCode: 409, message: MENSAJE_R1 },
      },
    });
    const { usuario, dialogo } = await abrirProgramar();

    await usuario.click(dialogo.getByRole('combobox', { name: 'Cuadrilla' }));
    await usuario.click(await screen.findByRole('option', { name: 'CTL-01 · Alfa' }));
    fireEvent.change(dialogo.getByLabelText('Día'), { target: { value: '2099-01-20' } });
    await usuario.click(dialogo.getByRole('button', { name: 'Programar' }));

    const alerta = within(await dialogo.findByRole('alert'));
    expect(alerta.getByText(MENSAJE_R1)).toBeInTheDocument();
    expect(alerta.getByRole('link', { name: 'Ir a la prevalorización' })).toHaveAttribute(
      'href',
      '/servicios/10/prevalorizacion',
    );
    // El diálogo sigue abierto para corregir.
    expect(screen.getByRole('dialog', { name: 'Programar servicio' })).toBeInTheDocument();
  });
});
