import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { crearQueryClient } from '@/lib/query';
import { simularApi } from '@/test/api-simulada';
import {
  ATAJO_CUADRILLA,
  completarProgramacion,
  disponibilidadPrueba,
  nombreDiaPrueba,
  personaPrueba,
} from '@/test/programar';
import { ProgramarServicio } from './acciones-servicio';
import type { ServicioRef } from './servicio-comun';

// Valores ficticios: asignado el 05/01/2099 con fecha límite el 25/01/2099.
const CUADRILLAS = [{ id: 5, codigo: 'CTL-01', nombre: 'Alfa', baseId: 1 }];

function abrir(
  servicio: Partial<ServicioRef> = {},
  cuadrillas = CUADRILLAS,
  disponibilidad = disponibilidadPrueba(),
) {
  const enviados: Record<string, unknown>[] = [];
  simularApi({
    'GET /cuadrillas': { status: 200, cuerpo: cuadrillas },
    'GET /programacion/disponibilidad': { status: 200, cuerpo: disponibilidad },
    'POST /servicios/10/programar': ({ cuerpo }) => {
      enviados.push(cuerpo as Record<string, unknown>);
      return { status: 201, cuerpo: { servicio: { id: 10 }, advertencias: [] } };
    },
  });
  render(
    <QueryClientProvider client={crearQueryClient()}>
      <ProgramarServicio
        servicio={{
          id: 10,
          baseId: 1,
          codigoActa: 'ACTA-CTL-12345678',
          fechaAsignacion: '2099-01-05T00:00:00.000Z',
          fechaLimite: '2099-01-25T00:00:00.000Z',
          ...servicio,
        }}
        onCerrar={vi.fn()}
      />
    </QueryClientProvider>,
  );
  const dialogo = within(screen.getByRole('region', { name: 'Programar servicio' }));
  return { dialogo, enviados, usuario: userEvent.setup() };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Programar servicio por días (REQ-057)', () => {
  it('deja marcar días desde la asignación y avisa los que pasan la fecha límite (REQ-136)', async () => {
    const { dialogo, usuario } = abrir();
    expect(dialogo.getByText(/desde el 05\/01\/2099/)).toBeInTheDocument();
    expect(dialogo.getByText('25/01/2099')).toBeInTheDocument();
    expect(dialogo.getByRole('checkbox', { name: nombreDiaPrueba('2099-01-04') })).toBeDisabled();
    expect(dialogo.getByRole('checkbox', { name: nombreDiaPrueba('2099-01-05') })).toBeEnabled();
    expect(dialogo.getByRole('button', { name: 'Mes siguiente' })).toBeEnabled();
    const pasado = dialogo.getByRole('checkbox', { name: nombreDiaPrueba('2099-01-26') });
    expect(pasado).toBeEnabled();
    await usuario.click(pasado);
    expect(dialogo.getByText('El día 26/01 pasa la fecha límite (25/01/2099)')).toBeInTheDocument();
  });

  it('elige días no seguidos, cada uno con su horario, y los envía en orden', async () => {
    const { dialogo, enviados, usuario } = abrir();
    await completarProgramacion(dialogo, usuario, {
      dias: ['2099-01-14', '2099-01-07', '2099-01-12'],
      cantidad: 3,
      inicio: '08:00',
      fin: '17:00',
    });
    expect(dialogo.getByText('3 de 3')).toBeInTheDocument();
    // El horario de cada día parte del inicio y fin tentativos y se puede cambiar.
    const finDia12 = dialogo.getByLabelText(`Hora de fin del ${nombreDiaPrueba('2099-01-12')}`);
    expect(finDia12).toHaveValue('17:00');
    fireEvent.change(finDia12, { target: { value: '12:30' } });
    expect(dialogo.getByText('4.5 h')).toBeInTheDocument();

    await usuario.click(dialogo.getByRole('button', { name: 'Programar' }));
    await vi.waitFor(() => expect(enviados).toHaveLength(1));
    expect(enviados[0]).toMatchObject({
      cuadrillaId: 5,
      inicioTentativo: '2099-01-07T08:00',
      finTentativo: '2099-01-14T17:00',
      diasRequeridos: 3,
      dias: [
        { fecha: '2099-01-07', horaInicio: '08:00', horaFin: '17:00' },
        { fecha: '2099-01-12', horaInicio: '08:00', horaFin: '12:30' },
        { fecha: '2099-01-14', horaInicio: '08:00', horaFin: '17:00' },
      ],
    });
  });

  it('no envía si los días elegidos no cuadran con la cantidad', async () => {
    const { dialogo, enviados, usuario } = abrir();
    await completarProgramacion(dialogo, usuario, {
      dias: ['2099-01-07', '2099-01-09'],
      cantidad: 4,
    });
    await usuario.click(dialogo.getByRole('button', { name: 'Programar' }));
    expect(await dialogo.findByText('Elige 4 día(s): hay 2 elegido(s)')).toBeInTheDocument();
    expect(enviados).toHaveLength(0);

    // Quitar un día desde la lista también lo desmarca en el calendario.
    await usuario.click(
      dialogo.getByRole('button', { name: `Quitar el ${nombreDiaPrueba('2099-01-09')}` }),
    );
    expect(
      dialogo.getByRole('checkbox', { name: nombreDiaPrueba('2099-01-09') }),
    ).not.toBeChecked();
  });

  it('si la fecha límite ya pasó, lo dice y se programa igual (REQ-136)', async () => {
    const { dialogo, enviados, usuario } = abrir({
      fechaLimite: '2020-02-01T00:00:00.000Z',
    });
    expect(
      dialogo.getByText(/La fecha límite \(01\/02\/2020\) ya pasó. Puedes programarlo igual/),
    ).toBeInTheDocument();
    await completarProgramacion(dialogo, usuario, { dias: ['2099-01-07'], cantidad: 1 });
    await usuario.click(dialogo.getByRole('button', { name: 'Programar' }));
    await vi.waitFor(() => expect(enviados).toHaveLength(1));
    expect(enviados[0]).toMatchObject({ dias: [{ fecha: '2099-01-07' }] });
  });
});

