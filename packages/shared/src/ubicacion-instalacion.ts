import { distanciaMetros, type Punto } from './ubicacion-foto';

/** Ubicación dudosa de una instalación (REQ-132): se avisa, no se impide guardarla. */

/** Desde esta distancia, la ubicación registrada y la de Solgas no son el mismo lugar. */
export const KM_LEJOS_DE_SOLGAS = 5;

/** Extremos del territorio, con un pequeño margen. */
const PERU = { latitud: [-18.5, 0.1], longitud: [-81.5, -68.5] } as const;

type Valor = string | number | { toString(): string } | null | undefined;
export interface UbicacionRegistrada {
  latitud?: Valor;
  longitud?: Valor;
}

function punto(ubicacion: UbicacionRegistrada | null | undefined): Punto | null {
  const [latitud, longitud] = [ubicacion?.latitud, ubicacion?.longitud].map((valor) => {
    const texto = valor?.toString().trim();
    return texto ? Number(texto) : Number.NaN;
  });
  return Number.isFinite(latitud) && Number.isFinite(longitud)
    ? { latitud: latitud!, longitud: longitud! }
    : null;
}

const dentro = (valor: number, [desde, hasta]: readonly [number, number]) =>
  valor >= desde && valor <= hasta;
const enPeru = (p: Punto) => dentro(p.latitud, PERU.latitud) && dentro(p.longitud, PERU.longitud);

/**
 * Qué hay que revisar de la ubicación registrada, o `null` si no hay nada que decir. Sin las dos
 * coordenadas no hay ubicación que revisar.
 */
export function avisoDeUbicacion(
  registrada: UbicacionRegistrada | null | undefined,
  solgas: UbicacionRegistrada | null | undefined,
): string | null {
  const propia = punto(registrada);
  if (!propia) return null;
  if (!enPeru(propia)) {
    const negativa = {
      latitud: -Math.abs(propia.latitud),
      longitud: -Math.abs(propia.longitud),
    };
    if (enPeru(negativa)) {
      const faltan = [
        propia.latitud > 0 ? 'la latitud' : null,
        propia.longitud > 0 ? 'la longitud' : null,
      ].filter(Boolean);
      return `La ubicación cae fuera del Perú: falta el signo menos en ${faltan.join(' y ')}.`;
    }
    if (enPeru({ latitud: propia.longitud, longitud: propia.latitud })) {
      return 'La ubicación cae fuera del Perú: la latitud y la longitud están intercambiadas.';
    }
    return 'La ubicación cae fuera del Perú. Revisa las coordenadas.';
  }
  const deSolgas = punto(solgas);
  if (!deSolgas) return null;
  const km = distanciaMetros(propia, deSolgas) / 1000;
  return km > KM_LEJOS_DE_SOLGAS
    ? `Está a ${Math.round(km)} km de la ubicación que tiene Solgas. Revisa cuál es la correcta.`
    : null;
}
