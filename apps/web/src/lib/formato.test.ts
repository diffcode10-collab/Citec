import { describe, expect, it } from 'vitest';
import {
  formatearFechaHora,
  formatearCantidad,
  formatearDinero,
  formatearMonto,
  formatearTarifa,
  redondearDecimal,
} from './formato';
import { conSigno } from './valorizacion';

describe('Formato de montos (texto Decimal, sin float)', () => {
  it('redondea a 2 decimales, mitad hacia arriba, con separador de miles', () => {
    expect(formatearMonto('51.9308')).toBe('51.93');
    expect(formatearMonto('51.935')).toBe('51.94');
    expect(formatearMonto('0.005')).toBe('0.01');
    expect(formatearMonto('1234567.8')).toBe('1,234,567.80');
    expect(formatearMonto('999.995')).toBe('1,000.00');
    expect(formatearMonto('130')).toBe('130.00');
    expect(formatearMonto('-12.345')).toBe('-12.35');
    expect(formatearMonto('-0.001')).toBe('0.00');
    expect(formatearMonto(null)).toBe('—');
  });

  it('no pierde precisión con montos que en float se redondean mal', () => {
    // 1.005 en float es 1.00499999…; sobre el texto se redondea bien.
    expect(formatearMonto('1.005')).toBe('1.01');
    expect(formatearMonto('9999999999.9950')).toBe('10,000,000,000.00');
  });

  it('antepone la moneda', () => {
    expect(formatearDinero('51.9308', 'USD')).toBe('USD 51.93');
    expect(formatearDinero('', 'USD')).toBe('—');
  });

  it('las cantidades muestran hasta 4 decimales sin ceros sobrantes', () => {
    expect(formatearCantidad('2.5000')).toBe('2.5');
    expect(formatearCantidad('3')).toBe('3');
    expect(formatearCantidad('1200.0000')).toBe('1,200');
    expect(formatearCantidad('0.12345')).toBe('0.1235');
  });

  it('las tarifas muestran entre 2 y 4 decimales', () => {
    expect(formatearTarifa('10.5000', 'USD')).toBe('USD 10.50');
    expect(formatearTarifa('10.4567', 'USD')).toBe('USD 10.4567');
    expect(formatearTarifa('10.4560')).toBe('10.456');
    expect(formatearTarifa('1500')).toBe('1,500.00');
  });

  it('las diferencias llevan signo, 2 decimales y miles', () => {
    expect(conSigno('65')).toBe('+65.00');
    expect(conSigno('-3')).toBe('−3.00');
    expect(conSigno('1212.4999')).toBe('+1,212.50');
    expect(conSigno('0.0000')).toBe('0.00');
    expect(conSigno('-0.001')).toBe('0.00');
  });

  it('deja sin tocar lo que no es un decimal simple', () => {
    expect(redondearDecimal('1e-7', 2)).toBeNull();
    expect(formatearMonto('abc')).toBe('abc');
  });
});

describe('formatearFechaHora', () => {
  it('no deja que «p. m.» se parta en dos líneas', () => {
    expect(formatearFechaHora('2026-12-31T20:38:00.000-05:00')).toMatch(/\d:38\s[ap]\.\u00a0m\.$/);
  });
});
