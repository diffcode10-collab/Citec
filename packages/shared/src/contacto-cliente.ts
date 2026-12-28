/** Contacto con el cliente para coordinar la visita (REQ-117). */

export const MEDIOS_CONTACTO = ['LLAMADA', 'WHATSAPP', 'CORREO', 'PRESENCIAL'] as const;
export type MedioContacto = (typeof MEDIOS_CONTACTO)[number];

export const ETIQUETA_MEDIO_CONTACTO: Record<MedioContacto, string> = {
  LLAMADA: 'Llamada',
  WHATSAPP: 'WhatsApp',
  CORREO: 'Correo',
  PRESENCIAL: 'En persona',
};

export const RESULTADOS_CONTACTO = [
  'CONFIRMA',
  'PIDE_OTRA_FECHA',
  'MENSAJE_ENVIADO',
  'SIN_RESPUESTA',
  'DATO_ERRADO',
] as const;
export type ResultadoContacto = (typeof RESULTADOS_CONTACTO)[number];

export const ETIQUETA_RESULTADO_CONTACTO: Record<ResultadoContacto, string> = {
  CONFIRMA: 'Confirma la cita',
  PIDE_OTRA_FECHA: 'Pide otra fecha',
  MENSAJE_ENVIADO: 'Mensaje enviado, sin respuesta aún',
  SIN_RESPUESTA: 'No responde',
  DATO_ERRADO: 'El contacto no es correcto',
};

/**
 * Qué hace el resultado con la marca «coordinado con el cliente»: una confirmación la pone, pedir
 * otra fecha la quita y lo demás no la toca (`null`).
 */
export function marcaCoordinado(resultado: ResultadoContacto): boolean | null {
  if (resultado === 'CONFIRMA') return true;
  if (resultado === 'PIDE_OTRA_FECHA') return false;
  return null;
}

/**
 * Primer celular peruano de un texto («987 654 321 / 01 555 1234») con el 51 adelante, como lo
 * pide WhatsApp; `null` si no hay ninguno. Un fijo no sirve: no tiene WhatsApp.
 */
export function celularParaWhatsapp(texto: string | null | undefined): string | null {
  for (const parte of (texto ?? '').split(/[/,;|]|\by\b|\n/i)) {
    const digitos = parte.replace(/\D/g, '').replace(/^00/, '');
    const local = digitos.length === 11 && digitos.startsWith('51') ? digitos.slice(2) : digitos;
    if (/^9\d{8}$/.test(local)) return `51${local}`;
  }
  return null;
}

/** Enlace que abre WhatsApp con el mensaje escrito; lo envía la persona. */
export function enlaceWhatsapp(celular: string, mensaje: string): string {
  return `https://wa.me/${celular}?text=${encodeURIComponent(mensaje)}`;
}

const diaLargo = new Intl.DateTimeFormat('es-PE', {
  timeZone: 'UTC',
  weekday: 'long',
  day: 'numeric',
  month: 'long',
});

/** «martes, 29 de diciembre» → «martes 29 de diciembre». */
export const diaEnPalabras = (dia: string) =>
  diaLargo.format(new Date(`${dia}T00:00:00.000Z`)).replace(',', '');

/**
 * Mensaje que se propone al cliente. Solo datos de la visita: nada de montos, códigos internos ni
 * personal. Sin fecha programada pregunta qué día le conviene.
 */
export function mensajeCita(datos: {
  razonSocial: string;
  actividad: string;
  /** Días por trabajar, `AAAA-MM-DD`, en orden. */
  dias: readonly string[];
  horaInicio: string | null;
  requisitosAcceso: string | null;
}): string {
  const trabajo = `«${datos.actividad}» en ${datos.razonSocial}`;
  const [primero] = datos.dias;
  const parrafos = [
    'Buen día. Le escribimos de CITEC, a cargo del mantenimiento de su instalación de GLP por encargo de Solgas.',
  ];
  if (primero) {
    const hora = datos.horaInicio ? `, desde las ${datos.horaInicio}` : '';
    const cuantos = datos.dias.length > 1 ? ` El trabajo toma ${datos.dias.length} días.` : '';
    parrafos.push(`Programamos ${trabajo} para el ${diaEnPalabras(primero)}${hora}.${cuantos}`);
  } else {
    parrafos.push(`Queremos coordinar la fecha de ${trabajo}.`);
  }
  if (datos.requisitosAcceso) {
    parrafos.push(`Para el ingreso tenemos registrado: ${datos.requisitosAcceso}`);
  }
  parrafos.push(
    primero
      ? '¿Nos confirma la visita? Si necesita otra fecha, indíquenos cuál le conviene.'
      : '¿Qué día y a qué hora podemos ir?',
  );
  return parrafos.join('\n\n');
}
