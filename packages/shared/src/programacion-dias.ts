/**
 * Programación por días dentro del plazo (REQ-057). Código puro, sin base de datos ni reloj.
 *
 * Al programar se indican la fecha y hora tentativas de inicio y de fin, la cantidad de días y
 * los días a trabajar. Los días no tienen que ser seguidos: se eligen dentro del rango
 * **fecha de asignación – fecha límite** (sin tope si el servicio aún no tiene fecha límite).
 * Al programar el rango es estricto; al reprogramar o agregar un día se permite pasar la fecha
 * límite con una advertencia que queda en el historial.
 *
 * Fechas como `AAAA-MM-DD` y horas como `HH:mm` (24 h, hora de Lima).
 */

/** Estados de un día de trabajo del servicio (mismo orden que el enum de la base). */
export const ESTADOS_DIA = [
  'PROGRAMADO',
  'EN_CURSO',
  'EJECUTADO',
  'REPROGRAMADO',
  'ANULADO',
] as const;
export type EstadoDia = (typeof ESTADOS_DIA)[number];

/** Días que forman el plan vigente del servicio (los reprogramados y anulados quedan como historial). */
export const ESTADOS_DIA_VIGENTES: readonly EstadoDia[] = ['PROGRAMADO', 'EN_CURSO', 'EJECUTADO'];

/** Días que faltan trabajar: mientras haya alguno, el servicio no se culmina. */
export const ESTADOS_DIA_PENDIENTES: readonly EstadoDia[] = ['PROGRAMADO', 'EN_CURSO'];

export const NOMBRE_ESTADO_DIA: Record<EstadoDia, string> = {
  PROGRAMADO: 'Programado',
  EN_CURSO: 'En curso',
  EJECUTADO: 'Ejecutado',
  REPROGRAMADO: 'Reprogramado',
  ANULADO: 'Anulado',
};

/** Tope de días por servicio (evita errores de captura; un servicio largo es de semanas). */
export const MAX_DIAS_SERVICIO = 60;

export const esDiaVigente = (estado: EstadoDia) => ESTADOS_DIA_VIGENTES.includes(estado);
export const esDiaPendiente = (estado: EstadoDia) => ESTADOS_DIA_PENDIENTES.includes(estado);

const PATRON_FECHA = /^\d{4}-\d{2}-\d{2}$/;
const PATRON_HORA = /^([01]\d|2[0-3]):[0-5]\d$/;

/** `true` si el texto es una hora `HH:mm` de 24 h. */
export function esHora(texto: string): boolean {
  return PATRON_HORA.test(texto);
}

/** `true` si el texto es un día calendario `AAAA-MM-DD` que existe. */
export function esFecha(texto: string): boolean {
  if (!PATRON_FECHA.test(texto)) return false;
  const fecha = new Date(`${texto}T00:00:00.000Z`);
  return !Number.isNaN(fecha.getTime()) && fecha.toISOString().slice(0, 10) === texto;
}

/** `AAAA-MM-DD` de una fecha guardada como día (medianoche UTC), de un ISO o de un texto. */
export function diaDe(fecha: Date | string): string {
  return typeof fecha === 'string' ? fecha.slice(0, 10) : fecha.toISOString().slice(0, 10);
}

/** «02/02» de un `AAAA-MM-DD`. */
export function diaCorto(fecha: string): string {
  return `${fecha.slice(8, 10)}/${fecha.slice(5, 7)}`;
}

const minutos = (hora: string) => Number(hora.slice(0, 2)) * 60 + Number(hora.slice(3, 5));

const MINUTOS_DIA = 24 * 60;

/**
 * `true` si el turno termina al día siguiente (REQ-091): su hora de fin es anterior a la de
 * inicio, como en «22:00–02:00». El turno pertenece al día en que empieza.
 */
export function cruzaMedianoche(horaInicio: string, horaFin: string): boolean {
  return esHora(horaInicio) && esHora(horaFin) && minutos(horaFin) < minutos(horaInicio);
}

