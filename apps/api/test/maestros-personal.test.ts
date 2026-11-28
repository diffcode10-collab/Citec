import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { asegurarBases, crearApp, crearUsuarioConToken, unico } from './util.js';

describe('Personal y cuadrillas', () => {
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

  it('un analista solo ve las personas de su base', async () => {
    const analistaLima = await crearUsuarioConToken(app, prisma, 'ANALISTA', [bases.CTL]);
    await prisma.persona.create({
      data: { nombres: unico('Ana'), apellidos: 'Lima', baseId: bases.CTL },
    });
    await prisma.persona.create({
      data: { nombres: unico('Sur'), apellidos: 'Sur', baseId: bases.CTS },
    });

    const respuesta = await request(app.getHttpServer())
      .get('/api/personas')
      .set(analistaLima.auth)
      .expect(200);
    const basesVistas = new Set(respuesta.body.map((p: { baseId: number }) => p.baseId));
    expect(basesVistas.has(bases.CTL)).toBe(true);
    expect(basesVistas.has(bases.CTS)).toBe(false);
  });

  it('crea una cuadrilla con integrantes y la inactiva con motivo', async () => {
    const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    const lider = await prisma.persona.create({
      data: { nombres: unico('Líder'), apellidos: 'Cuadrilla', baseId: bases.CTN },
    });

    const creada = await request(app.getHttpServer())
      .post('/api/cuadrillas')
      .set(coordinacion.auth)
      .send({
        codigo: unico('CU').toUpperCase(),
        baseId: bases.CTN,
        liderId: lider.id,
        personaIds: [lider.id],
      })
      .expect(201);
    const id = creada.body.id as number;

    await request(app.getHttpServer())
      .post(`/api/cuadrillas/${id}/inactivar`)
      .set(coordinacion.auth)
      .send({})
      .expect(400);

    await request(app.getHttpServer())
      .post(`/api/cuadrillas/${id}/inactivar`)
      .set(coordinacion.auth)
      .send({ motivo: 'Cuadrilla disuelta' })
      .expect(201);

    const enBd = await prisma.cuadrilla.findUniqueOrThrow({ where: { id } });
    expect(enBd.activo).toBe(false);
  });
});
