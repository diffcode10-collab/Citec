/**
 * REQ-059 · Armado de la cuadrilla de cada día con el personal disponible.
 *
 * Disponibilidad (ocupado por cruce de horas o día completo, habilitación, otra base con sus
 * supervisores), programar con personal (409 si está ocupado), plantilla de la cuadrilla, edición
 * del personal de un día, liberar al anular o quitar la programación, reprogramar con el personal
 * y dos programaciones simultáneas de la misma persona.
 */
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { asegurarBases, crearApp, crearItemCatalogo, crearUsuarioConToken, unico } from './util.js';

type Usuario = Awaited<ReturnType<typeof crearUsuarioConToken>>;

interface PersonaDisponible {
  id: number;
  nombre: string;
  base: { id: number; codigo: string };
  otraBase: boolean;
  habilitado: boolean;
  motivosNoHabilitado: string[];
  ocupado: boolean;
  ocupaciones: { fecha: string; codigoActa: string; horaInicio: string | null }[];
  disponible: boolean;
  /** REQ-087: su cuadrilla del maestro, como referencia. */
  cuadrilla?: { id: number; codigo: string } | null;
}

interface PersonalDia {
  personaId: number;
  nombre: string;
  esLider: boolean;
}

interface DiaRespuesta {
  id: number;
  fecha: string;
  estado: string;
  personal: PersonalDia[];
}

