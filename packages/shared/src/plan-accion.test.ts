import { describe, expect, it } from 'vitest';
import {
  compararPlanAccion,
  evaluarPlanAccion,
  type MotivoConAccion,
  nivelEscalamiento,
  reprogramacionesPorCausa,
  type ServicioPlan,
  situacionesPlan,
  sumarDias,
  totalesPlanAccion,
} from './plan-accion';

const HOY = '2026-12-17';

const motivoCliente: MotivoConAccion = {
  id: 1,
  nombre: 'Cliente no disponible',
  accion: {
    categoria: 'CLIENTE_FINAL',
    responsable: 'Coordinador CITEC',
    accionSugerida: 'Coordinar una nueva fecha con el cliente',
    plazoDias: 3,
  },
};

const servicio = (cambios: Partial<ServicioPlan> = {}): ServicioPlan => ({
  estado: 'PROGRAMADO',
  fechaLimite: '2026-12-31',
  fechaProgramada: '2026-12-20',
  reprogramaciones: 0,
  ultimaReprogramacion: null,
  ...cambios,
});

describe('escalamiento de reprogramaciones', () => {
  it('escala al supervisor de Solgas desde la 2.ª y a Gerencia desde la 3.ª por defecto', () => {
    expect(nivelEscalamiento(0)).toBeNull();
    expect(nivelEscalamiento(1)).toBeNull();
    expect(nivelEscalamiento(2)).toBe('SUPERVISOR_SOLGAS');
    expect(nivelEscalamiento(3)).toBe('GERENCIA');
    expect(nivelEscalamiento(7)).toBe('GERENCIA');
  });

  it('usa los umbrales de los parámetros; un umbral 0 no escala', () => {
    expect(nivelEscalamiento(1, { supervisor: 1, gerencia: 4 })).toBe('SUPERVISOR_SOLGAS');
    expect(nivelEscalamiento(3, { supervisor: 1, gerencia: 4 })).toBe('SUPERVISOR_SOLGAS');
    expect(nivelEscalamiento(4, { supervisor: 1, gerencia: 4 })).toBe('GERENCIA');
    expect(nivelEscalamiento(5, { supervisor: 0, gerencia: 0 })).toBeNull();
  });
});

describe('servicios que requieren acción', () => {
  it('un servicio al día no requiere acción', () => {
    expect(situacionesPlan(servicio(), HOY)).toEqual([]);
    expect(evaluarPlanAccion(servicio(), HOY)).toBeNull();
  });

  it('marca vencido, programación vencida y reprogramado (pueden sumarse)', () => {
    expect(situacionesPlan(servicio({ fechaLimite: '2026-12-16' }), HOY)).toEqual(['VENCIDO']);
    expect(situacionesPlan(servicio({ fechaProgramada: '2026-12-16' }), HOY)).toEqual([
      'PROGRAMACION_VENCIDA',
    ]);
    expect(situacionesPlan(servicio({ reprogramaciones: 1 }), HOY)).toEqual(['REPROGRAMADO']);
    expect(
      situacionesPlan(
        servicio({
          estado: 'REPROGRAMADO',
          fechaLimite: new Date('2026-12-10T00:00:00Z'),
          fechaProgramada: new Date('2026-12-12T00:00:00Z'),
          reprogramaciones: 2,
        }),
        HOY,
      ),
    ).toEqual(['VENCIDO', 'PROGRAMACION_VENCIDA', 'REPROGRAMADO']);
  });

  it('hoy no está vencido: la fecha límite o programada de hoy aún se puede cumplir', () => {
    expect(situacionesPlan(servicio({ fechaLimite: HOY, fechaProgramada: HOY }), HOY)).toEqual([]);
  });

  it('sin fecha límite no vence (REQ-054); un pendiente sin programar no tiene programación vencida', () => {
    expect(situacionesPlan(servicio({ fechaLimite: null }), HOY)).toEqual([]);
    expect(
      situacionesPlan(
        servicio({ estado: 'PENDIENTE', fechaProgramada: '2026-12-01', fechaLimite: null }),
        HOY,
      ),
    ).toEqual([]);
  });

  it('lo ejecutado o cancelado no requiere acción aunque esté vencido o reprogramado', () => {
    for (const estado of ['EJECUTADO', 'CANCELADO'] as const) {
      expect(
        evaluarPlanAccion(
          servicio({ estado, fechaLimite: '2026-12-01', reprogramaciones: 4 }),
          HOY,
        ),
      ).toBeNull();
    }
  });
});