/**
 * Horas entre el inicio y el fin de un turno, con dos decimales («8.50»). Si el fin es anterior
 * al inicio, el turno cruza la medianoche («22:00–02:00» son 4 horas). `null` si alguna hora no
 * es válida o son iguales.
 */
export function horasEntre(horaInicio: string, horaFin: string): string | null {
  if (!esHora(horaInicio) || !esHora(horaFin)) return null;
  let diferencia = minutos(horaFin) - minutos(horaInicio);
  if (diferencia === 0) return null;
  if (diferencia < 0) diferencia += MINUTOS_DIA;
  return (diferencia / 60).toFixed(2);
}

/** Minuto en que termina el turno contado desde las 00:00 de su día (pasa de 1440 si cruza). */
function finAbsoluto(turno: { horaInicio: string; horaFin: string }): number {
  const fin = minutos(turno.horaFin);
  return fin < minutos(turno.horaInicio) ? fin + MINUTOS_DIA : fin;
}

/** `true` si el día está entre `desde` y `hasta` (ambos incluidos). `hasta = null`: sin tope. */
export function dentroDelRango(fecha: string, desde: string, hasta: string | null): boolean {
  return fecha >= desde && (hasta === null || fecha <= hasta);
}

/** Turno de trabajo dentro de un día (REQ-080): un día puede tener varios, sin cruzarse. */
// Alias (no interfaz) para que se pueda guardar tal cual en una columna JSON.
export type Turno = {
  horaInicio: string;
  horaFin: string;
};

/** Tope de turnos por día (evita errores de captura). */
export const MAX_TURNOS_DIA = 4;

/**
 * Turnos de un día, ordenados por hora de inicio. Sin lista de turnos, el día tiene uno solo con
 * su hora de inicio y de fin; sin horas (días migrados de antes de REQ-057), ninguno.
 */
export function turnosDe(dia: {
  horaInicio: string | null;
  horaFin: string | null;
  turnos?: readonly Turno[] | null;
}): Turno[] {
  if (dia.turnos && dia.turnos.length > 0) {
    return dia.turnos
      .map((t) => ({ horaInicio: t.horaInicio, horaFin: t.horaFin }))
      .sort((a, b) => a.horaInicio.localeCompare(b.horaInicio));
  }
  return dia.horaInicio && dia.horaFin
    ? [{ horaInicio: dia.horaInicio, horaFin: dia.horaFin }]
    : [];
}

/** Lee los turnos guardados (JSON). `null` si no hay o no tienen la forma esperada. */
export function leerTurnos(valor: unknown): Turno[] | null {
  if (!Array.isArray(valor) || valor.length === 0) return null;
  const turnos: Turno[] = [];
  for (const item of valor as unknown[]) {
    const t = item as Partial<Turno> | null;
    if (!t || typeof t.horaInicio !== 'string' || typeof t.horaFin !== 'string') return null;
    if (!esHora(t.horaInicio) || !esHora(t.horaFin)) return null;
    turnos.push({ horaInicio: t.horaInicio, horaFin: t.horaFin });
  }
  return turnos;
}

/**
 * Errores de los turnos de un día: ninguno dura cero horas y no se cruzan (uno puede empezar a la
 * hora en que termina el anterior). Solo el último puede terminar al día siguiente (REQ-091).
 * Recibe los turnos ya ordenados (`turnosDe`).
 */
export function erroresDeTurnos(turnos: readonly Turno[]): string[] {
  if (turnos.length === 0) return ['indica el horario'];
  if (turnos.length > MAX_TURNOS_DIA) return [`admite hasta ${MAX_TURNOS_DIA} turnos`];
  if (turnos.some((t) => horasEntre(t.horaInicio, t.horaFin) === null)) {
    return ['la hora de fin no puede ser igual a la de inicio'];
  }
  for (let i = 1; i < turnos.length; i += 1) {
    if (minutos(turnos[i]!.horaInicio) < finAbsoluto(turnos[i - 1]!)) {
      return ['los turnos se cruzan'];
    }
  }
  // El turno de madrugada no puede alcanzar al primero del mismo día (más de 24 horas en total).
  const ultimo = turnos.at(-1)!;
  if (finAbsoluto(ultimo) - MINUTOS_DIA > minutos(turnos[0]!.horaInicio)) {
    return ['los turnos se cruzan'];
  }
  return [];
}

