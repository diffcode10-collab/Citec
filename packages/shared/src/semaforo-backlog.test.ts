import { describe, expect, it } from 'vitest';
import { categoriaSemaforo, ordenSemaforo, type ServicioSemaforo } from './semaforo-backlog';

const HOY = '2026-12-28';
const categoria = (datos: Partial<ServicioSemaforo>) =>
  categoriaSemaforo(
    { estado: 'PENDIENTE', fechaLimite: null, ultimoDiaProgramado: null, ...datos },
    HOY,
  );

describe('Semáforo del backlog (REQ-112)', () => {
  it.each([
    ['2026-12-27', 'VENCIDO'],
    ['2026-12-28', 'HASTA_7_DIAS'],
    ['2027-01-04', 'HASTA_7_DIAS'],
    ['2027-01-05', 'HASTA_30_DIAS'],
    ['2027-01-27', 'HASTA_30_DIAS'],
    ['2027-01-28', 'EN_PLAZO'],
    [null, 'SIN_FECHA_LIMITE'],
  ])('con fecha límite %s es %s', (fechaLimite, esperada) => {
    expect(categoria({ fechaLimite })).toBe(esperada);
  });

  it('la programación vence cuando pasó su último día, no el primero', () => {
    const programado = { estado: 'PROGRAMADO', fechaLimite: '2027-01-02' } as const;
    expect(categoria({ ...programado, ultimoDiaProgramado: '2026-12-27' })).toBe(
      'PROGRAMACION_VENCIDA',
    );
    expect(categoria({ ...programado, ultimoDiaProgramado: '2026-12-28' })).toBe('HASTA_7_DIAS');
  });

  it('vencido por fecha límite manda sobre la programación vencida', () => {
    expect(
      categoria({
        estado: 'REPROGRAMADO',
        fechaLimite: '2026-12-20',
        ultimoDiaProgramado: '2026-12-19',
      }),
    ).toBe('VENCIDO');
  });

  it('un servicio cerrado no tiene categoría y se ordena al final', () => {
    expect(categoria({ estado: 'EJECUTADO', fechaLimite: '2026-12-01' })).toBeNull();
    expect(categoria({ estado: 'CANCELADO' })).toBeNull();
    expect(ordenSemaforo(null)).toBeGreaterThan(ordenSemaforo('SIN_FECHA_LIMITE'));
  });
});
