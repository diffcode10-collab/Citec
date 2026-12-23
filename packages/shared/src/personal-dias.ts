/**
 * Armado de la cuadrilla de cada día con el personal disponible (REQ-059). Código puro, sin base
 * de datos ni reloj.
 *
 * Al programar se elige del personal quiénes van y quién es el líder. Una persona está
 * **ocupada** un día si ya tiene una asignación vigente en otro servicio en la misma fecha y con
 * horas que se cruzan; si alguno de los dos días no tiene horas, se toma el día completo.
 *
 * Fechas como `AAAA-MM-DD` y horas como `HH:mm` (24 h, hora de Lima).
 */
import { diaCorto, esHora, textoTurno, textoTurnos, type Turno } from './programacion-dias';

/** Etiqueta del personal que no se puede elegir porque ya trabaja en otro servicio. */
export const ETIQUETA_OCUPADO = 'Asignado a otra actividad';

/** Horario de un día. Sin horas (días migrados de antes de REQ-057) cuenta como el día completo. */
export interface Horario {
  horaInicio: string | null;
  horaFin: string | null;
  /** REQ-080: turnos del día. Con varios, el descanso entre turnos queda libre. */
  turnos?: readonly Turno[] | null;
}

export interface DiaConHorario extends Horario {
  fecha: string;
}

const minutos = (hora: string) => Number(hora.slice(0, 2)) * 60 + Number(hora.slice(3, 5));

/** `[inicio, fin)` en minutos, o `null` si el día no tiene un horario válido (día completo). */
function intervalo(h: Horario): [number, number] | null {
  if (!h.horaInicio || !h.horaFin || !esHora(h.horaInicio) || !esHora(h.horaFin)) return null;
  const inicio = minutos(h.horaInicio);
  const fin = minutos(h.horaFin);
  if (fin === inicio) return null;
  // REQ-091: un turno que termina al día siguiente ocupa hasta pasada la medianoche.
  return [inicio, fin > inicio ? fin : fin + 24 * 60];
}

/** Intervalos de cada turno del día, o `null` si alguno no es válido (día completo). */
function intervalos(h: Horario): [number, number][] | null {
  if (!h.turnos || h.turnos.length < 2) {
    const unico = intervalo(h);
    return unico ? [unico] : null;
  }
  const lista: [number, number][] = [];
  for (const turno of h.turnos) {
    const uno = intervalo(turno);
    if (!uno) return null;
    lista.push(uno);
  }
  return lista;
}

/**
 * `true` si dos horarios del mismo día se cruzan. Terminar a la hora en que empieza el otro no
 * es cruce (08:00–12:00 y 12:00–16:00 se pueden hacer seguidos). Si alguno no tiene horas, se
 * toma el día completo: siempre se cruzan.
 */
export function horariosSeCruzan(a: Horario, b: Horario): boolean {
  const xs = intervalos(a);
  const ys = intervalos(b);
  if (!xs || !ys) return true;
  return xs.some((x) => ys.some((y) => x[0] < y[1] && y[0] < x[1]));
}

/**
 * Asignaciones vigentes de la persona que chocan con alguno de los días: misma fecha y horas que
 * se cruzan. Devuelve cada choque con el día pedido y la asignación que lo ocupa.
 */
export function choquesDeHorario<T extends DiaConHorario>(
  dias: readonly DiaConHorario[],
  asignaciones: readonly T[],
): { fecha: string; con: T }[] {
  const choques: { fecha: string; con: T }[] = [];
  for (const dia of dias) {
    for (const asignacion of asignaciones) {
      if (asignacion.fecha === dia.fecha && horariosSeCruzan(dia, asignacion)) {
        choques.push({ fecha: dia.fecha, con: asignacion });
      }
    }
  }
  return choques;
}

/** Persona elegida al programar. Sin `fechas`, va todos los días del plan. */
export interface PersonalElegido {
  personaId: number;
  esLider: boolean;
  fechas?: readonly string[];
}

export interface IntegranteDia {
  personaId: number;
  esLider: boolean;
}

export interface ResultadoPersonal {
  /** Personal de cada fecha del plan (en el orden en que se eligió). */
  porFecha: Record<string, IntegranteDia[]>;
  /** Errores que impiden programar (el servidor responde 400). */
  errores: string[];
}

/**
 * Reparte el personal elegido entre los días del plan y valida que cada día tenga personal y
 * exactamente un líder, que nadie se repita y que las fechas indicadas sean del plan.
 */
export function personalPorDia(
  personal: readonly PersonalElegido[],
  fechas: readonly string[],
): ResultadoPersonal {
  const errores: string[] = [];
  const porFecha: Record<string, IntegranteDia[]> = Object.fromEntries(
    fechas.map((f) => [f, [] as IntegranteDia[]]),
  );
  const vistos = new Set<number>();
  for (const elegido of personal) {
    if (vistos.has(elegido.personaId)) {
      errores.push('Una persona está repetida en el personal');
      continue;
    }
    vistos.add(elegido.personaId);
    const suyas = elegido.fechas ?? fechas;
    for (const fecha of suyas) {
      const delDia = porFecha[fecha];
      if (!delDia) {
        errores.push(`El día ${diaCorto(fecha)} no es parte del plan`);
        continue;
      }
      delDia.push({ personaId: elegido.personaId, esLider: elegido.esLider });
    }
  }
  for (const fecha of fechas) {
    errores.push(...erroresDelDia(porFecha[fecha]!, fecha));
  }
  return { porFecha, errores: [...new Set(errores)] };
}

/** Un día tiene personal y exactamente un líder. */
export function erroresDelDia(integrantes: readonly IntegranteDia[], fecha: string): string[] {
  if (integrantes.length === 0) return [`Elige el personal del ${diaCorto(fecha)}`];
  const lideres = integrantes.filter((i) => i.esLider).length;
  if (lideres === 0) return [`Marca al líder de la cuadrilla del ${diaCorto(fecha)}`];
  if (lideres > 1) return [`El ${diaCorto(fecha)} solo puede haber un líder`];
  return [];
}

/**
 * Aviso de personal de otra base: hay que coordinar su traslado con el supervisor de esa base.
 */
export function avisoOtraBase(datos: {
  persona: string;
  base: string;
  supervisores: readonly string[];
}): string {
  const supervisor =
    datos.supervisores.length === 0
      ? 'el supervisor de esa base'
      : datos.supervisores.length === 1
        ? `el supervisor ${datos.supervisores[0]}`
        : `los supervisores ${datos.supervisores.join(', ')}`;
  return `${datos.persona} es de la base ${datos.base}: coordina su traslado con ${supervisor}`;
}

/** «08:00–12:00» o «día completo» si el día no tiene horas. */
export function textoHorario(h: Horario): string {
  if (h.turnos && h.turnos.length > 1 && intervalos(h)) return textoTurnos(h.turnos);
  return intervalo(h) && h.horaInicio && h.horaFin
    ? textoTurno({ horaInicio: h.horaInicio, horaFin: h.horaFin })
    : 'día completo';
}

/**
 * REQ-087: identidad de una cuadrilla armada al programar. No está en el maestro: la forman las
 * personas elegidas, así que dos días con el mismo personal son la misma cuadrilla (una fila del
 * Gantt y de los formatos). El orden en que se eligieron no importa.
 */
export function claveCuadrillaArmada(personaIds: readonly number[]): string {
  return `armada:${[...new Set(personaIds)].sort((a, b) => a - b).join('-')}`;
}
