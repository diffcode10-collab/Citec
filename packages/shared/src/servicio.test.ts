import { describe, expect, it } from 'vitest';
import { alertaFechaLimite, armarCodigoActa, esOtValida, formatearCotizacion } from './servicio';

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

describe('alerta de fecha límite', () => {
  const hoy = dia('2026-12-10');

  it('marca vencido cuando la fecha ya pasó', () => {
    expect(alertaFechaLimite(dia('2026-12-09'), hoy)).toEqual({
      nivel: 'VENCIDO',
      diasRestantes: -1,
      umbral: null,
    });
  });

  it('avisa a 14, 7, 3 y 1 días', () => {
    expect(alertaFechaLimite(dia('2026-12-24'), hoy)).toMatchObject({
      nivel: 'PROXIMO',
      umbral: 14,
    });
    expect(alertaFechaLimite(dia('2026-12-17'), hoy)).toMatchObject({
      nivel: 'PROXIMO',
      umbral: 7,
    });
    expect(alertaFechaLimite(dia('2026-12-13'), hoy)).toMatchObject({
      nivel: 'CRITICO',
      umbral: 3,
    });
    expect(alertaFechaLimite(dia('2026-12-11'), hoy)).toMatchObject({
      nivel: 'CRITICO',
      umbral: 1,
    });
    expect(alertaFechaLimite(dia('2026-12-10'), hoy)).toMatchObject({
      nivel: 'CRITICO',
      diasRestantes: 0,
    });
  });

  it('está en plazo fuera de los umbrales', () => {
    expect(alertaFechaLimite(dia('2026-12-25'), hoy)).toMatchObject({
      nivel: 'EN_PLAZO',
      diasRestantes: 15,
      umbral: null,
    });
  });

  it('usa los umbrales configurados', () => {
    expect(alertaFechaLimite(dia('2026-12-30'), hoy, [30, 5])).toMatchObject({ umbral: 30 });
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
