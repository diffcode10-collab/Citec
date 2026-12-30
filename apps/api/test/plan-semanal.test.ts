import { INestApplication } from '@nestjs/common';
import { lunesDeSemana, sumarDias } from '@citec/shared';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { hoyEnLima } from '../src/tipo-cambio/tipo-cambio.module.js';
import { crearApp, crearUsuarioConToken, unico } from './util.js';

type Usuario = Awaited<ReturnType<typeof crearUsuarioConToken>>;

const fecha = (dia: string) => new Date(`${dia}T00:00:00.000Z`);

describe('Plan semanal propuesto (REQ-115)', { timeout: 60_000 }, () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let coordinacion: Usuario;
  const hoy = hoyEnLima();
  const lunes = lunesDeSemana(sumarDias(hoy, 21));
  const dia = (n: number) => sumarDias(lunes, n);

  beforeAll(async () => {
    ({ app, prisma } = await crearApp());
    for (const [clave, tipo, valor] of [
      ['CAPACIDAD_CUADRILLA_DIA', 'NUMERO', '2'],
      ['DIAS_LABORABLES_SEMANA', 'NUMERO', '6'],
      ['HORA_INICIO_CONTRACTUAL', 'TEXTO', '07:00'],
      ['HORA_FIN_CONTRACTUAL', 'TEXTO', '18:00'],
    ] as const) {
      await prisma.parametro.upsert({
        where: { clave },
        update: { valor },
        create: { clave, grupo: 'programacion', nombre: clave, tipo, valor },
      });
    }
    coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
  });

  afterAll(async () => {
    await app.close();
  });

  const http = () => request(app.getHttpServer());
  const proponer = (baseId: number, usuario = coordinacion) =>
    http().get(`/api/programacion/plan-semanal?baseId=${baseId}&semana=${lunes}`).set(usuario.auth);
  const confirmar = (servicios: object[], usuario = coordinacion) =>
    http().post('/api/programacion/plan-semanal').set(usuario.auth).send({ servicios });

  /** Base propia por prueba: la BD de pruebas persiste y el plan se arma por base. */
  async function crearBase(capacidadDia = 1) {
    const { id } = await prisma.base.create({
      data: { codigo: unico('S').toUpperCase().slice(-10), nombre: 'Base ficticia' },
    });
    const cuadrilla = await prisma.cuadrilla.create({
      data: { codigo: unico('CU').toUpperCase(), baseId: id, capacidadDia },
    });
    return { baseId: id, cuadrillaId: cuadrilla.id };
  }

  async function crearServicio(
    baseId: number,
    datos: Record<string, unknown> = {},
    { preliminar = true, zona = null as string | null } = {},
  ) {
    const instalacion = await prisma.instalacion.create({
      data: {
        numero: unico('INS'),
        razonSocial: 'Cliente ficticio S.A.C.',
        baseId,
        zonaMovilizacion: zona,
      },
    });
    const actividad = await prisma.actividadPrincipal.create({
      data: { codigo: unico('ACT').toUpperCase(), nombre: 'Actividad ficticia' },
    });
    const servicio = await prisma.servicio.create({
      data: {
        instalacionId: instalacion.id,
        baseId,
        actividadId: actividad.id,
        codigoActa: unico('ACTA').toUpperCase(),
        fechaAsignacion: fecha(sumarDias(hoy, -5)),
        fechaLimite: fecha(sumarDias(hoy, 90)),
        ...datos,
      },
    });
    if (preliminar) {
      await prisma.versionValorizacion.create({
        data: {
          servicioId: servicio.id,
          numero: 1,
          estado: 'PRELIMINAR',
          tipoCambio: 3.8,
          fechaTipoCambio: fecha('2026-01-01'),
          factorRentabilidad: 1.3,
          cerradoEn: new Date(),
        },
      });
    }
    return servicio.id;
  }

  it('propone por urgencia dentro de la capacidad, dice por qué y no guarda nada', async () => {
    const { baseId, cuadrillaId } = await crearBase(1);
    const tarde = await crearServicio(baseId);
    const urgente = await crearServicio(baseId, {
      fechaLimite: fecha(dia(3)),
      prioridad: 'ALTA',
    });
    const { body } = await proponer(baseId).expect(200);
    expect(body.semana.desde).toBe(lunes);
    // De lunes a sábado: el domingo no es laborable.
    expect(body.dias).toEqual([0, 1, 2, 3, 4, 5].map(dia));
    expect(body.propuestos).toMatchObject([
      { fecha: dia(0), cuadrillaId, horaInicio: '07:00', servicio: { id: urgente } },
      { fecha: dia(1), cuadrillaId, servicio: { id: tarde } },
    ]);
    expect(body.propuestos[0].razones).toEqual([
      expect.stringMatching(/^Vence el /),
      'Prioridad alta',
      'Primer día con cupo dentro de su plazo',
    ]);
    expect(
      await prisma.servicioDia.count({ where: { servicioId: { in: [tarde, urgente] } } }),
    ).toBe(0);
  });

  it('deja fuera lo que no se puede programar, con su motivo', async () => {
    const { baseId } = await crearBase();
    const sinPreliminar = await crearServicio(baseId, {}, { preliminar: false });
    const homologacion = await crearServicio(baseId, {
      requiereHomologacion: true,
      estadoHomologacion: 'PENDIENTE_HOMOLOGACION',
    });
    const vencido = await crearServicio(baseId, { fechaLimite: fecha(sumarDias(hoy, -1)) });
    const observado = await crearServicio(baseId, { estado: 'OBSERVADO' });
    const pasado = await crearServicio(baseId, {
      estado: 'PROGRAMADO',
      dias: {
        create: {
          numero: 1,
          fecha: fecha(sumarDias(hoy, -2)),
          horaInicio: '08:00',
          horaFin: '12:00',
        },
      },
    });
    // Ni anulados, ni ejecutados, ni los que ya están en la agenda.
    await crearServicio(baseId, { anuladoEn: new Date(), motivoAnulacion: 'Duplicado (prueba)' });
    await crearServicio(baseId, { estado: 'EJECUTADO' });
    await crearServicio(baseId, {
      estado: 'PROGRAMADO',
      dias: {
        create: { numero: 1, fecha: fecha(dia(8)), horaInicio: '08:00', horaFin: '12:00' },
      },
    });
    const { body } = await proponer(baseId).expect(200);
    // REQ-136: el vencido también se propone.
    expect(body.propuestos).toMatchObject([{ servicio: { id: vencido } }]);
    const motivos = Object.fromEntries(
      body.fuera.map((f: { motivo: string; servicio: { id: number } }) => [
        f.servicio.id,
        f.motivo,
      ]),
    );
    expect(motivos).toEqual({
      [sinPreliminar]: 'SIN_PREVALORIZACION',
      [homologacion]: 'HOMOLOGACION_PENDIENTE',
      [observado]: 'OBSERVADO',
      [pasado]: 'POR_REPROGRAMAR',
    });
  });

  it('cuenta lo que la cuadrilla ya tiene y se une a la que va a la misma zona', async () => {
    const { baseId, cuadrillaId } = await crearBase(2);
    const otra = await prisma.cuadrilla.create({
      data: { codigo: `A${unico('CU').toUpperCase()}`, baseId, capacidadDia: 2 },
    });
    await crearServicio(
      baseId,
      {
        estado: 'PROGRAMADO',
        cuadrillaId,
        dias: {
          create: { numero: 1, fecha: fecha(dia(2)), horaInicio: '08:00', horaFin: '11:00' },
        },
      },
      { zona: 'Zona Ficticia' },
    );
    const vecino = await crearServicio(baseId, {}, { zona: 'zona ficticia' });
    const lejos = await crearServicio(baseId, {}, { zona: 'Otra zona' });
    const { body } = await proponer(baseId).expect(200);
    const de = (id: number) =>
      body.propuestos.find((p: { servicio: { id: number } }) => p.servicio.id === id);
    expect(de(vecino)).toMatchObject({ fecha: dia(2), cuadrillaId, horaInicio: '12:30' });
    expect(de(vecino).razones).toContain('La cuadrilla ya va a zona ficticia ese día');
    expect(de(lejos)).toMatchObject({ fecha: dia(0), cuadrillaId: otra.id });
  });

  it('REQ-127: compara el material con el stock que dejan los servicios ya programados', async () => {
    const { baseId, cuadrillaId } = await crearBase(3);
    const material = await prisma.material.create({
      data: { codigo: unico('MAT').toUpperCase(), descripcion: 'Válvula demo', unidad: 'und' },
    });
    const pedir = async (servicioId: number, cantidad: number) =>
      prisma.lineaValorizacion.create({
        data: {
          versionId: (await prisma.versionValorizacion.findFirstOrThrow({ where: { servicioId } }))
            .id,
          seccion: 'SUMINISTRO',
          orden: 1,
          materialId: material.id,
          descripcion: 'Válvula demo',
          unidad: 'und',
          cantidad,
        },
      });
    const programado = await crearServicio(baseId, {
      estado: 'PROGRAMADO',
      cuadrillaId,
      dias: {
        create: { numero: 1, fecha: fecha(dia(4)), horaInicio: '08:00', horaFin: '11:00' },
      },
    });
    await pedir(programado, 3);
    const alcanza = await crearServicio(baseId, { prioridad: 'ALTA' });
    await pedir(alcanza, 1);
    const falta = await crearServicio(baseId, { prioridad: 'BAJA' });
    await pedir(falta, 2);
    const de = async (id: number) =>
      (await proponer(baseId).expect(200)).body.propuestos.find(
        (p: { servicio: { id: number } }) => p.servicio.id === id,
      );

    // La base nunca contó el material: no se sabe si falta.
    expect(await de(falta)).toMatchObject({
      fecha: dia(0),
      material: { estado: 'POR_VERIFICAR', porVerificar: ['Válvula demo'] },
    });

    // Hay 5: el programado usará 3 y el de prioridad alta, 1. Queda 1 y el último pide 2.
    await prisma.conteoStock.create({
      data: {
        materialId: material.id,
        baseId,
        cantidad: 5,
        fechaConteo: fecha(hoy),
        registradoPorId: coordinacion.id,
      },
    });
    expect(await de(alcanza)).toMatchObject({
      fecha: dia(0),
      material: { estado: 'COMPLETO', faltantes: [] },
    });
    expect(await de(falta)).toMatchObject({
      fecha: dia(5),
      material: {
        estado: 'FALTA',
        faltantes: [{ descripcion: 'Válvula demo', unidad: 'und', falta: '1' }],
      },
    });
  });

  it('programa lo confirmado con las reglas de siempre y dice qué no pasó', async () => {
    const { baseId, cuadrillaId } = await crearBase(2);
    const bien = await crearServicio(baseId, { prioridad: 'ALTA' });
    const sinPreliminar = await crearServicio(baseId, {}, { preliminar: false });
    const vencido = await crearServicio(baseId, { fechaLimite: fecha(dia(0)) });
    const fila = (servicioId: number, n = 1) => ({
      servicioId,
      fecha: dia(n),
      cuadrillaId,
      horaInicio: '07:00',
      horaFin: '12:30',
    });
    const { body } = await confirmar([fila(bien), fila(sinPreliminar), fila(vencido)]).expect(200);
    expect(body.programados.map((p: { servicioId: number }) => p.servicioId)).toEqual([
      bien,
      vencido,
    ]);
    expect(body.programados[1].advertencias.join()).toContain('pasa la fecha límite');
    expect(body.rechazados).toMatchObject([{ servicioId: sinPreliminar }]);
    const guardado = await prisma.servicio.findUniqueOrThrow({
      where: { id: bien },
      include: { dias: true, historial: true },
    });
    // La prioridad que ya tenía no se pierde al confirmar.
    expect(guardado).toMatchObject({ estado: 'PROGRAMADO', prioridad: 'ALTA', cuadrillaId });
    expect(guardado.dias).toMatchObject([{ horaInicio: '07:00', horaFin: '12:30' }]);
    expect(guardado.historial).toMatchObject([{ tipo: 'PROGRAMACION' }]);

    // Confirmar una propuesta vieja no reemplaza lo ya programado.
    const repetida = await confirmar([fila(bien, 2)]).expect(200);
    expect(repetida.body.programados).toEqual([]);
    expect(repetida.body.rechazados[0].mensaje).toContain('alguien lo programó');
    expect(await prisma.servicioDia.count({ where: { servicioId: bien } })).toBe(1);
  });

  it('valida la entrada, el rol y la base', async () => {
    const { baseId, cuadrillaId } = await crearBase();
    const servicioId = await crearServicio(baseId);
    const fila = {
      servicioId,
      fecha: dia(0),
      cuadrillaId,
      horaInicio: '07:00',
      horaFin: '12:00',
    };
    await confirmar([]).expect(400);
    await confirmar([fila, fila]).expect(400);
    const ajena = await crearBase();
    const analista = await crearUsuarioConToken(app, prisma, 'ANALISTA', [ajena.baseId]);
    const soma = await crearUsuarioConToken(app, prisma, 'SOMA', [baseId]);
    await proponer(baseId, analista).expect(403);
    await proponer(baseId, soma).expect(403);
    await confirmar([fila], soma).expect(403);
    const { body } = await confirmar([fila], analista).expect(200);
    expect(body.programados).toEqual([]);
    expect(body.rechazados).toHaveLength(1);
  });
});
