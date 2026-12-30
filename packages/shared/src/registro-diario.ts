import Decimal from 'decimal.js';
import type { Numero, Seccion } from './valorizacion';

/**
 * Registro diario de ejecución (REQ-058). Por cada día trabajado se registra lo realizado y lo
 * gastado; con eso se arma la valorización:
 *
 *   horas-hombre → B.1 mano de obra (perfil, cantidad = horas, con recargo horario)
 *   movilización → B.3 facilidades y otras actividades (sección FACILIDAD)
 *   repuestos    → A. suministros (material)
 *   grúa         → B.3 (sección GRUA)
 *   otros        → B.3 (sección OTRO)
 *
 * El precio es costo × factor de la versión, como cualquier línea no contractual. Las líneas
 * estimadas de mano de obra y movilización que vienen de la PRELIMINAR quedan «no realizadas» cuando entran las
 * reales (se conservan y la diferencia Δ1 lo refleja). Código puro, con pruebas.
 */

export const TIPOS_GASTO_DIA = [
  'HORAS_HOMBRE',
  'MOVILIZACION',
  'REPUESTO',
  'GRUA',
  'OTRO',
] as const;
export type TipoGastoDia = (typeof TIPOS_GASTO_DIA)[number];

export const NOMBRE_TIPO_GASTO: Record<TipoGastoDia, string> = {
  HORAS_HOMBRE: 'Horas-hombre',
  MOVILIZACION: 'Movilización',
  REPUESTO: 'Repuesto',
  GRUA: 'Grúa',
  OTRO: 'Otro',
};

/** Sección de la ficha a la que va cada tipo de gasto. */
export const SECCION_GASTO: Record<TipoGastoDia, Seccion> = {
  HORAS_HOMBRE: 'MANO_OBRA',
  MOVILIZACION: 'FACILIDAD',
  REPUESTO: 'SUMINISTRO',
  GRUA: 'GRUA',
  OTRO: 'OTRO',
};

/**
 * Secciones cuyas líneas estimadas (de la prevalorización) se reemplazan por lo registrado:
 * al entrar la primera línea real de la sección, las estimadas quedan «no realizadas».
 */
export const SECCIONES_REEMPLAZADAS_POR_REGISTRO: readonly Seccion[] = ['MANO_OBRA', 'FACILIDAD'];

/** Orígenes de las líneas estimadas (copiadas de la prevalorización). */
const ORIGENES_ESTIMADOS = ['PREVALORIZADA', 'SUGERIDA'];

/**
 * Si el gasto se cobra por defecto. Las horas-hombre y la movilización se cobran; un repuesto,
 * si el material es facturable; la grúa y los otros no (requieren la aprobación de Solgas, como
 * los «Otros»). Se puede cambiar en cada gasto.
 */
export function cobrablePorDefecto(tipo: TipoGastoDia, materialFacturable?: boolean): boolean {
  if (tipo === 'HORAS_HOMBRE' || tipo === 'MOVILIZACION') return true;
  if (tipo === 'REPUESTO') return materialFacturable ?? true;
  return false;
}

/** Costo total del gasto (cantidad × costo unitario) en su moneda, con 2 decimales. */
export function costoTotalGasto(cantidad: Numero, costoUnitario: Numero): Decimal {
  return new Decimal(cantidad)
    .times(new Decimal(costoUnitario))
    .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}

/** Máximo de horas ejecutadas que se registran en un día. */
export const MAX_HORAS_DIA = 24;

/**
 * Horas entre el inicio y el cierre real del día, con 2 decimales (propuesta de «horas
 * ejecutadas» cuando no se indican). `null` si falta alguno, si el cierre es anterior o si pasa
 * de 24 h.
 */
export function horasEntreInstantes(
  inicio: string | Date | null | undefined,
  fin: string | Date | null | undefined,
): Decimal | null {
  if (!inicio || !fin) return null;
  const ms = new Date(fin).getTime() - new Date(inicio).getTime();
  if (!Number.isFinite(ms) || ms < 0) return null;
  const horas = new Decimal(ms).div(3_600_000).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  return horas.gt(MAX_HORAS_DIA) ? null : horas;
}