describe('acción sugerida y fecha máxima para reprogramar', () => {
  it('toma la acción, el responsable y el plazo del motivo de la última reprogramación', () => {
    const evaluacion = evaluarPlanAccion(
      servicio({
        estado: 'REPROGRAMADO',
        fechaProgramada: '2026-12-19',
        reprogramaciones: 1,
        ultimaReprogramacion: {
          fecha: '2026-12-15',
          fechaMovida: '2026-12-16',
          motivo: motivoCliente,
          accionTomada: 'Se llamó al cliente',
        },
      }),
      HOY,
    );
    expect(evaluacion).toMatchObject({
      situaciones: ['REPROGRAMADO'],
      escalamiento: null,
      categoria: 'CLIENTE_FINAL',
      responsable: 'Coordinador CITEC',
      accionSugerida: 'Coordinar una nueva fecha con el cliente',
      plazoDias: 3,
      // El día movido (16/12) + 3 días.
      fechaMaxima: '2026-12-19',
      fueraDePlazo: false,
      motivoSinPlan: false,
    });
  });

  it('marca fuera de plazo si la nueva fecha pasa la fecha máxima', () => {
    const evaluacion = evaluarPlanAccion(
      servicio({
        estado: 'REPROGRAMADO',
        fechaProgramada: '2026-12-22',
        reprogramaciones: 2,
        ultimaReprogramacion: {
          fecha: '2026-12-15',
          fechaMovida: '2026-12-16',
          motivo: motivoCliente,
          accionTomada: null,
        },
      }),
      HOY,
    );
    expect(evaluacion?.fechaMaxima).toBe('2026-12-19');
    expect(evaluacion?.fueraDePlazo).toBe(true);
    expect(evaluacion?.escalamiento).toBe('SUPERVISOR_SOLGAS');
  });

  it('con la programación vencida, el plazo corre desde el día que no se trabajó', () => {
    const evaluacion = evaluarPlanAccion(
      servicio({
        estado: 'REPROGRAMADO',
        fechaProgramada: '2026-12-13',
        reprogramaciones: 3,
        ultimaReprogramacion: {
          fecha: '2026-12-05',
          fechaMovida: '2026-12-08',
          motivo: motivoCliente,
          accionTomada: null,
        },
      }),
      HOY,
    );
    expect(evaluacion?.fechaMaxima).toBe('2026-12-16');
    // Aún no se reprograma: hoy (17/12) ya pasó la fecha máxima.
    expect(evaluacion?.fueraDePlazo).toBe(true);
    expect(evaluacion?.escalamiento).toBe('GERENCIA');
  });

  it('sin la fecha movida (historial antiguo) cuenta desde el día de la reprogramación', () => {
    const evaluacion = evaluarPlanAccion(
      servicio({
        estado: 'REPROGRAMADO',
        reprogramaciones: 1,
        ultimaReprogramacion: {
          fecha: '2026-12-15',
          fechaMovida: null,
          motivo: motivoCliente,
          accionTomada: null,
        },
      }),
      HOY,
    );
    expect(evaluacion?.fechaMaxima).toBe('2026-12-18');
  });

  it('sin motivo sugiere el siguiente paso y no tiene fecha máxima', () => {
    const vencida = evaluarPlanAccion(servicio({ fechaProgramada: '2026-12-15' }), HOY);
    expect(vencida).toMatchObject({
      motivo: null,
      responsable: null,
      fechaMaxima: null,
      fueraDePlazo: false,
      accionSugerida: 'Reprogramar con el motivo y la acción tomada',
    });
    const sinProgramar = evaluarPlanAccion(
      servicio({ estado: 'PENDIENTE', fechaProgramada: null, fechaLimite: '2026-12-01' }),
      HOY,
    );
    expect(sinProgramar?.accionSugerida).toMatch(/^Programar el servicio/);
  });

  it('un motivo sin plan configurado se marca para completarlo en Catálogos', () => {
    const evaluacion = evaluarPlanAccion(
      servicio({
        estado: 'REPROGRAMADO',
        reprogramaciones: 1,
        ultimaReprogramacion: {
          fecha: '2026-12-15',
          fechaMovida: '2026-12-16',
          motivo: { id: 9, nombre: 'Clima', accion: null },
          accionTomada: null,
        },
      }),
      HOY,
    );
    expect(evaluacion).toMatchObject({
      motivoSinPlan: true,
      accionSugerida: null,
      fechaMaxima: null,
    });
  });
});

