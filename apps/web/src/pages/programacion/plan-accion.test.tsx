import { createMemoryHistory } from '@tanstack/react-router';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { App } from '@/App';
import { crearQueryClient } from '@/lib/query';
import { crearRouter } from '@/router';
import { simularApi, USUARIO_DE_PRUEBA } from '@/test/api-simulada';

// Valores ficticios.
const BASES = [
  { id: 1, codigo: 'CTN', nombre: 'Norte' },
  { id: 2, codigo: 'CTL', nombre: 'Lima' },
];

const comun = {
  prioridad: null,
  instalacion: { id: 3, numero: '000777', razonSocial: 'Cliente Ficticio S.A.' },
  base: { id: 2, codigo: 'CTL', nombre: 'Lima' },
  actividad: { codigo: 'MANT', nombre: 'Mantenimiento' },
  cuadrilla: { id: 20, codigo: 'CTL-01', nombre: null },
  motivoSinPlan: false,
};

const PLAN = {
  fecha: '2026-12-17',
  umbrales: { supervisor: 2, gerencia: 3 },
  totales: {
    requierenAccion: 2,
    reprogramadosAbiertos: 1,
    sinMotivo: 1,
    conEscalamiento: 1,
    vencidos: 1,
    programacionVencida: 0,
    fueraDePlazo: 1,
    totalReprogramaciones: 3,
  },
  porCausa: [
    { motivoId: 40, nombre: 'Cliente no disponible', categoria: 'CLIENTE_FINAL', cantidad: 2 },
    { motivoId: 41, nombre: 'Falta de material', categoria: 'CITEC_INTERNO', cantidad: 1 },
  ],
  servicios: [
    {
      ...comun,
      id: 10,
      codigoActa: 'ACTA-CTL-0001',
      estado: 'REPROGRAMADO',
      fechaLimite: '2026-12-31T00:00:00.000Z',
      fechaProgramada: '2026-12-26T00:00:00.000Z',
      reprogramaciones: 3,
      situaciones: ['REPROGRAMADO'],
      escalamiento: 'GERENCIA',
      motivo: { id: 40, nombre: 'Cliente no disponible' },
      categoria: 'CLIENTE_FINAL',
      responsable: 'Coordinador CITEC',
      accionSugerida: 'Coordinar una nueva fecha con el cliente',
      plazoDias: 3,
      fechaMaxima: '2026-12-20',
      fueraDePlazo: true,
      ultimaReprogramacion: {
        fecha: '2026-12-16',
        fechaMovida: '2026-12-17',
        accionTomada: 'El cliente confirmó por teléfono',
      },
    },
    {
      ...comun,
      id: 11,
      codigoActa: 'ACTA-CTL-0002',
      estado: 'PENDIENTE',
      fechaLimite: '2026-12-10T00:00:00.000Z',
      fechaProgramada: null,
      reprogramaciones: 0,
      cuadrilla: null,
      situaciones: ['VENCIDO'],
      escalamiento: null,
      motivo: null,
      categoria: null,
      responsable: null,
      accionSugerida: 'Programar el servicio o coordinar una nueva fecha límite con Solgas',
      plazoDias: null,
      fechaMaxima: null,
      fueraDePlazo: false,
      ultimaReprogramacion: null,
    },
  ],
};

function abrir(usuario: Record<string, unknown> = { ...USUARIO_DE_PRUEBA, rol: 'COORDINACION' }) {
  const consultas: string[] = [];
  simularApi({
    'POST /auth/refresh': { status: 200, cuerpo: { accessToken: 'token', usuario } },
    'GET /bases': { status: 200, cuerpo: BASES },
    'GET /programacion/plan-accion': ({ consulta }) => {
      consultas.push(consulta.toString());
      return { status: 200, cuerpo: PLAN };
    },
  });
  const router = crearRouter({
    history: createMemoryHistory({ initialEntries: ['/programacion/plan-accion'] }),
  });
  render(<App router={router} queryClient={crearQueryClient()} />);
  return consultas;
}

describe('Plan de acción (REQ-064)', () => {
  it('lista lo que requiere acción con su plan, escalamiento y fecha máxima', async () => {
    abrir();

    expect(await screen.findByRole('heading', { name: 'Plan de acción' })).toBeInTheDocument();
    expect(
      await screen.findByText(/Se escala al supervisor de Solgas desde la 2\.ª reprogramación/),
    ).toBeInTheDocument();
    const tabla = within(
      await screen.findByRole('region', { name: 'Servicios que requieren acción' }),
    );
    const fila = within((await tabla.findByText('ACTA-CTL-0001')).closest('tr')!);
    expect(fila.getByRole('link', { name: 'ACTA-CTL-0001' })).toHaveAttribute(
      'href',
      '/servicios/10',
    );
    expect(fila.getByText('Reprogramado ×3')).toBeInTheDocument();
    expect(fila.getByText('Coordinar una nueva fecha con el cliente')).toBeInTheDocument();
    expect(fila.getByText('Motivo: Cliente no disponible · Cliente final')).toBeInTheDocument();
    expect(fila.getByText('Coordinador CITEC')).toBeInTheDocument();
    expect(fila.getByText('20/12/2026')).toBeInTheDocument();
    expect(fila.getByText('Fuera de plazo')).toBeInTheDocument();
    expect(fila.getByText('Escalar a Gerencia')).toBeInTheDocument();
    expect(fila.getByText('El cliente confirmó por teléfono')).toBeInTheDocument();

    const vencido = within(tabla.getByText('ACTA-CTL-0002').closest('tr')!);
    expect(vencido.getByText('Vencido')).toBeInTheDocument();
    expect(vencido.getByText('Sin reprogramaciones')).toBeInTheDocument();

    // Reprogramaciones por causa: barras con su tabla accesible.
    const grafico = within(screen.getByRole('figure', { name: /Reprogramaciones por causa/ }));
    expect(grafico.getByRole('rowheader', { name: /Cliente no disponible/ })).toBeInTheDocument();
    expect(
      grafico.getByText('3 reprogramaciones de los servicios que requieren acción', {
        exact: false,
      }),
    ).toBeInTheDocument();
  });

  it('los totales filtran la lista y la base se envía a la API', async () => {
    const consultas = abrir();
    const usuario = userEvent.setup();
    const totales = within(await screen.findByRole('group', { name: /Totales/ }));
    const vencidos = await totales.findByRole('button', { name: /Vencidos/ });
    expect(vencidos).toHaveTextContent('1');

    await usuario.click(vencidos);
    expect(vencidos).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByText('ACTA-CTL-0001')).not.toBeInTheDocument();
    expect(screen.getByText('ACTA-CTL-0002')).toBeInTheDocument();

    // Sin servicios en esa situación: se explica y se puede volver a ver todos.
    await usuario.click(totales.getByRole('button', { name: /Programación vencida/ }));
    expect(await screen.findByText('Sin servicios en «programación vencida»')).toBeInTheDocument();
    await usuario.click(screen.getByRole('button', { name: 'Ver todos' }));
    expect(await screen.findByText('ACTA-CTL-0001')).toBeInTheDocument();

    await usuario.click(screen.getByRole('combobox', { name: 'Base' }));
    await usuario.click(await screen.findByRole('option', { name: 'Lima' }));
    await screen.findByText('ACTA-CTL-0001');
    expect(consultas).toContain('baseId=2');
  });
});
