/**
 * Prioridad del servicio al programarlo (REQ-055): solo Baja, Media o Alta.
 * El orden del arreglo es el de la escala (de menor a mayor), igual que el enum de la base.
 */
export const PRIORIDADES = ['BAJA', 'MEDIA', 'ALTA'] as const;

export type Prioridad = (typeof PRIORIDADES)[number];

/** Etiqueta para la interfaz, los PDF y los reportes. */
export const ETIQUETAS_PRIORIDAD: Record<Prioridad, string> = {
  BAJA: 'Baja',
  MEDIA: 'Media',
  ALTA: 'Alta',
};

/** `true` si el valor es una de las tres prioridades. */
export function esPrioridad(valor: unknown): valor is Prioridad {
  return typeof valor === 'string' && (PRIORIDADES as readonly string[]).includes(valor);
}

/** Etiqueta de la prioridad, o `null` si el servicio no tiene prioridad. */
export function etiquetaPrioridad(prioridad: Prioridad | null | undefined): string | null {
  return prioridad ? ETIQUETAS_PRIORIDAD[prioridad] : null;
}

/**
 * Comparador para ordenar: Alta primero, luego Media y Baja; los servicios sin prioridad
 * van al final.
 */
export function compararPrioridad(
  a: Prioridad | null | undefined,
  b: Prioridad | null | undefined,
): number {
  const peso = (p: Prioridad | null | undefined) => (p ? PRIORIDADES.indexOf(p) : -1);
  return peso(b) - peso(a);
}
