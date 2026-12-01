import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { asegurarBases, crearApp, crearUsuarioConToken, unico } from './util.js';

/** Módulo Operaciones (REQ-052): alta guiada del servicio. */
describe('Operaciones: alta guiada del servicio', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let bases: Record<'CTN' | 'CTL' | 'CTS', number>;
  let coordinacion: Awaited<ReturnType<typeof crearUsuarioConToken>>;

  const DIA = (texto: string) => new Date(`${texto}T00:00:00.000Z`);
  let correlativo = Date.now() % 10_000_000;
  /** Código de acta con la forma de Solgas: identificador + servicio + activo + base + 8 dígitos. */
  const acta = (identificador: string, servicio = 'MPV', activo = 'INT', base = 'CTL') =>
    `${identificador}${servicio}${activo}${base}${String(correlativo++).padStart(8, '0')}`;

  beforeAll(async () => {
    ({ app, prisma } = await crearApp());
    bases = await asegurarBases(prisma);
    // Parámetros de cálculo (en la BD de pruebas no corre el seed).
    for (const [clave, grupo, nombre, tipo, valor] of [
      ['FACTOR_RENTABILIDAD', 'calculo', 'Factor', 'NUMERO', '1.3'],
      ['IGV', 'calculo', 'IGV', 'PORCENTAJE', '18'],
      ['FORMATO_COTIZACION', 'cotizacion', 'Formato', 'TEXTO', 'CTC-{BASE}-{AAAA}-{NNN}'],
    ] as const) {
      await prisma.parametro.upsert({
        where: { clave },
        update: { valor },
        create: { clave, grupo, nombre, tipo, valor },
      });
    }
    await prisma.tipoCambio.upsert({
      where: { fecha: DIA('2026-01-01') },
      update: {},
      create: { fecha: DIA('2026-01-01'), compra: 3.7, venta: 3.8, fuente: 'MANUAL' },
    });
    coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
  });

  afterAll(async () => {
    await app.close();
  });

  async function crearPartida(monto: number) {
    return prisma.partida.create({
      data: {
        codigo: unico('PT').toUpperCase(),
        descripcion: `Partida ${monto}`,
        unidad: 'UND',
        tarifas: { create: { monto, moneda: 'USD', vigenteDesde: DIA('2025-01-01') } },
      },
    });
  }

  /**
   * Actividad con ayuda memoria por capacidad:
   * - `chica`: tanques de hasta 600 gal, 1 por tanque.
   * - `grande`: tanques de 601 a 2000 gal, 1 por tanque.
   * - `general`: cualquier capacidad, 2 una sola vez (no por tanque), obligatoria.
   */
  async function crearActividad(opciones: { usaSerieTanque?: boolean; sinAyuda?: boolean } = {}) {
    const actividad = await prisma.actividadPrincipal.create({
      data: {
        codigo: unico('ACT').toUpperCase(),
        nombre: 'Actividad de prueba',
        usaSerieTanque: opciones.usaSerieTanque ?? false,
      },
    });
    if (opciones.sinAyuda) return { actividad, chica: null, grande: null, general: null };
    const [chica, grande, general] = await Promise.all([
      crearPartida(10),
      crearPartida(20),
      crearPartida(5),
    ]);
    await prisma.actividadPartida.createMany({
      data: [
        { actividadId: actividad.id, partidaId: chica.id, capacidadMaxGal: 600 },
        {
          actividadId: actividad.id,
          partidaId: grande.id,
          capacidadMinGal: 601,
          capacidadMaxGal: 2000,
        },
        {
          actividadId: actividad.id,
          partidaId: general.id,
          cantidadSugerida: 2,
          porTanque: false,
          obligatoria: true,
        },
      ],
    });
    return { actividad, chica, grande, general };
  }

  /** Instalación con dos tanques de 500 gal y uno de 1000 gal. */
  async function crearInstalacion(baseId = bases.CTL) {
    const sufijo = Date.now().toString(36).toUpperCase().slice(-5);
    const instalacion = await prisma.instalacion.create({
      data: {
        numero: unico('INS'),
        razonSocial: 'Cliente de prueba',
        baseId,
        tanques: {
          create: [
            { serie: `TA${sufijo}`, capacidadGal: 500 },
            { serie: `TB${sufijo}`, capacidadGal: 500 },
            { serie: `TC${sufijo}`, capacidadGal: 1000 },
          ],
        },
      },
      include: { tanques: { orderBy: { serie: 'asc' } } },
    });
    return instalacion;
  }

  async function crearServicio(datos: {
    instalacionId: number;
    actividadId: number;
    baseId?: number;
    codigoActa?: string;
    tanqueId?: number | null;
  }) {
    return prisma.servicio.create({
      data: {
        instalacionId: datos.instalacionId,
        actividadId: datos.actividadId,
        baseId: datos.baseId ?? bases.CTL,
        tanqueId: datos.tanqueId ?? null,
        codigoActa:
          datos.codigoActa ??
          acta(
            unico('X')
              .replace(/[^A-Z0-9]/gi, '')
              .toUpperCase(),
          ),
        fechaAsignacion: DIA('2026-11-01'),
        fechaLimite: DIA('2026-12-31'),
      },
    });
  }

  it('lista las actas sin ficha de la instalación, agrupadas por actividad', async () => {
    const instalacion = await crearInstalacion();
    const [tanqueA] = instalacion.tanques;
    const valvulas = await crearActividad({ usaSerieTanque: true });
    const preventivo = await crearActividad();

    // Acta de tanque sin tanque guardado: el tanque se sugiere por la serie del acta.
    const deTanque = await crearServicio({
      instalacionId: instalacion.id,
      actividadId: valvulas.actividad.id,
      codigoActa: acta(tanqueA!.serie, 'CVL', 'TNQ', 'CTS'),
    });
    const sinFicha = await crearServicio({
      instalacionId: instalacion.id,
      actividadId: preventivo.actividad.id,
    });
    const anulado = await crearServicio({
      instalacionId: instalacion.id,
      actividadId: preventivo.actividad.id,
    });
    await prisma.servicio.update({
      where: { id: anulado.id },
      data: { anuladoEn: new Date(), motivoAnulacion: 'Prueba' },
    });
    const conFicha = await crearServicio({
      instalacionId: instalacion.id,
      actividadId: preventivo.actividad.id,
    });
    await request(app.getHttpServer())
      .post(`/api/servicios/${conFicha.id}/valorizacion`)
      .set(coordinacion.auth)
      .send({})
      .expect(201);

    const respuesta = await request(app.getHttpServer())
      .get(`/api/operaciones/instalaciones/${instalacion.id}/actas-sin-ficha`)
      .set(coordinacion.auth)
      .expect(200);
    const grupos = respuesta.body as {
      actividad: { id: number };
      actas: {
        servicioId: number;
        tanque: { id: number; capacidadGal: string } | null;
        tanqueSugerido: boolean;
        baseSugerida: { codigo: string } | null;
        identificador: string | null;
      }[];
    }[];
    expect(grupos.map((g) => g.actividad.id).sort()).toEqual(
      [valvulas.actividad.id, preventivo.actividad.id].sort(),
    );
    const actasPreventivo = grupos.find((g) => g.actividad.id === preventivo.actividad.id)!.actas;
    expect(actasPreventivo.map((a) => a.servicioId)).toEqual([sinFicha.id]);
    const [actaTanque] = grupos.find((g) => g.actividad.id === valvulas.actividad.id)!.actas;
    expect(actaTanque).toMatchObject({
      servicioId: deTanque.id,
      tanqueSugerido: true,
      identificador: tanqueA!.serie,
      baseSugerida: { codigo: 'CTS' },
    });
    expect(actaTanque!.tanque?.id).toBe(tanqueA!.id);
    expect(Number(actaTanque!.tanque?.capacidadGal)).toBe(500);
  });

  it('propone la ayuda memoria por capacidad sin grabar nada', async () => {
    const instalacion = await crearInstalacion();
    const { actividad, chica, grande, general } = await crearActividad();
    const [tanque500, , tanque1000] = instalacion.tanques;
    const cantidades = (partidas: { partidaId: number; cantidadPropuesta: string }[]) =>
      Object.fromEntries(partidas.map((p) => [p.partidaId, Number(p.cantidadPropuesta)]));

    // Con el tanque del acta (500 gal): la partida chica y la general.
    const deTanque = await request(app.getHttpServer())
      .get('/api/operaciones/ayuda-memoria')
      .query({ actividadId: actividad.id, instalacionId: instalacion.id, tanqueId: tanque500!.id })
      .set(coordinacion.auth)
      .expect(200);
    expect(cantidades(deTanque.body.partidas)).toEqual({ [chica!.id]: 1, [general!.id]: 2 });

    const grande1000 = await request(app.getHttpServer())
      .get('/api/operaciones/ayuda-memoria')
      .query({ actividadId: actividad.id, instalacionId: instalacion.id, tanqueId: tanque1000!.id })
      .set(coordinacion.auth)
      .expect(200);
    expect(cantidades(grande1000.body.partidas)).toEqual({ [grande!.id]: 1, [general!.id]: 2 });

    // Sin tanque: todos los de la instalación (2 de 500 y 1 de 1000).
    const todos = await request(app.getHttpServer())
      .get('/api/operaciones/ayuda-memoria')
      .query({ actividadId: actividad.id, instalacionId: instalacion.id })
      .set(coordinacion.auth)
      .expect(200);
    expect(cantidades(todos.body.partidas)).toEqual({
      [chica!.id]: 2,
      [grande!.id]: 1,
      [general!.id]: 2,
    });
    expect(todos.body.grupos).toHaveLength(2);
    const general2 = (todos.body.partidas as { partidaId: number; obligatoria: boolean }[]).find(
      (p) => p.partidaId === general!.id,
    );
    expect(general2?.obligatoria).toBe(true);

    // Un tanque de otra instalación no vale.
    const otra = await crearInstalacion();
    await request(app.getHttpServer())
      .get('/api/operaciones/ayuda-memoria')
      .query({
        actividadId: actividad.id,
        instalacionId: instalacion.id,
        tanqueId: otra.tanques[0]!.id,
      })
      .set(coordinacion.auth)
      .expect(400);

    // No graba sugerencias ni versiones.
    expect(
      await prisma.sugerenciaPartida.count({
        where: { partidaId: { in: [chica!.id, grande!.id, general!.id] } },
      }),
    ).toBe(0);
  });

  it('arma varias fichas en una transacción con las actividades secundarias marcadas', async () => {
    const instalacion = await crearInstalacion();
    const [tanque500] = instalacion.tanques;
    const valvulas = await crearActividad({ usaSerieTanque: true });
    const preventivo = await crearActividad();
    const deTanque = await crearServicio({
      instalacionId: instalacion.id,
      actividadId: valvulas.actividad.id,
      codigoActa: acta(tanque500!.serie, 'CVL', 'TNQ'),
    });
    const deInstalacion = await crearServicio({
      instalacionId: instalacion.id,
      actividadId: preventivo.actividad.id,
    });

    const respuesta = await request(app.getHttpServer())
      .post('/api/operaciones/fichas')
      .set(coordinacion.auth)
      .send({
        instalacionId: instalacion.id,
        fichas: [
          {
            servicioId: deTanque.id,
            tanqueId: tanque500!.id,
            // Se marca la chica con cantidad corregida; la general queda sin marcar.
            partidas: [{ partidaId: valvulas.chica!.id, cantidad: 3 }],
          },
          {
            servicioId: deInstalacion.id,
            partidas: [
              { partidaId: preventivo.grande!.id, cantidad: 1 },
              { partidaId: preventivo.general!.id, cantidad: 2 },
            ],
          },
        ],
      })
      .expect(201);
    const creadas = respuesta.body as {
      servicioId: number;
      versionId: number;
      codigoActa: string;
    }[];
    expect(creadas.map((c) => c.servicioId)).toEqual([deTanque.id, deInstalacion.id]);
    expect(creadas[0]!.codigoActa).toBe(deTanque.codigoActa);

    // El tanque del acta queda guardado en el servicio.
    const servicioTanque = await prisma.servicio.findUniqueOrThrow({ where: { id: deTanque.id } });
    expect(servicioTanque.tanqueId).toBe(tanque500!.id);

    const version1 = await prisma.versionValorizacion.findUniqueOrThrow({
      where: { id: creadas[0]!.versionId },
      include: { lineas: true, sugerencias: true },
    });
    expect(version1.estado).toBe('BORRADOR');
    expect(version1.lineas).toHaveLength(1);
    expect(version1.lineas[0]).toMatchObject({
      seccion: 'ACTIVIDAD_SECUNDARIA',
      origen: 'SUGERIDA',
      partidaId: valvulas.chica!.id,
    });
    expect(Number(version1.lineas[0]!.cantidad)).toBe(3);
    expect(Number(version1.lineas[0]!.precioUnitario)).toBe(10);
    expect(Number(version1.ingresoUsd)).toBe(30);
    // Trazabilidad de REQ-035: lo propuesto y lo aceptado.
    const porPartida = new Map(version1.sugerencias.map((s) => [s.partidaId, s]));
    expect(porPartida.get(valvulas.chica!.id)).toMatchObject({ aceptada: true });
    expect(Number(porPartida.get(valvulas.chica!.id)!.cantidadPropuesta)).toBe(1);
    expect(Number(porPartida.get(valvulas.chica!.id)!.cantidadAceptada)).toBe(3);
    expect(porPartida.get(valvulas.general!.id)).toMatchObject({
      aceptada: false,
      usuarioId: coordinacion.id,
    });
    expect(porPartida.has(valvulas.grande!.id)).toBe(false);

    const version2 = await prisma.versionValorizacion.findUniqueOrThrow({
      where: { id: creadas[1]!.versionId },
      include: { lineas: true, sugerencias: true },
    });
    expect(version2.lineas.map((l) => l.partidaId).sort()).toEqual(
      [preventivo.grande!.id, preventivo.general!.id].sort(),
    );
    expect(Number(version2.ingresoUsd)).toBe(30);
    expect(version2.sugerencias.find((s) => s.partidaId === preventivo.chica!.id)?.aceptada).toBe(
      false,
    );

    // La ficha creada ya no aparece como acta sin ficha.
    const sinFicha = await request(app.getHttpServer())
      .get(`/api/operaciones/instalaciones/${instalacion.id}/actas-sin-ficha`)
      .set(coordinacion.auth)
      .expect(200);
    expect(sinFicha.body).toEqual([]);
  });

  it('registra un acta pegada a mano con su tanque y abre su ficha', async () => {
    const instalacion = await crearInstalacion();
    const [, , tanque1000] = instalacion.tanques;
    const rotacion = await crearActividad({ usaSerieTanque: true });
    const codigoActa = acta(`${tanque1000!.serie}A_`, 'ROT', 'TNQ', 'CTN').toLowerCase();

    const respuesta = await request(app.getHttpServer())
      .post('/api/operaciones/fichas')
      .set(coordinacion.auth)
      .send({
        instalacionId: instalacion.id,
        fichas: [
          {
            codigoActa: ` ${codigoActa} `,
            actividadId: rotacion.actividad.id,
            baseId: bases.CTN,
            fechaLimite: '2027-01-31',
            partidas: [{ partidaId: rotacion.grande!.id, cantidad: 1 }],
          },
        ],
      })
      .expect(201);
    const [creada] = respuesta.body as { servicioId: number; versionId: number }[];
    const servicio = await prisma.servicio.findUniqueOrThrow({
      where: { id: creada!.servicioId },
      include: { versiones: { include: { lineas: true } } },
    });
    expect(servicio.codigoActa).toBe(codigoActa.toUpperCase());
    expect(servicio.baseId).toBe(bases.CTN);
    // Del identificador del acta (serie + sufijo) se toma el tanque.
    expect(servicio.tanqueId).toBe(tanque1000!.id);
    expect(servicio.versiones).toHaveLength(1);
    expect(servicio.versiones[0]!.lineas.map((l) => l.partidaId)).toEqual([rotacion.grande!.id]);

    // El mismo código no se repite.
    const repetido = await request(app.getHttpServer())
      .post('/api/operaciones/fichas')
      .set(coordinacion.auth)
      .send({
        instalacionId: instalacion.id,
        fichas: [
          {
            codigoActa,
            actividadId: rotacion.actividad.id,
            baseId: bases.CTN,
            tanqueId: tanque1000!.id,
            fechaLimite: '2027-01-31',
            partidas: [],
          },
        ],
      })
      .expect(409);
    expect(repetido.body.message).toContain('Ya existe un servicio con el código de acta');
  });

  it('responde 409 si el acta ya tiene ficha y no deja nada a medias', async () => {
    const instalacion = await crearInstalacion();
    const { actividad, general } = await crearActividad();
    const libre = await crearServicio({ instalacionId: instalacion.id, actividadId: actividad.id });
    const conFicha = await crearServicio({
      instalacionId: instalacion.id,
      actividadId: actividad.id,
    });
    await request(app.getHttpServer())
      .post(`/api/servicios/${conFicha.id}/valorizacion`)
      .set(coordinacion.auth)
      .send({})
      .expect(201);

    const respuesta = await request(app.getHttpServer())
      .post('/api/operaciones/fichas')
      .set(coordinacion.auth)
      .send({
        instalacionId: instalacion.id,
        fichas: [
          { servicioId: libre.id, partidas: [{ partidaId: general!.id, cantidad: 2 }] },
          { servicioId: conFicha.id, partidas: [] },
        ],
      })
      .expect(409);
    expect(respuesta.body.message).toBe(
      `Acta ${conFicha.codigoActa}: ya tiene ficha; ábrela desde la bolsa de servicios`,
    );
    // La transacción se deshizo: la primera acta sigue sin ficha.
    expect(await prisma.versionValorizacion.count({ where: { servicioId: libre.id } })).toBe(0);
  });

  it('valida la instalación, el tanque y las partidas de cada acta', async () => {
    const instalacion = await crearInstalacion();
    const otra = await crearInstalacion();
    const valvulas = await crearActividad({ usaSerieTanque: true });
    const ajeno = await crearServicio({
      instalacionId: otra.id,
      actividadId: valvulas.actividad.id,
      tanqueId: otra.tanques[0]!.id,
    });
    await request(app.getHttpServer())
      .post('/api/operaciones/fichas')
      .set(coordinacion.auth)
      .send({ instalacionId: instalacion.id, fichas: [{ servicioId: ajeno.id, partidas: [] }] })
      .expect(400);

    // Actividad de tanque sin tanque: hay que elegirlo o registrarlo.
    const sinTanque = await crearServicio({
      instalacionId: instalacion.id,
      actividadId: valvulas.actividad.id,
    });
    const sinTanqueRespuesta = await request(app.getHttpServer())
      .post('/api/operaciones/fichas')
      .set(coordinacion.auth)
      .send({ instalacionId: instalacion.id, fichas: [{ servicioId: sinTanque.id, partidas: [] }] })
      .expect(400);
    expect(sinTanqueRespuesta.body.message).toContain('tanque');

    // Una partida que no está en la ayuda memoria (la grande no aplica a 500 gal).
    const ajena = await request(app.getHttpServer())
      .post('/api/operaciones/fichas')
      .set(coordinacion.auth)
      .send({
        instalacionId: instalacion.id,
        fichas: [
          {
            servicioId: sinTanque.id,
            tanqueId: instalacion.tanques[0]!.id,
            partidas: [{ partidaId: valvulas.grande!.id, cantidad: 1 }],
          },
        ],
      })
      .expect(400);
    expect(ajena.body.message).toContain('ayuda memoria');
    expect(await prisma.versionValorizacion.count({ where: { servicioId: sinTanque.id } })).toBe(0);

    // Un acta nueva sin código: el error apunta al campo.
    const sinCodigo = await request(app.getHttpServer())
      .post('/api/operaciones/fichas')
      .set(coordinacion.auth)
      .send({
        instalacionId: instalacion.id,
        fichas: [
          {
            actividadId: valvulas.actividad.id,
            baseId: bases.CTL,
            fechaLimite: '2027-01-31',
            partidas: [],
          },
        ],
      })
      .expect(400);
    expect(sinCodigo.body.message).toMatch(/^fichas\.0\.codigoActa: /);
  });

  it('respeta los roles y las bases del usuario', async () => {
    const instalacionSur = await crearInstalacion(bases.CTS);
    const { actividad } = await crearActividad();
    const servicioSur = await crearServicio({
      instalacionId: instalacionSur.id,
      actividadId: actividad.id,
      baseId: bases.CTS,
    });
    const analistaLima = await crearUsuarioConToken(app, prisma, 'ANALISTA', [bases.CTL]);
    const administracion = await crearUsuarioConToken(app, prisma, 'ADMINISTRACION');

    await request(app.getHttpServer())
      .get(`/api/operaciones/instalaciones/${instalacionSur.id}/actas-sin-ficha`)
      .set(administracion.auth)
      .expect(403);
    await request(app.getHttpServer())
      .get(`/api/operaciones/instalaciones/${instalacionSur.id}/actas-sin-ficha`)
      .set(analistaLima.auth)
      .expect(404);
    await request(app.getHttpServer())
      .post('/api/operaciones/fichas')
      .set(analistaLima.auth)
      .send({
        instalacionId: instalacionSur.id,
        fichas: [{ servicioId: servicioSur.id, partidas: [] }],
      })
      .expect(403);

    // Un acta pegada a mano con base Sur tampoco.
    const instalacionLima = await crearInstalacion(bases.CTL);
    await request(app.getHttpServer())
      .post('/api/operaciones/fichas')
      .set(analistaLima.auth)
      .send({
        instalacionId: instalacionLima.id,
        fichas: [
          {
            codigoActa: acta('12345678', 'MPV', 'INT', 'CTS'),
            actividadId: actividad.id,
            baseId: bases.CTS,
            fechaLimite: '2027-01-31',
            partidas: [],
          },
        ],
      })
      .expect(403);
    expect(await prisma.versionValorizacion.count({ where: { servicioId: servicioSur.id } })).toBe(
      0,
    );
  });

  it('«Otros» no tiene ayuda memoria: la ficha se abre sin líneas', async () => {
    const instalacion = await crearInstalacion();
    const { actividad } = await crearActividad({ sinAyuda: true });
    const servicio = await crearServicio({
      instalacionId: instalacion.id,
      actividadId: actividad.id,
    });

    const ayuda = await request(app.getHttpServer())
      .get('/api/operaciones/ayuda-memoria')
      .query({ actividadId: actividad.id, instalacionId: instalacion.id })
      .set(coordinacion.auth)
      .expect(200);
    expect(ayuda.body.partidas).toEqual([]);

    const respuesta = await request(app.getHttpServer())
      .post('/api/operaciones/fichas')
      .set(coordinacion.auth)
      .send({ instalacionId: instalacion.id, fichas: [{ servicioId: servicio.id, partidas: [] }] })
      .expect(201);
    const version = await prisma.versionValorizacion.findUniqueOrThrow({
      where: { id: respuesta.body[0].versionId },
      include: { lineas: true, sugerencias: true },
    });
    expect(version.estado).toBe('BORRADOR');
    expect(version.lineas).toHaveLength(0);
    expect(version.sugerencias).toHaveLength(0);

    // Un acta de «Otros» pegada a mano sin fecha límite (REQ-054: es opcional).
    const sinFecha = await request(app.getHttpServer())
      .post('/api/operaciones/fichas')
      .set(coordinacion.auth)
      .send({
        instalacionId: instalacion.id,
        fichas: [
          {
            codigoActa: acta('60000001', 'OTS', 'INT', 'CTL'),
            actividadId: actividad.id,
            baseId: bases.CTL,
            partidas: [],
          },
        ],
      })
      .expect(201);
    const pegado = await prisma.servicio.findUniqueOrThrow({
      where: { id: sinFecha.body[0].servicioId },
    });
    expect(pegado.fechaLimite).toBeNull();
  });

  it('lista al final las actas sin fecha límite', async () => {
    const instalacion = await crearInstalacion();
    const { actividad } = await crearActividad();
    const sinFecha = await crearServicio({
      instalacionId: instalacion.id,
      actividadId: actividad.id,
    });
    await prisma.servicio.update({ where: { id: sinFecha.id }, data: { fechaLimite: null } });
    const conFecha = await crearServicio({
      instalacionId: instalacion.id,
      actividadId: actividad.id,
    });
    const respuesta = await request(app.getHttpServer())
      .get(`/api/operaciones/instalaciones/${instalacion.id}/actas-sin-ficha`)
      .set(coordinacion.auth)
      .expect(200);
    const [grupo] = respuesta.body as {
      actas: { servicioId: number; fechaLimite: string | null }[];
    }[];
    expect(grupo!.actas.map((a) => a.servicioId)).toEqual([conFecha.id, sinFecha.id]);
    expect(grupo!.actas[1]!.fechaLimite).toBeNull();
  });
});
