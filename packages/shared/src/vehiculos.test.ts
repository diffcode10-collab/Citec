import { describe, expect, it } from 'vitest';
import {
  alertasVehiculo,
  errorLecturaOdometro,
  errorPlaca,
  estadoMantenimiento,
  estadoVencimiento,
  normalizarPlaca,
} from './vehiculos';

const UMBRALES = { avisoKm: 500, avisoDias: 30 };

describe('Vehículos (REQ-083)', () => {
  it('valida y normaliza la placa', () => {
    expect(normalizarPlaca(' abc-123 ')).toBe('ABC-123');
    expect(errorPlaca('ABC-123')).toBeNull();
    expect(errorPlaca('a1b234')).toBeNull();
    expect(errorPlaca('')).toBe('Indica la placa');
    expect(errorPlaca('AB-12')).toMatch(/6 o 7 letras/);
    expect(errorPlaca('ABC*123')).toMatch(/6 o 7 letras/);
  });

  it('el mantenimiento toca cada tantos kilómetros desde el último', () => {
    const estado = (odometroKm: number) =>
      estadoMantenimiento({
        odometroKm,
        ultimoMantenimientoKm: 40_000,
        frecuenciaKm: 5_000,
        avisoKm: 500,
      });
    expect(estado(42_000)).toEqual({ nivel: 'AL_DIA', proximoKm: 45_000, faltanKm: 3_000 });
    expect(estado(44_500)).toEqual({ nivel: 'PROXIMO', proximoKm: 45_000, faltanKm: 500 });
    expect(estado(45_000).nivel).toBe('VENCIDO');
    expect(estado(45_800)).toEqual({ nivel: 'VENCIDO', proximoKm: 45_000, faltanKm: -800 });
    // Sin frecuencia o sin último mantenimiento no hay cálculo.
    expect(
      estadoMantenimiento({
        odometroKm: 1,
        ultimoMantenimientoKm: null,
        frecuenciaKm: 5_000,
        avisoKm: 500,
      }).nivel,
    ).toBe('SIN_DATO');
  });

  it('el día del vencimiento el documento sigue vigente', () => {
    expect(estadoVencimiento('2027-03-10', '2027-03-10', 30)).toEqual({
      nivel: 'PROXIMO',
      dias: 0,
    });
    expect(estadoVencimiento('2027-03-09', '2027-03-10', 30)).toEqual({
      nivel: 'VENCIDO',
      dias: -1,
    });
    expect(estadoVencimiento('2027-04-09', '2027-03-10', 30).nivel).toBe('PROXIMO');
    expect(estadoVencimiento('2027-04-10', '2027-03-10', 30).nivel).toBe('AL_DIA');
    expect(estadoVencimiento(null, '2027-03-10', 30)).toEqual({ nivel: 'SIN_DATO', dias: null });
  });

  it('arma las alertas de mantenimiento, SOAT y revisión técnica', () => {
    const alertas = alertasVehiculo(
      {
        odometroKm: 44_700,
        ultimoMantenimientoKm: 40_000,
        frecuenciaMantenimientoKm: 5_000,
        soatVence: '2027-03-01',
        revisionTecnicaVence: '2027-03-20',
      },
      '2027-03-10',
      UMBRALES,
    );
    expect(alertas).toEqual([
      { tipo: 'MANTENIMIENTO', nivel: 'PROXIMO', mensaje: 'Mantenimiento en 300 km' },
      { tipo: 'SOAT', nivel: 'VENCIDO', mensaje: 'SOAT vencido hace 9 días' },
      { tipo: 'REVISION_TECNICA', nivel: 'PROXIMO', mensaje: 'Revisión técnica vence en 10 días' },
    ]);
    expect(
      alertasVehiculo(
        {
          odometroKm: 10,
          ultimoMantenimientoKm: null,
          frecuenciaMantenimientoKm: null,
          soatVence: null,
          revisionTecnicaVence: '2028-01-01',
        },
        '2027-03-10',
        UMBRALES,
      ),
    ).toEqual([]);
  });

  it('el odómetro no retrocede', () => {
    expect(errorLecturaOdometro(45_000, 44_000)).toBeNull();
    expect(errorLecturaOdometro(44_000, 44_000)).toBeNull();
    expect(errorLecturaOdometro(43_999, 44_000)).toMatch(/no puede ser menor/);
    expect(errorLecturaOdometro(10.5, 0)).toMatch(/número entero/);
  });
});
