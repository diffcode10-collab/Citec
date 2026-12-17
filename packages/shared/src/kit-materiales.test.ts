import { describe, expect, it } from 'vitest';
import {
  agruparTanques,
  capacidadEnRango,
  type FilaKit,
  kitPorSumar,
  mismoRango,
  proponerKit,
  rangosSeCruzan,
  textoRangoCapacidad,
} from './kit-materiales';

const rango = (min: string | null, max: string | null) => ({
  capacidadMinGal: min,
  capacidadMaxGal: max,
});

// Kit ficticio de un mantenimiento: pintura por tanque (0.25 gal hasta 500 gal, 0.5 gal más
// arriba), un empaque en cualquier capacidad y un accesorio solo para tanques grandes.
const PINTURA = 1;
const EMPAQUE = 2;
const ACCESORIO = 3;
const kit: FilaKit[] = [
  { materialId: PINTURA, ...rango('0', '500'), cantidadPorTanque: '0.25', facturable: false },
  { materialId: PINTURA, ...rango('501', null), cantidadPorTanque: '0.5', facturable: false },
  { materialId: EMPAQUE, ...rango(null, null), cantidadPorTanque: '2', facturable: true },
  { materialId: ACCESORIO, ...rango('1001', null), cantidadPorTanque: '1', facturable: true },
];

describe('Rangos de capacidad del kit (REQ-063)', () => {
  it('son inclusivos y `null` es sin límite', () => {
    expect(capacidadEnRango('120', rango('0', '120'))).toBe(true);
    expect(capacidadEnRango('120.01', rango('0', '120'))).toBe(false);
    expect(capacidadEnRango('121', rango('121', '250'))).toBe(true);
    expect(capacidadEnRango('5000', rango('1001', null))).toBe(true);
    expect(capacidadEnRango('1', rango(null, '120'))).toBe(true);
    expect(capacidadEnRango('999999', rango(null, null))).toBe(true);
  });

  it('detecta cruces entre rangos', () => {
    expect(rangosSeCruzan(rango('0', '120'), rango('120', '250'))).toBe(true);
    expect(rangosSeCruzan(rango('0', '120'), rango('121', '250'))).toBe(false);
    expect(rangosSeCruzan(rango('121', '250'), rango('0', '120'))).toBe(false);
    expect(rangosSeCruzan(rango(null, null), rango('500', '500'))).toBe(true);
    expect(rangosSeCruzan(rango('1001', null), rango(null, '1000'))).toBe(false);
    expect(rangosSeCruzan(rango('1001', null), rango(null, '1001'))).toBe(true);
    expect(rangosSeCruzan(rango('251', '500'), rango('300', '400'))).toBe(true);
  });

  it('compara rangos por valor, sin importar los ceros decimales', () => {
    expect(mismoRango(rango('0', '120'), rango('0.00', '120.0'))).toBe(true);
    expect(mismoRango(rango(null, '120'), rango('0', '120'))).toBe(false);
    expect(mismoRango(rango(null, null), rango(null, null))).toBe(true);
  });

  it('describe el rango en texto', () => {
    expect(textoRangoCapacidad(rango('0', '120.00'))).toBe('0–120 gal');
    expect(textoRangoCapacidad(rango('1001', null))).toBe('desde 1001 gal');
    expect(textoRangoCapacidad(rango(null, '120'))).toBe('hasta 120 gal');
    expect(textoRangoCapacidad(rango(null, null))).toBe('Cualquier capacidad');
  });
});

describe('Propuesta del kit para los tanques del servicio (REQ-063)', () => {
  it('multiplica la cantidad por tanque por los tanques de cada rango y suma por material', () => {
    // Dos tanques de 500 gal y uno de 1000 gal.
    const propuesta = proponerKit(kit, agruparTanques(['500', '500.00', '1000']));
    expect(propuesta.map((p) => [p.materialId, p.facturable, p.cantidad.toString()])).toEqual([
      [PINTURA, false, '1'], // 0.25 × 2 + 0.5 × 1
      [EMPAQUE, true, '6'], // 2 × 3
    ]);
  });

  it('el accesorio solo entra con tanques de más de 1000 gal', () => {
    const propuesta = proponerKit(kit, agruparTanques(['3000']));
    expect(propuesta.map((p) => [p.materialId, p.cantidad.toString()])).toEqual([
      [PINTURA, '0.5'],
      [EMPAQUE, '2'],
      [ACCESORIO, '1'],
    ]);
  });

  it('separa un material que se factura en un rango y no en otro', () => {
    const filas: FilaKit[] = [
      { materialId: PINTURA, ...rango('0', '500'), cantidadPorTanque: '1', facturable: true },
      { materialId: PINTURA, ...rango('501', null), cantidadPorTanque: '1', facturable: false },
    ];
    const propuesta = proponerKit(filas, agruparTanques(['250', '1000']));
    expect(propuesta.map((p) => [p.facturable, p.cantidad.toString()])).toEqual([
      [true, '1'],
      [false, '1'],
    ]);
  });

  it('sin tanques registrados solo propone las filas sin límites de capacidad', () => {
    expect(agruparTanques([])).toEqual([{ capacidadGal: null, tanques: 1 }]);
    const propuesta = proponerKit(kit, agruparTanques([]));
    expect(propuesta.map((p) => [p.materialId, p.cantidad.toString()])).toEqual([[EMPAQUE, '2']]);
  });

  it('no propone nada si ningún rango aplica o el kit está vacío', () => {
    const soloGrandes = kit.filter((f) => f.materialId === ACCESORIO);
    expect(proponerKit(soloGrandes, agruparTanques(['120']))).toEqual([]);
    expect(proponerKit([], agruparTanques(['120']))).toEqual([]);
  });
});

describe('Kit que suma el requerimiento de materiales (REQ-063)', () => {
  const propuestas = [{ materialId: PINTURA }, { materialId: EMPAQUE }, { materialId: ACCESORIO }];

  it('suma el kit completo si la ficha no lo tiene ni se revisó', () => {
    expect(kitPorSumar(propuestas, new Set(), new Set())).toEqual(propuestas);
  });

  it('no repite lo que ya está en la ficha ni lo que el analista aceptó o descartó', () => {
    expect(kitPorSumar(propuestas, new Set([PINTURA]), new Set([ACCESORIO]))).toEqual([
      { materialId: EMPAQUE },
    ]);
  });
});
