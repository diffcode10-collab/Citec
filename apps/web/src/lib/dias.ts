/**
 * Días de trabajo del servicio (REQ-057): consulta y acciones (agregar, reprogramar y anular un
 * día). Las reglas las valida la API; aquí solo se arman las llamadas.
 */
import {
  type EstadoDia,
  ESTADOS_DIA_PENDIENTES,
  ESTADOS_DIA_VIGENTES,
  textoTurnos,
  type Turno,
  turnosDe,
} from '@citec/shared';
import { useQuery } from '@tanstack/react-query';
import { api } from './api';
import type { PersonalDia } from './personal-dia';

/** Día del servicio tal como lo devuelve `GET /api/servicios/:id/dias`. */
export interface DiaServicio {
  id: number;
  servicioId: number;
  /** Posición del día en el plan vigente (1, 2, 3…). */
  numero: number;
  /** ISO (día). */
  fecha: string;
  /** `HH:mm` o null (solo en días migrados de antes de REQ-057). */
  horaInicio: string | null;
  horaFin: string | null;
  /** Decimal como texto. */
  horasEstimadas: string | null;
  /** REQ-080: turnos del día (uno o varios); el descanso entre turnos no cuenta en las horas. */
  turnos?: Turno[] | null;
  /** REQ-080: cuadrilla de ese día (puede ser distinta de la de otros días). */
  cuadrillaId?: number | null;
  cuadrilla?: { id: number; codigo: string; nombre: string | null } | null;
  /** REQ-087: cuadrilla armada (sin cuadrilla del maestro: la forma el personal del día). */
  armada?: boolean;
  /** REQ-087: vehículo elegido al programar. */
  vehiculo?: { id: number; placa: string; marca: string; modelo: string } | null;
  estado: EstadoDia;
  /** ISO (fecha y hora). */
  inicioReal: string | null;
  finReal: string | null;
  reprogramadoDeId: number | null;
  anuladoEn: string | null;
  motivoAnulacion: string | null;
  creadoEn: string;
  /** Motivo del catálogo con que se reprogramó este día. */
  motivo: { id: number; codigo: string; nombre: string } | null;
  creadoPor: { id: number; nombre: string } | null;
  cerradoPor: { id: number; nombre: string } | null;
  /** Día que lo reemplazó al reprogramarse. */
  reprogramadoA: { id: number; fecha: string } | null;
  /** REQ-059: personal asignado ese día (vigente), con el líder primero. */
  personal?: PersonalDia[];
}

/**
 * Horario de un día con sus turnos (REQ-080): «08:00–12:00» o «08:00–12:00 y 14:00–18:00». Sin
 * horas devuelve `vacio`.
 */
export function textoHorarioDia(
  dia: { horaInicio: string | null; horaFin?: string | null; turnos?: readonly Turno[] | null },
  vacio = 'Sin hora',
): string {
  if (!dia.horaInicio) return vacio;
  const turnos = turnosDe({
    horaInicio: dia.horaInicio,
    horaFin: dia.horaFin ?? null,
    turnos: dia.turnos,
  });
  return turnos.length > 0 ? textoTurnos(turnos) : dia.horaInicio;
}

export const esVigente = (dia: DiaServicio) => ESTADOS_DIA_VIGENTES.includes(dia.estado);
export const esPendiente = (dia: DiaServicio) => ESTADOS_DIA_PENDIENTES.includes(dia.estado);

/** Clave bajo la del servicio: refrescar el servicio refresca sus días. */
export const claveDias = (servicioId: number) => ['servicio', servicioId, 'dias'] as const;

export function useDiasServicio(servicioId: number, habilitado = true) {
  return useQuery({
    queryKey: claveDias(servicioId),
    queryFn: () => api.get<DiaServicio[]>(`/servicios/${servicioId}/dias`),
    enabled: habilitado,
  });
}

/** Respuesta de agregar un día. */
export interface ResultadoDia {
  dia: DiaServicio;
  /** Avisos que no impiden el cambio (pasa la fecha límite, capacidad, horario). */
  advertencias: string[];
}

export function agregarDia(
  servicioId: number,
  datos: {
    fecha: string;
    horaInicio: string;
    horaFin: string;
    motivo: string;
    turnos?: Turno[];
    cuadrillaId?: number;
  },
) {
  return api.post<ResultadoDia>(`/servicios/${servicioId}/dias`, datos);
}

/** Día pendiente con su nueva fecha. Sin horas, conserva su horario. */
export interface CambioDeDia {
  diaId: number;
  fecha: string;
  horaInicio?: string;
  horaFin?: string;
}

/** Mueve uno o varios días pendientes en una sola reprogramación (REQ-161). */
export function reprogramarServicio(
  servicioId: number,
  datos: {
    dias: CambioDeDia[];
    motivoId: number;
    /** REQ-064: acción tomada o compromiso (obligatoria). */
    accionTomada: string;
    comentario?: string;
  },
) {
  return api.post<{ advertencias?: string[] }>(`/servicios/${servicioId}/reprogramar`, datos);
}

export function anularDia(servicioId: number, diaId: number, motivo: string) {
  return api.post<DiaServicio>(`/servicios/${servicioId}/dias/${diaId}/anular`, { motivo });
}
