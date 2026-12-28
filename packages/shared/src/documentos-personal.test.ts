import { describe, expect, it } from 'vitest';
import { documentosPorVencer, tocaAvisarDocumento } from './documentos-personal';

describe('Vencimiento de documentos del personal (REQ-111)', () => {
  it('lista lo vencido y lo próximo, lo más urgente primero', () => {
    expect(
      documentosPorVencer(
        { sctrVence: '2027-01-20', examenMedicoVence: '2026-12-25', induccionVence: '2027-06-01' },
        '2026-12-28',
      ),
    ).toEqual([
      {
        campo: 'examenMedicoVence',
        nombre: 'Examen médico',
        nivel: 'VENCIDO',
        dias: -3,
        umbral: null,
      },
      { campo: 'sctrVence', nombre: 'SCTR', nivel: 'ALERTA', dias: 23, umbral: 30 },
    ]);
  });

  it('sin fecha registrada no avisa', () => {
    expect(documentosPorVencer({ sctrVence: null }, '2026-12-28')).toEqual([]);
  });

  it('el día del vencimiento todavía no cuenta como vencido', () => {
    expect(documentosPorVencer({ sctrVence: '2026-12-28' }, '2026-12-28')[0]).toMatchObject({
      nivel: 'ALERTA',
      dias: 0,
    });
  });

  it('el correo toca al cruzar 30 y 7 días, al vencer y al día siguiente', () => {
    const toca = [31, 30, 29, 7, 1, 0, -1, -2].filter((d) => tocaAvisarDocumento(d, [30, 7]));
    expect(toca).toEqual([30, 7, 0, -1]);
  });
});
