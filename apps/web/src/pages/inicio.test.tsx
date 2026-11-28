import { createMemoryHistory } from '@tanstack/react-router';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { App } from '@/App';
import { crearQueryClient } from '@/lib/query';
import { crearRouter } from '@/router';
import { simularApi, USUARIO_DE_PRUEBA } from '@/test/api-simulada';

const BASES = [
  { id: 1, codigo: 'CTN', nombre: 'Norte' },
  { id: 2, codigo: 'CTL', nombre: 'Lima' },
  { id: 3, codigo: 'CTS', nombre: 'Sur' },
];

/** Tablero con las tres bases (lo que ve Gerencia / Coordinación). Conteos distintos entre sí. */
const TABLERO_TODAS = {
  fecha: '2026-11-27',
  bases: BASES,
  total: 42,
  serviciosHoy: 13,
  porEstado: {
    PENDIENTE: 7,
    PROGRAMADO: 11,
    REPROGRAMADO: 3,
    EJECUTADO: 15,
    OBSERVADO: 4,
    CANCELADO: 2,
  },
  programadosHoy: 9,
  alertas: { vencidos: 6, porVencer: 8 },
};

/** Tablero de un analista: el backend solo devuelve su base. Conteos distintos a los KPI. */
const TABLERO_ANALISTA = {
  fecha: '2026-11-27',
  bases: [{ id: 2, codigo: 'CTL', nombre: 'Lima' }],
  total: 12,
  serviciosHoy: 11,
  porEstado: {
    PENDIENTE: 5,
    PROGRAMADO: 7,
    REPROGRAMADO: 3,
    EJECUTADO: 9,
    OBSERVADO: 6,
    CANCELADO: 0,
  },
  programadosHoy: 4,
  alertas: { vencidos: 1, porVencer: 2 },
};

function abrir(
  usuario: typeof USUARIO_DE_PRUEBA | Record<string, unknown>,
  tablero: typeof TABLERO_TODAS | typeof TABLERO_ANALISTA,
) {
  simularApi({
    'POST /auth/refresh': { status: 200, cuerpo: { accessToken: 'token', usuario } },
    'GET /tablero': { status: 200, cuerpo: tablero },
    'GET /alertas': { status: 200, cuerpo: [] },
  });
  const router = crearRouter({ history: createMemoryHistory({ initialEntries: ['/'] }) });
  render(<App router={router} queryClient={crearQueryClient()} />);
}

describe('Panel de inicio', () => {
  it('muestra los indicadores del día (servicios de hoy, por ejecutar y alertas)', async () => {
    abrir({ ...USUARIO_DE_PRUEBA, rol: 'GERENCIA' }, TABLERO_TODAS);

    const indicadores = within(await screen.findByRole('region', { name: 'Indicadores del día' }));
    const valorDe = (titulo: string) =>
      indicadores.getByText(titulo).closest('[data-slot="card"]')?.textContent;
    // «Servicios del día» son los de hoy (serviciosHoy), no el total de la bolsa (42).
    expect(valorDe('Servicios del día')).toContain('13');
    expect(valorDe('Por ejecutar hoy')).toContain('9');
    expect(valorDe('Vencidos')).toContain('6');
    expect(valorDe('Por vencer')).toContain('8');
    expect(indicadores.queryByText('42')).not.toBeInTheDocument();
  });

  it('dibuja el gráfico de servicios por estado con el conteo de cada estado', async () => {
    abrir({ ...USUARIO_DE_PRUEBA, rol: 'GERENCIA' }, TABLERO_TODAS);

    const figura = await screen.findByRole('figure', { name: 'Servicios por estado' });
    const grafico = within(figura);
    // Cada estado aparece con su etiqueta (texto, no solo color) y su conteo.
    const esperado: Array<[string, string]> = [
      ['Ejecutado', '15'],
      ['Programado', '11'],
      ['Pendiente', '7'],
      ['Reprogramado', '3'],
      ['Observado', '4'],
      ['Cancelado', '2'],
    ];
    for (const [etiqueta, conteo] of esperado) {
      expect(grafico.getByText(etiqueta, { selector: 'span[data-estado]' })).toBeInTheDocument();
      expect(grafico.getByText(conteo)).toBeInTheDocument();
    }
  });

  it('Gerencia ve el selector de base con «Todas» y las tres bases', async () => {
    abrir({ ...USUARIO_DE_PRUEBA, rol: 'GERENCIA' }, TABLERO_TODAS);

    const selector = await screen.findByRole('combobox', { name: 'Base' });
    // Sin filtro: muestra «Todas las bases» por defecto.
    expect(selector).toHaveTextContent('Todas las bases');

    await userEvent.click(selector);
    expect(await screen.findByRole('option', { name: 'Norte' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Lima' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Sur' })).toBeInTheDocument();
  });

  it('un analista no ve el selector para elegir otras bases: solo su base', async () => {
    // USUARIO_DE_PRUEBA es ANALISTA con una sola base (CTL); el backend solo devuelve esa.
    abrir(USUARIO_DE_PRUEBA, TABLERO_ANALISTA);

    expect(await screen.findByRole('heading', { name: 'Inicio' })).toBeInTheDocument();
    expect(await screen.findByText('Servicios del día')).toBeInTheDocument();
    expect(screen.getByText('11')).toBeInTheDocument();
    // Su base se muestra como etiqueta, sin posibilidad de elegir otras.
    expect(screen.getByText('Lima')).toBeInTheDocument();
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    expect(screen.queryByText('Todas las bases')).not.toBeInTheDocument();
    expect(screen.queryByText('Norte')).not.toBeInTheDocument();
    expect(screen.queryByText('Sur')).not.toBeInTheDocument();
  });
});
