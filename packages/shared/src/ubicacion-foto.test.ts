import { describe, expect, it } from 'vitest';
import { distanciaMetros, textoDistancia, ubicacionDeFoto } from './ubicacion-foto';

const instalacion = { latitud: -12.05, longitud: -77.04 };

describe('Ubicación de una foto de campo (REQ-125)', () => {
  it('mide la distancia en metros', () => {
    expect(distanciaMetros(instalacion, instalacion)).toBe(0);
    // Un grado de latitud son unos 111.2 km.
    expect(distanciaMetros(instalacion, { ...instalacion, latitud: -13.05 })).toBeCloseTo(
      111_195,
      -1,
    );
  });

  it('la escribe en metros o en kilómetros', () => {
    expect(textoDistancia(17.6)).toBe('A 18 m');
    expect(textoDistancia(2_449)).toBe('A 2.4 km');
  });

  it('resalta la que se tomó lejos o sin ubicación', () => {
    expect(ubicacionDeFoto({ ...instalacion, latitud: -12.0509 }, instalacion)).toEqual({
      texto: 'A 100 m',
      revisar: false,
    });
    expect(ubicacionDeFoto({ ...instalacion, latitud: -12.052 }, instalacion)).toEqual({
      texto: 'A 222 m',
      revisar: true,
    });
    expect(ubicacionDeFoto(null, instalacion)).toEqual({ texto: 'Sin ubicación', revisar: true });
    expect(ubicacionDeFoto(instalacion, null)).toMatchObject({ revisar: false });
  });
});
