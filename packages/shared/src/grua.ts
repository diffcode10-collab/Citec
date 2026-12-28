import Decimal from 'decimal.js';
import { capacidadEnRango, rangoAbierto, type RangoCapacidad } from './kit-materiales';
import type { MonedaCalculo, Numero } from './valorizacion';

/** Necesidad de grúa y comparación de cotizaciones (REQ-118). */

/** Regla editable: lo que se deja vacío vale para cualquiera. */
export interface ReglaGrua extends RangoCapacidad {
  actividadId: number | null;
  tipoTanqueId: number | null;
}

export type NecesidadGrua = 'SI' | 'NO' | 'FALTA_DATO' | 'SIN_REGLA';

export interface TanqueParaGrua {
  tipoId: number | null;
  capacidadGal: Numero;
}

/**
 * Si el servicio necesita grúa según las reglas. Basta que una se cumpla en uno de sus tanques.
 * `FALTA_DATO`: una regla de su actividad mira el tanque y no se sabe cuál es, o no tiene tipo.
 */
export function evaluarGrua(
  servicio: { actividadId: number; tanques: readonly TanqueParaGrua[] },
  reglas: readonly ReglaGrua[],
): NecesidadGrua {
  if (reglas.length === 0) return 'SIN_REGLA';
  let falta = false;
  for (const regla of reglas) {
    if (regla.actividadId !== null && regla.actividadId !== servicio.actividadId) continue;
    if (regla.tipoTanqueId === null && rangoAbierto(regla)) return 'SI';
    if (servicio.tanques.length === 0) falta = true;
    for (const tanque of servicio.tanques) {
      if (!capacidadEnRango(tanque.capacidadGal, regla)) continue;
      if (regla.tipoTanqueId === null || regla.tipoTanqueId === tanque.tipoId) return 'SI';
      if (tanque.tipoId === null) falta = true;
    }
  }
  return falta ? 'FALTA_DATO' : 'NO';
}

// ───────────── Cotizaciones ─────────────

/** Documentos que exige una maniobra con grúa. */
export const CERTIFICADOS_GRUA = [
  { clave: 'certOperatividad', nombre: 'Certificado de operatividad' },
  { clave: 'operadorCertificado', nombre: 'Operador certificado' },
  { clave: 'riggerCertificado', nombre: 'Rigger certificado' },
  { clave: 'planIzaje', nombre: 'Plan de izaje' },
  { clave: 'soat', nombre: 'SOAT vigente' },
  { clave: 'poliza', nombre: 'Póliza vigente' },
] as const;
export type CertificadoGrua = (typeof CERTIFICADOS_GRUA)[number]['clave'];

export interface CotizacionComparable extends Record<CertificadoGrua, boolean> {
  id: number;
  moneda: MonedaCalculo;
  precioHora: Numero;
  horasMinimas: Numero;
  movilizacion: Numero;
}

export interface TotalCotizacion {
  id: number;
  /** Horas que se pagan: las del trabajo o las mínimas del proveedor, las que sean más. */
  horasCobradas: Decimal;
  /** En la moneda de la cotización. */
  total: Decimal;
  /** `null` si está en soles y no hay tipo de cambio. */
  totalUsd: Decimal | null;
  /** Certificados que no ofrece. */
  faltan: string[];
  masEconomica: boolean;
  /** La de menor total entre las que traen todos los certificados. */
  masEconomicaCompleta: boolean;
}

/**
 * Total de cada cotización para las horas del trabajo, y cuáles son las de menor total. Se
 * comparan en dólares; sin horas no hay total que comparar (`[]`).
 */
export function compararCotizaciones(
  cotizaciones: readonly CotizacionComparable[],
  { horas, tipoCambio }: { horas: Numero | null; tipoCambio: Numero | null },
): TotalCotizacion[] {
  if (horas === null) return [];
  const totales = cotizaciones.map((c) => {
    const horasCobradas = Decimal.max(horas, c.horasMinimas);
    const total = new Decimal(c.precioHora).times(horasCobradas).plus(c.movilizacion);
    const totalUsd =
      c.moneda === 'USD' ? total : tipoCambio === null ? null : total.div(tipoCambio);
    return {
      id: c.id,
      horasCobradas,
      total: total.toDecimalPlaces(2),
      totalUsd: totalUsd && totalUsd.toDecimalPlaces(2),
      faltan: CERTIFICADOS_GRUA.filter(({ clave }) => !c[clave]).map(({ nombre }) => nombre),
    };
  });
  // Si alguna no se puede pasar a dólares, no se sabe cuál es la menor.
  const comparables = totales.every((t) => t.totalUsd !== null);
  const menor = (lista: typeof totales) =>
    comparables && lista.length > 0 ? Decimal.min(...lista.map((t) => t.totalUsd!)) : null;
  const minimo = menor(totales);
  const minimoCompleto = menor(totales.filter((t) => t.faltan.length === 0));
  return totales.map((t) => ({
    ...t,
    masEconomica: minimo !== null && t.totalUsd!.eq(minimo),
    masEconomicaCompleta:
      minimoCompleto !== null && t.faltan.length === 0 && t.totalUsd!.eq(minimoCompleto),
  }));
}
