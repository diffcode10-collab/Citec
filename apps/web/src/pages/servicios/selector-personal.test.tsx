import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Integrante } from '@/lib/personal-dia';
import { crearQueryClient } from '@/lib/query';
import { simularApi } from '@/test/api-simulada';
import {
  completarProgramacion,
  DISPONIBILIDAD_SIMULADA,
  disponibilidadPrueba,
  personaPrueba,
} from '@/test/programar';
import { DialogoProgramar } from './acciones-servicio';
import { SelectorPersonal } from './selector-personal';

// Valores ficticios.
const DISPONIBILIDAD = disponibilidadPrueba({
  personas: [
    personaPrueba(101, 'Rosa Quispe'),
    personaPrueba(102, 'Luis Ramos'),
    personaPrueba(103, 'Pedro Soto', {
      ocupado: true,
      disponible: false,
      ocupaciones: [
        {
          fecha: '2099-01-20',
          servicioId: 77,
          codigoActa: 'ACTA-OTRA-1',
          horaInicio: '08:00',
          horaFin: '12:00',
        },
      ],
    }),
    personaPrueba(104, 'Ana Vela', {
      habilitado: false,
      disponible: false,
      motivosNoHabilitado: ['SCTR vencido'],
    }),
    personaPrueba(201, 'Jorge Norte', {
      base: { id: 2, codigo: 'CTN', nombre: 'Norte' },
      otraBase: true,
    }),
  ],
});

function Envoltorio({ inicial = [] }: { inicial?: Integrante[] }) {
  const [valor, setValor] = useState<Integrante[]>(inicial);
  return (
    <>
      <SelectorPersonal
        servicioId={10}
        dias={[{ fecha: '2099-01-20', horaInicio: '09:00', horaFin: '13:00' }]}
        valor={valor}
        onCambiar={setValor}
      />
      <output data-testid="valor">{JSON.stringify(valor)}</output>
    </>
  );
}

function abrirSelector(inicial?: Integrante[]) {
  const consultas: URLSearchParams[] = [];
  simularApi({
    'GET /programacion/disponibilidad': ({ consulta }) => {
      consultas.push(consulta);
      return { status: 200, cuerpo: DISPONIBILIDAD };
    },
  });
  render(
    <QueryClientProvider client={crearQueryClient()}>
      <Envoltorio inicial={inicial} />
    </QueryClientProvider>,
  );
  return { consultas, usuario: userEvent.setup() };
}