describe('Armado de cuadrilla con el personal disponible (REQ-059)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let bases: Record<'CTN' | 'CTL' | 'CTS', number>;
  let coordinacion: Usuario;
  let motivoReprogramacion: number;

  beforeAll(async () => {
    ({ app, prisma } = await crearApp());
    bases = await asegurarBases(prisma);
    for (const [clave, grupo, nombre, tipo, valor] of [
      ['CAPACIDAD_CUADRILLA_DIA', 'programacion', 'Capacidad', 'NUMERO', '2'],
      ['HORA_INICIO_CONTRACTUAL', 'programacion', 'Inicio', 'TEXTO', '07:00'],
      ['HORA_FIN_CONTRACTUAL', 'programacion', 'Fin', 'TEXTO', '18:00'],
    ] as const) {
      await prisma.parametro.upsert({
        where: { clave },
        update: { valor },
        create: { clave, grupo, nombre, tipo, valor },
      });
    }
    coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    motivoReprogramacion = await crearItemCatalogo(prisma, 'MOTIVO_REPROGRAMACION', 'Repuesto');
  });

  afterAll(async () => {
    await app.close();
  });

  const http = () => request(app.getHttpServer());
  const post = (ruta: string, cuerpo: object, usuario: Usuario = coordinacion) =>
    http().post(`/api${ruta}`).set(usuario.auth).send(cuerpo);
  const put = (ruta: string, cuerpo: object, usuario: Usuario = coordinacion) =>
    http().put(`/api${ruta}`).set(usuario.auth).send(cuerpo);
  const get = (ruta: string, consulta: Record<string, unknown> = {}) =>
    http().get(`/api${ruta}`).query(consulta).set(coordinacion.auth);

  /** Servicio asignado el 01/12/2026, fecha límite 15/12/2026, con la prevalorización cerrada. */
  async function crearServicio(baseId = bases.CTL) {
    const instalacion = await prisma.instalacion.create({
      data: { numero: unico('INS'), razonSocial: 'Cliente ficticio S.A.C.', baseId },
    });
    const actividad = await prisma.actividadPrincipal.create({
      data: { codigo: unico('ACT').toUpperCase(), nombre: 'Actividad' },
    });
    const servicio = await prisma.servicio.create({
      data: {
        instalacionId: instalacion.id,
        baseId,
        actividadId: actividad.id,
        codigoActa: unico('ACTA').toUpperCase(),
        fechaAsignacion: new Date('2026-12-01T00:00:00.000Z'),
        fechaLimite: new Date('2026-12-15T00:00:00.000Z'),
      },
    });
    await prisma.versionValorizacion.create({
      data: {
        servicioId: servicio.id,
        numero: 1,
        estado: 'PRELIMINAR',
        tipoCambio: 3.8,
        fechaTipoCambio: new Date('2026-01-01T00:00:00.000Z'),
        factorRentabilidad: 1.3,
        cerradoEn: new Date(),
      },
    });
    return servicio;
  }

  async function crearPersona(
    nombre: string,
    opciones: { baseId?: number; sctrVence?: string; activo?: boolean } = {},
  ) {
    const persona = await prisma.persona.create({
      data: {
        nombres: nombre,
        apellidos: unico('Ficticio'),
        baseId: opciones.baseId ?? bases.CTL,
        sctrVence: opciones.sctrVence ? new Date(`${opciones.sctrVence}T00:00:00.000Z`) : null,
        activo: opciones.activo ?? true,
      },
    });
    return persona.id;
  }

  async function crearCuadrilla(liderId: number | null = null, integrantes: number[] = []) {
    const cuadrilla = await prisma.cuadrilla.create({
      data: {
        codigo: unico('CU').toUpperCase(),
        baseId: bases.CTL,
        liderId,
        integrantes: { create: integrantes.map((personaId) => ({ personaId })) },
      },
    });
    return cuadrilla.id;
  }

  /** Cuerpo de «programar» con un solo horario para todos los días. */
  function plan(
    cuadrillaId: number,
    fechas: string[],
    personal: { personaId: number; esLider?: boolean; fechas?: string[] }[] | undefined,
    horario: [string, string] = ['08:00', '12:00'],
  ) {
    return {
      cuadrillaId,
      inicioTentativo: `${fechas[0]}T${horario[0]}`,
      finTentativo: `${fechas.at(-1)}T${horario[1]}`,
      diasRequeridos: fechas.length,
      dias: fechas.map((fecha) => ({ fecha, horaInicio: horario[0], horaFin: horario[1] })),
      ...(personal && { personal }),
    };
  }

  async function disponibilidad(servicioId: number, dias: string, baseId?: number) {
    const respuesta = await get('/programacion/disponibilidad', {
      servicioId,
      dias,
      baseId,
    }).expect(200);
    return respuesta.body as {
      baseId: number;
      bases: { id: number; supervisores: { nombre: string }[] }[];
      cuadrillas: { id: number; liderId: number | null; integranteIds: number[] }[];
      personas: PersonaDisponible[];
    };
  }

  const diasDe = async (servicioId: number) =>
    (await get(`/servicios/${servicioId}/dias`).expect(200)).body as DiaRespuesta[];

  // ───────────── Disponibilidad ─────────────

  it('marca ocupado solo si la fecha y las horas se cruzan (sin horas: el día completo)', async () => {
    const ocupada = await crearPersona('Ocupada');
    const libre = await crearPersona('Libre');
    const otro = await crearServicio();
    const cuadrilla = await crearCuadrilla();
    await post(
      `/servicios/${otro.id}/programar`,
      plan(cuadrilla, ['2026-12-03'], [{ personaId: ocupada, esLider: true }]),
    ).expect(201);

    const servicio = await crearServicio();
    // 08:00–12:00 en otro servicio: a las 10:00 choca; desde las 12:00 no.
    let datos = await disponibilidad(servicio.id, '2026-12-03T10:00-14:00');
    const fila = datos.personas.find((p) => p.id === ocupada)!;
    expect(fila).toMatchObject({ ocupado: true, disponible: false });
    expect(fila.ocupaciones).toEqual([
      expect.objectContaining({
        fecha: '2026-12-03',
        codigoActa: otro.codigoActa,
        horaInicio: '08:00',
      }),
    ]);
    expect(datos.personas.find((p) => p.id === libre)).toMatchObject({
      ocupado: false,
      disponible: true,
    });

    datos = await disponibilidad(servicio.id, '2026-12-03T12:00-16:00');
    expect(datos.personas.find((p) => p.id === ocupada)!.ocupado).toBe(false);
    // Otra fecha: libre.
    datos = await disponibilidad(servicio.id, '2026-12-04T08:00-12:00');
    expect(datos.personas.find((p) => p.id === ocupada)!.ocupado).toBe(false);

    // Un día sin horas (migrado) ocupa el día completo.
    const dia = await prisma.servicioDia.findFirstOrThrow({ where: { servicioId: otro.id } });
    await prisma.servicioDia.update({
      where: { id: dia.id },
      data: { horaInicio: null, horaFin: null },
    });
    datos = await disponibilidad(servicio.id, '2026-12-03T16:00-17:00');
    expect(datos.personas.find((p) => p.id === ocupada)!.ocupado).toBe(true);
    // Y un día pedido sin horas también.
    await prisma.servicioDia.update({
      where: { id: dia.id },
      data: { horaInicio: '08:00', horaFin: '09:00' },
    });
    datos = await disponibilidad(servicio.id, '2026-12-03');
    expect(datos.personas.find((p) => p.id === ocupada)!.ocupado).toBe(true);
  });

  // ───────────── Turnos y cuadrilla por día (REQ-080) ─────────────

  it('REQ-080: un día con dos turnos deja libre el descanso y rechaza turnos que se cruzan', async () => {
    const persona = await crearPersona('Partida');
    const cuadrilla = await crearCuadrilla();
    const servicio = await crearServicio();
    const partido = (turnos: [string, string][]) => ({
      ...plan(
        cuadrilla,
        ['2026-12-03'],
        [{ personaId: persona, esLider: true }],
        ['08:00', '18:00'],
      ),
      dias: [
        {
          fecha: '2026-12-03',
          horaInicio: '08:00',
          horaFin: '18:00',
          turnos: turnos.map(([horaInicio, horaFin]) => ({ horaInicio, horaFin })),
        },
      ],
    });
    // Turnos que se cruzan: 400.
    const cruzados = await post(
      `/servicios/${servicio.id}/programar`,
      partido([
        ['08:00', '12:00'],
        ['11:00', '15:00'],
      ]),
    ).expect(400);
    expect(JSON.stringify(cruzados.body)).toContain('los turnos se cruzan');

    await post(
      `/servicios/${servicio.id}/programar`,
      partido([
        ['14:00', '18:00'],
        ['08:00', '12:00'],
      ]),
    ).expect(201);
    const [dia] = (await diasDe(servicio.id)) as (DiaRespuesta & {
      turnos: { horaInicio: string; horaFin: string }[];
      horasEstimadas: string;
    })[];
    // Quedan ordenados; el día va del primer inicio al último fin y suma 8 h (sin el descanso).
    expect(dia).toMatchObject({
      horaInicio: '08:00',
      horaFin: '18:00',
      turnos: [
        { horaInicio: '08:00', horaFin: '12:00' },
        { horaInicio: '14:00', horaFin: '18:00' },
      ],
    });
    expect(Number(dia!.horasEstimadas)).toBe(8);

    // Para otro servicio, la persona está libre en el descanso y ocupada en los turnos.
    const otro = await crearServicio();
    let datos = await disponibilidad(otro.id, '2026-12-03T12:00-14:00');
    expect(datos.personas.find((p) => p.id === persona)!.ocupado).toBe(false);
    datos = await disponibilidad(otro.id, '2026-12-03T13:00-15:00');
    expect(datos.personas.find((p) => p.id === persona)!.ocupado).toBe(true);
    // La consulta también admite varios turnos: 06:00–08:00 y 12:00–14:00 no chocan.
    datos = await disponibilidad(otro.id, '2026-12-03T06:00-08:00+12:00-14:00');
    expect(datos.personas.find((p) => p.id === persona)!.ocupado).toBe(false);
    datos = await disponibilidad(otro.id, '2026-12-03T06:00-08:00+12:00-14:30');
    expect(datos.personas.find((p) => p.id === persona)!.ocupado).toBe(true);
  });

  it('REQ-091: acepta un turno que termina al día siguiente, cuenta sus horas y avisa', async () => {
    const persona = await crearPersona('Nocturna');
    const cuadrilla = await crearCuadrilla();
    const servicio = await crearServicio();
    const respuesta = await post(`/servicios/${servicio.id}/programar`, {
      ...plan(
        cuadrilla,
        ['2026-12-04'],
        [{ personaId: persona, esLider: true }],
        ['22:00', '02:00'],
      ),
      // El turno empieza el 04 y termina el 05: el fin tentativo es del día siguiente.
      finTentativo: '2026-12-05T02:00',
      dias: [
        {
          fecha: '2026-12-04',
          horaInicio: '22:00',
          horaFin: '02:00',
          turnos: [{ horaInicio: '22:00', horaFin: '02:00' }],
        },
      ],
    }).expect(201);
    expect(JSON.stringify(respuesta.body)).toContain('termina al día siguiente');
    const [dia] = (await diasDe(servicio.id)) as (DiaRespuesta & { horasEstimadas: string })[];
    expect(dia).toMatchObject({ fecha: expect.stringContaining('2026-12-04') as string });
    expect(dia).toMatchObject({ horaInicio: '22:00', horaFin: '02:00' });
    expect(Number(dia!.horasEstimadas)).toBe(4);
  });

  it('REQ-080: cada día puede ir con otra cuadrilla; la agenda y la capacidad usan la del día', async () => {
    const liderA = await crearPersona('Líder A');
    const liderB = await crearPersona('Líder B');
    const cuadrillaA = await crearCuadrilla(liderA);
    const cuadrillaB = await crearCuadrilla(liderB);
    const servicio = await crearServicio();
    const cuerpo = plan(cuadrillaA, ['2026-12-10', '2026-12-11'], undefined);
    cuerpo.dias[1] = { ...cuerpo.dias[1]!, cuadrillaId: cuadrillaB } as (typeof cuerpo.dias)[0];
    await post(`/servicios/${servicio.id}/programar`, cuerpo).expect(201);

    const dias = (await diasDe(servicio.id)) as (DiaRespuesta & {
      cuadrillaId: number;
      personal: { personaId: number }[];
    })[];
    expect(dias.map((d) => d.cuadrillaId)).toEqual([cuadrillaA, cuadrillaB]);
    // Sin personal elegido, cada día toma la plantilla de su cuadrilla.
    expect(dias[0]!.personal.map((p) => p.personaId)).toEqual([liderA]);
    expect(dias[1]!.personal.map((p) => p.personaId)).toEqual([liderB]);
    // El servicio queda con la cuadrilla del primer día.
    expect(
      (await prisma.servicio.findUniqueOrThrow({ where: { id: servicio.id } })).cuadrillaId,
    ).toBe(cuadrillaA);

    // La agenda de la cuadrilla B solo trae el segundo día, con su cuadrilla.
    const agenda = await get('/programacion', {
      baseId: bases.CTL,
      cuadrillaId: cuadrillaB,
      desde: '2026-12-10',
      hasta: '2026-12-11',
    }).expect(200);
    const filas = (
      agenda.body as { id: number; fechaProgramada: string; cuadrilla: { id: number } }[]
    ).filter((f) => f.id === servicio.id);
    expect(filas).toHaveLength(1);
    expect(filas[0]).toMatchObject({ cuadrilla: { id: cuadrillaB } });
    expect(filas[0]!.fechaProgramada.slice(0, 10)).toBe('2026-12-11');

    // Una cuadrilla de otra base no se acepta en un día.
    const ajena = await prisma.cuadrilla.create({
      data: { codigo: unico('CU').toUpperCase(), baseId: bases.CTN },
    });
    const otro = await crearServicio();
    const conAjena = plan(cuadrillaA, ['2026-12-10'], undefined);
    conAjena.dias[0] = { ...conAjena.dias[0]!, cuadrillaId: ajena.id } as (typeof conAjena.dias)[0];
    await post(`/servicios/${otro.id}/programar`, conAjena).expect(400);
  });

  it('lista el personal de todas las bases, con habilitación, otra base y supervisores', async () => {
    const supervisor = await prisma.usuario.create({
      data: {
        usuario: unico('sup.norte'),
        nombre: unico('Supervisor Norte'),
        rol: 'SUPERVISOR',
        claveHash: 'x',
        bases: { create: [{ baseId: bases.CTN }] },
      },
    });
    const norte = await crearPersona('Norteño', { baseId: bases.CTN });
    const vencido = await crearPersona('Vencido', { sctrVence: '2026-12-04' });
    const inactivo = await crearPersona('Inactivo', { activo: false });
    const lider = await crearPersona('Líder');
    const ayudante = await crearPersona('Ayudante');
    const cuadrilla = await crearCuadrilla(lider, [lider, ayudante]);
    const servicio = await crearServicio();

    const datos = await disponibilidad(
      servicio.id,
      '2026-12-03T08:00-12:00,2026-12-05T08:00-12:00',
    );
    const ids = datos.personas.map((p) => p.id);
    expect(ids).toEqual(expect.arrayContaining([norte, vencido, lider]));
    expect(ids).not.toContain(inactivo);
    // La base del servicio primero.
    expect(ids.indexOf(lider)).toBeLessThan(ids.indexOf(norte));
    expect(datos.personas.find((p) => p.id === norte)).toMatchObject({
      otraBase: true,
      base: { codigo: 'CTN' },
    });
    // El SCTR vence el 04/12: no está habilitado para el 05/12.
    expect(datos.personas.find((p) => p.id === vencido)).toMatchObject({
      habilitado: false,
      motivosNoHabilitado: ['SCTR vencido'],
      disponible: false,
    });
    expect(
      datos.bases.find((b) => b.id === bases.CTN)!.supervisores.map((s) => s.nombre),
    ).toContain(supervisor.nombre);
    expect(datos.cuadrillas.find((c) => c.id === cuadrilla)).toEqual(
      expect.objectContaining({ liderId: lider, integranteIds: [ayudante] }),
    );

    // Filtro por base.
    const soloNorte = await disponibilidad(servicio.id, '2026-12-03', bases.CTN);
    expect(soloNorte.personas.every((p) => p.base.codigo === 'CTN')).toBe(true);

    await get('/programacion/disponibilidad', {
      servicioId: servicio.id,
      dias: '2026-13-01',
    }).expect(400);
  });

  // ───────────── Programar con personal ─────────────

  it('programa con el personal elegido y no deja asignar a alguien ocupado (409)', async () => {
    const lider = await crearPersona('Líder');
    const tecnico = await crearPersona('Técnico');
    const cuadrilla = await crearCuadrilla();
    const primero = await crearServicio();
    const respuesta = await post(
      `/servicios/${primero.id}/programar`,
      plan(
        cuadrilla,
        ['2026-12-03', '2026-12-05'],
        [
          { personaId: lider, esLider: true },
          { personaId: tecnico, fechas: ['2026-12-05'] },
        ],
      ),
    ).expect(201);
    expect(respuesta.body.advertencias).toEqual([]);
    const dias = await diasDe(primero.id);
    expect(dias.map((d) => d.personal.map((p) => [p.personaId, p.esLider]))).toEqual([
      [[lider, true]],
      [
        [lider, true],
        [tecnico, false],
      ],
    ]);

    // Otro servicio el 05/12 a una hora que se cruza: el técnico está ocupado → 409.
    const segundo = await crearServicio();
    const lider2 = await crearPersona('Otro líder');
    const rechazo = await post(
      `/servicios/${segundo.id}/programar`,
      plan(
        cuadrilla,
        ['2026-12-05'],
        [{ personaId: lider2, esLider: true }, { personaId: tecnico }],
        ['11:00', '15:00'],
      ),
    ).expect(409);
    expect(rechazo.body.message).toMatch(/asignado a otra actividad el 05\/12/);
    expect(rechazo.body.message).toContain(primero.codigoActa);
    // Nada quedó programado.
    expect(await prisma.servicioDia.count({ where: { servicioId: segundo.id } })).toBe(0);

    // Desde las 12:00 ya no se cruza.
    await post(
      `/servicios/${segundo.id}/programar`,
      plan(
        cuadrilla,
        ['2026-12-05'],
        [{ personaId: lider2, esLider: true }, { personaId: tecnico }],
        ['12:00', '16:00'],
      ),
    ).expect(201);
  });

  it('valida el personal: un líder por día, habilitado y activo (400)', async () => {
    const persona = await crearPersona('Sin líder');
    const vencido = await crearPersona('Vencido', { sctrVence: '2026-12-02' });
    const inactivo = await crearPersona('Inactivo', { activo: false });
    const cuadrilla = await crearCuadrilla();
    const servicio = await crearServicio();
    const intentos: [object, RegExp][] = [
      [plan(cuadrilla, ['2026-12-03'], [{ personaId: persona }]), /Marca al líder/],
      [
        plan(
          cuadrilla,
          ['2026-12-03'],
          [{ personaId: persona, esLider: true, fechas: ['2026-12-09'] }],
        ),
        /no es parte del plan/,
      ],
      [
        plan(cuadrilla, ['2026-12-03'], [{ personaId: vencido, esLider: true }]),
        /no habilitado el 03\/12 \(SCTR vencido\)/,
      ],
      [plan(cuadrilla, ['2026-12-03'], [{ personaId: inactivo, esLider: true }]), /inactivo/],
    ];
    for (const [cuerpo, mensaje] of intentos) {
      const respuesta = await post(`/servicios/${servicio.id}/programar`, cuerpo).expect(400);
      expect(respuesta.body.message).toMatch(mensaje);
    }
  });

  it('avisa si el personal es de otra base, con el supervisor de esa base', async () => {
    const supervisor = await prisma.usuario.create({
      data: {
        usuario: unico('sup.sur'),
        nombre: unico('Supervisora Sur'),
        rol: 'SUPERVISOR',
        claveHash: 'x',
        bases: { create: [{ baseId: bases.CTS }] },
      },
    });
    const lider = await crearPersona('Líder');
    const delSur = await crearPersona('Sureño', { baseId: bases.CTS });
    const cuadrilla = await crearCuadrilla();
    const servicio = await crearServicio();
    const respuesta = await post(
      `/servicios/${servicio.id}/programar`,
      plan(cuadrilla, ['2026-12-03'], [{ personaId: lider, esLider: true }, { personaId: delSur }]),
    ).expect(201);
    expect(respuesta.body.advertencias).toEqual([
      expect.stringMatching(/es de la base Sur: coordina su traslado con/),
    ]);
    expect(respuesta.body.advertencias[0]).toContain(supervisor.nombre);
    const asignacion = await prisma.asignacionPersonal.findFirstOrThrow({
      where: { personaId: delSur },
    });
    expect(asignacion.baseOrigenId).toBe(bases.CTS);
  });

  it('sin personal elegido toma la plantilla de la cuadrilla y omite a quien no está libre', async () => {
    const lider = await crearPersona('Líder');
    const ayudante = await crearPersona('Ayudante');
    const cuadrilla = await crearCuadrilla(lider, [ayudante]);
    const otro = await crearServicio();
    await post(
      `/servicios/${otro.id}/programar`,
      plan(await crearCuadrilla(), ['2026-12-04'], [{ personaId: ayudante, esLider: true }]),
    ).expect(201);

    const servicio = await crearServicio();
    const respuesta = await post(
      `/servicios/${servicio.id}/programar`,
      plan(cuadrilla, ['2026-12-03', '2026-12-04'], undefined),
    ).expect(201);
    expect(respuesta.body.advertencias).toEqual([
      expect.stringMatching(/^No se asignó a Ayudante .*asignado a otra actividad el 04\/12/),
    ]);
    const dias = await diasDe(servicio.id);
    expect(dias.map((d) => d.personal.map((p) => p.personaId))).toEqual([
      [lider, ayudante],
      [lider],
    ]);
  });

  // ───────────── Personal de un día ─────────────

  it('edita el personal de un día: entra, sale (anulado) y cambia el líder', async () => {
    const a = await crearPersona('Ana');
    const b = await crearPersona('Beto');
    const c = await crearPersona('Carla');
    const ocupado = await crearPersona('Ocupado');
    const cuadrilla = await crearCuadrilla();
    const otro = await crearServicio();
    await post(
      `/servicios/${otro.id}/programar`,
      plan(cuadrilla, ['2026-12-07'], [{ personaId: ocupado, esLider: true }]),
    ).expect(201);
    const servicio = await crearServicio();
    await post(
      `/servicios/${servicio.id}/programar`,
      plan(cuadrilla, ['2026-12-07'], [{ personaId: a, esLider: true }, { personaId: b }]),
    ).expect(201);
    const [dia] = await diasDe(servicio.id);

    const rechazo = await put(`/servicios/${servicio.id}/dias/${dia!.id}/personal`, {
      personal: [
        { personaId: a, esLider: true },
        { personaId: ocupado, esLider: false },
      ],
    }).expect(409);
    expect(rechazo.body.message).toMatch(/asignado a otra actividad/);

    const respuesta = await put(`/servicios/${servicio.id}/dias/${dia!.id}/personal`, {
      personal: [
        { personaId: a, esLider: false },
        { personaId: c, esLider: true },
      ],
      motivo: 'Beto pasa a otra obra',
    }).expect(200);
    expect(
      (respuesta.body.dia.personal as PersonalDia[]).map((p) => [p.personaId, p.esLider]),
    ).toEqual([
      [c, true],
      [a, false],
    ]);
    const deBeto = await prisma.asignacionPersonal.findFirstOrThrow({
      where: { personaId: b, servicioDiaId: dia!.id },
    });
    expect(deBeto.anuladoEn).not.toBeNull();
    expect(deBeto.motivoAnulacion).toBe('Beto pasa a otra obra');
    const historial = await prisma.historialServicio.findFirstOrThrow({
      where: { servicioId: servicio.id, comentario: { startsWith: 'Personal del 07/12' } },
    });
    expect(historial.comentario).toMatch(/entran Carla .*salen Beto/);

    // Sin líder: 400.
    await put(`/servicios/${servicio.id}/dias/${dia!.id}/personal`, {
      personal: [{ personaId: a, esLider: false }],
    }).expect(400);
  });

  it('anular el día o quitar la programación libera al personal', async () => {
    const persona = await crearPersona('Liberada');
    const apoyo = await crearPersona('Apoyo');
    const cuadrilla = await crearCuadrilla();
    const servicio = await crearServicio();
    await post(
      `/servicios/${servicio.id}/programar`,
      plan(cuadrilla, ['2026-12-08', '2026-12-09'], [{ personaId: persona, esLider: true }]),
    ).expect(201);
    const otro = await crearServicio();
    const consulta = '2026-12-08T08:00-12:00,2026-12-09T08:00-12:00';
    expect(
      (await disponibilidad(otro.id, consulta)).personas.find((p) => p.id === persona)!.ocupaciones,
    ).toHaveLength(2);

    const [primerDia] = await diasDe(servicio.id);
    await post(`/servicios/${servicio.id}/dias/${primerDia!.id}/anular`, {
      motivo: 'No se necesita',
    }).expect(201);
    const tras = (await disponibilidad(otro.id, consulta)).personas.find((p) => p.id === persona)!;
    expect(tras.ocupaciones.map((o) => o.fecha)).toEqual(['2026-12-09']);
    const anulada = await prisma.asignacionPersonal.findFirstOrThrow({
      where: { personaId: persona, servicioDiaId: primerDia!.id },
    });
    expect(anulada.motivoAnulacion).toBe('Día anulado: No se necesita');

    await post(`/servicios/${servicio.id}/desprogramar`, { motivo: 'Se posterga' }).expect(201);
    expect(
      (await disponibilidad(otro.id, consulta)).personas.find((p) => p.id === persona)!.ocupado,
    ).toBe(false);
    // Ya libre, se puede asignar a otro servicio esa fecha.
    await post(
      `/servicios/${otro.id}/programar`,
      plan(
        cuadrilla,
        ['2026-12-09'],
        [{ personaId: persona, esLider: true }, { personaId: apoyo }],
      ),
    ).expect(201);
  });

  it('reprogramar un día lleva su personal y lo revalida en la nueva fecha', async () => {
    const lider = await crearPersona('Líder');
    const tecnico = await crearPersona('Técnico');
    const cuadrilla = await crearCuadrilla();
    const servicio = await crearServicio();
    await post(
      `/servicios/${servicio.id}/programar`,
      plan(
        cuadrilla,
        ['2026-12-10'],
        [{ personaId: lider, esLider: true }, { personaId: tecnico }],
      ),
    ).expect(201);
    // El técnico ya trabaja el 11/12 en otro servicio.
    const otro = await crearServicio();
    await post(
      `/servicios/${otro.id}/programar`,
      plan(cuadrilla, ['2026-12-11'], [{ personaId: tecnico, esLider: true }]),
    ).expect(201);
    const [dia] = await diasDe(servicio.id);

    // Indicando el personal: 409 si alguien está ocupado.
    await post(`/servicios/${servicio.id}/dias/${dia!.id}/reprogramar`, {
      fecha: '2026-12-11',
      motivoId: motivoReprogramacion,
      accionTomada: 'Se coordinó la nueva fecha con el cliente',
      personal: [
        { personaId: lider, esLider: true },
        { personaId: tecnico, esLider: false },
      ],
    }).expect(409);

    // Sin indicarlo: se copia el del día y se omite a quien está ocupado (con aviso).
    const respuesta = await post(`/servicios/${servicio.id}/dias/${dia!.id}/reprogramar`, {
      fecha: '2026-12-11',
      motivoId: motivoReprogramacion,
      accionTomada: 'Se coordinó la nueva fecha con el cliente',
    }).expect(201);
    expect(respuesta.body.advertencias).toEqual([
      expect.stringMatching(/^No se asignó a Técnico .*asignado a otra actividad el 11\/12/),
    ]);
    expect((respuesta.body.dia.personal as PersonalDia[]).map((p) => p.personaId)).toEqual([lider]);
    // El día anterior quedó sin personal vigente.
    expect(
      await prisma.asignacionPersonal.count({ where: { servicioDiaId: dia!.id, anuladoEn: null } }),
    ).toBe(0);

    // Agregar un día copia el personal del último día.
    const agregado = await post(`/servicios/${servicio.id}/dias`, {
      fecha: '2026-12-12',
      horaInicio: '08:00',
      horaFin: '12:00',
      motivo: 'Falta terminar',
    }).expect(201);
    expect((agregado.body.dia.personal as PersonalDia[]).map((p) => p.personaId)).toEqual([lider]);
  });

  it('la agenda muestra el personal asignado ese día', async () => {
    const lider = await crearPersona('Líder agenda');
    const cuadrilla = await crearCuadrilla();
    const servicio = await crearServicio();
    await post(
      `/servicios/${servicio.id}/programar`,
      plan(cuadrilla, ['2026-12-14'], [{ personaId: lider, esLider: true }]),
    ).expect(201);
    const agenda = await get('/programacion', {
      baseId: bases.CTL,
      cuadrillaId: cuadrilla,
      desde: '2026-12-14',
      hasta: '2026-12-14',
    }).expect(200);
    const fila = (agenda.body as { id: number; personal: PersonalDia[] }[]).find(
      (f) => f.id === servicio.id,
    )!;
    expect(fila.personal).toEqual([
      expect.objectContaining({
        personaId: lider,
        esLider: true,
        nombre: expect.stringMatching(/^Líder agenda/),
      }),
    ]);
  });

  it('dos programaciones simultáneas no asignan dos veces a la misma persona', async () => {
    const persona = await crearPersona('Disputada');
    const cuadrilla = await crearCuadrilla();
    const [s1, s2] = await Promise.all([crearServicio(), crearServicio()]);
    const cuerpo = plan(cuadrilla, ['2026-12-15'], [{ personaId: persona, esLider: true }]);
    const respuestas = await Promise.all([
      post(`/servicios/${s1.id}/programar`, cuerpo),
      post(`/servicios/${s2.id}/programar`, cuerpo),
    ]);
    expect(respuestas.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(
      await prisma.asignacionPersonal.count({ where: { personaId: persona, anuladoEn: null } }),
    ).toBe(1);
  });

  // ───────────── REQ-087 · Cuadrilla armada ─────────────

  /** Programa sin cuadrilla del maestro: el personal elegido forma la cuadrilla. */
  function planArmado(
    fechas: string[],
    personal: { personaId: number; esLider?: boolean }[],
    extra: object = {},
  ) {
    return { ...plan(0, fechas, personal), cuadrillaId: null, ...extra };
  }

  it('REQ-087: programa sin cuadrilla, con personal de cualquier base y un vehículo', async () => {
    const lider = await crearPersona('Líder Sur', { baseId: bases.CTS });
    const tecnico = await crearPersona('Técnico Lima');
    const maestro = await crearCuadrilla(tecnico);
    const vehiculo = await prisma.vehiculo.create({
      data: {
        placa: unico('V').toUpperCase().slice(0, 10),
        marca: 'Ficticia',
        modelo: 'Demo',
        baseId: bases.CTS,
        odometroKm: 1000,
      },
    });
    const servicio = await crearServicio();

    // La lista trae a todos, con la base y la cuadrilla del maestro como referencia.
    const datos = (await disponibilidad(servicio.id, '2026-12-10T08:00-12:00')) as Awaited<
      ReturnType<typeof disponibilidad>
    > & {
      personas: { id: number; cuadrilla: { id: number } | null }[];
      vehiculos: { id: number; otraBase: boolean }[];
    };
    expect(datos.personas.find((p) => p.id === tecnico)!.cuadrilla).toMatchObject({ id: maestro });
    expect(datos.personas.find((p) => p.id === lider)!.cuadrilla).toBeNull();
    expect(datos.vehiculos.find((v) => v.id === vehiculo.id)).toMatchObject({ otraBase: true });

    const respuesta = await post(
      `/servicios/${servicio.id}/programar`,
      planArmado(['2026-12-10'], [{ personaId: lider, esLider: true }, { personaId: tecnico }], {
        vehiculoId: vehiculo.id,
      }),
    ).expect(201);
    // El traslado desde otra base se avisa, pero no bloquea.
    expect((respuesta.body.advertencias as string[]).join(' ')).toMatch(
      /Líder Sur .* es de la base/,
    );
    expect(respuesta.body.servicio).toMatchObject({ estado: 'PROGRAMADO', cuadrillaId: null });
    const dias = (await diasDe(servicio.id)) as (DiaRespuesta & {
      cuadrillaId: number | null;
      armada: boolean;
      vehiculo: { id: number } | null;
    })[];
    expect(dias[0]).toMatchObject({
      cuadrillaId: null,
      armada: true,
      vehiculo: { id: vehiculo.id },
    });
    expect(dias[0]!.personal.map((p) => p.personaId).sort()).toEqual([lider, tecnico].sort());
    // Las cuadrillas del maestro no cambian.
    expect(await prisma.cuadrillaIntegrante.count({ where: { personaId: lider } })).toBe(0);

    // El Gantt la muestra como cuadrilla armada, con su personal y su vehículo.
    const agenda = await get('/programacion', {
      baseId: bases.CTL,
      desde: '2026-12-10',
      hasta: '2026-12-10',
    }).expect(200);
    const fila = (
      agenda.body as { id: number; armada: boolean; cuadrilla: unknown; personal: unknown[] }[]
    ).find((f) => f.id === servicio.id)!;
    expect(fila).toMatchObject({ armada: true, cuadrilla: null, vehiculo: { id: vehiculo.id } });
    expect(fila.personal).toHaveLength(2);
    // No cuenta como «por asignar» ni en la capacidad de una cuadrilla del maestro.
    const capacidad = await get('/programacion/capacidad', {
      baseId: bases.CTL,
      semana: '2026-12-10',
    }).expect(200);
    expect((capacidad.body.porAsignar as { id: number }[]).some((s) => s.id === servicio.id)).toBe(
      false,
    );

    // El odómetro al cerrar es el del vehículo elegido al programar.
    const delServicio = await get(`/servicios/${servicio.id}/vehiculo`).expect(200);
    expect(delServicio.body.vehiculo).toMatchObject({ id: vehiculo.id, odometroKm: 1000 });
    // Se puede ejecutar aunque el servicio no tenga cuadrilla del maestro (antes: 409).
    await post(`/servicios/${servicio.id}/iniciar`, {}).expect(201);
    expect(
      (await prisma.servicio.findUniqueOrThrow({ where: { id: servicio.id } })).inicioReal,
    ).not.toBeNull();
  });

  it('REQ-087: la cuadrilla armada exige personal y líder, y respeta a quien está ocupado', async () => {
    const lider = await crearPersona('Líder');
    const tecnico = await crearPersona('Técnico');
    const servicio = await crearServicio();
    // Sin cuadrilla ni personal no hay a quién programar.
    await post(`/servicios/${servicio.id}/programar`, {
      ...planArmado(['2026-12-10'], []),
      personal: undefined,
    }).expect(400);
    // Toda cuadrilla tiene un líder.
    const sinLider = await post(
      `/servicios/${servicio.id}/programar`,
      planArmado(['2026-12-10'], [{ personaId: lider }, { personaId: tecnico }]),
    ).expect(400);
    expect(sinLider.body.message).toMatch(/líder/);
    // Un vehículo inactivo no se acepta.
    const inactivo = await prisma.vehiculo.create({
      data: {
        placa: unico('V').toUpperCase().slice(0, 10),
        marca: 'Ficticia',
        modelo: 'Demo',
        baseId: bases.CTL,
        activo: false,
      },
    });
    await post(
      `/servicios/${servicio.id}/programar`,
      planArmado(['2026-12-10'], [{ personaId: lider, esLider: true }], {
        vehiculoId: inactivo.id,
      }),
    ).expect(400);

    await post(
      `/servicios/${servicio.id}/programar`,
      planArmado(['2026-12-10'], [{ personaId: lider, esLider: true }]),
    ).expect(201);
    // La misma persona, a la misma hora, en otro servicio: 409 aunque sea otra cuadrilla armada.
    const otro = await crearServicio(bases.CTN);
    const ocupado = await post(
      `/servicios/${otro.id}/programar`,
      planArmado(['2026-12-10'], [{ personaId: lider, esLider: true }]),
    ).expect(409);
    expect(ocupado.body.message).toMatch(/asignado a otra actividad/i);
  });

  it('REQ-087: cada día puede llevar su propio personal; agregar y reprogramar conservan la cuadrilla armada', async () => {
    const liderA = await crearPersona('Líder A');
    const liderB = await crearPersona('Líder B');
    const apoyo = await crearPersona('Apoyo');
    const maestro = await crearCuadrilla(liderA);
    const servicio = await crearServicio();
    // Día 1 con la cuadrilla del maestro (su plantilla); día 2 con una cuadrilla armada.
    const cuerpo = plan(maestro, ['2026-12-10', '2026-12-11'], undefined);
    cuerpo.dias[1] = {
      ...cuerpo.dias[1]!,
      cuadrillaId: null,
      personal: [{ personaId: liderB, esLider: true }, { personaId: apoyo }],
    } as unknown as (typeof cuerpo.dias)[0];
    await post(`/servicios/${servicio.id}/programar`, cuerpo).expect(201);
    type Dia = DiaRespuesta & { cuadrillaId: number | null; armada: boolean };
    let dias = (await diasDe(servicio.id)) as Dia[];
    expect(dias.map((d) => [d.cuadrillaId, d.armada])).toEqual([
      [maestro, false],
      [null, true],
    ]);
    expect(dias[0]!.personal.map((p) => p.personaId)).toEqual([liderA]);
    expect(dias[1]!.personal.map((p) => p.personaId).sort()).toEqual([liderB, apoyo].sort());
    // El servicio lleva la cuadrilla del primer día por trabajar.
    expect(
      (await prisma.servicio.findUniqueOrThrow({ where: { id: servicio.id } })).cuadrillaId,
    ).toBe(maestro);
    // La agenda de la cuadrilla del maestro no trae el día de la cuadrilla armada.
    const agenda = await get('/programacion', {
      baseId: bases.CTL,
      cuadrillaId: maestro,
      desde: '2026-12-10',
      hasta: '2026-12-11',
    }).expect(200);
    expect((agenda.body as { id: number }[]).filter((f) => f.id === servicio.id)).toHaveLength(1);

    // Un día agregado sigue con la cuadrilla del último día (la armada) y su personal.
    await post(`/servicios/${servicio.id}/dias`, {
      fecha: '2026-12-12',
      horaInicio: '08:00',
      horaFin: '12:00',
      motivo: 'Trabajo adicional ficticio',
    }).expect(201);
    // Reprogramar el día armado lo deja armado, con el mismo personal.
    await post(`/servicios/${servicio.id}/dias/${dias[1]!.id}/reprogramar`, {
      fecha: '2026-12-14',
      motivoId: motivoReprogramacion,
      accionTomada: 'Se coordina nueva fecha (ficticio)',
    }).expect(201);
    dias = ((await diasDe(servicio.id)) as Dia[]).filter((d) => d.estado === 'PROGRAMADO');
    expect(dias.map((d) => [d.fecha.slice(0, 10), d.cuadrillaId, d.armada])).toEqual([
      ['2026-12-10', maestro, false],
      ['2026-12-12', null, true],
      ['2026-12-14', null, true],
    ]);
    for (const dia of dias.slice(1)) {
      expect(dia.personal.map((p) => p.personaId).sort()).toEqual([liderB, apoyo].sort());
    }
  });
});
