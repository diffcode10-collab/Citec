import Decimal from 'decimal.js';
import type { Numero } from './valorizacion';

/**
 * Kit de materiales por actividad principal y capacidad del tanque (REQ-063). Reproduce el kit
 * estándar del planificador de CITEC: por cada actividad y rango de capacidad, qué materiales
 * lleva cada tanque (cantidad por tanque, con decimales: 0.25 gal de pintura) y si se facturan a
 * Solgas. Código puro, con pruebas: lo usan la ficha (propuesta en A. Suministros) y el
 * requerimiento de materiales.
 */

/** Rango de capacidad en galones, inclusivo en ambos extremos. `null` = sin límite. */
export interface RangoCapacidad {
  capacidadMinGal: Numero | null;
  capacidadMaxGal: Numero | null;
}

/** `true` si la capacidad (en galones) cae dentro del rango. */
export function capacidadEnRango(capacidad: Numero, rango: RangoCapacidad): boolean {
  const c = new Decimal(capacidad);
  if (rango.capacidadMinGal !== null && c.lt(new Decimal(rango.capacidadMinGal))) return false;
  if (rango.capacidadMaxGal !== null && c.gt(new Decimal(rango.capacidadMaxGal))) return false;
  return true;
}

/** `true` si el rango no tiene límites (aplica a cualquier capacidad). */
export function rangoAbierto(rango: RangoCapacidad): boolean {
  return rango.capacidadMinGal === null && rango.capacidadMaxGal === null;
}

/**
 * `true` si dos rangos comparten alguna capacidad. Son inclusivos: 0–120 y 120–250 se cruzan en
 * 120; 0–120 y 121–250, no.
 */
export function rangosSeCruzan(a: RangoCapacidad, b: RangoCapacidad): boolean {
  const empiezaAntesDelFin = (inicio: Numero | null, fin: Numero | null) =>
    inicio === null || fin === null || new Decimal(inicio).lte(new Decimal(fin));
  return (
    empiezaAntesDelFin(a.capacidadMinGal, b.capacidadMaxGal) &&
    empiezaAntesDelFin(b.capacidadMinGal, a.capacidadMaxGal)
  );
}

/** `true` si los dos rangos son el mismo (clave del kit: actividad + material + rango). */
export function mismoRango(a: RangoCapacidad, b: RangoCapacidad): boolean {
  const igual = (x: Numero | null, y: Numero | null) =>
    x === null || y === null ? x === y : new Decimal(x).eq(new Decimal(y));
  return igual(a.capacidadMinGal, b.capacidadMinGal) && igual(a.capacidadMaxGal, b.capacidadMaxGal);
}

/** Texto del rango: «0–120 gal», «desde 1001 gal», «hasta 120 gal» o «Cualquier capacidad». */
export function textoRangoCapacidad(rango: RangoCapacidad): string {
  const min = rango.capacidadMinGal === null ? null : new Decimal(rango.capacidadMinGal).toString();
  const max = rango.capacidadMaxGal === null ? null : new Decimal(rango.capacidadMaxGal).toString();
  if (min !== null && max !== null) return `${min}–${max} gal`;
  if (min !== null) return `desde ${min} gal`;
  if (max !== null) return `hasta ${max} gal`;
  return 'Cualquier capacidad';
}

/** Fila activa del kit de una actividad. */
export interface FilaKit extends RangoCapacidad {
  materialId: number;
  cantidadPorTanque: Numero;
  facturable: boolean;
}

/**
 * Tanques del servicio agrupados por capacidad. `capacidadGal = null` si no se conoce (la
 * instalación no tiene tanques registrados).
 */
export interface GrupoTanques {
  capacidadGal: Numero | null;
  tanques: number;
}

/** Material que el kit propone para el servicio. */
export interface MaterialPropuesto {
  materialId: number;
  facturable: boolean;
  /** Cantidad por tanque × tanques de cada rango, sumada. */
  cantidad: Decimal;
}

/**
 * Materiales del kit para los tanques del servicio: por cada grupo de tanques, las filas cuyo
 * rango cubre su capacidad aportan cantidad por tanque × tanques. Se suman por material y por
 * «facturable» (si el mismo material se factura en un rango y no en otro, salen dos propuestas).
 * Sin tanques registrados no se sabe la capacidad: solo aplican las filas sin límites de
 * capacidad, una vez. Mantiene el orden de las filas.
 */
export function proponerKit(filas: readonly FilaKit[], grupos: readonly GrupoTanques[]) {
  const propuestas = new Map<string, MaterialPropuesto>();
  for (const grupo of grupos) {
    if (grupo.tanques <= 0) continue;
    for (const fila of filas) {
      const aplica =
        grupo.capacidadGal === null
          ? rangoAbierto(fila)
          : capacidadEnRango(grupo.capacidadGal, fila);
      if (!aplica) continue;
      const clave = `${fila.materialId}|${fila.facturable}`;
      const cantidad = new Decimal(fila.cantidadPorTanque).times(grupo.tanques);
      const previa = propuestas.get(clave);
      if (previa) previa.cantidad = previa.cantidad.plus(cantidad);
      else
        propuestas.set(clave, {
          materialId: fila.materialId,
          facturable: fila.facturable,
          cantidad,
        });
    }
  }
  return [...propuestas.values()].filter((p) => p.cantidad.gt(0));
}

/**
 * Agrupa capacidades de tanques (una por tanque) en grupos por capacidad. Sin tanques devuelve
 * un grupo con capacidad desconocida y un tanque.
 */
export function agruparTanques(capacidades: readonly Numero[]): GrupoTanques[] {
  if (capacidades.length === 0) return [{ capacidadGal: null, tanques: 1 }];
  const grupos = new Map<string, GrupoTanques>();
  for (const capacidad of capacidades) {
    const clave = new Decimal(capacidad).toString();
    const grupo = grupos.get(clave);
    if (grupo) grupo.tanques++;
    else grupos.set(clave, { capacidadGal: clave, tanques: 1 });
  }
  return [...grupos.values()];
}

/**
 * Qué materiales del kit suma el requerimiento de materiales de un servicio, además de los
 * suministros de su ficha: los que el analista aún no revisó (no los aceptó ni descartó en
 * ninguna versión) y que no están ya en la ficha. Así un material aceptado no se cuenta dos veces
 * y uno descartado no vuelve; una ficha armada antes del kit recibe el kit completo.
 */
export function kitPorSumar<T extends { materialId: number }>(
  propuestas: readonly T[],
  materialesEnFicha: ReadonlySet<number>,
  materialesRevisados: ReadonlySet<number>,
): T[] {
  return propuestas.filter(
    (p) => !materialesEnFicha.has(p.materialId) && !materialesRevisados.has(p.materialId),
  );
}
