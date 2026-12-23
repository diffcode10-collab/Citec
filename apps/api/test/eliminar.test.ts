import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { COLUMNAS_ACTIVIDADES } from '../src/actividades/actividades.service.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import {
  asegurarBases,
  construirXlsx,
  crearApp,
  crearItemCatalogo,
  crearUsuarioConToken,
  unico,
} from './util.js';

/** REQ-094: se elimina solo lo que nunca se usó; lo demás se inactiva o se anula. */
describe('Eliminación de registros sin uso y carga masiva de actividades (REQ-094)', () => {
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

  const motivo = 'Registro creado por error';

  async function crearMaterial() {
    return prisma.material.create({
      data: {
        codigo: unico('MT').toUpperCase(),
        descripcion: 'Material ficticio',
        unidad: 'UND',
        precios: {
          create: { costo: 10, moneda: 'PEN', vigenteDesde: new Date('2026-01-01T00:00:00Z') },
        },
      },
    });
  }

  async function crearActividad() {
    return prisma.actividadPrincipal.create({
      data: { codigo: unico('ACT').toUpperCase(), nombre: 'Actividad ficticia' },
    });
  }

  async function bitacoraDe(entidad: string, id: number) {
    return prisma.bitacora.findMany({ where: { entidad, entidadId: String(id) } });
  }

  it('elimina un material sin uso con sus precios y lo deja en la bitácora', async () => {
    const administracion = await crearUsuarioConToken(app, prisma, 'ADMINISTRACION');
    const material = await crearMaterial();

    await request(app.getHttpServer())
      .post(`/api/materiales/${material.id}/eliminar`)
      .set(administracion.auth)
      .send({ motivo })
      .expect(201);

    expect(await prisma.material.findUnique({ where: { id: material.id } })).toBeNull();
    expect(await prisma.precioMaterial.count({ where: { materialId: material.id } })).toBe(0);
    const registros = await bitacoraDe('Material', material.id);
    expect(registros).toHaveLength(1);
    expect(registros[0]).toMatchObject({ accion: 'ELIMINAR', motivo });
    expect(registros[0]!.antes).toMatchObject({ codigo: material.codigo });
  });

  it('no elimina un material que está en el kit de una actividad (409) ni sin motivo (400)', async () => {
    const gerencia = await crearUsuarioConToken(app, prisma, 'GERENCIA');
    const material = await crearMaterial();
    const actividad = await crearActividad();
    await prisma.kitMaterial.create({
      data: { actividadId: actividad.id, materialId: material.id, cantidadPorTanque: 1 },
    });

    await request(app.getHttpServer())
      .post(`/api/materiales/${material.id}/eliminar`)
      .set(gerencia.auth)
      .send({})
      .expect(400);
    const res = await request(app.getHttpServer())
      .post(`/api/materiales/${material.id}/eliminar`)
      .set(gerencia.auth)
      .send({ motivo })
      .expect(409);
    expect(res.body.message).toMatch(/1 kit de actividad/);
    expect(res.body.message).toMatch(/Inactívalo/);
    expect(await prisma.material.findUnique({ where: { id: material.id } })).not.toBeNull();
  });

  it('solo Gerencia, Administración y Coordinación eliminan', async () => {
    const material = await crearMaterial();
    for (const rol of ['ANALISTA', 'SUPERVISOR'] as const) {
      const usuario = await crearUsuarioConToken(app, prisma, rol, [bases.CTL]);
      await request(app.getHttpServer())
        .post(`/api/materiales/${material.id}/eliminar`)
        .set(usuario.auth)
        .send({ motivo })
        .expect(403);
    }
    expect(await prisma.material.findUnique({ where: { id: material.id } })).not.toBeNull();
  });

  it('elimina una actividad sin servicios; con servicios responde 409', async () => {
    const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    const libre = await crearActividad();
    const usada = await crearActividad();
    const instalacion = await prisma.instalacion.create({
      data: { numero: unico('INS'), razonSocial: 'Cliente ficticio', baseId: bases.CTL },
    });
    await request(app.getHttpServer())
      .post('/api/servicios')
      .set(coordinacion.auth)
      .send({
        instalacionId: instalacion.id,
        actividadId: usada.id,
        codigoActa: unico('ACTA').toUpperCase(),
        fechaLimite: '2026-12-31',
      })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/actividades/${libre.id}/eliminar`)
      .set(coordinacion.auth)
      .send({ motivo })
      .expect(201);
    expect(await prisma.actividadPrincipal.findUnique({ where: { id: libre.id } })).toBeNull();
    expect((await bitacoraDe('ActividadPrincipal', libre.id))[0]).toMatchObject({
      accion: 'ELIMINAR',
    });

    const res = await request(app.getHttpServer())
      .post(`/api/actividades/${usada.id}/eliminar`)
      .set(coordinacion.auth)
      .send({ motivo })
      .expect(409);
    expect(res.body.message).toMatch(/1 servicio\b/);
  });

  it('elimina una partida sin uso con sus tarifas; si una actividad la usa, 409', async () => {
    const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    const crear = async () =>
      (
        await request(app.getHttpServer())
          .post('/api/partidas')
          .set(coordinacion.auth)
          .send({
            codigo: unico('PA').toUpperCase(),
            descripcion: 'Partida ficticia',
            unidad: 'UND',
            contractual: false,
            tarifa: { monto: 50, moneda: 'USD', vigenteDesde: '2026-01-01' },
          })
          .expect(201)
      ).body.id as number;
    const libre = await crear();
    const usada = await crear();
    const actividad = await crearActividad();
    await prisma.actividadPartida.create({
      data: { actividadId: actividad.id, partidaId: usada },
    });

    await request(app.getHttpServer())
      .post(`/api/partidas/${libre}/eliminar`)
      .set(coordinacion.auth)
      .send({ motivo })
      .expect(201);
    expect(await prisma.partida.findUnique({ where: { id: libre } })).toBeNull();
    expect(await prisma.tarifaPartida.count({ where: { partidaId: libre } })).toBe(0);

    const res = await request(app.getHttpServer())
      .post(`/api/partidas/${usada}/eliminar`)
      .set(coordinacion.auth)
      .send({ motivo })
      .expect(409);
    expect(res.body.message).toMatch(/1 actividad que la usa/);
  });

  it('elimina un servicio que nunca se trabajó; con programación responde 409', async () => {
    const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    const administracion = await crearUsuarioConToken(app, prisma, 'ADMINISTRACION');
    const actividad = await prisma.actividadPrincipal.create({
      data: {
        codigo: unico('ACT').toUpperCase(),
        nombre: 'Actividad ficticia',
        codigoServicioId: await crearItemCatalogo(prisma, 'CODIGO_SERVICIO', 'Preventivo'),
        activoActaId: await crearItemCatalogo(prisma, 'ACTIVO_ACTA', 'Instalación'),
      },
    });
    const instalacion = await prisma.instalacion.create({
      data: { numero: unico('INS'), razonSocial: 'Cliente ficticio', baseId: bases.CTL },
    });
    const registrar = async () =>
      (
        await request(app.getHttpServer())
          .post('/api/servicios')
          .set(coordinacion.auth)
          .send({
            instalacionId: instalacion.id,
            actividadId: actividad.id,
            codigoActa: unico('ACTA').toUpperCase(),
            fechaLimite: '2026-12-31',
          })
          .expect(201)
      ).body as { id: number; codigoActa: string };
    const libre = await registrar();
    const programado = await registrar();
    const cuadrilla = await prisma.cuadrilla.create({
      data: { codigo: unico('CU').toUpperCase(), baseId: bases.CTL },
    });
    await prisma.servicioDia.create({
      data: {
        servicioId: programado.id,
        numero: 1,
        cuadrillaId: cuadrilla.id,
        fecha: new Date('2026-12-05T00:00:00Z'),
      },
    });

    await request(app.getHttpServer())
      .post(`/api/servicios/${libre.id}/eliminar`)
      .set(administracion.auth)
      .send({ motivo })
      .expect(201);
    expect(await prisma.servicio.findUnique({ where: { id: libre.id } })).toBeNull();
    expect(await prisma.historialServicio.count({ where: { servicioId: libre.id } })).toBe(0);
    const registros = await bitacoraDe('Servicio', libre.id);
    const eliminado = registros.find((r) => r.accion === 'ELIMINAR');
    expect(eliminado).toMatchObject({ motivo });
    expect(eliminado!.antes).toMatchObject({ codigoActa: libre.codigoActa });

    const res = await request(app.getHttpServer())
      .post(`/api/servicios/${programado.id}/eliminar`)
      .set(administracion.auth)
      .send({ motivo })
      .expect(409);
    expect(res.body.message).toMatch(/1 día programado/);
    expect(res.body.message).toMatch(/Anúlalo/);
    expect(await prisma.servicio.findUnique({ where: { id: programado.id } })).not.toBeNull();
  });

  it('carga actividades desde Excel: crea las nuevas, no toca las existentes y valida el código', async () => {
    const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    const existente = await crearActividad();
    const nueva = unico('ACT').toUpperCase();

    const plantilla = await request(app.getHttpServer())
      .get('/api/actividades/plantilla')
      .set(coordinacion.auth)
      .expect(200);
    expect(plantilla.headers['content-disposition']).toContain('plantilla-actividades.xlsx');

    const conError = await construirXlsx(COLUMNAS_ACTIVIDADES, [['CÓDIGO MALO', 'Nombre', 'No']]);
    const rechazado = await request(app.getHttpServer())
      .post('/api/actividades/importar?simular=false')
      .set(coordinacion.auth)
      .attach('archivo', conError, 'actividades.xlsx')
      .expect(201);
    expect(rechazado.body.cargado).toBe(false);
    expect(rechazado.body.errores[0]).toMatchObject({ fila: 2, columna: 'Código' });

    const archivo = await construirXlsx(COLUMNAS_ACTIVIDADES, [
      [nueva.toLowerCase(), 'Actividad importada', 'Sí'],
      [existente.codigo, 'Otro nombre', ''],
    ]);
    const res = await request(app.getHttpServer())
      .post('/api/actividades/importar?simular=false')
      .set(coordinacion.auth)
      .attach('archivo', archivo, 'actividades.xlsx')
      .expect(201);
    expect(res.body).toMatchObject({ nuevas: 1, existentes: 1, cargado: true });

    const creada = await prisma.actividadPrincipal.findUniqueOrThrow({ where: { codigo: nueva } });
    expect(creada).toMatchObject({ nombre: 'Actividad importada', usaSerieTanque: true });
    const intacta = await prisma.actividadPrincipal.findUniqueOrThrow({
      where: { id: existente.id },
    });
    expect(intacta.nombre).toBe('Actividad ficticia');
  });
});
