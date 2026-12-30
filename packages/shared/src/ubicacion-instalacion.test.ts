import { describe, expect, it } from 'vitest';
import { avisoDeUbicacion } from './ubicacion-instalacion';

// Coordenadas ficticias.
const LIMA = { latitud: '-12.0500000', longitud: '-77.0500000' };

describe('ubicación dudosa de una instalación (REQ-132)', () => {
  it('no dice nada si está bien, si falta un dato o si no hay con qué comparar', () => {
    expect(avisoDeUbicacion(LIMA, null)).toBeNull();
    expect(avisoDeUbicacion(LIMA, { latitud: -12.06, longitud: -77.06 })).toBeNull();
    expect(avisoDeUbicacion(LIMA, { latitud: null, longitud: '-60' })).toBeNull();
    expect(avisoDeUbicacion({ latitud: '12', longitud: '' }, LIMA)).toBeNull();
    expect(avisoDeUbicacion(null, LIMA)).toBeNull();
  });

  it('reconoce el signo que falta y las coordenadas intercambiadas', () => {
    expect(avisoDeUbicacion({ latitud: '12.05', longitud: '-77.05' }, LIMA)).toContain(
      'falta el signo menos en la latitud.',
    );
    expect(avisoDeUbicacion({ latitud: '12.05', longitud: '77.05' }, null)).toContain(
      'en la latitud y la longitud.',
    );
    expect(avisoDeUbicacion({ latitud: '-77.05', longitud: '-12.05' }, null)).toContain(
      'intercambiadas',
    );
    expect(avisoDeUbicacion({ latitud: '40.4', longitud: '-3.7' }, null)).toContain(
      'fuera del Perú. Revisa',
    );
  });

  it('avisa si Solgas la tiene a más de 5 km', () => {
    expect(avisoDeUbicacion(LIMA, { latitud: '-12.09', longitud: '-77.05' })).toBeNull();
    expect(avisoDeUbicacion(LIMA, { latitud: '-13.05', longitud: '-77.05' })).toBe(
      'Está a 111 km de la ubicación que tiene Solgas. Revisa cuál es la correcta.',
    );
  });
});