/** `AAAA-MM-DD` (o Date) → `dd/mm`. */
function diaMes(fecha: string | Date): string {
  const texto = typeof fecha === 'string' ? fecha.slice(0, 10) : fecha.toISOString().slice(0, 10);
  return `${texto.slice(8, 10)}/${texto.slice(5, 7)}`;
}

/** Descripción de la línea de valorización: «Día 2 (21/11): Técnico — Persona ficticia». */
export function descripcionLineaGasto(
  numeroDia: number,
  fecha: string | Date,
  descripcion: string,
): string {
  return `Día ${numeroDia} (${diaMes(fecha)}): ${descripcion.trim()}`.slice(0, 400);
}

/** Línea de la versión, lo justo para planificar la incorporación. */
export interface LineaParaIncorporar {
  id: number;
  seccion: Seccion;
  origen: string;
  gastoDiaId: number | null;
  realizada: boolean | null;
}

/** Gasto de un día cerrado (EJECUTADO) del servicio. */
export interface GastoParaIncorporar {
  id: number;
  seccion: Seccion;
  anulado: boolean;
}

export interface PlanIncorporacion {
  /** Gastos que aún no están en ninguna versión: se agregan como líneas REGISTRO_DIARIO. */
  agregar: number[];
  /** Líneas de gastos anulados que aún cuentan: pasan a no realizadas. */
  anularLineas: number[];
  /** Líneas estimadas de mano de obra o movilización que se reemplazan por lo registrado: pasan a no realizadas. */
  estimadasNoRealizadas: number[];
}

/**
 * Qué cambia en una versión abierta al incorporar el registro diario. Es idempotente: con el
 * resultado ya aplicado, un segundo cálculo no propone nada.
 *
 * - Agrega los gastos vigentes de días cerrados que no están en ninguna versión del servicio
 *   (`enAlgunaVersion`), igual que los adicionales autorizados.
 * - Un gasto anulado deja su línea como no realizada (la línea no se borra).
 * - Si con esta incorporación entra la primera línea real de mano de obra o movilización a la versión, las líneas
 *   estimadas de esa sección (copiadas de la PRELIMINAR) quedan no realizadas. Si la versión ya
 *   tenía líneas reales de la sección, no se vuelve a marcar nada (respeta lo que corrigió el
 *   analista).
 */
export function planificarIncorporacion(
  lineas: readonly LineaParaIncorporar[],
  gastos: readonly GastoParaIncorporar[],
  enAlgunaVersion: ReadonlySet<number>,
): PlanIncorporacion {
  const agregar = gastos.filter((g) => !g.anulado && !enAlgunaVersion.has(g.id));
  const anulados = new Set(gastos.filter((g) => g.anulado).map((g) => g.id));
  const anularLineas = lineas
    .filter((l) => l.gastoDiaId !== null && anulados.has(l.gastoDiaId) && l.realizada !== false)
    .map((l) => l.id);

  const estimadasNoRealizadas: number[] = [];
  for (const seccion of SECCIONES_REEMPLAZADAS_POR_REGISTRO) {
    const yaTieneReales = lineas.some((l) => l.seccion === seccion && l.gastoDiaId !== null);
    const entranReales = agregar.some((g) => g.seccion === seccion);
    if (yaTieneReales || !entranReales) continue;
    for (const l of lineas) {
      if (
        l.seccion === seccion &&
        l.gastoDiaId === null &&
        ORIGENES_ESTIMADOS.includes(l.origen) &&
        l.realizada !== false
      ) {
        estimadasNoRealizadas.push(l.id);
      }
    }
  }
  return { agregar: agregar.map((g) => g.id), anularLineas, estimadasNoRealizadas };
}

/** `true` si el plan no cambia nada. */
export function planVacio(plan: PlanIncorporacion): boolean {
  return (
    plan.agregar.length === 0 &&
    plan.anularLineas.length === 0 &&
    plan.estimadasNoRealizadas.length === 0
  );
}
