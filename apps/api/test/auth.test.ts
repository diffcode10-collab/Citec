import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MAX_INTENTOS } from '../src/auth/auth.service.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { CLAVE_PRUEBA, crearApp, crearUsuarioConToken } from './util.js';

describe('Acceso', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  beforeAll(async () => {
    ({ app, prisma } = await crearApp());
  });

  afterAll(async () => {
    await app.close();
  });

  it('rechaza las rutas protegidas sin sesión', async () => {
    await request(app.getHttpServer()).get('/api/auth/yo').expect(401);
    await request(app.getHttpServer()).get('/api/usuarios').expect(401);
  });

  it('inicia sesión, guarda la clave con argon2 y entrega el refresh en cookie httpOnly', async () => {
    const { usuario, id } = await crearUsuarioConToken(app, prisma, 'ANALISTA');

    const respuesta = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ usuario, clave: CLAVE_PRUEBA })
      .expect(200);

    expect(respuesta.body.usuario).toMatchObject({ usuario, rol: 'ANALISTA' });
    expect(respuesta.body).not.toHaveProperty('refreshToken');
    const cookie = String(respuesta.headers['set-cookie']);
    expect(cookie).toContain('citec_rt=');
    expect(cookie).toContain('HttpOnly');

    const enBd = await prisma.usuario.findUniqueOrThrow({ where: { id } });
    expect(enBd.claveHash.startsWith('$argon2')).toBe(true);
  });

  it('renueva la sesión rotando el refresh token y lo invalida al cerrar sesión', async () => {
    const { usuario } = await crearUsuarioConToken(app, prisma, 'ANALISTA');
    const agente = request.agent(app.getHttpServer());
    await agente.post('/api/auth/login').send({ usuario, clave: CLAVE_PRUEBA }).expect(200);

    const renovada = await agente.post('/api/auth/refresh').expect(200);
    await agente
      .get('/api/auth/yo')
      .set('Authorization', `Bearer ${renovada.body.accessToken}`)
      .expect(200);

    await agente.post('/api/auth/logout').expect(204);
    await agente.post('/api/auth/refresh').expect(401);
  });

  it('no permite reutilizar un refresh token ya rotado', async () => {
    const { usuario } = await crearUsuarioConToken(app, prisma, 'ANALISTA');
    const login = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ usuario, clave: CLAVE_PRUEBA });
    const cookieVieja = login.headers['set-cookie'] as unknown as string[];

    const renovar = (cookie: string[]) =>
      request(app.getHttpServer()).post('/api/auth/refresh').set('Cookie', cookie);
    const primera = await renovar(cookieVieja).expect(200);
    const cookieNueva = primera.headers['set-cookie'] as unknown as string[];
    // REQ-128: si la respuesta se perdió, la vieja vuelve a servir y entrega la misma cookie.
    const repetida = await renovar(cookieVieja).expect(200);
    expect(repetida.headers['set-cookie']).toEqual(cookieNueva);
    // En cuanto se usa la nueva, la vieja ya no vale.
    await renovar(cookieNueva).expect(200);
    await renovar(cookieVieja).expect(401);
  });

  it(`bloquea la cuenta tras ${MAX_INTENTOS} intentos fallidos`, async () => {
    const { usuario } = await crearUsuarioConToken(app, prisma, 'ANALISTA');

    for (let intento = 0; intento < MAX_INTENTOS; intento++) {
      await request(app.getHttpServer())
        .post('/api/auth/login')
        .send({ usuario, clave: 'clave-incorrecta' })
        .expect(401);
    }
    // Ni con la clave correcta entra mientras dure el bloqueo.
    await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ usuario, clave: CLAVE_PRUEBA })
      .expect(401);
  });

  it('solo Gerencia y Coordinación administran usuarios', async () => {
    const analista = await crearUsuarioConToken(app, prisma, 'ANALISTA');
    const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');

    await request(app.getHttpServer()).get('/api/usuarios').set(analista.auth).expect(403);
    await request(app.getHttpServer()).get('/api/usuarios').set(coordinacion.auth).expect(200);
  });

  it('crea un usuario, lo registra en la bitácora y no expone el hash', async () => {
    const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    const nombreAcceso = `nuevo.${Date.now()}`;

    const creado = await request(app.getHttpServer())
      .post('/api/usuarios')
      .set(coordinacion.auth)
      .send({
        usuario: nombreAcceso,
        nombre: 'Usuario Nuevo',
        rol: 'ANALISTA',
        clave: CLAVE_PRUEBA,
      })
      .expect(201);

    expect(creado.body).not.toHaveProperty('claveHash');
    const bitacora = await prisma.bitacora.findFirst({
      where: { entidad: 'Usuario', entidadId: String(creado.body.id), accion: 'CREAR' },
    });
    expect(bitacora?.usuarioId).toBe(coordinacion.id);
    expect(JSON.stringify(bitacora?.despues)).not.toContain('argon2');
  });

  it('inactivar exige motivo y cierra las sesiones del usuario', async () => {
    const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    const victima = await crearUsuarioConToken(app, prisma, 'ANALISTA');

    await request(app.getHttpServer())
      .post(`/api/usuarios/${victima.id}/inactivar`)
      .set(coordinacion.auth)
      .send({})
      .expect(400);

    await request(app.getHttpServer())
      .post(`/api/usuarios/${victima.id}/inactivar`)
      .set(coordinacion.auth)
      .send({ motivo: 'Ya no trabaja en la empresa' })
      .expect(201);

    await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ usuario: victima.usuario, clave: CLAVE_PRUEBA })
      .expect(401);
  });
});
