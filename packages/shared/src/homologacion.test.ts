import { describe, expect, it } from 'vitest';
import {
  bloqueaProgramacionPorHomologacion,
  errorCambioHomologacion,
  ESTADOS_HOMOLOGACION,
  esTransicionHomologacionValida,
  homologacionLista,
  transicionesHomologacion,
  type EstadoHomologacion,
} from './homologacion';

const conRequisitos = { total: 2, subsanados: 2 };

describe('transiciones de la homologación', () => {
  it('siguen el flujo acordado con la jefatura', () => {
    expect(transicionesHomologacion('ELABORADO')).toEqual(['PENDIENTE_HOMOLOGACION']);
    expect(transicionesHomologacion('PENDIENTE_HOMOLOGACION')).toEqual(['OBSERVADO', 'CONCLUIDO']);
    expect(transicionesHomologacion('OBSERVADO')).toEqual(['LEVANTAMIENTO_OBSERVACIONES']);
    expect(transicionesHomologacion('LEVANTAMIENTO_OBSERVACIONES')).toEqual([
      'PENDIENTE_HOMOLOGACION',
      'CONCLUIDO',
    ]);
    expect(transicionesHomologacion('CONCLUIDO')).toEqual([]);
  });

  it('rechaza los saltos que no están en el flujo', () => {
    const invalidas: [EstadoHomologacion, EstadoHomologacion][] = [
      ['ELABORADO', 'CONCLUIDO'],
      ['ELABORADO', 'OBSERVADO'],
      ['OBSERVADO', 'CONCLUIDO'],
      ['OBSERVADO', 'PENDIENTE_HOMOLOGACION'],
      ['PENDIENTE_HOMOLOGACION', 'LEVANTAMIENTO_OBSERVACIONES'],
      ['CONCLUIDO', 'PENDIENTE_HOMOLOGACION'],
    ];
    for (const [desde, hacia] of invalidas) {
      expect(esTransicionHomologacionValida(desde, hacia)).toBe(false);
      expect(errorCambioHomologacion({ desde, hacia, requisitos: conRequisitos })).toMatch(
        /No se puede pasar/,
      );
    }
  });

  it('ningún estado pasa a sí mismo', () => {
    for (const estado of ESTADOS_HOMOLOGACION) {
      expect(esTransicionHomologacionValida(estado, estado)).toBe(false);
      expect(
        errorCambioHomologacion({ desde: estado, hacia: estado, requisitos: conRequisitos }),
      ).toMatch(/ya está en/);
    }
  });

  it('«Observado» exige comentario', () => {
    const base = { desde: 'PENDIENTE_HOMOLOGACION', hacia: 'OBSERVADO' } as const;
    expect(errorCambioHomologacion({ ...base, requisitos: conRequisitos })).toMatch(/comentario/);
    expect(
      errorCambioHomologacion({ ...base, comentario: '   ', requisitos: conRequisitos }),
    ).toMatch(/comentario/);
    expect(
      errorCambioHomologacion({
        ...base,
        comentario: 'Falta el SCTR vigente',
        requisitos: conRequisitos,
      }),
    ).toBeNull();
  });

  it('para enviar a homologación hace falta al menos un requisito', () => {
    const cambio = { desde: 'ELABORADO', hacia: 'PENDIENTE_HOMOLOGACION' } as const;
    expect(errorCambioHomologacion({ ...cambio, requisitos: { total: 0, subsanados: 0 } })).toMatch(
      /al menos un requisito/,
    );
    expect(
      errorCambioHomologacion({ ...cambio, requisitos: { total: 1, subsanados: 0 } }),
    ).toBeNull();
  });

  it('para concluir, todos los requisitos deben estar subsanados', () => {
    const cambio = { desde: 'PENDIENTE_HOMOLOGACION', hacia: 'CONCLUIDO' } as const;
    expect(errorCambioHomologacion({ ...cambio, requisitos: { total: 3, subsanados: 1 } })).toBe(
      'Faltan subsanar 2 requisitos antes de concluir',
    );
    expect(errorCambioHomologacion({ ...cambio, requisitos: { total: 3, subsanados: 2 } })).toBe(
      'Faltan subsanar 1 requisito antes de concluir',
    );
    expect(errorCambioHomologacion({ ...cambio, requisitos: conRequisitos })).toBeNull();
    expect(
      errorCambioHomologacion({
        desde: 'LEVANTAMIENTO_OBSERVACIONES',
        hacia: 'CONCLUIDO',
        requisitos: conRequisitos,
      }),
    ).toBeNull();
  });
});

describe('homologación y programación', () => {
  it('«Homologación lista» solo cuando requiere y está concluida', () => {
    expect(homologacionLista({ requiereHomologacion: true, estadoHomologacion: 'CONCLUIDO' })).toBe(
      true,
    );
    expect(homologacionLista({ requiereHomologacion: true, estadoHomologacion: 'OBSERVADO' })).toBe(
      false,
    );
    expect(homologacionLista({ requiereHomologacion: false, estadoHomologacion: null })).toBe(
      false,
    );
  });

  it('bloquea la programación mientras no esté concluida', () => {
    for (const estado of ESTADOS_HOMOLOGACION) {
      expect(
        bloqueaProgramacionPorHomologacion({
          requiereHomologacion: true,
          estadoHomologacion: estado,
        }),
      ).toBe(estado !== 'CONCLUIDO');
    }
    expect(
      bloqueaProgramacionPorHomologacion({ requiereHomologacion: true, estadoHomologacion: null }),
    ).toBe(true);
    expect(
      bloqueaProgramacionPorHomologacion({ requiereHomologacion: false, estadoHomologacion: null }),
    ).toBe(false);
  });
});
