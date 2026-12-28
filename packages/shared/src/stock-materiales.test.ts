import { describe, expect, it } from 'vitest';
import {
  calcularFaltante,
  conteoVigente,
  costoEnUsd,
  estadoEntrega,
  pedidoSugerido,
  stockBajoMinimo,
} from './stock-materiales';

const base = {
  requerido: '10',
  stock: '4',
  minimo: null,
  costo: '2.5',
  moneda: 'USD',
  tipoCambio: null,
} as const;

describe('stock de materiales por base (REQ-067)', () => {
  it('faltante = requerido − stock, valorizado en USD', () => {
    const r = calcularFaltante(base);
    expect(r.faltante.toString()).toBe('6');
    expect(r.saldo.toString()).toBe('-6');
    expect(r.valorFaltanteUsd?.toString()).toBe('15');
    expect(r.solicitar).toBe(true);
    expect(r.bajoMinimo).toBe(false);
  });

  it('sin faltante y sin mínimo no se solicita', () => {
    const r = calcularFaltante({ ...base, stock: '12.5' });
    expect(r.faltante.toString()).toBe('0');
    expect(r.saldo.toString()).toBe('2.5');
    expect(r.valorFaltanteUsd?.toString()).toBe('0');
    expect(r.solicitar).toBe(false);
  });

  it('se solicita si el saldo queda bajo el mínimo aunque alcance', () => {
    const r = calcularFaltante({ ...base, stock: '12', minimo: '5' });
    expect(r.faltante.toString()).toBe('0');
    expect(r.bajoMinimo).toBe(true);
    expect(r.solicitar).toBe(true);
    // Justo en el mínimo no está «bajo».
    expect(calcularFaltante({ ...base, stock: '15', minimo: '5' }).solicitar).toBe(false);
  });

  it('sin conteo el stock cuenta como cero', () => {
    const r = calcularFaltante({ ...base, stock: null });
    expect(r.faltante.toString()).toBe('10');
    expect(r.valorFaltanteUsd?.toString()).toBe('25');
  });

  it('convierte el costo en soles con el tipo de cambio y redondea a 2 decimales', () => {
    const r = calcularFaltante({ ...base, costo: '10', moneda: 'PEN', tipoCambio: '3.75' });
    // 6 × 10 / 3.75 = 16
    expect(r.valorFaltanteUsd?.toString()).toBe('16');
    const redondeo = calcularFaltante({ ...base, costo: '1', moneda: 'PEN', tipoCambio: '3.7' });
    // 6 / 3.7 = 1.6216… → 1.62
    expect(redondeo.valorFaltanteUsd?.toString()).toBe('1.62');
  });

  it('sin precio (o sin tipo de cambio para soles) el valor queda sin calcular', () => {
    expect(calcularFaltante({ ...base, costo: null, moneda: null }).valorFaltanteUsd).toBeNull();
    expect(
      calcularFaltante({ ...base, costo: '10', moneda: 'PEN', tipoCambio: null }).valorFaltanteUsd,
    ).toBeNull();
    // Sin faltante el valor es cero aunque no haya precio.
    expect(
      calcularFaltante({
        ...base,
        stock: '20',
        costo: null,
        moneda: null,
      }).valorFaltanteUsd?.toString(),
    ).toBe('0');
    expect(costoEnUsd('10', 'PEN', '0')).toBeNull();
  });

  it('bajo mínimo: stock menor que un mínimo mayor que cero', () => {
    expect(stockBajoMinimo('2', '5')).toBe(true);
    expect(stockBajoMinimo('5', '5')).toBe(false);
    expect(stockBajoMinimo(null, '1')).toBe(true);
    expect(stockBajoMinimo('0', '0')).toBe(false);
    expect(stockBajoMinimo('0', null)).toBe(false);
  });

  it('el conteo vigente es el último no anulado por fecha y, a igual fecha, el último registrado', () => {
    const conteos = [
      { id: 1, fechaConteo: '2026-12-01', anulado: false },
      { id: 4, fechaConteo: '2026-12-10', anulado: true },
      { id: 2, fechaConteo: '2026-12-05', anulado: false },
      { id: 3, fechaConteo: '2026-12-05', anulado: false },
    ];
    expect(conteoVigente(conteos)?.id).toBe(3);
    expect(
      conteoVigente([{ id: 9, fechaConteo: new Date('2026-12-01T00:00:00Z'), anulado: true }]),
    ).toBeNull();
    expect(conteoVigente([])).toBeNull();
  });
});

describe('Pedido sugerido y entregas (REQ-116)', () => {
  it('cubre lo requerido y repone el mínimo; un stock negativo cuenta como cero', () => {
    const pedir = (requerido: number, stock: number | null, minimo: number | null) =>
      pedidoSugerido({ requerido, stock, minimo }).toString();
    expect(pedir(6, 4, 3)).toBe('5');
    expect(pedir(0, 1, 5)).toBe('4');
    expect(pedir(2, 9, 3)).toBe('0');
    expect(pedir(2, null, null)).toBe('2');
    expect(pedir(2, -3, null)).toBe('2');
  });

  it('dice cómo va la entrega de un servicio', () => {
    expect(estadoEntrega([])).toBe('SIN_LISTA');
    expect(estadoEntrega([{ pendiente: '2', entregado: '0' }])).toBe('POR_ENTREGAR');
    expect(estadoEntrega([{ pendiente: '2', entregado: '1' }])).toBe('PARCIAL');
    expect(
      estadoEntrega([
        { pendiente: '0', entregado: '2' },
        { pendiente: '1', entregado: '0' },
      ]),
    ).toBe('PARCIAL');
    expect(estadoEntrega([{ pendiente: '0', entregado: '3' }])).toBe('ENTREGADO');
  });
});
