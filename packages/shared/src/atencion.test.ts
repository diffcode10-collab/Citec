import { describe, expect, it } from 'vitest';
import { faltanEvidencias, sinInicio } from './atencion';

describe('alertas de atención (REQ-120)', () => {
  it('sin inicio: pasada la hora de Lima más la tolerancia', () => {
    const dia = { fecha: '2026-12-28', horaInicio: '08:00' };
    expect(sinInicio(dia, new Date('2026-12-28T13:30:00Z'), 30)).toBe(false);
    expect(sinInicio(dia, new Date('2026-12-28T13:31:00Z'), 30)).toBe(true);
    // Sin hora, recién al terminar el día.
    const sinHora = { fecha: '2026-12-28', horaInicio: null };
    expect(sinInicio(sinHora, new Date('2026-12-29T02:00:00Z'), 30)).toBe(false);
    expect(sinInicio(sinHora, new Date('2026-12-29T13:00:00Z'), 30)).toBe(true);
  });

  it('sin evidencias: ninguna foto o casilleros obligatorios incompletos', () => {
    const casillero = {
      modo: 'FOTO',
      fotosMinimas: 2,
      obligatorio: true,
      fotos: 2,
      verificado: false,
    } as const;
    expect(faltanEvidencias([])).toBe('No tiene ninguna foto');
    expect(faltanEvidencias([casillero])).toBeNull();
    expect(faltanEvidencias([casillero, { ...casillero, fotos: 1 }])).toBe(
      'Falta completar 1 evidencia obligatoria',
    );
    expect(
      faltanEvidencias([casillero, { ...casillero, obligatorio: false, fotos: 0 }]),
    ).toBeNull();
  });
});
