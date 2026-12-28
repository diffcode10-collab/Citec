import { describe, expect, it } from 'vitest';
import { compararCotizaciones, evaluarGrua, type ReglaGrua } from './grua';

const regla = (r: Partial<ReglaGrua>): ReglaGrua => ({
  actividadId: null,
  tipoTanqueId: null,
  capacidadMinGal: null,
  capacidadMaxGal: null,
  ...r,
});
const TODOS = {
  certOperatividad: true,
  operadorCertificado: true,
  riggerCertificado: true,
  planIzaje: true,
  soat: true,
  poliza: true,
};

describe('necesidad de grúa (REQ-118)', () => {
  const servicio = { actividadId: 1, tanques: [{ tipoId: 5, capacidadGal: '1000' }] };

  it('se cumple con una regla de la actividad, el tipo o la capacidad', () => {
    expect(evaluarGrua(servicio, [])).toBe('SIN_REGLA');
    expect(evaluarGrua(servicio, [regla({ actividadId: 1 })])).toBe('SI');
    expect(evaluarGrua(servicio, [regla({ actividadId: 2 })])).toBe('NO');
    expect(evaluarGrua(servicio, [regla({ capacidadMinGal: 500 })])).toBe('SI');
    expect(evaluarGrua(servicio, [regla({ capacidadMinGal: 1001 })])).toBe('NO');
    expect(evaluarGrua(servicio, [regla({ capacidadMinGal: 500, tipoTanqueId: 6 })])).toBe('NO');
    expect(
      evaluarGrua(servicio, [
        regla({ actividadId: 2 }),
        regla({ actividadId: 1, tipoTanqueId: 5, capacidadMinGal: 500 }),
      ]),
    ).toBe('SI');
  });

  it('dice si falta el tanque o su tipo', () => {
    const porCapacidad = [regla({ actividadId: 1, capacidadMinGal: 500 })];
    expect(evaluarGrua({ actividadId: 1, tanques: [] }, porCapacidad)).toBe('FALTA_DATO');
    expect(evaluarGrua({ actividadId: 3, tanques: [] }, porCapacidad)).toBe('NO');
    expect(
      evaluarGrua({ actividadId: 1, tanques: [{ tipoId: null, capacidadGal: 1000 }] }, [
        regla({ tipoTanqueId: 5 }),
      ]),
    ).toBe('FALTA_DATO');
  });
});

describe('cuadro comparativo (REQ-118)', () => {
  // Valores ficticios.
  const barataSinPoliza = {
    ...TODOS,
    poliza: false,
    id: 1,
    moneda: 'USD' as const,
    precioHora: 50,
    horasMinimas: 4,
    movilizacion: 30,
  };
  const completa = {
    ...TODOS,
    id: 2,
    moneda: 'PEN' as const,
    precioHora: 200,
    horasMinimas: 8,
    movilizacion: 0,
  };

  it('cobra las horas mínimas y señala las de menor total', () => {
    const totales = compararCotizaciones([barataSinPoliza, completa], { horas: 6, tipoCambio: 4 });
    expect(totales).toMatchObject([
      { faltan: ['Póliza vigente'], masEconomica: true, masEconomicaCompleta: false },
      { faltan: [], masEconomica: false, masEconomicaCompleta: true },
    ]);
    // 50 × 6 + 30 y 200 × 8 (mínimo) = S/ 1600.
    expect(totales.map((t) => [t.total.toString(), t.totalUsd?.toString()])).toEqual([
      ['330', '330'],
      ['1600', '400'],
    ]);
  });

  it('sin tipo de cambio no dice cuál conviene; sin horas no hay total', () => {
    const totales = compararCotizaciones([barataSinPoliza, completa], {
      horas: 6,
      tipoCambio: null,
    });
    expect(totales.some((t) => t.masEconomica || t.masEconomicaCompleta)).toBe(false);
    expect(compararCotizaciones([completa], { horas: null, tipoCambio: 4 })).toEqual([]);
  });
});
