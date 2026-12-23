import { type FechaLimite, tieneFechaLimite } from './alertas';
import type { EstadoServicio } from './estados-servicio';
import {
  type CausaReprogramacion,
  type ReprogramacionConCausa,
  reprogramacionesPorCausa,
} from './plan-accion';
import { diaEnLima, ESTADOS_ABIERTOS, esMes, mesDe, rangoDeMes } from './tablero';

/**
 * Indicadores de cumplimiento del panel de inicio (REQ-066, fuera del contrato): lo programado en
 * un mes frente a lo ejecutado, a tiempo, pendiente, reprogramado y vencido, con el avance
 * semanal y las reprogramaciones por causa. Código puro: sin base de datos ni reloj.
 *
 * Definiciones (decididas para REQ-066; ver docs/03, sección 6):
 * - **Programado en el mes**: el servicio tuvo algún día del plan en el mes (programado, en
 *   curso, ejecutado o reprogramado; no los anulados). Sin días (datos anteriores a REQ-057), su
 *   fecha programada. Un servicio cuenta una vez por mes aunque tenga varios días. No cuentan
 *   los cancelados.
 * - **Ejecutado en el mes**: de los programados, los culminados (estado «Ejecutado») en el mes
 *   (día de Lima de la culminación). Así, programados = ejecutados + pendientes.
 * - **% de cumplimiento** = ejecutados ÷ programados.
 * - **A tiempo**: ejecutado con la culminación hasta su fecha límite (sin fecha límite no vence,
 *   REQ-054, y cuenta a tiempo). **% a tiempo** = a tiempo ÷ ejecutados.
 * - **Pendientes**: programados en el mes que no se ejecutaron en él.
 * - **Reprogramaciones**: las del historial cuya fecha movida cae en el mes (sin ella, la fecha en
 *   que se registró).
 * - **Vencido acumulado**: servicios de cualquier mes con la fecha límite pasada y sin culminar
 *   al corte: hoy para el mes actual (igual que la tarjeta del día) o el cierre del mes para uno
 *   pasado.
 */

/** Listas que abre cada indicador. */
export const INDICADORES_CUMPLIMIENTO = [
  'PROGRAMADOS',
  'EJECUTADOS',
  'PENDIENTES',
  'REPROGRAMADOS',
  'VENCIDOS',
] as const;
export type IndicadorCumplimiento = (typeof INDICADORES_CUMPLIMIENTO)[number];

/** Datos mínimos de un servicio para los indicadores de cumplimiento. */
export interface ServicioCumplimiento {
  estado: EstadoServicio;
  fechaLimite: FechaLimite;
  fechaProgramada: Date | string | null;
  /** Instante de la culminación (fecha y hora). */
  culminadoEn: Date | string | null;
  /**
   * Fechas de los días del plan que no se anularon (programados, en curso, ejecutados y
   * reprogramados). Bastan las del mes; la curva del año necesita las de todo el año. `null` si el servicio no tiene días (datos anteriores
   * a REQ-057): entonces se lee su fecha programada.
   */
  diasDelPlan: readonly (Date | string)[] | null;
}

/** Una reprogramación del historial. */
export interface ReprogramacionCumplimiento {
  /** Día (o instante) en que se registró. */
  fecha: Date | string;
  /** Día que se movió (`AAAA-MM-DD`), si se conoce. */
  fechaMovida: string | null;
  motivo: ReprogramacionConCausa['motivo'];
}

export interface ContextoCumplimiento {
  /** Mes de los indicadores, `AAAA-MM`. */
  mes: string;
  /** Hoy en Lima, `AAAA-MM-DD`. */
  hoy: string;
}

const dia = (fecha: Date | string): string =>
  typeof fecha === 'string' ? fecha.slice(0, 10) : fecha.toISOString().slice(0, 10);

const DIA_MS = 86_400_000;
const sumar = (fecha: string, dias: number) =>
  new Date(Date.parse(`${fecha}T00:00:00.000Z`) + dias * DIA_MS).toISOString().slice(0, 10);

