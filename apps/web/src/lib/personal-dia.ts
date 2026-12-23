/**
 * Personal de cada día de trabajo (REQ-059): disponibilidad del personal para unos días y edición
 * del personal de un día. Las reglas (ocupado, habilitado, un líder por día) las valida la API.
 */
import { erroresDeTurnos, type Turno, turnosDe } from '@citec/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api } from './api';

/** Persona asignada a un día, tal como la devuelven los días y la agenda. */
export interface PersonalDia {
  asignacionId: number;
  personaId: number;
  nombre: string;
  cargo: string | null;
  esLider: boolean;
  base: { id: number; codigo: string; nombre: string };
}

/** Persona elegida para un día (lo que se envía a la API). */
export interface Integrante {
  personaId: number;
  esLider: boolean;
}

/** Día para consultar la disponibilidad: sin horas cuenta como el día completo. */
export interface DiaConsulta {
  fecha: string;
  horaInicio?: string | null;
  horaFin?: string | null;
  /** REQ-080: turnos del día; el descanso entre turnos no ocupa a la persona. */
  turnos?: readonly Turno[] | null;
}

export interface OcupacionPersona {
  fecha: string;
  servicioId: number;
  codigoActa: string;
  horaInicio: string | null;
  horaFin: string | null;
  turnos?: Turno[] | null;
}

/** Persona con su disponibilidad, de `GET /api/programacion/disponibilidad`. */
export interface PersonaDisponible {
  id: number;
  nombres: string;
  apellidos: string;
  nombre: string;
  cargo: { id: number; nombre: string } | null;
  /** REQ-087: perfil de mano de obra; se muestra junto al cargo. */
  perfil: string | null;
  base: { id: number; codigo: string; nombre: string };
  /** REQ-087: su cuadrilla del maestro, solo como referencia (no limita a quién se elige). */
  cuadrilla: { id: number; codigo: string; nombre: string | null } | null;
  /** No es de la base del servicio: hay que coordinar su traslado con el supervisor. */
  otraBase: boolean;
  habilitado: boolean;
  motivosNoHabilitado: string[];
  /** Tiene otra asignación vigente en alguno de los días, con horas que se cruzan. */
  ocupado: boolean;
  ocupaciones: OcupacionPersona[];
  /** Habilitado y libre todos los días: se puede elegir. */
  disponible: boolean;
}

export interface BaseConSupervisores {
  id: number;
  codigo: string;
  nombre: string;
  supervisores: { id: number; nombre: string; correo: string | null }[];
}

/** Plantilla de una cuadrilla de la base del servicio (para precargar a sus integrantes). */
export interface PlantillaCuadrilla {
  id: number;
  codigo: string;
  nombre: string | null;
  liderId: number | null;
  integranteIds: number[];
  /** REQ-083: vehículo de la cuadrilla; se propone al programar. */
  vehiculoId: number | null;
}

/** REQ-087: vehículo activo que se puede elegir al programar. */
export interface VehiculoDisponible {
  id: number;
  placa: string;
  marca: string;
  modelo: string;
  baseCodigo: string | null;
  otraBase: boolean;
}

export interface Disponibilidad {
  servicioId: number;
  /** Base del servicio. */
  baseId: number;
  bases: BaseConSupervisores[];
  cuadrillas: PlantillaCuadrilla[];
  vehiculos: VehiculoDisponible[];
  personas: PersonaDisponible[];
}

/**
 * `2099-01-20T08:00-12:00,2099-01-21` (sin horas válidas: el día completo). Con varios turnos,
 * `2099-01-20T08:00-12:00+14:00-18:00` (REQ-080).
 */
export function textoDiasConsulta(dias: readonly DiaConsulta[]): string {
  return [...dias]
    .sort((a, b) => a.fecha.localeCompare(b.fecha))
    .map((d) => {
      const turnos = turnosDe({
        horaInicio: d.horaInicio ?? null,
        horaFin: d.horaFin ?? null,
        turnos: d.turnos,
      });
      return turnos.length > 0 && erroresDeTurnos(turnos).length === 0
        ? `${d.fecha}T${turnos.map((t) => `${t.horaInicio}-${t.horaFin}`).join('+')}`
        : d.fecha;
    })
    .join(',');
}

/**
 * Personal de todas las bases con su disponibilidad en los días indicados. No consulta mientras
 * no haya días. `keepPreviousData` evita que la lista parpadee al cambiar un horario.
 */
export function useDisponibilidad(servicioId: number, dias: readonly DiaConsulta[]) {
  const texto = textoDiasConsulta(dias);
  return useQuery({
    queryKey: ['programacion', 'disponibilidad', { servicioId, dias: texto }],
    queryFn: () =>
      api.get<Disponibilidad>('/programacion/disponibilidad', {
        query: { servicioId, dias: texto },
      }),
    enabled: texto !== '',
    placeholderData: keepPreviousData,
  });
}

export function editarPersonalDia(
  servicioId: number,
  diaId: number,
  datos: { personal: Integrante[]; motivo?: string },
) {
  return api.put<{ advertencias: string[] }>(
    `/servicios/${servicioId}/dias/${diaId}/personal`,
    datos,
  );
}

/** «Rosa Quispe (líder), Luis Ramos». */
export function textoPersonal(personal: readonly PersonalDia[] | undefined): string | null {
  if (!personal || personal.length === 0) return null;
  return personal.map((p) => `${p.nombre}${p.esLider ? ' (líder)' : ''}`).join(', ');
}
