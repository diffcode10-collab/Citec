import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { crearApp } from './util.js';

describe('GET /api/health', () => {
  let app: INestApplication;

  beforeAll(async () => {
    ({ app } = await crearApp());
  });

  afterAll(async () => {
    await app.close();
  });

  it('responde ok sin sesión, con las tres bases del paquete compartido', async () => {
    const respuesta = await request(app.getHttpServer()).get('/api/health').expect(200);

    expect(respuesta.body.estado).toBe('ok');
    expect(respuesta.body.bases).toEqual(['CTN', 'CTL', 'CTS']);
  });
});
