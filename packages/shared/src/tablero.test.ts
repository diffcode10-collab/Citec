import { describe, expect, it } from 'vitest';
import {
  diaEnLima,
  diferenciaFueraDeTolerancia,
  enTarjeta,
  esMes,
  esTarjetaPanel,
  mesesHasta,
  montoReferencia,
  rangoDeMes,
  resumirProduccion,
  resumirTarjetas,
  type ServicioProduccion,
  type ServicioTarjeta,
  sumarMeses,
  tendenciaMensual,
} from './tablero';

const servicio = (datos: Partial<ServicioProduccion>): ServicioProduccion => ({
  baseId: 1,
  estado: 'PENDIENTE',
  fechaAsignacion: '2026-11-10',
  importado: true,
  montoPreliminar: null,
  montoFinal: null,
  ...datos,
});

const HOY = '2026-12-01';
const contexto = { hoy: HOY, mes: null };

const enCurso = (datos: Partial<ServicioTarjeta>): ServicioTarjeta => ({
  estado: 'PENDIENTE',
  fechaAsignacion: '2026-11-10',
  fechaProgramada: null,
  fechaLimite: '2026-12-20',
  culminadoEn: null,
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

  it('el día de Lima de un instante va 5 horas detrás de UTC', () => {
    expect(diaEnLima('2026-12-02T04:59:00.000Z')).toBe('2026-12-01');
    expect(diaEnLima(new Date('2026-12-02T05:00:00.000Z'))).toBe('2026-12-02');
  });
});

describe('tarjetas del día (REQ-043)', () => {
  it('reconoce los códigos de tarjeta', () => {
    expect(esTarjetaPanel('VENCEN_HOY')).toBe(true);
    expect(esTarjetaPanel('SERVICIOS_HOY')).toBe(false);
  });

  it('Pendientes: estado pendiente y, si hay mes, asignados en ese mes', () => {
    const pendiente = enCurso({ fechaAsignacion: '2026-11-10' });
    expect(enTarjeta('PENDIENTES', pendiente, contexto)).toBe(true);
    expect(enTarjeta('PENDIENTES', pendiente, { hoy: HOY, mes: '2026-11' })).toBe(true);
    expect(enTarjeta('PENDIENTES', pendiente, { hoy: HOY, mes: '2026-12' })).toBe(false);
    expect(enTarjeta('PENDIENTES', enCurso({ estado: 'PROGRAMADO' }), contexto)).toBe(false);
  });

  it('Programados para hoy: programados o reprogramados para hoy, aún sin ejecutar', () => {
    expect(
      enTarjeta(
        'PROGRAMADOS_HOY',
        enCurso({ estado: 'PROGRAMADO', fechaProgramada: HOY }),
        contexto,
      ),
    ).toBe(true);
    expect(
      enTarjeta(
        'PROGRAMADOS_HOY',
        enCurso({ estado: 'REPROGRAMADO', fechaProgramada: new Date(`${HOY}T00:00:00.000Z`) }),
        contexto,
      ),
    ).toBe(true);
    expect(
      enTarjeta(
        'PROGRAMADOS_HOY',
        enCurso({ estado: 'EJECUTADO', fechaProgramada: HOY }),
        contexto,
      ),
    ).toBe(false);
    expect(
      enTarjeta(
        'PROGRAMADOS_HOY',
        enCurso({ estado: 'PROGRAMADO', fechaProgramada: '2026-12-02' }),
        contexto,
      ),
    ).toBe(false);
  });

  it('Programados para hoy (REQ-057): cuenta el día del servicio que toca hoy, aunque no sea el primero', () => {
    // Servicio de varios días: el primero pendiente fue ayer (no se ejecutó) y otro es hoy.
    const varios = enCurso({
      estado: 'PROGRAMADO',
      fechaProgramada: '2026-11-30',
      diasPendientes: ['2026-11-30', HOY, '2026-12-04'],
    });
    expect(enTarjeta('PROGRAMADOS_HOY', varios, contexto)).toBe(true);
    // Con la lista de días, manda la lista y no la fecha programada del resumen.
    const sinDiaHoy = enCurso({
      estado: 'REPROGRAMADO',
      fechaProgramada: HOY,
      diasPendientes: [new Date('2026-12-05T00:00:00.000Z')],
    });
    expect(enTarjeta('PROGRAMADOS_HOY', sinDiaHoy, contexto)).toBe(false);
  });

  it('Vencen hoy y Vencido acumulado: solo abiertos con fecha límite; sin ella no cuentan', () => {
    const venceHoy = enCurso({ estado: 'OBSERVADO', fechaLimite: HOY });
    const vencido = enCurso({ estado: 'PROGRAMADO', fechaLimite: '2026-10-01' });
    const sinFecha = enCurso({ fechaLimite: null });
    const ejecutadoVencido = enCurso({ estado: 'EJECUTADO', fechaLimite: '2026-10-01' });

    expect(enTarjeta('VENCEN_HOY', venceHoy, contexto)).toBe(true);
    expect(enTarjeta('VENCIDOS', venceHoy, contexto)).toBe(false);
    expect(enTarjeta('VENCIDOS', vencido, contexto)).toBe(true);
    expect(enTarjeta('VENCEN_HOY', vencido, contexto)).toBe(false);
    expect(enTarjeta('VENCIDOS', sinFecha, contexto)).toBe(false);
    expect(enTarjeta('VENCEN_HOY', sinFecha, contexto)).toBe(false);
    expect(enTarjeta('VENCIDOS', ejecutadoVencido, contexto)).toBe(false);
    // El vencido acumulado no depende del mes elegido.
    expect(enTarjeta('VENCIDOS', vencido, { hoy: HOY, mes: '2026-12' })).toBe(true);
  });

  it('Ejecutados hoy: culminados hoy según la hora de Lima', () => {
    const tarde = enCurso({ estado: 'EJECUTADO', culminadoEn: '2026-12-02T03:00:00.000Z' });
    const ayer = enCurso({ estado: 'EJECUTADO', culminadoEn: '2026-12-01T04:00:00.000Z' });
    expect(enTarjeta('EJECUTADOS_HOY', tarde, contexto)).toBe(true); // 22:00 del 01/12 en Lima
    expect(enTarjeta('EJECUTADOS_HOY', ayer, contexto)).toBe(false); // 23:00 del 30/11 en Lima
  });

  it('resume las cinco tarjetas y los abiertos sin fecha límite', () => {
    const resumen = resumirTarjetas(
      [
        enCurso({}),
        enCurso({ fechaLimite: null }),
        enCurso({ estado: 'PROGRAMADO', fechaProgramada: HOY, fechaLimite: HOY }),
        enCurso({ estado: 'REPROGRAMADO', fechaLimite: '2026-11-30' }),
        enCurso({ estado: 'EJECUTADO', culminadoEn: '2026-12-01T15:00:00.000Z' }),
        enCurso({ estado: 'CANCELADO', fechaLimite: '2026-11-30' }),
      ],
      contexto,
    );
    expect(resumen).toEqual({
      tarjetas: {
        PENDIENTES: 2,
        PROGRAMADOS_HOY: 1,
        VENCEN_HOY: 1,
        VENCIDOS: 1,
        EJECUTADOS_HOY: 1,
      },
      abiertosSinFechaLimite: 1,
    });
  });
});

