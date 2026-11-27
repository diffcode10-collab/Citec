import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';

describe('GET /health', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const modulo = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = modulo.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('responde ok con las tres bases del paquete compartido', async () => {
    const respuesta = await request(app.getHttpServer()).get('/health').expect(200);

    expect(respuesta.body.estado).toBe('ok');
    expect(respuesta.body.bases).toEqual(['CTN', 'CTL', 'CTS']);
  });
});
