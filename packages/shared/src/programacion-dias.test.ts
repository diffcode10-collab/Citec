import { describe, expect, it } from 'vitest';
import {
  dentroDelRango,
  esFecha,
  horasEntre,
  type PlanProgramacion,
  rangoAlReprogramar,
  textoNumeroDia,
  validarCambioDeDias,
  validarPlan,
} from './programacion-dias';

/** Plan de ejemplo: rango 02/02–10/02, 4 días no seguidos. */
function plan(cambios: Partial<PlanProgramacion> = {}): PlanProgramacion {
  return {
    fechaAsignacion: '2027-02-02',
    fechaLimite: '2027-02-10',
    inicioTentativo: '2027-02-02T08:00',
    finTentativo: '2027-02-10T17:00',
    diasRequeridos: 4,
    dias: ['2027-02-02', '2027-02-04', '2027-02-08', '2027-02-10'].map((fecha) => ({
      fecha,
      horaInicio: '08:00',
      horaFin: '17:00',
    })),
    ...cambios,
  };
}

describe('programación por días (REQ-057)', () => {
  it('calcula las horas del día; un fin anterior al inicio cruza la medianoche', () => {
    expect(horasEntre('08:00', '17:30')).toBe('9.50');
    expect(horasEntre('07:15', '08:00')).toBe('0.75');
    expect(horasEntre('17:00', '08:00')).toBe('15.00');
    expect(horasEntre('08:00', '08:00')).toBeNull();
    expect(horasEntre('8:00', '17:00')).toBeNull();
  });

  it('el rango incluye sus extremos y sin fecha límite no tiene tope', () => {
    expect(dentroDelRango('2027-02-02', '2027-02-02', '2027-02-10')).toBe(true);
    expect(dentroDelRango('2027-02-10', '2027-02-02', '2027-02-10')).toBe(true);
    expect(dentroDelRango('2027-02-11', '2027-02-02', '2027-02-10')).toBe(false);
    expect(dentroDelRango('2027-02-01', '2027-02-02', null)).toBe(false);
    expect(dentroDelRango('2030-01-01', '2027-02-02', null)).toBe(true);
    expect(esFecha('2027-02-30')).toBe(false);
  });

  it('acepta días no seguidos dentro del plazo', () => {
    expect(validarPlan(plan())).toEqual({ errores: [], advertencias: [] });
  });

  it('exige tantos días como la cantidad indicada y sin fechas repetidas', () => {
    expect(validarPlan(plan({ diasRequeridos: 3 })).errores).toContain(
      'Elige 3 día(s): hay 4 elegido(s)',
    );
    const repetido = plan();
    repetido.dias[1] = { ...repetido.dias[0]! };
    expect(validarPlan(repetido).errores).toContain('El día 02/02 está repetido');
    expect(validarPlan(plan({ diasRequeridos: 0, dias: [] })).errores[0]).toMatch(/entre 1 y 60/);
  });

  it('la fecha límite es una referencia: pasarla se avisa, no se rechaza (REQ-136)', () => {
    const pasado = plan({ finTentativo: '2027-02-12T17:00' });
    pasado.dias[3] = { fecha: '2027-02-11', horaInicio: '08:00', horaFin: '17:00' };
    expect(validarPlan(pasado)).toEqual({
      errores: [],
      advertencias: ['El día 11/02 pasa la fecha límite (10/02/2027)'],
    });
    pasado.dias[2] = { fecha: '2027-02-12', horaInicio: '08:00', horaFin: '17:00' };
    expect(validarPlan(pasado).advertencias).toEqual([
      'Los días 11/02 y 12/02 pasan la fecha límite (10/02/2027)',
    ]);
    pasado.fechaLimite = null;
    expect(validarPlan(pasado)).toEqual({ errores: [], advertencias: [] });
  });

  it('no se programa antes de la asignación', () => {
    const antes = plan();
    antes.dias[0] = { fecha: '2027-02-01', horaInicio: '08:00', horaFin: '17:00' };
    expect(validarPlan(antes).errores).toContain(
      'El día 01/02 no se puede elegir: elige días desde el 02/02/2027',
    );
    expect(validarPlan(plan({ inicioTentativo: '2027-02-01T08:00' })).errores).toContain(
      'El inicio y el fin tentativos deben ser desde el 02/02/2027',
    );
  });

  it('valida el orden del inicio y fin tentativos y las horas de cada día', () => {
    expect(validarPlan(plan({ finTentativo: '2027-02-02T07:00' })).errores).toContain(
      'El fin tentativo debe ser posterior al inicio tentativo',
    );
    const horas = plan();
    horas.dias[0] = { fecha: '2027-02-02', horaInicio: '17:00', horaFin: '17:00' };
    expect(validarPlan(horas).errores).toContain(
      'El día 02/02: la hora de fin no puede ser igual a la de inicio',
    );
    // REQ-091: un turno de madrugada se acepta y se avisa.
    horas.dias[0] = { fecha: '2027-02-02', horaInicio: '22:00', horaFin: '02:00' };
    const nocturno = validarPlan(horas);
    expect(nocturno.errores).toEqual([]);
    expect(nocturno.advertencias).toContain(
      'El día 02/02: el turno 22:00–02:00 termina al día siguiente',
    );
  });

  it('un día fuera del inicio y fin tentativos solo se avisa', () => {
    const resultado = validarPlan(plan({ inicioTentativo: '2027-02-04T08:00' }));
    expect(resultado.errores).toEqual([]);
    expect(resultado.advertencias).toEqual(['El día 02/02 está fuera del inicio y fin tentativos']);
  });

  it('al reprogramar o agregar un día se puede pasar la fecha límite con advertencia', () => {
    const base = { fechaAsignacion: '2027-02-02', fechaLimite: '2027-02-10', ocupadas: [] };
    expect(validarCambioDeDias({ ...base, fechas: ['2027-02-12'] })).toEqual({
      errores: [],
      advertencias: ['El día 12/02 pasa la fecha límite (10/02/2027)'],
    });
    expect(validarCambioDeDias({ ...base, fechas: ['2027-02-01'] }).errores).toEqual([
      'El día no puede ser anterior a la asignación (02/02/2027)',
    ]);
    expect(
      validarCambioDeDias({ ...base, fechas: ['2027-02-05'], ocupadas: ['2027-02-05'] }).errores,
    ).toEqual(['El servicio ya tiene programado el día 05/02']);
    expect(
      validarCambioDeDias({ ...base, fechaLimite: null, fechas: ['2030-01-01'] }).advertencias,
    ).toEqual([]);
  });

  it('REQ-161: varios días a la vez no pueden quedar en la misma fecha', () => {
    const base = { fechaAsignacion: '2027-02-02', fechaLimite: '2027-02-10', ocupadas: [] };
    expect(
      validarCambioDeDias({ ...base, fechas: ['2027-02-05', '2027-02-06', '2027-02-05'] }).errores,
    ).toEqual(['Dos días quedan en la misma fecha (05/02)']);
    expect(validarCambioDeDias({ ...base, fechas: ['2027-02-12', '2027-02-11'] })).toEqual({
      errores: [],
      advertencias: ['Los días 11/02 y 12/02 pasan la fecha límite (10/02/2027)'],
    });
  });

  it('muestra el número de día dentro del plan', () => {
    expect(textoNumeroDia(2, 4)).toBe('2/4');
  });
});

