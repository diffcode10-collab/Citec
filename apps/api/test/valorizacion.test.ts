import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { asegurarBases, crearApp, crearUsuarioConToken, unico } from './util.js';

interface Linea {
  seccion: string;
  precioUnitario: string;
  costoUsd: string;
  ingresoUsd: string;
}

describe('Valorización (prevalorización)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let bases: Record<'CTN' | 'CTL' | 'CTS', number>;

  beforeAll(async () => {
    ({ app, prisma } = await crearApp());
    bases = await asegurarBases(prisma);
    // Parámetros de cálculo (en la BD de pruebas no corre el seed).
    for (const [clave, grupo, nombre, tipo, valor] of [
      ['FACTOR_RENTABILIDAD', 'calculo', 'Factor', 'NUMERO', '1.3'],
      ['IGV', 'calculo', 'IGV', 'PORCENTAJE', '18'],
      ['FORMATO_COTIZACION', 'cotizacion', 'Formato', 'TEXTO', 'CTC-{BASE}-{AAAA}-{NNN}'],
    ] as const) {
      await prisma.parametro.upsert({
        where: { clave },
        update: { valor },
        create: { clave, grupo, nombre, tipo, valor },
      });
    }
    // Algún tipo de cambio vigente (lo exige la apertura de versión).
    await prisma.tipoCambio.upsert({
      where: { fecha: new Date('2026-01-01T00:00:00.000Z') },
      update: {},
      create: {
        fecha: new Date('2026-01-01T00:00:00.000Z'),
        compra: 3.7,
        venta: 3.8,
        fuente: 'MANUAL',
      },
    });
  });

  afterAll(async () => {
    await app.close();
  });

  async function crearServicio(baseId = bases.CTL, ot = '60000010') {
    const instalacion = await prisma.instalacion.create({
      data: { numero: unico('INS'), razonSocial: 'Cliente', baseId },
    });
    const actividad = await prisma.actividadPrincipal.create({
      data: { codigo: unico('ACT').toUpperCase(), nombre: 'Actividad' },
    });
    const servicio = await prisma.servicio.create({
      data: {
        ot,
        instalacionId: instalacion.id,
        baseId,
        actividadId: actividad.id,
        codigoActa: 'ACTA',
        fechaAsignacion: new Date('2026-11-01T00:00:00.000Z'),
        fechaLimite: new Date('2026-12-31T00:00:00.000Z'),
      },
    });
    return servicio.id;
  }

  it('abre una versión en BORRADOR con el snapshot de factor, recargo e IGV', async () => {
    const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    const servicioId = await crearServicio();

    const version = await request(app.getHttpServer())
      .post(`/api/servicios/${servicioId}/valorizacion`)
      .set(coordinacion.auth)
      .send({})
      .expect(201);
    expect(version.body.estado).toBe('BORRADOR');
    expect(Number(version.body.factorRentabilidad)).toBe(1.3);
    expect(Number(version.body.igvPorcentaje)).toBe(18);
    expect(Number(version.body.recargoPorcentaje)).toBe(0);

    // Un segundo borrador abierto no se permite.
    await request(app.getHttpServer())
      .post(`/api/servicios/${servicioId}/valorizacion`)
      .set(coordinacion.auth)
      .send({})
      .expect(409);
  });

  it('usa la tarifa del contrato en lo contractual y el factor en lo no contractual, y cuadra los totales', async () => {
    const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    const partida = await prisma.partida.create({
      data: {
        codigo: unico('PT').toUpperCase(),
        descripcion: 'Partida contractual',
        unidad: 'UND',
        tarifas: {
          create: { monto: 10, moneda: 'USD', vigenteDesde: new Date('2026-01-01T00:00:00.000Z') },
        },
      },
    });
    const servicioId = await crearServicio(bases.CTL, '60000011');
    const version = await request(app.getHttpServer())
      .post(`/api/servicios/${servicioId}/valorizacion`)
      .set(coordinacion.auth)
      .send({})
      .expect(201);
    const versionId = version.body.id as number;

    await request(app.getHttpServer())
      .post(`/api/valorizaciones/${versionId}/lineas`)
      .set(coordinacion.auth)
      .send({
        seccion: 'ACTIVIDAD_SECUNDARIA',
        descripcion: 'Partida',
        cantidad: 2,
        partidaId: partida.id,
      })
      .expect(201);

    const final = await request(app.getHttpServer())
      .post(`/api/valorizaciones/${versionId}/lineas`)
      .set(coordinacion.auth)
      .send({
        seccion: 'SUMINISTRO',
        descripcion: 'Material comprado',
        cantidad: 1,
        costoUnitario: 100,
      })
      .expect(201);

    const lineas = final.body.lineas as Linea[];
    const contractual = lineas.find((l) => l.seccion === 'ACTIVIDAD_SECUNDARIA')!;
    const suministro = lineas.find((l) => l.seccion === 'SUMINISTRO')!;
    expect(Number(contractual.precioUnitario)).toBe(10); // tarifa del contrato
    expect(Number(contractual.ingresoUsd)).toBe(20);
    expect(Number(suministro.precioUnitario)).toBe(130); // 100 × factor 1.3
    expect(Number(suministro.costoUsd)).toBe(100);

    expect(Number(final.body.ingresoUsd)).toBe(150);
    expect(Number(final.body.costoUsd)).toBe(100);
    expect(Number(final.body.margenUsd)).toBe(50);
    expect(Number(final.body.igvUsd)).toBe(27);
    expect(Number(final.body.totalUsd)).toBe(177);
  });

  it('cierra la versión como PRELIMINAR, asigna la cotización y la deja inmutable', async () => {
    const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    const servicioId = await crearServicio(bases.CTL, '60000012');
    const version = await request(app.getHttpServer())
      .post(`/api/servicios/${servicioId}/valorizacion`)
      .set(coordinacion.auth)
      .send({})
      .expect(201);
    const versionId = version.body.id as number;

    // No se cierra sin líneas.
    await request(app.getHttpServer())
      .post(`/api/valorizaciones/${versionId}/cerrar`)
      .set(coordinacion.auth)
      .send({})
      .expect(400);

    await request(app.getHttpServer())
      .post(`/api/valorizaciones/${versionId}/lineas`)
      .set(coordinacion.auth)
      .send({ seccion: 'SUMINISTRO', descripcion: 'Material', cantidad: 1, costoUnitario: 50 })
      .expect(201);

    const cerrada = await request(app.getHttpServer())
      .post(`/api/valorizaciones/${versionId}/cerrar`)
      .set(coordinacion.auth)
      .send({})
      .expect(201);
    expect(cerrada.body.estado).toBe('PRELIMINAR');
    expect(cerrada.body.numeroCotizacion).toMatch(/^CTC-CTL-\d{4}-\d{3}$/);

    const servicio = await prisma.servicio.findUniqueOrThrow({ where: { id: servicioId } });
    expect(Number(servicio.montoPreliminar)).toBe(Number(cerrada.body.ingresoUsd));

    // Cerrada = inmutable: no admite más líneas.
    await request(app.getHttpServer())
      .post(`/api/valorizaciones/${versionId}/lineas`)
      .set(coordinacion.auth)
      .send({ seccion: 'SUMINISTRO', descripcion: 'Otra', cantidad: 1, costoUnitario: 10 })
      .expect(409);
  });

  it('respeta el permiso de base al abrir una versión', async () => {
    const analistaLima = await crearUsuarioConToken(app, prisma, 'ANALISTA', [bases.CTL]);
    const servicioId = await crearServicio(bases.CTS, '60000013');
    await request(app.getHttpServer())
      .post(`/api/servicios/${servicioId}/valorizacion`)
      .set(analistaLima.auth)
      .send({})
      .expect(403);
  });
});
