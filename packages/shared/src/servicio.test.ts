import { describe, expect, it } from 'vitest';
import { armarCodigoActa, esOtValida, formatearCotizacion } from './servicio';

const dia = (iso: string) => new Date(`${iso}T00:00:00Z`);

describe('OT', () => {
  it('acepta exactamente 8 dígitos', () => {
    expect(esOtValida('12345678')).toBe(true);
    expect(esOtValida('1234567')).toBe(false);
    expect(esOtValida('123456789')).toBe(false);
    expect(esOtValida('1234567A')).toBe(false);
  });
});

describe('código de acta', () => {
  it('une identificador, servicio, activo, base y OT', () => {
    expect(
      armarCodigoActa({
        identificador: '60000001',
        codigoServicio: 'mcp',
        activo: 'INT',
        base: 'CTS',
        ot: '50000001',
      }),
    ).toBe('60000001-MCP-INT-CTS-50000001');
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
