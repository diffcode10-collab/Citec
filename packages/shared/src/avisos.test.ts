import { describe, expect, it } from 'vitest';
import { AVISOS_CORREO, esCorreo, separarCorreos } from './avisos';

describe('avisos por correo (REQ-110)', () => {
  it('no repite tipos en el catálogo', () => {
    expect(new Set(AVISOS_CORREO.map((a) => a.tipo)).size).toBe(AVISOS_CORREO.length);
  });

  it('reconoce correos y rechaza lo que rompería la cabecera', () => {
    expect(esCorreo('ana@ejemplo.pe')).toBe(true);
    for (const malo of [
      'ana',
      'ana@ejemplo',
      'a b@ejemplo.pe',
      'ana@ejemplo.pe,otro@x.pe',
      '<a@b.pe>',
    ]) {
      expect(esCorreo(malo), malo).toBe(false);
    }
  });

  it('separa por comas, punto y coma, espacios y líneas, sin repetidos', () => {
    expect(separarCorreos('a@x.pe, B@x.pe;\n b@x.pe  malo')).toEqual({
      correos: ['a@x.pe', 'B@x.pe'],
      noValidos: ['malo'],
    });
    expect(separarCorreos('  ')).toEqual({ correos: [], noValidos: [] });
  });
});