/** Porcentaje con un decimal; `null` si no hay base. */
export function porcentaje(parte: number, total: number): number | null {
  return total > 0 ? Math.round((parte / total) * 1000) / 10 : null;
}

/** Día de corte del vencido acumulado: hoy en el mes actual (o futuro), el último del mes si pasó. */
export function corteDelMes(mes: string, hoy: string): string {
  const ultimo = sumar(rangoDeMes(mes).hasta, -1);
  return ultimo < hoy ? ultimo : hoy;
}

/** Semanas del mes (de lunes a domingo, recortadas al mes), numeradas desde 1. */
export function semanasDelMes(mes: string): { numero: number; desde: string; hasta: string }[] {
  if (!esMes(mes)) throw new RangeError(`Mes no válido: ${mes}`);
  const { desde: inicio, hasta: siguiente } = rangoDeMes(mes);
  const ultimo = sumar(siguiente, -1);
  const semanas: { numero: number; desde: string; hasta: string }[] = [];
  let desde = inicio;
  while (desde <= ultimo) {
    const indice = (new Date(`${desde}T00:00:00.000Z`).getUTCDay() + 6) % 7; // lunes = 0
    const domingo = sumar(desde, 6 - indice);
    const hasta = domingo < ultimo ? domingo : ultimo;
    semanas.push({ numero: semanas.length + 1, desde, hasta });
    desde = sumar(hasta, 1);
  }
  return semanas;
}

/** Primer día del plan del servicio dentro del mes; `null` si no se programó en él. */
export function programadoEnMes(servicio: ServicioCumplimiento, mes: string): string | null {
  if (servicio.estado === 'CANCELADO') return null;
  const fechas =
    servicio.diasDelPlan === null
      ? servicio.fechaProgramada
        ? [dia(servicio.fechaProgramada)]
        : []
      : servicio.diasDelPlan.map(dia);
  const delMes = fechas.filter((f) => mesDe(f) === mes).sort();
  return delMes[0] ?? null;
}

/** Día (Lima) en que se culminó, si está ejecutado. */
function diaCulminado(servicio: ServicioCumplimiento): string | null {
  return servicio.estado === 'EJECUTADO' && servicio.culminadoEn !== null
    ? diaEnLima(servicio.culminadoEn)
    : null;
}

/** Culminado hasta su fecha límite (o sin ella). `null` si no está ejecutado. */
export function ejecutadoATiempo(servicio: ServicioCumplimiento): boolean | null {
  const culminado = diaCulminado(servicio);
  if (culminado === null) return null;
  return !tieneFechaLimite(servicio.fechaLimite) || culminado <= dia(servicio.fechaLimite);
}

/** Vencido al corte: fecha límite pasada y sin culminar a esa fecha. */
export function vencidoAlCorte(
  servicio: ServicioCumplimiento,
  corte: string,
  hoy: string,
): boolean {
  if (servicio.estado === 'CANCELADO' || !tieneFechaLimite(servicio.fechaLimite)) return false;
  if (dia(servicio.fechaLimite) >= corte) return false;
  // Al día de hoy, como la tarjeta «Vencido acumulado»: abierto ahora.
  if (corte >= hoy) return ESTADOS_ABIERTOS.includes(servicio.estado);
  // Al cierre de un mes pasado: abierto, o culminado después del corte.
  if (servicio.culminadoEn === null) return ESTADOS_ABIERTOS.includes(servicio.estado);
  return diaEnLima(servicio.culminadoEn) > corte;
}

/** Cómo cuenta un servicio en los indicadores del mes. */
export interface ClasificacionCumplimiento {
  /** Primer día del plan en el mes, o `null` si no se programó en él. */
  programado: string | null;
  /** Día de la culminación si se ejecutó en el mes (y estaba programado en él). */
  ejecutado: string | null;
  /** Solo si se ejecutó en el mes. */
  aTiempo: boolean | null;
  pendiente: boolean;
  vencido: boolean;
}

