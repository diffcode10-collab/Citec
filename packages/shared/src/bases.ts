/** Bases operativas de CITEC. El código es el que se usa en el código de acta. */
export const BASES = [
  { codigo: 'CTN', nombre: 'Norte' },
  { codigo: 'CTL', nombre: 'Lima' },
  { codigo: 'CTS', nombre: 'Sur' },
] as const;

export type CodigoBase = (typeof BASES)[number]['codigo'];

export function esCodigoBase(valor: string): valor is CodigoBase {
  return BASES.some((base) => base.codigo === valor);
}
