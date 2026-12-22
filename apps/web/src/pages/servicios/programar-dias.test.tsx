import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { crearQueryClient } from '@/lib/query';
import { simularApi } from '@/test/api-simulada';
import { completarProgramacion, DISPONIBILIDAD_SIMULADA, nombreDiaPrueba } from '@/test/programar';
import { DialogoProgramar } from './acciones-servicio';
import type { ServicioRef } from './servicio-comun';

// Valores ficticios: asignado el 05/01/2099 con fecha límite el 25/01/2099.
const CUADRILLAS = [{ id: 5, codigo: 'CTL-01', nombre: 'Alfa', baseId: 1 }];

function abrir(servicio: Partial<ServicioRef> = {}, cuadrillas = CUADRILLAS) {
  const enviados: Record<string, unknown>[] = [];
  simularApi({
    'GET /cuadrillas': { status: 200, cuerpo: cuadrillas },
    ...DISPONIBILIDAD_SIMULADA,
    'POST /servicios/10/programar': ({ cuerpo }) => {
      enviados.push(cuerpo as Record<string, unknown>);
      return { status: 201, cuerpo: { servicio: { id: 10 }, advertencias: [] } };
    },
  });
  render(
    <QueryClientProvider client={crearQueryClient()}>
      <DialogoProgramar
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
  const dialogo = within(screen.getByRole('dialog', { name: 'Programar servicio' }));
  return { dialogo, enviados, usuario: userEvent.setup() };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Programar servicio por días (REQ-057)', () => {
  it('muestra el plazo y solo deja marcar los días entre la asignación y la fecha límite', () => {
    const { dialogo } = abrir();
    expect(
      dialogo.getByText(/los días a trabajar del 05\/01\/2099 al 25\/01\/2099/),
    ).toBeInTheDocument();
    expect(dialogo.getByRole('checkbox', { name: nombreDiaPrueba('2099-01-04') })).toBeDisabled();
    expect(dialogo.getByRole('checkbox', { name: nombreDiaPrueba('2099-01-05') })).toBeEnabled();
    expect(dialogo.getByRole('checkbox', { name: nombreDiaPrueba('2099-01-25') })).toBeEnabled();
    expect(dialogo.getByRole('checkbox', { name: nombreDiaPrueba('2099-01-26') })).toBeDisabled();
    // Del mes de la fecha límite no se avanza.
    expect(dialogo.getByRole('button', { name: 'Mes siguiente' })).toBeDisabled();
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

  it('si la fecha límite ya pasó, avisa que no quedan días para programar', () => {
    const { dialogo } = abrir({
      fechaAsignacion: '2020-01-01T00:00:00.000Z',
      fechaLimite: '2020-02-01T00:00:00.000Z',
    });
    expect(dialogo.getByRole('alert')).toHaveTextContent('La fecha límite (01/02/2020) ya pasó');
    expect(dialogo.queryByRole('button', { name: 'Programar' })).not.toBeInTheDocument();
  });
});

describe('Turnos y cuadrilla por día (REQ-080)', () => {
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

  it('un día con otra cuadrilla: se envía su cuadrilla y el personal lo pone cada cuadrilla', async () => {
    const { dialogo, enviados, usuario } = abrir({}, [
      ...CUADRILLAS,
      { id: 6, codigo: 'CTL-02', nombre: 'Beta', baseId: 1 },
    ]);
    await completarProgramacion(dialogo, usuario, {
      dias: ['2099-01-07', '2099-01-08'],
      cantidad: 2,
    });
    await usuario.selectOptions(
      dialogo.getByLabelText(`Cuadrilla del ${nombreDiaPrueba('2099-01-08')}`),
      '6',
    );
    expect(dialogo.getByRole('status')).toHaveTextContent(
      'cada día toma el personal de su cuadrilla',
    );
    await usuario.click(dialogo.getByRole('button', { name: 'Programar' }));
    await vi.waitFor(() => expect(enviados).toHaveLength(1));
    const [envio] = enviados as { dias: Record<string, unknown>[]; personal?: unknown }[];
    expect(envio!.dias[0]).not.toHaveProperty('cuadrillaId');
    expect(envio!.dias[1]).toMatchObject({ fecha: '2099-01-08', cuadrillaId: 6 });
    expect(envio!.personal).toBeUndefined();
  });
});