describe('totales y orden del plan', () => {
  const evaluar = (s: ServicioPlan) => evaluarPlanAccion(s, HOY)!;
  const evaluaciones = [
    evaluar(servicio({ fechaLimite: '2026-12-10' })),
    evaluar(servicio({ fechaProgramada: '2026-12-15' })),
    evaluar(
      servicio({
        estado: 'REPROGRAMADO',
        reprogramaciones: 3,
        ultimaReprogramacion: {
          fecha: '2026-12-15',
          fechaMovida: '2026-12-10',
          motivo: motivoCliente,
          accionTomada: null,
        },
      }),
    ),
  ];

  it('cuenta lo que requiere acción, sin motivo, con escalamiento y por situación', () => {
    expect(totalesPlanAccion(evaluaciones)).toEqual({
      requierenAccion: 3,
      reprogramadosAbiertos: 1,
      sinMotivo: 2,
      conEscalamiento: 1,
      vencidos: 1,
      programacionVencida: 1,
      fueraDePlazo: 1,
    });
  });

  it('ordena lo escalado y fuera de plazo primero, luego por fecha máxima y fecha límite', () => {
    const filas = [
      { evaluacion: evaluaciones[0]!, fechaLimite: '2026-12-10' },
      { evaluacion: evaluaciones[1]!, fechaLimite: '2026-12-31' },
      { evaluacion: evaluaciones[2]!, fechaLimite: null },
    ];
    expect([...filas].sort(compararPlanAccion).map((f) => f.fechaLimite)).toEqual([
      null,
      '2026-12-10',
      '2026-12-31',
    ]);
  });
});

describe('reprogramaciones por causa', () => {
  it('agrupa por motivo, de mayor a menor, y junta las que no tienen motivo', () => {
    const clima = { id: 2, nombre: 'Clima' };
    const acceso = { id: 3, nombre: 'Acceso', categoria: 'CLIENTE_FINAL' as const };
    expect(
      reprogramacionesPorCausa([
        { motivo: clima },
        { motivo: acceso },
        { motivo: null },
        { motivo: acceso },
        { motivo: clima },
        { motivo: acceso },
      ]),
    ).toEqual([
      { motivoId: 3, nombre: 'Acceso', categoria: 'CLIENTE_FINAL', cantidad: 3 },
      { motivoId: 2, nombre: 'Clima', categoria: null, cantidad: 2 },
      { motivoId: null, nombre: 'Sin motivo', categoria: null, cantidad: 1 },
    ]);
  });

  it('suma días calendario a una fecha', () => {
    expect(sumarDias('2026-12-30', 3)).toBe('2027-01-02');
    expect(sumarDias('2026-03-01', -1)).toBe('2026-02-28');
  });
});
