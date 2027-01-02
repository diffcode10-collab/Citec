import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { crearQueryClient } from '@/lib/query';
import type { LineaValorizacion } from '@/lib/valorizacion';
import { simularApi } from '@/test/api-simulada';
import { GruaContratada } from './grua-contratada';

const sesion = vi.hoisted(() => ({ rol: 'GERENCIA' }));
vi.mock('@/lib/auth', () => ({ useAuth: () => ({ usuario: { rol: sesion.rol } }) }));

// Valores ficticios.
const LINEA = {
  id: 9,
  seccion: 'GRUA',
  tipoContratacion: 'GRUA',
  descripcion: 'Alquiler de grúa ficticia',
  proveedor: 'Grúas Ficticias',
  realizada: null,
} as unknown as LineaValorizacion;
const PENDIENTE = {
  pedida: { descripciones: ['Alquiler de grúa ficticia'], detalle: null },
  contratacion: null,
};
const CONTRATADA = {
  ...PENDIENTE,
  contratacion: {
    en: '2026-12-30T15:00:00.000Z',
    por: { id: 1, nombre: 'Gerente Demo' },
    proveedor: 'Grúas Uno',
    nota: null,
  },
};

function montar(grua: object, { lineas = [LINEA], anulado = false } = {}) {
  const enviados: unknown[] = [];
  const simulacion = simularApi({
    'GET /servicios/10/grua': { status: 200, cuerpo: grua },
    'PUT /servicios/10/grua/contratacion': ({ cuerpo }) => {
      enviados.push(cuerpo);
      const { contratada } = cuerpo as { contratada: boolean };
      return { status: 200, cuerpo: contratada ? CONTRATADA : PENDIENTE };
    },
  });
  render(
    <QueryClientProvider client={crearQueryClient()}>
      <GruaContratada servicioId={10} anulado={anulado} lineas={lineas} />
    </QueryClientProvider>,
  );
  return { enviados, simulacion };
}

describe('Grúa contratada en B.3 (REQ-147)', () => {
  beforeEach(() => {
    sesion.rol = 'GERENCIA';
  });

  it('marca la grúa que pide la ficha y propone el proveedor de su línea', async () => {
    const user = userEvent.setup();
    const { enviados } = montar(PENDIENTE);
    expect(await screen.findByText('Grúa por contratar')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Marcar como contratada' }));
    const dialogo = within(await screen.findByRole('dialog'));
    expect(dialogo.getByLabelText('Proveedor (opcional)')).toHaveValue('Grúas Ficticias');
    await user.type(dialogo.getByLabelText('Nota (opcional)'), 'Llega a las 8');
    await user.click(dialogo.getByRole('button', { name: 'Marcar como contratada' }));
    expect(await screen.findByText('Grúa contratada con Grúas Uno')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(enviados).toEqual([
      { contratada: true, proveedor: 'Grúas Ficticias', nota: 'Llega a las 8' },
    ]);
  });

  it('dice quién la contrató y pide motivo para quitar la marca', async () => {
    const user = userEvent.setup();
    const { enviados } = montar(CONTRATADA);
    expect(await screen.findByText(/Gerente Demo/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Quitar marca' }));
    const dialogo = within(await screen.findByRole('dialog'));
    await user.type(dialogo.getByRole('textbox', { name: /Motivo/ }), 'El proveedor canceló');
    await user.click(dialogo.getByRole('button', { name: 'Quitar marca' }));
    expect(await screen.findByText('Grúa por contratar')).toBeInTheDocument();
    expect(enviados).toEqual([{ contratada: false, nota: 'El proveedor canceló' }]);
  });

  it('avisa si está contratada y la ficha ya no pide grúa', async () => {
    montar({ ...CONTRATADA, pedida: null }, { lineas: [] });
    expect(await screen.findByText('La ficha ya no pide grúa.')).toBeInTheDocument();
  });

  it('en un servicio ejecutado sigue diciendo quién la contrató', async () => {
    // La API ya no la da por pedida, pero la línea sigue en la ficha.
    montar({ ...CONTRATADA, pedida: null });
    expect(await screen.findByText('Grúa contratada con Grúas Uno')).toBeInTheDocument();
    expect(screen.queryByText(/ya no pide grúa/)).not.toBeInTheDocument();
  });

  it.each([
    ['sin permiso', 'SUPERVISOR', false],
    ['con el servicio anulado', 'GERENCIA', true],
  ])('%s solo se consulta', async (_, rol, anulado) => {
    sesion.rol = rol;
    montar(PENDIENTE, { anulado });
    expect(await screen.findByText('Grúa por contratar')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('no aparece si la ficha no pide grúa', async () => {
    const { simulacion } = montar({ pedida: null, contratacion: null }, { lineas: [] });
    await waitFor(() => expect(simulacion).toHaveBeenCalled());
    expect(screen.queryByRole('group')).not.toBeInTheDocument();
  });
});
