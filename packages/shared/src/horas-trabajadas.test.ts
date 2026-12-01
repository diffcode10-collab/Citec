import { describe, expect, it } from 'vitest';
import { type DiaHoras, resumirHoras, type ServicioHoras } from './horas-trabajadas';

const MANTENIMIENTO = { id: 1, codigo: 'MANT', nombre: 'Mantenimiento ficticio' };
const PINTADO = { id: 2, codigo: 'PINT', nombre: 'Pintado ficticio' };

const dia = (datos: Partial<DiaHoras>): DiaHoras => ({
  estado: 'EJECUTADO',
  horasEstimadas: '8',
  horasEjecutadas: '8',
  ...datos,
});

const servicio = (datos: Partial<ServicioHoras>): ServicioHoras => ({
  estado: 'EJECUTADO',
  actividad: MANTENIMIENTO,
  dias: [],
  horasHombre: [],
  ...datos,
});

describe('resumirHoras (REQ-047)', () => {
  it('suma las ejecutadas de los días ejecutados y las estimadas del plan vigente', () => {
    const resumen = resumirHoras([
      servicio({
        estado: 'PROGRAMADO',
        dias: [
          dia({ horasEstimadas: '8', horasEjecutadas: '9.5' }),
          dia({ estado: 'EN_CURSO', horasEstimadas: '6', horasEjecutadas: null }),
          dia({ estado: 'PROGRAMADO', horasEstimadas: '4', horasEjecutadas: null }),
        ],
        horasHombre: ['9.5', '9.5'],
      }),
    ]);
    expect(resumen).toMatchObject({
      horasEjecutadas: '9.50',
      horasEstimadas: '18.00',
      horasHombre: '19.00',
      serviciosConHoras: 1,
    });
    // Plan sin terminar: suma a los totales, pero no entra al promedio.
    expect(resumen.porActividad).toEqual([
      expect.objectContaining({
        servicios: 1,
        comparables: 0,
        promedioEjecutadas: null,
        promedioEstimadas: null,
        desviacionPorcentaje: null,
      }),
    ]);
  });

  it('excluye los días reprogramados y anulados', () => {
    const resumen = resumirHoras([
      servicio({
        dias: [
          dia({ estado: 'REPROGRAMADO', horasEstimadas: '8', horasEjecutadas: null }),
          dia({ estado: 'ANULADO', horasEstimadas: '8', horasEjecutadas: '3' }),
          // Ejecutado pero con fecha de anulación: tampoco cuenta.
          dia({ anulado: true, horasEstimadas: '8', horasEjecutadas: '5' }),
          dia({ horasEstimadas: '8', horasEjecutadas: '10' }),
        ],
      }),
    ]);
    expect(resumen.horasEjecutadas).toBe('10.00');
    expect(resumen.horasEstimadas).toBe('8.00');
    expect(resumen.porActividad[0]).toMatchObject({
      comparables: 1,
      promedioEstimadas: '8.00',
      promedioEjecutadas: '10.00',
      desviacionPorcentaje: '25.00',
    });
  });

  it('promedia por servicio y por actividad principal, de más a menos horas', () => {
    const resumen = resumirHoras([
      servicio({ dias: [dia({ horasEstimadas: '8', horasEjecutadas: '6' })] }),
      servicio({
        dias: [
          dia({ horasEstimadas: '8', horasEjecutadas: '8' }),
          dia({ horasEstimadas: '8', horasEjecutadas: '8' }),
        ],
      }),
      servicio({
        actividad: PINTADO,
        dias: [
          dia({ horasEstimadas: '10', horasEjecutadas: '15' }),
          dia({ horasEstimadas: '10', horasEjecutadas: '15' }),
          dia({ horasEstimadas: '10', horasEjecutadas: '15' }),
        ],
      }),
    ]);
    expect(resumen.horasEjecutadas).toBe('67.00');
    expect(resumen.serviciosConHoras).toBe(3);
    expect(resumen.porActividad).toEqual([
      {
        actividad: PINTADO,
        servicios: 1,
        horasEjecutadas: '45.00',
        horasEstimadas: '30.00',
        horasHombre: '0.00',
        comparables: 1,
        promedioEstimadas: '30.00',
        promedioEjecutadas: '45.00',
        desviacionPorcentaje: '50.00',
      },
      {
        actividad: MANTENIMIENTO,
        servicios: 2,
        horasEjecutadas: '22.00',
        horasEstimadas: '24.00',
        horasHombre: '0.00',
        comparables: 2,
        promedioEstimadas: '12.00',
        promedioEjecutadas: '11.00',
        desviacionPorcentaje: '-8.33',
      },
    ]);
  });

  it('no promedia un servicio con días sin horas registradas (días migrados)', () => {
    const resumen = resumirHoras([
      servicio({ dias: [dia({ horasEstimadas: null, horasEjecutadas: '7' })] }),
      servicio({ dias: [dia({ horasEstimadas: '5', horasEjecutadas: null })] }),
    ]);
    expect(resumen.horasEjecutadas).toBe('7.00');
    expect(resumen.horasEstimadas).toBe('5.00');
    expect(resumen.porActividad[0]).toMatchObject({ servicios: 2, comparables: 0 });
  });

  it('los servicios sin días no suman ni aparecen; los cancelados no cuentan', () => {
    const resumen = resumirHoras([
      servicio({ estado: 'PENDIENTE', actividad: PINTADO }),
      servicio({
        estado: 'CANCELADO',
        dias: [dia({ horasEjecutadas: '99' })],
        horasHombre: ['99'],
      }),
    ]);
    expect(resumen).toEqual({
      horasEjecutadas: '0.00',
      horasEstimadas: '0.00',
      horasHombre: '0.00',
      serviciosConHoras: 0,
      porActividad: [],
    });
  });

  it('suma con aritmética decimal exacta', () => {
    const resumen = resumirHoras([
      servicio({
        dias: [
          dia({ horasEstimadas: '0.1', horasEjecutadas: '0.1' }),
          dia({ horasEstimadas: '0.2', horasEjecutadas: '0.2' }),
        ],
        horasHombre: ['0.1', '0.2'],
      }),
    ]);
    expect(resumen.horasEjecutadas).toBe('0.30');
    expect(resumen.horasHombre).toBe('0.30');
    expect(resumen.porActividad[0]?.desviacionPorcentaje).toBe('0.00');
  });
});
