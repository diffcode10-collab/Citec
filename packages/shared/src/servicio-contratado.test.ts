import { describe, expect, it } from 'vitest';
import { lineaPideGrua, margenLinea, mencionaGrua } from './servicio-contratado';
import { calcularValorizacion } from './valorizacion';

describe('Servicios contratados en B.3 (REQ-147)', () => {
  it('reconoce la grúa con y sin tilde, pero no dentro de otra palabra', () => {
    expect(mencionaGrua('Alquiler de GRÚA telescópica')).toBe(true);
    expect(mencionaGrua('gruas de 20 t')).toBe(true);
    expect(mencionaGrua('Agrupar accesorios')).toBe(false);
  });

  it('pide grúa la partida o la facilidad, no el material ni el operario', () => {
    const linea = { descripcion: 'Servicio de grúa', realizada: null };
    expect(lineaPideGrua({ ...linea, seccion: 'ACTIVIDAD_SECUNDARIA' })).toBe(true);
    expect(lineaPideGrua({ ...linea, seccion: 'OTRO' })).toBe(true);
    expect(lineaPideGrua({ ...linea, seccion: 'MANO_OBRA' })).toBe(false);
    expect(lineaPideGrua({ ...linea, seccion: 'SUMINISTRO' })).toBe(false);
    expect(lineaPideGrua({ ...linea, seccion: 'OTRO', realizada: false })).toBe(false);
    expect(lineaPideGrua({ seccion: 'GRUA', descripcion: 'Izaje', tipoContratacion: 'GRUA' })).toBe(
      true,
    );
  });

  it('calcula el margen con costo en soles y precio en dólares', () => {
    const { lineas } = calcularValorizacion(
      [
        {
          seccion: 'GRUA',
          cantidad: 1,
          costoUnitario: 1500,
          monedaCosto: 'PEN',
          precioUnitario: 500,
          moneda: 'USD',
        },
      ],
      { tipoCambio: '3.75' },
    );
    expect(lineas[0]!.costoUsd.toString()).toBe('400');
    expect(lineas[0]!.ingresoUsd.toString()).toBe('500');
    const margen = margenLinea(lineas[0]!.ingresoUsd, lineas[0]!.costoUsd);
    expect(margen.usd.toString()).toBe('100');
    expect(margen.porcentaje?.toString()).toBe('20');
    expect(margenLinea(0, 50).porcentaje).toBeNull();
  });
});
