import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { COLUMNAS_PARTIDAS } from '../src/tarifario/tarifario.service.js';
import { construirXlsx, crearApp, crearUsuarioConToken, unico } from './util.js';

interface Vigencia {
  monto: string;
  vigenteDesde: string;
  vigenteHasta: string | null;
}

describe('Tarifario (partidas y tarifas con vigencia)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  beforeAll(async () => {
    ({ app, prisma } = await crearApp());
  });

  afterAll(async () => {
    await app.close();
  });

  it('cambiar la tarifa abre una vigencia nueva y conserva la anterior', async () => {
    const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    const codigo = unico('PT').toUpperCase();
    const creada = await request(app.getHttpServer())
      .post('/api/partidas')
      .set(coordinacion.auth)
      .send({
        codigo,
        descripcion: 'Partida con tarifa',
        unidad: 'UND',
        tarifa: { monto: 10, moneda: 'USD', vigenteDesde: '2026-01-01' },
      })
      .expect(201);
    const id = creada.body.id as number;

    const actualizada = await request(app.getHttpServer())
      .post(`/api/partidas/${id}/tarifas`)
      .set(coordinacion.auth)
      .send({ monto: 12, moneda: 'USD', vigenteDesde: '2026-06-01' })
      .expect(201);

    const tarifas = actualizada.body.tarifas as Vigencia[];
    expect(tarifas).toHaveLength(2);
    const anterior = tarifas.find((t) => t.vigenteDesde === '2026-01-01')!;
    const nueva = tarifas.find((t) => t.vigenteDesde === '2026-06-01')!;
    expect(anterior.vigenteHasta).toBe('2026-05-31');
    expect(Number(anterior.monto)).toBe(10);
    expect(nueva.vigenteHasta).toBeNull();
    expect(Number(actualizada.body.tarifaVigente.monto)).toBe(12);
  });

  it('la tarifa no se puede cambiar por PATCH (solo con una vigencia nueva)', async () => {
    const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    const creada = await request(app.getHttpServer())
      .post('/api/partidas')
      .set(coordinacion.auth)
      .send({ codigo: unico('PT').toUpperCase(), descripcion: 'Sin tocar tarifa', unidad: 'UND' })
      .expect(201);

    await request(app.getHttpServer())
      .patch(`/api/partidas/${creada.body.id}`)
      .set(coordinacion.auth)
      .send({ monto: 99 })
      .expect(400);
  });

  it('importa partidas nuevas con su tarifa cuando el archivo es válido', async () => {
    const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    const codigo = unico('PT').toUpperCase();
    const archivo = await construirXlsx(COLUMNAS_PARTIDAS, [
      [codigo, 'Partida importada', 'UND', '', '', 'Sí', 10.5, 'USD', '2026-01-01'],
    ]);

    const res = await request(app.getHttpServer())
      .post('/api/partidas/importar?simular=false')
      .set(coordinacion.auth)
      .attach('archivo', archivo, 'partidas.xlsx')
      .expect(201);
    expect(res.body).toMatchObject({ nuevas: 1, cargado: true });

    const enBd = await prisma.partida.findUniqueOrThrow({
      where: { codigo },
      include: { tarifas: true },
    });
    expect(enBd.tarifas).toHaveLength(1);
    expect(Number(enBd.tarifas[0]!.monto)).toBe(10.5);
  });
});
