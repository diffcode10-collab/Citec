import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { crearQueryClient } from '@/lib/query';
import { simularApi } from '@/test/api-simulada';
import { DocumentosPorVencer } from './inicio-documentos';

vi.mock('@tanstack/react-router', () => ({
  Link: ({ to, children }: { to: string; children: React.ReactNode }) => (
    <a href={to}>{children}</a>
  ),
}));

const persona = (id: number, dias: number) => ({
  id,
  nombres: `Persona ${id}`,
  apellidos: 'Ficticia',
  base: { id: 2, codigo: 'CTL', nombre: 'Lima' },
  documentos: [
    {
      campo: 'sctrVence',
      nombre: 'SCTR',
      nivel: dias < 0 ? 'VENCIDO' : 'ALERTA',
      dias,
      umbral: null,
      vence: '2027-01-04',
    },
  ],
});

function abrir(personas: unknown[]) {
  simularApi({ 'GET /alertas/documentos': { status: 200, cuerpo: personas } });
  render(
    <QueryClientProvider client={crearQueryClient()}>
      <DocumentosPorVencer />
    </QueryClientProvider>,
  );
}

describe('Documentos del personal en el inicio (REQ-111)', () => {
  it('lista a las personas con su plazo y permite ver todas', async () => {
    abrir([persona(1, -3), ...[2, 3, 4, 5, 6, 7].map((id) => persona(id, id))]);
    expect(
      await screen.findByRole('heading', { name: /Documentos del personal por vencer \(7/ }),
    ).toBeInTheDocument();
    expect(screen.getByText(/vencido hace 3 días/)).toBeInTheDocument();
    expect(screen.queryByText('Persona 7 Ficticia')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Ver las 7 personas' }));
    expect(screen.getByText('Persona 7 Ficticia')).toBeInTheDocument();
  });

  it('sin nada por vencer no ocupa lugar', async () => {
    abrir([]);
    await new Promise((listo) => setTimeout(listo, 50));
    expect(screen.queryByRole('heading')).not.toBeInTheDocument();
  });
});
