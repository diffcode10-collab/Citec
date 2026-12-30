import { describe, expect, it } from 'vitest';
import {
  type ContextoPlan,
  type CuadrillaPlan,
  franjaLibre,
  franjasDelDia,
  proponerPlanSemanal,
  revisarPlanSemanal,
  type ServicioParaPlan,
  textoMaterialDelPlan,
} from './plan-semanal';

const HORARIO = { horaInicio: '07:00', horaFin: '18:00' };
const DIAS = ['2027-01-04', '2027-01-05', '2027-01-06'];

const cuadrilla = (id: number, datos: Partial<CuadrillaPlan> = {}): CuadrillaPlan => ({
  id,
  codigo: `C-0${id}`,
  capacidad: 2,
  ocupacion: [],
  ...datos,
});
const servicio = (id: number, datos: Partial<ServicioParaPlan> = {}): ServicioParaPlan => ({
  id,
  fechaAsignacion: '2026-12-01',
  fechaLimite: '2027-02-01',
  prioridad: null,
  zona: null,
  ...datos,
});
const contexto = (cuadrillas: CuadrillaPlan[], dias = DIAS): ContextoPlan => ({
  dias,
  horario: HORARIO,
  cuadrillas,
});
const orden = (servicios: ServicioParaPlan[], cuadrillas: CuadrillaPlan[]) =>
  proponerPlanSemanal(servicios, contexto(cuadrillas)).propuestos.map((p) => p.servicioId);

describe('Franjas de la jornada (REQ-115)', () => {
  it('parte la jornada en medias horas según la capacidad', () => {
    expect(franjasDelDia(HORARIO, 2)).toEqual([
      { horaInicio: '07:00', horaFin: '12:30' },
      { horaInicio: '12:30', horaFin: '18:00' },
    ]);
    expect(franjasDelDia(HORARIO, 3).at(-1)).toEqual({ horaInicio: '14:00', horaFin: '17:30' });
    expect(franjasDelDia(HORARIO, 0)).toEqual([]);
  });

  it('salta la franja ocupada, también por un turno que termina al día siguiente', () => {
    expect(franjaLibre(HORARIO, 2, [{ horaInicio: '08:00', horaFin: '10:00' }])).toEqual({
      horaInicio: '12:30',
      horaFin: '18:00',
    });
    expect(franjaLibre(HORARIO, 2, [{ horaInicio: '08:00', horaFin: '06:00' }])).toBeNull();
  });
});

describe('Plan semanal propuesto (REQ-115)', () => {
  it('atiende por fecha límite, luego prioridad y al final los que no tienen plazo', () => {
    const una = [cuadrilla(1, { capacidad: 1 })];
    const servicios = [
      servicio(1, { fechaLimite: null, prioridad: 'ALTA' }),
      servicio(2, { prioridad: 'BAJA' }),
      servicio(3, { prioridad: 'ALTA' }),
      servicio(4, { fechaLimite: '2027-01-20' }),
    ];
    expect(orden(servicios, una)).toEqual([4, 3, 2]);
    expect(proponerPlanSemanal(servicios, contexto(una)).fuera).toEqual([
      { servicioId: 1, motivo: 'SIN_CUPO' },
    ]);
  });

  it('respeta la capacidad y el horario que la cuadrilla ya tiene', () => {
    const ocupada = cuadrilla(1, {
      ocupacion: [
        {
          fecha: DIAS[0]!,
          servicios: [{ turnos: [{ horaInicio: '08:00', horaFin: '11:00' }], zona: null }],
        },
      ],
    });
    const { propuestos } = proponerPlanSemanal([servicio(1), servicio(2)], contexto([ocupada]));
    expect(propuestos.map((p) => [p.fecha, p.horaInicio])).toEqual([
      [DIAS[0], '12:30'],
      [DIAS[1], '07:00'],
    ]);
  });

  it('agrupa por zona aunque otra cuadrilla esté libre, sin distinguir tildes', () => {
    const { propuestos } = proponerPlanSemanal(
      [
        servicio(1, { zona: 'Áncash' }),
        servicio(2, { zona: 'Piura' }),
        servicio(3, { zona: 'ancash' }),
      ],
      contexto([cuadrilla(1), cuadrilla(2)]),
    );
    const de = (id: number) => propuestos.find((p) => p.servicioId === id)!;
    expect([de(3).fecha, de(3).cuadrillaId]).toEqual([de(1).fecha, de(1).cuadrillaId]);
    expect(de(2).cuadrillaId).not.toBe(de(1).cuadrillaId);
    expect(de(3).razones).toContain('La cuadrilla ya va a ancash ese día');
    expect(de(1).razones).toEqual([
      'Vence el 01/02/2027',
      'Primer día con cupo dentro de su plazo',
    ]);
  });

  it('propone también al vencido, primero y con su motivo, y nunca antes de la asignación', () => {
    const { propuestos, fuera } = proponerPlanSemanal(
      [
        servicio(1, { fechaLimite: '2027-01-03' }),
        servicio(2, { fechaAsignacion: '2027-01-06' }),
        servicio(3, { fechaAsignacion: '2027-01-10' }),
      ],
      contexto([cuadrilla(1)]),
    );
    expect(propuestos).toMatchObject([
      {
        servicioId: 1,
        fecha: '2027-01-04',
        razones: ['Fecha límite: 03/01/2027', 'Primer día con cupo después de su fecha límite'],
      },
      { servicioId: 2, fecha: '2027-01-06' },
    ]);
    expect(fuera).toEqual([{ servicioId: 3, motivo: 'ASIGNADO_DESPUES' }]);
  });

  it('busca cupo primero dentro del plazo, aunque la zona calce después (REQ-136)', () => {
    const conZona = cuadrilla(1, {
      ocupacion: [
        {
          fecha: DIAS[2]!,
          servicios: [{ turnos: [{ horaInicio: '08:00', horaFin: '11:00' }], zona: 'Piura' }],
        },
      ],
    });
    const { propuestos } = proponerPlanSemanal(
      [1, 2, 3].map((id) => servicio(id, { fechaLimite: DIAS[0]!, zona: 'Piura' })),
      contexto([conZona]),
    );
    expect(propuestos.map((p) => p.fecha)).toEqual([DIAS[0], DIAS[0], DIAS[2]]);
  });

  it('sin cuadrillas o sin días no propone nada', () => {
    expect(proponerPlanSemanal([servicio(1)], contexto([])).fuera[0]?.motivo).toBe('SIN_CUPO');
    expect(proponerPlanSemanal([servicio(1)], contexto([cuadrilla(1)], [])).fuera[0]?.motivo).toBe(
      'SIN_CUPO',
    );
  });
});

