/**
 * Avisos del acta de liquidación (REQ-154): lo que Solgas observó en expedientes ya enviados. No
 * son datos que falten ni impiden generar el PDF: el analista decide si corresponde.
 */
export const TIPOS_AVISO_ACTA = [
  'COTIZACION_REPETIDA',
  'PRECIO_SOBRE_CONTRATO',
  'HOSPEDAJE_ALIMENTACION',
] as const;
export type TipoAvisoActa = (typeof TIPOS_AVISO_ACTA)[number];

export interface AvisoActa {
  tipo: TipoAvisoActa;
  texto: string;
  /** Las actas o las líneas de la cotización que lo causan. */
  detalle: string[];
}

/** «Línea de alimentación» o «cable de alimentación» son parte de la instalación, no viáticos. */
const ALIMENTACION_TECNICA =
  /\b(linea|cable|red|tuberia|fuente|valvula|bomba|punto|tablero|circuito)s? de alimentacion\b|\balimentacion (electrica|(de|del) (gas|glp|energia|agua|tanque|vaporizador|quemador|equipo)s?)\b/g;
const HOSPEDAJE_O_ALIMENTACION =
  /\b(hospedajes?|alojamientos?|pernoctes?|viaticos?|alimentacion|alimentos|almuerzos?|desayunos?|cenas?|refrigerios?)\b/;

/** `true` si la línea cobra hospedaje, alimentación o viáticos del personal. */
export function cobraHospedajeOAlimentacion(descripcion: string): boolean {
  const texto = descripcion
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(ALIMENTACION_TECNICA, ' ');
  return HOSPEDAJE_O_ALIMENTACION.test(texto);
}
