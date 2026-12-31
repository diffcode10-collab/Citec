import { BadRequestException } from '@nestjs/common';
import { PDFDocument } from 'pdf-lib';

/** A4 en puntos. */
const ANCHO = 595.28;
const ALTO = 841.89;
const MARGEN = 28;

export interface ParteDelExpediente {
  /** Nombre para el mensaje de error si el archivo no se puede incluir. */
  nombre: string;
  mime: string;
  contenido: Uint8Array;
}

/** Tipos que se pueden unir al expediente: PDF tal cual; JPG y PNG, una imagen por hoja. */
export const MIMES_UNIBLES = ['application/pdf', 'image/jpeg', 'image/png'];

/**
 * Une las partes del expediente en un solo PDF, en el orden dado. Las partes se piden de una en una:
 * un expediente grande (REQ-149) no tiene todas en memoria a la vez. Un PDF protegido con clave o
 * dañado no se puede copiar: se avisa cuál es para que lo reemplacen.
 */
export async function unirPdf(
  partes: Iterable<ParteDelExpediente> | AsyncIterable<ParteDelExpediente>,
): Promise<{ archivo: Buffer; paginas: number; inicios: number[] }> {
  const salida = await PDFDocument.create();
  /** Página (desde 1) en la que empieza cada parte. */
  const inicios: number[] = [];
  for await (const parte of partes) {
    inicios.push(salida.getPageCount() + 1);
    try {
      if (parte.mime === 'application/pdf') {
        const origen = await PDFDocument.load(parte.contenido);
        const paginas = await salida.copyPages(origen, origen.getPageIndices());
        for (const pagina of paginas) salida.addPage(pagina);
      } else if (parte.mime === 'image/jpeg' || parte.mime === 'image/png') {
        const imagen =
          parte.mime === 'image/png'
            ? await salida.embedPng(parte.contenido)
            : await salida.embedJpg(parte.contenido);
        const escala = Math.min(
          (ANCHO - 2 * MARGEN) / imagen.width,
          (ALTO - 2 * MARGEN) / imagen.height,
          1,
        );
        const ancho = imagen.width * escala;
        const alto = imagen.height * escala;
        salida.addPage([ANCHO, ALTO]).drawImage(imagen, {
          x: (ANCHO - ancho) / 2,
          y: (ALTO - alto) / 2,
          width: ancho,
          height: alto,
        });
      } else {
        throw new Error('tipo no admitido');
      }
    } catch {
      throw new BadRequestException(
        `No se pudo incluir «${parte.nombre}» en el expediente. Si es un PDF protegido con clave o dañado, súbelo de nuevo sin protección`,
      );
    }
  }
  const bytes = await salida.save();
  // Mismo bloque de memoria, sin copiarlo: el archivo puede pesar más de 100 MB.
  const archivo = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { archivo, paginas: salida.getPageCount(), inicios };
}
