import { describe, expect, it } from 'vitest';
import {
  bloqueaProgramacionPorHomologacion,
  errorCambioHomologacion,
  errorCambioRequisito,
  estadoHomologacionDesdeRequisitos,
  estadoRequisitoAlMoverHomologacion,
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
    // Lo concluido solo se reabre (Gerencia o Coordinación).
    expect(transicionesHomologacion('CONCLUIDO')).toEqual(['LEVANTAMIENTO_OBSERVACIONES']);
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
    // Concluido tiene su propia regla (reapertura): se prueba aparte.
    for (const [desde, hacia] of invalidas) {
      expect(esTransicionHomologacionValida(desde, hacia)).toBe(false);
      expect(errorCambioHomologacion({ desde, hacia, requisitos: conRequisitos })).toBeTruthy();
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

describe('reabrir lo concluido', () => {
  const reabrir = { desde: 'CONCLUIDO', hacia: 'LEVANTAMIENTO_OBSERVACIONES' } as const;

  it('solo lo reabren Gerencia o Coordinación, con motivo', () => {
    expect(
      errorCambioHomologacion({ ...reabrir, comentario: 'x', requisitos: conRequisitos }),
    ).toMatch(/Gerencia o Coordinación/);
    const gestion = { ...reabrir, puedeReabrir: true, requisitos: conRequisitos };
    expect(errorCambioHomologacion(gestion)).toMatch(/motivo/);
    expect(
      errorCambioHomologacion({ ...gestion, comentario: 'Solgas pidió otro SCTR' }),
    ).toBeNull();
    expect(
      errorCambioHomologacion({
        desde: 'CONCLUIDO',
        hacia: 'PENDIENTE_HOMOLOGACION',
        comentario: 'x',
        puedeReabrir: true,
        requisitos: conRequisitos,
      }),
    ).toMatch(/Levantamiento/);
  });

  it('lo mismo vale para un requisito', () => {
    expect(errorCambioRequisito({ ...reabrir, comentario: 'x' })).toMatch(
      /Gerencia o Coordinación/,
    );
    expect(errorCambioRequisito({ ...reabrir, puedeReabrir: true })).toMatch(/motivo/);
    expect(
      errorCambioRequisito({ ...reabrir, puedeReabrir: true, comentario: 'otro SCTR' }),
    ).toBeNull();
  });
});

describe('estado propio del requisito', () => {
  it('sigue el mismo flujo que la homologación', () => {
    expect(
      errorCambioRequisito({ desde: 'ELABORADO', hacia: 'PENDIENTE_HOMOLOGACION' }),
    ).toBeNull();
    expect(
      errorCambioRequisito({ desde: 'PENDIENTE_HOMOLOGACION', hacia: 'CONCLUIDO' }),
    ).toBeNull();
    expect(errorCambioRequisito({ desde: 'ELABORADO', hacia: 'CONCLUIDO' })).toMatch(
      /No se puede pasar/,
    );
    expect(errorCambioRequisito({ desde: 'OBSERVADO', hacia: 'OBSERVADO' })).toMatch(/ya está en/);
  });

  it('«Observado» exige comentario', () => {
    const cambio = { desde: 'PENDIENTE_HOMOLOGACION', hacia: 'OBSERVADO' } as const;
    expect(errorCambioRequisito(cambio)).toMatch(/comentario/);
    expect(errorCambioRequisito({ ...cambio, comentario: ' ' })).toMatch(/comentario/);
    expect(errorCambioRequisito({ ...cambio, comentario: 'Falta la póliza' })).toBeNull();
  });
});

describe('estado de la homologación según sus requisitos', () => {
  it('sin requisitos está Elaborado', () => {
    expect(estadoHomologacionDesdeRequisitos([])).toBe('ELABORADO');
  });

  it('concluye sola cuando todos están concluidos', () => {
    expect(estadoHomologacionDesdeRequisitos(['CONCLUIDO', 'CONCLUIDO'])).toBe('CONCLUIDO');
    expect(estadoHomologacionDesdeRequisitos(['CONCLUIDO', 'ELABORADO'])).toBe('ELABORADO');
  });

  it('si no, toma el más urgente: Observado, Levantamiento, Pendiente, Elaborado', () => {
    expect(
      estadoHomologacionDesdeRequisitos(['CONCLUIDO', 'PENDIENTE_HOMOLOGACION', 'OBSERVADO']),
    ).toBe('OBSERVADO');
    expect(
      estadoHomologacionDesdeRequisitos(['PENDIENTE_HOMOLOGACION', 'LEVANTAMIENTO_OBSERVACIONES']),
    ).toBe('LEVANTAMIENTO_OBSERVACIONES');
    expect(estadoHomologacionDesdeRequisitos(['ELABORADO', 'PENDIENTE_HOMOLOGACION'])).toBe(
      'PENDIENTE_HOMOLOGACION',
    );
    expect(estadoHomologacionDesdeRequisitos(['ELABORADO', 'ELABORADO'])).toBe('ELABORADO');
  });
});

describe('cambio manual de la homologación sobre los requisitos', () => {
  it('enviar a homologación pasa a pendientes los elaborados y los de levantamiento', () => {
    const mover = (r: EstadoHomologacion) =>
      estadoRequisitoAlMoverHomologacion(r, 'ELABORADO', 'PENDIENTE_HOMOLOGACION');
    expect(mover('ELABORADO')).toBe('PENDIENTE_HOMOLOGACION');
    expect(mover('LEVANTAMIENTO_OBSERVACIONES')).toBe('PENDIENTE_HOMOLOGACION');
    expect(mover('CONCLUIDO')).toBeNull();
    expect(mover('OBSERVADO')).toBeNull();
  });

  it('observar solo afecta a los pendientes; iniciar levantamiento, a los observados', () => {
    expect(
      estadoRequisitoAlMoverHomologacion(
        'PENDIENTE_HOMOLOGACION',
        'PENDIENTE_HOMOLOGACION',
        'OBSERVADO',
      ),
    ).toBe('OBSERVADO');
    expect(
      estadoRequisitoAlMoverHomologacion('CONCLUIDO', 'PENDIENTE_HOMOLOGACION', 'OBSERVADO'),
    ).toBeNull();
    expect(
      estadoRequisitoAlMoverHomologacion('OBSERVADO', 'OBSERVADO', 'LEVANTAMIENTO_OBSERVACIONES'),
    ).toBe('LEVANTAMIENTO_OBSERVACIONES');
    expect(
      estadoRequisitoAlMoverHomologacion('CONCLUIDO', 'OBSERVADO', 'LEVANTAMIENTO_OBSERVACIONES'),
    ).toBeNull();
  });

  it('reabrir la homologación concluida reabre sus requisitos concluidos', () => {
    expect(
      estadoRequisitoAlMoverHomologacion('CONCLUIDO', 'CONCLUIDO', 'LEVANTAMIENTO_OBSERVACIONES'),
    ).toBe('LEVANTAMIENTO_OBSERVACIONES');
  });

  it('nunca concluye en bloque', () => {
    expect(
      estadoRequisitoAlMoverHomologacion(
        'PENDIENTE_HOMOLOGACION',
        'PENDIENTE_HOMOLOGACION',
        'CONCLUIDO',
      ),
    ).toBeNull();
  });
});
