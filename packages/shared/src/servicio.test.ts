import { describe, expect, it } from 'vitest';
import {
  errorCodigoActa,
  formatearCotizacion,
  leerCodigoActa,
  normalizarCodigoActa,
  tanquePorIdentificador,
} from './servicio';

const dia = (iso: string) => new Date(`${iso}T00:00:00Z`);

// Códigos ficticios: misma forma que los de Solgas, valores inventados.
describe('código de acta', () => {
  it('se normaliza: sin espacios en los extremos y en mayúsculas', () => {
    expect(normalizarCodigoActa('  60001234mpvintctl50001234 ')).toBe('60001234MPVINTCTL50001234');
  });

  it('solo exige que no esté vacío, sin espacios y con 80 caracteres como máximo', () => {
    expect(errorCodigoActa('60001234MPVINTCTL50001234')).toBeNull();
    // Un código con otra forma se acepta igual: Solgas manda.
    expect(errorCodigoActa('ACTA-LIBRE-001')).toBeNull();
    expect(errorCodigoActa('')).toBe('Indica el código de acta');
    expect(errorCodigoActa('6000 1234')).toBe('El código de acta no lleva espacios');
    expect(errorCodigoActa('X'.repeat(80))).toBeNull();
    expect(errorCodigoActa('X'.repeat(81))).toMatch(/80 caracteres/);
  });

  it('lee el N.° de instalación, el código de servicio, el activo y la base', () => {
    expect(leerCodigoActa('60001234MPVINTCTL50001234')).toEqual({
      identificador: '60001234',
      codigoServicio: 'MPV',
      activo: 'INT',
      base: 'CTL',
      ot: '50001234',
    });
    expect(leerCodigoActa('60009999mcpintcts50000001')).toEqual({
      identificador: '60009999',
      codigoServicio: 'MCP',
      activo: 'INT',
      base: 'CTS',
      ot: '50000001',
    });
  });

  it('lee la serie del tanque como identificador, con o sin sufijo', () => {
    expect(leerCodigoActa('T1234567CVLTNQCTN20260001')).toEqual({
      identificador: 'T1234567',
      codigoServicio: 'CVL',
      activo: 'TNQ',
      base: 'CTN',
      ot: '20260001',
    });
    expect(leerCodigoActa('T1234567A_ROTTNQCTL50001234')?.identificador).toBe('T1234567A_');
  });

  it('tolera los guiones de los códigos antiguos', () => {
    expect(leerCodigoActa('60000001-MCP-INT-CTS-50000001')).toEqual({
      identificador: '60000001',
      codigoServicio: 'MCP',
      activo: 'INT',
      base: 'CTS',
      ot: '50000001',
    });
  });

  it('devuelve null si el código no tiene la forma conocida', () => {
    expect(leerCodigoActa('')).toBeNull();
    expect(leerCodigoActa('ACTA-LIBRE-001')).toBeNull();
    // Sin identificador.
    expect(leerCodigoActa('MPVINTCTL50001234')).toBeNull();
    // Solo 7 dígitos finales.
    expect(leerCodigoActa('60001234MPVINTCTL5000123')).toBeNull();
    // La base no es de CITEC.
    expect(leerCodigoActa('60001234MPVINTXYZ50001234')).toBeNull();
    expect(leerCodigoActa('6000 1234MPVINTCTL50001234')).toBeNull();
  });
});

describe('tanque por identificador del acta', () => {
  const tanques = [
    { id: 1, serie: 'T1234567' },
    { id: 2, serie: 't7654321' },
  ];

  it('encuentra la serie exacta sin importar mayúsculas', () => {
    expect(tanquePorIdentificador('T1234567', tanques)?.id).toBe(1);
    expect(tanquePorIdentificador('T7654321', tanques)?.id).toBe(2);
  });

  it('acepta un sufijo corto de letras después de la serie', () => {
    expect(tanquePorIdentificador('T1234567A_', tanques)?.id).toBe(1);
  });

  it('devuelve null si no hay un único tanque que coincida', () => {
    expect(tanquePorIdentificador('60001234', tanques)).toBeNull();
    expect(tanquePorIdentificador('T12345678', tanques)).toBeNull();
    expect(tanquePorIdentificador('', tanques)).toBeNull();
    expect(
      tanquePorIdentificador('T1234567', [...tanques, { id: 3, serie: 'T-1234567' }]),
    ).toBeNull();
  });
});

describe('número de cotización', () => {
  it('reemplaza los comodines del formato', () => {
    expect(
      formatearCotizacion('CTC-{BASE}-{AAAA}-{NNN}', {
        base: 'CTL',
        fecha: dia('2026-12-03'),
        correlativo: 7,
      }),
    ).toBe('CTC-CTL-2026-007');
    expect(
      formatearCotizacion('{AA}{MM}/{NNNNN}', {
        base: 'CTN',
        fecha: dia('2027-01-15'),
        correlativo: 42,
      }),
    ).toBe('2701/00042');
  });
});
