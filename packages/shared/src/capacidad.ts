/**
 * Capacidad de las cuadrillas (REQ-065, fuera del contrato).
 *
 * Cada cuadrilla atiende hasta N servicios por día (su capacidad; sin ella, la del parámetro
 * «Servicios por cuadrilla por día», 2) en los días laborables de la semana (parámetro, 6: de
 * lunes a sábado). Un servicio cuenta en cada día que tiene programado, en curso o ejecutado.
 * Superar la capacidad se avisa, no se bloquea.
 *
 * Código puro: sin base de datos ni reloj.
 */

/** Tope de la capacidad diaria de una cuadrilla (servicios por día). */
export const CAPACIDAD_DIA_MIN = 1;
export const CAPACIDAD_DIA_MAX = 20;

/**
 * Capacidad diaria con la que se trabaja: la de la cuadrilla o, si no la tiene, la del
 * parámetro. Nunca negativa.
 */
export function capacidadEfectiva(
  capacidadDia: number | null | undefined,
  porDefecto: number,
): number {
  const valor = capacidadDia ?? porDefecto;
  return Number.isFinite(valor) && valor > 0 ? Math.floor(valor) : 0;
}

/** Lunes = 0 … domingo = 6, de un `AAAA-MM-DD`. */
export function indiceDiaSemana(fecha: string): number {
  const dia = new Date(`${fecha.slice(0, 10)}T00:00:00.000Z`).getUTCDay(); // 0 = domingo
  return (dia + 6) % 7;
}

/** Lunes de la semana del `AAAA-MM-DD`. */
export function lunesDeSemana(fecha: string): string {
  const ms = Date.parse(`${fecha.slice(0, 10)}T00:00:00.000Z`);
  if (Number.isNaN(ms)) throw new RangeError(`Fecha no válida: ${fecha}`);
  return new Date(ms - indiceDiaSemana(fecha) * 86_400_000).toISOString().slice(0, 10);
}

/** Los siete días (lunes a domingo) de la semana del `AAAA-MM-DD`. */
export function diasDeSemana(fecha: string): string[] {
  const lunes = Date.parse(`${lunesDeSemana(fecha)}T00:00:00.000Z`);
  return Array.from({ length: 7 }, (_, i) =>
    new Date(lunes + i * 86_400_000).toISOString().slice(0, 10),
  );
}

/** Con 6 días laborables, de lunes a sábado; con 5, de lunes a viernes. */
export function esDiaLaborable(fecha: string, diasLaborables: number): boolean {
  return indiceDiaSemana(fecha) < diasLaborables;
}

/**
 * Carga de una cuadrilla en un día:
 * - `LIBRE`: por debajo de su capacidad (o sin capacidad definida);
 * - `LLENO`: justo en su capacidad (un servicio más ya la supera);
 * - `SOBRECARGA`: por encima de su capacidad;
 * - `NO_LABORABLE`: día fuera de los días laborables (se muestra, pero no suma capacidad).
 */
export type NivelCarga = 'LIBRE' | 'LLENO' | 'SOBRECARGA' | 'NO_LABORABLE';

export function nivelCarga(servicios: number, capacidad: number, laborable = true): NivelCarga {
  if (!laborable) return 'NO_LABORABLE';
  if (capacidad <= 0 || servicios < capacidad) return 'LIBRE';
  return servicios === capacidad ? 'LLENO' : 'SOBRECARGA';
}

export interface CargaDia {
  fecha: string;
  servicios: number;
  /** Capacidad del día: la de la cuadrilla en un día laborable; 0 en uno no laborable. */
  capacidad: number;
  laborable: boolean;
  nivel: NivelCarga;
}

export interface CargaSemana {
  porDia: CargaDia[];
  /** Servicios-día de la semana (un servicio de tres días cuenta tres). */
  total: number;
  /** Capacidad diaria × días laborables de la semana. */
  capacidadSemana: number;
  /** % de uso de la capacidad semanal, con un decimal; `null` sin capacidad. */
  utilizacion: number | null;
  /** Algún día pasa la capacidad o la semana pasa la capacidad semanal. */
  sobrecarga: boolean;
}

/**
 * Carga semanal de una cuadrilla: servicios por día frente a su capacidad, total de la semana y
 * porcentaje de uso.
 * @param dias los días de la semana (`AAAA-MM-DD`), normalmente de lunes a domingo.
 * @param serviciosPorDia servicios de la cuadrilla en cada día (los que falten cuentan 0).
 */
export function cargaSemanal(datos: {
  dias: readonly string[];
  serviciosPorDia: Readonly<Record<string, number>>;
  capacidadDia: number;
  diasLaborables: number;
}): CargaSemana {
  const porDia = datos.dias.map((fecha) => {
    const servicios = datos.serviciosPorDia[fecha] ?? 0;
    const laborable = esDiaLaborable(fecha, datos.diasLaborables);
    const capacidad = laborable ? datos.capacidadDia : 0;
    return {
      fecha,
      servicios,
      capacidad,
      laborable,
      nivel: nivelCarga(servicios, capacidad, laborable),
    };
  });
  const total = porDia.reduce((suma, dia) => suma + dia.servicios, 0);
  const capacidadSemana = porDia.reduce((suma, dia) => suma + dia.capacidad, 0);
  return {
    porDia,
    total,
    capacidadSemana,
    utilizacion: capacidadSemana > 0 ? Math.round((total / capacidadSemana) * 1000) / 10 : null,
    sobrecarga:
      porDia.some((dia) => dia.nivel === 'SOBRECARGA') ||
      (capacidadSemana > 0 && total > capacidadSemana),
  };
}
