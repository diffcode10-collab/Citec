/**
 * Avisos por correo del sistema (REQ-110). La lista es el catálogo que ven la API y la web: cada
 * aviso se puede activar, desactivar y copiar a correos adicionales desde Notificaciones.
 */

export interface DefinicionAviso {
  tipo: string;
  nombre: string;
  descripcion: string;
  /** Valor inicial mientras nadie lo cambie. */
  activoPorDefecto: boolean;
}

export const AVISOS_CORREO: readonly DefinicionAviso[] = [
  {
    tipo: 'VALORIZACION_12H',
    nombre: 'Plazo de valorización (12 h)',
    descripcion:
      'Servicio culminado sin valorizar dentro del plazo. A la base, a Coordinación y a quien lo culminó.',
    activoPorDefecto: true,
  },
  {
    tipo: 'ADICIONAL_PENDIENTE',
    nombre: 'Adicional pendiente',
    descripcion: 'Adicionales sin autorizar por más de 24 h. A la base y a Coordinación.',
    activoPorDefecto: true,
  },
  {
    tipo: 'FECHA_LIMITE',
    nombre: 'Fecha límite',
    descripcion: 'Servicios por vencer o vencidos. A la base y a Coordinación.',
    activoPorDefecto: true,
  },
  {
    tipo: 'DOCUMENTO_PERSONAL',
    nombre: 'Documentos del personal',
    descripcion:
      'SCTR, examen médico o inducción por vencer o vencidos. A la base y a Coordinación.',
    activoPorDefecto: true,
  },
  {
    tipo: 'GRUA_SOLICITADA',
    nombre: 'Grúa por contratar',
    descripcion:
      'Una prevalorización pide grúa. A Gerencia, una vez por servicio. También aparece en la campana del sistema.',
    activoPorDefecto: true,
  },
  {
    tipo: 'INFORME_CAMPO',
    nombre: 'Informe de campo por aprobar',
    descripcion:
      'La cuadrilla envió el informe y espera el OK para cerrar el servicio. A los analistas de la base y a Coordinación. También aparece en la campana del sistema.',
    activoPorDefecto: true,
  },
  {
    tipo: 'SIN_INICIO',
    nombre: 'Servicio sin inicio',
    descripcion:
      'Pasó la hora programada y no se registró el inicio. A la base y a Coordinación, una vez por día de trabajo.',
    activoPorDefecto: true,
  },
  {
    tipo: 'SIN_EVIDENCIAS',
    nombre: 'Servicio sin evidencias',
    descripcion:
      'Ejecutado sin las fotos obligatorias al día siguiente. A la base y a Coordinación, una vez por servicio.',
    activoPorDefecto: true,
  },
  {
    tipo: 'CIERRE_DOCUMENTARIO',
    nombre: 'Cierre documentario',
    descripcion:
      'Servicios ejecutados con el informe y el acta por vencer o vencidos. A la base y a Coordinación.',
    activoPorDefecto: true,
  },
  {
    tipo: 'VENCIMIENTO_INSTALACION',
    nombre: 'Vencimientos de instalaciones',
    descripcion:
      'Preventivo, recertificación o inspección por vencer o vencidos. A la base y a Coordinación.',
    activoPorDefecto: true,
  },
  {
    tipo: 'STOCK_BAJO_MINIMO',
    nombre: 'Stock bajo el mínimo',
    descripcion: 'Materiales por debajo del stock mínimo. A la base y a Coordinación.',
    activoPorDefecto: true,
  },
  {
    tipo: 'ESCALAMIENTO',
    nombre: 'Escalamiento interno',
    descripcion:
      'Servicio con varias reprogramaciones. A Coordinación y, desde la 3.ª, a Gerencia.',
    activoPorDefecto: true,
  },
  {
    tipo: 'ESCALAMIENTO_SOLGAS',
    nombre: 'Escalamiento al supervisor de Solgas',
    descripcion:
      'Servicio con 2 reprogramaciones. Al correo del supervisor de Solgas de la base; sin ese correo no se envía.',
    activoPorDefecto: true,
  },
  {
    tipo: 'CITA_CLIENTE',
    nombre: 'Cita con el cliente',
    descripcion:
      'La envía una persona desde el servicio, al correo de contacto de la instalación. Desactivado, no se puede enviar.',
    activoPorDefecto: true,
  },
  {
    tipo: 'CLIENTE_PROGRAMADO',
    nombre: 'Al cliente: servicio programado',
    descripcion:
      'Al programar el servicio o cambiar su plan, 10 minutos después. Al correo de contacto de la instalación; sin ese correo no se envía.',
    activoPorDefecto: false,
  },
  {
    tipo: 'CLIENTE_REPROGRAMADO',
    nombre: 'Al cliente: servicio reprogramado',
    descripcion:
      'Al reprogramar el servicio, 10 minutos después. Al correo de contacto de la instalación; sin ese correo no se envía.',
    activoPorDefecto: false,
  },
  {
    tipo: 'CLIENTE_EJECUTADO',
    nombre: 'Al cliente: servicio ejecutado',
    descripcion:
      'Al culminar el servicio, 10 minutos después. Al correo de contacto de la instalación; sin ese correo no se envía.',
    activoPorDefecto: false,
  },
  {
    tipo: 'CLIENTE_CANCELADO',
    nombre: 'Al cliente: servicio cancelado',
    descripcion:
      'Al cancelar el servicio, 10 minutos después. Al correo de contacto de la instalación; sin ese correo no se envía.',
    activoPorDefecto: false,
  },
];

const PATRON_CORREO = /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>".]{2,}$/;

/** `true` si el texto tiene la forma de un correo. */
export function esCorreo(texto: string): boolean {
  return texto.length <= 160 && PATRON_CORREO.test(texto);
}

/**
 * Separa una lista de correos escrita con comas, punto y coma, espacios o saltos de línea. Quita
 * los repetidos sin distinguir mayúsculas.
 */
export function separarCorreos(texto: string): { correos: string[]; noValidos: string[] } {
  const vistos = new Map<string, string>();
  const noValidos: string[] = [];
  for (const parte of texto.split(/[\s,;]+/)) {
    if (!parte) continue;
    if (!esCorreo(parte)) noValidos.push(parte);
    else if (!vistos.has(parte.toLowerCase())) vistos.set(parte.toLowerCase(), parte);
  }
  return { correos: [...vistos.values()], noValidos };
}
