import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { COLUMNAS_INSTALACIONES } from '../src/instalaciones/instalaciones.service.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { asegurarBases, construirXlsx, crearApp, crearUsuarioConToken, unico } from './util.js';

describe('Instalaciones', () => {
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

  it('crea una instalación, rechaza el número duplicado y respeta el permiso de base', async () => {
    const analistaLima = await crearUsuarioConToken(app, prisma, 'ANALISTA', [bases.CTL]);
    const numero = unico('INS');

    await request(app.getHttpServer())
      .post('/api/instalaciones')
      .set(analistaLima.auth)
      .send({ numero, razonSocial: 'Cliente de prueba', baseId: bases.CTS })
      .expect(403);

    await request(app.getHttpServer())
      .post('/api/instalaciones')
      .set(analistaLima.auth)
      .send({ numero, razonSocial: 'Cliente de prueba', baseId: bases.CTL })
      .expect(201);

    await request(app.getHttpServer())
      .post('/api/instalaciones')
      .set(analistaLima.auth)
      .send({ numero, razonSocial: 'Otro cliente', baseId: bases.CTL })
      .expect(409);
  });

  it('no permite dos tanques con la misma serie en una instalación', async () => {
    const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    const creada = await request(app.getHttpServer())
      .post('/api/instalaciones')
      .set(coordinacion.auth)
      .send({ numero: unico('INS'), razonSocial: 'Con tanques', baseId: bases.CTN })
      .expect(201);
    const id = creada.body.id as number;
    const serie = unico('SER');

    await request(app.getHttpServer())
      .post(`/api/instalaciones/${id}/tanques`)
      .set(coordinacion.auth)
      .send({ serie, capacidadGal: 500 })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/instalaciones/${id}/tanques`)
      .set(coordinacion.auth)
      .send({ serie, capacidadGal: 1000 })
      .expect(409);
  });

  it('la importación reporta errores y no carga ninguna fila buena si alguna falla', async () => {
    const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    const numeroBueno = unico('IMP');
    const numeroMalaBase = unico('IMP');
    const archivo = await construirXlsx(COLUMNAS_INSTALACIONES, [
      [numeroBueno, 'Fila válida', 'CTL', '', '', '', '', '', '', '', '', '', ''],
      [numeroMalaBase, 'Base inexistente', 'ZZZ', '', '', '', '', '', '', '', '', '', ''],
    ]);

    const respuesta = await request(app.getHttpServer())
      .post('/api/instalaciones/importar?simular=false')
      .set(coordinacion.auth)
      .attach('archivo', archivo, 'instalaciones.xlsx')
      .expect(201);

    expect(respuesta.body.cargado).toBe(false);
    expect(respuesta.body.errores.length).toBeGreaterThan(0);
    const existe = await prisma.instalacion.findUnique({ where: { numero: numeroBueno } });
    expect(existe).toBeNull();
  });

  it('simular no escribe; sin simular carga las filas válidas', async () => {
    const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    const numero = unico('IMP');
    const fila = [
      numero,
      'Cliente importado',
      'CTN',
      '',
      'Av. Ejemplo 1',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
    ];

    const simulado = await construirXlsx(COLUMNAS_INSTALACIONES, [fila]);
    const sim = await request(app.getHttpServer())
      .post('/api/instalaciones/importar?simular=true')
      .set(coordinacion.auth)
      .attach('archivo', simulado, 'instalaciones.xlsx')
      .expect(201);
    expect(sim.body).toMatchObject({ nuevas: 1, cargado: false, simulado: true });
    expect(await prisma.instalacion.findUnique({ where: { numero } })).toBeNull();

    const real = await construirXlsx(COLUMNAS_INSTALACIONES, [fila]);
    const res = await request(app.getHttpServer())
      .post('/api/instalaciones/importar?simular=false')
      .set(coordinacion.auth)
      .attach('archivo', real, 'instalaciones.xlsx')
      .expect(201);
    expect(res.body).toMatchObject({ nuevas: 1, cargado: true });
    const enBd = await prisma.instalacion.findUniqueOrThrow({ where: { numero } });
    expect(enBd.baseId).toBe(bases.CTN);
  });
});
