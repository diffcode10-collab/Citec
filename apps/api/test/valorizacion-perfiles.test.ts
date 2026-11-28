import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { asegurarBases, crearApp, crearUsuarioConToken, unico } from './util.js';

interface Linea {
  seccion: string;
  perfilId: number | null;
  unidad: string | null;
  moneda: string;
  costoUnitario: string;
  precioUnitario: string;
}

describe('Perfiles de mano de obra y líneas de mano de obra con perfil', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let bases: Record<'CTN' | 'CTL' | 'CTS', number>;

  beforeAll(async () => {
    ({ app, prisma } = await crearApp());
    bases = await asegurarBases(prisma);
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

  async function abrirVersion(auth: Record<string, string>) {
    const instalacion = await prisma.instalacion.create({
      data: { numero: unico('INS'), razonSocial: 'Cliente ficticio', baseId: bases.CTL },
    });
    const actividad = await prisma.actividadPrincipal.create({
      data: { codigo: unico('ACT').toUpperCase(), nombre: 'Actividad' },
    });
    const servicio = await prisma.servicio.create({
      data: {
        ot: String(Math.floor(70000000 + Math.random() * 9999999)),
        instalacionId: instalacion.id,
        baseId: bases.CTL,
        actividadId: actividad.id,
        codigoActa: 'ACTA',
        fechaAsignacion: new Date('2026-11-01T00:00:00.000Z'),
        fechaLimite: new Date('2026-12-31T00:00:00.000Z'),
      },
    });
    const version = await request(app.getHttpServer())
      .post(`/api/servicios/${servicio.id}/valorizacion`)
      .set(auth)
      .send({})
      .expect(201);
    return version.body.id as number;
  }

  it('Gerencia y Coordinación administran perfiles; los demás solo los consultan', async () => {
    const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    const analista = await crearUsuarioConToken(app, prisma, 'ANALISTA', [bases.CTL]);
    const codigo = unico('tec');

    await request(app.getHttpServer())
      .post('/api/perfiles-mano-obra')
      .set(analista.auth)
      .send({ codigo, nombre: 'Técnico', costo: '20' })
      .expect(403);

    const creado = await request(app.getHttpServer())
      .post('/api/perfiles-mano-obra')
      .set(coordinacion.auth)
      .send({ codigo, nombre: 'Técnico ficticio', tipo: 'DIRECTA', costo: '25.5', moneda: 'PEN' })
      .expect(201);
    expect(creado.body.codigo).toBe(codigo.toUpperCase());
    expect(creado.body.unidad).toBe('H-H');
    expect(Number(creado.body.costo)).toBe(25.5);

    // Código repetido.
    await request(app.getHttpServer())
      .post('/api/perfiles-mano-obra')
      .set(coordinacion.auth)
      .send({ codigo, nombre: 'Otro', costo: '1' })
      .expect(409);

    const editado = await request(app.getHttpServer())
      .patch(`/api/perfiles-mano-obra/${creado.body.id}`)
      .set(coordinacion.auth)
      .send({ costo: '30', tipo: 'INDIRECTA' })
      .expect(200);
    expect(Number(editado.body.costo)).toBe(30);
    expect(editado.body.tipo).toBe('INDIRECTA');

    // Un costo con más de 4 decimales no se acepta.
    await request(app.getHttpServer())
      .patch(`/api/perfiles-mano-obra/${creado.body.id}`)
      .set(coordinacion.auth)
      .send({ costo: '1.12345' })
      .expect(400);

    await request(app.getHttpServer())
      .post(`/api/perfiles-mano-obra/${creado.body.id}/inactivar`)
      .set(coordinacion.auth)
      .send({ motivo: 'Perfil en desuso' })
      .expect(201);

    const activos = await request(app.getHttpServer())
      .get('/api/perfiles-mano-obra')
      .query({ activo: true })
      .set(analista.auth)
      .expect(200);
    expect((activos.body as { id: number }[]).some((p) => p.id === creado.body.id)).toBe(false);

    const bitacora = await prisma.bitacora.findMany({
      where: { entidad: 'PerfilManoObra', entidadId: String(creado.body.id) },
      orderBy: { id: 'asc' },
    });
    expect(bitacora.map((b) => b.accion)).toEqual(['CREAR', 'EDITAR', 'INACTIVAR']);
    expect(bitacora.at(-1)?.motivo).toBe('Perfil en desuso');
  });

  it('la línea de mano de obra toma unidad y costo del perfil, y el costo queda congelado', async () => {
    const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    const perfil = await prisma.perfilManoObra.create({
      data: {
        codigo: unico('AYU').toUpperCase(),
        nombre: 'Ayudante ficticio',
        unidad: 'H-H',
        costo: 10,
        moneda: 'USD',
      },
    });
    const versionId = await abrirVersion(coordinacion.auth);

    const respuesta = await request(app.getHttpServer())
      .post(`/api/valorizaciones/${versionId}/lineas`)
      .set(coordinacion.auth)
      .send({ seccion: 'MANO_OBRA', descripcion: 'Ayudante', cantidad: 8, perfilId: perfil.id })
      .expect(201);
    const linea = (respuesta.body.lineas as Linea[]).find((l) => l.perfilId === perfil.id)!;
    expect(linea.unidad).toBe('H-H');
    expect(linea.moneda).toBe('USD');
    expect(Number(linea.costoUnitario)).toBe(10);
    expect(Number(linea.precioUnitario)).toBe(13); // costo × factor 1.3

    // Cambiar el costo del perfil no altera la línea ya valorizada.
    await request(app.getHttpServer())
      .patch(`/api/perfiles-mano-obra/${perfil.id}`)
      .set(coordinacion.auth)
      .send({ costo: '99' })
      .expect(200);
    const releida = await request(app.getHttpServer())
      .get(`/api/valorizaciones/${versionId}`)
      .set(coordinacion.auth)
      .expect(200);
    const congelada = (releida.body.lineas as Linea[]).find((l) => l.perfilId === perfil.id)!;
    expect(Number(congelada.costoUnitario)).toBe(10);
  });

  it('el costo indicado en la línea manda sobre el del perfil, y un perfil inactivo se rechaza', async () => {
    const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    const perfil = await prisma.perfilManoObra.create({
      data: { codigo: unico('ING').toUpperCase(), nombre: 'Ingeniero ficticio', costo: 50 },
    });
    const versionId = await abrirVersion(coordinacion.auth);

    const respuesta = await request(app.getHttpServer())
      .post(`/api/valorizaciones/${versionId}/lineas`)
      .set(coordinacion.auth)
      .send({
        seccion: 'MANO_OBRA',
        descripcion: 'Ingeniero',
        cantidad: 2,
        perfilId: perfil.id,
        unidad: 'DIA',
        costoUnitario: '40',
        moneda: 'PEN',
      })
      .expect(201);
    const linea = (respuesta.body.lineas as Linea[]).find((l) => l.perfilId === perfil.id)!;
    expect(linea.unidad).toBe('DIA');
    expect(linea.moneda).toBe('PEN');
    expect(Number(linea.costoUnitario)).toBe(40);

    await prisma.perfilManoObra.update({ where: { id: perfil.id }, data: { activo: false } });
    await request(app.getHttpServer())
      .post(`/api/valorizaciones/${versionId}/lineas`)
      .set(coordinacion.auth)
      .send({
        seccion: 'MANO_OBRA',
        descripcion: 'Ingeniero',
        cantidad: 1,
        perfilId: perfil.id,
        costoUnitario: '40',
      })
      .expect(400);
  });
});