const valor = () => JSON.parse(screen.getByTestId('valor').textContent ?? '[]') as Integrante[];
const casilla = (nombre: string) => screen.getByRole('checkbox', { name: new RegExp(nombre) });

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Selector de personal (REQ-059)', () => {
  it('consulta la disponibilidad de los días con su horario', async () => {
    const { consultas } = abrirSelector();
    await screen.findByText('Rosa Quispe');
    expect(consultas[0]!.get('dias')).toBe('2099-01-20T09:00-13:00');
    expect(consultas[0]!.get('servicioId')).toBe('10');
  });

  it('muestra en gris y sin poder elegir al personal ocupado o no habilitado', async () => {
    abrirSelector();
    await screen.findByText('Pedro Soto');
    expect(casilla('Pedro Soto')).toBeDisabled();
    expect(casilla('Pedro Soto')).toHaveAccessibleDescription(
      /Asignado a otra actividad.*Acta ACTA-OTRA-1 · 20\/01 08:00–12:00/,
    );
    expect(casilla('Pedro Soto').closest('li')).toHaveClass('text-muted-foreground');
    expect(casilla('Ana Vela')).toBeDisabled();
    expect(casilla('Ana Vela')).toHaveAccessibleDescription(/No habilitado.*SCTR vencido/);
    expect(casilla('Rosa Quispe')).toBeEnabled();
  });

  it('filtra por base: empieza en la del servicio y puede mostrar todas u otra', async () => {
    const { usuario } = abrirSelector();
    await screen.findByText('Rosa Quispe');
    expect(screen.queryByText('Jorge Norte')).not.toBeInTheDocument();
    const base = screen.getByLabelText('Base');
    expect(base).toHaveValue('1');
    await usuario.selectOptions(base, 'Todas las bases');
    expect(screen.getByText('Jorge Norte')).toBeInTheDocument();
    await usuario.selectOptions(base, '2');
    expect(screen.queryByText('Rosa Quispe')).not.toBeInTheDocument();
    expect(screen.getByText('Jorge Norte')).toBeInTheDocument();
    // La búsqueda filtra por nombre.
    await usuario.selectOptions(base, 'Todas las bases');
    await usuario.type(screen.getByLabelText('Buscar'), 'ramos');
    expect(screen.getAllByRole('checkbox').map((c) => c.getAttribute('id'))).toHaveLength(1);
    expect(screen.getByText('Luis Ramos')).toBeInTheDocument();
  });

  it('el primero que se elige es el líder y se puede cambiar', async () => {
    const { usuario } = abrirSelector();
    await usuario.click(await screen.findByRole('checkbox', { name: /Luis Ramos/ }));
    await usuario.click(casilla('Rosa Quispe'));
    expect(valor()).toEqual([
      { personaId: 102, esLider: true },
      { personaId: 101, esLider: false },
    ]);
    expect(screen.getByText(/elegido\(s\)/)).toHaveTextContent('2 elegido(s) · Líder: Luis Ramos');
    await usuario.click(screen.getByRole('radio', { name: 'Líder: Rosa Quispe' }));
    expect(valor()).toEqual([
      { personaId: 102, esLider: false },
      { personaId: 101, esLider: true },
    ]);
    // Quitar al líder deja la cuadrilla sin líder.
    await usuario.click(casilla('Rosa Quispe'));
    expect(screen.getByText(/elegido\(s\)/)).toHaveTextContent('1 elegido(s) · sin líder');
  });

  it('avisa que hay que coordinar el traslado del personal de otra base con su supervisor', async () => {
    const { usuario } = abrirSelector();
    await screen.findByText('Rosa Quispe');
    await usuario.selectOptions(screen.getByLabelText('Base'), '2');
    await usuario.click(casilla('Jorge Norte'));
    expect(screen.getByText('Personal de otra base').closest('[role="status"]')).toHaveTextContent(
      'Jorge Norte es de la base Norte: coordina su traslado con el supervisor Supervisor Ficticio',
    );
    // Sigue a la vista aunque se vuelva a la base del servicio.
    await usuario.selectOptions(screen.getByLabelText('Base'), '1');
    expect(casilla('Jorge Norte')).toBeChecked();
  });

  it('quita de la selección a quien ya no está disponible esos días', async () => {
    abrirSelector([
      { personaId: 101, esLider: true },
      { personaId: 103, esLider: false },
    ]);
    expect(await screen.findByText(/Se quitó a Pedro Soto/)).toBeInTheDocument();
    expect(valor()).toEqual([{ personaId: 101, esLider: true }]);
  });
});

describe('Programar servicio con el personal (REQ-059)', () => {
  function abrirDialogo() {
    const enviados: Record<string, unknown>[] = [];
    simularApi({
      'GET /cuadrillas': {
        status: 200,
        cuerpo: [{ id: 5, codigo: 'CTL-01', nombre: 'Alfa', baseId: 1 }],
      },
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
          }}
          onCerrar={vi.fn()}
        />
      </QueryClientProvider>,
    );
    const dialogo = within(screen.getByRole('dialog', { name: 'Programar servicio' }));
    return { dialogo, enviados, usuario: userEvent.setup() };
  }

  it('la cuadrilla precarga a su personal libre y se envía con el líder', async () => {
    const { dialogo, enviados, usuario } = abrirDialogo();
    expect(dialogo.getByText(/Elige primero los días/)).toBeInTheDocument();
    await completarProgramacion(dialogo, usuario);
    await usuario.click(dialogo.getByRole('button', { name: 'Programar' }));
    await vi.waitFor(() => expect(enviados).toHaveLength(1));
    expect(enviados[0]!.personal).toEqual([
      { personaId: 101, esLider: true },
      { personaId: 102, esLider: false },
    ]);
  });

  it('no envía sin líder', async () => {
    const { dialogo, enviados, usuario } = abrirDialogo();
    await completarProgramacion(dialogo, usuario);
    await usuario.click(dialogo.getByRole('checkbox', { name: /Rosa Quispe/ }));
    await usuario.click(dialogo.getByRole('button', { name: 'Programar' }));
    expect(await dialogo.findByText('Marca al líder')).toBeInTheDocument();
    expect(enviados).toHaveLength(0);
  });
});
