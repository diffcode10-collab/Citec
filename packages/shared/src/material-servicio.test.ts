import { describe, expect, it } from 'vitest';
import { textoMaterial } from './material-servicio';
import { repartirStock } from './stock-materiales';

describe('Material de un servicio programado (REQ-113)', () => {
  it('reparte el stock en orden y no lo cuenta dos veces', () => {
    const { demandas, saldo } = repartirStock('5', [
      { id: 'a', cantidad: '3' },
      { id: 'b', cantidad: '3' },
      { id: 'c', cantidad: '0.5' },
    ]);
    expect(demandas.map((d) => [d.id, d.falta.toString()])).toEqual([
      ['a', '0'],
      ['b', '1'],
      ['c', '0.5'],
    ]);
    expect(saldo.toString()).toBe('0');
  });

  it('un stock negativo cuenta como cero', () => {
    expect(repartirStock('-2', [{ cantidad: '1' }]).demandas[0]?.falta.toString()).toBe('1');
  });

  it('dice qué falta, cuánto y qué no se puede verificar', () => {
    expect(textoMaterial({ estado: 'COMPLETO', faltantes: [], porVerificar: [] })).toBe('Completo');
    expect(textoMaterial({ estado: 'SIN_LISTA', faltantes: [], porVerificar: [] })).toBe(
      'Sin lista',
    );
    expect(
      textoMaterial({
        estado: 'FALTA',
        faltantes: [{ descripcion: 'Válvula', unidad: 'und', falta: '2.5000' }],
        porVerificar: ['Manguera'],
      }),
    ).toBe('Falta material: Válvula (2.5 und). Por verificar: Manguera');
    expect(textoMaterial({ estado: 'COMPLETO', faltantes: [], porVerificar: ['Manguera'] })).toBe(
      'Completo. Por verificar: Manguera',
    );
  });
});
