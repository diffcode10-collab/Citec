import { fireEvent, type within } from '@testing-library/react';
import type userEvent from '@testing-library/user-event';
import type { Disponibilidad, PersonaDisponible } from '@/lib/personal-dia';

/** Persona disponible de prueba (valores ficticios) para `GET /programacion/disponibilidad`. */
export function personaPrueba(
  id: number,
  nombre: string,
  cambios: Partial<PersonaDisponible> = {},
): PersonaDisponible {
  const [nombres = nombre, ...resto] = nombre.split(' ');
  return {
    id,
    nombres,
    apellidos: resto.join(' '),
    nombre,
    cargo: { id: 1, nombre: 'Técnico' },
    perfil: null,
    base: { id: 1, codigo: 'CTL', nombre: 'Lima' },
    cuadrilla: null,
    otraBase: false,
    habilitado: true,
    motivosNoHabilitado: [],
    ocupado: false,
    ocupaciones: [],
    disponible: true,
    ...cambios,
  };
}

/**
 * Disponibilidad de prueba (REQ-059): la cuadrilla 5 (CTL-01) tiene de líder a Rosa Quispe y de
 * integrante a Luis Ramos, ambos libres; elegir la cuadrilla los precarga.
 */
export function disponibilidadPrueba(cambios: Partial<Disponibilidad> = {}): Disponibilidad {
  return {
    servicioId: 10,
    baseId: 1,
    bases: [
      { id: 1, codigo: 'CTL', nombre: 'Lima', supervisores: [] },
      {
        id: 2,
        codigo: 'CTN',
        nombre: 'Norte',
        supervisores: [{ id: 7, nombre: 'Supervisor Ficticio', correo: null }],
      },
    ],
    cuadrillas: [
      {
        id: 5,
        codigo: 'CTL-01',
        nombre: 'Alfa',
        liderId: 101,
        integranteIds: [102],
        vehiculoId: null,
      },
    ],
    vehiculos: [],
    personas: [personaPrueba(101, 'Rosa Quispe'), personaPrueba(102, 'Luis Ramos')],
    ...cambios,
  };
}

/** Manejador listo para `simularApi`. */
export const DISPONIBILIDAD_SIMULADA = {
  'GET /programacion/disponibilidad': { status: 200, cuerpo: disponibilidadPrueba() },
};

/**
 * Completa el diálogo «Programar servicio» (REQ-057): inicio y fin tentativos, los días marcados
 * en el calendario y, ya con los días, la cuadrilla que precarga al personal (REQ-087: es un
 * atajo opcional; `cuadrilla: null` lo omite). Usa `DISPONIBILIDAD_SIMULADA`. Las fechas de prueba son de 2099 para que siempre estén dentro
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
    cuadrilla?: string | null;
    /** `false` si la prueba no simula la cuadrilla 5 con su personal. */
    esperarPersonal?: boolean;
  } = {},
) {
  const dias = opciones.dias ?? ['2099-01-20'];
  const ordenados = [...dias].sort();
  const inicio = opciones.inicio ?? '09:00';
  const fin = opciones.fin ?? '13:00';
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
  // REQ-087: la cuadrilla es un atajo que precarga a su personal libre (líder marcado).
  if (opciones.cuadrilla !== null) {
    await usuario.selectOptions(
      await dialogo.findByLabelText(ATAJO_CUADRILLA),
      opciones.cuadrilla ?? 'CTL-01 · Alfa',
    );
  }
  if (opciones.cuadrilla !== null && opciones.esperarPersonal !== false) {
    await dialogo.findByRole('radio', { name: 'Líder: Rosa Quispe', checked: true });
  }
}

/** Etiqueta del atajo que precarga una cuadrilla del maestro. */
export const ATAJO_CUADRILLA = 'Precargar una cuadrilla (opcional)';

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
