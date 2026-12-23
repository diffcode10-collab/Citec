import { describe, expect, it } from 'vitest';
import {
  capacidadEfectiva,
  cargaSemanal,
  diasDeSemana,
  esDiaLaborable,
  indiceDiaSemana,
  lunesDeSemana,
  nivelCarga,
} from './capacidad';

describe('capacidad de las cuadrillas', () => {
  it('usa la capacidad de la cuadrilla o, sin ella, la del parámetro', () => {
    expect(capacidadEfectiva(3, 2)).toBe(3);
    expect(capacidadEfectiva(null, 2)).toBe(2);
    expect(capacidadEfectiva(undefined, 2)).toBe(2);
    expect(capacidadEfectiva(null, -1)).toBe(0);
  });

  it('arma la semana de lunes a domingo y reconoce los días laborables', () => {
    // 17/12/2026 es jueves.
    expect(indiceDiaSemana('2026-12-17')).toBe(3);
    expect(lunesDeSemana('2026-12-17')).toBe('2026-12-14');
    expect(lunesDeSemana('2026-12-20')).toBe('2026-12-14');
    expect(lunesDeSemana('2026-12-14')).toBe('2026-12-14');
    expect(diasDeSemana('2026-12-31')).toEqual([
      '2026-12-28',
      '2026-12-29',
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
      '2027-01-02',
      '2027-01-03',
    ]);
    expect(esDiaLaborable('2026-12-19', 6)).toBe(true); // sábado
    expect(esDiaLaborable('2026-12-20', 6)).toBe(false); // domingo
    expect(esDiaLaborable('2026-12-19', 5)).toBe(false);
  });

  it('marca el día libre, lleno o con sobrecarga', () => {
    expect(nivelCarga(0, 2)).toBe('LIBRE');
    expect(nivelCarga(1, 2)).toBe('LIBRE');
    expect(nivelCarga(2, 2)).toBe('LLENO');
    expect(nivelCarga(3, 2)).toBe('SOBRECARGA');
    expect(nivelCarga(5, 0)).toBe('LIBRE');
    expect(nivelCarga(1, 0, false)).toBe('NO_LABORABLE');
  });

  it('suma la semana y calcula el porcentaje de uso sobre los días laborables', () => {
    const dias = diasDeSemana('2026-12-14');
    const carga = cargaSemanal({
      dias,
      serviciosPorDia: { '2026-12-14': 2, '2026-12-15': 3, '2026-12-17': 1, '2026-12-20': 1 },
      capacidadDia: 2,
      diasLaborables: 6,
    });
    expect(carga.total).toBe(7);
    expect(carga.capacidadSemana).toBe(12);
    // 7 / 12 = 58,33 %.
    expect(carga.utilizacion).toBe(58.3);
    expect(carga.sobrecarga).toBe(true);
    expect(carga.porDia.map((d) => d.nivel)).toEqual([
      'LLENO',
      'SOBRECARGA',
      'LIBRE',
      'LIBRE',
      'LIBRE',
      'LIBRE',
      'NO_LABORABLE',
    ]);
    expect(carga.porDia[6]).toMatchObject({ servicios: 1, capacidad: 0, laborable: false });
  });

  it('sin sobrecarga ni capacidad', () => {
    const dias = diasDeSemana('2026-12-14');
    expect(
      cargaSemanal({
        dias,
        serviciosPorDia: { '2026-12-16': 1 },
        capacidadDia: 3,
        diasLaborables: 5,
      }),
    ).toMatchObject({ total: 1, capacidadSemana: 15, utilizacion: 6.7, sobrecarga: false });
    expect(
      cargaSemanal({
        dias,
        serviciosPorDia: { '2026-12-16': 4 },
        capacidadDia: 0,
        diasLaborables: 6,
      }),
    ).toMatchObject({ total: 4, capacidadSemana: 0, utilizacion: null, sobrecarga: false });
  });
});
