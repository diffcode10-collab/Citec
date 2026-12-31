import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { hoyEnLima } from '../src/tipo-cambio/tipo-cambio.module.js';
import { asegurarBases, crearApp, crearItemCatalogo, crearUsuarioConToken, unico } from './util.js';

describe('Servicios (registro, estados y bolsa)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let bases: Record<'CTN' | 'CTL' | 'CTS', number>;

  beforeAll(async () => {
    ({ app, prisma } = await crearApp());
    bases = await asegurarBases(prisma);
    // Programar exige el horario contractual: no se depende de que otro archivo lo haya cargado.
    for (const [clave, nombre, valor] of [
      ['HORA_INICIO_CONTRACTUAL', 'Inicio', '07:00'],
      ['HORA_FIN_CONTRACTUAL', 'Fin', '18:00'],
    ] as const) {
      await prisma.parametro.upsert({
        where: { clave },
        update: {},
        create: { clave, grupo: 'programacion', nombre, tipo: 'TEXTO', valor },
      });
    }
  });

  afterAll(async () => {
    await app.close();
  });

  /** Crea los maestros mínimos para registrar un servicio y devuelve sus ids y códigos. */
  async function escenario(baseId = bases.CTL) {
    const codServ = unico('CS').toUpperCase();
    const activo = unico('AC').toUpperCase();
    const codigoServicioId = await crearItemCatalogo(
      prisma,
      'CODIGO_SERVICIO',
      'Preventivo',
      codServ,
    );
    const activoActaId = await crearItemCatalogo(prisma, 'ACTIVO_ACTA', 'Instalación', activo);
    const actividad = await prisma.actividadPrincipal.create({
      data: {
        codigo: unico('ACT').toUpperCase(),
        nombre: 'Actividad',
        codigoServicioId,
        activoActaId,
      },
    });
    const instalacion = await prisma.instalacion.create({
      data: { numero: unico('INS'), razonSocial: 'Cliente', baseId },
    });
    const motivoReprogramacion = await crearItemCatalogo(
      prisma,
      'MOTIVO_REPROGRAMACION',
      'Cliente',
    );
    const motivoCancelacion = await crearItemCatalogo(prisma, 'MOTIVO_CANCELACION', 'Duplicado');
    const motivoReasignacion = await crearItemCatalogo(prisma, 'MOTIVO_REASIGNACION', 'Carga');
    const base = await prisma.base.findUniqueOrThrow({ where: { id: baseId } });
    return {
      codServ,
      activo,
      actividadId: actividad.id,
      instalacionId: instalacion.id,
      numero: instalacion.numero,
      baseCodigo: base.codigo,
      motivoReprogramacion,
      motivoCancelacion,
      motivoReasignacion,
    };
  }

  /**
   * REQ-057: la reprogramación mueve un día del plan, así que el servicio debe estar programado.
   * Lo programa en un día (asignado el 01/11 para que el día quede dentro del plazo).
   */
  async function programarUnDia(id: number, auth: Record<string, string>, fecha = '2026-12-05') {
    const cuadrilla = await prisma.cuadrilla.create({
      data: { codigo: unico('CU').toUpperCase(), baseId: bases.CTL },
    });
    await prisma.servicio.update({
      where: { id },
      data: { fechaAsignacion: new Date('2026-11-01T00:00:00.000Z') },
    });
    await request(app.getHttpServer())
      .post(`/api/servicios/${id}/programar`)
      .set(auth)
      .send({
        cuadrillaId: cuadrilla.id,
        inicioTentativo: `${fecha}T08:00`,
        finTentativo: `${fecha}T12:00`,
        diasRequeridos: 1,
        dias: [{ fecha, horaInicio: '08:00', horaFin: '12:00' }],
      })
      .expect(201);
  }

  /** Prevalorización cerrada ficticia (v1 PRELIMINAR): sin ella no se reprograma (regla R1). */
  async function crearPreliminar(servicioId: number) {
    await prisma.versionValorizacion.create({
      data: {
        servicioId,
        numero: 1,
        estado: 'PRELIMINAR',
        tipoCambio: 3.8,
        fechaTipoCambio: new Date('2026-01-01T00:00:00.000Z'),
        factorRentabilidad: 1.3,
        cerradoEn: new Date(),
      },
    });
    await prisma.servicio.update({ where: { id: servicioId }, data: { montoPreliminar: 100 } });
  }

  /** Ítem de catálogo con un código fijo (MPV, TNQ…): lo crea si no existe. */
  async function itemFijo(tipo: 'CODIGO_SERVICIO' | 'ACTIVO_ACTA', codigo: string) {
    const item = await prisma.catalogoItem.upsert({
      where: { tipo_codigo: { tipo, codigo } },
      update: { activo: true },
      create: { tipo, codigo, nombre: codigo },
    });
    return item.id;
  }

  let correlativoActa = 0;
  /** 8 dígitos finales distintos en cada corrida (la base de pruebas se comparte). */
  const ochoDigitos = () =>
    String((Date.now() * 10 + correlativoActa++) % 100_000_000).padStart(8, '0');

  it('registra con el código de acta de Solgas tal cual y sugiere base, tanque y código de servicio', async () => {
    const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    const e = await escenario(bases.CTL);
    const serie = `T${String(Date.now()).slice(-7)}`;
    const tanque = await prisma.tanque.create({
      data: { instalacionId: e.instalacionId, serie, capacidadGal: 1000 },
    });
    const mpv = await itemFijo('CODIGO_SERVICIO', 'MPV');
    const tnq = await itemFijo('ACTIVO_ACTA', 'TNQ');
    // Ficticio: serie con sufijo + MPV + TNQ + base Norte + 8 dígitos (llega en minúsculas).
    const codigoActa = `${serie}A_MPVTNQCTN${ochoDigitos()}`;
    const datos = { instalacionId: e.instalacionId, actividadId: e.actividadId };

    const creado = await request(app.getHttpServer())
      .post('/api/servicios')
      .set(coordinacion.auth)
      .send({ ...datos, codigoActa: ` ${codigoActa.toLowerCase()} `, fechaLimite: '2026-12-31' })
      .expect(201);
    // El código se guarda tal cual (solo en mayúsculas): el sistema no lo arma.
    expect(creado.body.codigoActa).toBe(codigoActa);
    expect(creado.body).not.toHaveProperty('ot');
    expect(creado.body.estado).toBe('PENDIENTE');
    // La base sale del acta (Norte), aunque la instalación sea de Lima.
    expect(creado.body.baseId).toBe(bases.CTN);
    expect(creado.body.tanqueId).toBe(tanque.id);
    expect(creado.body.codigoServicioId).toBe(mpv);
    expect(creado.body.activoActaId).toBe(tnq);

    // La base que confirma el usuario prevalece sobre la sugerida.
    const confirmada = await request(app.getHttpServer())
      .post('/api/servicios')
      .set(coordinacion.auth)
      .send({
        ...datos,
        codigoActa: `60001234MPVINTCTN${ochoDigitos()}`,
        baseId: bases.CTS,
        fechaLimite: '2026-12-31',
      })
      .expect(201);
    expect(confirmada.body.baseId).toBe(bases.CTS);

    // Un código que no se puede leer se acepta igual (Solgas manda): base de la instalación.
    const libre = await request(app.getHttpServer())
      .post('/api/servicios')
      .set(coordinacion.auth)
      .send({ ...datos, codigoActa: unico('ACTA-LIBRE'), fechaLimite: '2026-12-31' })
      .expect(201);
    expect(libre.body.baseId).toBe(bases.CTL);
    expect(libre.body.tanqueId).toBeNull();
    const actividad = await prisma.actividadPrincipal.findUniqueOrThrow({
      where: { id: e.actividadId },
    });
    expect(libre.body.codigoServicioId).toBe(actividad.codigoServicioId);
  });

  it('«Otros»: acepta un acta con un código de servicio desconocido y usa el de la actividad', async () => {
    const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    const e = await escenario(bases.CTL);
    const ots = await itemFijo('CODIGO_SERVICIO', 'OTS');
    const int = await itemFijo('ACTIVO_ACTA', 'INT');
    // Como la «Otros» del seed: código de servicio OTS, sin activo fijo ni serie de tanque.
    const otros = await prisma.actividadPrincipal.create({
      data: { codigo: unico('OTROS').toUpperCase(), nombre: 'Otros', codigoServicioId: ots },
    });
    const datos = { instalacionId: e.instalacionId, actividadId: otros.id };
    // `QZX` no existe en el catálogo de códigos de servicio (ficticio).
    expect(
      await prisma.catalogoItem.findFirst({ where: { tipo: 'CODIGO_SERVICIO', codigo: 'QZX' } }),
    ).toBeNull();

    const creado = await request(app.getHttpServer())
      .post('/api/servicios')
      .set(coordinacion.auth)
      .send({
        ...datos,
        codigoActa: `${e.numero}QZXINTCTL${ochoDigitos()}`,
        fechaLimite: '2026-12-31',
      })
      .expect(201);
    expect(creado.body.codigoServicioId).toBe(ots);
    // El activo sí se lee del acta; el tanque no se exige.
    expect(creado.body.activoActaId).toBe(int);
    expect(creado.body.tanqueId).toBeNull();
    expect(creado.body.actividad).toMatchObject({ id: otros.id, nombre: 'Otros' });

    // Si el acta trae un código conocido, manda el del acta.
    const mpv = await itemFijo('CODIGO_SERVICIO', 'MPV');
    const conocido = await request(app.getHttpServer())
      .post('/api/servicios')
      .set(coordinacion.auth)
      .send({
        ...datos,
        codigoActa: `${e.numero}MPVINTCTL${ochoDigitos()}`,
        fechaLimite: '2026-12-31',
      })
      .expect(201);
    expect(conocido.body.codigoServicioId).toBe(mpv);
  });

  it('exige el código de acta (sin espacios, máx. 80)', async () => {
    const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    const e = await escenario();
    const datos = { instalacionId: e.instalacionId, actividadId: e.actividadId };
    const registrar = (cuerpo: object) =>
      request(app.getHttpServer()).post('/api/servicios').set(coordinacion.auth).send(cuerpo);

    const sinCodigo = await registrar({ ...datos, fechaLimite: '2026-12-31' }).expect(400);
    expect(JSON.stringify(sinCodigo.body)).toContain('código de acta');
    await registrar({ ...datos, codigoActa: '   ', fechaLimite: '2026-12-31' }).expect(400);
    const conEspacios = await registrar({
      ...datos,
      codigoActa: '60001234 MPVINTCTL50001234',
      fechaLimite: '2026-12-31',
    }).expect(400);
    expect(JSON.stringify(conEspacios.body)).toContain('no lleva espacios');
    await registrar({ ...datos, codigoActa: 'X'.repeat(81), fechaLimite: '2026-12-31' }).expect(
      400,
    );
    await registrar({ ...datos, codigoActa: unico('ACTA'), fechaLimite: '2026-02-30' }).expect(400);
    // La OT ya no existe: si alguien la envía, se ignora.
    const sinOt = await registrar({
      ...datos,
      codigoActa: unico('ACTA'),
      ot: '12345678',
      fechaLimite: '2026-12-31',
    }).expect(201);
    expect(sinOt.body).not.toHaveProperty('ot');
  });

  it('el código de acta es único: repetido al registrar o al editar → 409', async () => {
    const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    const e = await escenario();
    const datos = { instalacionId: e.instalacionId, actividadId: e.actividadId };
    const codigoActa = `60009999MCPINTCTL${ochoDigitos()}`;
    const primero = await request(app.getHttpServer())
      .post('/api/servicios')
      .set(coordinacion.auth)
      .send({ ...datos, codigoActa, fechaLimite: '2026-12-31' })
      .expect(201);

    // El mismo código (en minúsculas) se normaliza y choca, aunque sea otra instalación.
    const otra = await escenario();
    const repetido = await request(app.getHttpServer())
      .post('/api/servicios')
      .set(coordinacion.auth)
      .send({
        instalacionId: otra.instalacionId,
        actividadId: otra.actividadId,
        codigoActa: codigoActa.toLowerCase(),
        fechaLimite: '2027-01-15',
      })
      .expect(409);
    expect(repetido.body.message).toBe(`Ya existe un servicio con el código de acta ${codigoActa}`);

    // Un servicio anulado conserva su código: nada se borra.
    await request(app.getHttpServer())
      .post(`/api/servicios/${primero.body.id}/anular`)
      .set(coordinacion.auth)
      .send({ motivo: 'Registrado por error' })
      .expect(201);
    await request(app.getHttpServer())
      .post('/api/servicios')
      .set(coordinacion.auth)
      .send({ ...datos, codigoActa, fechaLimite: '2026-12-31' })
      .expect(409);

    const segundo = await request(app.getHttpServer())
      .post('/api/servicios')
      .set(coordinacion.auth)
      .send({ ...datos, codigoActa: unico('ACTA'), fechaLimite: '2026-12-31' })
      .expect(201);
    const edicion = await request(app.getHttpServer())
      .patch(`/api/servicios/${segundo.body.id}`)
      .set(coordinacion.auth)
      .send({ codigoActa })
      .expect(409);
    expect(edicion.body.message).toMatch(/código de acta/);

    // Corregir el propio código (el mismo valor u otro libre) sí se permite.
    await request(app.getHttpServer())
      .patch(`/api/servicios/${segundo.body.id}`)
      .set(coordinacion.auth)
      .send({ codigoActa: segundo.body.codigoActa })
      .expect(200);
    const nuevo = `60009999MCPINTCTL${ochoDigitos()}`;
    const corregido = await request(app.getHttpServer())
      .patch(`/api/servicios/${segundo.body.id}`)
      .set(coordinacion.auth)
      .send({ codigoActa: nuevo.toLowerCase() })
      .expect(200);
    expect(corregido.body.codigoActa).toBe(nuevo);
  });

  it('la edición queda en el historial solo con los campos que cambiaron', async () => {
    const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    const e = await escenario();
    const creado = await request(app.getHttpServer())
      .post('/api/servicios')
      .set(coordinacion.auth)
      .send({
        codigoActa: unico('ACTA'),
        instalacionId: e.instalacionId,
        actividadId: e.actividadId,
        fechaLimite: '2026-12-31',
      })
      .expect(201);

    await request(app.getHttpServer())
      .patch(`/api/servicios/${creado.body.id}`)
      .set(coordinacion.auth)
      .send({ fechaLimite: '2027-01-10', indicaciones: 'Llevar escalera' })
      .expect(200);

    const detalle = await request(app.getHttpServer())
      .get(`/api/servicios/${creado.body.id}`)
      .set(coordinacion.auth)
      .expect(200);
    const edicion = detalle.body.historial.find((h: { tipo: string }) => h.tipo === 'EDICION');
    expect(Object.keys(edicion.despues).sort()).toEqual(['fechaLimite', 'indicaciones']);
    expect(edicion.antes.fechaLimite).toContain('2026-12-31');
    expect(detalle.body).toHaveProperty('horaProgramada');
  });

  it('al editar se corrigen la instalación, la actividad y la fecha de asignación, y queda en el historial (REQ-071)', async () => {
    const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    const e = await escenario();
    const otra = await escenario();
    const creado = await request(app.getHttpServer())
      .post('/api/servicios')
      .set(coordinacion.auth)
      .send({
        codigoActa: unico('ACTA'),
        instalacionId: e.instalacionId,
        actividadId: e.actividadId,
      })
      .expect(201);

    await request(app.getHttpServer())
      .patch(`/api/servicios/${creado.body.id}`)
      .set(coordinacion.auth)
      .send({
        instalacionId: otra.instalacionId,
        actividadId: otra.actividadId,
        fechaAsignacion: '2026-10-01',
      })
      .expect(200);

    const detalle = await request(app.getHttpServer())
      .get(`/api/servicios/${creado.body.id}`)
      .set(coordinacion.auth)
      .expect(200);
    expect(detalle.body.instalacion.id).toBe(otra.instalacionId);
    expect(detalle.body.actividad.id).toBe(otra.actividadId);
    const edicion = detalle.body.historial.find((h: { tipo: string }) => h.tipo === 'EDICION');
    expect(Object.keys(edicion.despues).sort()).toEqual([
      'actividadId',
      'fechaAsignacion',
      'instalacionId',
    ]);

    // Un tanque de otra instalación se rechaza.
    const tanque = await prisma.tanque.create({
      data: { instalacionId: e.instalacionId, serie: unico('TQ'), capacidadGal: 500 },
    });
    await request(app.getHttpServer())
      .patch(`/api/servicios/${creado.body.id}`)
      .set(coordinacion.auth)
      .send({ tanqueId: tanque.id })
      .expect(400);
  });

  it('registra sin fecha límite y el analista la completa sin motivo; luego no se puede vaciar (REQ-054)', async () => {
    const e = await escenario(bases.CTL);
    const analista = await crearUsuarioConToken(app, prisma, 'ANALISTA', [bases.CTL]);
    const creado = await request(app.getHttpServer())
      .post('/api/servicios')
      .set(analista.auth)
      .send({
        codigoActa: unico('ACTA'),
        instalacionId: e.instalacionId,
        actividadId: e.actividadId,
      })
      .expect(201);
    expect(creado.body.fechaLimite).toBeNull();

    // Vacía explícita (como la envía el formulario) también se acepta.
    const vacia = await request(app.getHttpServer())
      .post('/api/servicios')
      .set(analista.auth)
      .send({
        codigoActa: unico('ACTA'),
        instalacionId: e.instalacionId,
        actividadId: e.actividadId,
        fechaLimite: null,
      })
      .expect(201);
    expect(vacia.body.fechaLimite).toBeNull();

    // El analista la completa con la edición normal: no se pide motivo.
    const completado = await request(app.getHttpServer())
      .patch(`/api/servicios/${creado.body.id}`)
      .set(analista.auth)
      .send({ fechaLimite: '2027-02-15' })
      .expect(200);
    expect(completado.body.fechaLimite).toContain('2027-02-15');

    const detalle = await request(app.getHttpServer())
      .get(`/api/servicios/${creado.body.id}`)
      .set(analista.auth)
      .expect(200);
    const edicion = detalle.body.historial.find((h: { tipo: string }) => h.tipo === 'EDICION');
    expect(edicion.antes).toEqual({ fechaLimite: null });
    expect(edicion.despues.fechaLimite).toContain('2027-02-15');

    // Una fecha límite registrada no se puede dejar vacía.
    await request(app.getHttpServer())
      .patch(`/api/servicios/${creado.body.id}`)
      .set(analista.auth)
      .send({ fechaLimite: null })
      .expect(400);
  });

  it('la bolsa filtra los servicios sin fecha límite y los deja al final (REQ-054)', async () => {
    const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    const e = await escenario();
    const registrar = (fechaLimite?: string) =>
      request(app.getHttpServer())
        .post('/api/servicios')
        .set(coordinacion.auth)
        .send({
          codigoActa: unico('ACTA'),
          instalacionId: e.instalacionId,
          actividadId: e.actividadId,
          fechaLimite,
        })
        .expect(201);
    const sinFecha = (await registrar()).body.id;
    const conFecha = (await registrar('2027-03-01')).body.id;

    const ids = async (consulta: string) =>
      (
        await request(app.getHttpServer())
          .get(`/api/servicios?actividadId=${e.actividadId}${consulta}`)
          .set(coordinacion.auth)
          .expect(200)
      ).body.datos.map((s: { id: number }) => s.id);

    expect(await ids('')).toEqual([conFecha, sinFecha]);
    expect(await ids('&sinFechaLimite=true')).toEqual([sinFecha]);
    expect(await ids('&sinFechaLimite=false')).toEqual([conFecha]);
    // El rango de fechas límite no incluye a los que no la tienen.
    expect(await ids('&desde=2027-01-01&hasta=2027-12-31')).toEqual([conFecha]);
  });

  it('la bolsa clasifica los abiertos en una sola categoría y los ordena por urgencia (REQ-112)', async () => {
    const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    const e = await escenario();
    const dia = (n: number) => new Date(Date.parse(`${hoyEnLima()}T00:00:00Z`) + n * 86_400_000);
    const crear = async (datos: {
      limite?: number;
      estado?: 'PENDIENTE' | 'PROGRAMADO' | 'EJECUTADO';
      dias?: number[];
      anulado?: number;
    }) => {
      const dias = datos.dias ?? [];
      const servicio = await prisma.servicio.create({
        data: {
          instalacionId: e.instalacionId,
          actividadId: e.actividadId,
          baseId: bases.CTL,
          codigoActa: unico('ACTA'),
          fechaAsignacion: dia(-30),
          fechaLimite: datos.limite === undefined ? null : dia(datos.limite),
          estado: datos.estado ?? 'PENDIENTE',
          fechaProgramada: dias[0] === undefined ? null : dia(dias[0]),
          dias: {
            create: dias.map((n, i) => ({
              numero: i + 1,
              fecha: dia(n),
              estado: n === datos.anulado ? ('ANULADO' as const) : ('PROGRAMADO' as const),
            })),
          },
        },
      });
      return servicio.id;
    };
    const sinFecha = await crear({});
    const enPlazo = await crear({ limite: 90 });
    const ejecutado = await crear({ limite: -5, estado: 'EJECUTADO' });
    const hasta30 = await crear({ limite: 20 });
    // Le queda un día por delante: su programación sigue vigente.
    const hasta7 = await crear({ limite: 6, estado: 'PROGRAMADO', dias: [-1, 1] });
    // El único día que le quedaba está anulado: la programación venció.
    const planVencido = await crear({
      limite: 40,
      estado: 'PROGRAMADO',
      dias: [-2, 3],
      anulado: 3,
    });
    const vencido = await crear({ limite: -1 });

    const pedir = async (consulta = '') =>
      (
        await request(app.getHttpServer())
          .get(`/api/servicios?actividadId=${e.actividadId}${consulta}`)
          .set(coordinacion.auth)
          .expect(200)
      ).body;
    const todos = await pedir();
    expect(todos.datos.map((s: { id: number }) => s.id)).toEqual([
      vencido,
      planVencido,
      hasta7,
      hasta30,
      enPlazo,
      sinFecha,
      ejecutado,
    ]);
    expect(todos.semaforo).toEqual({
      VENCIDO: 1,
      PROGRAMACION_VENCIDA: 1,
      HASTA_7_DIAS: 1,
      HASTA_30_DIAS: 1,
      EN_PLAZO: 1,
      SIN_FECHA_LIMITE: 1,
    });
    expect(todos.datos.at(-1).semaforo).toBeNull();

    const filtrado = await pedir('&semaforo=PROGRAMACION_VENCIDA');
    expect(filtrado).toMatchObject({ total: 1, semaforo: { VENCIDO: 1 } });
    expect(filtrado.datos[0]).toMatchObject({ id: planVencido, semaforo: 'PROGRAMACION_VENCIDA' });
    expect((await pedir('&porPagina=2&pagina=2')).datos.map((s: { id: number }) => s.id)).toEqual([
      hasta7,
      hasta30,
    ]);
    // REQ-156: el rango filtra por la fecha límite o por los días programados que siguen vigentes.
    const fecha = (n: number) => dia(n).toISOString().slice(0, 10);
    const enRango = async (desde: number, hasta: number, porFecha = '') =>
      (await pedir(`&desde=${fecha(desde)}&hasta=${fecha(hasta)}${porFecha}`)).datos.map(
        (s: { id: number }) => s.id,
      );
    expect(await enRango(5, 25)).toEqual([hasta7, hasta30]);
    expect(await enRango(0, 5, '&porFecha=PROGRAMADA')).toEqual([hasta7]);
    expect(await enRango(-3, 5, '&porFecha=PROGRAMADA')).toEqual([planVencido, hasta7]);
    // Cuántos servicios de lo filtrado tienen datos por completar.
    expect(todos.porCompletar).toEqual({ sinFicha: 7, baseSinConfirmar: 0, revisarImportacion: 0 });
    await prisma.servicio.update({
      where: { id: vencido },
      data: { baseConfirmada: false, revisarImportacion: true },
    });
    expect((await pedir('&semaforo=VENCIDO')).porCompletar).toEqual({
      sinFicha: 1,
      baseSinConfirmar: 1,
      revisarImportacion: 1,
    });
    await request(app.getHttpServer())
      .get('/api/servicios?semaforo=OTRO')
      .set(coordinacion.auth)
      .expect(400);
  });

  it('no registra servicios en una instalación inactiva', async () => {
    const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    const e = await escenario();
    await prisma.instalacion.update({ where: { id: e.instalacionId }, data: { activo: false } });

    await request(app.getHttpServer())
      .post('/api/servicios')
      .set(coordinacion.auth)
      .send({
        codigoActa: unico('ACTA'),
        instalacionId: e.instalacionId,
        actividadId: e.actividadId,
        fechaLimite: '2026-12-31',
      })
      .expect(400);
  });

  it('respeta el permiso de base al registrar', async () => {
    const analistaLima = await crearUsuarioConToken(app, prisma, 'ANALISTA', [bases.CTL]);
    const e = await escenario(bases.CTS);

    await request(app.getHttpServer())
      .post('/api/servicios')
      .set(analistaLima.auth)
      .send({
        codigoActa: unico('ACTA'),
        instalacionId: e.instalacionId,
        actividadId: e.actividadId,
        fechaLimite: '2026-12-31',
      })
      .expect(403);
  });

  it('reprogramar exige un motivo del catálogo correcto, sube el contador y guarda la fecha anterior', async () => {
    const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    const e = await escenario();
    const creado = await request(app.getHttpServer())
      .post('/api/servicios')
      .set(coordinacion.auth)
      .send({
        codigoActa: unico('ACTA'),
        instalacionId: e.instalacionId,
        actividadId: e.actividadId,
        fechaLimite: '2026-12-31',
      })
      .expect(201);
    const id = creado.body.id as number;
    await crearPreliminar(id);
    await programarUnDia(id, coordinacion.auth);

    // Motivo de otro tipo (cancelación) no vale para reprogramar.
    await request(app.getHttpServer())
      .post(`/api/servicios/${id}/reprogramar`)
      .set(coordinacion.auth)
      .send({
        fechaProgramada: '2026-12-10',
        motivoId: e.motivoCancelacion,
        accionTomada: 'Se coordinó la nueva fecha con el cliente',
      })
      .expect(400);

    const primera = await request(app.getHttpServer())
      .post(`/api/servicios/${id}/reprogramar`)
      .set(coordinacion.auth)
      .send({
        fechaProgramada: '2026-12-10',
        motivoId: e.motivoReprogramacion,
        accionTomada: 'Se coordinó la nueva fecha con el cliente',
      })
      .expect(201);
    expect(primera.body.estado).toBe('REPROGRAMADO');
    expect(primera.body.reprogramaciones).toBe(1);

    const segunda = await request(app.getHttpServer())
      .post(`/api/servicios/${id}/reprogramar`)
      .set(coordinacion.auth)
      .send({
        fechaProgramada: '2026-12-18',
        motivoId: e.motivoReprogramacion,
        accionTomada: 'Se coordinó la nueva fecha con el cliente',
        comentario: 'Segundo cambio',
      })
      .expect(201);
    expect(segunda.body.reprogramaciones).toBe(2);

    const detalle = await request(app.getHttpServer())
      .get(`/api/servicios/${id}`)
      .set(coordinacion.auth)
      .expect(200);
    const reprogramaciones = detalle.body.historial.filter(
      (h: { tipo: string }) => h.tipo === 'REPROGRAMACION',
    );
    expect(reprogramaciones).toHaveLength(2);
    expect(reprogramaciones[0].antes.fechaProgramada).toBe('2026-12-10');
  });

  it('regla R1: sin PRELIMINAR no se reprograma ni se reasigna (409) y el servicio no cambia', async () => {
    const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    const e = await escenario();
    const creado = await request(app.getHttpServer())
      .post('/api/servicios')
      .set(coordinacion.auth)
      .send({
        codigoActa: unico('ACTA'),
        instalacionId: e.instalacionId,
        actividadId: e.actividadId,
        fechaLimite: '2026-12-31',
      })
      .expect(201);
    const id = creado.body.id as number;
    const cuadrilla = await prisma.cuadrilla.create({
      data: { codigo: unico('CU').toUpperCase(), baseId: bases.CTL },
    });
    // Un borrador abierto no cuenta como prevalorización.
    await prisma.versionValorizacion.create({
      data: {
        servicioId: id,
        numero: 1,
        estado: 'BORRADOR',
        tipoCambio: 3.8,
        fechaTipoCambio: new Date('2026-01-01T00:00:00.000Z'),
        factorRentabilidad: 1.3,
      },
    });

    const reprogramacion = await request(app.getHttpServer())
      .post(`/api/servicios/${id}/reprogramar`)
      .set(coordinacion.auth)
      .send({
        fechaProgramada: '2026-12-10',
        motivoId: e.motivoReprogramacion,
        accionTomada: 'Se coordinó la nueva fecha con el cliente',
      })
      .expect(409);
    expect(reprogramacion.body.message).toMatch(/R1/);
    expect(reprogramacion.body.message).toMatch(/PRELIMINAR/);

    const reasignacion = await request(app.getHttpServer())
      .post(`/api/servicios/${id}/reasignar`)
      .set(coordinacion.auth)
      .send({ cuadrillaId: cuadrilla.id, motivoId: e.motivoReasignacion })
      .expect(409);
    expect(reasignacion.body.message).toMatch(/R1/);

    const servicio = await prisma.servicio.findUniqueOrThrow({ where: { id } });
    expect(servicio.estado).toBe('PENDIENTE');
    expect(servicio.cuadrillaId).toBeNull();
    expect(servicio.fechaProgramada).toBeNull();
    expect(servicio.reprogramaciones).toBe(0);
  });

  it('con la PRELIMINAR cerrada se reasigna a una cuadrilla de la misma base', async () => {
    const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    const e = await escenario();
    const creado = await request(app.getHttpServer())
      .post('/api/servicios')
      .set(coordinacion.auth)
      .send({
        codigoActa: unico('ACTA'),
        instalacionId: e.instalacionId,
        actividadId: e.actividadId,
        fechaLimite: '2026-12-31',
      })
      .expect(201);
    const id = creado.body.id as number;
    await crearPreliminar(id);
    const cuadrilla = await prisma.cuadrilla.create({
      data: { codigo: unico('CU').toUpperCase(), baseId: bases.CTL },
    });

    const reasignado = await request(app.getHttpServer())
      .post(`/api/servicios/${id}/reasignar`)
      .set(coordinacion.auth)
      .send({ cuadrillaId: cuadrilla.id, motivoId: e.motivoReasignacion })
      .expect(201);
    expect(reasignado.body.cuadrillaId).toBe(cuadrilla.id);
  });

  it('cancelar exige motivo y bloquea cambios posteriores', async () => {
    const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    const e = await escenario();
    const creado = await request(app.getHttpServer())
      .post('/api/servicios')
      .set(coordinacion.auth)
      .send({
        codigoActa: unico('ACTA'),
        instalacionId: e.instalacionId,
        actividadId: e.actividadId,
        fechaLimite: '2026-12-31',
      })
      .expect(201);
    const id = creado.body.id as number;

    const cancelado = await request(app.getHttpServer())
      .post(`/api/servicios/${id}/cancelar`)
      .set(coordinacion.auth)
      .send({ motivoId: e.motivoCancelacion })
      .expect(201);
    expect(cancelado.body.estado).toBe('CANCELADO');

    await request(app.getHttpServer())
      .post(`/api/servicios/${id}/reprogramar`)
      .set(coordinacion.auth)
      .send({
        fechaProgramada: '2026-12-20',
        motivoId: e.motivoReprogramacion,
        accionTomada: 'Se coordinó la nueva fecha con el cliente',
      })
      .expect(409);
  });

  it('la bolsa muestra aparte los servicios listos para programar y oculta los anulados', async () => {
    const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    const e = await escenario();
    const listo = await request(app.getHttpServer())
      .post('/api/servicios')
      .set(coordinacion.auth)
      .send({
        codigoActa: unico('ACTA'),
        instalacionId: e.instalacionId,
        actividadId: e.actividadId,
        fechaLimite: '2026-12-31',
      })
      .expect(201);
    const reprogramado = await request(app.getHttpServer())
      .post('/api/servicios')
      .set(coordinacion.auth)
      .send({
        codigoActa: unico('ACTA'),
        instalacionId: e.instalacionId,
        actividadId: e.actividadId,
        fechaLimite: '2026-12-31',
      })
      .expect(201);
    await crearPreliminar(reprogramado.body.id);
    await programarUnDia(reprogramado.body.id, coordinacion.auth);
    await request(app.getHttpServer())
      .post(`/api/servicios/${reprogramado.body.id}/reprogramar`)
      .set(coordinacion.auth)
      .send({
        fechaProgramada: '2026-12-10',
        motivoId: e.motivoReprogramacion,
        accionTomada: 'Se coordinó la nueva fecha con el cliente',
      })
      .expect(201);

    const pedirListos = async () =>
      (
        await request(app.getHttpServer())
          .get(`/api/servicios?actividadId=${e.actividadId}&listos=true`)
          .set(coordinacion.auth)
          .expect(200)
      ).body.datos.map((s: { id: number }) => s.id);
    // REQ-156: sin la prevalorización cerrada no se puede programar, así que no está listo.
    expect(await pedirListos()).toEqual([]);
    await crearPreliminar(listo.body.id);
    // Tampoco mientras falte concluir su homologación.
    const homologacion = (estadoHomologacion: 'ELABORADO' | 'CONCLUIDO') =>
      prisma.servicio.update({
        where: { id: listo.body.id },
        data: { requiereHomologacion: true, estadoHomologacion },
      });
    await homologacion('ELABORADO');
    expect(await pedirListos()).toEqual([]);
    await homologacion('CONCLUIDO');
    const idsListos = await pedirListos();
    expect(idsListos).toContain(listo.body.id);
    expect(idsListos).not.toContain(reprogramado.body.id);

    await request(app.getHttpServer())
      .post(`/api/servicios/${listo.body.id}/anular`)
      .set(coordinacion.auth)
      .send({ motivo: 'Registrado por error' })
      .expect(201);

    const bolsa = await request(app.getHttpServer())
      .get(`/api/servicios?actividadId=${e.actividadId}`)
      .set(coordinacion.auth)
      .expect(200);
    expect(bolsa.body.datos.map((s: { id: number }) => s.id)).not.toContain(listo.body.id);

    // Anulado pero consultable en el detalle, con su motivo.
    const detalle = await request(app.getHttpServer())
      .get(`/api/servicios/${listo.body.id}`)
      .set(coordinacion.auth)
      .expect(200);
    expect(detalle.body.motivoAnulacion).toBe('Registrado por error');
  });

  it('los anulados se listan aparte y se reactivan con motivo (REQ-137)', async () => {
    const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    const e = await escenario();
    const enviar = (ruta: string, cuerpo: object) =>
      request(app.getHttpServer())
        .post(`/api/servicios${ruta}`)
        .set(coordinacion.auth)
        .send(cuerpo);
    const acta = unico('ACTA');
    const cuerpo = {
      codigoActa: acta,
      instalacionId: e.instalacionId,
      actividadId: e.actividadId,
      fechaLimite: '2026-12-31',
    };
    const programado = (await enviar('', cuerpo).expect(201)).body.id as number;
    const ejecutado = (await enviar('', { ...cuerpo, codigoActa: unico('ACTA') }).expect(201)).body
      .id as number;
    await crearPreliminar(programado);
    await programarUnDia(programado, coordinacion.auth);
    await prisma.servicio.update({
      where: { id: ejecutado },
      data: { estado: 'EJECUTADO', inicioReal: new Date() },
    });
    await enviar(`/${programado}/reactivar`, { motivo: 'No está anulado' }).expect(409);
    for (const id of [programado, ejecutado]) {
      await enviar(`/${id}/anular`, { motivo: 'Registrado por error' }).expect(201);
    }

    // El acta sigue siendo única: el mensaje dice cómo recuperar el anulado.
    const repetido = await enviar('', cuerpo).expect(409);
    expect(repetido.body.message).toContain('reactívalo');

    const listar = (filtro: string) =>
      request(app.getHttpServer())
        .get(`/api/servicios?actividadId=${e.actividadId}${filtro}`)
        .set(coordinacion.auth)
        .expect(200);
    const anulados = await listar('&soloAnulados=true');
    expect(anulados.body.datos.map((s: { id: number }) => s.id).sort()).toEqual(
      [programado, ejecutado].sort(),
    );
    expect(anulados.body.datos[0].motivoAnulacion).toBe('Registrado por error');
    expect((await listar('')).body.datos).toEqual([]);

    await enviar(`/${programado}/reactivar`, {}).expect(400);
    const vuelto = await enviar(`/${programado}/reactivar`, { motivo: 'Solgas lo confirmó' });
    expect(vuelto.status).toBe(201);
    // Su programación se liberó al anularlo: vuelve pendiente y se puede programar otra vez.
    expect(vuelto.body).toMatchObject({
      estado: 'PENDIENTE',
      anuladoEn: null,
      motivoAnulacion: null,
      cuadrillaId: null,
      fechaProgramada: null,
    });
    await programarUnDia(programado, coordinacion.auth, '2026-12-08');
    const otro = await enviar(`/${ejecutado}/reactivar`, { motivo: 'Solgas lo confirmó' });
    expect(otro.body.estado).toBe('EJECUTADO');
    expect((await listar('&soloAnulados=true')).body.datos).toEqual([]);

    const historial = await prisma.historialServicio.findFirstOrThrow({
      where: { servicioId: programado, tipo: 'CAMBIO_ESTADO' },
    });
    expect(historial.comentario).toBe('Servicio reactivado: Solgas lo confirmó');
    expect(
      await prisma.bitacora.count({
        where: { entidad: 'Servicio', entidadId: String(programado), accion: 'REACTIVAR' },
      }),
    ).toBe(1);
  });

  it('la bolsa busca por código de acta o número de instalación', async () => {
    const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    const e = await escenario();
    const codigoActa = `60007777ROTINTCTL${ochoDigitos()}`;
    const creado = await request(app.getHttpServer())
      .post('/api/servicios')
      .set(coordinacion.auth)
      .send({
        codigoActa,
        instalacionId: e.instalacionId,
        actividadId: e.actividadId,
        fechaLimite: '2026-12-31',
      })
      .expect(201);
    const buscar = async (q: string) =>
      (
        await request(app.getHttpServer())
          .get('/api/servicios')
          .query({ q, porPagina: 200 })
          .set(coordinacion.auth)
          .expect(200)
      ).body.datos.map((s: { id: number }) => s.id);

    expect(await buscar(codigoActa.slice(-12).toLowerCase())).toContain(creado.body.id);
    expect(await buscar(e.numero)).toContain(creado.body.id);
    expect(await buscar('ACTA-QUE-NO-EXISTE')).not.toContain(creado.body.id);

    // REQ-082: también por razón social o por el nombre según Solgas, sin mayúsculas ni tildes.
    const marca = unico('zq').toLowerCase();
    await prisma.instalacion.update({
      where: { id: e.instalacionId },
      data: { razonSocial: `Compañía Ficticia ${marca} Ñandú S.A.` },
    });
    await prisma.instalacionSolgas.create({
      data: { numero: e.numero, nombreInstalacion: `Estación ${marca} Óvalo` },
    });
    expect(await buscar(`COMPAÑIA FICTICIA ${marca}`)).toContain(creado.body.id);
    expect(await buscar(`estacion ${marca} ovalo`)).toContain(creado.body.id);
    expect(await buscar(`${marca} nandu`)).not.toContain(creado.body.id);
    expect(await buscar(`100%_${marca}`)).not.toContain(creado.body.id);
  });
});
