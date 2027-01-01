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

/**
 * Listas que abre cada indicador. `DEL_MES` son los programados más los cancelados y
 * `SIN_PROGRAMAR`, los pendientes que aún no tienen fecha (REQ-109). */
export const INDICADORES_CUMPLIMIENTO = [
  'PROGRAMADOS',
  'EJECUTADOS',
  'PENDIENTES',
  'REPROGRAMADOS',
  'VENCIDOS',
  'DEL_MES',
  'SIN_PROGRAMAR',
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
   * reprogramados); en un cancelado, también las que se anularon al cancelarlo. Bastan las del
   * mes; la curva del año necesita las de todo el año. `null` si el servicio no tiene días (datos
   * anteriores a REQ-057): entonces se lee su fecha programada.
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

/** Número de semana del año (ISO 8601: la semana es la de su jueves). */
export function semanaDelAnio(fecha: string): number {
  const indice = (new Date(`${fecha}T00:00:00.000Z`).getUTCDay() + 6) % 7; // lunes = 0
  const jueves = sumar(fecha, 3 - indice);
  const inicio = Date.parse(`${jueves.slice(0, 4)}-01-01T00:00:00.000Z`);
  return Math.floor((Date.parse(`${jueves}T00:00:00.000Z`) - inicio) / DIA_MS / 7) + 1;
}

/** Semanas del mes (de lunes a domingo, recortadas al mes), con su número en el año. */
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
    semanas.push({ numero: semanaDelAnio(desde), desde, hasta });
    desde = sumar(hasta, 1);
  }
  return semanas;
}

/** Primer día del plan en el mes, también de los cancelados. */
function primerDiaEnMes(servicio: ServicioCumplimiento, mes: string): string | null {
  const fechas =
    servicio.diasDelPlan === null
      ? servicio.fechaProgramada
        ? [dia(servicio.fechaProgramada)]
        : []
      : servicio.diasDelPlan.map(dia);
  const delMes = fechas.filter((f) => mesDe(f) === mes).sort();
  return delMes[0] ?? null;
}

/** Primer día del plan del servicio dentro del mes; `null` si no se programó en él. */
export function programadoEnMes(servicio: ServicioCumplimiento, mes: string): string | null {
  return servicio.estado === 'CANCELADO' ? null : primerDiaEnMes(servicio, mes);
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
  /** Estuvo en el plan del mes, aunque después se cancelara (REQ-109). */
  delMes: boolean;
  /** Pendiente sin fecha programada, hoy y de cualquier mes (REQ-109). */
  sinProgramar: boolean;
}

const estaSinProgramar = (servicio: ServicioCumplimiento) =>
  servicio.estado === 'PENDIENTE' && servicio.fechaProgramada === null;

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
    delMes: primerDiaEnMes(servicio, mes) !== null,
    sinProgramar: estaSinProgramar(servicio),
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

/** Programados del mes y, de ellos, los ejecutados. */
export interface ConteoDelMes {
  programados: number;
  ejecutados: number;
}

export interface SemanaAvance extends ConteoDelMes {
  /** Número de la semana en el año (ISO), como en el Planificador: «S49». */
  numero: number;
  desde: string;
  hasta: string;
  /** % de ejecutados ÷ programados de la semana; `null` sin programados. */
  cumplimiento: number | null;
}

/**
 * Avance semanal del mes (REQ-109): lo programado en cada semana (por su primer día del plan en
 * el mes) y cuánto de eso se ejecutó en el mes. No es acumulado; para eso está la curva S.
 */
export function avanceSemanal(
  servicios: readonly ServicioCumplimiento[],
  contexto: ContextoCumplimiento,
): SemanaAvance[] {
  const clasificados = servicios.map((s) => clasificarCumplimiento(s, contexto));
  return semanasDelMes(contexto.mes).map((semana) => {
    const deLaSemana = clasificados.filter(
      (c) => c.programado !== null && c.programado >= semana.desde && c.programado <= semana.hasta,
    );
    const programados = deLaSemana.length;
    const ejecutados = deLaSemana.filter((c) => c.ejecutado !== null).length;
    return {
      ...semana,
      programados,
      ejecutados,
      cumplimiento: porcentaje(ejecutados, programados),
    };
  });
}

/**
 * Programados y ejecutados del mes por grupo (REQ-109: actividad, cuadrilla…). `clavesDe` dice en
 * qué grupos cuenta un servicio; si devuelve varios, cuenta una vez en cada uno.
 */
export function conteoPorGrupo<S extends ServicioCumplimiento, C>(
  servicios: readonly S[],
  contexto: ContextoCumplimiento,
  clavesDe: (servicio: S) => readonly C[],
): Map<C, ConteoDelMes> {
  const grupos = new Map<C, ConteoDelMes>();
  for (const servicio of servicios) {
    const c = clasificarCumplimiento(servicio, contexto);
    if (c.programado === null) continue;
    for (const clave of new Set(clavesDe(servicio))) {
      const grupo = grupos.get(clave) ?? { programados: 0, ejecutados: 0 };
      grupo.programados += 1;
      if (c.ejecutado !== null) grupo.ejecutados += 1;
      grupos.set(clave, grupo);
    }
  }
  return grupos;
}

