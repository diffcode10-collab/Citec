/**
 * Dónde se tomó una foto de la app de campo respecto de la instalación (REQ-125). Mismas reglas
 * que la app (`apps/movil/lib/logica/proyeccion.dart`): más de 150 m se resalta, no se rechaza.
 */

export const DISTANCIA_MAXIMA_FOTO_M = 150;

export interface Punto {
  latitud: number;
  longitud: number;
}

/** Metros entre dos puntos (fórmula del semiverseno). */
export function distanciaMetros(a: Punto, b: Punto): number {
  const rad = (grados: number) => (grados * Math.PI) / 180;
  const dLat = rad(b.latitud - a.latitud);
  const dLon = rad(b.longitud - a.longitud);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.latitud)) * Math.cos(rad(b.latitud)) * Math.sin(dLon / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(h));
}

/** «A 18 m» o «A 2.4 km». */
export function textoDistancia(metros: number): string {
  return metros < 1000 ? `A ${Math.round(metros)} m` : `A ${(metros / 1000).toFixed(1)} km`;
}

export interface UbicacionDeFoto {
  texto: string;
  /** Conviene revisarla: se tomó lejos o el teléfono no dio su ubicación. */
  revisar: boolean;
}

/** `instalacion` es `null` si no se conocen sus coordenadas: no hay con qué comparar. */
export function ubicacionDeFoto(foto: Punto | null, instalacion: Punto | null): UbicacionDeFoto {
  if (!foto) return { texto: 'Sin ubicación', revisar: true };
  if (!instalacion) return { texto: 'Instalación sin coordenadas', revisar: false };
  const metros = distanciaMetros(foto, instalacion);
  return { texto: textoDistancia(metros), revisar: metros > DISTANCIA_MAXIMA_FOTO_M };
}
