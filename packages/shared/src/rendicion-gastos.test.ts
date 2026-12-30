import { describe, expect, it } from 'vitest';
import { admiteGastosPrevistos, calcularRendicion, totalizarRendiciones } from './rendicion-gastos';

describe('Rendición de gastos (REQ-098)', () => {
  it('sin monto real, el gasto está pendiente de sustento', () => {
    const r = calcularRendicion({ montoDepositado: '100', montoReal: null, saldadoEn: null });
    expect(r).toEqual({ diferencia: null, saldo: null, aFavorDe: null, estado: 'SIN_SUSTENTO' });
  });

  it('si sobró del depósito, queda a favor de CITEC', () => {
    const r = calcularRendicion({ montoDepositado: '100', montoReal: '82.5', saldadoEn: null });
    expect(r.diferencia?.toFixed(2)).toBe('17.50');
    expect(r.saldo?.toFixed(2)).toBe('17.50');
    expect(r.aFavorDe).toBe('CITEC');
    expect(r.estado).toBe('POR_SALDAR');
  });

  it('si gastó más de lo depositado, queda a favor del trabajador', () => {
    const r = calcularRendicion({ montoDepositado: '100', montoReal: '130.2', saldadoEn: null });
    expect(r.diferencia?.toFixed(2)).toBe('-30.20');
    expect(r.saldo?.toFixed(2)).toBe('30.20');
    expect(r.aFavorDe).toBe('TRABAJADOR');
  });

  it('un reembolso sin depósito queda completo a favor del trabajador', () => {
    const r = calcularRendicion({ montoDepositado: null, montoReal: '45', saldadoEn: null });
    expect(r.saldo?.toFixed(2)).toBe('45.00');
    expect(r.aFavorDe).toBe('TRABAJADOR');
    expect(r.estado).toBe('POR_SALDAR');
  });

  it('sin diferencia o con fecha de saldo, está saldado', () => {
    expect(calcularRendicion({ montoDepositado: 50, montoReal: 50, saldadoEn: null }).estado).toBe(
      'SALDADO',
    );
    const saldado = calcularRendicion({
      montoDepositado: 100,
      montoReal: 80,
      saldadoEn: '2026-12-20',
    });
    expect(saldado.estado).toBe('SALDADO');
    expect(saldado.aFavorDe).toBe('CITEC');
  });

  it('no arrastra errores de coma flotante', () => {
    const r = calcularRendicion({ montoDepositado: '0.3', montoReal: '0.1', saldadoEn: null });
    expect(r.diferencia?.toFixed(2)).toBe('0.20');
  });

  it('totaliza lo depositado, lo gastado, lo por rendir y lo pendiente de cada lado', () => {
    const total = totalizarRendiciones([
      { montoEstimado: '100', montoDepositado: '100', montoReal: '80', saldadoEn: null },
      { montoEstimado: '50', montoDepositado: '50', montoReal: '70', saldadoEn: null },
      { montoEstimado: '30', montoDepositado: '30', montoReal: null, saldadoEn: null },
      { montoEstimado: '40', montoDepositado: '40', montoReal: '25', saldadoEn: '2026-12-01' },
      { montoEstimado: null, montoDepositado: null, montoReal: '12', saldadoEn: null },
    ]);
    expect(total.cantidad).toBe(5);
    expect(total.estimado.toFixed(2)).toBe('220.00');
    expect(total.depositado.toFixed(2)).toBe('220.00');
    expect(total.gastado.toFixed(2)).toBe('187.00');
    expect(total.porRendir.toFixed(2)).toBe('30.00');
    expect(total.aFavorDeCitec.toFixed(2)).toBe('20.00');
    expect(total.aFavorDelTrabajador.toFixed(2)).toBe('32.00');
  });
});

describe('admiteGastosPrevistos (REQ-140)', () => {
  const servicio = { estado: 'PENDIENTE', inicioReal: null, anuladoEn: null } as const;

  it('solo mientras el servicio no se inicia', () => {
    expect(admiteGastosPrevistos(servicio)).toBe(true);
    expect(admiteGastosPrevistos({ ...servicio, estado: 'PROGRAMADO' })).toBe(true);
    expect(
      admiteGastosPrevistos({ ...servicio, estado: 'PROGRAMADO', inicioReal: new Date() }),
    ).toBe(false);
    expect(admiteGastosPrevistos({ ...servicio, estado: 'EJECUTADO' })).toBe(false);
    expect(admiteGastosPrevistos({ ...servicio, estado: 'CANCELADO' })).toBe(false);
    expect(admiteGastosPrevistos({ ...servicio, anuladoEn: new Date() })).toBe(false);
  });
});
