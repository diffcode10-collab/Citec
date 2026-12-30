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

  it('REQ-132: filtra las que tienen la ubicación por revisar y trae la de Solgas para compararla', async () => {
    const base = await prisma.base.create({
      data: { codigo: unico('U').toUpperCase().slice(-10), nombre: 'Base ficticia' },
    });
    const analista = await crearUsuarioConToken(app, prisma, 'ANALISTA', [base.id]);
    const crear = async (
      ubicacion: { latitud?: string; longitud?: string },
      solgas?: { latitud: string; longitud: string },
    ) => {
      const numero = unico('UB');
      if (solgas) await prisma.instalacionSolgas.create({ data: { numero, ...solgas } });
      return prisma.instalacion.create({
        data: { numero, razonSocial: 'Cliente ficticio', baseId: base.id, ...ubicacion },
      });
    };
    const lima = { latitud: '-12.05', longitud: '-77.05' };
    await crear(lima, lima);
    await crear({}, lima);
    const sinSigno = await crear({ latitud: '12.05', longitud: '-77.05' });
    const lejos = await crear({ latitud: '-13.05', longitud: '-77.05' }, lima);
    const listar = async (ubicacionPorRevisar?: boolean) =>
      (
        await request(app.getHttpServer())
          .get('/api/instalaciones')
          .query({ ubicacionPorRevisar })
          .set(analista.auth)
          .expect(200)
      ).body;
    expect((await listar()).total).toBe(4);
    const { total, datos } = await listar(true);
    expect(total).toBe(2);
    expect(datos.map((i: { id: number }) => i.id).sort()).toEqual([sinSigno.id, lejos.id].sort());
    const detalle = await request(app.getHttpServer())
      .get(`/api/instalaciones/${lejos.id}`)
      .set(analista.auth)
      .expect(200);
    expect(Number(detalle.body.ubicacionSolgas.latitud)).toBe(-12.05);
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

  it('REQ-074: al cargar el tanque, completa los servicios abiertos cuya acta empieza con su serie', async () => {
    const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    const analista = await crearUsuarioConToken(app, prisma, 'ANALISTA', [bases.CTL]);
    const instalacion = await prisma.instalacion.create({
      data: { numero: unico('INS'), razonSocial: 'Cliente Ficticio S.A.', baseId: bases.CTL },
    });
    const actividad = await prisma.actividadPrincipal.create({
      data: { codigo: unico('ACT').toUpperCase(), nombre: 'Mantenimiento demo' },
    });
    const digitos = String(Date.now()).slice(-7);
    const serie = `T${digitos}`;
    const otraSerie = `W${digitos}`;
    const servicio = (codigoActa: string, estado?: 'EJECUTADO') =>
      prisma.servicio.create({
        data: {
          instalacionId: instalacion.id,
          baseId: bases.CTL,
          actividadId: actividad.id,
          codigoActa,
          fechaAsignacion: new Date('2026-10-01T00:00:00.000Z'),
          ...(estado && { estado }),
        },
      });
    // Ficticios: serie + código de servicio + activo + base + 8 dígitos.
    const abierto = await servicio(`${serie}MPVTNQCTL${digitos}1`);
    const ejecutado = await servicio(`${serie}MPVTNQCTL${digitos}2`, 'EJECUTADO');
    const deOtroTanque = await servicio(`${otraSerie}MPVTNQCTL${digitos}3`);

    await request(app.getHttpServer())
      .post(`/api/instalaciones/${instalacion.id}/tanques`)
      .set(coordinacion.auth)
      .send({ serie, capacidadGal: 1000 })
      .expect(201);

    const tanque = await prisma.tanque.findFirstOrThrow({
      where: { instalacionId: instalacion.id, serie },
    });
    const leer = (id: number) => prisma.servicio.findUniqueOrThrow({ where: { id } });
    expect((await leer(abierto.id)).tanqueId).toBe(tanque.id);
    // Un servicio ya ejecutado no se toca, ni uno cuya acta es de otra serie.
    expect((await leer(ejecutado.id)).tanqueId).toBeNull();
    expect((await leer(deOtroTanque.id)).tanqueId).toBeNull();
    const enBitacora = await prisma.bitacora.findFirst({
      where: { entidad: 'Servicio', entidadId: String(abierto.id), accion: 'EDITAR' },
    });
    expect(enBitacora?.motivo).toBe('Tanque identificado por el código de acta');

    // La ruta de completado es de Gerencia y Coordinación.
    await request(app.getHttpServer())
      .post('/api/instalaciones/completar-tanques-servicios')
      .set(analista.auth)
      .expect(403);
    // La base de pruebas se comparte: solo se comprueba lo de esta instalación.
    await prisma.tanque.create({
      data: { instalacionId: instalacion.id, serie: otraSerie, capacidadGal: 500 },
    });
    await request(app.getHttpServer())
      .post('/api/instalaciones/completar-tanques-servicios')
      .set(coordinacion.auth)
      .expect(201);
    expect((await leer(deOtroTanque.id)).tanqueId).not.toBeNull();
    expect((await leer(ejecutado.id)).tanqueId).toBeNull();
  });
});