/**
 * Resumen del día a partir de sus turnos: empieza con el primero, termina con el último y suma
 * las horas de cada turno (el descanso entre turnos no cuenta). `horas` es `null` si algún turno
 * no es válido.
 */
export function resumenTurnos(turnos: readonly Turno[]): {
  horaInicio: string | null;
  horaFin: string | null;
  horas: string | null;
} {
  if (turnos.length === 0) return { horaInicio: null, horaFin: null, horas: null };
  let total = 0;
  let valido = true;
  for (const t of turnos) {
    const horas = horasEntre(t.horaInicio, t.horaFin);
    if (horas === null) valido = false;
    else total += Number(horas);
  }
  return {
    horaInicio: turnos[0]!.horaInicio,
    horaFin: turnos.reduce((ultimo, t) => (finAbsoluto(t) > finAbsoluto(ultimo) ? t : ultimo))
      .horaFin,
    horas: valido ? total.toFixed(2) : null,
  };
}

/** Marca del turno que termina al día siguiente. */
export const MARCA_DIA_SIGUIENTE = '(día sig.)';

/** «22:00–02:00 (día sig.)» si el turno cruza la medianoche; si no, «08:00–12:00». */
export function textoTurno(turno: { horaInicio: string; horaFin: string }): string {
  const texto = `${turno.horaInicio}–${turno.horaFin}`;
  return cruzaMedianoche(turno.horaInicio, turno.horaFin)
    ? `${texto} ${MARCA_DIA_SIGUIENTE}`
    : texto;
}

/** «08:00–12:00» o «08:00–12:00 y 14:00–18:00». Vacío si no hay turnos. */
export function textoTurnos(turnos: readonly Turno[]): string {
  const partes = turnos.map(textoTurno);
  if (partes.length <= 1) return partes[0] ?? '';
  return `${partes.slice(0, -1).join(', ')} y ${partes.at(-1)}`;
}

/** Día del plan tal como se elige al programar. */
export interface DiaPlan {
  fecha: string;
  /** Inicio del primer turno y fin del último. */
  horaInicio: string;
  horaFin: string;
  /** REQ-080: turnos del día. Sin ellos, uno solo de `horaInicio` a `horaFin`. */
  turnos?: Turno[] | null;
  /** REQ-080: cuadrilla de ese día. Sin ella, la del servicio. */
  cuadrillaId?: number | null;
}

export interface PlanProgramacion {
  /** Fecha de asignación del servicio (`AAAA-MM-DD`). */
  fechaAsignacion: string;
  /** Fecha límite (`AAAA-MM-DD`) o `null` si Solgas aún no la indica (REQ-054). */
  fechaLimite: string | null;
  /** Inicio y fin tentativos, `AAAA-MM-DDTHH:mm` (hora de Lima). */
  inicioTentativo: string;
  finTentativo: string;
  /** Cantidad de días que dura el trabajo. */
  diasRequeridos: number;
  dias: DiaPlan[];
}

export interface ResultadoPlan {
  /** Errores que impiden programar (el servidor responde 400). */
  errores: string[];
  /** Avisos que no impiden programar (por ejemplo, un día fuera del inicio y fin tentativos). */
  advertencias: string[];
}

/** «02/02/2026» de un `AAAA-MM-DD`. */
export function fechaLarga(fecha: string): string {
  return `${fecha.slice(8, 10)}/${fecha.slice(5, 7)}/${fecha.slice(0, 4)}`;
}

/**
 * Valida el plan de días al programar (REQ-057):
 * - la cantidad de días coincide con los días elegidos (1 a 60) y no hay fechas repetidas;
 * - ningún día, ni el inicio o fin tentativos, es anterior a la asignación;
 * - el fin tentativo es posterior al inicio, cada turno termina después de empezar y los turnos
 *   de un día no se cruzan (REQ-080).
 *
 * Un día fuera del inicio y fin tentativos no es error: se avisa. La fecha límite es una
 * referencia (REQ-136): pasarla tampoco es error, y se avisa.
 */
