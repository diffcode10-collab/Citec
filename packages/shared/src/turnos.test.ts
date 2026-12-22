import { describe, expect, it } from 'vitest';
import { horariosSeCruzan, textoHorario } from './personal-dias';
import {
  erroresDeTurnos,
  leerTurnos,
  resumenTurnos,
  textoTurnos,
  turnosDe,
  validarPlan,
} from './programacion-dias';

const MANANA = { horaInicio: '08:00', horaFin: '12:00' };
const TARDE = { horaInicio: '14:00', horaFin: '18:00' };

describe('Turnos por día (REQ-080)', () => {
  it('sin lista de turnos el día tiene uno solo; con lista, quedan ordenados', () => {
    expect(turnosDe({ horaInicio: '08:00', horaFin: '17:00' })).toEqual([
      { horaInicio: '08:00', horaFin: '17:00' },
    ]);
    expect(turnosDe({ horaInicio: '08:00', horaFin: '18:00', turnos: [TARDE, MANANA] })).toEqual([
      MANANA,
      TARDE,
    ]);
    expect(turnosDe({ horaInicio: null, horaFin: null })).toEqual([]);
  });

  it('los turnos de un día no se cruzan, pero pueden ir seguidos', () => {
    expect(erroresDeTurnos([MANANA, TARDE])).toEqual([]);
    expect(erroresDeTurnos([MANANA, { horaInicio: '12:00', horaFin: '16:00' }])).toEqual([]);
    expect(erroresDeTurnos([MANANA, { horaInicio: '11:00', horaFin: '15:00' }])).toEqual([
      'los turnos se cruzan',
    ]);
    expect(erroresDeTurnos([{ horaInicio: '12:00', horaFin: '08:00' }])).toEqual([
      'la hora de fin debe ser posterior a la de inicio',
    ]);
    expect(erroresDeTurnos(Array.from({ length: 5 }, () => MANANA))).toEqual([
      'admite hasta 4 turnos',
    ]);
  });

  it('el resumen suma las horas de los turnos, sin el descanso', () => {
    expect(resumenTurnos([MANANA, TARDE])).toEqual({
      horaInicio: '08:00',
      horaFin: '18:00',
      horas: '8.00',
    });
    expect(resumenTurnos([])).toEqual({ horaInicio: null, horaFin: null, horas: null });
    expect(textoTurnos([MANANA, TARDE])).toBe('08:00–12:00 y 14:00–18:00');
    expect(textoTurnos([MANANA])).toBe('08:00–12:00');
  });

  it('lee los turnos guardados y descarta lo que no tiene la forma esperada', () => {
    expect(leerTurnos([MANANA, TARDE])).toEqual([MANANA, TARDE]);
    expect(leerTurnos(null)).toBeNull();
    expect(leerTurnos([{ horaInicio: '8', horaFin: '12:00' }])).toBeNull();
  });

  it('el plan valida los turnos de cada día', () => {
    const plan = (turnos: (typeof MANANA)[]) =>
      validarPlan({
        fechaAsignacion: '2027-02-02',
        fechaLimite: '2027-02-10',
        inicioTentativo: '2027-02-02T08:00',
        finTentativo: '2027-02-02T18:00',
        diasRequeridos: 1,
        dias: [{ fecha: '2027-02-02', horaInicio: '08:00', horaFin: '18:00', turnos }],
      }).errores;
    expect(plan([MANANA, TARDE])).toEqual([]);
    expect(plan([MANANA, { horaInicio: '10:00', horaFin: '13:00' }])).toEqual([
      'El día 02/02: los turnos se cruzan',
    ]);
  });

  it('el descanso entre turnos queda libre para otro servicio', () => {
    const partido = { horaInicio: '08:00', horaFin: '18:00', turnos: [MANANA, TARDE] };
    expect(horariosSeCruzan(partido, { horaInicio: '12:00', horaFin: '14:00' })).toBe(false);
    expect(horariosSeCruzan(partido, { horaInicio: '13:00', horaFin: '15:00' })).toBe(true);
    expect(textoHorario(partido)).toBe('08:00–12:00 y 14:00–18:00');
  });
});