/**
 * Estados del gráfico «Estado de los servicios del mes» (REQ-109). `EJECUTADO` son los ejecutados
 * del mes, igual que en los demás gráficos; los que se programaron en el mes y se culminaron en
 * otro van aparte, para que la suma cuadre.
 */
export const ESTADOS_DEL_MES = [
  'EJECUTADO',
  'EJECUTADO_OTRO_MES',
  'PROGRAMADO',
  'PENDIENTE',
  'REPROGRAMADO',
  'OBSERVADO',
  'CANCELADO',
] as const;
export type EstadoDelMes = (typeof ESTADOS_DEL_MES)[number];

/** Estado de un servicio del plan del mes (con los cancelados); `null` si no estuvo en él. */
export function estadoDelMes(
  servicio: ServicioCumplimiento,
  contexto: ContextoCumplimiento,
): EstadoDelMes | null {
  if (primerDiaEnMes(servicio, contexto.mes) === null) return null;
  if (servicio.estado !== 'EJECUTADO') return servicio.estado;
  return clasificarCumplimiento(servicio, contexto).ejecutado !== null
    ? 'EJECUTADO'
    : 'EJECUTADO_OTRO_MES';
}

/**
 * Pendientes que aún no tienen fecha programada, hoy y de cualquier mes, y cuántos ya vencieron
 * (REQ-109). Los gráficos del mes no los cuentan: un servicio con fecha pasa a «Programado».
 */
export function pendientesSinProgramar(
  servicios: readonly ServicioCumplimiento[],
  hoy: string,
): { total: number; vencidos: number } {
  const sinProgramar = servicios.filter(estaSinProgramar);
  return {
    total: sinProgramar.length,
    vencidos: sinProgramar.filter((s) => vencidoAlCorte(s, hoy, hoy)).length,
  };
}

/** Cuadrilla de un día: la del maestro (su id), una armada (REQ-087) o ninguna todavía. */
export type CuadrillaDelDia = number | 'ARMADA' | 'SIN_ASIGNAR';

export interface DiaDeCuadrilla {
  fecha: Date | string;
  cuadrilla: CuadrillaDelDia;
  /** El día se movió a otra fecha: su cuadrilla solo cuenta si no queda otro día en el mes. */
  reprogramado: boolean;
}

/**
 * Cuadrillas con que se programó un servicio en el mes (REQ-109). Con días de dos cuadrillas,
 * cuenta en las dos; «por asignar» solo si ningún día del mes tiene cuadrilla.
 */
export function cuadrillasDelMes(dias: readonly DiaDeCuadrilla[], mes: string): CuadrillaDelDia[] {
  const delMes = dias.filter((d) => mesDe(dia(d.fecha)) === mes);
  const vigentes = delMes.filter((d) => !d.reprogramado);
  const cuentan = vigentes.length > 0 ? vigentes : delMes;
  const asignadas = new Set(cuentan.map((d) => d.cuadrilla).filter((c) => c !== 'SIN_ASIGNAR'));
  return asignadas.size > 0 ? [...asignadas] : ['SIN_ASIGNAR'];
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
    case 'DEL_MES':
      return clasificacion.delMes;
    case 'SIN_PROGRAMAR':
      return clasificacion.sinProgramar;
  }
}

// ───────────── Semáforo de los porcentajes (REQ-162) ─────────────

/** Desde qué % el indicador va en verde y desde cuál en ámbar; por debajo, en rojo. */
export const UMBRALES_CUMPLIMIENTO = { bueno: 90, regular: 70 } as const;

export type NivelCumplimiento = 'BUENO' | 'REGULAR' | 'BAJO';

/** Nivel de un porcentaje; `null` si no hay con qué calcularlo. */
export function nivelDePorcentaje(porcentaje: number | null): NivelCumplimiento | null {
  if (porcentaje === null) return null;
  if (porcentaje >= UMBRALES_CUMPLIMIENTO.bueno) return 'BUENO';
  return porcentaje >= UMBRALES_CUMPLIMIENTO.regular ? 'REGULAR' : 'BAJO';
}

/**
 * % ejecutado de lo que ya debía estar ejecutado: el último punto de la curva del mes que ya
 * llegó. A mitad de mes el % de cumplimiento siempre es bajo (falta programado por delante), así
 * que el semáforo mide esto y no el total; en un mes cerrado son el mismo número. Puede pasar de
 * 100 si se adelantó trabajo. `null` si todavía no tocaba ejecutar nada.
 */
export function avanceALaFecha(
  curva: readonly Pick<PuntoCurva, 'programadoAcumulado' | 'ejecutadoAcumulado'>[],
): number | null {
  const ultimo = curva.filter((punto) => punto.ejecutadoAcumulado !== null).at(-1);
  if (!ultimo || ultimo.programadoAcumulado === 0) return null;
  return porcentaje(ultimo.ejecutadoAcumulado ?? 0, ultimo.programadoAcumulado);
}
