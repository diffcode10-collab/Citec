/**
 * Validación de los datos de una persona del personal (REQ-081). La usan el formulario y la API,
 * para que ambos acepten y rechacen lo mismo.
 */

/** DNI (8 dígitos) o carné de extranjería (9 a 12 dígitos): solo números. */
export const REGEX_DOCUMENTO_PERSONA = /^\d{8,12}$/;

/** Letras (con tildes y ñ), espacios, apóstrofo, punto y guion. */
const REGEX_NOMBRE_PERSONA = /^[\p{L}][\p{L} .'-]*$/u;

/** Devuelve el mensaje de error del documento, o `null` si es válido o está vacío. */
export function errorDocumentoPersona(documento: string): string | null {
  const texto = documento.trim();
  if (texto === '') return null;
  if (!/^\d+$/.test(texto)) return 'El documento solo lleva números';
  if (!REGEX_DOCUMENTO_PERSONA.test(texto)) {
    return 'El documento tiene 8 dígitos (DNI) o de 9 a 12 (carné de extranjería)';
  }
  return null;
}

/** Teléfono: de 7 a 15 dígitos, con espacios y un «+» inicial opcionales. */
export function errorTelefonoPersona(telefono: string): string | null {
  const texto = telefono.trim();
  if (texto === '') return null;
  if (!/^\+?[\d ]+$/.test(texto)) return 'El teléfono solo lleva números, espacios y un + inicial';
  const digitos = texto.replace(/\D/g, '').length;
  if (digitos < 7 || digitos > 15) return 'El teléfono tiene de 7 a 15 dígitos';
  return null;
}

/** Nombres y apellidos: solo letras, espacios, apóstrofo, punto y guion. */
export function errorNombrePersona(nombre: string): string | null {
  const texto = nombre.trim();
  if (texto === '') return null;
  return REGEX_NOMBRE_PERSONA.test(texto) ? null : 'Usa solo letras, sin números ni símbolos';
}
