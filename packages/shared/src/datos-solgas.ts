/**
 * Datos de referencia de Solgas por instalación (base B2B, REQ-073): lectura de las celdas
 * «Latitud y longitud» y «Tanques según SAP» de la plantilla de importación.
 */

export interface TanqueSap {
  /** Serie del tanque en el SAP de Solgas; `null` si el SAP no la tiene. */
  serie: string | null;
  /** Capacidad en galones, como texto decimal; `null` si no se informó. */
  capacidadGal: string | null;
}

export interface Coordenadas {
  latitud: string;
  longitud: string;
}

// Sin tope de decimales: la base de Solgas trae coordenadas con más de diez; se guardan con siete.
const DECIMAL = /^-?\d{1,3}(\.\d+)?$/;
/** Texto que la plantilla usa para un tanque sin serie. */
export const SIN_SERIE = 'S/S';

/**
 * «-12.29375,-76.84441» → latitud y longitud. `null` si el texto no son dos números dentro de
 * rango (±90 y ±180).
 */
export function leerCoordenadas(texto: string): Coordenadas | null {
  const partes = texto.split(',').map((p) => p.trim());
  if (partes.length !== 2) return null;
  const [latitud, longitud] = partes as [string, string];
  if (!DECIMAL.test(latitud) || !DECIMAL.test(longitud)) return null;
  if (Math.abs(Number(latitud)) > 90 || Math.abs(Number(longitud)) > 180) return null;
  return { latitud, longitud };
}

/** Enlace a Google Maps de una coordenada (el mismo que usa la consulta de Solgas). */
export function enlaceGoogleMaps(latitud: string | number, longitud: string | number): string {
  return `https://www.google.com/maps?q=${latitud},${longitud}`;
}

/**
 * «SERIE:CAPACIDAD; SERIE:CAPACIDAD» → tanques. La capacidad es opcional («SERIE») y la serie se
 * escribe «S/S» cuando el SAP no la tiene. `null` si alguna parte no se entiende.
 */
export function leerTanquesSap(texto: string): TanqueSap[] | null {
  const tanques: TanqueSap[] = [];
  for (const parte of texto.split(';')) {
    const limpio = parte.trim();
    if (!limpio) continue;
    const corte = limpio.lastIndexOf(':');
    const serieTexto = (corte === -1 ? limpio : limpio.slice(0, corte)).trim();
    const capacidadTexto = corte === -1 ? '' : limpio.slice(corte + 1).trim();
    if (!serieTexto || serieTexto.length > 40) return null;
    if (capacidadTexto && !/^\d{1,7}(\.\d{1,2})?$/.test(capacidadTexto)) return null;
    tanques.push({
      serie: serieTexto.toUpperCase() === SIN_SERIE ? null : serieTexto,
      capacidadGal: capacidadTexto || null,
    });
  }
  return tanques;
}

/** Inverso de `leerTanquesSap`, para armar la plantilla. */
export function escribirTanquesSap(tanques: TanqueSap[]): string {
  return tanques
    .map((t) => `${t.serie ?? SIN_SERIE}${t.capacidadGal ? `:${t.capacidadGal}` : ''}`)
    .join('; ');
}
