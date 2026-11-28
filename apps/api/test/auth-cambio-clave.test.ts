import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { CLAVE_PRUEBA, crearApp, crearUsuarioConToken } from './util.js';

const CLAVE_NUEVA = 'otra-clave-segura-456';

describe('Cambio de contraseña', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  beforeAll(async () => {
    ({ app, prisma } = await crearApp());
  });

  afterAll(async () => {
    await app.close();
  });

  it('conserva la sesión actual, cierra las demás y apaga debeCambiarClave', async () => {
    const { usuario, id } = await crearUsuarioConToken(app, prisma, 'ANALISTA');
    await prisma.usuario.update({ where: { id }, data: { debeCambiarClave: true } });

    const actual = request.agent(app.getHttpServer());
    const login = await actual
      .post('/api/auth/login')
      .send({ usuario, clave: CLAVE_PRUEBA })
      .expect(200);
    expect(login.body.usuario.debeCambiarClave).toBe(true);

    const otra = request.agent(app.getHttpServer());
    await otra.post('/api/auth/login').send({ usuario, clave: CLAVE_PRUEBA }).expect(200);

    await actual
      .post('/api/auth/cambiar-clave')
      .set('Authorization', `Bearer ${login.body.accessToken}`)
      .send({ claveActual: CLAVE_PRUEBA, claveNueva: CLAVE_NUEVA })
      .expect(204);

    // La sesión desde la que se cambió sigue renovándose; la otra queda cerrada.
    const renovada = await actual.post('/api/auth/refresh').expect(200);
    expect(renovada.body.usuario.debeCambiarClave).toBe(false);
    await otra.post('/api/auth/refresh').expect(401);

    // La clave nueva vale y la anterior ya no.
    await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ usuario, clave: CLAVE_PRUEBA })
      .expect(401);
    await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ usuario, clave: CLAVE_NUEVA })
      .expect(200);

    const registros = await prisma.bitacora.count({
      where: { entidad: 'Usuario', entidadId: String(id), accion: 'CAMBIO_CLAVE' },
    });
    expect(registros).toBe(1);
  });

  it('rechaza con 400 (no 401) una clave actual incorrecta o una nueva igual a la actual', async () => {
    const { auth } = await crearUsuarioConToken(app, prisma, 'ANALISTA');

    const incorrecta = await request(app.getHttpServer())
      .post('/api/auth/cambiar-clave')
      .set(auth)
      .send({ claveActual: 'no-es-la-clave', claveNueva: CLAVE_NUEVA })
      .expect(400);
    expect(incorrecta.body.message).toBe('La contraseña actual no es correcta');

    await request(app.getHttpServer())
      .post('/api/auth/cambiar-clave')
      .set(auth)
      .send({ claveActual: CLAVE_PRUEBA, claveNueva: CLAVE_PRUEBA })
      .expect(400);

    await request(app.getHttpServer())
      .post('/api/auth/cambiar-clave')
      .set(auth)
      .send({ claveActual: CLAVE_PRUEBA, claveNueva: 'corta' })
      .expect(400);
  });
});
