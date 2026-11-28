import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { asegurarBases, crearApp, crearItemCatalogo, crearUsuarioConToken, unico } from './util.js';

describe('Servicios (registro, estados y bolsa)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let bases: Record<'CTN' | 'CTL' | 'CTS', number>;

  beforeAll(async () => {
    ({ app, prisma } = await crearApp());
    bases = await asegurarBases(prisma);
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

  it('registra un servicio, arma el código de acta y exige OT de 8 dígitos, fecha límite y unicidad', async () => {
    const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    const e = await escenario();
    const ot = '60000001';
    const base = { ot, instalacionId: e.instalacionId, actividadId: e.actividadId };

    const creado = await request(app.getHttpServer())
      .post('/api/servicios')
      .set(coordinacion.auth)
      .send({ ...base, fechaLimite: '2026-12-31' })
      .expect(201);
    expect(creado.body.codigoActa).toBe(
      `${e.numero}-${e.codServ}-${e.activo}-${e.baseCodigo}-${ot}`,
    );
    expect(creado.body.estado).toBe('PENDIENTE');

    await request(app.getHttpServer())
      .post('/api/servicios')
      .set(coordinacion.auth)
      .send({ ...base, ot: '1234567', fechaLimite: '2026-12-31' })
      .expect(400);

    await request(app.getHttpServer())
      .post('/api/servicios')
      .set(coordinacion.auth)
      .send(base)
      .expect(400);

    await request(app.getHttpServer())
      .post('/api/servicios')
      .set(coordinacion.auth)
      .send({ ...base, fechaLimite: '2027-01-15' })
      .expect(409);
  });

  it('la edición queda en el historial solo con los campos que cambiaron', async () => {
    const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    const e = await escenario();
    const creado = await request(app.getHttpServer())
      .post('/api/servicios')
      .set(coordinacion.auth)
      .send({
        ot: '60000091',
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

  it('no registra servicios en una instalación inactiva', async () => {
    const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    const e = await escenario();
    await prisma.instalacion.update({ where: { id: e.instalacionId }, data: { activo: false } });

    await request(app.getHttpServer())
      .post('/api/servicios')
      .set(coordinacion.auth)
      .send({
        ot: '60000092',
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
        ot: '60000002',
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
        ot: '60000003',
        instalacionId: e.instalacionId,
        actividadId: e.actividadId,
        fechaLimite: '2026-12-31',
      })
      .expect(201);
    const id = creado.body.id as number;
    await crearPreliminar(id);

    // Motivo de otro tipo (cancelación) no vale para reprogramar.
    await request(app.getHttpServer())
      .post(`/api/servicios/${id}/reprogramar`)
      .set(coordinacion.auth)
      .send({ fechaProgramada: '2026-12-10', motivoId: e.motivoCancelacion })
      .expect(400);

    const primera = await request(app.getHttpServer())
      .post(`/api/servicios/${id}/reprogramar`)
      .set(coordinacion.auth)
      .send({ fechaProgramada: '2026-12-10', motivoId: e.motivoReprogramacion })
      .expect(201);
    expect(primera.body.estado).toBe('REPROGRAMADO');
    expect(primera.body.reprogramaciones).toBe(1);

    const segunda = await request(app.getHttpServer())
      .post(`/api/servicios/${id}/reprogramar`)
      .set(coordinacion.auth)
      .send({
        fechaProgramada: '2026-12-18',
        motivoId: e.motivoReprogramacion,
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
        ot: '60000007',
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
      .send({ fechaProgramada: '2026-12-10', motivoId: e.motivoReprogramacion })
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
        ot: '60000008',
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
        ot: '60000004',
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
      .send({ fechaProgramada: '2026-12-20', motivoId: e.motivoReprogramacion })
      .expect(409);
  });

  it('la bolsa muestra aparte los servicios listos para programar y oculta los anulados', async () => {
    const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    const e = await escenario();
    const listo = await request(app.getHttpServer())
      .post('/api/servicios')
      .set(coordinacion.auth)
      .send({
        ot: '60000005',
        instalacionId: e.instalacionId,
        actividadId: e.actividadId,
        fechaLimite: '2026-12-31',
      })
      .expect(201);
    const reprogramado = await request(app.getHttpServer())
      .post('/api/servicios')
      .set(coordinacion.auth)
      .send({
        ot: '60000006',
        instalacionId: e.instalacionId,
        actividadId: e.actividadId,
        fechaLimite: '2026-12-31',
      })
      .expect(201);
    await crearPreliminar(reprogramado.body.id);
    await request(app.getHttpServer())
      .post(`/api/servicios/${reprogramado.body.id}/reprogramar`)
      .set(coordinacion.auth)
      .send({ fechaProgramada: '2026-12-10', motivoId: e.motivoReprogramacion })
      .expect(201);

    const listos = await request(app.getHttpServer())
      .get(`/api/servicios?actividadId=${e.actividadId}&listos=true`)
      .set(coordinacion.auth)
      .expect(200);
    const idsListos = listos.body.datos.map((s: { id: number }) => s.id);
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
});
