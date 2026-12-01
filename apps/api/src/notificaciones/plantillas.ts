// Plantillas de los correos. El texto plano es la fuente (se guarda en `Notificacion.cuerpo`);
// el HTML se arma a partir de él al enviar, así un reintento produce el mismo correo.
// Solo datos operativos del servicio: nada de contactos, teléfonos ni montos.

const PIE =
  'Mensaje automático del Sistema de Control de Servicios de CITEC. No respondas a este correo.';

const ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};
const escapar = (texto: string) => texto.replace(/[&<>"']/g, (c) => ESCAPES[c] ?? c);

/** Texto plano del correo, con el pie. */
export function cuerpoTexto(parrafos: string[]): string {
  return [...parrafos, '—', PIE].join('\n\n');
}

/**
 * HTML simple a partir del texto plano: cada bloque separado por una línea en blanco es un
 * párrafo; las líneas que empiezan con «- » forman una lista.
 */
export function textoAHtml(asunto: string, texto: string): string {
  const bloques = texto
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean)
    .map((bloque) => {
      if (bloque === '—') return '<hr style="border:none;border-top:1px solid #ddd">';
      const lineas = bloque.split('\n');
      if (lineas.every((l) => l.startsWith('- '))) {
        const items = lineas.map((l) => `<li>${escapar(l.slice(2))}</li>`).join('');
        return `<ul style="padding-left:20px">${items}</ul>`;
      }
      const esPie = bloque === PIE;
      const estilo = esPie ? ' style="color:#666;font-size:12px"' : '';
      return `<p${estilo}>${lineas.map(escapar).join('<br>')}</p>`;
    })
    .join('\n');
  return [
    '<!doctype html>',
    '<html lang="es"><head><meta charset="utf-8">',
    `<title>${escapar(asunto)}</title></head>`,
    '<body style="font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#222;line-height:1.5">',
    `<h2 style="font-size:16px">${escapar(asunto)}</h2>`,
    bloques,
    '</body></html>',
  ].join('\n');
}

const fechaHoraLima = new Intl.DateTimeFormat('es-PE', {
  timeZone: 'America/Lima',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

/** Fecha y hora en Lima: `27/11/2026, 14:05`. */
export const formatoFechaHora = (fecha: Date) => fechaHoraLima.format(fecha);

/** Día calendario de una columna `date` (medianoche UTC): `27/11/2026`. */
export function formatoDia(fecha: Date): string {
  const [anio, mes, dia] = fecha.toISOString().slice(0, 10).split('-');
  return `${dia}/${mes}/${anio}`;
}

export interface DatosServicioCorreo {
  ot: string;
  codigoActa: string;
  instalacion: { numero: string; razonSocial: string };
  base: { codigo: string; nombre: string };
}

/** Líneas con los datos que identifican el servicio. */
export function lineasServicio(s: DatosServicioCorreo): string {
  return [
    `OT: ${s.ot}`,
    `Código de acta: ${s.codigoActa}`,
    `Instalación: ${s.instalacion.numero} (${s.instalacion.razonSocial})`,
    `Base: ${s.base.nombre} (${s.base.codigo})`,
  ].join('\n');
}
