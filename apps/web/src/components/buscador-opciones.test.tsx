import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { BuscadorOpciones, filtrarOpciones } from './buscador-opciones';

const OPCIONES = [
  { valor: '1', etiqueta: 'MAT-001 · Válvula de alivio 1/2"' },
  { valor: '2', etiqueta: 'MAT-002 · Manguera flexible' },
  { valor: '3', etiqueta: 'MAT-003 · Válvula de llenado' },
];

function Campo({ alCambiar }: { alCambiar?: (valor: string | null) => void }) {
  const [valor, setValor] = useState<string | null>(null);
  return (
    <>
      <label htmlFor="material">Material</label>
      <BuscadorOpciones
        id="material"
        opciones={OPCIONES}
        valor={valor}
        onCambiar={(nuevo) => {
          setValor(nuevo);
          alCambiar?.(nuevo);
        }}
      />
    </>
  );
}

describe('Buscador de opciones (REQ-095)', () => {
  it('filtra sin tildes ni mayúsculas y con las palabras en cualquier orden', () => {
    expect(filtrarOpciones(OPCIONES, 'valvula').map((o) => o.valor)).toEqual(['1', '3']);
    expect(filtrarOpciones(OPCIONES, 'llenado VALVULA').map((o) => o.valor)).toEqual(['3']);
    expect(filtrarOpciones(OPCIONES, '  ')).toHaveLength(3);
    expect(filtrarOpciones(OPCIONES, 'tuerca')).toEqual([]);
  });

  it('acota la lista mientras se escribe y elige con el teclado', async () => {
    const alCambiar = vi.fn();
    const usuario = userEvent.setup();
    render(<Campo alCambiar={alCambiar} />);

    const campo = screen.getByRole('combobox', { name: 'Material' });
    await usuario.click(campo);
    expect(screen.getAllByRole('option')).toHaveLength(3);

    await usuario.type(campo, 'valvula');
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual([
      'MAT-001 · Válvula de alivio 1/2"',
      'MAT-003 · Válvula de llenado',
    ]);

    await usuario.keyboard('{ArrowDown}{Enter}');
    expect(alCambiar).toHaveBeenLastCalledWith('3');
    expect(campo).toHaveValue('MAT-003 · Válvula de llenado');
    expect(campo).toHaveAttribute('aria-expanded', 'false');
  });

  it('elige con el ratón; al escribir encima se quita la elección y avisa si nada coincide', async () => {
    const alCambiar = vi.fn();
    const usuario = userEvent.setup();
    render(<Campo alCambiar={alCambiar} />);

    const campo = screen.getByRole('combobox', { name: 'Material' });
    await usuario.click(campo);
    await usuario.click(screen.getByRole('option', { name: /Manguera/ }));
    expect(alCambiar).toHaveBeenLastCalledWith('2');
    expect(campo).toHaveValue('MAT-002 · Manguera flexible');

    await usuario.clear(campo);
    expect(alCambiar).toHaveBeenLastCalledWith(null);
    await usuario.type(campo, 'tuerca');
    expect(screen.queryAllByRole('option')).toHaveLength(0);
    expect(screen.getByText('Nada coincide con lo escrito.')).toBeInTheDocument();

    // Escape cierra la lista y el campo vuelve a quedar vacío (no hay elección).
    await usuario.keyboard('{Escape}');
    expect(campo).toHaveAttribute('aria-expanded', 'false');
    expect(campo).toHaveValue('');
  });
});
