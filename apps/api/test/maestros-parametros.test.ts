import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { crearApp, crearUsuarioConToken, unico } from './util.js';

describe('Parámetros y condiciones horarias', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  beforeAll(async () => {
    ({ app, prisma } = await crearApp());
  });

  afterAll(async () => {
    await app.close();
  });

  it('valida el valor según el tipo y solo Coordinación o Gerencia lo cambian', async () => {
    const analista = await crearUsuarioConToken(app, prisma, 'ANALISTA');
    const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    const clave = unico('FACTOR').toUpperCase();
    await prisma.parametro.create({
      data: { clave, grupo: 'calculo', nombre: 'Factor de prueba', tipo: 'NUMERO', valor: '1.3' },
    });

    await request(app.getHttpServer())
      .patch(`/api/parametros/${clave}`)
      .set(analista.auth)
      .send({ valor: '1.5' })
      .expect(403);

    await request(app.getHttpServer())
      .patch(`/api/parametros/${clave}`)
      .set(coordinacion.auth)
      .send({ valor: 'no-es-numero' })
      .expect(400);

    const ok = await request(app.getHttpServer())
      .patch(`/api/parametros/${clave}`)
      .set(coordinacion.auth)
      .send({ valor: '1.5' })
      .expect(200);
    expect(ok.body.valor).toBe('1.5');

    const bitacora = await prisma.bitacora.findFirst({
      where: { entidad: 'Parametro', entidadId: clave, accion: 'EDITAR' },
    });
    expect(bitacora?.usuarioId).toBe(coordinacion.id);
  });

  it('normaliza una lista de números de mayor a menor y sin repetidos', async () => {
    const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    const clave = unico('ALERTA').toUpperCase();
    await prisma.parametro.create({
      data: {
        clave,
        grupo: 'alertas',
        nombre: 'Días de alerta',
        tipo: 'LISTA_NUMEROS',
        valor: '7,1',
      },
    });

    const ok = await request(app.getHttpServer())
      .patch(`/api/parametros/${clave}`)
      .set(coordinacion.auth)
      .send({ valor: '1,7,3,7,14' })
      .expect(200);
    expect(ok.body.valor).toBe('14,7,3,1');
  });

  it('crea una condición horaria con su recargo (solo Coordinación o Gerencia)', async () => {
    const analista = await crearUsuarioConToken(app, prisma, 'ANALISTA');
    const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    const codigo = unico('CH').toUpperCase();

    await request(app.getHttpServer())
      .post('/api/condiciones-horarias')
      .set(analista.auth)
      .send({ codigo, nombre: 'Nocturno', recargoPorcentaje: 20 })
      .expect(403);

    const creada = await request(app.getHttpServer())
      .post('/api/condiciones-horarias')
      .set(coordinacion.auth)
      .send({ codigo, nombre: 'Nocturno', recargoPorcentaje: 20 })
      .expect(201);
    expect(creada.body).toMatchObject({ codigo, nombre: 'Nocturno' });
    expect(Number(creada.body.recargoPorcentaje)).toBe(20);
  });
});
