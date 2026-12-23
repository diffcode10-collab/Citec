import { describe, expect, it } from 'vitest';
import { errorDocumentoPersona, errorNombrePersona, errorTelefonoPersona } from './persona';

describe('datos de una persona (REQ-081)', () => {
  it('el documento solo lleva números y tiene de 8 a 12 dígitos', () => {
    expect(errorDocumentoPersona('')).toBeNull();
    expect(errorDocumentoPersona('40000001')).toBeNull();
    expect(errorDocumentoPersona(' 000123456 ')).toBeNull();
    expect(errorDocumentoPersona('4000000A')).toBe('El documento solo lleva números');
    expect(errorDocumentoPersona('40.000.001')).toBe('El documento solo lleva números');
    expect(errorDocumentoPersona('1234567')).toMatch(/8 dígitos/);
    expect(errorDocumentoPersona('1234567890123')).toMatch(/8 dígitos/);
  });

  it('el teléfono acepta dígitos, espacios y un + inicial', () => {
    expect(errorTelefonoPersona('')).toBeNull();
    expect(errorTelefonoPersona('900 000 001')).toBeNull();
    expect(errorTelefonoPersona('+51 900000001')).toBeNull();
    expect(errorTelefonoPersona('900-000-001')).toMatch(/solo lleva números/);
    expect(errorTelefonoPersona('51+900000001')).toMatch(/solo lleva números/);
    expect(errorTelefonoPersona('12345')).toMatch(/7 a 15/);
  });

  it('los nombres no llevan números ni símbolos', () => {
    expect(errorNombrePersona('María José')).toBeNull();
    expect(errorNombrePersona("O'Brien-Núñez")).toBeNull();
    expect(errorNombrePersona('Juan 2')).toMatch(/solo letras/);
    expect(errorNombrePersona('@na')).toMatch(/solo letras/);
  });
});
