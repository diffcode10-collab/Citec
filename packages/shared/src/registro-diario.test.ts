import { describe, expect, it } from 'vitest';
import {
  cobrablePorDefecto,
  costoTotalGasto,
  descripcionLineaGasto,
  horasEntreInstantes,
  type LineaParaIncorporar,
  planificarIncorporacion,
  planVacio,
  SECCION_GASTO,
} from './registro-diario';

// Valores ficticios.
const estimadaMo: LineaParaIncorporar = {
  id: 1,
  seccion: 'MANO_OBRA',
  origen: 'PREVALORIZADA',
  gastoDiaId: null,
  realizada: null,
};
const estimadaMov: LineaParaIncorporar = {
  id: 2,
  seccion: 'FACILIDAD',
  origen: 'SUGERIDA',
  gastoDiaId: null,
  realizada: null,
};
const partida: LineaParaIncorporar = {
  id: 3,
  seccion: 'ACTIVIDAD_SECUNDARIA',
  origen: 'PREVALORIZADA',
  gastoDiaId: null,
  realizada: null,
};
const ajusteMo: LineaParaIncorporar = {
  id: 4,
  seccion: 'MANO_OBRA',
  origen: 'AJUSTE',
  gastoDiaId: null,
  realizada: null,
};

describe('mapeo del gasto a la ficha', () => {
  it('cada tipo va a su sección', () => {
    expect(SECCION_GASTO).toEqual({
      HORAS_HOMBRE: 'MANO_OBRA',
      MOVILIZACION: 'FACILIDAD',
      REPUESTO: 'SUMINISTRO',
      GRUA: 'GRUA',
      OTRO: 'OTRO',
    });
  });

  it('horas-hombre y movilización se cobran; el repuesto según el material; grúa y otros no', () => {
    expect(cobrablePorDefecto('HORAS_HOMBRE')).toBe(true);
    expect(cobrablePorDefecto('MOVILIZACION')).toBe(true);
    expect(cobrablePorDefecto('REPUESTO', false)).toBe(false);
    expect(cobrablePorDefecto('REPUESTO', true)).toBe(true);
    expect(cobrablePorDefecto('GRUA')).toBe(false);
    expect(cobrablePorDefecto('OTRO')).toBe(false);
  });

  it('describe la línea con el número y la fecha del día', () => {
    expect(descripcionLineaGasto(2, '2026-11-21', ' Técnico — Persona ficticia ')).toBe(
      'Día 2 (21/11): Técnico — Persona ficticia',
    );
    expect(
      descripcionLineaGasto(1, new Date('2026-03-05T00:00:00.000Z'), 'x'.repeat(500)),
    ).toHaveLength(400);
  });

  it('el costo total es exacto (sin float)', () => {
    expect(costoTotalGasto('0.1', '0.2').toString()).toBe('0.02');
    expect(costoTotalGasto('7.5', '18.3333').toString()).toBe('137.5');
  });

  it('propone las horas ejecutadas desde el inicio y el cierre reales', () => {
    expect(
      horasEntreInstantes('2026-11-20T13:00:00.000Z', '2026-11-20T21:30:00.000Z')?.toString(),
    ).toBe('8.5');
    expect(horasEntreInstantes(null, '2026-11-20T21:30:00.000Z')).toBeNull();
    expect(horasEntreInstantes('2026-11-20T21:30:00.000Z', '2026-11-20T13:00:00.000Z')).toBeNull();
    expect(horasEntreInstantes('2026-11-20T00:00:00.000Z', '2026-11-22T00:00:00.000Z')).toBeNull();
  });
});

describe('planificarIncorporacion', () => {
  it('agrega lo que no está en ninguna versión y deja las estimadas de B.1 y B.2 no realizadas', () => {
    const plan = planificarIncorporacion(
      [estimadaMo, estimadaMov, partida, ajusteMo],
      [
        { id: 10, seccion: 'MANO_OBRA', anulado: false },
        { id: 11, seccion: 'FACILIDAD', anulado: false },
        { id: 12, seccion: 'SUMINISTRO', anulado: false },
      ],
      new Set(),
    );
    expect(plan.agregar).toEqual([10, 11, 12]);
    // El ajuste manual y la partida del contrato no se tocan.
    expect(plan.estimadasNoRealizadas).toEqual([1, 2]);
    expect(plan.anularLineas).toEqual([]);
  });

  it('un repuesto no reemplaza ninguna estimada', () => {
    const plan = planificarIncorporacion(
      [estimadaMo, estimadaMov],
      [{ id: 12, seccion: 'SUMINISTRO', anulado: false }],
      new Set(),
    );
    expect(plan.estimadasNoRealizadas).toEqual([]);
  });

  it('es idempotente: con lo aplicado no propone nada', () => {
    const lineas: LineaParaIncorporar[] = [
      { ...estimadaMo, realizada: false },
      { id: 20, seccion: 'MANO_OBRA', origen: 'REGISTRO_DIARIO', gastoDiaId: 10, realizada: null },
    ];
    const plan = planificarIncorporacion(
      lineas,
      [{ id: 10, seccion: 'MANO_OBRA', anulado: false }],
      new Set([10]),
    );
    expect(planVacio(plan)).toBe(true);
  });

  it('no agrega lo que ya está en otra versión ni vuelve a marcar estimadas corregidas', () => {
    const lineas: LineaParaIncorporar[] = [
      // El analista volvió a marcar la estimada como realizada.
      { ...estimadaMo, realizada: true },
      { id: 20, seccion: 'MANO_OBRA', origen: 'REGISTRO_DIARIO', gastoDiaId: 10, realizada: null },
    ];
    const plan = planificarIncorporacion(
      lineas,
      [
        { id: 10, seccion: 'MANO_OBRA', anulado: false },
        { id: 13, seccion: 'MANO_OBRA', anulado: false },
        { id: 14, seccion: 'MANO_OBRA', anulado: false },
      ],
      new Set([10, 14]),
    );
    expect(plan.agregar).toEqual([13]);
    expect(plan.estimadasNoRealizadas).toEqual([]);
  });

  it('un gasto anulado deja su línea no realizada y no se agrega', () => {
    const lineas: LineaParaIncorporar[] = [
      { id: 20, seccion: 'MANO_OBRA', origen: 'REGISTRO_DIARIO', gastoDiaId: 10, realizada: null },
      { id: 21, seccion: 'GRUA', origen: 'REGISTRO_DIARIO', gastoDiaId: 11, realizada: false },
    ];
    const plan = planificarIncorporacion(
      lineas,
      [
        { id: 10, seccion: 'MANO_OBRA', anulado: true },
        { id: 11, seccion: 'GRUA', anulado: true },
        { id: 12, seccion: 'OTRO', anulado: true },
      ],
      new Set([10, 11]),
    );
    expect(plan.anularLineas).toEqual([20]);
    expect(plan.agregar).toEqual([]);
  });
});
