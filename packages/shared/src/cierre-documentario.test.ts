import { describe, expect, it } from 'vitest';
import { plazoCierre } from './cierre-documentario';

describe('plazo del cierre documentario (REQ-119)', () => {
  // 20:00 en Lima: en UTC ya es el día siguiente.
  const culminado = { culminadoEn: '2026-12-02T01:00:00.000Z', completo: false };
  const ajustes = { plazoDias: 7, umbrales: [2] };

  it('cuenta los días desde el día de Lima en que culminó', () => {
    expect(plazoCierre(culminado, { ...ajustes, hoy: '2026-12-03' })).toEqual({
      vence: '2026-12-08',
      nivel: 'NORMAL',
      dias: 5,
      umbral: null,
    });
    expect(plazoCierre(culminado, { ...ajustes, hoy: '2026-12-06' })?.nivel).toBe('ALERTA');
    expect(plazoCierre(culminado, { ...ajustes, hoy: '2026-12-08' })).toMatchObject({
      nivel: 'ALERTA',
      dias: 0,
    });
    expect(plazoCierre(culminado, { ...ajustes, hoy: '2026-12-09' })).toMatchObject({
      nivel: 'VENCIDO',
      dias: -1,
    });
  });

  it('no corre si ya está completo, sin culminación o desactivado', () => {
    const hoy = '2026-12-20';
    expect(plazoCierre({ ...culminado, completo: true }, { ...ajustes, hoy })).toBeNull();
    expect(plazoCierre({ culminadoEn: null, completo: false }, { ...ajustes, hoy })).toBeNull();
    expect(plazoCierre(culminado, { ...ajustes, plazoDias: 0, hoy })).toBeNull();
  });
});
