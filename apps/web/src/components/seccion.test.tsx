import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Dato } from '@/pages/servicios/servicio-comun';
import { Datos, Seccion } from './seccion';

describe('Seccion', () => {
  it('es una región con el nombre de su título, y lleva la insignia y las acciones en la franja', () => {
    render(
      <Seccion
        titulo="Liquidación"
        nivel="h3"
        insignia={<span>Pendiente</span>}
        acciones={<button type="button">Agregar</button>}
      >
        <p>Contenido</p>
      </Seccion>,
    );
    const seccion = within(screen.getByRole('region', { name: 'Liquidación' }));
    expect(seccion.getByRole('heading', { level: 3, name: 'Liquidación' })).toBeVisible();
    const franja = within(seccion.getByRole('heading').closest('header')!);
    expect(franja.getByText('Pendiente')).toBeVisible();
    expect(franja.getByRole('button', { name: 'Agregar' })).toBeVisible();
    expect(franja.queryByText('Contenido')).not.toBeInTheDocument();
  });

  it('un dato largo toma toda la línea solo si tiene contenido', () => {
    render(
      <Datos>
        <Dato etiqueta="Indicaciones" ancho>
          Ingresar por la puerta 2
        </Dato>
        <Dato etiqueta="Observaciones" ancho>
          {null}
        </Dato>
      </Datos>,
    );
    expect(screen.getByText('Indicaciones').parentElement).toHaveClass('col-span-full');
    expect(screen.getByText('Observaciones').parentElement).not.toHaveClass('col-span-full');
  });
});
