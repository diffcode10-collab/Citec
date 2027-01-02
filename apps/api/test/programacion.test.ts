import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { asegurarBases, crearApp, crearItemCatalogo, crearUsuarioConToken, unico } from './util.js';

type Usuario = Awaited<ReturnType<typeof crearUsuarioConToken>>;

interface DiaRespuesta {
  id: number;
  numero: number;
  fecha: string;
  estado: string;
  horaInicio: string | null;
  horaFin: string | null;
  horasEstimadas: string | null;
  reprogramadoDeId: number | null;
  motivoAnulacion: string | null;
  inicioReal: string | null;
  finReal: string | null;
}

describe('Programación por días (REQ-057)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let bases: Record<'CTN' | 'CTL' | 'CTS', number>;
  let coordinacion: Usuario;
  let motivoReprogramacion: number;
  let motivoCancelacion: number;

  beforeAll(async () => {
    ({ app, prisma } = await crearApp());
    bases = await asegurarBases(prisma);
    for (const [clave, grupo, nombre, tipo, valor] of [
      ['CAPACIDAD_CUADRILLA_DIA', 'programacion', 'Capacidad', 'NUMERO', '2'],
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
    motivoReprogramacion = await crearItemCatalogo(prisma, 'MOTIVO_REPROGRAMACION', 'Repuesto');
    motivoCancelacion = await crearItemCatalogo(prisma, 'MOTIVO_CANCELACION', 'Cliente');
  });

  afterAll(async () => {
    await app.close();
  });

  const http = () => request(app.getHttpServer());
  const post = (ruta: string, cuerpo: object, usuario: Usuario = coordinacion) =>
    http().post(`/api${ruta}`).set(usuario.auth).send(cuerpo);
  const get = (ruta: string, usuario: Usuario = coordinacion) =>
    http().get(`/api${ruta}`).set(usuario.auth);

  /**
   * Servicio asignado el 01/12/2026 con fecha límite 15/12/2026 (o sin ella). `prevalorizado`
   * crea la versión PRELIMINAR cerrada (regla R1).
   */
  async function crearServicio(
    opciones: {
      baseId?: number;
      prevalorizado?: boolean;
      fechaLimite?: string | null;
      requiereHomologacion?: boolean;
    } = {},
  ) {
    const baseId = opciones.baseId ?? bases.CTL;
    const instalacion = await prisma.instalacion.create({
      data: { numero: unico('INS'), razonSocial: 'Cliente ficticio S.A.C.', baseId },
    });
    const actividad = await prisma.actividadPrincipal.create({
      data: { codigo: unico('ACT').toUpperCase(), nombre: 'Actividad' },
    });
    const limite = opciones.fechaLimite === undefined ? '2026-12-15' : opciones.fechaLimite;
    const servicio = await prisma.servicio.create({
      data: {
        instalacionId: instalacion.id,
        baseId,
        actividadId: actividad.id,
        codigoActa: unico('ACTA').toUpperCase(),
        fechaAsignacion: new Date('2026-12-01T00:00:00.000Z'),
        fechaLimite: limite ? new Date(`${limite}T00:00:00.000Z`) : null,
        requiereHomologacion: opciones.requiereHomologacion ?? false,
        estadoHomologacion: opciones.requiereHomologacion ? 'ELABORADO' : null,
      },
    });
    if (opciones.prevalorizado !== false) {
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
    }
    return servicio.id;
  }

  async function crearCuadrilla(baseId = bases.CTL) {
    const cuadrilla = await prisma.cuadrilla.create({
      data: { codigo: unico('CU').toUpperCase(), baseId },
    });
    return cuadrilla.id;
  }

  /** Cuerpo de «programar»: los días indicados, de 08:00 a 12:00 salvo que se indique otra hora. */
  function plan(
    cuadrillaId: number,
    fechas: string[],
    extra: Record<string, unknown> = {},
    horario: [string, string] = ['08:00', '12:00'],
  ) {
    return {
      cuadrillaId,
      inicioTentativo: `${fechas[0]}T${horario[0]}`,
      finTentativo: `${fechas.at(-1)}T${horario[1]}`,
      diasRequeridos: fechas.length,
      dias: fechas.map((fecha) => ({ fecha, horaInicio: horario[0], horaFin: horario[1] })),
      ...extra,
    };
  }

  async function diasDe(servicioId: number): Promise<DiaRespuesta[]> {
    return (await get(`/servicios/${servicioId}/dias`).expect(200)).body as DiaRespuesta[];
  }
  const vigentes = (dias: DiaRespuesta[]) =>
    dias.filter((d) => ['PROGRAMADO', 'EN_CURSO', 'EJECUTADO'].includes(d.estado));

  // ───────────── Nota diaria (REQ-086) ─────────────

  it('REQ-086: la agenda trae los datos de la nota diaria, del maestro y de Solgas', async () => {
    const servicioId = await crearServicio();
    const servicio = await prisma.servicio.findUniqueOrThrow({
      where: { id: servicioId },
      select: { instalacionId: true, instalacion: { select: { numero: true } } },
    });
    // El correo del contacto se valida al registrarlo en el maestro.
    await http()
      .patch(`/api/instalaciones/${servicio.instalacionId}`)
      .set(coordinacion.auth)
      .send({ contactoCorreo: 'no-es-un-correo' })
      .expect(400);
    await http()
      .patch(`/api/instalaciones/${servicio.instalacionId}`)
      .set(coordinacion.auth)
      .send({
        contactoNombre: 'Persona Ficticia',
        contactoTelefono: '900 000 001',
        contactoCorreo: 'contacto@example.com',
      })
      .expect(200);
    await prisma.instalacionSolgas.create({
      data: {
        numero: servicio.instalacion.numero,
        nombreInstalacion: 'AGRICOLA FICTICIA S.A.',
        direccionOsinergmin: 'Carretera Ficticia km 1',
        distritoOsinergmin: 'DISTRITO',
        provinciaOsinergmin: 'PROVINCIA',
        departamentoOsinergmin: 'DEPARTAMENTO',
        latitud: -12.5,
        longitud: -76.5,
      },
    });
    const tanque = await prisma.tanque.create({
      data: { instalacionId: servicio.instalacionId, serie: unico('T'), capacidadGal: 1000 },
    });
    await prisma.servicio.update({
      where: { id: servicioId },
      data: { tanqueId: tanque.id, indicaciones: 'Trasiego entre tanques' },
    });
    const cuadrillaId = await crearCuadrilla();
    await post(`/servicios/${servicioId}/programar`, plan(cuadrillaId, ['2026-12-09'])).expect(201);

    const agenda = await get(
      `/programacion?baseId=${bases.CTL}&desde=2026-12-09&hasta=2026-12-09`,
    ).expect(200);
    const fila = (agenda.body as { id: number; nota: Record<string, string | null> }[]).find(
      (f) => f.id === servicioId,
    )!;
    expect(fila.nota).toEqual({
      numeroInstalacion: servicio.instalacion.numero,
      nombreInstalacion: 'AGRICOLA FICTICIA S.A.',
      direccion: 'Carretera Ficticia km 1',
      mapa: 'https://www.google.com/maps?q=-12.5,-76.5',
      ubigeo: 'DISTRITO - PROVINCIA - DEPARTAMENTO',
      contacto: 'Persona Ficticia - 900 000 001 / contacto@example.com',
      serie: `${tanque.serie} - 1000`,
      servicio: 'Actividad',
      comentario: 'Trasiego entre tanques',
    });
  });

  // ───────────── Programar ─────────────

  it('programa varios días no seguidos dentro del plazo y deja el resumen en el servicio', async () => {
    const servicioId = await crearServicio();
    const cuadrillaId = await crearCuadrilla();
    const respuesta = await post(
      `/servicios/${servicioId}/programar`,
      plan(cuadrillaId, ['2026-12-09', '2026-12-02', '2026-12-04', '2026-12-10'], {
        inicioTentativo: '2026-12-02T08:00',
        finTentativo: '2026-12-10T12:00',
        prioridad: 'MEDIA',
      }),
    ).expect(201);

    expect(respuesta.body.servicio).toMatchObject({
      estado: 'PROGRAMADO',
      cuadrillaId,
      diasRequeridos: 4,
      fechaProgramada: '2026-12-02T00:00:00.000Z',
      fechaFinProgramada: '2026-12-10T00:00:00.000Z',
      horaProgramada: '08:00',
      prioridad: 'MEDIA',
      // Lima es UTC−5.
      inicioTentativo: '2026-12-02T13:00:00.000Z',
      finTentativo: '2026-12-10T17:00:00.000Z',
    });
    expect(Number(respuesta.body.servicio.duracionHoras)).toBe(16);
    expect(respuesta.body.advertencias).toEqual([]);

    const dias = await diasDe(servicioId);
    expect(dias.map((d) => [d.numero, d.fecha.slice(0, 10), d.estado])).toEqual([
      [1, '2026-12-02', 'PROGRAMADO'],
      [2, '2026-12-04', 'PROGRAMADO'],
      [3, '2026-12-09', 'PROGRAMADO'],
      [4, '2026-12-10', 'PROGRAMADO'],
    ]);
    expect(Number(dias[0]!.horasEstimadas)).toBe(4);

    const historial = await prisma.historialServicio.findFirstOrThrow({
      where: { servicioId, tipo: 'PROGRAMACION' },
    });
    expect((historial.despues as { dias: string[] }).dias).toEqual([
      '2026-12-02',
      '2026-12-04',
      '2026-12-09',
      '2026-12-10',
    ]);
  });

  it('rechaza (400) días antes de la asignación, repetidos o que no cuadran con la cantidad', async () => {
    const servicioId = await crearServicio();
    const cuadrillaId = await crearCuadrilla();
    const intentos: [object, RegExp][] = [
      [plan(cuadrillaId, ['2026-11-30', '2026-12-02']), /desde el 01\/12\/2026/],
      [{ ...plan(cuadrillaId, ['2026-12-02', '2026-12-03']), diasRequeridos: 3 }, /Elige 3 día/],
      [
        {
          ...plan(cuadrillaId, ['2026-12-02', '2026-12-03']),
          dias: [
            { fecha: '2026-12-02', horaInicio: '08:00', horaFin: '12:00' },
            { fecha: '2026-12-02', horaInicio: '13:00', horaFin: '17:00' },
          ],
        },
        /repetido/,
      ],
      [plan(cuadrillaId, ['2026-12-02'], {}, ['12:00', '12:00']), /hora de fin/],
      [plan(cuadrillaId, ['2026-12-02'], { inicioTentativo: '2026-11-30T08:00' }), /tentativos/],
    ];
    for (const [cuerpo, mensaje] of intentos) {
      const error = await post(`/servicios/${servicioId}/programar`, cuerpo).expect(400);
      expect(error.body.message).toMatch(mensaje);
    }
    const intacto = await prisma.servicio.findUniqueOrThrow({ where: { id: servicioId } });
    expect(intacto.estado).toBe('PENDIENTE');
    expect(await prisma.servicioDia.count({ where: { servicioId } })).toBe(0);

    // Sin fecha límite no hay tope.
    const sinLimite = await crearServicio({ fechaLimite: null });
    await post(`/servicios/${sinLimite}/programar`, plan(cuadrillaId, ['2027-03-01'])).expect(201);
  });

  it('un servicio vencido se programa y el aviso queda en el historial (REQ-136)', async () => {
    const servicioId = await crearServicio();
    const cuadrillaId = await crearCuadrilla();
    const { body } = await post(
      `/servicios/${servicioId}/programar`,
      plan(cuadrillaId, ['2026-12-16', '2026-12-18']),
    ).expect(201);
    const aviso = 'Los días 16/12 y 18/12 pasan la fecha límite (15/12/2026)';
    expect(body.advertencias).toContain(aviso);
    const guardado = await prisma.servicio.findUniqueOrThrow({
      where: { id: servicioId },
      include: { dias: true, historial: { where: { tipo: 'PROGRAMACION' } } },
    });
    expect(guardado.estado).toBe('PROGRAMADO');
    expect(guardado.dias).toHaveLength(2);
    expect(guardado.historial[0]!.comentario).toContain(aviso);
  });

  it('R1 y la homologación siguen bloqueando programar y reprogramar un día (409)', async () => {
    const cuadrillaId = await crearCuadrilla();
    const sinPreliminar = await crearServicio({ prevalorizado: false });
    const r1 = await post(
      `/servicios/${sinPreliminar}/programar`,
      plan(cuadrillaId, ['2026-12-02']),
    ).expect(409);
    expect(r1.body.message).toMatch(/R1/);

    const conHomologacion = await crearServicio({ requiereHomologacion: true });
    await post(`/servicios/${conHomologacion}/programar`, plan(cuadrillaId, ['2026-12-02'])).expect(
      409,
    );

    // Programado y después marcado «requiere homologación»: tampoco se reprograma un día.
    const programado = await crearServicio();
    await post(`/servicios/${programado}/programar`, plan(cuadrillaId, ['2026-12-03'])).expect(201);
    await prisma.servicio.update({
      where: { id: programado },
      data: { requiereHomologacion: true, estadoHomologacion: 'ELABORADO' },
    });
    const [dia] = await diasDe(programado);
    const bloqueado = await post(`/servicios/${programado}/dias/${dia!.id}/reprogramar`, {
      fecha: '2026-12-05',
      motivoId: motivoReprogramacion,
      accionTomada: 'Se coordinó la nueva fecha con el cliente',
    }).expect(409);
    expect(bloqueado.body.message).toMatch(/homologación/);
  });

  it('marca el horario fuera de contrato como coordinado y avisa al superar la capacidad', async () => {
    const cuadrillaId = await crearCuadrilla();
    const fecha = '2026-12-03';
    // Llena la capacidad diaria (2) de la cuadrilla.
    for (let i = 0; i < 2; i++) {
      const previo = await crearServicio();
      await post(`/servicios/${previo}/programar`, plan(cuadrillaId, [fecha])).expect(201);
    }

    const servicioId = await crearServicio();
    const respuesta = await post(
      `/servicios/${servicioId}/programar`,
      plan(cuadrillaId, [fecha, '2026-12-04'], {}, ['17:00', '20:00']),
    ).expect(201);
    expect(respuesta.body.servicio.coordinadoConCliente).toBe(true); // 20:00 pasa de 18:00
    expect(respuesta.body.advertencias).toHaveLength(2);
    expect(respuesta.body.advertencias[1]).toMatch(/capacidad de 2/);
    expect(respuesta.body.advertencias[1]).toMatch(/03\/12/);
  });

  it('programa con prioridad Baja, Media o Alta y rechaza cualquier otro valor (REQ-055)', async () => {
    const cuadrillaId = await crearCuadrilla();
    const programar = (id: number, prioridad: unknown) =>
      post(`/servicios/${id}/programar`, plan(cuadrillaId, ['2026-12-09'], { prioridad }));

    const conPrioridad = await crearServicio();
    expect((await programar(conPrioridad, 'ALTA').expect(201)).body.servicio.prioridad).toBe(
      'ALTA',
    );
    const sinPrioridad = await crearServicio();
    expect((await programar(sinPrioridad, null).expect(201)).body.servicio.prioridad).toBeNull();

    const invalido = await crearServicio();
    for (const valor of [1, '1', 'alta', 'URGENTE']) {
      const error = await programar(invalido, valor).expect(400);
      expect(JSON.stringify(error.body)).toContain('Baja, Media o Alta');
    }
    const intacto = await prisma.servicio.findUniqueOrThrow({ where: { id: invalido } });
    expect(intacto.estado).toBe('PENDIENTE');
    expect(intacto.prioridad).toBeNull();
  });

  it('volver a programar un servicio sin empezar reemplaza sus días (quedan anulados)', async () => {
    const servicioId = await crearServicio();
    const cuadrillaId = await crearCuadrilla();
    await post(`/servicios/${servicioId}/programar`, plan(cuadrillaId, ['2026-12-02'])).expect(201);
    await post(
      `/servicios/${servicioId}/programar`,
      plan(cuadrillaId, ['2026-12-07', '2026-12-08']),
    ).expect(201);
    const dias = await diasDe(servicioId);
    expect(dias.map((d) => [d.fecha.slice(0, 10), d.estado])).toEqual([
      ['2026-12-02', 'ANULADO'],
      ['2026-12-07', 'PROGRAMADO'],
      ['2026-12-08', 'PROGRAMADO'],
    ]);
    expect(dias[0]!.motivoAnulacion).toMatch(/nueva programación/);
  });

  // ───────────── Acciones de día ─────────────

  it('reprograma un día pendiente con motivo: sube el contador y el día anterior queda en el historial', async () => {
    const servicioId = await crearServicio();
    const cuadrillaId = await crearCuadrilla();
    await post(
      `/servicios/${servicioId}/programar`,
      plan(cuadrillaId, ['2026-12-02', '2026-12-04', '2026-12-09']),
    ).expect(201);
    const [, segundo] = await diasDe(servicioId);

    // Motivo de otro catálogo, fecha que el plan ya tiene o anterior a la asignación: 400.
    await post(`/servicios/${servicioId}/dias/${segundo!.id}/reprogramar`, {
      fecha: '2026-12-11',
      motivoId: motivoCancelacion,
      accionTomada: 'Se coordinó la nueva fecha con el cliente',
    }).expect(400);
    const ocupado = await post(`/servicios/${servicioId}/dias/${segundo!.id}/reprogramar`, {
      fecha: '2026-12-09',
      motivoId: motivoReprogramacion,
      accionTomada: 'Se coordinó la nueva fecha con el cliente',
    }).expect(400);
    expect(ocupado.body.message).toMatch(/ya tiene programado el día 09\/12/);
    await post(`/servicios/${servicioId}/dias/${segundo!.id}/reprogramar`, {
      fecha: '2026-11-30',
      motivoId: motivoReprogramacion,
      accionTomada: 'Se coordinó la nueva fecha con el cliente',
    }).expect(400);

    const respuesta = await post(`/servicios/${servicioId}/dias/${segundo!.id}/reprogramar`, {
      fecha: '2026-12-11',
      horaInicio: '13:00',
      horaFin: '17:30',
      motivoId: motivoReprogramacion,
      accionTomada: 'Se coordinó la nueva fecha con el cliente',
      comentario: 'Falta el repuesto',
    }).expect(201);
    expect(respuesta.body.advertencias).toEqual([]);
    expect(respuesta.body.dia).toMatchObject({
      estado: 'PROGRAMADO',
      reprogramadoDeId: segundo!.id,
      horaInicio: '13:00',
      horaFin: '17:30',
      numero: 3,
    });
    expect(Number(respuesta.body.dia.horasEstimadas)).toBe(4.5);

    const dias = await diasDe(servicioId);
    expect(dias.find((d) => d.id === segundo!.id)!.estado).toBe('REPROGRAMADO');
    expect(vigentes(dias).map((d) => [d.numero, d.fecha.slice(0, 10)])).toEqual([
      [1, '2026-12-02'],
      [2, '2026-12-09'],
      [3, '2026-12-11'],
    ]);
    const servicio = await prisma.servicio.findUniqueOrThrow({ where: { id: servicioId } });
    expect(servicio.estado).toBe('REPROGRAMADO');
    expect(servicio.reprogramaciones).toBe(1);
    expect(servicio.fechaFinProgramada?.toISOString().slice(0, 10)).toBe('2026-12-11');

    const historial = await prisma.historialServicio.findFirstOrThrow({
      where: { servicioId, tipo: 'REPROGRAMACION' },
    });
    expect(historial.motivoId).toBe(motivoReprogramacion);
    expect(historial.comentario).toBe('Falta el repuesto');
    expect(historial.antes).toMatchObject({ fechaProgramada: '2026-12-04' });
    expect(historial.despues).toMatchObject({ fechaProgramada: '2026-12-11' });

    // Un día ya reprogramado no se vuelve a reprogramar.
    await post(`/servicios/${servicioId}/dias/${segundo!.id}/reprogramar`, {
      fecha: '2026-12-12',
      motivoId: motivoReprogramacion,
      accionTomada: 'Se coordinó la nueva fecha con el cliente',
    }).expect(409);
  });

  it('al reprogramar un día se puede pasar la fecha límite, con advertencia en el historial', async () => {
    const servicioId = await crearServicio();
    const cuadrillaId = await crearCuadrilla();
    await post(
      `/servicios/${servicioId}/programar`,
      plan(cuadrillaId, ['2026-12-14', '2026-12-15']),
    ).expect(201);
    const [, ultimo] = await diasDe(servicioId);
    const respuesta = await post(`/servicios/${servicioId}/dias/${ultimo!.id}/reprogramar`, {
      fecha: '2026-12-18',
      motivoId: motivoReprogramacion,
      accionTomada: 'Se coordinó la nueva fecha con el cliente',
    }).expect(201);
    expect(respuesta.body.advertencias).toEqual(['El día 18/12 pasa la fecha límite (15/12/2026)']);
    const historial = await prisma.historialServicio.findFirstOrThrow({
      where: { servicioId, tipo: 'REPROGRAMACION' },
    });
    expect(historial.comentario).toContain('pasa la fecha límite');
    expect(historial.despues).toMatchObject({
      advertencias: ['El día 18/12 pasa la fecha límite (15/12/2026)'],
    });

    // La reprogramación del servicio (sin indicar el día) mueve el primer día por empezar.
    const servicio = await post(`/servicios/${servicioId}/reprogramar`, {
      fechaProgramada: '2026-12-16',
      motivoId: motivoReprogramacion,
      accionTomada: 'Se coordinó la nueva fecha con el cliente',
    }).expect(201);
    expect(servicio.body.reprogramaciones).toBe(2);
    expect(servicio.body.fechaProgramada).toBe('2026-12-16T00:00:00.000Z');
    // La 2.ª reprogramación también avisa el escalamiento al supervisor de Solgas (REQ-064).
    expect(servicio.body.advertencias).toEqual([
      'El día 16/12 pasa la fecha límite (15/12/2026)',
      'Reprogramación N.º 2: se escala al supervisor de Solgas (se avisa por correo)',
    ]);
    expect(servicio.body.escalamiento).toBe('SUPERVISOR_SOLGAS');
  });

  // ───────────── Reprogramar varios días a la vez (REQ-161) ─────────────

  const acuerdo = () => ({
    motivoId: motivoReprogramacion,
    accionTomada: 'Se coordinaron las nuevas fechas con el cliente',
  });

  it('REQ-161: corre todos los días del plan en una sola reprogramación', async () => {
    const servicioId = await crearServicio();
    const cuadrillaId = await crearCuadrilla();
    await post(
      `/servicios/${servicioId}/programar`,
      plan(cuadrillaId, ['2026-12-07', '2026-12-08', '2026-12-09']),
    ).expect(201);
    const dias = await diasDe(servicioId);

    // Un día después cada uno: el 08/12 y el 09/12 los deja libres el propio plan.
    const respuesta = await post(`/servicios/${servicioId}/reprogramar`, {
      dias: [
        { diaId: dias[0]!.id, fecha: '2026-12-08' },
        { diaId: dias[1]!.id, fecha: '2026-12-09', horaInicio: '13:00', horaFin: '17:00' },
        { diaId: dias[2]!.id, fecha: '2026-12-10' },
      ],
      ...acuerdo(),
    }).expect(201);
    expect(respuesta.body.reprogramaciones).toBe(1);
    expect(respuesta.body.estado).toBe('REPROGRAMADO');
    expect(respuesta.body.fechaProgramada).toBe('2026-12-08T00:00:00.000Z');
    expect(respuesta.body.advertencias).toEqual([]);

    const despues = await diasDe(servicioId);
    expect(
      vigentes(despues).map((d) => [
        d.numero,
        d.fecha.slice(0, 10),
        d.horaInicio,
        d.reprogramadoDeId,
      ]),
    ).toEqual([
      [1, '2026-12-08', '08:00', dias[0]!.id],
      [2, '2026-12-09', '13:00', dias[1]!.id],
      [3, '2026-12-10', '08:00', dias[2]!.id],
    ]);
    expect(despues.filter((d) => d.estado === 'REPROGRAMADO')).toHaveLength(3);

    // Una sola entrada, con el detalle de cada día; la primera fecha resume la operación.
    const historial = await prisma.historialServicio.findMany({
      where: { servicioId, tipo: 'REPROGRAMACION' },
    });
    expect(historial).toHaveLength(1);
    expect(historial[0]!.antes).toMatchObject({
      fechaProgramada: '2026-12-07',
      dias: [
        { dia: 1, fecha: '2026-12-07' },
        { dia: 2, fecha: '2026-12-08' },
        { dia: 3, fecha: '2026-12-09' },
      ],
    });
    expect(historial[0]!.despues).toMatchObject({
      fechaProgramada: '2026-12-08',
      dias: [
        { dia: 1, fecha: '2026-12-08' },
        { dia: 2, fecha: '2026-12-09', horaInicio: '13:00' },
        { dia: 3, fecha: '2026-12-10' },
      ],
    });
  });

  it('REQ-161: mueve solo los días indicados, aunque no sean el primero', async () => {
    const servicioId = await crearServicio();
    const cuadrillaId = await crearCuadrilla();
    await post(
      `/servicios/${servicioId}/programar`,
      plan(cuadrillaId, ['2026-12-07', '2026-12-08', '2026-12-09']),
    ).expect(201);
    const dias = await diasDe(servicioId);
    await post(`/servicios/${servicioId}/reprogramar`, {
      dias: [
        { diaId: dias[2]!.id, fecha: '2026-12-14' },
        { diaId: dias[1]!.id, fecha: '2026-12-11' },
      ],
      ...acuerdo(),
    }).expect(201);
    expect(vigentes(await diasDe(servicioId)).map((d) => [d.id, d.fecha.slice(0, 10)])).toEqual([
      [dias[0]!.id, '2026-12-07'],
      [expect.any(Number), '2026-12-11'],
      [expect.any(Number), '2026-12-14'],
    ]);
  });

  /** Inicio y fin tentativos guardados, en UTC (Lima son 5 horas menos). */
  const rangoDe = async (id: number) => {
    const { inicioTentativo, finTentativo } = await prisma.servicio.findUniqueOrThrow({
      where: { id },
    });
    return [inicioTentativo?.toISOString(), finTentativo?.toISOString()];
  };

  it('REQ-161: al reprogramar todos los días, el rango tentativo va con ellos', async () => {
    const servicioId = await crearServicio();
    const cuadrillaId = await crearCuadrilla();
    await post(`/servicios/${servicioId}/programar`, {
      ...plan(cuadrillaId, ['2026-12-07', '2026-12-08', '2026-12-09']),
      inicioTentativo: '2026-12-07T08:00',
      finTentativo: '2026-12-09T17:00',
    }).expect(201);
    const original = ['2026-12-07T13:00:00.000Z', '2026-12-09T22:00:00.000Z'];
    expect(await rangoDe(servicioId)).toEqual(original);

    // Con un solo día movido, el rango sigue siendo el acordado.
    const dias = await diasDe(servicioId);
    await post(`/servicios/${servicioId}/reprogramar`, {
      dias: [{ diaId: dias[2]!.id, fecha: '2026-12-10' }],
      ...acuerdo(),
    }).expect(201);
    expect(await rangoDe(servicioId)).toEqual(original);

    // El 10/12 ya quedó fuera del rango: al mover todos, va del primer al último día.
    const pendientes = vigentes(await diasDe(servicioId));
    await post(`/servicios/${servicioId}/reprogramar`, {
      dias: pendientes.map((d, i) => ({ diaId: d.id, fecha: `2026-12-1${4 + i}` })),
      ...acuerdo(),
    }).expect(201);
    expect(await rangoDe(servicioId)).toEqual([
      '2026-12-14T13:00:00.000Z',
      '2026-12-16T17:00:00.000Z',
    ]);

    // El cambio del rango queda en el historial solo cuando ocurrió.
    const [parcial, completa] = await prisma.historialServicio.findMany({
      where: { servicioId, tipo: 'REPROGRAMACION' },
      orderBy: { id: 'asc' },
    });
    expect(parcial!.despues).not.toHaveProperty('inicioTentativo');
    expect(completa!.antes).toMatchObject({
      inicioTentativo: '2026-12-07T08:00',
      finTentativo: '2026-12-09T17:00',
    });
    expect(completa!.despues).toMatchObject({
      inicioTentativo: '2026-12-14T08:00',
      finTentativo: '2026-12-16T12:00',
    });
  });

  it('REQ-161: con días ya ejecutados, al mover los que faltan solo cambia el fin', async () => {
    const servicioId = await crearServicio();
    const cuadrillaId = await crearCuadrilla();
    await post(`/servicios/${servicioId}/programar`, {
      ...plan(cuadrillaId, ['2026-12-07', '2026-12-08', '2026-12-09']),
      inicioTentativo: '2026-12-07T08:00',
      finTentativo: '2026-12-09T17:00',
    }).expect(201);
    const [hecho, segundo, tercero] = await diasDe(servicioId);
    await prisma.servicioDia.update({ where: { id: hecho!.id }, data: { estado: 'EJECUTADO' } });
    await post(`/servicios/${servicioId}/reprogramar`, {
      dias: [
        { diaId: segundo!.id, fecha: '2026-12-11' },
        { diaId: tercero!.id, fecha: '2026-12-12' },
      ],
      ...acuerdo(),
    }).expect(201);
    expect(await rangoDe(servicioId)).toEqual([
      '2026-12-07T13:00:00.000Z',
      '2026-12-12T22:00:00.000Z',
    ]);
  });

  it('REQ-161: reprogramar el único día del servicio también mueve su rango', async () => {
    const servicioId = await crearServicio();
    const cuadrillaId = await crearCuadrilla();
    await post(`/servicios/${servicioId}/programar`, {
      ...plan(cuadrillaId, ['2026-12-07']),
      inicioTentativo: '2026-12-07T08:00',
      finTentativo: '2026-12-07T17:00',
    }).expect(201);
    const [unico] = await diasDe(servicioId);
    await post(`/servicios/${servicioId}/dias/${unico!.id}/reprogramar`, {
      fecha: '2026-12-11',
      ...acuerdo(),
    }).expect(201);
    expect(await rangoDe(servicioId)).toEqual([
      '2026-12-11T13:00:00.000Z',
      '2026-12-11T22:00:00.000Z',
    ]);
  });

  it('REQ-161: si una fecha no es válida no se mueve ningún día', async () => {
    const servicioId = await crearServicio();
    const cuadrillaId = await crearCuadrilla();
    await post(
      `/servicios/${servicioId}/programar`,
      plan(cuadrillaId, ['2026-12-07', '2026-12-08', '2026-12-09']),
    ).expect(201);
    const [primero, segundo] = await diasDe(servicioId);
    const intentar = (dias: object[] | undefined, extra: object = {}) =>
      post(`/servicios/${servicioId}/reprogramar`, { dias, ...acuerdo(), ...extra });

    const ocupada = await intentar([
      { diaId: primero!.id, fecha: '2026-12-11' },
      { diaId: segundo!.id, fecha: '2026-12-09' },
    ]).expect(400);
    expect(ocupada.body.message).toMatch(/ya tiene programado el día 09\/12/);
    const repetida = await intentar([
      { diaId: primero!.id, fecha: '2026-12-11' },
      { diaId: segundo!.id, fecha: '2026-12-11' },
    ]).expect(400);
    expect(repetida.body.message).toMatch(/misma fecha \(11\/12\)/);
    await intentar([
      { diaId: primero!.id, fecha: '2026-12-11' },
      { diaId: primero!.id, fecha: '2026-12-12' },
    ]).expect(400);
    await intentar([]).expect(400);
    await intentar(undefined).expect(400);
    // Los días y la fecha suelta no van juntos: sería ambiguo qué se mueve.
    await intentar([{ diaId: primero!.id, fecha: '2026-12-11' }], {
      fechaProgramada: '2026-12-12',
    }).expect(400);

    // El día de otro servicio no se toca.
    const otro = await crearServicio();
    await post(`/servicios/${otro}/programar`, plan(cuadrillaId, ['2026-12-07'])).expect(201);
    const [ajeno] = await diasDe(otro);
    await intentar([
      { diaId: primero!.id, fecha: '2026-12-11' },
      { diaId: ajeno!.id, fecha: '2026-12-12' },
    ]).expect(404);

    expect(vigentes(await diasDe(servicioId)).map((d) => d.fecha.slice(0, 10))).toEqual([
      '2026-12-07',
      '2026-12-08',
      '2026-12-09',
    ]);
    const servicio = await prisma.servicio.findUniqueOrThrow({ where: { id: servicioId } });
    expect(servicio.reprogramaciones).toBe(0);
    expect(servicio.estado).toBe('PROGRAMADO');
  });

  it('agrega un día con motivo y anula un día pendiente; el único día no se anula', async () => {
    const servicioId = await crearServicio();
    const cuadrillaId = await crearCuadrilla();
    await post(`/servicios/${servicioId}/programar`, plan(cuadrillaId, ['2026-12-02'])).expect(201);

    const [unico] = await diasDe(servicioId);
    const solo = await post(`/servicios/${servicioId}/dias/${unico!.id}/anular`, {
      motivo: 'No se necesita',
    }).expect(409);
    expect(solo.body.message).toMatch(/quita la programación/);

    await post(`/servicios/${servicioId}/dias`, {
      fecha: '2026-12-02',
      horaInicio: '08:00',
      horaFin: '12:00',
      motivo: 'Día repetido',
    }).expect(400);
    const agregado = await post(`/servicios/${servicioId}/dias`, {
      fecha: '2026-12-05',
      horaInicio: '08:00',
      horaFin: '16:00',
      motivo: 'El trabajo necesita un día más',
    }).expect(201);
    expect(agregado.body.dia).toMatchObject({ numero: 2, estado: 'PROGRAMADO' });
    let servicio = await prisma.servicio.findUniqueOrThrow({ where: { id: servicioId } });
    expect(servicio.diasRequeridos).toBe(2);
    expect(servicio.reprogramaciones).toBe(0); // agregar no es reprogramar
    expect(Number(servicio.duracionHoras)).toBe(12);

    const anulado = await post(`/servicios/${servicioId}/dias/${unico!.id}/anular`, {
      motivo: 'Se adelantó el trabajo',
    }).expect(201);
    expect(anulado.body).toMatchObject({
      estado: 'ANULADO',
      motivoAnulacion: 'Se adelantó el trabajo',
    });
    servicio = await prisma.servicio.findUniqueOrThrow({ where: { id: servicioId } });
    expect(servicio.diasRequeridos).toBe(1);
    expect(servicio.fechaProgramada?.toISOString().slice(0, 10)).toBe('2026-12-05');
    const dias = await diasDe(servicioId);
    expect(vigentes(dias).map((d) => [d.numero, d.fecha.slice(0, 10)])).toEqual([
      [1, '2026-12-05'],
    ]);
    expect(
      await prisma.bitacora.count({
        where: { entidad: 'ServicioDia', entidadId: String(unico!.id), accion: 'ANULAR' },
      }),
    ).toBe(1);
  });

  // ───────────── Ejecución por días ─────────────

  it('cerrar un día deja el servicio en ejecución; el último día lo culmina y empieza el reloj de 12 h', async () => {
    const servicioId = await crearServicio();
    const cuadrillaId = await crearCuadrilla();
    await post(
      `/servicios/${servicioId}/programar`,
      plan(cuadrillaId, ['2026-12-02', '2026-12-04']),
    ).expect(201);
    const hace = (horas: number) => new Date(Date.now() - horas * 3_600_000).toISOString();

    const primerInicio = hace(6);
    await post(`/servicios/${servicioId}/iniciar`, { fechaHora: primerInicio }).expect(201);
    // Con un día en curso no se inicia otro.
    await post(`/servicios/${servicioId}/iniciar`, {}).expect(409);
    const primerCierre = await post(`/servicios/${servicioId}/culminar`, {
      fechaHora: hace(5),
    }).expect(201);
    expect(primerCierre.body).toMatchObject({
      estado: 'PROGRAMADO',
      culminadoEn: null,
      plazoValorizacion: null,
      diaCerrado: { numero: 1, total: 2 },
      diasPorTrabajar: 1,
    });

    await post(`/servicios/${servicioId}/iniciar`, { fechaHora: hace(3) }).expect(201);
    const cierreFinal = hace(1);
    const final = await post(`/servicios/${servicioId}/culminar`, {
      fechaHora: cierreFinal,
    }).expect(201);
    expect(final.body.estado).toBe('EJECUTADO');
    expect(final.body.culminadoEn).toBe(cierreFinal);
    expect(new Date(final.body.plazoValorizacion).getTime()).toBe(
      new Date(cierreFinal).getTime() + 12 * 3_600_000,
    );
    // El inicio real del servicio es el del primer día.
    expect(final.body.inicioReal).toBe(primerInicio);

    const dias = await diasDe(servicioId);
    expect(dias.map((d) => d.estado)).toEqual(['EJECUTADO', 'EJECUTADO']);
    expect(dias[1]!.finReal).toBe(cierreFinal);
    await post(`/servicios/${servicioId}/culminar`, {}).expect(409);
  });

  it('anular el último día pendiente culmina el servicio con el cierre del último día trabajado', async () => {
    const servicioId = await crearServicio();
    const cuadrillaId = await crearCuadrilla();
    await post(
      `/servicios/${servicioId}/programar`,
      plan(cuadrillaId, ['2026-12-02', '2026-12-04']),
    ).expect(201);
    const cierre = new Date(Date.now() - 2 * 3_600_000).toISOString();
    await post(`/servicios/${servicioId}/culminar`, { fechaHora: cierre }).expect(201);
    const [, segundo] = await diasDe(servicioId);
    await post(`/servicios/${servicioId}/dias/${segundo!.id}/anular`, {
      motivo: 'Se terminó en el primer día',
    }).expect(201);
    const servicio = await prisma.servicio.findUniqueOrThrow({ where: { id: servicioId } });
    expect(servicio.estado).toBe('EJECUTADO');
    expect(servicio.culminadoEn?.toISOString()).toBe(cierre);
  });

  // ───────────── Quitar la programación ─────────────

  it('quita la programación (anula los días) de un servicio sin iniciar, pero no de uno iniciado o ejecutado', async () => {
    const cuadrillaId = await crearCuadrilla();
    const programar = async () => {
      const id = await crearServicio();
      await post(`/servicios/${id}/programar`, plan(cuadrillaId, ['2026-12-04'])).expect(201);
      return id;
    };
    const desprogramar = (id: number) =>
      post(`/servicios/${id}/desprogramar`, { motivo: 'Cambio de prioridad' });

    const libre = await programar();
    await desprogramar(libre).expect(201);
    const quitado = await prisma.servicio.findUniqueOrThrow({ where: { id: libre } });
    expect(quitado.estado).toBe('PENDIENTE');
    expect(quitado.cuadrillaId).toBeNull();
    expect(quitado.fechaProgramada).toBeNull();
    expect(quitado.diasRequeridos).toBeNull();
    const [dia] = await diasDe(libre);
    expect(dia).toMatchObject({ estado: 'ANULADO', motivoAnulacion: 'Cambio de prioridad' });

    const iniciado = await programar();
    await post(`/servicios/${iniciado}/iniciar`, {}).expect(201);
    await desprogramar(iniciado).expect(409);

    const ejecutado = await programar();
    await prisma.servicio.update({ where: { id: ejecutado }, data: { estado: 'EJECUTADO' } });
    await desprogramar(ejecutado).expect(409);
  });

  it('cancelar el servicio anula sus días pendientes', async () => {
    const servicioId = await crearServicio();
    const cuadrillaId = await crearCuadrilla();
    await post(
      `/servicios/${servicioId}/programar`,
      plan(cuadrillaId, ['2026-12-02', '2026-12-04']),
    ).expect(201);
    await post(`/servicios/${servicioId}/cancelar`, { motivoId: motivoCancelacion }).expect(201);
    const dias = await diasDe(servicioId);
    expect(dias.map((d) => d.estado)).toEqual(['ANULADO', 'ANULADO']);
  });

  // ───────────── Agenda ─────────────

  it('la agenda devuelve un elemento por día con su número dentro del plan («2/3»)', async () => {
    const servicioId = await crearServicio();
    const cuadrillaId = await crearCuadrilla();
    await post(
      `/servicios/${servicioId}/programar`,
      plan(cuadrillaId, ['2026-12-02', '2026-12-07', '2026-12-09']),
    ).expect(201);
    const agenda = await get(
      `/programacion?desde=2026-12-01&hasta=2026-12-08&cuadrillaId=${cuadrillaId}`,
    ).expect(200);
    expect(
      agenda.body.map(
        (e: { id: number; fechaProgramada: string; dia: { numero: number; total: number } }) => [
          e.id,
          e.fechaProgramada.slice(0, 10),
          `${e.dia.numero}/${e.dia.total}`,
        ],
      ),
    ).toEqual([
      [servicioId, '2026-12-02', '1/3'],
      [servicioId, '2026-12-07', '2/3'],
    ]);
    expect(agenda.body[0]).toMatchObject({ horaProgramada: '08:00', horaFin: '12:00' });
  });

  it('a igual hora, la agenda pone primero la prioridad Alta y al final los sin prioridad', async () => {
    const cuadrillaId = await crearCuadrilla();
    const fecha = '2026-12-10';
    const ids: Record<string, number> = {};
    for (const prioridad of ['BAJA', null, 'ALTA', 'MEDIA'] as const) {
      const id = await crearServicio();
      await post(`/servicios/${id}/programar`, plan(cuadrillaId, [fecha], { prioridad })).expect(
        201,
      );
      ids[prioridad ?? 'SIN'] = id;
    }
    const agenda = await get(
      `/programacion?desde=${fecha}&hasta=${fecha}&cuadrillaId=${cuadrillaId}`,
    ).expect(200);
    expect(agenda.body.map((s: { id: number }) => s.id)).toEqual([
      ids.ALTA,
      ids.MEDIA,
      ids.BAJA,
      ids.SIN,
    ]);
  });

  it('la agenda respeta la base del usuario', async () => {
    const analistaLima = await crearUsuarioConToken(app, prisma, 'ANALISTA', [bases.CTL]);
    const cuadrillaSur = await crearCuadrilla(bases.CTS);
    const servicioSur = await crearServicio({ baseId: bases.CTS });
    await post(`/servicios/${servicioSur}/programar`, plan(cuadrillaSur, ['2026-12-05'])).expect(
      201,
    );

    const agendaGlobal = await get(
      `/programacion?desde=2026-12-05&hasta=2026-12-05&baseId=${bases.CTS}`,
    ).expect(200);
    expect(agendaGlobal.body.map((s: { id: number }) => s.id)).toContain(servicioSur);
    const agendaLima = await get(
      '/programacion?desde=2026-12-05&hasta=2026-12-05',
      analistaLima,
    ).expect(200);
    expect(agendaLima.body.map((s: { id: number }) => s.id)).not.toContain(servicioSur);
  });

  it('la agenda devuelve la ejecución real de cada día para el Gantt proyectado vs. real', async () => {
    const cuadrillaId = await crearCuadrilla();
    const ejecutado = await crearServicio();
    const sinIniciar = await crearServicio();
    for (const id of [ejecutado, sinIniciar]) {
      await post(`/servicios/${id}/programar`, plan(cuadrillaId, ['2026-12-07'])).expect(201);
    }
    const inicio = new Date('2026-12-07T14:00:00.000Z');
    const fin = new Date('2026-12-08T16:30:00.000Z');
    await prisma.servicioDia.updateMany({
      where: { servicioId: ejecutado },
      data: { estado: 'EJECUTADO', inicioReal: inicio, finReal: fin },
    });

    const agenda = await get(
      `/programacion?desde=2026-12-07&hasta=2026-12-07&cuadrillaId=${cuadrillaId}`,
    ).expect(200);
    const porId = new Map(
      (agenda.body as { id: number; inicioReal: string | null; culminadoEn: string | null }[]).map(
        (s) => [s.id, s],
      ),
    );
    expect(porId.get(ejecutado)).toMatchObject({
      inicioReal: inicio.toISOString(),
      culminadoEn: fin.toISOString(),
      dia: { estado: 'EJECUTADO' },
    });
    expect(porId.get(sinIniciar)).toMatchObject({ inicioReal: null, culminadoEn: null });
  });

  it('respeta el permiso de base al programar y al ver los días', async () => {
    const analistaLima = await crearUsuarioConToken(app, prisma, 'ANALISTA', [bases.CTL]);
    const servicioSur = await crearServicio({ baseId: bases.CTS });
    const cuadrillaSur = await crearCuadrilla(bases.CTS);
    await post(
      `/servicios/${servicioSur}/programar`,
      plan(cuadrillaSur, ['2026-12-06']),
      analistaLima,
    ).expect(403);
    await get(`/servicios/${servicioSur}/dias`, analistaLima).expect(404);
  });
});
