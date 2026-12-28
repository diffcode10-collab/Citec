/**
 * Plan semanal propuesto por reglas (REQ-115). Reparte los servicios pendientes de una base entre
 * sus cuadrillas en los días laborables de la semana y dice por qué. Es una propuesta: nada se
 * programa hasta que el analista la confirma. Código puro: sin base de datos ni reloj.
 *
 * Reglas, en orden:
 * 1. Se atiende primero al de fecha límite más cercana (sin fecha límite, al final) y, a igual
 *    fecha, al de mayor prioridad y luego al asignado antes.
 * 2. Solo entran días entre su asignación y su fecha límite.
 * 3. La cuadrilla debe tener capacidad y una franja de horario libre ese día.
 * 4. Si una cuadrilla ya va a la misma zona, se une a ella; si no, el primer día con cupo, con la
 *    cuadrilla menos cargada.
 */
import { compararPrioridad, etiquetaPrioridad, type Prioridad } from './prioridad';
import { diaCorto, fechaLarga, type Turno } from './programacion-dias';

const MINUTOS_DIA = 1440;

const aMinutos = (hora: string) => Number(hora.slice(0, 2)) * 60 + Number(hora.slice(3, 5));
const aHora = (minutos: number) =>
  `${String(Math.floor(minutos / 60)).padStart(2, '0')}:${String(minutos % 60).padStart(2, '0')}`;

/** Fin del turno en minutos; si termina antes de empezar, es del día siguiente (REQ-091). */
const finDe = (turno: Turno) => {
  const fin = aMinutos(turno.horaFin);
  return fin <= aMinutos(turno.horaInicio) ? fin + MINUTOS_DIA : fin;
};

export function turnosSeCruzan(a: Turno, b: Turno): boolean {
  return aMinutos(a.horaInicio) < finDe(b) && aMinutos(b.horaInicio) < finDe(a);
}

/**
 * Franjas en que se parte la jornada para atender `capacidad` servicios, en medias horas. Con
 * 07:00–18:00 y capacidad 2: 07:00–12:30 y 12:30–18:00.
 */
export function franjasDelDia(horario: Turno, capacidad: number): Turno[] {
  const inicio = aMinutos(horario.horaInicio);
  const total = aMinutos(horario.horaFin) - inicio;
  if (capacidad <= 0 || total <= 0) return [];
  const duracion = Math.max(30, Math.floor(total / capacidad / 30) * 30);
  const franjas: Turno[] = [];
  for (let i = 0; i < capacidad && (i + 1) * duracion <= total; i += 1) {
    franjas.push({
      horaInicio: aHora(inicio + i * duracion),
      horaFin: aHora(inicio + (i + 1) * duracion),
    });
  }
  return franjas;
}

/** Primera franja que no se cruza con lo ocupado; `null` si no queda ninguna. */
export function franjaLibre(
  horario: Turno,
  capacidad: number,
  ocupados: readonly Turno[],
): Turno | null {
  return (
    franjasDelDia(horario, capacidad).find((f) => !ocupados.some((o) => turnosSeCruzan(f, o))) ??
    null
  );
}

// ───────────── Datos de entrada ─────────────

/** Lo que una cuadrilla ya tiene programado un día. */
export interface OcupacionDia {
  fecha: string;
  /** Un elemento por servicio: su horario (puede faltar en días antiguos) y su zona. */
  servicios: { turnos: Turno[]; zona: string | null }[];
}

export interface CuadrillaPlan {
  id: number;
  codigo: string;
  /** Servicios por día (la suya o la del parámetro). */
  capacidad: number;
  ocupacion: OcupacionDia[];
}

export interface ServicioParaPlan {
  id: number;
  fechaAsignacion: string;
  fechaLimite: string | null;
  prioridad: Prioridad | null;
  /** Zona de movilización de la instalación o, sin ella, su distrito. */
  zona: string | null;
}

export interface ContextoPlan {
  /** Días en que se puede proponer (`AAAA-MM-DD`): laborables y aún por venir. */
  dias: readonly string[];
  /** Jornada contractual. */
  horario: Turno;
  cuadrillas: readonly CuadrillaPlan[];
}

// ───────────── Propuesta ─────────────

export interface FilaPlanSemanal extends Turno {
  servicioId: number;
  fecha: string;
  cuadrillaId: number;
}

export interface PropuestaServicio extends FilaPlanSemanal {
  /** Por qué se propone ese día y esa cuadrilla. */
  razones: string[];
}

