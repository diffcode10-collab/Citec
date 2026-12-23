import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PermisosService } from '../src/auth/permisos.service.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { crearApp, crearUsuarioConToken } from './util.js';

/**
 * REQ-096: los módulos restringidos se asignan por rol. La base de pruebas se comparte entre
 * archivos: aquí solo se cambian los permisos de PRACTICANTE y ALMACEN, que ningún otro usa.
 */
describe('Permisos de módulos restringidos (REQ-096)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  beforeAll(async () => {
    ({ app, prisma } = await crearApp());
  });

  afterAll(async () => {
    await prisma.permisoModulo.deleteMany({ where: { rol: { in: ['PRACTICANTE', 'ALMACEN'] } } });
    await app.close();
  });

  it('nace con los permisos por defecto', async () => {
    const permisos = app.get(PermisosService);
    expect(await permisos.permite('GERENCIA', 'ADMINISTRATIVO')).toBe(true);
    expect(await permisos.permite('ADMINISTRACION', 'ADMINISTRATIVO')).toBe(true);
    expect(await permisos.permite('ANALISTA', 'ADMINISTRATIVO')).toBe(false);
    expect(await permisos.permite('ANALISTA', 'GASTOS')).toBe(true);
    expect(await permisos.permite('SUPERVISOR', 'GASTOS')).toBe(false);
  });

  it('cada usuario lee los módulos de su rol', async () => {
    const analista = await crearUsuarioConToken(app, prisma, 'ANALISTA');
    const supervisor = await crearUsuarioConToken(app, prisma, 'SUPERVISOR');
    const gerencia = await crearUsuarioConToken(app, prisma, 'GERENCIA');

    const deAnalista = await request(app.getHttpServer())
      .get('/api/permisos-modulos/mios')
      .set(analista.auth)
      .expect(200);
    expect(deAnalista.body.modulos).toEqual(['GASTOS']);

    const deSupervisor = await request(app.getHttpServer())
      .get('/api/permisos-modulos/mios')
      .set(supervisor.auth)
      .expect(200);
    expect(deSupervisor.body.modulos).toEqual([]);

    const deGerencia = await request(app.getHttpServer())
      .get('/api/permisos-modulos/mios')
      .set(gerencia.auth)
      .expect(200);
    expect(deGerencia.body.modulos).toEqual(['ADMINISTRATIVO', 'GASTOS', 'ACTA_LIQUIDACION']);
  });

  it('Gerencia da y quita el permiso, y queda en la bitácora', async () => {
    const gerencia = await crearUsuarioConToken(app, prisma, 'GERENCIA');
    const practicante = await crearUsuarioConToken(app, prisma, 'PRACTICANTE');

    const dado = await request(app.getHttpServer())
      .put('/api/permisos-modulos')
      .set(gerencia.auth)
      .send({ rol: 'PRACTICANTE', modulo: 'GASTOS', permitido: true })
      .expect(200);
    const gastos = dado.body.modulos.find((m: { codigo: string }) => m.codigo === 'GASTOS');
    expect(gastos.roles).toContain('PRACTICANTE');

    const mios = await request(app.getHttpServer())
      .get('/api/permisos-modulos/mios')
      .set(practicante.auth)
      .expect(200);
    expect(mios.body.modulos).toEqual(['GASTOS']);

    await request(app.getHttpServer())
      .put('/api/permisos-modulos')
      .set(gerencia.auth)
      .send({ rol: 'PRACTICANTE', modulo: 'GASTOS', permitido: false })
      .expect(200);
    expect(await app.get(PermisosService).permite('PRACTICANTE', 'GASTOS')).toBe(false);

    const bitacora = await prisma.bitacora.findMany({
      where: { entidad: 'PermisoModulo', entidadId: 'GASTOS:PRACTICANTE', usuarioId: gerencia.id },
    });
    expect(bitacora).toHaveLength(2);
    expect(bitacora.every((b) => b.accion === 'PERMISO')).toBe(true);
  });

  it('solo Gerencia cambia permisos y no puede quitarse el suyo', async () => {
    const gerencia = await crearUsuarioConToken(app, prisma, 'GERENCIA');
    const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    const analista = await crearUsuarioConToken(app, prisma, 'ANALISTA');

    await request(app.getHttpServer())
      .put('/api/permisos-modulos')
      .set(coordinacion.auth)
      .send({ rol: 'ALMACEN', modulo: 'GASTOS', permitido: true })
      .expect(403);
    await request(app.getHttpServer())
      .get('/api/permisos-modulos')
      .set(coordinacion.auth)
      .expect(200);
    await request(app.getHttpServer()).get('/api/permisos-modulos').set(analista.auth).expect(403);

    await request(app.getHttpServer())
      .put('/api/permisos-modulos')
      .set(gerencia.auth)
      .send({ rol: 'GERENCIA', modulo: 'GASTOS', permitido: false })
      .expect(400);
    await request(app.getHttpServer())
      .put('/api/permisos-modulos')
      .set(gerencia.auth)
      .send({ rol: 'ALMACEN', modulo: 'OTRO', permitido: true })
      .expect(400);
  });
});
