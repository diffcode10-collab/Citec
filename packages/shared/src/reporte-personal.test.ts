import { describe, expect, it } from 'vitest';
import {
  corteDeOcupacion,
  type DiaAsignado,
  diasLaborablesDe,
  horasPorActividad,
  type PeriodoPersonal,
  resumirPersona,
} from './reporte-personal';

// Semana ficticia: lunes 07/12/2026 a domingo 13/12/2026.
const SEMANA: PeriodoPersonal = {
  desde: '2026-12-07',
  hasta: '2026-12-13',
  hoy: '2026-12-10',
  jornada: '8',
  diasLaborables: 6,
  ocupacionMinima: '50',
};

const dia = (fecha: string, cambios: Partial<DiaAsignado> = {}): DiaAsignado => ({
  fecha,
  servicioId: 1,
  instalacion: '000001',
  actividad: 'Mantenimiento',
  estado: 'PROGRAMADO',
  horasEstimadas: '8',
  horasEjecutadas: null,
  horasHombre: null,
  ...cambios,
});

describe('Reporte de personal (REQ-152)', () => {
  it('suma lo ejecutado y lo que falta, y lo compara con la jornada', () => {
    const resumen = resumirPersona(
      [
        dia('2026-12-07', { estado: 'EJECUTADO', horasEjecutadas: '6.5' }),
        // Con horas-hombre propias, valen esas y no las del día.
        dia('2026-12-08', { estado: 'EJECUTADO', horasEjecutadas: '9', horasHombre: '7.5' }),
        // Dos servicios el mismo día: un solo día de calendario.
        dia('2026-12-11', { servicioId: 2, instalacion: '000002', horasEstimadas: '4' }),
        dia('2026-12-11', { servicioId: 3, instalacion: '000003', horasEstimadas: '6' }),
      ],
      SEMANA,
    );
    expect(resumen).toEqual({
      servicios: 3,
      serviciosEjecutados: 1,
      instalaciones: 3,
      diasAsignados: 3,
      diasEjecutados: 2,
      horasProgramadas: '26.00',
      horasEjecutadas: '14.00',
      ocupacion: '50.00', // (6.5 + 7.5 + 4 + 6) ÷ (6 días × 8 h)
      nivel: 'NORMAL',
    });
  });

  it('señala a quien tiene poco, nada o más de su jornada', () => {
    const nivel = (dias: DiaAsignado[]) => resumirPersona(dias, SEMANA).nivel;
    expect(nivel([])).toBe('SIN_ASIGNACION');
    expect(nivel([dia('2026-12-07')])).toBe('POCA');
    const largos = ['07', '08', '09', '10', '11'].map((d) =>
      dia(`2026-12-${d}`, { horasEstimadas: '10' }),
    );
    expect(nivel(largos)).toBe('EXCEDIDA');
  });

  it('un período que pasa de esta semana se mide hasta el domingo', () => {
    const mes = { ...SEMANA, desde: '2026-12-01', hasta: '2026-12-31' };
    expect(corteDeOcupacion(mes)).toBe('2026-12-13');
    expect(diasLaborablesDe(mes)).toBe(11);
    // Lo que falta después del corte se lista, pero no cuenta en la ocupación.
    const resumen = resumirPersona([dia('2026-12-07'), dia('2026-12-21')], mes);
    expect(resumen).toMatchObject({ diasAsignados: 2, ocupacion: '9.09', nivel: 'POCA' });
    // Un período pasado o una semana futura se miden completos.
    expect(corteDeOcupacion({ ...mes, hoy: '2027-01-15' })).toBe('2026-12-31');
    expect(corteDeOcupacion({ ...SEMANA, hoy: '2026-12-01' })).toBe('2026-12-13');
  });

  it('un domingo solo no tiene ocupación', () => {
    const domingo = { ...SEMANA, desde: '2026-12-13' };
    expect(resumirPersona([dia('2026-12-13')], domingo)).toMatchObject({
      diasAsignados: 1,
      ocupacion: null,
      nivel: null,
    });
  });

  it('las horas-hombre por actividad suman a cada persona', () => {
    const ejecutado = (horas: string, actividad = 'Mantenimiento') =>
      dia('2026-12-07', { estado: 'EJECUTADO', horasEjecutadas: horas, actividad });
    const filas = horasPorActividad([
      { id: 1, dias: [ejecutado('8'), dia('2026-12-09', { actividad: 'Pintado' })] },
      { id: 2, dias: [ejecutado('8')] },
    ]);
    expect(filas).toEqual([
      {
        actividad: 'Mantenimiento',
        personas: 2,
        servicios: 1,
        horasProgramadas: '16.00',
        horasEjecutadas: '16.00',
      },
      {
        actividad: 'Pintado',
        personas: 1,
        servicios: 1,
        horasProgramadas: '8.00',
        horasEjecutadas: '0.00',
      },
    ]);
  });
});
