import { INestApplication } from '@nestjs/common';
import { lunesDeSemana, sumarDias } from '@citec/shared';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EstadoServicio } from '../src/generated/prisma/enums.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { hoyEnLima } from '../src/tipo-cambio/tipo-cambio.module.js';
import { asegurarBases, crearApp, crearItemCatalogo, crearUsuarioConToken, unico } from './util.js';

type Usuario = Awaited<ReturnType<typeof crearUsuarioConToken>>;

const fecha = (dia: string) => new Date(`${dia}T00:00:00.000Z`);

describe('Capacidad de las cuadrillas (REQ-065)', { timeout: 60_000 }, () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let bases: Record<'CTN' | 'CTL' | 'CTS', number>;
  let coordinacion: Usuario;
  const hoy = hoyEnLima();
  // Una semana futura (de lunes a domingo), lejos de hoy para no chocar con otras pruebas.
  const lunes = lunesDeSemana(sumarDias(hoy, 21));
  const dia = (indice: number) => sumarDias(lunes, indice);

  beforeAll(async () => {
    ({ app, prisma } = await crearApp());
    bases = await asegurarBases(prisma);
    for (const [clave, grupo, nombre, tipo, valor] of [
      ['CAPACIDAD_CUADRILLA_DIA', 'programacion', 'Capacidad', 'NUMERO', '2'],
      ['DIAS_LABORABLES_SEMANA', 'programacion', 'Días laborables', 'NUMERO', '6'],
      ['HORA_INICIO_CONTRACTUAL', 'programacion', 'Inicio', 'TEXTO', '07:00'],
      ['HORA_FIN_CONTRACTUAL', 'programacion', 'Fin', 'TEXTO', '18:00'],
      ['HORAS_VALORIZACION', 'plazos', 'Horas para valorizar', 'NUMERO', '12'],
    ] as const) {
      await prisma.parametro.upsert({
        where: { clave },
        update: { valor },
        create: { clave, grupo, nombre, tipo, valor },
      });
    }
    coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
  });

  afterAll(async () => {
    await app.close();
  });

  const http = () => request(app.getHttpServer());
  const post = (ruta: string, cuerpo: object, usuario: Usuario = coordinacion) =>
    http().post(`/api${ruta}`).set(usuario.auth).send(cuerpo);
  const patch = (ruta: string, cuerpo: object, usuario: Usuario = coordinacion) =>
    http().patch(`/api${ruta}`).set(usuario.auth).send(cuerpo);
  const get = (ruta: string, usuario: Usuario = coordinacion) =>
    http().get(`/api${ruta}`).set(usuario.auth);

  /** Base nueva por prueba: la BD de pruebas persiste y la capacidad se cuenta por base. */
  async function crearBase() {
    const codigo = `Q${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`
      .toUpperCase()
      .slice(0, 10);
    return (await prisma.base.create({ data: { codigo, nombre: 'Base ficticia' } })).id;
  }

  async function crearCuadrilla(baseId: number, capacidadDia: number | null = null, activo = true) {
    return (
      await prisma.cuadrilla.create({
        data: { codigo: unico('CU').toUpperCase(), baseId, capacidadDia, activo },
      })
    ).id;
  }

  /** Servicio con fecha límite lejana y su PRELIMINAR (regla R1). */
  async function crearServicio(
    baseId: number,
    opciones: { estado?: EstadoServicio; fechaProgramada?: string; anulado?: boolean } = {},
  ) {
    const instalacion = await prisma.instalacion.create({
      data: { numero: unico('INS'), razonSocial: 'Cliente ficticio S.A.C.', baseId },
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
        fechaAsignacion: fecha(hoy),
        fechaLimite: fecha(sumarDias(hoy, 90)),
        estado: opciones.estado ?? 'PENDIENTE',
        fechaProgramada: opciones.fechaProgramada ? fecha(opciones.fechaProgramada) : null,
        anuladoEn: opciones.anulado ? new Date() : null,
        motivoAnulacion: opciones.anulado ? 'Duplicado (prueba)' : null,
      },
    });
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
    return servicio.id;
  }

  /** Programa el servicio con la cuadrilla en los días indicados (08:00 a 12:00). */
  function programar(servicioId: number, cuadrillaId: number, fechas: string[]) {
    return post(`/servicios/${servicioId}/programar`, {
      cuadrillaId,
      inicioTentativo: `${fechas[0]}T08:00`,
      finTentativo: `${fechas.at(-1)}T12:00`,
      diasRequeridos: fechas.length,
      dias: fechas.map((f) => ({ fecha: f, horaInicio: '08:00', horaFin: '12:00' })),
    });
  }

  // ───────────── Maestro de cuadrillas ─────────────

  it('guarda la capacidad de la cuadrilla, la valida y queda en la bitácora', async () => {
    const creada = await post('/cuadrillas', {
      codigo: unico('CU').toUpperCase(),
      baseId: bases.CTN,
      capacidadDia: 3,
    }).expect(201);
    const id = creada.body.id as number;
    expect(creada.body.capacidadDia).toBe(3);

    // Fuera de rango o no entero: 400 sin cambios.
    for (const capacidadDia of [0, 21, 2.5, '3']) {
      await patch(`/cuadrillas/${id}`, { capacidadDia }).expect(400);
    }
    // Sin la propia, usa la general.
    const editada = await patch(`/cuadrillas/${id}`, { capacidadDia: null }).expect(200);
    expect(editada.body.capacidadDia).toBeNull();
    // Editar otro dato no la toca.
    await patch(`/cuadrillas/${id}`, { capacidadDia: 4 }).expect(200);
    await patch(`/cuadrillas/${id}`, { nombre: 'Cuadrilla ficticia' }).expect(200);
    expect((await prisma.cuadrilla.findUniqueOrThrow({ where: { id } })).capacidadDia).toBe(4);

    const lista = await get(`/cuadrillas?baseId=${bases.CTN}`).expect(200);
    expect(lista.body.find((c: { id: number }) => c.id === id).capacidadDia).toBe(4);

    const bitacora = await prisma.bitacora.findMany({
      where: { entidad: 'Cuadrilla', entidadId: String(id) },
      orderBy: { id: 'asc' },
    });
    expect(bitacora.map((b) => b.accion)).toEqual(['CREAR', 'EDITAR', 'EDITAR', 'EDITAR']);
    expect(bitacora[0]!.despues).toMatchObject({ capacidadDia: 3 });
    expect(bitacora[1]!.antes).toMatchObject({ capacidadDia: 3 });
    expect(bitacora[1]!.despues).toMatchObject({ capacidadDia: null });
    expect(bitacora[2]!.despues).toMatchObject({ capacidadDia: 4 });

    // SOMA no opera cuadrillas.
    const soma = await crearUsuarioConToken(app, prisma, 'SOMA', [bases.CTN]);
    await patch(`/cuadrillas/${id}`, { capacidadDia: 2 }, soma).expect(403);
  });

  // ───────────── Aviso al programar ─────────────

  it('al programar avisa con la capacidad de la cuadrilla (o la general), sin bloquear', async () => {
    const baseId = await crearBase();
    const unaPorDia = await crearCuadrilla(baseId, 1);
    const general = await crearCuadrilla(baseId);

    await programar(await crearServicio(baseId), unaPorDia, [dia(1)]).expect(201);
    const segundo = await programar(await crearServicio(baseId), unaPorDia, [dia(1)]).expect(201);
    const ddmm = `${dia(1).slice(8, 10)}/${dia(1).slice(5, 7)}`;
    expect(segundo.body.advertencias).toEqual([
      `La cuadrilla ya tiene 1 servicio(s) el ${ddmm} y supera su capacidad de 1`,
    ]);
    // El servicio quedó programado igual.
    expect(segundo.body.servicio.estado).toBe('PROGRAMADO');

    // Sin capacidad propia: la general (2). El segundo del día no avisa; el tercero sí.
    await programar(await crearServicio(baseId), general, [dia(2)]).expect(201);
    const conGeneral = await programar(await crearServicio(baseId), general, [dia(2)]).expect(201);
    expect(conGeneral.body.advertencias).toEqual([]);
    const tercero = await programar(await crearServicio(baseId), general, [dia(2)]).expect(201);
    expect(tercero.body.advertencias).toEqual([
      `La cuadrilla ya tiene 2 servicio(s) el ${dia(2).slice(8, 10)}/${dia(2).slice(5, 7)} y supera su capacidad de 2`,
    ]);

    // Reasignar a una cuadrilla llena también avisa (sin bloquear) y queda en el historial.
    const otro = await crearServicio(baseId);
    await programar(otro, general, [dia(1)]).expect(201);
    const motivoId = await crearItemCatalogo(prisma, 'MOTIVO_REASIGNACION', 'Carga');
    const reasignado = await post(`/servicios/${otro}/reasignar`, {
      cuadrillaId: unaPorDia,
      motivoId,
    }).expect(201);
    const aviso = `La cuadrilla ya tiene 2 servicio(s) el ${ddmm} y supera su capacidad de 1`;
    expect(reasignado.body.advertencias).toEqual([aviso]);
    expect(reasignado.body.cuadrillaId).toBe(unaPorDia);
    const historial = await prisma.historialServicio.findFirstOrThrow({
      where: { servicioId: otro, tipo: 'REASIGNACION' },
    });
    expect(historial.comentario).toBe(aviso);
  });

  // ───────────── Capacidad semanal ─────────────

  it('arma la capacidad semanal por cuadrilla y día, con total, % de uso y «por asignar»', async () => {
    const baseId = await crearBase();
    const q1 = await crearCuadrilla(baseId, 1);
    const q2 = await crearCuadrilla(baseId);
    await crearCuadrilla(baseId, 3, false); // Inactiva y sin servicios: no aparece.

    // Q1: lunes y martes (un servicio de dos días) y otro el lunes → lunes con sobrecarga.
    await programar(await crearServicio(baseId), q1, [dia(0), dia(1)]).expect(201);
    await programar(await crearServicio(baseId), q1, [dia(0)]).expect(201);
    // Q2: uno el domingo (no laborable) y otro la semana siguiente (no cuenta).
    await programar(await crearServicio(baseId), q2, [dia(6)]).expect(201);
    await programar(await crearServicio(baseId), q2, [dia(7)]).expect(201);
    // Un servicio desprogramado no cuenta.
    const desprogramado = await crearServicio(baseId);
    await programar(desprogramado, q2, [dia(2)]).expect(201);
    await post(`/servicios/${desprogramado}/desprogramar`, {
      motivo: 'Se libera la cuadrilla (prueba)',
    }).expect(201);

    // Por asignar: con fecha en la semana y sin cuadrilla (datos migrados).
    const sinCuadrilla = await crearServicio(baseId, {
      estado: 'PROGRAMADO',
      fechaProgramada: dia(2),
    });
    const conDiaSinCuadrilla = await crearServicio(baseId, {
      estado: 'REPROGRAMADO',
      fechaProgramada: dia(3),
    });
    await prisma.servicioDia.create({
      data: { servicioId: conDiaSinCuadrilla, numero: 1, fecha: fecha(dia(3)) },
    });
    // No son «por asignar»: anulado, sin fecha, ejecutado o de otra semana.
    await crearServicio(baseId, { estado: 'PROGRAMADO', fechaProgramada: dia(2), anulado: true });
    await crearServicio(baseId);
    await crearServicio(baseId, { estado: 'EJECUTADO', fechaProgramada: dia(2) });
    await crearServicio(baseId, { estado: 'PROGRAMADO', fechaProgramada: dia(8) });

    // Cualquier día de la semana trae la semana completa.
    const respuesta = await get(`/programacion/capacidad?baseId=${baseId}&semana=${dia(4)}`).expect(
      200,
    );
    const cuerpo = respuesta.body;
    expect(cuerpo.semana).toEqual({
      desde: dia(0),
      hasta: dia(6),
      dias: [0, 1, 2, 3, 4, 5, 6].map(dia),
    });
    expect(cuerpo.capacidadPorDefecto).toBe(2);
    expect(cuerpo.diasLaborables).toBe(6);
    expect(cuerpo.cuadrillas.map((c: { id: number }) => c.id)).toEqual(
      [q1, q2].sort((a, b) => a - b),
    );

    const uno = cuerpo.cuadrillas.find((c: { id: number }) => c.id === q1);
    expect(uno).toMatchObject({
      capacidadDia: 1,
      capacidad: 1,
      total: 3,
      capacidadSemana: 6,
      utilizacion: 50,
      sobrecarga: true,
    });
    expect(uno.porDia.slice(0, 3)).toEqual([
      { fecha: dia(0), servicios: 2, capacidad: 1, laborable: true, nivel: 'SOBRECARGA' },
      { fecha: dia(1), servicios: 1, capacidad: 1, laborable: true, nivel: 'LLENO' },
      { fecha: dia(2), servicios: 0, capacidad: 1, laborable: true, nivel: 'LIBRE' },
    ]);
    expect(uno.porDia[6]).toEqual({
      fecha: dia(6),
      servicios: 0,
      capacidad: 0,
      laborable: false,
      nivel: 'NO_LABORABLE',
    });

    const dos = cuerpo.cuadrillas.find((c: { id: number }) => c.id === q2);
    expect(dos).toMatchObject({
      capacidadDia: null,
      capacidad: 2,
      total: 1,
      capacidadSemana: 12,
      utilizacion: 8.3,
      sobrecarga: false,
    });
    expect(dos.porDia[2]).toMatchObject({ servicios: 0, nivel: 'LIBRE' });
    expect(dos.porDia[6]).toMatchObject({ servicios: 1, nivel: 'NO_LABORABLE' });

    expect(cuerpo.totales).toEqual({
      total: 4,
      capacidadSemana: 18,
      utilizacion: 22.2,
      cuadrillasConSobrecarga: 1,
      porAsignar: 2,
    });
    expect(
      cuerpo.porAsignar.map((s: { id: number; fechas: string[] }) => [s.id, s.fechas]),
    ).toEqual([
      [sinCuadrilla, [dia(2)]],
      [conDiaSinCuadrilla, [dia(3)]],
    ]);
    expect(cuerpo.porAsignar[0]).toMatchObject({
      estado: 'PROGRAMADO',
      instalacion: { razonSocial: 'Cliente ficticio S.A.C.' },
      actividad: { nombre: 'Actividad ficticia' },
    });

    // Con 5 días laborables (parámetro), el sábado ya no suma capacidad.
    const gerencia = await crearUsuarioConToken(app, prisma, 'GERENCIA');
    await patch(
      '/parametros/DIAS_LABORABLES_SEMANA',
      { valor: '5', motivo: 'Prueba de días laborables' },
      gerencia,
    ).expect(200);
    try {
      const cinco = await get(`/programacion/capacidad?baseId=${baseId}&semana=${dia(0)}`).expect(
        200,
      );
      expect(cinco.body.diasLaborables).toBe(5);
      expect(cinco.body.totales.capacidadSemana).toBe(15);
      expect(cinco.body.cuadrillas.find((c: { id: number }) => c.id === q1).porDia[5].nivel).toBe(
        'NO_LABORABLE',
      );
    } finally {
      await prisma.parametro.update({
        where: { clave: 'DIAS_LABORABLES_SEMANA' },
        data: { valor: '6' },
      });
    }

    // Las cuadrillas inactivas con servicios en la semana siguen apareciendo.
    await prisma.cuadrilla.update({ where: { id: q2 }, data: { activo: false } });
    const conInactiva = await get(`/programacion/capacidad?baseId=${baseId}&semana=${dia(0)}`);
    expect(conInactiva.body.cuadrillas.find((c: { id: number }) => c.id === q2)).toMatchObject({
      activo: false,
      total: 1,
    });
  });

  it('sin semana usa la actual; valida la consulta y respeta las bases del usuario', async () => {
    const baseId = await crearBase();
    const actual = await get(`/programacion/capacidad?baseId=${baseId}`).expect(200);
    expect(actual.body.semana.desde).toBe(lunesDeSemana(hoy));
    expect(actual.body.cuadrillas).toEqual([]);
    expect(actual.body.totales).toEqual({
      total: 0,
      capacidadSemana: 0,
      utilizacion: null,
      cuadrillasConSobrecarga: 0,
      porAsignar: 0,
    });

    await get('/programacion/capacidad').expect(400);
    await get(`/programacion/capacidad?baseId=${baseId}&semana=2026-02-30`).expect(400);

    // Todos los roles la ven (no tiene montos), pero solo en sus bases.
    const analista = await crearUsuarioConToken(app, prisma, 'ANALISTA', [bases.CTN]);
    await get(`/programacion/capacidad?baseId=${bases.CTN}`, analista).expect(200);
    await get(`/programacion/capacidad?baseId=${bases.CTS}`, analista).expect(403);
    const soma = await crearUsuarioConToken(app, prisma, 'SOMA', [baseId]);
    await get(`/programacion/capacidad?baseId=${baseId}`, soma).expect(200);
  });
});