describe('Turnos por día (REQ-080)', () => {
  it('las flechas suben y bajan la cantidad de días, sin bajar de 1', async () => {
    const { dialogo, usuario } = abrir();
    const cantidad = dialogo.getByLabelText('Cantidad de días');
    expect(cantidad).toHaveValue('1');
    expect(dialogo.getByRole('button', { name: 'Un día menos' })).toBeDisabled();
    await usuario.click(dialogo.getByRole('button', { name: 'Un día más' }));
    await usuario.click(dialogo.getByRole('button', { name: 'Un día más' }));
    expect(cantidad).toHaveValue('3');
    await usuario.click(dialogo.getByRole('button', { name: 'Un día menos' }));
    expect(cantidad).toHaveValue('2');
  });

  it('un día con dos turnos: avisa si se cruzan y los envía con el inicio y fin del día', async () => {
    const { dialogo, enviados, usuario } = abrir();
    await completarProgramacion(dialogo, usuario, {
      dias: ['2099-01-07'],
      cantidad: 1,
      inicio: '08:00',
      fin: '12:00',
    });
    const dia = nombreDiaPrueba('2099-01-07');
    await usuario.click(dialogo.getByRole('button', { name: `Agregar un turno al ${dia}` }));
    // El segundo turno empieza después del primero.
    const inicio2 = dialogo.getByLabelText(`Hora de inicio del turno 2 del ${dia}`);
    expect(inicio2).toHaveValue('13:00');
    expect(dialogo.getByText('8 h')).toBeInTheDocument();

    // Si se cruza con el primero, se avisa y no se envía.
    fireEvent.change(inicio2, { target: { value: '11:00' } });
    expect(dialogo.getByText('Los turnos se cruzan')).toBeInTheDocument();
    await usuario.click(dialogo.getByRole('button', { name: 'Programar' }));
    expect(await dialogo.findByText(/los turnos se cruzan/)).toBeInTheDocument();
    expect(enviados).toHaveLength(0);

    fireEvent.change(inicio2, { target: { value: '14:00' } });
    fireEvent.change(dialogo.getByLabelText(`Hora de fin del turno 2 del ${dia}`), {
      target: { value: '18:00' },
    });
    await usuario.click(dialogo.getByRole('button', { name: 'Programar' }));
    await vi.waitFor(() => expect(enviados).toHaveLength(1));
    expect(enviados[0]).toMatchObject({
      dias: [
        {
          fecha: '2099-01-07',
          horaInicio: '08:00',
          horaFin: '18:00',
          turnos: [
            { horaInicio: '08:00', horaFin: '12:00' },
            { horaInicio: '14:00', horaFin: '18:00' },
          ],
        },
      ],
    });
  });
});

