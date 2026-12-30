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

export interface DatosContacto {
  nombre: string;
  telefono: string;
  correo: string;
}

const CORREO_EN_TEXTO = /[^\s/,;:|()<>]+@[^\s/,;:|()<>]+\.[^\s/,;:|()<>.]+/g;
/** Celular (9 dígitos), fijo con código de ciudad o fijo de 7 dígitos; un DNI (8) no entra. */
const TELEFONO_EN_TEXTO =
  /(?<!\d)(?:\+?51[\s-]?)?(?:9\d{2}[\s-]?\d{3}[\s-]?\d{3}|\(?0\d{1,2}\)?[\s-]?\d{3}[\s-]?\d{3,4}|\d{7})(?!\d)/g;
/** Marca de lo que se quitó, con los separadores y las etiquetas («Cel.», «correo:») de alrededor. */
const HUECO =
  /(?:\b(?:cel(?:ular)?|tel(?:[ée]fono|f|[ée]f)?|correo|e-?mail)\b[.:\s]*)?[\s\-–/,;:|(<]*\0[\s\-–/,;:|)>.\0]*/gi;

const soloDigitos = (texto: string) => texto.replace(/\D/g, '').replace(/^51(?=9\d{8}$)/, '');

/**
 * REQ-129: separa el teléfono y el correo que llegaron escritos junto al nombre («Ana Demo -
 * 900000001 / ana@cliente.test»). Solo llena campos vacíos: si ya hay otro teléfono u otro correo,
 * deja el texto como está para no perder un dato.
 */
export function separarContacto(datos: DatosContacto): DatosContacto {
  let { nombre, telefono, correo } = datos;
  const correos = nombre.match(CORREO_EN_TEXTO) ?? [];
  if (
    correos.length === 1 &&
    (correo === '' || correo.toLowerCase() === correos[0]!.toLowerCase())
  ) {
    correo ||= correos[0]!;
    nombre = nombre.replace(CORREO_EN_TEXTO, '\0');
  }
  // Los dígitos de un correo que se queda en el nombre no son un teléfono.
  const telefonos = nombre.replace(CORREO_EN_TEXTO, ' ').match(TELEFONO_EN_TEXTO) ?? [];
  const conocidos = telefono.split(/[/,;|]/).map(soloDigitos);
  if (
    telefonos.length > 0 &&
    (telefono === '' || telefonos.every((t) => conocidos.includes(soloDigitos(t))))
  ) {
    telefono ||= telefonos.map((t) => t.trim()).join(' / ');
    for (const t of telefonos) nombre = nombre.replace(t, '\0');
  }
  if (nombre === datos.nombre) return datos;
  return { nombre: nombre.replace(HUECO, ' ').trim(), telefono, correo };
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

// ───────────── Avisos de estado (REQ-122) ─────────────

export const ETAPAS_CLIENTE = ['PROGRAMADO', 'REPROGRAMADO', 'EJECUTADO', 'CANCELADO'] as const;
export type EtapaCliente = (typeof ETAPAS_CLIENTE)[number];

/** Tipo del aviso de cada etapa en Notificaciones: se activan por separado. */
export const tipoAvisoCliente = (etapa: EtapaCliente) => `CLIENTE_${etapa}` as const;

/**
 * Correo que recibe el cliente cuando su servicio cambia de estado. Sin montos, código de acta,
 * motivos ni personal: solo lo que necesita saber de la visita.
 */
export function mensajeEstadoCliente(
  etapa: EtapaCliente,
  datos: {
    razonSocial: string;
    numeroInstalacion: string;
    actividad: string;
    /** Días por trabajar, `AAAA-MM-DD`, en orden. */
    dias: readonly string[];
    horaInicio: string | null;
    /** Día en que se culminó. */
    culminado: string | null;
  },
): { asunto: string; parrafos: string[] } {
  const trabajo = `«${datos.actividad}» en ${datos.razonSocial} (instalación ${datos.numeroInstalacion})`;
  const [primero] = datos.dias;
  const cuando = primero
    ? `${diaEnPalabras(primero)}${datos.horaInicio ? `, desde las ${datos.horaInicio}` : ''}`
    : null;
  const duracion = datos.dias.length > 1 ? ` El trabajo toma ${datos.dias.length} días.` : '';
  const contenido: Record<EtapaCliente, [string, string]> = {
    PROGRAMADO: [
      'Su servicio fue programado',
      `Programamos ${trabajo}${cuando ? ` para el ${cuando}` : ''}.${duracion}`,
    ],
    REPROGRAMADO: [
      'Su servicio tiene una nueva fecha',
      `Cambió la fecha de ${trabajo}.${cuando ? ` La nueva fecha es el ${cuando}.` : ''}${duracion}`,
    ],
    EJECUTADO: [
      'Su servicio fue ejecutado',
      `Concluimos ${trabajo}${datos.culminado ? ` el ${diaEnPalabras(datos.culminado)}` : ''}. Gracias por las facilidades.`,
    ],
    CANCELADO: [
      'Su servicio fue cancelado',
      `Se canceló ${trabajo}. No irá personal de CITEC por este servicio.`,
    ],
  };
  const [asunto, texto] = contenido[etapa];
  return {
    asunto,
    parrafos: [
      'Buen día. Le escribimos de CITEC, a cargo del mantenimiento de su instalación de GLP por encargo de Solgas.',
      texto,
      'Si tiene alguna consulta, comuníquese con su contacto en CITEC.',
    ],
  };
}
