/**
 * Texto del material de un servicio programado (REQ-113): si le alcanza el stock de su base o qué
 * le falta. Lo usan la nota diaria, su PDF y el Excel del requerimiento.
 */
export type EstadoMaterial = 'COMPLETO' | 'FALTA' | 'SIN_LISTA';

export const ETIQUETA_MATERIAL: Record<EstadoMaterial, string> = {
  COMPLETO: 'Completo',
  FALTA: 'Falta material',
  SIN_LISTA: 'Sin lista',
};

export interface MaterialServicio {
  estado: EstadoMaterial;
  faltantes: readonly {
    descripcion: string;
    unidad: string | null;
    falta: { toString(): string };
  }[];
  /** Líneas de la ficha sin material del maestro: no tienen stock con qué compararse. */
  porVerificar: readonly string[];
}

const cantidad = new Intl.NumberFormat('es-PE', { maximumFractionDigits: 4 });

/** «Válvula (2 und), Codo (1 und). Por verificar: Manguera». Vacío si no hay nada que decir. */
export function detalleMaterial(material: MaterialServicio): string {
  const faltantes = material.faltantes
    .map(({ descripcion, unidad, falta }) => {
      const n = cantidad.format(Number(falta.toString()));
      return `${descripcion} (${[n, unidad].filter(Boolean).join(' ')})`;
    })
    .join(', ');
  const verificar = material.porVerificar.length
    ? `Por verificar: ${material.porVerificar.join(', ')}`
    : '';
  return [faltantes, verificar].filter(Boolean).join('. ');
}

/** Línea de la nota y del PDF: «Completo», «Falta material: …» o «Sin lista». */
export function textoMaterial(material: MaterialServicio): string {
  const detalle = detalleMaterial(material);
  const etiqueta = ETIQUETA_MATERIAL[material.estado];
  if (!detalle) return etiqueta;
  return material.estado === 'FALTA' ? `${etiqueta}: ${detalle}` : `${etiqueta}. ${detalle}`;
}