describe('Ajustes del plan semanal (REQ-115)', () => {
  const servicios = new Map([1, 2, 3].map((id) => [id, servicio(id)]));
  const fila = (servicioId: number, datos = {}) => ({
    servicioId,
    fecha: DIAS[0]!,
    cuadrillaId: 1,
    horaInicio: '07:00',
    horaFin: '12:30',
    ...datos,
  });

  it('lo que rechaza el servidor es error; capacidad y cruces solo avisan', () => {
    const revision = revisarPlanSemanal(
      [fila(1), fila(2), fila(3, { horaInicio: '12:30', horaFin: '18:00' })],
      servicios,
      [cuadrilla(1)],
    );
    expect(revision.get(1)?.errores).toEqual([]);
    expect(revision.get(1)?.avisos).toEqual([
      'C-01 tendría 3 servicios el 04/01 y su capacidad es 2',
      'Se cruza con otro servicio de C-01: su personal ocupado no se asignará',
    ]);
    expect(revision.get(3)?.avisos).toHaveLength(1);

    const conErrores = revisarPlanSemanal(
      [
        fila(1, { fecha: '2027-02-02' }),
        fila(2, { fecha: '', horaFin: '' }),
        fila(3, { cuadrillaId: 9 }),
      ],
      servicios,
      [cuadrilla(1)],
    );
    expect(conErrores.get(1)).toEqual({
      errores: [],
      avisos: ['Pasa su fecha límite (01/02/2027)'],
    });
    expect(conErrores.get(2)?.errores).toEqual(['Indica el día', 'Indica el horario']);
    expect(conErrores.get(3)?.errores).toEqual(['Elige la cuadrilla']);
  });
});

describe('Materiales en el plan semanal (REQ-127)', () => {
  const pide = (cantidad: string, materialId: number | null = 1) => ({
    materialId,
    descripcion: materialId === null ? 'Manguera demo' : `Válvula demo ${materialId}`,
    unidad: 'und',
    cantidad,
  });
  const proponer = (servicios: ServicioParaPlan[], stock: [number, string][]) =>
    proponerPlanSemanal(servicios, {
      ...contexto([cuadrilla(1)]),
      stock: new Map(stock),
    }).propuestos;
  const de = (propuestos: ReturnType<typeof proponer>, id: number) =>
    propuestos.find((p) => p.servicioId === id)!;

  it('deja para el último día posible al que le falta material y dice qué falta', () => {
    const propuestos = proponer(
      [
        servicio(1, { materiales: [pide('2.5')], fechaLimite: DIAS[1]! }),
        servicio(2, { materiales: [pide('2')] }),
      ],
      [[1, '2']],
    );
    // El urgente no completa su material: no aparta lo que hay y el otro sí sale completo.
    expect(de(propuestos, 1)).toMatchObject({
      fecha: DIAS[1],
      material: { estado: 'FALTA', faltantes: [{ falta: '0.5' }] },
    });
    expect(de(propuestos, 1).razones).toContain(
      'Último día con cupo dentro de su plazo, para conseguir el material',
    );
    expect(textoMaterialDelPlan(de(propuestos, 1).material)).toBe(
      'Falta material: Válvula demo 1 (0.5 und)',
    );
    expect(de(propuestos, 2)).toMatchObject({ fecha: DIAS[0], material: { estado: 'COMPLETO' } });
  });

  it('no cuenta dos veces el mismo stock', () => {
    const propuestos = proponer(
      [
        servicio(1, { materiales: [pide('1'), pide('1')] }),
        servicio(2, { materiales: [pide('2')] }),
      ],
      [[1, '3']],
    );
    expect(de(propuestos, 1).material.estado).toBe('COMPLETO');
    expect(de(propuestos, 2)).toMatchObject({
      fecha: DIAS[2],
      material: { estado: 'FALTA', faltantes: [{ falta: '1' }] },
    });
  });

  it('sin conteo de stock no se sabe si falta: avisa y no mueve el servicio', () => {
    const propuestos = proponer(
      [servicio(1, { materiales: [pide('1', 9), pide('1', null)] }), servicio(2)],
      [],
    );
    expect(de(propuestos, 1)).toMatchObject({
      fecha: DIAS[0],
      material: { estado: 'POR_VERIFICAR' },
    });
    expect(textoMaterialDelPlan(de(propuestos, 1).material)).toBe(
      'Verifica el material: 2 materiales sin stock contado en la base',
    );
    expect(textoMaterialDelPlan(de(propuestos, 2).material)).toBe('Sin lista de materiales');
  });
});
