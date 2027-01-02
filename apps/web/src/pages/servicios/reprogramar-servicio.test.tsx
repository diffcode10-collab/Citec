import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { simularApi } from '@/test/api-simulada';
import { ReprogramarServicio } from './reprogramar-servicio';

const dia = (id: number, numero: number, fecha: string, extra: object = {}) => ({
  id,
  servicioId: 10,
  numero,
  fecha: `${fecha}T00:00:00.000Z`,
  horaInicio: '08:00',
  horaFin: '17:00',
  estado: 'PROGRAMADO',
  ...extra,
});

const SERVICIO = {
  id: 10,
  baseId: 1,
  codigoActa: 'ACTA-FICTICIA-1',
  fechaAsignacion: '2099-03-01T00:00:00.000Z',
  fechaLimite: '2099-03-20T00:00:00.000Z',
};

function abrir(
  dias: object[] = [
    dia(1, 1, '2099-03-09', { estado: 'EJECUTADO' }),
    dia(2, 2, '2099-03-10'),
    dia(3, 3, '2099-03-11'),
    dia(4, 4, '2099-03-12'),
  ],
) {
  const enviados: unknown[] = [];
  simularApi({
    'GET /servicios/10/dias': { status: 200, cuerpo: dias },
    'GET /catalogos/MOTIVO_REPROGRAMACION': {
      status: 200,
      cuerpo: [
        {
          id: 40,
          tipo: 'MOTIVO_REPROGRAMACION',
          codigo: 'CLI',
          nombre: 'Cliente no disponible',
          activo: true,
          accion: null,
        },
      ],
    },
    'POST /servicios/10/reprogramar': ({ cuerpo }) => {
      enviados.push(cuerpo);
      return { status: 201, cuerpo: { advertencias: [] } };
    },
  });
  const onCerrar = vi.fn();
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <ReprogramarServicio servicio={SERVICIO} onCerrar={onCerrar} />
    </QueryClientProvider>,
  );
  return { enviados, onCerrar, usuario: userEvent.setup() };
}

const fila = (numero: number) =>
  within(screen.getByRole('group', { name: RegExp(`día ${numero} `) }));
const poner = (numero: number, fecha: string) =>
  fireEvent.change(fila(numero).getByLabelText('Nueva fecha'), { target: { value: fecha } });

async function completarAcuerdo(usuario: ReturnType<typeof userEvent.setup>) {
  await usuario.click(screen.getByRole('combobox', { name: 'Motivo' }));
  await usuario.click(await screen.findByRole('option', { name: 'Cliente no disponible' }));
  await usuario.type(screen.getByLabelText('Acción tomada o compromiso'), 'Fechas acordadas');
}

describe('Reprogramar servicio (REQ-161)', () => {
  it('mueve todos los días pendientes de una vez y deja ajustar cada fecha', async () => {
    const { enviados, onCerrar, usuario } = abrir();
    const lista = await screen.findByRole('list', { name: 'Días que se pueden mover' });
    // El día ejecutado no se ofrece.
    expect(within(lista).getAllByRole('listitem')).toHaveLength(3);
    expect(screen.getByText('Aún no cambia ningún día')).toBeInTheDocument();

    const cantidad = screen.getByLabelText('Mover todos los días');
    await usuario.clear(cantidad);
    // Enter aplica a todos; no envía el formulario.
    await usuario.type(cantidad, '1{Enter}');
    expect(fila(2).getByLabelText('Nueva fecha')).toHaveValue('2099-03-11');
    expect(fila(3).getByLabelText('Nueva fecha')).toHaveValue('2099-03-12');
    expect(fila(4).getByLabelText('Nueva fecha')).toHaveValue('2099-03-13');
    // Se avisa que el rango tentativo va con ellos; si alguno queda en su fecha, no.
    expect(screen.getByText(/días se mueven, junto con el rango tentativo/)).toBeInTheDocument();
    poner(4, '2099-03-12');
    expect(screen.queryByText(/rango tentativo/)).not.toBeInTheDocument();
    poner(4, '2099-03-16');
    fireEvent.change(fila(3).getByLabelText('Inicio'), { target: { value: '10:00' } });
    await completarAcuerdo(usuario);
    await usuario.click(screen.getByRole('button', { name: 'Reprogramar' }));

    await waitFor(() => expect(onCerrar).toHaveBeenCalled());
    expect(enviados).toEqual([
      {
        dias: [
          { diaId: 2, fecha: '2099-03-11' },
          { diaId: 3, fecha: '2099-03-12', horaInicio: '10:00', horaFin: '17:00' },
          { diaId: 4, fecha: '2099-03-16' },
        ],
        motivoId: 40,
        accionTomada: 'Fechas acordadas',
      },
    ]);
  });

  it('envía solo los días que cambian', async () => {
    const { enviados, usuario } = abrir();
    await screen.findByRole('list', { name: 'Días que se pueden mover' });
    poner(3, '2099-03-18');
    await completarAcuerdo(usuario);
    await usuario.click(screen.getByRole('button', { name: 'Reprogramar' }));
    await waitFor(() => expect(enviados).toHaveLength(1));
    expect(enviados[0]).toMatchObject({ dias: [{ diaId: 3, fecha: '2099-03-18' }] });
  });

  it('no envía sin cambios ni con dos días en la misma fecha', async () => {
    const { enviados, usuario } = abrir();
    await screen.findByRole('list', { name: 'Días que se pueden mover' });
    await completarAcuerdo(usuario);
    await usuario.click(screen.getByRole('button', { name: 'Reprogramar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('al menos un día');

    // El día 12/03 sigue en el plan: no se puede repetir.
    poner(2, '2099-03-12');
    expect(fila(2).getByText('Otro día tiene esta fecha')).toBeInTheDocument();
    await usuario.click(screen.getByRole('button', { name: 'Reprogramar' }));
    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent('ya tiene programado el día 12/03'),
    );
    expect(enviados).toHaveLength(0);
  });

  it('avisa si una fecha pasa la límite y explica cuando no queda nada por mover', async () => {
    abrir();
    await screen.findByRole('list', { name: 'Días que se pueden mover' });
    poner(4, '2099-03-25');
    expect(screen.getByRole('status')).toHaveTextContent(
      'El día 25/03 pasa la fecha límite (20/03/2099)',
    );
  });

  it('sin días por empezar lo dice y no ofrece el formulario', async () => {
    abrir([dia(1, 1, '2099-03-09', { estado: 'EJECUTADO' })]);
    expect(await screen.findByText(/no tiene días por empezar/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reprogramar' })).not.toBeInTheDocument();
  });
});
