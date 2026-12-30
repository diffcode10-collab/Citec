import { describe, expect, it } from 'vitest';
import { evaluarRiesgoReprogramacion } from './riesgo-reprogramacion';

const lluvia = { motivo: { id: 1, nombre: 'Lluvia' } };
const acceso = { motivo: { id: 2, nombre: 'Sin acceso' } };
const sinMotivo = { motivo: null };

describe('Riesgo de reprogramación (REQ-114)', () => {
  it('no marca con menos reprogramaciones que el umbral y motivos distintos', () => {
    expect(evaluarRiesgoReprogramacion([])).toBeNull();
    expect(evaluarRiesgoReprogramacion([lluvia])).toBeNull();
    expect(evaluarRiesgoReprogramacion([lluvia, acceso], 3)).toBeNull();
  });

  it('marca al llegar al umbral y dice cuántas son', () => {
    expect(evaluarRiesgoReprogramacion([lluvia, acceso])).toEqual({
      reprogramaciones: 2,
      causas: ['La instalación tiene 2 reprogramaciones'],
    });
  });

  it('un motivo repetido marca aunque no se llegue al umbral', () => {
    expect(evaluarRiesgoReprogramacion([lluvia, lluvia], 5)?.causas).toEqual([
      'Motivo repetido 2 veces: Lluvia',
    ]);
  });

  it('las que no tienen motivo no cuentan como motivo repetido', () => {
    expect(evaluarRiesgoReprogramacion([sinMotivo, sinMotivo], 5)).toBeNull();
  });

  it('con el umbral en 0 queda desactivada', () => {
    expect(evaluarRiesgoReprogramacion([lluvia, lluvia, lluvia], 0)).toBeNull();
  });
});
