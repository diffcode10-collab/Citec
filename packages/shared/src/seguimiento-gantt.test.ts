import { describe, expect, it } from 'vitest';
import { type ServicioSeguimiento, tramoDeSeguimiento, tramoEnRango } from './seguimiento-gantt';

/** Programado del miércoles 23 al domingo 27; trabaja el jueves 24 y el sábado 26. */
const servicio = (cambios: Partial<ServicioSeguimiento> = {}): ServicioSeguimiento => ({
  estado: 'PROGRAMADO',
  // 08:00 de Lima del 23 y 18:00 de Lima del 27.
  inicioTentativo: '2026-12-23T13:00:00.000Z',
  finTentativo: '2026-12-27T23:00:00.000Z',
  diasDelPlan: ['2026-12-24', '2026-12-26'],
  fechaLimite: null,
  ...cambios,
});

describe('tramo del servicio en el Gantt de seguimiento (REQ-089)', () => {
  it('el rango va del inicio al fin tentativos, no solo los días de trabajo', () => {
    expect(tramoDeSeguimiento(servicio(), '2026-12-22')).toEqual({
      desde: '2026-12-23',
      hasta: '2026-12-27',
      conPlan: true,
      plazo: '2026-12-27',
      motivoPlazo: 'PLAN',
      vencidoDesde: null,
      diasVencido: 0,
    });
  });

  it('un día del plan fuera de las fechas tentativas amplía el rango', () => {
    const tramo = tramoDeSeguimiento(
      servicio({ diasDelPlan: ['2026-12-22', '2026-12-29'] }),
      '2026-12-22',
    );
    expect(tramo).toMatchObject({ desde: '2026-12-22', hasta: '2026-12-29', plazo: '2026-12-29' });
    // Sin fechas tentativas (datos anteriores), el rango son los días del plan.
    expect(
      tramoDeSeguimiento(servicio({ inicioTentativo: null, finTentativo: null }), '2026-12-22'),
    ).toMatchObject({ desde: '2026-12-24', hasta: '2026-12-26', conPlan: true });
  });

  it('abierto con el plazo pasado, se arrastra desde el día siguiente hasta hoy', () => {
    // El último día del rango todavía no vence.
    expect(tramoDeSeguimiento(servicio(), '2026-12-27')?.vencidoDesde).toBeNull();
    expect(tramoDeSeguimiento(servicio(), '2026-12-30')).toMatchObject({
      vencidoDesde: '2026-12-28',
      diasVencido: 3,
      motivoPlazo: 'PLAN',
    });
    expect(
      tramoDeSeguimiento(servicio({ estado: 'REPROGRAMADO' }), '2026-12-28')?.diasVencido,
    ).toBe(1);
  });

  it('la fecha límite manda si llega antes que el fin del rango', () => {
    expect(tramoDeSeguimiento(servicio({ fechaLimite: '2026-12-24' }), '2026-12-26')).toMatchObject(
      {
        plazo: '2026-12-24',
        motivoPlazo: 'FECHA_LIMITE',
        vencidoDesde: '2026-12-25',
        diasVencido: 2,
      },
    );
    // Una fecha límite posterior no retrasa el plazo: el plan ya terminó sin culminar.
    expect(tramoDeSeguimiento(servicio({ fechaLimite: '2026-12-31' }), '2026-12-29')).toMatchObject(
      { plazo: '2026-12-27', motivoPlazo: 'PLAN', vencidoDesde: '2026-12-28' },
    );
  });

  it('ejecutado o cancelado no se arrastra; observado sigue abierto', () => {
    expect(tramoDeSeguimiento(servicio({ estado: 'OBSERVADO' }), '2026-12-29')?.diasVencido).toBe(
      2,
    );
    for (const estado of ['EJECUTADO', 'CANCELADO'] as const) {
      expect(tramoDeSeguimiento(servicio({ estado }), '2027-01-15')).toMatchObject({
        desde: '2026-12-23',
        hasta: '2026-12-27',
        vencidoDesde: null,
        diasVencido: 0,
      });
    }
  });

  it('un pendiente sin plan se ubica en su fecha límite; sin ninguna fecha no tiene tramo', () => {
    const pendiente = servicio({
      estado: 'PENDIENTE',
      inicioTentativo: null,
      finTentativo: null,
      diasDelPlan: [],
      fechaLimite: '2026-12-24',
    });
    expect(tramoDeSeguimiento(pendiente, '2026-12-26')).toEqual({
      desde: '2026-12-24',
      hasta: '2026-12-24',
      conPlan: false,
      plazo: '2026-12-24',
      motivoPlazo: 'FECHA_LIMITE',
      vencidoDesde: '2026-12-25',
      diasVencido: 2,
    });
    expect(tramoDeSeguimiento({ ...pendiente, fechaLimite: null }, '2026-12-26')).toBeNull();
  });

  it('se ve en una semana por su rango o por los días que lleva vencido', () => {
    const tramo = tramoDeSeguimiento(servicio(), '2027-01-06')!;
    // Semana del rango.
    expect(tramoEnRango(tramo, '2026-12-21', '2026-12-27', '2027-01-06')).toBe(true);
    // Semanas siguientes, mientras siga vencido, hasta la de hoy.
    expect(tramoEnRango(tramo, '2026-12-28', '2027-01-03', '2027-01-06')).toBe(true);
    expect(tramoEnRango(tramo, '2027-01-04', '2027-01-10', '2027-01-06')).toBe(true);
    // Ni antes del rango ni después de hoy.
    expect(tramoEnRango(tramo, '2026-12-14', '2026-12-20', '2027-01-06')).toBe(false);
    expect(tramoEnRango(tramo, '2027-01-11', '2027-01-17', '2027-01-06')).toBe(false);
    // Ejecutado: solo la semana de su rango.
    const cerrado = tramoDeSeguimiento(servicio({ estado: 'EJECUTADO' }), '2027-01-06')!;
    expect(tramoEnRango(cerrado, '2026-12-28', '2027-01-03', '2027-01-06')).toBe(false);
  });
});