/** Por qué un servicio pendiente queda fuera de la propuesta. */
export const MOTIVOS_FUERA_DEL_PLAN = [
  'PLAZO_VENCIDO',
  'SIN_PREVALORIZACION',
  'HOMOLOGACION_PENDIENTE',
  'POR_REPROGRAMAR',
  'OBSERVADO',
  'SIN_CUPO',
  'ASIGNADO_DESPUES',
] as const;
export type MotivoFueraDelPlan = (typeof MOTIVOS_FUERA_DEL_PLAN)[number];

export const TEXTO_FUERA_DEL_PLAN: Record<
  MotivoFueraDelPlan,
  { titulo: string; explicacion: string }
> = {
  PLAZO_VENCIDO: {
    titulo: 'Su fecha límite es anterior a los días del plan',
    explicacion: 'Coordina una nueva fecha límite con Solgas y actualízala en el servicio.',
  },
  SIN_PREVALORIZACION: {
    titulo: 'Sin prevalorización cerrada',
    explicacion: 'Cierra la valorización preliminar para poder programarlos.',
  },
  HOMOLOGACION_PENDIENTE: {
    titulo: 'Homologación pendiente',
    explicacion: 'Concluye la homologación para poder programarlos.',
  },
  POR_REPROGRAMAR: {
    titulo: 'Su programación ya pasó',
    explicacion: 'Se reprograman desde su ficha, con el motivo y la acción tomada.',
  },
  OBSERVADO: {
    titulo: 'Observados',
    explicacion: 'Resuelve la observación y prográmalos desde su ficha.',
  },
  SIN_CUPO: {
    titulo: 'Sin cupo esta semana',
    explicacion:
      'Las cuadrillas ya no tienen capacidad ni horario libre en los días que permite su plazo.',
  },
  ASIGNADO_DESPUES: {
    titulo: 'Asignados después de esta semana',
    explicacion: 'Un servicio no se programa antes de su fecha de asignación.',
  },
};

export interface ResultadoPlanSemanal {
  propuestos: PropuestaServicio[];
  fuera: { servicioId: number; motivo: MotivoFueraDelPlan }[];
}

const zonaComparable = (zona: string | null) =>
  zona
    ?.normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase() || null;

/** Orden de atención: fecha límite, prioridad, antigüedad de la asignación. */
export function compararParaPlan(a: ServicioParaPlan, b: ServicioParaPlan): number {
  return (
    (a.fechaLimite ?? '9999-12-31').localeCompare(b.fechaLimite ?? '9999-12-31') ||
    compararPrioridad(a.prioridad, b.prioridad) ||
    a.fechaAsignacion.localeCompare(b.fechaAsignacion) ||
    a.id - b.id
  );
}

/** Reparte los servicios que ya se pueden programar. */
export function proponerPlanSemanal(
  servicios: readonly ServicioParaPlan[],
  contexto: ContextoPlan,
): ResultadoPlanSemanal {
  const dias = [...contexto.dias].sort();
  const carga = new Map<string, { turnos: Turno[]; zona: string | null }[]>();
  const clave = (cuadrillaId: number, fecha: string) => `${cuadrillaId}|${fecha}`;
  for (const cuadrilla of contexto.cuadrillas) {
    for (const dia of cuadrilla.ocupacion) {
      carga.set(clave(cuadrilla.id, dia.fecha), [...dia.servicios]);
    }
  }

  const propuestos: PropuestaServicio[] = [];
  const fuera: ResultadoPlanSemanal['fuera'] = [];
  for (const servicio of [...servicios].sort(compararParaPlan)) {
    const posibles = dias.filter(
      (d) =>
        d >= servicio.fechaAsignacion &&
        (servicio.fechaLimite === null || d <= servicio.fechaLimite),
    );
    if (posibles.length === 0) {
      const ultimo = dias.at(-1);
      const despues = ultimo !== undefined && servicio.fechaAsignacion > ultimo;
      const sinDias = dias.length === 0;
      fuera.push({
        servicioId: servicio.id,
        motivo: despues ? 'ASIGNADO_DESPUES' : sinDias ? 'SIN_CUPO' : 'PLAZO_VENCIDO',
      });
      continue;
    }

    const zona = zonaComparable(servicio.zona);
    const opciones = posibles.flatMap((fecha) =>
      contexto.cuadrillas.flatMap((cuadrilla) => {
        const actuales = carga.get(clave(cuadrilla.id, fecha)) ?? [];
        if (actuales.length >= cuadrilla.capacidad) return [];
        const franja = franjaLibre(
          contexto.horario,
          cuadrilla.capacidad,
          actuales.flatMap((s) => s.turnos),
        );
        if (!franja) return [];
        const mismaZona = zona !== null && actuales.some((s) => zonaComparable(s.zona) === zona);
        return [{ fecha, cuadrilla, franja, mismaZona, carga: actuales.length }];
      }),
    );
    opciones.sort(
      (a, b) =>
        Number(b.mismaZona) - Number(a.mismaZona) ||
        a.fecha.localeCompare(b.fecha) ||
        a.carga - b.carga ||
        a.cuadrilla.codigo.localeCompare(b.cuadrilla.codigo),
    );
    const elegida = opciones[0];
    if (!elegida) {
      fuera.push({ servicioId: servicio.id, motivo: 'SIN_CUPO' });
      continue;
    }

    const llave = clave(elegida.cuadrilla.id, elegida.fecha);
    carga.set(llave, [
      ...(carga.get(llave) ?? []),
      { turnos: [elegida.franja], zona: servicio.zona },
    ]);
    const prioridad = etiquetaPrioridad(servicio.prioridad);
    propuestos.push({
      servicioId: servicio.id,
      fecha: elegida.fecha,
      cuadrillaId: elegida.cuadrilla.id,
      ...elegida.franja,
      razones: [
        servicio.fechaLimite
          ? `Vence el ${fechaLarga(servicio.fechaLimite)}`
          : 'Sin fecha límite: va después de los que tienen plazo',
        ...(prioridad ? [`Prioridad ${prioridad.toLowerCase()}`] : []),
        elegida.mismaZona
          ? `La cuadrilla ya va a ${servicio.zona!.trim()} ese día`
          : 'Primer día con cupo dentro de su plazo',
      ],
    });
  }
  propuestos.sort(
    (a, b) =>
      a.fecha.localeCompare(b.fecha) ||
      a.cuadrillaId - b.cuadrillaId ||
      a.horaInicio.localeCompare(b.horaInicio),
  );
  return { propuestos, fuera };
}

