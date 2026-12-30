import { createMemoryHistory } from '@tanstack/react-router';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { App } from '@/App';
import { crearQueryClient } from '@/lib/query';
import { crearRouter } from '@/router';
import { simularApi, USUARIO_DE_PRUEBA } from '@/test/api-simulada';

// Valores ficticios. Semana lejana: «Semana anterior» depende de la fecha de hoy.
const servicio = (id: number, datos = {}) => ({
  id,
  codigoActa: `ACTA-000${id}`,
  instalacion: { id: 100 + id, numero: `00077${id}`, razonSocial: 'Cliente Ficticio S.A.' },
  actividad: { codigo: 'MANT', nombre: 'Mantenimiento' },
  prioridad: null,
  zona: 'Zona Ficticia',
  fechaAsignacion: '2030-01-01',
  fechaLimite: '2030-01-09',
  riesgo: null,
  ...datos,
});

const PLAN = {
  semana: { desde: '2030-01-07', hasta: '2030-01-13' },
  dias: ['2030-01-07', '2030-01-08', '2030-01-09', '2030-01-10', '2030-01-11', '2030-01-12'],
  horario: { horaInicio: '07:00', horaFin: '18:00' },
  cuadrillas: [
    { id: 20, codigo: 'CTL-01', nombre: null, capacidad: 2, ocupacion: [] },
    { id: 21, codigo: 'CTL-02', nombre: null, capacidad: 2, ocupacion: [] },
  ],
  propuestos: [
    {
      servicio: servicio(1),
      fecha: '2030-01-07',
      cuadrillaId: 20,
      horaInicio: '07:00',
      horaFin: '12:30',
      razones: ['Vence el 09/01/2030', 'Primer día con cupo dentro de su plazo'],
      material: { estado: 'COMPLETO', faltantes: [], porVerificar: [] },
    },
    {
      servicio: servicio(2, {
        riesgo: { reprogramaciones: 2, causas: ['La instalación tiene 2 reprogramaciones'] },
      }),
      fecha: '2030-01-08',
      cuadrillaId: 20,
      horaInicio: '07:00',
      horaFin: '12:30',
      razones: ['Vence el 09/01/2030'],
      material: {
        estado: 'FALTA',
        faltantes: [{ descripcion: 'Válvula demo', unidad: 'und', falta: '2' }],
        porVerificar: [],
      },
    },
  ],
  fuera: [{ motivo: 'SIN_PREVALORIZACION', servicio: servicio(3) }],
};

function abrir(
  respuesta: object = {
    programados: [
      { servicioId: 1, codigoActa: 'ACTA-0001', advertencias: [] },
      { servicioId: 2, codigoActa: 'ACTA-0002', advertencias: [] },
    ],
    rechazados: [],
  },
  rol = 'COORDINACION',
  bases: object[] = [{ id: 2, codigo: 'CTL', nombre: 'Lima' }],
) {
  const enviados: unknown[] = [];
  const consultas: string[] = [];
  simularApi({
    'POST /auth/refresh': {
      status: 200,
      cuerpo: { accessToken: 'token', usuario: { ...USUARIO_DE_PRUEBA, rol } },
    },
    'GET /bases': { status: 200, cuerpo: bases },
    'GET /programacion/plan-semanal': ({ consulta }) => {
      consultas.push(consulta.toString());
      return { status: 200, cuerpo: PLAN };
    },
    'POST /programacion/plan-semanal': ({ cuerpo }) => {
      enviados.push(cuerpo);
      return { status: 200, cuerpo: respuesta };
    },
  });
  const router = crearRouter({
    history: createMemoryHistory({ initialEntries: ['/programacion/plan-semanal'] }),
  });
  render(<App router={router} queryClient={crearQueryClient()} />);
  return { enviados, consultas };
}