describe('resumirProduccion (REQ-044 y REQ-045)', () => {
  it('cuenta y suma actas cargadas, prevalorizado, ejecutado y valorizado sin cancelados', () => {
    const resumen = resumirProduccion([
      // Importado, prevalorizado, ejecutado y con valorización FINAL.
      servicio({ estado: 'EJECUTADO', montoPreliminar: '100.10', montoFinal: '110.115' }),
      // Importado, ejecutado, aún sin FINAL: su monto de referencia es el preliminar.
      servicio({ estado: 'EJECUTADO', montoPreliminar: '200' }),
      // Importado, prevalorizado, aún sin ejecutar.
      servicio({ estado: 'PROGRAMADO', montoPreliminar: '50' }),
      // Importado, sin prevalorizar.
      servicio({ estado: 'PENDIENTE' }),
      // Registrado a mano (sin lote): no es un acta cargada, pero sí cuenta en lo demás.
      servicio({ estado: 'EJECUTADO', importado: false, montoPreliminar: '10', montoFinal: '9' }),
      servicio({ estado: 'CANCELADO', montoPreliminar: '999', montoFinal: '999' }),
    ]);
    expect(resumen).toEqual({
      actasCargadas: { cantidad: 4, montoUsd: '360.12' }, // 110.115 + 200 + 50 + 0
      prevalorizado: { cantidad: 4, montoUsd: '360.10' }, // 100.10 + 200 + 50 + 10
      ejecutado: { cantidad: 3, montoUsd: '319.12' }, // 110.115 + 200 + 9
      valorizado: { cantidad: 2, montoUsd: '119.12' }, // 110.115 + 9
      // (110.115 + 9 − 100.10 − 10) / 110.10 = 8.1880 %
      diferenciaPorcentaje: '8.19',
    });
  });

  it('el monto de referencia es el final; si no hay, el preliminar; si no, cero', () => {
    expect(montoReferencia({ montoPreliminar: '10', montoFinal: '12' }).toFixed(2)).toBe('12.00');
    expect(montoReferencia({ montoPreliminar: '10', montoFinal: null }).toFixed(2)).toBe('10.00');
    expect(montoReferencia({ montoPreliminar: null, montoFinal: null }).toFixed(2)).toBe('0.00');
  });

  it('sin servicios comparables la diferencia es null', () => {
    const resumen = resumirProduccion([servicio({ estado: 'EJECUTADO', montoPreliminar: '80' })]);
    expect(resumen.diferenciaPorcentaje).toBeNull();
    expect(resumen.valorizado).toEqual({ cantidad: 0, montoUsd: '0.00' });
  });

  it('la diferencia negativa conserva el signo', () => {
    const resumen = resumirProduccion([
      servicio({ estado: 'EJECUTADO', montoPreliminar: '200', montoFinal: '190' }),
    ]);
    expect(resumen.diferenciaPorcentaje).toBe('-5.00');
  });
});

describe('tendenciaMensual (REQ-046)', () => {
  it('agrupa por mes de asignación y devuelve ceros en los meses sin servicios', () => {
    const tendencia = tendenciaMensual(
      [
        servicio({ estado: 'PROGRAMADO', fechaAsignacion: '2026-10-05', montoPreliminar: '10' }),
        servicio({
          estado: 'EJECUTADO',
          fechaAsignacion: '2026-11-20T00:00:00.000Z',
          montoPreliminar: '20',
          montoFinal: '21',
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
