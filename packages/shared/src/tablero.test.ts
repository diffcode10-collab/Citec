import { describe, expect, it } from 'vitest';
import {
  diferenciaFueraDeTolerancia,
  esMes,
  mesesHasta,
  rangoDeMes,
  resumirProduccion,
  type ServicioProduccion,
  sumarMeses,
  tendenciaMensual,
} from './tablero';

const servicio = (datos: Partial<ServicioProduccion>): ServicioProduccion => ({
  baseId: 1,
  estado: 'PENDIENTE',
  fechaAsignacion: '2026-11-10',
  montoPreliminar: null,
  montoPresentado: null,
  ...datos,
});

describe('meses del panel de inicio', () => {
  it('valida el formato AAAA-MM', () => {
    expect(esMes('2026-11')).toBe(true);
    expect(esMes('2026-13')).toBe(false);
    expect(esMes('2026-1')).toBe(false);
  });

  it('suma y resta meses cruzando el año', () => {
    expect(sumarMeses('2026-11', 2)).toBe('2027-01');
    expect(sumarMeses('2026-01', -1)).toBe('2025-12');
    expect(mesesHasta('2026-02', 4)).toEqual(['2025-11', '2025-12', '2026-01', '2026-02']);
  });

  it('da el rango [primer día, primer día del mes siguiente)', () => {
    expect(rangoDeMes('2026-12')).toEqual({ desde: '2026-12-01', hasta: '2027-01-01' });
  });
});

describe('resumirProduccion', () => {
  it('cuenta ejecutados y valorizados y suma los montos sin contar cancelados', () => {
    const resumen = resumirProduccion([
      servicio({ estado: 'EJECUTADO', montoPreliminar: '100.10', montoPresentado: '110.115' }),
      servicio({ estado: 'EJECUTADO', montoPreliminar: '200' }), // ejecutado, aún sin valorizar
      servicio({ estado: 'PROGRAMADO', montoPreliminar: '50' }), // no suma al prevalorizado
      servicio({ estado: 'CANCELADO', montoPreliminar: '999', montoPresentado: '999' }),
    ]);
    expect(resumen).toEqual({
      servicios: 3,
      ejecutados: 2,
      valorizados: 1,
      prevalorizadoUsd: '300.10',
      valorizadoUsd: '110.12',
      // Solo compara el servicio que tiene ambos montos: (110.115 − 100.10) / 100.10 = 10.004995 %.
      diferenciaPorcentaje: '10.00',
    });
  });

  it('sin servicios comparables la diferencia es null', () => {
    const resumen = resumirProduccion([servicio({ estado: 'EJECUTADO', montoPreliminar: '80' })]);
    expect(resumen.diferenciaPorcentaje).toBeNull();
    expect(resumen.valorizadoUsd).toBe('0.00');
  });

  it('la diferencia negativa conserva el signo', () => {
    const resumen = resumirProduccion([
      servicio({ estado: 'EJECUTADO', montoPreliminar: '200', montoPresentado: '190' }),
    ]);
    expect(resumen.diferenciaPorcentaje).toBe('-5.00');
  });
});

describe('tendenciaMensual', () => {
  it('agrupa por mes de asignación y devuelve ceros en los meses sin servicios', () => {
    const tendencia = tendenciaMensual(
      [
        servicio({ estado: 'EJECUTADO', fechaAsignacion: '2026-10-05', montoPreliminar: '10' }),
        servicio({
          estado: 'EJECUTADO',
          fechaAsignacion: '2026-11-20T00:00:00.000Z',
          montoPreliminar: '20',
          montoPresentado: '21',
        }),
        servicio({ estado: 'EJECUTADO', fechaAsignacion: '2026-06-01', montoPreliminar: '99' }),
      ],
      ['2026-09', '2026-10', '2026-11'],
    );
    expect(tendencia).toEqual([
      { mes: '2026-09', prevalorizadoUsd: '0.00', valorizadoUsd: '0.00' },
      { mes: '2026-10', prevalorizadoUsd: '10.00', valorizadoUsd: '0.00' },
      { mes: '2026-11', prevalorizadoUsd: '20.00', valorizadoUsd: '21.00' },
    ]);
  });
});

describe('diferenciaFueraDeTolerancia', () => {
  it('compara el valor absoluto con la tolerancia', () => {
    expect(diferenciaFueraDeTolerancia('-10.01', 10)).toBe(true);
    expect(diferenciaFueraDeTolerancia('10', 10)).toBe(false);
    expect(diferenciaFueraDeTolerancia(null, 10)).toBe(false);
  });
});
