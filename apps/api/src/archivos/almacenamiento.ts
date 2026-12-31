import { BadRequestException } from '@nestjs/common';
import { extname, isAbsolute, resolve, sep } from 'node:path';

/** Tamaño máximo de un documento de sustento. */
export const MAX_BYTES_ARCHIVO = 20 * 1024 * 1024;

/** Archivo recibido por `FileInterceptor` (almacenamiento en memoria). */
export interface ArchivoRecibido {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

const ZIP = [0x50, 0x4b, 0x03, 0x04]; // xlsx y docx son contenedores ZIP
const OLE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]; // xls y doc (Office 97-2003)

interface TipoPermitido {
  mimes: string[];
  /** Firma (primeros bytes) que debe tener el archivo. */
  firma: (b: Buffer) => boolean;
}

const empiezaCon = (b: Buffer, bytes: number[], desde = 0) =>
  b.length >= desde + bytes.length && bytes.every((byte, i) => b[desde + i] === byte);

/** Lista blanca: extensión → tipos MIME aceptados y firma esperada. */
const PERMITIDOS: Record<string, TipoPermitido> = {
  '.pdf': {
    mimes: ['application/pdf'],
    firma: (b) => empiezaCon(b, [0x25, 0x50, 0x44, 0x46, 0x2d]), // %PDF-
  },
  '.png': {
    mimes: ['image/png'],
    firma: (b) => empiezaCon(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  },
  '.jpg': { mimes: ['image/jpeg', 'image/pjpeg'], firma: (b) => empiezaCon(b, [0xff, 0xd8, 0xff]) },
  '.jpeg': {
    mimes: ['image/jpeg', 'image/pjpeg'],
    firma: (b) => empiezaCon(b, [0xff, 0xd8, 0xff]),
  },
  '.webp': {
    mimes: ['image/webp'],
    firma: (b) =>
      empiezaCon(b, [0x52, 0x49, 0x46, 0x46]) && empiezaCon(b, [0x57, 0x45, 0x42, 0x50], 8),
  },
  '.xlsx': {
    mimes: ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
    firma: (b) => empiezaCon(b, ZIP),
  },
  '.docx': {
    mimes: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
    firma: (b) => empiezaCon(b, ZIP),
  },
  '.xls': { mimes: ['application/vnd.ms-excel'], firma: (b) => empiezaCon(b, OLE) },
  '.doc': { mimes: ['application/msword'], firma: (b) => empiezaCon(b, OLE) },
};

export const EXTENSIONES_PERMITIDAS = Object.keys(PERMITIDOS);

/**
 * Multer entrega el nombre en latin1; si en realidad venía en UTF-8 (lo normal en los
 * navegadores), lo recupera. Si la conversión no es limpia, deja el nombre como llegó.
 */
function decodificarNombre(nombre: string): string {
  const codigos = Array.from(nombre, (c) => c.codePointAt(0)!);
  if (!codigos.some((c) => c >= 0x80) || codigos.some((c) => c > 0xff)) return nombre;
  const utf8 = Buffer.from(nombre, 'latin1').toString('utf8');
  return utf8.includes('\ufffd') ? nombre : utf8;
}

/**
 * Nombre original saneado para guardar y mostrar: sin rutas, sin caracteres de control
 * ni reservados, recortado a 200 caracteres. Nunca se usa como ruta en el disco.
 */
export function sanearNombre(original: string, extension: string): string {
  const base = decodificarNombre(original).split(/[\\/]/).pop() ?? '';
  const sinControl = Array.from(base.normalize('NFC'))
    .filter((c) => {
      const codigo = c.codePointAt(0)!;
      return codigo >= 0x20 && codigo !== 0x7f && !'<>:"|?*'.includes(c);
    })
    .join('');
  const limpio = sinControl
    .replace(/\s+/g, ' ')
    .replace(/^[.\s]+/, '')
    .trim();
  if (!limpio || limpio.toLowerCase() === extension) return `archivo${extension}`;
  if (limpio.length <= 200) return limpio;
  return limpio.slice(0, 200 - extension.length) + extension;
}

/**
 * Valida extensión, tipo MIME y firma del archivo. Devuelve la extensión (en minúsculas)
 * y el MIME canónico con que se guardará. `maximo` solo lo cambia quien guarda un archivo que
 * generó el propio sistema (el expediente del acta, REQ-149).
 */
export function validarArchivo(
  archivo: ArchivoRecibido | undefined,
  maximo = MAX_BYTES_ARCHIVO,
): {
  extension: string;
  mime: string;
} {
  if (!archivo?.buffer?.length) {
    throw new BadRequestException('Adjunta el archivo en el campo «archivo»');
  }
  if (archivo.size > maximo || archivo.buffer.length > maximo) {
    throw new BadRequestException(
      `El archivo supera el máximo de ${Math.round(maximo / 1024 / 1024)} MB`,
    );
  }
  const extension = extname(decodificarNombre(archivo.originalname)).toLowerCase();
  const tipo = PERMITIDOS[extension];
  if (!tipo) {
    throw new BadRequestException(
      `Tipo de archivo no permitido. Usa: ${EXTENSIONES_PERMITIDAS.map((e) => e.slice(1)).join(', ')}`,
    );
  }
  const mime = (archivo.mimetype ?? '').toLowerCase().split(';')[0]!.trim();
  if (!tipo.mimes.includes(mime)) {
    throw new BadRequestException('El tipo del archivo no coincide con su extensión');
  }
  if (!tipo.firma(archivo.buffer)) {
    throw new BadRequestException('El contenido del archivo no corresponde a su extensión');
  }
  return { extension, mime: tipo.mimes[0]! };
}

/** Ruta relativa guardada en la base: `AAAA/MM/<uuid><ext>`. */
export const FORMATO_RUTA = /^\d{4}\/\d{2}\/[0-9a-f-]{36}\.[a-z]{3,4}$/;

/**
 * Ruta absoluta de un archivo dentro del directorio de adjuntos. Rechaza cualquier ruta
 * que no tenga el formato esperado o que salga del directorio (path traversal).
 */
export function rutaSegura(raiz: string, relativa: string): string {
  if (!FORMATO_RUTA.test(relativa) || isAbsolute(relativa)) {
    throw new BadRequestException('Ruta de archivo no válida');
  }
  const completa = resolve(raiz, ...relativa.split('/'));
  if (!completa.startsWith(raiz + sep)) {
    throw new BadRequestException('Ruta de archivo no válida');
  }
  return completa;
}

/** `Content-Disposition` con el nombre en ASCII y en UTF-8 (RFC 6266 / 5987). */
export function disposicionDescarga(nombre: string): string {
  const ascii = nombre
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7e]/g, '_')
    .replace(/["\\]/g, '_');
  const utf8 = encodeURIComponent(nombre).replace(
    /['()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `attachment; filename="${ascii}"; filename*=UTF-8''${utf8}`;
}
