import { describe, expect, it } from 'vitest';
import {
  diasHastaFechaLimite,
  normalizarUmbrales,
  semaforoFechaLimite,
} from './alertas';

describe('semáforo de la fecha límite', () => {
  const HOY = '2026-12-10';

  it('cuenta los días calendario sin importar la hora', () => {
    expect(diasHastaFechaLimite('2026-12-13', HOY)).toBe(3);
    expect(diasHastaFechaLimite(new Date('2026-12-13T23:59:59.000Z'), HOY)).toBe(3);
    expect(diasHastaFechaLimite('2026-12-10', HOY)).toBe(0);
    expect(diasHastaFechaLimite('2026-12-08', HOY)).toBe(-2);
  });

  it('marca VENCIDO cuando la fecha ya pasó (vencido es alerta, no estado)', () => {
    expect(semaforoFechaLimite('2026-12-09', HOY)).toEqual({
      nivel: 'VENCIDO',
      dias: -1,
      umbral: null,
    });
  });

  it('avisa dentro del umbral y entrega el más cercano para graduar la urgencia', () => {
    expect(semaforoFechaLimite('2026-12-10', HOY)).toMatchObject({ nivel: 'ALERTA', umbral: 1 });
    expect(semaforoFechaLimite('2026-12-13', HOY)).toMatchObject({ nivel: 'ALERTA', umbral: 3 });
    expect(semaforoFechaLimite('2026-12-15', HOY)).toMatchObject({ nivel: 'ALERTA', umbral: 7 });
    expect(semaforoFechaLimite('2026-12-24', HOY)).toMatchObject({ nivel: 'ALERTA', umbral: 14 });
  });

  it('es NORMAL cuando falta más que el mayor umbral', () => {
    expect(semaforoFechaLimite('2026-12-25', HOY)).toEqual({
      nivel: 'NORMAL',
      dias: 15,
      umbral: null,
    });
  });

  it('usa los umbrales configurados y los normaliza (ordena, quita repetidos y no positivos)', () => {
    expect(normalizarUmbrales([7, 1, 7, 0, -3, 14])).toEqual([1, 7, 14]);
    expect(semaforoFechaLimite('2026-12-17', HOY, [10, 5])).toMatchObject({
      nivel: 'ALERTA',
      umbral: 10, // faltan 7 días: no cabe en 5, sí en 10
    });
    expect(semaforoFechaLimite('2026-12-14', HOY, [10, 5])).toMatchObject({
      nivel: 'ALERTA',
      umbral: 5, // faltan 4 días: cabe en 5
    });
  });
});
