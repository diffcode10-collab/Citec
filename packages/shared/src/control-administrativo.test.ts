import { describe, expect, it } from 'vitest';
import {
  detraccionSugerida,
  detraccionVigente,
  estadoFacturacion,
  estadoPago,
  estadoServicioAdministrativo,
  montoConIgv,
  nombreMesDe,
  periodoDe,
  servicioVencido,
  statusHes,
  statusOrdenCompra,
  totalSinDetraccion,
} from './control-administrativo';

describe('Control administrativo (REQ-097)', () => {
  it('calcula el monto con IGV a dos decimales', () => {
    expect(montoConIgv('1000', 18).toFixed(2)).toBe('1180.00');
    expect(montoConIgv('328.4', '18').toFixed(2)).toBe('387.51');
    expect(montoConIgv('0.005', 18).toFixed(2)).toBe('0.01');
  });

  it('sugiere la detracción redondeada al entero', () => {
    expect(detraccionSugerida('1180', 12).toString()).toBe('142');
    expect(detraccionSugerida('387.51', 12).toString()).toBe('47');
    expect(detraccionSugerida('100', 0).toString()).toBe('0');
  });

  it('rige el monto escrito por el analista; si no aplica, nada', () => {
    expect(detraccionVigente({ estado: null, monto: null, sugerida: 142 }).toString()).toBe('142');
    expect(detraccionVigente({ estado: 'PAGADO', monto: '140', sugerida: 142 }).toString()).toBe(
      '140',
    );
    expect(detraccionVigente({ estado: 'NO_APLICA', monto: '140', sugerida: 142 }).toString()).toBe(
      '0',
    );
  });

  it('resta la detracción del monto con IGV', () => {
    expect(totalSinDetraccion('1180', 142).toFixed(2)).toBe('1038.00');
    expect(totalSinDetraccion('387.51', 0).toFixed(2)).toBe('387.51');
  });

  it('deduce facturación y pago de sus datos', () => {
    expect(estadoFacturacion(null)).toBe('PENDIENTE');
    expect(estadoFacturacion('  ')).toBe('PENDIENTE');
    expect(estadoFacturacion('E001-72')).toBe('FACTURADO');
    expect(estadoPago(null)).toBe('PENDIENTE');
    expect(estadoPago('2026-12-01')).toBe('PAGADO');
  });

  it('deduce el status de la orden de compra y de la HES', () => {
    expect(statusOrdenCompra({ solped: null, ordenCompra: null })).toBe('NO');
    expect(statusOrdenCompra({ solped: '100', ordenCompra: null })).toBe('SOLICITADO');
    expect(statusOrdenCompra({ solped: '100', ordenCompra: '450' })).toBe('SI');
    expect(statusHes(null)).toBe('NO');
    expect(statusHes('81')).toBe('SI');
  });

  it('marca vencido lo culminado tarde o lo pendiente con límite pasado', () => {
    const hoy = '2026-12-23';
    expect(servicioVencido({ fechaLimite: null, fechaCulminacion: null, hoy })).toBe(false);
    expect(servicioVencido({ fechaLimite: '2026-12-20', fechaCulminacion: null, hoy })).toBe(true);
    expect(servicioVencido({ fechaLimite: '2026-12-23', fechaCulminacion: null, hoy })).toBe(false);
    expect(
      servicioVencido({ fechaLimite: '2026-12-20', fechaCulminacion: '2026-12-19', hoy }),
    ).toBe(false);
    expect(
      servicioVencido({ fechaLimite: '2026-12-20', fechaCulminacion: '2026-12-21', hoy }),
    ).toBe(true);
  });

  it('nombra el mes y el periodo', () => {
    expect(nombreMesDe('2026-09-15')).toBe('Setiembre');
    expect(nombreMesDe(null)).toBe('');
    expect(periodoDe('2026-09-15')).toBe('2026/09');
    expect(periodoDe(undefined)).toBe('');
  });

  it('agrupa los estados previos a la ejecución como asignado', () => {
    expect(estadoServicioAdministrativo('PENDIENTE')).toBe('ASIGNADO');
    expect(estadoServicioAdministrativo('REPROGRAMADO')).toBe('ASIGNADO');
    expect(estadoServicioAdministrativo('EJECUTADO')).toBe('EJECUTADO');
    expect(estadoServicioAdministrativo('CANCELADO')).toBe('CANCELADO');
  });
});
