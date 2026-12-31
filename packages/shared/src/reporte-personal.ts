import Decimal from 'decimal.js';
import { diasDeSemana, esDiaLaborable } from './capacidad';
import type { EstadoDia } from './programacion-dias';
import type { Numero } from './valorizacion';

/**
 * Reporte de personal (REQ-152): qué hizo cada persona en un período y a quién le falta trabajo.
 * Código puro.
 *
 * - **Horas ejecutadas** de una persona: las horas-hombre que se le registraron ese día; si no hay,
 *   las horas ejecutadas del día en que estuvo asignada.
 * - **Horas programadas**: las estimadas al programar sus días.
 * - **Carga**: lo ejecutado en los días ya trabajados más lo programado en los que faltan.
 * - **Ocupación**: carga ÷ (días laborables × jornada). Si el período pasa de esta semana, se mide
 *   hasta el domingo: lo que sigue todavía no se programa y haría ver a todos sin trabajo.
 */

/** Un día en que la persona estuvo asignada a un servicio. */
export interface DiaAsignado {
  /** `AAAA-MM-DD`. */
  fecha: string;
  servicioId: number;
  instalacion: string;
  actividad: string;
  estado: EstadoDia;
  horasEstimadas: Numero | null;
  /** Del día de trabajo, igual para toda la cuadrilla. */
  horasEjecutadas: Numero | null;
  /** Las que se registraron a esta persona; `null` si no se registraron. */
  horasHombre: Numero | null;
}

export type NivelOcupacion = 'SIN_ASIGNACION' | 'POCA' | 'NORMAL' | 'EXCEDIDA';

export const NOMBRE_NIVEL_OCUPACION: Record<NivelOcupacion, string> = {
  SIN_ASIGNACION: 'Sin asignación',
  POCA: 'Poca asignación',
  NORMAL: 'Normal',
  EXCEDIDA: 'Más de su jornada',
};

export interface PeriodoPersonal {
  desde: string;
  hasta: string;
  /** Día de hoy en Lima. */
  hoy: string;
  /** Horas de un día normal de trabajo. */
  jornada: Numero;
  /** 6 = lunes a sábado. */
  diasLaborables: number;
  /** Por debajo de este porcentaje, la persona sale con «poca asignación». */
  ocupacionMinima: Numero;
}

export interface ResumenPersona {
  servicios: number;
  serviciosEjecutados: number;
  instalaciones: number;
  /** Días de calendario con asignación y, de ellos, los ya ejecutados. */
  diasAsignados: number;
  diasEjecutados: number;
  horasProgramadas: string;
  horasEjecutadas: string;
  /** Porcentaje; `null` si el período no tiene días laborables. */
  ocupacion: string | null;
  nivel: NivelOcupacion | null;
}

export interface HorasPorActividad {
  actividad: string;
  personas: number;
  servicios: number;
  horasProgramadas: string;
  horasEjecutadas: string;
}

const dos = (valor: Decimal) => valor.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
const sumar = (valores: readonly Decimal[]) =>
  valores.reduce((total, v) => total.plus(v), new Decimal(0));
const distintos = <T>(valores: readonly T[]) => new Set(valores).size;

/** Horas que la persona trabajó ese día. Un día sin ejecutar no suma. */
export function horasTrabajadasEn(dia: DiaAsignado): Decimal {
  if (dia.horasHombre !== null) return new Decimal(dia.horasHombre);
  return new Decimal(dia.estado === 'EJECUTADO' ? (dia.horasEjecutadas ?? 0) : 0);
}

/** Último día que cuenta para la ocupación: el fin del período o el domingo de esta semana. */
export function corteDeOcupacion({
  desde,
  hasta,
  hoy,
}: Pick<PeriodoPersonal, 'desde' | 'hasta' | 'hoy'>): string {
  const domingo = diasDeSemana(hoy)[6]!;
  return desde <= domingo && domingo < hasta ? domingo : hasta;
}

/** Días laborables del período que cuentan para la ocupación. */
export function diasLaborablesDe(periodo: PeriodoPersonal): number {
  const corte = Date.parse(`${corteDeOcupacion(periodo)}T00:00:00.000Z`);
  let dias = 0;
  for (let ms = Date.parse(`${periodo.desde}T00:00:00.000Z`); ms <= corte; ms += 86_400_000) {
    const fecha = new Date(ms).toISOString().slice(0, 10);
    if (esDiaLaborable(fecha, periodo.diasLaborables)) dias += 1;
  }
  return dias;
}

export function resumirPersona(
  dias: readonly DiaAsignado[],
  periodo: PeriodoPersonal,
): ResumenPersona {
  const ejecutados = dias.filter((d) => d.estado === 'EJECUTADO');
  const corte = corteDeOcupacion(periodo);
  const disponibles = new Decimal(diasLaborablesDe(periodo)).times(periodo.jornada);
  const carga = sumar(
    dias
      .filter((d) => d.fecha <= corte)
      .map((d) =>
        d.estado === 'EJECUTADO' ? horasTrabajadasEn(d) : new Decimal(d.horasEstimadas ?? 0),
      ),
  );
  const ocupacion = disponibles.gt(0) ? carga.div(disponibles).times(100) : null;
  let nivel: NivelOcupacion | null = null;
  if (ocupacion !== null) {
    if (!dias.some((d) => d.fecha <= corte)) nivel = 'SIN_ASIGNACION';
    else if (ocupacion.lt(periodo.ocupacionMinima)) nivel = 'POCA';
    else nivel = ocupacion.gt(100) ? 'EXCEDIDA' : 'NORMAL';
  }
  return {
    servicios: distintos(dias.map((d) => d.servicioId)),
    serviciosEjecutados: distintos(ejecutados.map((d) => d.servicioId)),
    instalaciones: distintos(dias.map((d) => d.instalacion)),
    diasAsignados: distintos(dias.map((d) => d.fecha)),
    diasEjecutados: distintos(ejecutados.map((d) => d.fecha)),
    horasProgramadas: dos(sumar(dias.map((d) => new Decimal(d.horasEstimadas ?? 0)))),
    horasEjecutadas: dos(sumar(dias.map(horasTrabajadasEn))),
    ocupacion: ocupacion === null ? null : dos(ocupacion),
    nivel,
  };
}

/** Horas-hombre por actividad: suma las horas de cada persona. De más a menos ejecutadas. */
export function horasPorActividad(
  personas: readonly { id: number; dias: readonly DiaAsignado[] }[],
): HorasPorActividad[] {
  const grupos = new Map<string, { personaId: number; dia: DiaAsignado }[]>();
  for (const persona of personas) {
    for (const dia of persona.dias) {
      const grupo = grupos.get(dia.actividad) ?? [];
      grupo.push({ personaId: persona.id, dia });
      grupos.set(dia.actividad, grupo);
    }
  }
  return [...grupos]
    .map(([actividad, filas]) => ({
      actividad,
      personas: distintos(filas.map((f) => f.personaId)),
      servicios: distintos(filas.map((f) => f.dia.servicioId)),
      horasProgramadas: dos(sumar(filas.map((f) => new Decimal(f.dia.horasEstimadas ?? 0)))),
      horasEjecutadas: dos(sumar(filas.map((f) => horasTrabajadasEn(f.dia)))),
    }))
    .sort(
      (a, b) =>
        new Decimal(b.horasEjecutadas).comparedTo(a.horasEjecutadas) ||
        new Decimal(b.horasProgramadas).comparedTo(a.horasProgramadas) ||
        a.actividad.localeCompare(b.actividad, 'es'),
    );
}
