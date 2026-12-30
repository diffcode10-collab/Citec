import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import ExcelJS from 'exceljs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { ArchivosModule } from '../src/archivos/archivos.module.js';
import { EjecucionModule } from '../src/ejecucion/ejecucion.module.js';
import { Prisma } from '../src/generated/prisma/client.js';
import { EstadoServicio, EstadoValorizacion } from '../src/generated/prisma/enums.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { hoy } from '../src/tarifario/utiles.js';
import { asegurarBases, crearItemCatalogo, crearUsuarioConToken, unico } from './util.js';

const PDF = Buffer.from('%PDF-1.4\n% documento ficticio de prueba\n%%EOF\n');

interface LineaFicticia {
  descripcion: string;
  cantidad: number;
  unidad?: string;
  materialId?: number;
  seccion?: 'SUMINISTRO' | 'ACTIVIDAD_SECUNDARIA' | 'MANO_OBRA';
}

function binario(res: request.Response, listo: (error: Error | null, cuerpo: Buffer) => void) {
  const flujo = res as unknown as NodeJS.ReadableStream;
  const partes: Buffer[] = [];
  flujo.on('data', (parte: Buffer) => partes.push(parte));
  flujo.on('end', () => listo(null, Buffer.concat(partes)));
}

describe('Ejecución: inicio, culminación, adicionales y requerimiento (REQ-027/028/030)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let bases: Record<'CTN' | 'CTL' | 'CTS', number>;
  let directorio: string;
  let motivoAdicional: number;

  beforeAll(async () => {
    directorio = await mkdtemp(join(tmpdir(), 'citec-ejecucion-'));
    process.env.UPLOADS_DIR = directorio;
    const modulo = await Test.createTestingModule({
      imports: [AppModule, ArchivosModule, EjecucionModule],
    }).compile();
    app = modulo.createNestApplication();
    app.setGlobalPrefix('api');
    app.use(cookieParser());
    await app.init();
    prisma = app.get(PrismaService);
    bases = await asegurarBases(prisma);
    await prisma.parametro.upsert({
      where: { clave: 'HORAS_VALORIZACION' },
      update: { valor: '12' },
      create: {
        clave: 'HORAS_VALORIZACION',
        grupo: 'alertas',
        nombre: 'Plazo para valorizar',
        tipo: 'NUMERO',
        valor: '12',
      },
    });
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
    motivoAdicional = await crearItemCatalogo(prisma, 'MOTIVO_ADICIONAL', 'Hallazgo en campo');
  });

  afterAll(async () => {
    await app.close();
    await rm(directorio, { recursive: true, force: true });
  });

  // ───────────── Datos ficticios ─────────────

  async function crearServicio(
    opciones: {
      baseId?: number;
      estado?: EstadoServicio;
      cuadrilla?: boolean;
      fechaProgramada?: string;
      codigoActa?: string;
    } = {},
  ) {
    const baseId = opciones.baseId ?? bases.CTL;
    const instalacion = await prisma.instalacion.create({
      data: { numero: unico('INS'), razonSocial: unico('Cliente ficticio'), baseId },
    });
    const actividad = await prisma.actividadPrincipal.create({
      data: { codigo: unico('ACT').toUpperCase(), nombre: 'Actividad ficticia' },
    });
    const cuadrilla =
      opciones.cuadrilla === false
        ? null
        : await prisma.cuadrilla.create({ data: { codigo: unico('CU'), baseId } });
    const servicio = await prisma.servicio.create({
      data: {
        instalacionId: instalacion.id,
        baseId,
        actividadId: actividad.id,
        codigoActa: opciones.codigoActa ?? unico('ACTA').toUpperCase(),
        fechaAsignacion: new Date('2026-11-01T00:00:00.000Z'),
        fechaLimite: new Date('2026-12-31T00:00:00.000Z'),
        estado: opciones.estado ?? 'PROGRAMADO',
        cuadrillaId: cuadrilla?.id ?? null,
        fechaProgramada: new Date(`${opciones.fechaProgramada ?? '2026-11-20'}T00:00:00.000Z`),
        diasRequeridos: 1,
        // REQ-057: el plan está en los días; un servicio de un día tiene su día n.º 1.
        dias: {
          create: {
            numero: 1,
            fecha: new Date(`${opciones.fechaProgramada ?? '2026-11-20'}T00:00:00.000Z`),
            horaInicio: '08:00',
            horaFin: '12:00',
            horasEstimadas: 4,
            estado: opciones.estado === 'CANCELADO' ? 'ANULADO' : 'PROGRAMADO',
          },
        },
      },
    });
    return {
      servicioId: servicio.id,
      instalacion: instalacion.numero,
      razonSocial: instalacion.razonSocial,
      codigoActa: servicio.codigoActa,
    };
  }

  /** Versión de valorización ficticia (por defecto la v1 PRELIMINAR cerrada). */
  async function crearVersion(
    servicioId: number,
    lineas: LineaFicticia[] = [{ descripcion: 'Línea ficticia', cantidad: 1 }],
    numero = 1,
    estado: EstadoValorizacion = 'PRELIMINAR',
  ) {
    await prisma.versionValorizacion.create({
      data: {
        servicioId,
        numero,
        estado,
        tipoCambio: 3.8,
        fechaTipoCambio: new Date('2026-01-01T00:00:00.000Z'),
        factorRentabilidad: 1.3,
        cerradoEn: estado === 'BORRADOR' ? null : new Date(),
        lineas: {
          create: lineas.map((l, orden) => ({
            seccion: l.seccion ?? 'SUMINISTRO',
            orden,
            descripcion: l.descripcion,
            unidad: l.unidad ?? 'UND',
            cantidad: l.cantidad,
            materialId: l.materialId ?? null,
          })),
        },
      },
    });
  }

  async function subirPdf(servicioId: number, auth: Record<string, string>) {
    const respuesta = await request(app.getHttpServer())
      .post(`/api/servicios/${servicioId}/archivos`)
      .set(auth)
      .attach('archivo', PDF, { filename: 'sustento.pdf', contentType: 'application/pdf' })
      .expect(201);
    return respuesta.body.id as number;
  }

  // ───────────── REQ-027: inicio y culminación ─────────────

  it('regla R1: sin PRELIMINAR no se inicia ni se culmina (409)', async () => {
    const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    const { servicioId } = await crearServicio();
    // Un borrador abierto no cuenta como prevalorización.
    await crearVersion(servicioId, undefined, 1, 'BORRADOR');

    const inicio = await request(app.getHttpServer())
      .post(`/api/servicios/${servicioId}/iniciar`)
      .set(coordinacion.auth)
      .send({})
      .expect(409);
    expect(inicio.body.message).toMatch(/R1/);
    const culminacion = await request(app.getHttpServer())
      .post(`/api/servicios/${servicioId}/culminar`)
      .set(coordinacion.auth)
      .send({})
      .expect(409);
    expect(culminacion.body.message).toMatch(/PRELIMINAR/);

    const servicio = await prisma.servicio.findUniqueOrThrow({ where: { id: servicioId } });
    expect(servicio.estado).toBe('PROGRAMADO');
    expect(servicio.inicioReal).toBeNull();
  });

  it('inicia una sola vez y respeta la base del usuario', async () => {
    const supervisor = await crearUsuarioConToken(app, prisma, 'SUPERVISOR', [bases.CTL]);
    const analistaSur = await crearUsuarioConToken(app, prisma, 'ANALISTA', [bases.CTS]);
    const { servicioId } = await crearServicio();
    await crearVersion(servicioId);

    await request(app.getHttpServer())
      .post(`/api/servicios/${servicioId}/iniciar`)
      .set(analistaSur.auth)
      .send({})
      .expect(403);

    const inicio = new Date(Date.now() - 2 * 60 * 60 * 1000);
    const iniciado = await request(app.getHttpServer())
      .post(`/api/servicios/${servicioId}/iniciar`)
      .set(supervisor.auth)
      .send({ fechaHora: inicio.toISOString() })
      .expect(201);
    expect(new Date(iniciado.body.inicioReal).getTime()).toBe(inicio.getTime());
    expect(iniciado.body.estado).toBe('PROGRAMADO');

    await request(app.getHttpServer())
      .post(`/api/servicios/${servicioId}/iniciar`)
      .set(supervisor.auth)
      .send({})
      .expect(409);
  });

  it('culmina: pasa a EJECUTADO, guarda quién culminó y devuelve el plazo de valorización', async () => {
    const analista = await crearUsuarioConToken(app, prisma, 'ANALISTA', [bases.CTL]);
    const { servicioId } = await crearServicio({ estado: 'REPROGRAMADO' });
    await crearVersion(servicioId);

    const culminadoEn = new Date(Date.now() - 30 * 60 * 1000);
    const respuesta = await request(app.getHttpServer())
      .post(`/api/servicios/${servicioId}/culminar`)
      .set(analista.auth)
      .send({ fechaHora: culminadoEn.toISOString(), comentario: 'Trabajo terminado' })
      .expect(201);
    expect(respuesta.body.estado).toBe('EJECUTADO');
    expect(respuesta.body.culminadoPorId).toBe(analista.id);
    expect(respuesta.body.culminadoPor.id).toBe(analista.id);
    expect(new Date(respuesta.body.culminadoEn).getTime()).toBe(culminadoEn.getTime());
    // Sin inicio previo, el inicio real toma la hora de culminación.
    expect(new Date(respuesta.body.inicioReal).getTime()).toBe(culminadoEn.getTime());
    expect(Number(respuesta.body.horasValorizacion)).toBe(12);
    expect(new Date(respuesta.body.plazoValorizacion).getTime()).toBe(
      culminadoEn.getTime() + 12 * 60 * 60 * 1000,
    );

    const historial = await prisma.historialServicio.findFirstOrThrow({
      where: { servicioId, tipo: 'CULMINACION' },
    });
    expect(historial.comentario).toBe('Trabajo terminado');
    expect(historial.usuarioId).toBe(analista.id);
    expect(
      await prisma.bitacora.count({
        where: { entidad: 'Servicio', entidadId: String(servicioId), accion: 'CULMINAR' },
      }),
    ).toBe(1);

    // Ya ejecutado: no se culmina dos veces.
    await request(app.getHttpServer())
      .post(`/api/servicios/${servicioId}/culminar`)
      .set(analista.auth)
      .send({})
      .expect(409);
  });

  it('valida la culminación: fecha futura, estado, cuadrilla y orden respecto del inicio', async () => {
    const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');

    const { servicioId } = await crearServicio();
    await crearVersion(servicioId);
    const futura = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    const respuesta = await request(app.getHttpServer())
      .post(`/api/servicios/${servicioId}/culminar`)
      .set(coordinacion.auth)
      .send({ fechaHora: futura })
      .expect(400);
    expect(respuesta.body.message).toMatch(/futura/);
    await request(app.getHttpServer())
      .post(`/api/servicios/${servicioId}/culminar`)
      .set(coordinacion.auth)
      .send({ fechaHora: '28/11/2026 10:00' })
      .expect(400);

    // Culminación anterior al inicio registrado.
    const inicio = new Date(Date.now() - 60 * 60 * 1000);
    await request(app.getHttpServer())
      .post(`/api/servicios/${servicioId}/iniciar`)
      .set(coordinacion.auth)
      .send({ fechaHora: inicio.toISOString() })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/servicios/${servicioId}/culminar`)
      .set(coordinacion.auth)
      .send({ fechaHora: new Date(inicio.getTime() - 60_000).toISOString() })
      .expect(400);

    // Solo desde PROGRAMADO o REPROGRAMADO.
    const pendiente = await crearServicio({ estado: 'PENDIENTE' });
    await crearVersion(pendiente.servicioId);
    await request(app.getHttpServer())
      .post(`/api/servicios/${pendiente.servicioId}/culminar`)
      .set(coordinacion.auth)
      .send({})
      .expect(409);

    // Con cuadrilla asignada.
    const sinCuadrilla = await crearServicio({ cuadrilla: false });
    await crearVersion(sinCuadrilla.servicioId);
    const sinCuadrillaRespuesta = await request(app.getHttpServer())
      .post(`/api/servicios/${sinCuadrilla.servicioId}/culminar`)
      .set(coordinacion.auth)
      .send({})
      .expect(409);
    expect(sinCuadrillaRespuesta.body.message).toMatch(/cuadrilla/);
  });

  // ───────────── REQ-028: adicionales ─────────────

  it('regla R2: el adicional no se guarda sin un sustento válido del mismo servicio', async () => {
    const analista = await crearUsuarioConToken(app, prisma, 'ANALISTA', [bases.CTL]);
    const { servicioId } = await crearServicio();
    const otro = await crearServicio();
    const base = {
      descripcion: 'Cambio de manómetro (ficticio)',
      cantidad: 1,
      montoUsd: '45.50',
      motivoId: motivoAdicional,
      requiereAutorizacion: false,
    };

    const sinSustento = await request(app.getHttpServer())
      .post(`/api/servicios/${servicioId}/adicionales`)
      .set(analista.auth)
      .send(base)
      .expect(400);
    expect(sinSustento.body.message).toMatch(/R2/);

    // Archivo de otro servicio.
    const ajeno = await subirPdf(otro.servicioId, analista.auth);
    await request(app.getHttpServer())
      .post(`/api/servicios/${servicioId}/adicionales`)
      .set(analista.auth)
      .send({ ...base, sustentoArchivoId: ajeno })
      .expect(400);

    // Archivo anulado.
    const anulado = await subirPdf(servicioId, analista.auth);
    await request(app.getHttpServer())
      .post(`/api/archivos/${anulado}/anular`)
      .set(analista.auth)
      .send({ motivo: 'Equivocado' })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/servicios/${servicioId}/adicionales`)
      .set(analista.auth)
      .send({ ...base, sustentoArchivoId: anulado })
      .expect(409);

    // Sin partida, el monto es obligatorio y mayor que cero.
    const sustento = await subirPdf(servicioId, analista.auth);
    await request(app.getHttpServer())
      .post(`/api/servicios/${servicioId}/adicionales`)
      .set(analista.auth)
      .send({ ...base, montoUsd: undefined, sustentoArchivoId: sustento })
      .expect(400);
    await request(app.getHttpServer())
      .post(`/api/servicios/${servicioId}/adicionales`)
      .set(analista.auth)
      .send({ ...base, montoUsd: 0, sustentoArchivoId: sustento })
      .expect(400);

    // Válido: sin autorización del cliente queda AUTORIZADO.
    const creado = await request(app.getHttpServer())
      .post(`/api/servicios/${servicioId}/adicionales`)
      .set(analista.auth)
      .send({ ...base, sustentoArchivoId: sustento })
      .expect(201);
    expect(creado.body.estado).toBe('AUTORIZADO');
    expect(creado.body.montoUsd).toBe('45.5');
    expect(creado.body.sustento.id).toBe(sustento);
    expect(creado.body.resueltoEn).not.toBeNull();

    // El mismo archivo no respalda dos adicionales.
    await request(app.getHttpServer())
      .post(`/api/servicios/${servicioId}/adicionales`)
      .set(analista.auth)
      .send({ ...base, sustentoArchivoId: sustento })
      .expect(409);
    // El sustento de un adicional vigente no se anula.
    await request(app.getHttpServer())
      .post(`/api/archivos/${sustento}/anular`)
      .set(analista.auth)
      .send({ motivo: 'Intento' })
      .expect(409);
  });

  it('con partida calcula el monto con la tarifa vigente (USD y PEN convertido)', async () => {
    const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    const { servicioId } = await crearServicio();
    const crearPartida = (monto: number, moneda: 'USD' | 'PEN', desde: string) =>
      prisma.partida.create({
        data: {
          codigo: unico('PT').toUpperCase(),
          descripcion: 'Partida ficticia',
          unidad: 'UND',
          tarifas: {
            create: { monto, moneda, vigenteDesde: new Date(`${desde}T00:00:00.000Z`) },
          },
        },
      });

    const usd = await crearPartida(25.5, 'USD', '2026-01-01');
    const enUsd = await request(app.getHttpServer())
      .post(`/api/servicios/${servicioId}/adicionales`)
      .set(coordinacion.auth)
      .send({
        partidaId: usd.id,
        descripcion: 'Partida adicional',
        cantidad: '3',
        motivoId: motivoAdicional,
        requiereAutorizacion: true,
        sustentoArchivoId: await subirPdf(servicioId, coordinacion.auth),
      })
      .expect(201);
    expect(enUsd.body.montoUsd).toBe('76.5');
    expect(enUsd.body.estado).toBe('PENDIENTE');
    expect(enUsd.body.calculo.moneda).toBe('USD');

    // En soles: monto / tipo de cambio (venta) vigente a hoy.
    const pen = await crearPartida(100, 'PEN', '2026-01-01');
    const tc = await prisma.tipoCambio.findFirstOrThrow({
      where: { fecha: { lte: hoy() } },
      orderBy: { fecha: 'desc' },
    });
    const enPen = await request(app.getHttpServer())
      .post(`/api/servicios/${servicioId}/adicionales`)
      .set(coordinacion.auth)
      .send({
        partidaId: pen.id,
        descripcion: 'Partida en soles',
        cantidad: 2,
        motivoId: motivoAdicional,
        requiereAutorizacion: false,
        sustentoArchivoId: await subirPdf(servicioId, coordinacion.auth),
      })
      .expect(201);
    const esperado = new Prisma.Decimal(200).div(tc.venta).toDecimalPlaces(4);
    expect(new Prisma.Decimal(enPen.body.montoUsd).equals(esperado)).toBe(true);
    expect(new Prisma.Decimal(enPen.body.calculo.tipoCambio).equals(tc.venta)).toBe(true);

    // Sin tarifa vigente (empieza en el futuro) → 409.
    const futura = await crearPartida(10, 'USD', '2099-01-01');
    const sinTarifa = await request(app.getHttpServer())
      .post(`/api/servicios/${servicioId}/adicionales`)
      .set(coordinacion.auth)
      .send({
        partidaId: futura.id,
        descripcion: 'Sin tarifa',
        cantidad: 1,
        motivoId: motivoAdicional,
        requiereAutorizacion: false,
        sustentoArchivoId: await subirPdf(servicioId, coordinacion.auth),
      })
      .expect(409);
    expect(sinTarifa.body.message).toMatch(/tarifa vigente/);
  });

  it('pendiente: autorizar exige el archivo del cliente, rechazar exige comentario, anular deja bitácora', async () => {
    const analista = await crearUsuarioConToken(app, prisma, 'ANALISTA', [bases.CTL]);
    const analistaSur = await crearUsuarioConToken(app, prisma, 'ANALISTA', [bases.CTS]);
    const { servicioId } = await crearServicio();
    const crear = async () => {
      const respuesta = await request(app.getHttpServer())
        .post(`/api/servicios/${servicioId}/adicionales`)
        .set(analista.auth)
        .send({
          descripcion: 'Andamio adicional (ficticio)',
          cantidad: 1,
          montoUsd: 120,
          motivoId: motivoAdicional,
          requiereAutorizacion: true,
          sustentoArchivoId: await subirPdf(servicioId, analista.auth),
        })
        .expect(201);
      expect(respuesta.body.estado).toBe('PENDIENTE');
      return respuesta.body.id as number;
    };

    const aAutorizar = await crear();
    await request(app.getHttpServer())
      .post(`/api/adicionales/${aAutorizar}/autorizar`)
      .set(analista.auth)
      .send({})
      .expect(400);
    await request(app.getHttpServer())
      .post(`/api/adicionales/${aAutorizar}/autorizar`)
      .set(analistaSur.auth)
      .send({})
      .expect(403);
    const autorizacion = await subirPdf(servicioId, analista.auth);
    const autorizado = await request(app.getHttpServer())
      .post(`/api/adicionales/${aAutorizar}/autorizar`)
      .set(analista.auth)
      .send({ autorizacionArchivoId: autorizacion })
      .expect(201);
    expect(autorizado.body.estado).toBe('AUTORIZADO');
    expect(autorizado.body.autorizacion.id).toBe(autorizacion);
    // Solo un pendiente se autoriza o rechaza.
    await request(app.getHttpServer())
      .post(`/api/adicionales/${aAutorizar}/rechazar`)
      .set(analista.auth)
      .send({ comentario: 'Tarde' })
      .expect(409);

    const aRechazar = await crear();
    await request(app.getHttpServer())
      .post(`/api/adicionales/${aRechazar}/rechazar`)
      .set(analista.auth)
      .send({})
      .expect(400);
    const rechazado = await request(app.getHttpServer())
      .post(`/api/adicionales/${aRechazar}/rechazar`)
      .set(analista.auth)
      .send({ comentario: 'El cliente no lo aprobó' })
      .expect(201);
    expect(rechazado.body.estado).toBe('RECHAZADO');
    expect(rechazado.body.comentario).toBe('El cliente no lo aprobó');

    // Anular: queda fuera del listado por defecto y libera su sustento para anularlo.
    const anulado = await request(app.getHttpServer())
      .post(`/api/adicionales/${aAutorizar}/anular`)
      .set(analista.auth)
      .send({ motivo: 'Registrado por error' })
      .expect(201);
    expect(anulado.body.anuladoEn).not.toBeNull();
    await request(app.getHttpServer())
      .post(`/api/adicionales/${aAutorizar}/anular`)
      .set(analista.auth)
      .send({ motivo: 'Otra vez' })
      .expect(409);
    await request(app.getHttpServer())
      .post(`/api/archivos/${autorizado.body.sustento.id}/anular`)
      .set(analista.auth)
      .send({ motivo: 'Ya no aplica' })
      .expect(201);

    const lista = await request(app.getHttpServer())
      .get(`/api/servicios/${servicioId}/adicionales`)
      .set(analista.auth)
      .expect(200);
    expect(lista.body.map((a: { id: number }) => a.id)).toEqual([aRechazar]);
    const todos = await request(app.getHttpServer())
      .get(`/api/servicios/${servicioId}/adicionales?incluirAnulados=true`)
      .set(analista.auth)
      .expect(200);
    expect(todos.body).toHaveLength(2);

    const acciones = await prisma.bitacora.findMany({
      where: { entidad: 'Adicional', entidadId: String(aAutorizar) },
      orderBy: { id: 'asc' },
    });
    expect(acciones.map((b) => b.accion)).toEqual(['CREAR', 'AUTORIZAR', 'ANULAR']);
  });

  // ───────────── REQ-030: requerimiento de materiales ─────────────

  it('agrega lo de la última versión de cada servicio y exporta a Excel y PDF', async () => {
    const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    const analistaSur = await crearUsuarioConToken(app, prisma, 'ANALISTA', [bases.CTS]);
    const material = await prisma.material.create({
      data: {
        codigo: unico('MAT').toUpperCase(),
        descripcion: 'Válvula ficticia de 1"',
        unidad: 'UND',
      },
    });
    const sinMaterial = unico('Pintura ficticia');

    // Servicio A: PRELIMINAR con 3 válvulas y 1.5 de pintura.
    const a = await crearServicio({ fechaProgramada: '2031-03-10' });
    await crearVersion(a.servicioId, [
      { descripcion: 'Válvula', cantidad: 3, materialId: material.id },
      { descripcion: sinMaterial, cantidad: 1.5, unidad: 'GLN' },
      { descripcion: 'Partida', cantidad: 9, seccion: 'ACTIVIDAD_SECUNDARIA' },
    ]);
    // Servicio B: v1 con 1, v2 cerrada con 2 y un borrador v3 con 7, que es la que vale (REQ-141).
    const b = await crearServicio({ fechaProgramada: '2031-03-20' });
    await crearVersion(b.servicioId, [{ descripcion: 'V', cantidad: 1, materialId: material.id }]);
    await crearVersion(
      b.servicioId,
      [
        { descripcion: 'V', cantidad: 2, materialId: material.id },
        { descripcion: sinMaterial, cantidad: 0.5, unidad: 'GLN' },
      ],
      2,
      'EN_ACTUALIZACION',
    );
    await crearVersion(
      b.servicioId,
      [
        { descripcion: 'V', cantidad: 7, materialId: material.id },
        { descripcion: sinMaterial, cantidad: 0.5, unidad: 'GLN' },
      ],
      3,
      'BORRADOR',
    );
    // Servicio C: con prevalorización y todavía sin fecha.
    const c = await crearServicio({ estado: 'PENDIENTE' });
    await prisma.servicioDia.deleteMany({ where: { servicioId: c.servicioId } });
    await crearVersion(c.servicioId, [
      { descripcion: 'V', cantidad: 4, materialId: material.id },
      { descripcion: 'partida', cantidad: 2, seccion: 'ACTIVIDAD_SECUNDARIA' },
      { descripcion: 'Ayudante', cantidad: 8, seccion: 'MANO_OBRA' },
    ]);
    // REQ-084: un servicio ya ejecutado no pide materiales, aunque su día esté en el rango.
    const ejecutado = await crearServicio({ fechaProgramada: '2031-03-12', estado: 'EJECUTADO' });
    await crearVersion(ejecutado.servicioId, [
      { descripcion: 'V', cantidad: 40, materialId: material.id },
    ]);
    // Cancelado y fuera de rango: no cuentan.
    const cancelado = await crearServicio({ fechaProgramada: '2031-03-15', estado: 'CANCELADO' });
    await crearVersion(cancelado.servicioId, [
      { descripcion: 'V', cantidad: 50, materialId: material.id },
    ]);
    const fuera = await crearServicio({ fechaProgramada: '2031-04-02' });
    await crearVersion(fuera.servicioId, [
      { descripcion: 'V', cantidad: 70, materialId: material.id },
    ]);

    const consulta = `baseId=${bases.CTL}&desde=2031-03-01&hasta=2031-03-31`;
    const respuesta = await request(app.getHttpServer())
      .get(`/api/requerimiento-materiales?${consulta}`)
      .set(coordinacion.auth)
      .expect(200);
    const valvula = respuesta.body.items.find(
      (i: { materialId: number | null }) => i.materialId === material.id,
    );
    expect(valvula.codigo).toBe(material.codigo);
    expect(valvula.unidad).toBe('UND');
    expect(Number(valvula.cantidadTotal)).toBe(14);
    expect(
      valvula.servicios.map((s: { servicioId: number; cantidad: string }) => [
        s.servicioId,
        Number(s.cantidad),
      ]),
    ).toEqual([
      [a.servicioId, 3],
      [b.servicioId, 7],
      // Sin fecha, al final.
      [c.servicioId, 4],
    ]);
    expect(valvula.servicios.map((s: { borrador: boolean }) => s.borrador)).toEqual([
      false,
      true,
      false,
    ]);
    expect(valvula.servicios[2]).toMatchObject({ dias: [], fechaProgramada: null });
    expect(respuesta.body.serviciosSinProgramar).toBeGreaterThanOrEqual(1);
    // El de abril queda fuera del rango, pero la pantalla lo avisa.
    expect(respuesta.body.fueraDeRango.cantidad).toBeGreaterThanOrEqual(1);
    expect(respuesta.body.fueraDeRango.hasta >= '2031-04-02').toBe(true);
    // Lo escrito como actividad va en su lista, sumado por descripción; la mano de obra, no.
    const deEstos = respuesta.body.actividades.filter(
      (x: { servicios: { servicioId: number }[] }) =>
        x.servicios.some((s) => [a.servicioId, c.servicioId].includes(s.servicioId)),
    );
    expect(deEstos).toHaveLength(1);
    expect(deEstos[0]).toMatchObject({ descripcion: 'Partida', bloque: 'Actividades' });
    expect(
      deEstos[0].servicios
        .filter((s: { servicioId: number }) => [a.servicioId, c.servicioId].includes(s.servicioId))
        .map((s: { cantidad: string }) => Number(s.cantidad)),
    ).toEqual([9, 2]);
    // REQ-060: cada servicio se identifica por su código de acta y el nombre de la instalación.
    expect(valvula.servicios[0].codigoActa).toBe(a.codigoActa);
    expect(valvula.servicios[0].instalacion).toBe(a.instalacion);
    expect(valvula.servicios[0].razonSocial).toBe(a.razonSocial);
    expect(valvula.servicios[0]).not.toHaveProperty('ot');

    const pintura = respuesta.body.items.find(
      (i: { descripcion: string }) => i.descripcion === sinMaterial,
    );
    expect(pintura.materialId).toBeNull();
    expect(pintura.unidad).toBe('GLN');
    expect(Number(pintura.cantidadTotal)).toBe(2);
    // Las partidas (B.2) no son materiales.
    expect(
      respuesta.body.items.some((i: { descripcion: string }) => i.descripcion === 'Partida'),
    ).toBe(false);

    // REQ-084: el mismo requerimiento se descarga en PDF.
    const pdf = await request(app.getHttpServer())
      .get(`/api/requerimiento-materiales/pdf?${consulta}`)
      .set(coordinacion.auth)
      .responseType('blob')
      .expect(200);
    expect(pdf.headers['content-type']).toContain('application/pdf');
    expect(pdf.headers['content-disposition']).toContain(
      'requerimiento-materiales-2031-03-01-a-2031-03-31.pdf',
    );
    expect((pdf.body as Buffer).subarray(0, 4).toString()).toBe('%PDF');

    // Filtro de base: un analista de otra base no consulta Lima.
    await request(app.getHttpServer())
      .get(`/api/requerimiento-materiales?${consulta}`)
      .set(analistaSur.auth)
      .expect(403);
    const propio = await request(app.getHttpServer())
      .get('/api/requerimiento-materiales?desde=2031-03-01&hasta=2031-03-31')
      .set(analistaSur.auth)
      .expect(200);
    expect(
      propio.body.items.some((i: { materialId: number | null }) => i.materialId === material.id),
    ).toBe(false);
    // Rango inválido.
    await request(app.getHttpServer())
      .get('/api/requerimiento-materiales?desde=2031-03-31&hasta=2031-03-01')
      .set(coordinacion.auth)
      .expect(400);

    const excel = await request(app.getHttpServer())
      .get(`/api/requerimiento-materiales/excel?${consulta}`)
      .set(coordinacion.auth)
      .buffer(true)
      .parse(binario)
      .expect(200);
    expect(excel.headers['content-type']).toContain('spreadsheetml');
    expect(excel.headers['content-disposition']).toContain('requerimiento-materiales-2031-03-01');
    const libro = new ExcelJS.Workbook();
    await libro.xlsx.load(excel.body as unknown as ExcelJS.Buffer);
    const resumen = libro.getWorksheet('Resumen')!;
    let fila: ExcelJS.Row | undefined;
    resumen.eachRow((r) => {
      if (r.getCell(1).value === material.codigo) fila = r;
    });
    expect(fila).toBeDefined();
    expect(fila!.getCell(4).value).toBe(14);
    expect(String(fila!.getCell(5).value)).toContain(`${a.codigoActa} · ${a.razonSocial}`);
    const detalle = libro.getWorksheet('Detalle')!;
    expect(detalle.rowCount).toBeGreaterThanOrEqual(5);
    const cabeceraDetalle = (detalle.getRow(1).values as unknown[]).slice(1);
    expect(cabeceraDetalle).toEqual(expect.arrayContaining(['Código de acta', 'Instalación']));
    expect(cabeceraDetalle).not.toContain('OT');
    let filaA: ExcelJS.Row | undefined;
    detalle.eachRow((r) => {
      if (r.getCell(4).value === a.codigoActa) filaA = r;
    });
    expect(filaA?.getCell(6).value).toBe(a.razonSocial);
  }, 60_000);
});
