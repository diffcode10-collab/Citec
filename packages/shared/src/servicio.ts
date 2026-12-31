import { BASES, type CodigoBase } from './bases';

/**
 * Reglas puras del servicio: lectura del código de acta y número de cotización.
 * La alerta de fecha límite está en alertas.ts.
 */

/** Largo máximo del código de acta (columna `servicio.codigo_acta`). */
export const LARGO_MAXIMO_CODIGO_ACTA = 80;

/**
 * El código de acta lo asigna Solgas y llega tal cual (importado o pegado a mano).
 * Solo se recortan los espacios de los extremos y se pasa a mayúsculas.
 */
export function normalizarCodigoActa(texto: string): string {
  return texto.trim().toUpperCase();
}

/**
 * Lo único que se exige al código de acta (ya normalizado): que no esté vacío, que no tenga
 * espacios y que no pase de 80 caracteres. El formato no se exige: Solgas manda.
 * Devuelve el mensaje de error o `null` si el código es aceptable.
 */
export function errorCodigoActa(codigo: string): string | null {
  if (codigo === '') return 'Indica el código de acta';
  if (/\s/.test(codigo)) return 'El código de acta no lleva espacios';
  if (codigo.length > LARGO_MAXIMO_CODIGO_ACTA) {
    return `El código de acta tiene como máximo ${LARGO_MAXIMO_CODIGO_ACTA} caracteres`;
  }
  return null;
}

export interface PartesCodigoActa {
  /** N.° de instalación (8 dígitos) o serie del tanque (a veces con un sufijo como `A_`). */
  identificador: string;
  /** Código de servicio: MPV, MCP, CVL, ROT… */
  codigoServicio: string;
  /** Activo: INT, TNQ… */
  activo: string;
  /** Base de CITEC que indica el acta. */
  base: CodigoBase;
  /** Orden de trabajo de Solgas: los 8 dígitos finales (REQ-149). */
  ot: string;
}

const CODIGOS_BASE: readonly string[] = BASES.map((base) => base.codigo);

/**
 * Forma del código de acta de Solgas: identificador + código de servicio (3 letras) + activo
 * (3 letras) + base (3 letras) + 8 dígitos finales. Los últimos 17 caracteres son 9 letras y
 * 8 dígitos; lo anterior es el identificador. Se toleran guiones entre las partes (códigos
 * antiguos).
 */
const FORMA_ACTA = /^(.+?)-?([A-Z]{3})-?([A-Z]{3})-?([A-Z]{3})-?(\d{8})$/;

/**
 * Lee el código de acta para sugerir la base, el tanque (por la serie) y el código de servicio.
 * Devuelve `null` si el código no tiene la forma conocida o la base no es de CITEC: en ese
 * caso los datos se eligen a mano. Nunca sirve para rechazar un código.
 */
export function leerCodigoActa(texto: string): PartesCodigoActa | null {
  const codigo = normalizarCodigoActa(texto);
  if (/\s/.test(codigo)) return null;
  const partes = FORMA_ACTA.exec(codigo);
  if (!partes) return null;
  const [, identificador, codigoServicio, activo, base, ot] = partes as unknown as [
    string,
    string,
    string,
    string,
    string,
    string,
  ];
  if (!CODIGOS_BASE.includes(base)) return null;
  return { identificador, codigoServicio, activo, base: base as CodigoBase, ot };
}

/** Solo letras y dígitos, en mayúsculas: para comparar series escritas de formas distintas. */
const compacto = (texto: string) => texto.toUpperCase().replace(/[^A-Z0-9]/g, '');

/**
 * Busca el tanque cuya serie coincide con el identificador del acta. Acepta la coincidencia
 * exacta o la serie seguida de un sufijo corto de letras (`T1234567A_` → `T1234567`).
 * Devuelve `null` si no hay un único tanque que coincida.
 */
export function tanquePorIdentificador<T extends { serie: string }>(
  identificador: string,
  tanques: readonly T[],
): T | null {
  const buscado = compacto(identificador);
  if (buscado === '') return null;
  const exactos = tanques.filter((tanque) => compacto(tanque.serie) === buscado);
  if (exactos.length === 1) return exactos[0]!;
  if (exactos.length > 1) return null;
  const conSufijo = tanques.filter((tanque) => {
    const serie = compacto(tanque.serie);
    if (serie === '' || !buscado.startsWith(serie)) return false;
    return /^[A-Z]{1,2}$/.test(buscado.slice(serie.length));
  });
  return conSufijo.length === 1 ? conSufijo[0]! : null;
}

/**
 * Número de cotización a partir de un formato configurable.
 * Comodines: {BASE}, {AAAA}, {AA}, {MM} y {N…} (correlativo con tantos dígitos como letras N).
 */
export function formatearCotizacion(
  formato: string,
  datos: { base: string; fecha: Date; correlativo: number },
): string {
  const anio = String(datos.fecha.getUTCFullYear());
  const mes = String(datos.fecha.getUTCMonth() + 1).padStart(2, '0');
  return formato
    .replaceAll('{BASE}', datos.base)
    .replaceAll('{AAAA}', anio)
    .replaceAll('{AA}', anio.slice(2))
    .replaceAll('{MM}', mes)
    .replace(/\{(N+)\}/g, (_todo, enes: string) =>
      String(datos.correlativo).padStart(enes.length, '0'),
    );
}
