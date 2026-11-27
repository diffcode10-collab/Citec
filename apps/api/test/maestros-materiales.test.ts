import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { COLUMNAS_MATERIALES } from '../src/materiales/materiales.service.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { construirXlsx, crearApp, crearUsuarioConToken, unico } from './util.js';

interface Vigencia {
  costo: string;
  vigenteDesde: string;
  vigenteHasta: string | null;
}

describe('Materiales (precio con vigencia)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  beforeAll(async () => {
    ({ app, prisma } = await crearApp());
  });

  afterAll(async () => {
    await app.close();
  });

  it('cambiar el precio abre una vigencia nueva y conserva la anterior', async () => {
    const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    const creado = await request(app.getHttpServer())
      .post('/api/materiales')
      .set(coordinacion.auth)
      .send({
        codigo: unico('MT').toUpperCase(),
        descripcion: 'Material con precio',
        unidad: 'UND',
        precio: { costo: 25, moneda: 'PEN', vigenteDesde: '2026-01-01' },
      })
      .expect(201);
    const id = creado.body.id as number;

    const actualizado = await request(app.getHttpServer())
      .post(`/api/materiales/${id}/precios`)
      .set(coordinacion.auth)
      .send({ costo: 30, moneda: 'PEN', vigenteDesde: '2026-06-01' })
      .expect(201);

    const precios = actualizado.body.precios as Vigencia[];
    expect(precios).toHaveLength(2);
    const anterior = precios.find((p) => p.vigenteDesde === '2026-01-01')!;
    expect(anterior.vigenteHasta).toBe('2026-05-31');
    expect(Number(anterior.costo)).toBe(25);
    expect(Number(actualizado.body.precioVigente.costo)).toBe(30);
  });

  it('importa materiales nuevos con su precio cuando el archivo es válido', async () => {
    const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    const codigo = unico('MT').toUpperCase();
    const archivo = await construirXlsx(COLUMNAS_MATERIALES, [
      [codigo, 'Material importado', 'UND', '', 'Sí', 25.5, 'PEN', '2026-01-01'],
    ]);

    const res = await request(app.getHttpServer())
      .post('/api/materiales/importar?simular=false')
      .set(coordinacion.auth)
      .attach('archivo', archivo, 'materiales.xlsx')
      .expect(201);
    expect(res.body).toMatchObject({ nuevas: 1, cargado: true });

    const enBd = await prisma.material.findUniqueOrThrow({
      where: { codigo },
      include: { precios: true },
    });
    expect(enBd.precios).toHaveLength(1);
    expect(Number(enBd.precios[0]!.costo)).toBe(25.5);
  });
});
