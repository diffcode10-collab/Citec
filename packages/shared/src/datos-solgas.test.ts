import { describe, expect, it } from 'vitest';
import {
  enlaceGoogleMaps,
  escribirTanquesSap,
  leerCoordenadas,
  leerTanquesSap,
} from './datos-solgas';

describe('datos de Solgas por instalación (REQ-073)', () => {
  it('lee «latitud,longitud» y rechaza lo que no es una coordenada', () => {
    expect(leerCoordenadas('-12.29375, -76.84441')).toEqual({
      latitud: '-12.29375',
      longitud: '-76.84441',
    });
    expect(leerCoordenadas('-12.0454572336145,-76.9407283651737')).not.toBeNull();
    expect(leerCoordenadas('-12.29375')).toBeNull();
    expect(leerCoordenadas('-12.29375;-76.84441')).toBeNull();
    expect(leerCoordenadas('norte,sur')).toBeNull();
    expect(leerCoordenadas('-91,-76')).toBeNull();
    expect(leerCoordenadas('-12,-181')).toBeNull();
  });

  it('arma el enlace a Google Maps', () => {
    expect(enlaceGoogleMaps('-12.29375', '-76.84441')).toBe(
      'https://www.google.com/maps?q=-12.29375,-76.84441',
    );
  });

  it('lee los tanques del SAP, con o sin serie y capacidad', () => {
    expect(leerTanquesSap('TQ-001:1000; s/s:500;TQ-003')).toEqual([
      { serie: 'TQ-001', capacidadGal: '1000' },
      { serie: null, capacidadGal: '500' },
      { serie: 'TQ-003', capacidadGal: null },
    ]);
    expect(leerTanquesSap('')).toEqual([]);
    // La serie puede llevar «:»: la capacidad es lo que sigue al último.
    expect(leerTanquesSap('A:B:250.5')).toEqual([{ serie: 'A:B', capacidadGal: '250.5' }]);
    expect(leerTanquesSap('TQ-001:mil')).toBeNull();
    expect(leerTanquesSap(':500')).toBeNull();
  });

  it('escribir y leer los tanques son inversos', () => {
    const tanques = [
      { serie: 'TQ-001', capacidadGal: '1000' },
      { serie: null, capacidadGal: '500' },
    ];
    expect(escribirTanquesSap(tanques)).toBe('TQ-001:1000; S/S:500');
    expect(leerTanquesSap(escribirTanquesSap(tanques))).toEqual(tanques);
  });
});