describe('Plan semanal propuesto (REQ-115)', () => {
  it('arranca en todas las bases, con una propuesta por cada una (REQ-143)', async () => {
    const { consultas } = abrir(undefined, 'COORDINACION', [
      { id: 2, codigo: 'CTL', nombre: 'Lima' },
      { id: 3, codigo: 'CTS', nombre: 'Sur' },
    ]);
    expect(await screen.findByRole('combobox', { name: 'Base' })).toHaveTextContent(
      'Todas las bases',
    );
    for (const nombre of ['Lima', 'Sur']) {
      const seccion = within(await screen.findByRole('region', { name: nombre }));
      expect(await seccion.findByRole('region', { name: 'Plan propuesto' })).toBeInTheDocument();
    }
    // La semana se cambia una sola vez para todas.
    expect(screen.getAllByRole('button', { name: 'Semana siguiente' })).toHaveLength(1);
    expect(new Set(consultas)).toEqual(new Set(['baseId=2', 'baseId=3']));
  });

  it('muestra la propuesta con sus razones y por qué otros quedan fuera', async () => {
    const { enviados } = abrir();
    const tabla = within(await screen.findByRole('region', { name: 'Plan propuesto' }));
    expect(tabla.getByText('Primer día con cupo dentro de su plazo')).toBeInTheDocument();
    // REQ-127: si alcanza el material o qué falta.
    expect(tabla.getByText('Material completo')).toBeInTheDocument();
    expect(tabla.getByText('Falta material: Válvula demo (2 und)')).toBeInTheDocument();
    expect(screen.getByText(/1 sin material suficiente/)).toBeInTheDocument();
    expect(tabla.getByLabelText('Día de ACTA-0001')).toHaveValue('2030-01-07');
    expect(tabla.getByTitle('La instalación tiene 2 reprogramaciones')).toBeInTheDocument();
    expect(screen.getByText('Fuera de la propuesta (1)')).toBeInTheDocument();
    expect(screen.getByText('Sin prevalorización cerrada')).toBeInTheDocument();
    expect(enviados).toEqual([]);
  });

  it('ajusta el día, busca una franja libre y programa solo lo que queda incluido', async () => {
    const { enviados } = abrir();
    const user = userEvent.setup();
    const dia = await screen.findByLabelText('Día de ACTA-0002');
    // Al pasar al lunes, la mañana ya la ocupa el otro servicio: toma la franja de la tarde.
    fireEvent.change(dia, { target: { value: '2030-01-07' } });
    expect(screen.getByLabelText('Inicio de ACTA-0002')).toHaveValue('12:30');
    expect(screen.getByText('Cambiado por ti')).toBeInTheDocument();
    await user.click(screen.getByLabelText('Incluir ACTA-0001'));
    await user.click(screen.getByRole('button', { name: 'Programar 1 servicio' }));
    // Nada se envía hasta confirmar.
    expect(enviados).toEqual([]);
    const dialogo = within(await screen.findByRole('dialog'));
    await user.click(dialogo.getByRole('button', { name: 'Programar' }));
    await screen.findByText('2 servicios programados');
    expect(enviados).toEqual([
      {
        servicios: [
          {
            servicioId: 2,
            fecha: '2030-01-07',
            cuadrillaId: 20,
            horaInicio: '12:30',
            horaFin: '18:00',
          },
        ],
      },
    ]);
  });

  it('un día que pasa la fecha límite se avisa; uno antes de la asignación no se confirma', async () => {
    const { enviados } = abrir();
    const user = userEvent.setup();
    const dia = await screen.findByLabelText('Día de ACTA-0001');
    fireEvent.change(dia, { target: { value: '2030-01-10' } });
    expect(screen.getByText('Pasa su fecha límite (09/01/2030)')).toBeInTheDocument();
    expect(dia).not.toHaveAttribute('aria-invalid');
    fireEvent.change(dia, { target: { value: '2000-01-01' } });
    expect(dia).toHaveAttribute('aria-invalid', 'true');
    await user.click(screen.getByRole('button', { name: 'Programar 2 servicios' }));
    expect(screen.getByRole('alert')).toHaveTextContent('ACTA-0001');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(enviados).toEqual([]);
  });

  it('dice qué servicios no se programaron y vuelve a pedir la propuesta', async () => {
    const { consultas } = abrir({
      programados: [
        { servicioId: 1, codigoActa: 'ACTA-0001', advertencias: ['Falta personal disponible'] },
      ],
      rechazados: [{ servicioId: 2, mensaje: 'Ya no está pendiente: alguien lo programó' }],
    });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Programar 2 servicios' }));
    await user.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Programar' }),
    );
    expect(await screen.findByText('No se programaron')).toBeInTheDocument();
    expect(screen.getByText(/alguien lo programó/)).toBeInTheDocument();
    expect(screen.getByText(/Falta personal disponible/)).toBeInTheDocument();
    expect(consultas.length).toBeGreaterThan(1);
  });
});
