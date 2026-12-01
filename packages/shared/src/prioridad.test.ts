import { describe, expect, it } from 'vitest';
import {
  compararPrioridad,
  esPrioridad,
  etiquetaPrioridad,
  PRIORIDADES,
  type Prioridad,
} from './prioridad';

describe('prioridad del servicio', () => {
  it('solo admite Baja, Media y Alta', () => {
    expect(PRIORIDADES).toEqual(['BAJA', 'MEDIA', 'ALTA']);
    expect(esPrioridad('ALTA')).toBe(true);
    expect(esPrioridad('alta')).toBe(false);
    expect(esPrioridad(1)).toBe(false);
    expect(esPrioridad(null)).toBe(false);
  });

  it('muestra la etiqueta en español o nada si no tiene prioridad', () => {
    expect(etiquetaPrioridad('BAJA')).toBe('Baja');
    expect(etiquetaPrioridad('MEDIA')).toBe('Media');
    expect(etiquetaPrioridad('ALTA')).toBe('Alta');
    expect(etiquetaPrioridad(null)).toBeNull();
  });

  it('ordena Alta primero y deja al final los que no tienen prioridad', () => {
    const lista: (Prioridad | null)[] = ['BAJA', null, 'ALTA', 'MEDIA', 'ALTA'];
    expect([...lista].sort(compararPrioridad)).toEqual(['ALTA', 'ALTA', 'MEDIA', 'BAJA', null]);
  });
});
