import { ESTADOS_SERVICIO } from '@citec/shared';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { crearColumnas, DataTable } from './data-table';
import { EstadoBadge } from './estado-badge';
import { MotivoDialog } from './motivo-dialog';

interface Material {
  codigo: string;
  nombre: string;
  stock: number;
}

const columna = crearColumnas<Material>();
const columnas = columna.columns([
  columna.accessor('codigo', { header: 'Código' }),
  columna.accessor('nombre', { header: 'Nombre' }),
  columna.accessor('stock', { header: 'Stock', meta: { alineacion: 'derecha' } }),
]);

const materiales: Material[] = [
  { codigo: 'M-003', nombre: 'Válvula de prueba', stock: 4 },
  { codigo: 'M-001', nombre: 'Manguera de prueba', stock: 12 },
  { codigo: 'M-002', nombre: 'Regulador de prueba', stock: 7 },
];

function codigosVisibles() {
  return screen
    .getAllByRole('row')
    .slice(1)
    .map((fila) => within(fila).getAllByRole('cell')[0]?.textContent);
}

describe('EstadoBadge', () => {
  it('muestra cada estado con su texto, no solo con color', () => {
    render(
      <>
        {ESTADOS_SERVICIO.map((estado) => (
          <EstadoBadge key={estado} estado={estado} />
        ))}
      </>,
    );

    for (const etiqueta of [
      'Pendiente',
      'Programado',
      'Reprogramado',
      'Ejecutado',
      'Observado',
      'Cancelado',
    ]) {
      expect(screen.getByText(etiqueta)).toBeInTheDocument();
    }
  });
});

describe('DataTable', () => {
  it('ordena, busca y pagina', async () => {
    const teclado = userEvent.setup();
    render(
      <DataTable titulo="Materiales" columnas={columnas} datos={materiales} filasPorPagina={2} />,
    );

    expect(codigosVisibles()).toEqual(['M-003', 'M-001']);
    expect(screen.getByRole('status')).toHaveTextContent('1–2 de 3');

    await teclado.click(screen.getByRole('button', { name: 'Código' }));
    expect(codigosVisibles()).toEqual(['M-001', 'M-002']);
    expect(screen.getByRole('columnheader', { name: 'Código' })).toHaveAttribute(
      'aria-sort',
      'ascending',
    );

    await teclado.click(screen.getByRole('button', { name: 'Siguiente' }));
    expect(codigosVisibles()).toEqual(['M-003']);

    await teclado.type(screen.getByRole('searchbox'), 'regulador');
    expect(codigosVisibles()).toEqual(['M-002']);

    await teclado.clear(screen.getByRole('searchbox'));
    await teclado.type(screen.getByRole('searchbox'), 'no existe');
    expect(screen.getByText('Ningún registro coincide con la búsqueda')).toBeInTheDocument();
  });

  it('distingue la carga del estado vacío', () => {
    const { rerender } = render(
      <DataTable titulo="Materiales" columnas={columnas} datos={[]} cargando />,
    );
    expect(screen.getByRole('status')).toHaveTextContent('Cargando…');

    rerender(
      <DataTable
        titulo="Materiales"
        columnas={columnas}
        datos={[]}
        vacio={{ titulo: 'Todavía no hay materiales' }}
      />,
    );
    expect(screen.getByText('Todavía no hay materiales')).toBeInTheDocument();
  });
});

describe('MotivoDialog', () => {
  it('no deja anular sin motivo y entrega el motivo recortado', async () => {
    const teclado = userEvent.setup();
    const onConfirmar = vi.fn();
    const onAbiertoChange = vi.fn();
    render(<MotivoDialog abierto onAbiertoChange={onAbiertoChange} onConfirmar={onConfirmar} />);

    await teclado.click(screen.getByRole('button', { name: 'Anular' }));
    expect(
      await screen.findByText('Escribe el motivo (al menos 3 caracteres).'),
    ).toBeInTheDocument();
    expect(onConfirmar).not.toHaveBeenCalled();

    await teclado.type(screen.getByLabelText('Motivo'), '  Registro duplicado  ');
    await teclado.click(screen.getByRole('button', { name: 'Anular' }));

    await vi.waitFor(() => expect(onConfirmar).toHaveBeenCalledWith('Registro duplicado'));
    expect(onAbiertoChange).toHaveBeenCalledWith(false);
  });
});
