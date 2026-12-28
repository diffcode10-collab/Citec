import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { crearQueryClient } from '@/lib/query';
import { simularApi } from '@/test/api-simulada';
import { ServiciosPorAtender } from './inicio-atencion';

vi.mock('@tanstack/react-router', () => ({
  Link: ({
    to,
    params,
    children,
  }: {
    to: string;
    params: { servicioId: string };
    children: React.ReactNode;
  }) => <a href={to.replace('$servicioId', params.servicioId)}>{children}</a>,
}));

const alerta = (id: number, tipo: string, detalle: string) => ({
  tipo,
  desde: '2026-12-28',
  hora: tipo === 'SIN_INICIO' ? '08:00' : null,
  detalle,
  servicio: {
    id,
    codigoActa: `ACTA-${id}`,
    instalacion: { numero: `INS-${id}`, razonSocial: 'Cliente ficticio' },
    base: { id: 2, codigo: 'CTL', nombre: 'Lima' },
    actividad: { nombre: 'Actividad ficticia' },
  },
});

function abrir(alertas: unknown[]) {
  simularApi({ 'GET /alertas/atencion': { status: 200, cuerpo: alertas } });
  return render(
    <QueryClientProvider client={crearQueryClient()}>
      <ServiciosPorAtender />
    </QueryClientProvider>,
  );
}

describe('Servicios por atender en el inicio (REQ-120)', () => {
  it('separa por tipo y cada alerta abre su servicio', async () => {
    abrir([
      alerta(1, 'SIN_INICIO', 'No se registró el inicio'),
      ...[2, 3, 4, 5, 6, 7, 8].map((id) => alerta(id, 'ACTA_PENDIENTE', 'Vence hoy')),
    ]);
    expect(await screen.findByRole('link', { name: 'ACTA-1' })).toHaveAttribute(
      'href',
      '/servicios/1',
    );
    expect(screen.getByText(/programado el .* a las 08:00/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Sin evidencias/ })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Acta pendiente/ }));
    expect(screen.queryByText('ACTA-1')).not.toBeInTheDocument();
    expect(screen.queryByText('ACTA-8')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Ver los 7 servicios' }));
    expect(screen.getByText('ACTA-8')).toBeInTheDocument();
  });

  it('no ocupa lugar si no hay nada que atender', async () => {
    const { container } = abrir([]);
    await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });
});