export function clasificarCumplimiento(
  servicio: ServicioCumplimiento,
  { mes, hoy }: ContextoCumplimiento,
): ClasificacionCumplimiento {
  const programado = programadoEnMes(servicio, mes);
  const culminado = diaCulminado(servicio);
  const ejecutado =
    programado !== null && culminado !== null && mesDe(culminado) === mes ? culminado : null;
  return {
    programado,
    ejecutado,
    aTiempo: ejecutado === null ? null : ejecutadoATiempo(servicio),
    pendiente: programado !== null && ejecutado === null,
    vencido: vencidoAlCorte(servicio, corteDelMes(mes, hoy), hoy),
  };
}

/** Mes en que cuenta una reprogramación: el del día movido o, sin él, el de su registro. */
export function mesDeReprogramacion(reprogramacion: ReprogramacionCumplimiento): string {
  return mesDe(reprogramacion.fechaMovida ?? diaEnLima(reprogramacion.fecha));
}

export interface ResumenCumplimiento {
  programados: number;
  ejecutados: number;
  /** % de cumplimiento (ejecutados ÷ programados), un decimal; `null` sin programados. */
  cumplimiento: number | null;
  aTiempo: number;
  /** % a tiempo (a tiempo ÷ ejecutados), un decimal; `null` sin ejecutados. */
  porcentajeATiempo: number | null;
  pendientes: number;
  reprogramaciones: number;
  vencidos: number;
}

/**
 * Indicadores del mes de una lista de servicios (ya filtrada por bases y lote) y de sus
 * reprogramaciones.
 */
export function resumirCumplimiento(
  servicios: readonly ServicioCumplimiento[],
  reprogramaciones: readonly ReprogramacionCumplimiento[],
  contexto: ContextoCumplimiento,
): ResumenCumplimiento {
  let programados = 0;
  let ejecutados = 0;
  let aTiempo = 0;
  let vencidos = 0;
  for (const servicio of servicios) {
    const c = clasificarCumplimiento(servicio, contexto);
    if (c.programado !== null) programados += 1;
    if (c.ejecutado !== null) ejecutados += 1;
    if (c.aTiempo) aTiempo += 1;
    if (c.vencido) vencidos += 1;
  }
  return {
    programados,
    ejecutados,
    cumplimiento: porcentaje(ejecutados, programados),
    aTiempo,
    porcentajeATiempo: porcentaje(aTiempo, ejecutados),
    pendientes: programados - ejecutados,
    reprogramaciones: reprogramaciones.filter((r) => mesDeReprogramacion(r) === contexto.mes)
      .length,
    vencidos,
  };
}

export interface SemanaAvance {
  numero: number;
  desde: string;
  hasta: string;
  /** Programados del mes con su primer día hasta el fin de la semana. */
  programadoAcumulado: number;
  /** Ejecutados del mes hasta el fin de la semana; `null` en las semanas que aún no empiezan. */
  ejecutadoAcumulado: number | null;
}

/** Avance semanal del mes: programado acumulado frente a ejecutado acumulado. */
export function avanceSemanal(
  servicios: readonly ServicioCumplimiento[],
  contexto: ContextoCumplimiento,
): SemanaAvance[] {
  const clasificados = servicios.map((s) => clasificarCumplimiento(s, contexto));
  return semanasDelMes(contexto.mes).map((semana) => ({
    ...semana,
    programadoAcumulado: clasificados.filter(
      (c) => c.programado !== null && c.programado <= semana.hasta,
    ).length,
    ejecutadoAcumulado:
      semana.desde > contexto.hoy
        ? null
        : clasificados.filter((c) => c.ejecutado !== null && c.ejecutado <= semana.hasta).length,
  }));
}

/** Un punto de la curva S: lo acumulado hasta ese día (o hasta el fin de ese mes). */
export interface PuntoCurva {
  /** Día `AAAA-MM-DD` (curva del mes) o mes `AAAA-MM` (curva del año). */
  periodo: string;
  programadoAcumulado: number;
  /** `null` en los periodos que aún no empiezan. */
  ejecutadoAcumulado: number | null;
}

