import Decimal from 'decimal.js';
import type { Numero, Seccion } from './valorizacion';

/** Servicios que CITEC contrata a terceros y se registran en B.3 (REQ-147). */
export const TIPOS_CONTRATACION = ['CUARTA', 'EMPRESA', 'GRUA'] as const;
export type TipoContratacion = (typeof TIPOS_CONTRATACION)[number];

export const NOMBRE_TIPO_CONTRATACION: Record<TipoContratacion, string> = {
  CUARTA: 'Servicio por cuarta categoría',
  EMPRESA: 'Contratación a otra empresa',
  GRUA: 'Alquiler de grúa',
};

/** Si el texto habla de una grúa (con o sin tilde, en singular o plural). */
export function mencionaGrua(texto: string): boolean {
  return /\bgruas?\b/i.test(texto.normalize('NFD').replace(/\p{M}/gu, ''));
}

/**
 * Si la línea de la ficha pide una grúa: se marcó como alquiler de grúa, o es una partida o una
 * facilidad cuyo nombre la menciona. Un material o un operario «de grúa» no pide el equipo.
 */
export function lineaPideGrua(linea: {
  seccion: Seccion;
  tipoContratacion?: string | null;
  descripcion: string;
  realizada?: boolean | null;
}): boolean {
  if (linea.realizada === false) return false;
  if (linea.seccion === 'GRUA' || linea.tipoContratacion === 'GRUA') return true;
  if (linea.seccion === 'SUMINISTRO' || linea.seccion === 'MANO_OBRA') return false;
  return mencionaGrua(linea.descripcion);
}

/** Lo que gana CITEC en una línea: lo que se cobra menos lo que cuesta. */
export function margenLinea(
  ingresoUsd: Numero,
  costoUsd: Numero,
): { usd: Decimal; porcentaje: Decimal | null } {
  const ingreso = new Decimal(ingresoUsd);
  const usd = ingreso.minus(costoUsd);
  return {
    usd: usd.toDecimalPlaces(2, Decimal.ROUND_HALF_UP),
    porcentaje: ingreso.isZero()
      ? null
      : usd.div(ingreso).times(100).toDecimalPlaces(1, Decimal.ROUND_HALF_UP),
  };
}
