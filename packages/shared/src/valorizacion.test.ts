import { describe, expect, it } from 'vitest';
import {
  bloqueDeSeccion,
  BLOQUES_FICHA,
  calcularDiferencias,
  calcularValorizacion,
  LineaEntrada,
  precioDesdeCosto,
  SECCIONES,
  superaTolerancia,
  motivoNoEliminarVersion,
} from './valorizacion';

// Valores ficticios, con la misma estructura que la ficha de control operativo.
const ficha: LineaEntrada[] = [
  // A. Suministros: precio = costo × 1.3
  { seccion: 'SUMINISTRO', cantidad: 2, costoUnitario: 100, precioUnitario: 130 },
  { seccion: 'SUMINISTRO', cantidad: 3, costoUnitario: 10, precioUnitario: 13 },
  // B.1 Mano de obra
  { seccion: 'MANO_OBRA', cantidad: 4, costoUnitario: 10, precioUnitario: 10 },
  { seccion: 'MANO_OBRA', cantidad: 4, costoUnitario: 5, precioUnitario: 5 },
  // B.2 Actividades (tarifa del contrato)
  { seccion: 'ACTIVIDAD_SECUNDARIA', cantidad: 1, costoUnitario: 0, precioUnitario: 50 },
  { seccion: 'ACTIVIDAD_SECUNDARIA', cantidad: 2, costoUnitario: 0, precioUnitario: 25.5 },
  // B.3 Grúa
  {
    seccion: 'GRUA',
    cantidad: 1,
    costoUnitario: 200,
    precioUnitario: 260,
    montoPropuesto: 240,
  },
];

describe('precioDesdeCosto', () => {
  it('multiplica el costo por el factor de rentabilidad', () => {
    expect(precioDesdeCosto('100', '1.3').toString()).toBe('130');
    expect(precioDesdeCosto('33.33', '1.3').toString()).toBe('43.329');
  });

  it('rechaza factores no positivos y costos negativos', () => {
    expect(() => precioDesdeCosto(10, 0)).toThrow(RangeError);
    expect(() => precioDesdeCosto(-1, 1.3)).toThrow(RangeError);
  });
});

describe('calcularValorizacion', () => {
  it('reproduce los totales de la ficha sin recargo', () => {
    const r = calcularValorizacion(ficha, { tipoCambio: '3.75' });

    expect(r.totalSuministrosUsd.toString()).toBe('299'); // 260 + 39
    expect(r.secciones.MANO_OBRA.ingresoUsd.toString()).toBe('60');
    expect(r.secciones.ACTIVIDAD_SECUNDARIA.ingresoUsd.toString()).toBe('101');
    expect(r.totalServicioUsd.toString()).toBe('421'); // 60 + 101 + 260
    expect(r.ingresoUsd.toString()).toBe('720');
    expect(r.costoUsd.toString()).toBe('490'); // 230 + 60 + 200
    expect(r.margenUsd.toString()).toBe('230');
    expect(r.igvUsd.toString()).toBe('129.6');
    expect(r.totalUsd.toString()).toBe('849.6');
    expect(r.totalPen.toString()).toBe('3186');
  });

  it('aplica el recargo horario solo sobre la mano de obra', () => {
    const r = calcularValorizacion(ficha, { tipoCambio: '3.75', recargoPorcentaje: 20 });

    expect(r.recargo.baseUsd.toString()).toBe('60');
    expect(r.recargo.montoUsd.toString()).toBe('12');
    expect(r.ingresoUsd.toString()).toBe('732');
    expect(r.costoUsd.toString()).toBe('490');
  });

  it('lo no cobrable suma al costo pero no al ingreso', () => {
    const r = calcularValorizacion(
      [
        { seccion: 'OTRO', cantidad: 1, costoUnitario: 80, precioUnitario: 104 },
        { seccion: 'OTRO', cantidad: 1, costoUnitario: 40, precioUnitario: 52, cobrable: false },
      ],
      { tipoCambio: 3.8 },
    );

    expect(r.ingresoUsd.toString()).toBe('104');
    expect(r.costoUsd.toString()).toBe('120');
    expect(r.margenUsd.toString()).toBe('-16');
  });

  it('convierte a dólares lo registrado en soles', () => {
    const r = calcularValorizacion(
      [
        {
          seccion: 'SUMINISTRO',
          cantidad: 2,
          costoUnitario: 38,
          precioUnitario: 76,
          moneda: 'PEN',
        },
      ],
      { tipoCambio: '3.8' },
    );

    expect(r.costoUsd.toString()).toBe('20');
    expect(r.ingresoUsd.toString()).toBe('40');
  });

  it('compara la grúa con el monto propuesto por el supervisor', () => {
    const r = calcularValorizacion(ficha, { tipoCambio: '3.75' });

    expect(r.lineas[6]?.rentabilidadPropuestaUsd?.toString()).toBe('40'); // 240 − 200
    expect(r.lineas[0]?.rentabilidadPropuestaUsd).toBeNull();
  });

  it('no arrastra errores de coma flotante', () => {
    const r = calcularValorizacion(
      [
        { seccion: 'ACTIVIDAD_SECUNDARIA', cantidad: 3, costoUnitario: 0, precioUnitario: '0.1' },
        { seccion: 'ACTIVIDAD_SECUNDARIA', cantidad: 1, costoUnitario: 0, precioUnitario: '0.2' },
      ],
      { tipoCambio: 3.7 },
    );

    expect(r.ingresoUsd.toString()).toBe('0.5');
  });

  it('una ficha vacía da cero y margen porcentual nulo', () => {
    const r = calcularValorizacion([], { tipoCambio: 3.7 });

    expect(r.totalUsd.toString()).toBe('0');
    expect(r.margenPorcentaje).toBeNull();
  });

  it('rechaza cantidades negativas y tipo de cambio inválido', () => {
    expect(() =>
      calcularValorizacion(
        [{ seccion: 'OTRO', cantidad: -1, costoUnitario: 1, precioUnitario: 1 }],
        { tipoCambio: 3.7 },
      ),
    ).toThrow(RangeError);
    expect(() => calcularValorizacion([], { tipoCambio: 0 })).toThrow(RangeError);
  });
});

