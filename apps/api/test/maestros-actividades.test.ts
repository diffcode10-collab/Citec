import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { crearApp, crearUsuarioConToken, unico } from './util.js';

describe('Actividades y ayuda memoria', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  beforeAll(async () => {
    ({ app, prisma } = await crearApp());
  });

  afterAll(async () => {
    await app.close();
  });

  async function crearPartida(descripcion: string) {
    const partida = await prisma.partida.create({
      data: { codigo: unico('PA').toUpperCase(), descripcion, unidad: 'UND' },
    });
    return partida.id;
  }

  it('sugiere solo las partidas cuyo rango cubre la capacidad del tanque', async () => {
    const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    const pequena = await crearPartida('Hasta 500 gal');
    const grande = await crearPartida('De 1000 a 2000 gal');

    const actividad = await request(app.getHttpServer())
      .post('/api/actividades')
      .set(coordinacion.auth)
      .send({ codigo: unico('ACT').toUpperCase(), nombre: 'Actividad de prueba' })
      .expect(201);
    const id = actividad.body.id as number;

    await request(app.getHttpServer())
      .post(`/api/actividades/${id}/partidas`)
      .set(coordinacion.auth)
      .send({ partidaId: pequena, capacidadMaxGal: 500 })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/actividades/${id}/partidas`)
      .set(coordinacion.auth)
      .send({ partidaId: grande, capacidadMinGal: 1000, capacidadMaxGal: 2000 })
      .expect(201);

    const todas = await request(app.getHttpServer())
      .get(`/api/actividades/${id}/sugerencias`)
      .set(coordinacion.auth)
      .expect(200);
    expect(todas.body).toHaveLength(2);

    const para400 = await request(app.getHttpServer())
      .get(`/api/actividades/${id}/sugerencias?capacidadGal=400`)
      .set(coordinacion.auth)
      .expect(200);
    expect(para400.body.map((v: { partidaId: number }) => v.partidaId)).toEqual([pequena]);

    const para1500 = await request(app.getHttpServer())
      .get(`/api/actividades/${id}/sugerencias?capacidadGal=1500`)
      .set(coordinacion.auth)
      .expect(200);
    expect(para1500.body.map((v: { partidaId: number }) => v.partidaId)).toEqual([grande]);
  });

  it('no repite una partida ya sugerida y, al quitarla, deja de proponerse', async () => {
    const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    const partida = await crearPartida('Partida única');
    const actividad = await request(app.getHttpServer())
      .post('/api/actividades')
      .set(coordinacion.auth)
      .send({ codigo: unico('ACT').toUpperCase(), nombre: 'Otra actividad' })
      .expect(201);
    const id = actividad.body.id as number;

    const vinculo = await request(app.getHttpServer())
      .post(`/api/actividades/${id}/partidas`)
      .set(coordinacion.auth)
      .send({ partidaId: partida })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/actividades/${id}/partidas`)
      .set(coordinacion.auth)
      .send({ partidaId: partida })
      .expect(409);

    await request(app.getHttpServer())
      .post(`/api/actividades/partidas/${vinculo.body.id}/quitar`)
      .set(coordinacion.auth)
      .send({ motivo: 'Ya no aplica a esta actividad' })
      .expect(201);

    const sugerencias = await request(app.getHttpServer())
      .get(`/api/actividades/${id}/sugerencias`)
      .set(coordinacion.auth)
      .expect(200);
    expect(sugerencias.body).toHaveLength(0);
  });
});
