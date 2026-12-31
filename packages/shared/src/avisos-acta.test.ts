import { describe, expect, it } from 'vitest';
import { cobraHospedajeOAlimentacion } from './avisos-acta';

describe('avisos del acta (REQ-154)', () => {
  it.each([
    'Alimentación y hospedaje',
    'HOSPEDAJE DEL PERSONAL (2 NOCHES)',
    'Viáticos de la cuadrilla',
    'Gastos de alojamiento',
    'Almuerzos del personal de apoyo',
  ])('reconoce «%s»', (descripcion) => {
    expect(cobraHospedajeOAlimentacion(descripcion)).toBe(true);
  });

  it.each([
    'Cambio de línea de alimentación de GLP',
    'Cable de alimentación del tablero',
    'Alimentación eléctrica del vaporizador',
    'Movilización de la cuadrilla',
    'Trasiego de GLP',
    'Cambio de válvula de escenario',
  ])('no confunde «%s» con un viático', (descripcion) => {
    expect(cobraHospedajeOAlimentacion(descripcion)).toBe(false);
  });

  it('reconoce el viático aunque la línea nombre también una parte de la instalación', () => {
    expect(
      cobraHospedajeOAlimentacion('Cambio de línea de alimentación, con hospedaje del personal'),
    ).toBe(true);
  });
});
