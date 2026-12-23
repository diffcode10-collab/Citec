import { describe, expect, it } from 'vitest';
import { BASES, esCodigoBase } from './bases';
import { ESTADOS_SERVICIO } from './estados-servicio';

describe('bases', () => {
  it('tiene las tres bases operativas', () => {
    expect(BASES.map((base) => base.codigo)).toEqual(['CTN', 'CTL', 'CTS']);
  });

  it('reconoce solo códigos de base válidos', () => {
    expect(esCodigoBase('CTL')).toBe(true);
    expect(esCodigoBase('XXX')).toBe(false);
  });
});

describe('estados del servicio', () => {
  it('son seis y no incluyen «vencido»', () => {
    expect(ESTADOS_SERVICIO).toHaveLength(6);
    expect(ESTADOS_SERVICIO).not.toContain('VENCIDO');
  });
});
