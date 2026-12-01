import { fireEvent, screen, type within } from '@testing-library/react';
import type userEvent from '@testing-library/user-event';

/**
 * Completa el diálogo «Programar servicio» (REQ-057): cuadrilla, inicio y fin tentativos y los
 * días marcados en el calendario. Las fechas de prueba son de 2099 para que siempre estén dentro
 * del plazo.
 */
export async function completarProgramacion(
  dialogo: ReturnType<typeof within>,
  usuario: ReturnType<typeof userEvent.setup>,
  opciones: {
    dias?: string[];
    cantidad?: number;
    inicio?: string;
    fin?: string;
    cuadrilla?: string;
  } = {},
) {
  const dias = opciones.dias ?? ['2099-01-20'];
  const ordenados = [...dias].sort();
  const inicio = opciones.inicio ?? '09:00';
  const fin = opciones.fin ?? '13:00';
  await usuario.click(dialogo.getByRole('combobox', { name: 'Cuadrilla' }));
  await usuario.click(
    await screen.findByRole('option', { name: opciones.cuadrilla ?? 'CTL-01 · Alfa' }),
  );
  fireEvent.change(dialogo.getByLabelText('Inicio tentativo'), {
    target: { value: `${ordenados[0]}T${inicio}` },
  });
  fireEvent.change(dialogo.getByLabelText('Fin tentativo'), {
    target: { value: `${ordenados.at(-1)}T${fin}` },
  });
  const cantidad = opciones.cantidad ?? dias.length;
  if (cantidad !== 1) {
    const campo = dialogo.getByLabelText('Cantidad de días');
    await usuario.clear(campo);
    await usuario.type(campo, String(cantidad));
  }
  for (const dia of dias) {
    await usuario.click(dialogo.getByRole('checkbox', { name: nombreDiaPrueba(dia) }));
  }
}

const fmt = new Intl.DateTimeFormat('es-PE', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});

/** Nombre accesible de la casilla de un día del calendario. */
export function nombreDiaPrueba(dia: string): string {
  return fmt.format(new Date(`${dia}T00:00:00.000Z`));
}