/**
 * Curva S del mes (REQ-088): por cada día, los servicios programados con su primer día del plan
 * hasta ese día y los ejecutados hasta ese día. Cierra en los totales del mes.
 */
export function curvaDelMes(
  servicios: readonly ServicioCumplimiento[],
  contexto: ContextoCumplimiento,
): PuntoCurva[] {
  const { desde, hasta } = rangoDeMes(contexto.mes);
  const programados = new Map<string, number>();
  const ejecutados = new Map<string, number>();
  for (const servicio of servicios) {
    const c = clasificarCumplimiento(servicio, contexto);
    if (c.programado !== null)
      programados.set(c.programado, (programados.get(c.programado) ?? 0) + 1);
    if (c.ejecutado !== null) ejecutados.set(c.ejecutado, (ejecutados.get(c.ejecutado) ?? 0) + 1);
  }
  const puntos: PuntoCurva[] = [];
  let programado = 0;
  let ejecutado = 0;
  for (let fecha = desde; fecha < hasta; fecha = sumar(fecha, 1)) {
    programado += programados.get(fecha) ?? 0;
    ejecutado += ejecutados.get(fecha) ?? 0;
    puntos.push({
      periodo: fecha,
      programadoAcumulado: programado,
      ejecutadoAcumulado: fecha > contexto.hoy ? null : ejecutado,
    });
  }
  return puntos;
}

/**
 * Curva S del año del mes elegido (REQ-088): por cada mes, de enero a diciembre, la suma de los
 * programados y de los ejecutados de cada mes hasta ese. Un servicio con días en dos meses cuenta
 * en ambos, igual que en los indicadores de cada mes. Necesita los días del plan de todo el año.
 */
export function curvaDelAnio(
  servicios: readonly ServicioCumplimiento[],
  contexto: ContextoCumplimiento,
): PuntoCurva[] {
  if (!esMes(contexto.mes)) throw new RangeError(`Mes no válido: ${contexto.mes}`);
  const anio = contexto.mes.slice(0, 4);
  const mesActual = mesDe(contexto.hoy);
  const puntos: PuntoCurva[] = [];
  let programado = 0;
  let ejecutado = 0;
  for (let numero = 1; numero <= 12; numero += 1) {
    const mes = `${anio}-${String(numero).padStart(2, '0')}`;
    for (const servicio of servicios) {
      const c = clasificarCumplimiento(servicio, { mes, hoy: contexto.hoy });
      if (c.programado !== null) programado += 1;
      if (c.ejecutado !== null) ejecutado += 1;
    }
    puntos.push({
      periodo: mes,
      programadoAcumulado: programado,
      ejecutadoAcumulado: mes > mesActual ? null : ejecutado,
    });
  }
  return puntos;
}

/** Reprogramaciones del mes por causa, de mayor a menor. */
export function causasDelMes(
  reprogramaciones: readonly ReprogramacionCumplimiento[],
  mes: string,
): CausaReprogramacion[] {
  return reprogramacionesPorCausa(reprogramaciones.filter((r) => mesDeReprogramacion(r) === mes));
}

/**
 * `true` si el servicio va en la lista del indicador. `reprogramadoEnMes` dice si tiene alguna
 * reprogramación del mes.
 */
export function enIndicadorCumplimiento(
  indicador: IndicadorCumplimiento,
  clasificacion: ClasificacionCumplimiento,
  reprogramadoEnMes: boolean,
): boolean {
  switch (indicador) {
    case 'PROGRAMADOS':
      return clasificacion.programado !== null;
    case 'EJECUTADOS':
      return clasificacion.ejecutado !== null;
    case 'PENDIENTES':
      return clasificacion.pendiente;
    case 'REPROGRAMADOS':
      return reprogramadoEnMes;
    case 'VENCIDOS':
      return clasificacion.vencido;
  }
}