describe('diferencias y tolerancia', () => {
  it('calcula Δ1, Δ2 y Δ3 y deja nulo lo que aún no existe', () => {
    const d = calcularDiferencias({ preliminar: '1000', final: '1080.50', presentado: '1080.50' });

    expect(d.d1?.toString()).toBe('80.5');
    expect(d.d2?.toString()).toBe('0');
    expect(d.d3).toBeNull();
  });

  it('marca cuando la variación supera la tolerancia', () => {
    expect(superaTolerancia(1000, 1100, 10)).toBe(false); // exactamente 10 %
    expect(superaTolerancia(1000, 1100.01, 10)).toBe(true);
    expect(superaTolerancia(1000, 890, 10)).toBe(true);
    expect(superaTolerancia(0, 0, 10)).toBe(false);
    expect(superaTolerancia(0, 5, 10)).toBe(true);
  });
});

describe('bloques de la ficha (REQ-135)', () => {
  it('cada sección se ve en un solo bloque', () => {
    expect(BLOQUES_FICHA.flatMap((b) => b.secciones).sort()).toEqual([...SECCIONES].sort());
    expect(SECCIONES.map((s) => bloqueDeSeccion(s).codigo)).toEqual([
      'A',
      'B.1',
      'B.3',
      'B.2',
      'B.3',
      'B.3',
    ]);
  });
});

describe('motivoNoEliminarVersion (REQ-142)', () => {
  const caso = {
    version: { estado: 'EN_ACTUALIZACION' },
    hayPosteriores: false,
    tieneRegistroDiario: false,
    tieneTrabajoCampo: false,
    servicio: {
      estado: 'EJECUTADO',
      inicioReal: '2026-12-01',
      anuladoEn: null,
      montoPresentado: null,
    },
  };
  const pendiente = { ...caso.servicio, estado: 'PENDIENTE', inicioReal: null };

  it('deja eliminar lo que sobra', () => {
    expect(motivoNoEliminarVersion(caso)).toBeNull();
    expect(motivoNoEliminarVersion({ ...caso, version: { estado: 'BORRADOR' } })).toBeNull();
    expect(
      motivoNoEliminarVersion({ ...caso, version: { estado: 'PRELIMINAR' }, servicio: pendiente }),
    ).toBeNull();
  });

  it('protege lo validado y lo que ya tiene trabajo detrás', () => {
    expect(motivoNoEliminarVersion({ ...caso, version: { estado: 'FINAL' } })).toMatch(/final/);
    expect(motivoNoEliminarVersion({ ...caso, version: { estado: 'POR_VALIDAR' } })).toMatch(
      /validación/,
    );
    expect(motivoNoEliminarVersion({ ...caso, tieneRegistroDiario: true })).toMatch(/gastos/);
    expect(motivoNoEliminarVersion({ ...caso, tieneTrabajoCampo: true })).toMatch(/app/);
    expect(
      motivoNoEliminarVersion({ ...caso, servicio: { ...caso.servicio, montoPresentado: '10' } }),
    ).toMatch(/presentado/);
  });

  it('protege la preliminar que otra regla necesita', () => {
    const preliminar = { ...caso, version: { estado: 'PRELIMINAR' } };
    expect(motivoNoEliminarVersion(preliminar)).toMatch(/R1/);
    expect(
      motivoNoEliminarVersion({
        ...preliminar,
        servicio: { ...pendiente, estado: 'PROGRAMADO' },
      }),
    ).toMatch(/programado/);
    expect(
      motivoNoEliminarVersion({ ...preliminar, hayPosteriores: true, servicio: pendiente }),
    ).toMatch(/posteriores/);
  });
});
