import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';

/**
 * Cifrado de la contraseña del correo (REQ-110): AES-256-GCM con una llave derivada del secreto
 * del servidor. Quien solo tenga la base de datos (o un respaldo) no puede leerla.
 */
const VERSION = 'v1';

const llave = (secreto: string) =>
  Buffer.from(hkdfSync('sha256', secreto, 'citec', 'configuracion-correo', 32));

export function cifrar(texto: string, secreto: string): string {
  const iv = randomBytes(12);
  const cifrador = createCipheriv('aes-256-gcm', llave(secreto), iv);
  const datos = Buffer.concat([cifrador.update(texto, 'utf8'), cifrador.final()]);
  return [VERSION, iv, cifrador.getAuthTag(), datos]
    .map((p) => (typeof p === 'string' ? p : p.toString('base64url')))
    .join('.');
}

/** `null` si no se puede leer: cambió el secreto del servidor o el dato está dañado. */
export function descifrar(cifrado: string, secreto: string): string | null {
  const [version, iv, etiqueta, datos] = cifrado.split('.');
  if (version !== VERSION || !iv || !etiqueta || datos === undefined) return null;
  try {
    const descifrador = createDecipheriv(
      'aes-256-gcm',
      llave(secreto),
      Buffer.from(iv, 'base64url'),
      { authTagLength: 16 },
    );
    descifrador.setAuthTag(Buffer.from(etiqueta, 'base64url'));
    return Buffer.concat([
      descifrador.update(Buffer.from(datos, 'base64url')),
      descifrador.final(),
    ]).toString('utf8');
  } catch {
    return null;
  }
}
