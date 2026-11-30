import Decimal from 'decimal.js';
import type { EstadoServicio } from './estados-servicio';
import type { Numero } from './valorizacion';

/**
 * Indicadores de producción del panel de inicio (REQ-042, REQ-044, REQ-045 y REQ-046).
 *
 * Acordado en la primera presentación (28/11/2026):
 * - El **mes** de un servicio es el de su fecha de asignación: CITEC recibe el programa del
 *   cliente mes a mes.
 * - **Ejecutado**: servicio en estado «Ejecutado».
 * - **Valorizado**: servicio con el monto presentado registrado, es decir, con el acta y el
 *   informe ya cargados en el sistema del cliente (a confirmar con CITEC).
 * - **Prevalorizado**: suma del monto preliminar de los servicios ejecutados.
 * - **Valorizado (monto)**: suma del monto presentado.
 * - **Diferencia**: (presentado − preliminar) / preliminar, solo de los servicios que tienen ambos
 *   montos, para que lo aún no valorizado no infle la diferencia.
 *
 * Los cancelados no cuentan. Montos en USD sin IGV, con aritmética decimal exacta. Código puro:
 * sin base de datos ni reloj.
 */

/** Datos mínimos de un servicio para los indicadores de producción. */
export interface ServicioProduccion {
  baseId: number;
  estado: EstadoServicio;
  /** Fecha de asignación, `AAAA-MM-DD` (o ISO; se toman los 10 primeros caracteres). */
  fechaAsignacion: string;
  montoPreliminar: Numero | null;
  montoPresentado: Numero | null;
}

export interface ResumenProduccion {
  /** Servicios del período, sin cancelados. */
  servicios: number;
  ejecutados: number;
  valorizados: number;
  /** USD sin IGV, con 2 decimales. */
  prevalorizadoUsd: string;
  /** USD sin IGV, con 2 decimales. */
  valorizadoUsd: string;
  /**
   * Diferencia porcentual del valorizado frente al prevalorizado (2 decimales, con signo), de los
   * servicios que tienen ambos montos. `null` si ninguno los tiene.
   */
  diferenciaPorcentaje: string | null;
}

export interface PuntoTendencia {
  /** `AAAA-MM` */
  mes: string;
  prevalorizadoUsd: string;
  valorizadoUsd: string;
}

const PATRON_MES = /^\d{4}-(0[1-9]|1[0-2])$/;

/** `true` si el texto es un mes `AAAA-MM` válido. */
export function esMes(texto: string): boolean {
  return PATRON_MES.test(texto);
}

/** Mes `AAAA-MM` de una fecha `AAAA-MM-DD` (o ISO). */
export function mesDe(fecha: string): string {
  return fecha.slice(0, 7);
}

/** Suma (o resta, con `delta` negativo) meses a un `AAAA-MM`. */
export function sumarMeses(mes: string, delta: number): string {
  if (!esMes(mes)) throw new RangeError(`Mes no válido: ${mes}`);
  const [anio, numero] = mes.split('-').map(Number) as [number, number];
  const indice = anio * 12 + (numero - 1) + delta;
  const nuevoAnio = Math.floor(indice / 12);
  const nuevoMes = (indice % 12) + 1;
  return `${String(nuevoAnio).padStart(4, '0')}-${String(nuevoMes).padStart(2, '0')}`;
}

/** Los `cantidad` meses que terminan en `hasta` (incluido), del más antiguo al más reciente. */
export function mesesHasta(hasta: string, cantidad: number): string[] {
  return Array.from({ length: cantidad }, (_, i) => sumarMeses(hasta, i - cantidad + 1));
}

/** Primer día del mes y primer día del mes siguiente (`AAAA-MM-DD`), para filtrar `[desde, hasta)`. */
export function rangoDeMes(mes: string): { desde: string; hasta: string } {
  return { desde: `${mes}-01`, hasta: `${sumarMeses(mes, 1)}-01` };
}

const dos = (valor: Decimal) => valor.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);

/** Resume la producción de una lista de servicios (ya filtrada por período y base). */
export function resumirProduccion(servicios: readonly ServicioProduccion[]): ResumenProduccion {
  let total = 0;
  let ejecutados = 0;
  let valorizados = 0;
  let prevalorizado = new Decimal(0);
  let valorizado = new Decimal(0);
  let preliminarComparable = new Decimal(0);
  let presentadoComparable = new Decimal(0);
  let comparables = 0;

  for (const servicio of servicios) {
    if (servicio.estado === 'CANCELADO') continue;
    total += 1;
    if (servicio.estado === 'EJECUTADO') {
      ejecutados += 1;
      if (servicio.montoPreliminar !== null) {
        prevalorizado = prevalorizado.plus(servicio.montoPreliminar);
      }
    }
    if (servicio.montoPresentado !== null) {
      valorizados += 1;
      valorizado = valorizado.plus(servicio.montoPresentado);
      if (servicio.montoPreliminar !== null) {
        comparables += 1;
        preliminarComparable = preliminarComparable.plus(servicio.montoPreliminar);
        presentadoComparable = presentadoComparable.plus(servicio.montoPresentado);
      }
    }
  }

  const diferenciaPorcentaje =
    comparables === 0 || preliminarComparable.isZero()
      ? null
      : dos(presentadoComparable.minus(preliminarComparable).div(preliminarComparable).times(100));

  return {
    servicios: total,
    ejecutados,
    valorizados,
    prevalorizadoUsd: dos(prevalorizado),
    valorizadoUsd: dos(valorizado),
    diferenciaPorcentaje,
  };
}

/** Prevalorizado y valorizado de cada mes pedido, según el mes de asignación. */
export function tendenciaMensual(
  servicios: readonly ServicioProduccion[],
  meses: readonly string[],
): PuntoTendencia[] {
  const porMes = new Map<string, ServicioProduccion[]>(meses.map((mes) => [mes, []]));
  for (const servicio of servicios) porMes.get(mesDe(servicio.fechaAsignacion))?.push(servicio);
  return meses.map((mes) => {
    const { prevalorizadoUsd, valorizadoUsd } = resumirProduccion(porMes.get(mes) ?? []);
    return { mes, prevalorizadoUsd, valorizadoUsd };
  });
}

/** `true` si la diferencia porcentual (con signo) supera la tolerancia en valor absoluto. */
export function diferenciaFueraDeTolerancia(
  diferenciaPorcentaje: Numero | null,
  toleranciaPorcentaje: Numero,
): boolean {
  if (diferenciaPorcentaje === null) return false;
  return new Decimal(diferenciaPorcentaje).abs().gt(toleranciaPorcentaje);
}