describe('rango tentativo al reprogramar todos los días (REQ-161)', () => {
  const dia = (fecha: string, horaInicio = '08:00', horaFin = '17:00') => ({
    fecha,
    horaInicio,
    horaFin,
  });
  const rango = (inicio: string, fin: string) => ({ inicio, fin });
  const plan = [dia('2027-01-07'), dia('2027-01-08'), dia('2027-01-09')];

  it('se corre con los días', () => {
    expect(
      rangoAlReprogramar(rango('2027-01-07T08:00', '2027-01-09T17:00'), plan, [
        dia('2027-01-10'),
        dia('2027-01-11'),
        dia('2027-01-12'),
      ]),
    ).toEqual(rango('2027-01-10T08:00', '2027-01-12T17:00'));
  });

  it('también hacia atrás y pasando de mes', () => {
    expect(
      rangoAlReprogramar(rango('2027-01-07T08:00', '2027-01-09T17:00'), plan, [
        dia('2026-12-30'),
        dia('2026-12-31'),
        dia('2027-01-02'),
      ]),
    ).toEqual(rango('2026-12-30T08:00', '2027-01-02T17:00'));
  });

  it('conserva la holgura que tenía antes del primer día y después del último', () => {
    expect(
      rangoAlReprogramar(rango('2027-01-06T08:00', '2027-01-14T17:00'), plan, [
        dia('2027-01-10'),
        dia('2027-01-11'),
        dia('2027-01-15'),
      ]),
    ).toEqual(rango('2027-01-09T08:00', '2027-01-20T17:00'));
  });

  it('sigue el horario nuevo, los turnos y el que termina al día siguiente', () => {
    const actual = rango('2027-01-07T08:00', '2027-01-07T17:00');
    expect(
      rangoAlReprogramar(actual, [dia('2027-01-07')], [dia('2027-01-10', '13:00', '18:00')]),
    ).toEqual(rango('2027-01-10T13:00', '2027-01-10T18:00'));
    expect(
      rangoAlReprogramar(
        actual,
        [dia('2027-01-07')],
        [
          {
            ...dia('2027-01-10', '08:00', '02:00'),
            turnos: [
              { horaInicio: '22:00', horaFin: '02:00' },
              { horaInicio: '08:00', horaFin: '12:00' },
            ],
          },
        ],
      ),
    ).toEqual(rango('2027-01-10T08:00', '2027-01-11T02:00'));
  });

  it('con días ya trabajados solo se mueve el fin', () => {
    expect(
      rangoAlReprogramar(rango('2027-01-07T08:00', '2027-01-09T17:00'), plan, [
        plan[0]!,
        dia('2027-01-12'),
        dia('2027-01-13'),
      ]),
    ).toEqual(rango('2027-01-07T08:00', '2027-01-13T17:00'));
  });

  it('si el rango ya no cubría los días, va del primero al último', () => {
    // Quedó en enero 2–4 por reprogramaciones que no movieron el rango.
    expect(
      rangoAlReprogramar(rango('2027-01-02T08:00', '2027-01-04T17:00'), plan, [
        dia('2027-01-10'),
        dia('2027-01-11'),
        dia('2027-01-12'),
      ]),
    ).toEqual(rango('2027-01-10T08:00', '2027-01-12T17:00'));
  });

  it('no se calcula sin días o con un día sin horario', () => {
    const actual = rango('2027-01-07T08:00', '2027-01-09T17:00');
    expect(rangoAlReprogramar(actual, [], plan)).toBeNull();
    expect(
      rangoAlReprogramar(actual, plan, [{ fecha: '2027-01-10', horaInicio: null, horaFin: null }]),
    ).toBeNull();
  });
});