export function validarPlan(plan: PlanProgramacion): ResultadoPlan {
  const errores: string[] = [];
  const advertencias: string[] = [];
  const { fechaAsignacion: desde } = plan;

  if (
    !Number.isInteger(plan.diasRequeridos) ||
    plan.diasRequeridos < 1 ||
    plan.diasRequeridos > MAX_DIAS_SERVICIO
  ) {
    errores.push(`La cantidad de días debe estar entre 1 y ${MAX_DIAS_SERVICIO}`);
  } else if (plan.dias.length !== plan.diasRequeridos) {
    errores.push(`Elige ${plan.diasRequeridos} día(s): hay ${plan.dias.length} elegido(s)`);
  }

  const inicioDia = plan.inicioTentativo.slice(0, 10);
  const finDia = plan.finTentativo.slice(0, 10);
  if (plan.finTentativo <= plan.inicioTentativo) {
    errores.push('El fin tentativo debe ser posterior al inicio tentativo');
  }
  if (inicioDia < desde || finDia < desde) {
    errores.push(`El inicio y el fin tentativos deben ser desde el ${fechaLarga(desde)}`);
  }

  const vistas = new Set<string>();
  for (const dia of plan.dias) {
    if (vistas.has(dia.fecha)) {
      errores.push(`El día ${diaCorto(dia.fecha)} está repetido`);
      continue;
    }
    vistas.add(dia.fecha);
    if (dia.fecha < desde) {
      errores.push(
        `El día ${diaCorto(dia.fecha)} no se puede elegir: elige días desde el ${fechaLarga(desde)}`,
      );
    } else if (!dentroDelRango(dia.fecha, inicioDia, finDia)) {
      advertencias.push(`El día ${diaCorto(dia.fecha)} está fuera del inicio y fin tentativos`);
    }
    const turnos = turnosDe(dia);
    const erroresTurnos = erroresDeTurnos(turnos);
    for (const error of erroresTurnos) {
      errores.push(`El día ${diaCorto(dia.fecha)}: ${error}`);
    }
    // REQ-091: se acepta, pero se avisa por si fue un error al escribir la hora.
    const nocturno = turnos.find((t) => cruzaMedianoche(t.horaInicio, t.horaFin));
    if (erroresTurnos.length === 0 && nocturno) {
      advertencias.push(
        `El día ${diaCorto(dia.fecha)}: el turno ${nocturno.horaInicio}–${nocturno.horaFin} termina al día siguiente`,
      );
    }
  }
  const pasados = avisoFechaLimite([...vistas], plan.fechaLimite);
  if (pasados) advertencias.push(pasados);
  return { errores, advertencias };
}

/**
 * Aviso de los días que pasan la fecha límite, o `null` si ninguno la pasa: «El día 12/02 pasa la
 * fecha límite (10/02/2027)» o «Los días 11/02 y 12/02 pasan la fecha límite (10/02/2027)».
 */
export function avisoFechaLimite(
  fechas: readonly string[],
  fechaLimite: string | null,
): string | null {
  if (fechaLimite === null) return null;
  const pasados = fechas
    .filter((f) => f > fechaLimite)
    .sort()
    .map(diaCorto);
  if (pasados.length === 0) return null;
  const limite = `la fecha límite (${fechaLarga(fechaLimite)})`;
  return pasados.length === 1
    ? `El día ${pasados[0]} pasa ${limite}`
    : `Los días ${pasados.slice(0, -1).join(', ')} y ${pasados.at(-1)} pasan ${limite}`;
}

/**
 * Valida las fechas de los días que se reprograman o se agregan a un servicio ya programado: no
 * antes de la asignación, ni dos en la misma fecha, ni en un día que ya tiene el plan. Pasar la
 * fecha límite no es error, pero se avisa (queda en el historial).
 */
