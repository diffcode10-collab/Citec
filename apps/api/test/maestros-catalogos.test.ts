import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { crearApp, crearUsuarioConToken, unico } from './util.js';

describe('Catálogos', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  beforeAll(async () => {
    ({ app, prisma } = await crearApp());
  });

  afterAll(async () => {
    await app.close();
  });

  it('un analista no puede crear valores de catálogo; Coordinación sí', async () => {
    const analista = await crearUsuarioConToken(app, prisma, 'ANALISTA');
    const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    const codigo = unico('mot').toUpperCase();

    await request(app.getHttpServer())
      .post('/api/catalogos/MOTIVO_REPROGRAMACION')
      .set(analista.auth)
      .send({ codigo, nombre: 'Prueba' })
      .expect(403);

    const creado = await request(app.getHttpServer())
      .post('/api/catalogos/MOTIVO_REPROGRAMACION')
      .set(coordinacion.auth)
      .send({ codigo, nombre: 'Prueba' })
      .expect(201);
    expect(creado.body).toMatchObject({ codigo, activo: true, enUso: false });
  });

  it('inactivar exige motivo y lo deja fuera de la lista de activos', async () => {
    const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    const codigo = unico('tdoc').toUpperCase();
    const creado = await request(app.getHttpServer())
      .post('/api/catalogos/TIPO_DOCUMENTO')
      .set(coordinacion.auth)
      .send({ codigo, nombre: 'Documento de prueba' })
      .expect(201);
    const id = creado.body.id as number;

    await request(app.getHttpServer())
      .post(`/api/catalogos/items/${id}/inactivar`)
      .set(coordinacion.auth)
      .send({})
      .expect(400);

    await request(app.getHttpServer())
      .post(`/api/catalogos/items/${id}/inactivar`)
      .set(coordinacion.auth)
      .send({ motivo: 'Ya no se usa' })
      .expect(201);

    const activos = await request(app.getHttpServer())
      .get('/api/catalogos/TIPO_DOCUMENTO?activo=true')
      .set(coordinacion.auth)
      .expect(200);
    expect(activos.body.some((i: { id: number }) => i.id === id)).toBe(false);

    const enBd = await prisma.catalogoItem.findUniqueOrThrow({ where: { id } });
    expect(enBd.activo).toBe(false);
  });

  it('no permite cambiar el código de un valor ya en uso', async () => {
    const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    const creado = await request(app.getHttpServer())
      .post('/api/catalogos/FAMILIA_MATERIAL')
      .set(coordinacion.auth)
      .send({ codigo: unico('fam').toUpperCase(), nombre: 'Familia en uso' })
      .expect(201);
    const id = creado.body.id as number;
    // Un material pone la familia «en uso».
    await prisma.material.create({
      data: {
        codigo: unico('m').toUpperCase(),
        descripcion: 'Material',
        unidad: 'UND',
        familiaId: id,
      },
    });

    await request(app.getHttpServer())
      .patch(`/api/catalogos/items/${id}`)
      .set(coordinacion.auth)
      .send({ codigo: unico('fam2').toUpperCase() })
      .expect(409);
  });
});
