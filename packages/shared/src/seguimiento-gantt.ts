import { type FechaLimite, tieneFechaLimite } from './alertas';
import type { EstadoServicio } from './estados-servicio';
import { diaEnLima, ESTADOS_ABIERTOS } from './tablero';

/**
 * Tramo de un servicio en el Gantt de seguimiento (REQ-089): desde cuándo hasta cuándo se dibuja
 * su rango y desde qué día se arrastra como vencido. Código puro: sin base de datos ni reloj.
 *
 * - **Rango**: del inicio al fin tentativos, ampliado a los días del plan si alguno cae fuera.
 *   Un servicio sin plan (pendiente) se ubica en su fecha límite; sin ella no tiene tramo.
 * - **Plazo**: el fin del rango o la fecha límite, lo que llegue primero.
 * - **Vencido**: un servicio abierto (pendiente, programado, reprogramado u observado, igual que
 *   en el «Vencido acumulado» del panel) con el plazo pasado se arrastra desde el día siguiente
 *   al plazo hasta hoy. Deja de arrastrarse cuando se ejecuta, se cancela o se reprograma a una
 *   fecha que aún no pasa.
 */

export interface ServicioSeguimiento {
  estado: EstadoServicio;
  /** Instantes (fecha y hora de Lima) del inicio y fin tentativos. */
  inicioTentativo: Date | string | null;
  finTentativo: Date | string | null;
  /** Días del plan vigente (`AAAA-MM-DD` o fecha a medianoche UTC). */
  diasDelPlan: readonly (Date | string)[];
  fechaLimite: FechaLimite;
}

export interface TramoSeguimiento {
  /** Primer y último día del rango, `AAAA-MM-DD`. */
  desde: string;
  hasta: string;
  /** `false` si no tiene plan: el tramo es solo su fecha límite. */
  conPlan: boolean;
  /** Día en que debía quedar culminado. */
  plazo: string;
  /** De dónde sale el plazo: el fin del rango o la fecha límite. */
  motivoPlazo: 'PLAN' | 'FECHA_LIMITE';
  /** Primer día vencido (el siguiente al plazo), si está abierto y el plazo ya pasó. */
  vencidoDesde: string | null;
  /** Días de vencido contados hasta hoy; 0 si no está vencido. */
  diasVencido: number;
}

const DIA_MS = 86_400_000;
const dia = (fecha: Date | string): string =>
  typeof fecha === 'string' ? fecha.slice(0, 10) : fecha.toISOString().slice(0, 10);
const sumar = (fecha: string, dias: number) =>
  new Date(Date.parse(`${fecha}T00:00:00.000Z`) + dias * DIA_MS).toISOString().slice(0, 10);
const diasEntre = (desde: string, hasta: string) =>
  Math.round(
    (Date.parse(`${hasta}T00:00:00.000Z`) - Date.parse(`${desde}T00:00:00.000Z`)) / DIA_MS,
  );

/** Tramo del servicio a la fecha `hoy` (Lima, `AAAA-MM-DD`); `null` si no tiene ninguna fecha. */
export function tramoDeSeguimiento(
  servicio: ServicioSeguimiento,
  hoy: string,
): TramoSeguimiento | null {
  const limite = tieneFechaLimite(servicio.fechaLimite) ? dia(servicio.fechaLimite) : null;
  const delPlan = [
    ...(servicio.inicioTentativo ? [diaEnLima(servicio.inicioTentativo)] : []),
    ...(servicio.finTentativo ? [diaEnLima(servicio.finTentativo)] : []),
    ...servicio.diasDelPlan.map(dia),
  ].sort();
  const conPlan = delPlan.length > 0;
  const desde = delPlan[0] ?? limite;
  const hasta = delPlan[delPlan.length - 1] ?? limite;
  if (desde === null || hasta === null) return null;
  const porLimite = limite !== null && limite <= hasta;
  const plazo = porLimite ? limite : hasta;
  const vencido = ESTADOS_ABIERTOS.includes(servicio.estado) && plazo < hoy;
  return {
    desde,
    hasta,
    conPlan,
    plazo,
    motivoPlazo: porLimite ? 'FECHA_LIMITE' : 'PLAN',
    vencidoDesde: vencido ? sumar(plazo, 1) : null,
    diasVencido: vencido ? diasEntre(plazo, hoy) : 0,
  };
}

/**
 * `true` si el tramo se ve en el rango `[desde, hasta]`: por su rango o por los días que lleva
 * vencido (del siguiente al plazo hasta hoy).
 */
export function tramoEnRango(
  tramo: TramoSeguimiento,
  desde: string,
  hasta: string,
  hoy: string,
): boolean {
  if (tramo.desde <= hasta && tramo.hasta >= desde) return true;
  return tramo.vencidoDesde !== null && tramo.vencidoDesde <= hasta && hoy >= desde;
}
