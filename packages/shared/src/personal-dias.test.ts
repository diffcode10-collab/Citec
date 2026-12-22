import { describe, expect, it } from 'vitest';
import {
  avisoOtraBase,
  choquesDeHorario,
  claveCuadrillaArmada,
  horariosSeCruzan,
  personalPorDia,
  textoHorario,
} from './personal-dias';

describe('Choque de horas (REQ-059)', () => {
  const h = (horaInicio: string | null, horaFin: string | null) => ({ horaInicio, horaFin });

  it('se cruzan si los horarios se superponen', () => {
    expect(horariosSeCruzan(h('08:00', '12:00'), h('11:00', '15:00'))).toBe(true);
    expect(horariosSeCruzan(h('08:00', '17:00'), h('10:00', '11:00'))).toBe(true);
    expect(horariosSeCruzan(h('10:00', '11:00'), h('08:00', '17:00'))).toBe(true);
  });

  it('terminar cuando empieza el otro no es cruce', () => {
    expect(horariosSeCruzan(h('08:00', '12:00'), h('12:00', '16:00'))).toBe(false);
    expect(horariosSeCruzan(h('14:00', '18:00'), h('08:00', '12:00'))).toBe(false);
  });

  it('sin horas en alguno de los dos días se toma el día completo', () => {
    expect(horariosSeCruzan(h(null, null), h('08:00', '09:00'))).toBe(true);
    expect(horariosSeCruzan(h('20:00', '21:00'), h('08:00', null))).toBe(true);
    expect(horariosSeCruzan(h(null, null), h(null, null))).toBe(true);
  });

  it('solo choca en la misma fecha', () => {
    const asignaciones = [
      { fecha: '2027-02-02', horaInicio: '08:00', horaFin: '12:00', acta: 'A' },
      { fecha: '2027-02-03', horaInicio: null, horaFin: null, acta: 'B' },
      { fecha: '2027-02-04', horaInicio: '13:00', horaFin: '17:00', acta: 'C' },
    ];
    const choques = choquesDeHorario(
      [
        { fecha: '2027-02-02', horaInicio: '10:00', horaFin: '15:00' },
        { fecha: '2027-02-03', horaInicio: '08:00', horaFin: '09:00' },
        { fecha: '2027-02-04', horaInicio: '08:00', horaFin: '12:00' },
        { fecha: '2027-02-05', horaInicio: '08:00', horaFin: '17:00' },
      ],
      asignaciones,
    );
    expect(choques.map((c) => [c.fecha, c.con.acta])).toEqual([
      ['2027-02-02', 'A'],
      ['2027-02-03', 'B'],
    ]);
  });

  it('texto del horario', () => {
    expect(textoHorario(h('08:00', '12:30'))).toBe('08:00–12:30');
    expect(textoHorario(h(null, null))).toBe('día completo');
  });
});

describe('Personal por día (REQ-059)', () => {
  const fechas = ['2027-02-02', '2027-02-04'];

  it('sin fechas, cada persona va todos los días del plan', () => {
    const { porFecha, errores } = personalPorDia(
      [
        { personaId: 1, esLider: true },
        { personaId: 2, esLider: false },
        { personaId: 3, esLider: false, fechas: ['2027-02-04'] },
      ],
      fechas,
    );
    expect(errores).toEqual([]);
    expect(porFecha['2027-02-02']!.map((i) => i.personaId)).toEqual([1, 2]);
    expect(porFecha['2027-02-04']!.map((i) => i.personaId)).toEqual([1, 2, 3]);
  });

  it('cada día necesita personal y exactamente un líder', () => {
    expect(personalPorDia([], fechas).errores).toEqual([
      'Elige el personal del 02/02',
      'Elige el personal del 04/02',
    ]);
    expect(personalPorDia([{ personaId: 1, esLider: false }], ['2027-02-02']).errores).toEqual([
      'Marca al líder de la cuadrilla del 02/02',
    ]);
    expect(
      personalPorDia(
        [
          { personaId: 1, esLider: true },
          { personaId: 2, esLider: true, fechas: ['2027-02-04'] },
        ],
        fechas,
      ).errores,
    ).toEqual(['El 04/02 solo puede haber un líder']);
  });

  it('no repite personas ni acepta fechas fuera del plan', () => {
    const { errores } = personalPorDia(
      [
        { personaId: 1, esLider: true },
        { personaId: 1, esLider: false },
        { personaId: 2, esLider: false, fechas: ['2027-02-09'] },
      ],
      fechas,
    );
    expect(errores).toEqual([
      'Una persona está repetida en el personal',
      'El día 09/02 no es parte del plan',
    ]);
  });
});

describe('Aviso de personal de otra base (REQ-059)', () => {
  it('nombra al supervisor de la base si lo hay', () => {
    expect(
      avisoOtraBase({ persona: 'Juan Pérez', base: 'Norte', supervisores: ['Ana Ruiz'] }),
    ).toBe('Juan Pérez es de la base Norte: coordina su traslado con el supervisor Ana Ruiz');
    expect(avisoOtraBase({ persona: 'Juan Pérez', base: 'Sur', supervisores: [] })).toBe(
      'Juan Pérez es de la base Sur: coordina su traslado con el supervisor de esa base',
    );
    expect(avisoOtraBase({ persona: 'Juan Pérez', base: 'Sur', supervisores: ['A', 'B'] })).toMatch(
      /con los supervisores A, B$/,
    );
  });
});

describe('Cuadrilla armada (REQ-087)', () => {
  it('el mismo personal es la misma cuadrilla, sin importar el orden', () => {
    expect(claveCuadrillaArmada([7, 3])).toBe(claveCuadrillaArmada([3, 7]));
    expect(claveCuadrillaArmada([3, 7, 7])).toBe('armada:3-7');
  });
  it('otro personal es otra cuadrilla', () => {
    expect(claveCuadrillaArmada([3])).not.toBe(claveCuadrillaArmada([3, 7]));
  });
});
