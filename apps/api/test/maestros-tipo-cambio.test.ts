import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { crearApp, crearUsuarioConToken } from './util.js';

describe('Tipo de cambio', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  beforeAll(async () => {
    ({ app, prisma } = await crearApp());
  });

  afterAll(async () => {
    await app.close();
  });

  it('registra el tipo de cambio de un día y lo reutiliza para fechas posteriores sin registro', async () => {
    const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');

    const registrado = await request(app.getHttpServer())
      .put('/api/tipo-cambio/2026-03-10')
      .set(coordinacion.auth)
      .send({ compra: 3.7, venta: 3.75 })
      .expect(200);
    expect(registrado.body).toMatchObject({ fecha: '2026-03-10', fuente: 'MANUAL' });

    const exacto = await request(app.getHttpServer())
      .get('/api/tipo-cambio/vigente?fecha=2026-03-10')
      .set(coordinacion.auth)
      .expect(200);
    expect(exacto.body).toMatchObject({ fechaUsada: '2026-03-10', exacto: true });
    expect(Number(exacto.body.venta)).toBe(3.75);

    const posterior = await request(app.getHttpServer())
      .get('/api/tipo-cambio/vigente?fecha=2026-03-15')
      .set(coordinacion.auth)
      .expect(200);
    expect(posterior.body).toMatchObject({ fechaUsada: '2026-03-10', exacto: false });
  });

  it('rechaza una venta menor que la compra y las fechas futuras', async () => {
    const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');

    await request(app.getHttpServer())
      .put('/api/tipo-cambio/2026-02-01')
      .set(coordinacion.auth)
      .send({ compra: 3.8, venta: 3.7 })
      .expect(400);

    await request(app.getHttpServer())
      .put('/api/tipo-cambio/2999-01-01')
      .set(coordinacion.auth)
      .send({ compra: 3.7, venta: 3.75 })
      .expect(400);
  });

  it('solo Coordinación o Gerencia registra el tipo de cambio a mano', async () => {
    const analista = await crearUsuarioConToken(app, prisma, 'ANALISTA');
    await request(app.getHttpServer())
      .put('/api/tipo-cambio/2026-03-11')
      .set(analista.auth)
      .send({ compra: 3.7, venta: 3.75 })
      .expect(403);
  });
});