// ───────────── Ajustes del analista ─────────────

export interface RevisionFila {
  /** Impiden confirmar la fila: el servidor también los rechaza. */
  errores: string[];
  /** Se pueden confirmar, igual que al programar a mano. */
  avisos: string[];
}

/**
 * Revisa el plan después de los ajustes: plazo y horario de cada fila, y la capacidad y los
 * cruces de cada cuadrilla con lo ya programado y con las otras filas.
 */
export function revisarPlanSemanal(
  filas: readonly FilaPlanSemanal[],
  servicios: ReadonlyMap<number, Pick<ServicioParaPlan, 'fechaAsignacion' | 'fechaLimite'>>,
  cuadrillas: readonly CuadrillaPlan[],
): Map<number, RevisionFila> {
  const resultado = new Map<number, RevisionFila>();
  const porId = new Map(cuadrillas.map((c) => [c.id, c]));
  for (const fila of filas) {
    const errores: string[] = [];
    const avisos: string[] = [];
    const servicio = servicios.get(fila.servicioId);
    if (!fila.fecha) errores.push('Indica el día');
    else if (servicio && fila.fecha < servicio.fechaAsignacion) {
      errores.push(`Es anterior a su asignación (${fechaLarga(servicio.fechaAsignacion)})`);
    } else if (servicio?.fechaLimite && fila.fecha > servicio.fechaLimite) {
      errores.push(`Pasa su fecha límite (${fechaLarga(servicio.fechaLimite)})`);
    }
    const conHoras = fila.horaInicio !== '' && fila.horaFin !== '';
    if (!conHoras) errores.push('Indica el horario');
    else if (fila.horaInicio === fila.horaFin) {
      errores.push('La hora de fin debe ser distinta de la de inicio');
    }

    const cuadrilla = porId.get(fila.cuadrillaId);
    if (!cuadrilla) errores.push('Elige la cuadrilla');
    else if (fila.fecha) {
      const previos = cuadrilla.ocupacion.find((o) => o.fecha === fila.fecha)?.servicios ?? [];
      const otras = filas.filter(
        (o) =>
          o.servicioId !== fila.servicioId &&
          o.cuadrillaId === fila.cuadrillaId &&
          o.fecha === fila.fecha,
      );
      const total = previos.length + otras.length + 1;
      if (cuadrilla.capacidad > 0 && total > cuadrilla.capacidad) {
        avisos.push(
          `${cuadrilla.codigo} tendría ${total} servicios el ${diaCorto(fila.fecha)} y su capacidad es ${cuadrilla.capacidad}`,
        );
      }
      const ocupados = [
        ...previos.flatMap((p) => p.turnos),
        ...otras.filter((o) => o.horaInicio !== '' && o.horaFin !== ''),
      ];
      if (conHoras && ocupados.some((o) => turnosSeCruzan(fila, o))) {
        avisos.push(
          `Se cruza con otro servicio de ${cuadrilla.codigo}: su personal ocupado no se asignará`,
        );
      }
    }
    resultado.set(fila.servicioId, { errores, avisos });
  }
  return resultado;
}
