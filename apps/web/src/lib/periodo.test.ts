import { describe, expect, it } from 'vitest';
import { moverPeriodo, rangoDePeriodo } from './periodo';

describe('Períodos', () => {
  it('la semana va de lunes a domingo y el mes, completo', () => {
    expect(rangoDePeriodo('dia', '2026-12-31')).toEqual({
      desde: '2026-12-31',
      hasta: '2026-12-31',
    });
    expect(rangoDePeriodo('semana', '2026-12-31')).toEqual({
      desde: '2026-12-28',
      hasta: '2027-01-03',
    });
    expect(rangoDePeriodo('mes', '2027-02-10')).toEqual({
      desde: '2027-02-01',
      hasta: '2027-02-28',
    });
  });

  it('avanza y retrocede un período', () => {
    expect(moverPeriodo('dia', '2026-12-31', 1)).toBe('2027-01-01');
    expect(moverPeriodo('semana', '2026-12-31', -1)).toBe('2026-12-24');
    // Desde el 31 no se salta febrero.
    expect(moverPeriodo('mes', '2027-01-31', 1)).toBe('2027-02-01');
  });
});