describe('Cuadrilla armada con el personal elegido (REQ-087)', () => {
  // Valores ficticios: una persona de otra base, con su cuadrilla de referencia, y dos vehículos.
  const CON_VEHICULOS = disponibilidadPrueba({
    cuadrillas: [
      {
        id: 5,
        codigo: 'CTL-01',
        nombre: 'Alfa',
        liderId: 101,
        integranteIds: [102],
        vehiculoId: 31,
      },
    ],
    vehiculos: [
      {
        id: 30,
        placa: 'DEM-100',
        marca: 'Marca',
        modelo: 'Uno',
        baseCodigo: 'CTL',
        otraBase: false,
      },
      {
        id: 31,
        placa: 'DEM-101',
        marca: 'Marca',
        modelo: 'Dos',
        baseCodigo: 'CTL',
        otraBase: false,
      },
    ],
    personas: [
      personaPrueba(101, 'Rosa Quispe', { cuadrilla: { id: 5, codigo: 'CTL-01', nombre: 'Alfa' } }),
      personaPrueba(102, 'Luis Ramos', { perfil: 'Operario' }),
      personaPrueba(201, 'Jorge Sur', {
        base: { id: 3, codigo: 'CTS', nombre: 'Sur' },
        otraBase: true,
        cuadrilla: { id: 9, codigo: 'CTS-02', nombre: null },
      }),
    ],
  });

  it('ya no pide la cuadrilla primero: lista a todo el personal con cargo, base y cuadrilla', async () => {
    const { dialogo, usuario } = abrir({}, CUADRILLAS, CON_VEHICULOS);
    expect(dialogo.queryByRole('combobox', { name: 'Cuadrilla' })).not.toBeInTheDocument();
    await completarProgramacion(dialogo, usuario, { cuadrilla: null });
    const fila = (await dialogo.findByRole('checkbox', { name: /Jorge Sur/ })).closest('li')!;
    expect(fila).toHaveTextContent('CTS');
    expect(fila).toHaveTextContent('CTS-02');
    expect(dialogo.getByRole('checkbox', { name: /Luis Ramos/ }).closest('li')).toHaveTextContent(
      'Técnico · Operario',
    );
  });

  it('arma la cuadrilla con personal de cualquier base y la envía sin cuadrilla del maestro', async () => {
    const { dialogo, enviados, usuario } = abrir({}, CUADRILLAS, CON_VEHICULOS);
    await completarProgramacion(dialogo, usuario, { cuadrilla: null });
    await usuario.click(await dialogo.findByRole('checkbox', { name: /Jorge Sur/ }));
    await usuario.click(dialogo.getByRole('checkbox', { name: /Luis Ramos/ }));
    expect(dialogo.getByText(/elegido\(s\) ·/)).toHaveTextContent(
      '2 elegido(s) · Líder: Jorge Sur · cuadrilla armada para este servicio',
    );
    // El vehículo es obligatorio cuando hay vehículos activos.
    await usuario.click(dialogo.getByRole('button', { name: 'Programar' }));
    expect(await dialogo.findByText('Elige el vehículo de la cuadrilla')).toBeInTheDocument();
    expect(enviados).toHaveLength(0);
    await usuario.selectOptions(dialogo.getByLabelText('Vehículo de la cuadrilla'), '30');
    await usuario.click(dialogo.getByRole('button', { name: 'Programar' }));
    await vi.waitFor(() => expect(enviados).toHaveLength(1));
    expect(enviados[0]).toMatchObject({
      cuadrillaId: null,
      vehiculoId: 30,
      personal: [
        { personaId: 201, esLider: true },
        { personaId: 102, esLider: false },
      ],
    });
  });

  it('precargar una cuadrilla propone su vehículo; con alguien de fuera pasa a ser armada', async () => {
    const { dialogo, enviados, usuario } = abrir({}, CUADRILLAS, CON_VEHICULOS);
    await completarProgramacion(dialogo, usuario);
    expect(dialogo.getByLabelText('Vehículo de la cuadrilla')).toHaveValue('31');
    expect(dialogo.getByText(/elegido\(s\) ·/)).toHaveTextContent('Cuadrilla CTL-01');
    // Quitar a un integrante no cambia la cuadrilla; agregar a alguien de fuera, sí.
    await usuario.click(dialogo.getByRole('checkbox', { name: /Luis Ramos/ }));
    expect(dialogo.getByLabelText(ATAJO_CUADRILLA)).toHaveValue('5');
    await usuario.click(dialogo.getByRole('checkbox', { name: /Jorge Sur/ }));
    expect(dialogo.getByLabelText(ATAJO_CUADRILLA)).toHaveValue('');
    expect(dialogo.getByText(/no es de la cuadrilla CTL-01/)).toBeInTheDocument();
    await usuario.click(dialogo.getByRole('button', { name: 'Programar' }));
    await vi.waitFor(() => expect(enviados).toHaveLength(1));
    expect(enviados[0]).toMatchObject({
      cuadrillaId: null,
      vehiculoId: 31,
      personal: [
        { personaId: 101, esLider: true },
        { personaId: 201, esLider: false },
      ],
    });
  });

  it('cada día puede llevar su propio personal', async () => {
    const { dialogo, enviados, usuario } = abrir({}, CUADRILLAS, CON_VEHICULOS);
    await completarProgramacion(dialogo, usuario, {
      dias: ['2099-01-07', '2099-01-08'],
      cantidad: 2,
    });
    await usuario.click(dialogo.getByRole('checkbox', { name: 'Cada día con su propio personal' }));
    // Cada día parte del personal ya elegido; se cambia el del segundo día.
    const dias = within(dialogo.getByRole('group', { name: 'Día del personal' }));
    await usuario.click(dias.getAllByRole('button')[1]!);
    await usuario.click(await dialogo.findByRole('checkbox', { name: /Luis Ramos/ }));
    await usuario.click(dialogo.getByRole('checkbox', { name: /Jorge Sur/ }));
    await usuario.click(dialogo.getByRole('button', { name: 'Programar' }));
    await vi.waitFor(() => expect(enviados).toHaveLength(1));
    const [envio] = enviados as { dias: Record<string, unknown>[]; personal?: unknown }[];
    expect(envio).toMatchObject({ cuadrillaId: null, vehiculoId: 31 });
    expect(envio!.personal).toBeUndefined();
    expect(envio!.dias[0]).toMatchObject({
      fecha: '2099-01-07',
      cuadrillaId: 5,
      personal: [
        { personaId: 101, esLider: true },
        { personaId: 102, esLider: false },
      ],
    });
    expect(envio!.dias[1]).toMatchObject({
      fecha: '2099-01-08',
      cuadrillaId: null,
      personal: [
        { personaId: 101, esLider: true },
        { personaId: 201, esLider: false },
      ],
    });
  });
});