export function validarCambioDeDias(datos: {
  fechas: readonly string[];
  fechaAsignacion: string;
  fechaLimite: string | null;
  /** Fechas de los días vigentes del servicio que no se mueven. */
  ocupadas: readonly string[];
}): ResultadoPlan {
  const errores: string[] = [];
  const advertencias: string[] = [];
  const unicas = [...new Set(datos.fechas)].sort();
  if (unicas.some((fecha) => fecha < datos.fechaAsignacion)) {
    errores.push(
      `El día no puede ser anterior a la asignación (${fechaLarga(datos.fechaAsignacion)})`,
    );
  }
  for (const fecha of unicas) {
    if (datos.fechas.filter((f) => f === fecha).length > 1) {
      errores.push(`Dos días quedan en la misma fecha (${diaCorto(fecha)})`);
    }
    if (datos.ocupadas.includes(fecha)) {
      errores.push(`El servicio ya tiene programado el día ${diaCorto(fecha)}`);
    }
  }
  const pasado = avisoFechaLimite(unicas, datos.fechaLimite);
  if (pasado) advertencias.push(pasado);
  return { errores, advertencias };
}

/** Inicio y fin tentativos del servicio, en hora de Lima (`AAAA-MM-DDTHH:mm`). */
export interface RangoTentativo {
  inicio: string;
  fin: string;
}

/** Un día del plan con lo necesario para saber cuándo empieza y cuándo termina. */
type DiaConHorario = { fecha: string } & Parameters<typeof turnosDe>[0];

const MINUTO_MS = 60_000;
const aMs = (fechaHora: string) => Date.parse(`${fechaHora}:00.000Z`);
const aFechaHora = (ms: number) => new Date(ms).toISOString().slice(0, 16);

/** Inicio del primer día y fin del último; `null` sin días o si alguno no tiene horario. */
function extremosDelPlan(dias: readonly DiaConHorario[]): { inicio: number; fin: number } | null {
  let inicio = Infinity;
  let fin = -Infinity;
  for (const dia of dias) {
    const turnos = turnosDe(dia);
    if (turnos.length === 0) return null;
    const medianoche = aMs(`${dia.fecha}T00:00`);
    for (const turno of turnos) {
      inicio = Math.min(inicio, medianoche + minutos(turno.horaInicio) * MINUTO_MS);
      fin = Math.max(fin, medianoche + finAbsoluto(turno) * MINUTO_MS);
    }
  }
  return dias.length === 0 ? null : { inicio, fin };
}

/**
 * Rango tentativo que le queda al servicio cuando se reprograman todos los días que faltan
 * (REQ-161). Recibe los días vigentes del plan, también los ya trabajados, antes y después:
 *
 * - Si los días estaban dentro del rango, se corre con ellos y conserva la holgura que tenía: el
 *   inicio, lo que se movió el primer día; el fin, lo que se movió el último. Con días ya
 *   trabajados el primero no cambia, así que el inicio queda donde está.
 * - Si alguno ya estaba fuera (una reprogramación anterior que no movió el rango), no hay holgura
 *   que conservar: va del inicio del primer día al fin del último.
 *
 * `null` si no se puede calcular (sin días, o días sin horario): el rango se deja como está.
 */
export function rangoAlReprogramar(
  rango: RangoTentativo,
  antes: readonly DiaConHorario[],
  despues: readonly DiaConHorario[],
): RangoTentativo | null {
  const previo = extremosDelPlan(antes);
  const nuevo = extremosDelPlan(despues);
  if (!previo || !nuevo) return null;
  const holguraInicio = previo.inicio - aMs(rango.inicio);
  const holguraFin = aMs(rango.fin) - previo.fin;
  const dentro = holguraInicio >= 0 && holguraFin >= 0;
  return {
    inicio: aFechaHora(nuevo.inicio - (dentro ? holguraInicio : 0)),
    fin: aFechaHora(nuevo.fin + (dentro ? holguraFin : 0)),
  };
}

/** Texto «2/4» del día dentro del plan del servicio. */
export function textoNumeroDia(numero: number, total: number): string {
  return `${numero}/${total}`;
}
