/**
 * REQ-039 · Las 5 reglas obligatorias de punta a punta.
 *
 * Recorre el ciclo completo de un servicio contra la API real (base de pruebas), tal como lo
 * haría el equipo de CITEC, y comprueba que cada regla bloquea lo que debe bloquear:
 *
 *   R1  Ningún servicio inicia sin prevalorización
 *   R2  Todo adicional tiene sustento (y autorización si la requiere)
 *   R3  Valorización actualizada en máximo 12 h desde la culminación
 *   R4  Solo Coordinación valida (FINAL) y sin FINAL no hay monto presentado
 *   R5  Toda diferencia se identifica y justifica
 *
 * Si alguna regla deja de cumplirse, esta prueba falla y el CI impide el despliegue.
 */
import { INestApplication } from '@nestjs/common';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { asegurarBases, crearApp, crearItemCatalogo, crearUsuarioConToken, unico } from './util.js';

type Usuario = Awaited<ReturnType<typeof crearUsuarioConToken>>;

const PDF = Buffer.from('%PDF-1.4\n% sustento ficticio\n%%EOF\n');

describe('Reglas obligatorias R1–R5 (flujo completo)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let analista: Usuario;
  let gerencia: Usuario;
  let coordinacion: Usuario;
  let carpetaAdjuntos: string;
  let servicioId: number;
  let motivoDiferencia: number;
  let motivoAdicional: number;
  let cuadrillaId: number;
  let v2Id: number;

  beforeAll(async () => {
    carpetaAdjuntos = mkdtempSync(join(tmpdir(), 'citec-reglas-'));
    process.env.UPLOADS_DIR = carpetaAdjuntos;
    ({ app, prisma } = await crearApp());
    const bases = await asegurarBases(prisma);

    for (const [clave, grupo, nombre, tipo, valor] of [
      ['FACTOR_RENTABILIDAD', 'calculo', 'Factor', 'NUMERO', '1.3'],
      ['IGV', 'calculo', 'IGV', 'PORCENTAJE', '18'],
      ['FORMATO_COTIZACION', 'cotizacion', 'Formato', 'TEXTO', 'CTC-{BASE}-{AAAA}-{NNN}'],
      ['TOLERANCIA', 'calculo', 'Tolerancia', 'PORCENTAJE', '10'],
      ['HORAS_VALORIZACION', 'alertas', 'Horas para valorizar', 'NUMERO', '12'],
      ['CAPACIDAD_CUADRILLA_DIA', 'programacion', 'Capacidad', 'NUMERO', '2'],
      ['HORA_INICIO_CONTRACTUAL', 'programacion', 'Inicio', 'TEXTO', '07:00'],
      ['HORA_FIN_CONTRACTUAL', 'programacion', 'Fin', 'TEXTO', '18:00'],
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

    analista = await crearUsuarioConToken(app, prisma, 'ANALISTA', [bases.CTL]);
    gerencia = await crearUsuarioConToken(app, prisma, 'GERENCIA');
    coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    motivoDiferencia = await crearItemCatalogo(prisma, 'MOTIVO_DIFERENCIA', 'Mayor alcance');
    motivoAdicional = await crearItemCatalogo(prisma, 'MOTIVO_ADICIONAL', 'Hallazgo en campo');

    const instalacion = await prisma.instalacion.create({
      data: { numero: unico('INS'), razonSocial: 'Cliente ficticio S.A.C.', baseId: bases.CTL },
    });
    const actividad = await prisma.actividadPrincipal.create({
      data: { codigo: unico('ACT').toUpperCase(), nombre: 'Mantenimiento preventivo' },
    });
    const cuadrilla = await prisma.cuadrilla.create({
      data: { codigo: unico('CU'), baseId: bases.CTL },
    });

    // El analista registra el servicio y lo programa en el pasado reciente.
    const creado = await post('/servicios', analista, {
      codigoActa: unico('ACTA'),
      instalacionId: instalacion.id,
      actividadId: actividad.id,
      fechaAsignacion: '2026-11-01',
      fechaLimite: '2027-12-31',
    }).expect(201);
    servicioId = creado.body.id;
    cuadrillaId = cuadrilla.id;
  });

  afterAll(async () => {
    await app.close();
    rmSync(carpetaAdjuntos, { recursive: true, force: true });
  });

  const post = (ruta: string, usuario: Usuario, cuerpo: object = {}) =>
    request(app.getHttpServer()).post(`/api${ruta}`).set(usuario.auth).send(cuerpo);

  const subirSustento = async () => {
    const archivo = await request(app.getHttpServer())
      .post(`/api/servicios/${servicioId}/archivos`)
      .set(analista.auth)
      .attach('archivo', PDF, { filename: 'sustento.pdf', contentType: 'application/pdf' })
      .expect(201);
    return archivo.body.id as number;
  };

  it('R1 · sin prevalorización PRELIMINAR no se programa ni se inicia', async () => {
    await post(`/servicios/${servicioId}/programar`, analista, {
      cuadrillaId,
      inicioTentativo: '2026-11-20T09:00',
      finTentativo: '2026-11-20T17:00',
      diasRequeridos: 1,
      dias: [{ fecha: '2026-11-20', horaInicio: '09:00', horaFin: '17:00' }],
    }).expect(409);
    await post(`/servicios/${servicioId}/iniciar`, analista).expect(409);

    // Se arma y cierra la prevalorización: suministro de costo 100 → ingreso 130.
    const v1 = await post(`/servicios/${servicioId}/valorizacion`, analista).expect(201);
    await post(`/valorizaciones/${v1.body.id}/lineas`, analista, {
      seccion: 'SUMINISTRO',
      descripcion: 'Válvula ficticia',
      cantidad: 1,
      costoUnitario: 100,
    }).expect(201);
    await post(`/valorizaciones/${v1.body.id}/cerrar`, analista).expect(201);

    await post(`/servicios/${servicioId}/programar`, analista, {
      cuadrillaId,
      inicioTentativo: '2026-11-20T09:00',
      finTentativo: '2026-11-20T17:00',
      diasRequeridos: 1,
      dias: [{ fecha: '2026-11-20', horaInicio: '09:00', horaFin: '17:00' }],
    }).expect(201);
    await post(`/servicios/${servicioId}/iniciar`, analista, {
      fechaHora: '2026-11-20T09:05:00-05:00',
    }).expect(201);
  });

  it('R2 · un adicional sin sustento no se guarda; si requiere autorización queda pendiente hasta adjuntarla', async () => {
    await post(`/servicios/${servicioId}/adicionales`, analista, {
      descripcion: 'Cambio de manómetro',
      cantidad: 1,
      montoUsd: '20',
      motivoId: motivoAdicional,
      requiereAutorizacion: true,
    }).expect(400);

    const sustentoArchivoId = await subirSustento();
    const adicional = await post(`/servicios/${servicioId}/adicionales`, analista, {
      descripcion: 'Cambio de manómetro',
      cantidad: 1,
      montoUsd: '20',
      motivoId: motivoAdicional,
      requiereAutorizacion: true,
      sustentoArchivoId,
    }).expect(201);
    expect(adicional.body.estado).toBe('PENDIENTE');

    // Autorizar sin el documento de autorización del cliente no procede.
    await post(`/adicionales/${adicional.body.id}/autorizar`, analista).expect(400);
    const autorizacionArchivoId = await subirSustento();
    const autorizado = await post(`/adicionales/${adicional.body.id}/autorizar`, analista, {
      autorizacionArchivoId,
    }).expect(201);
    expect(autorizado.body.estado).toBe('AUTORIZADO');
  });

  it('R3 · valorizar después de 12 h desde la culminación marca el servicio fuera de plazo', async () => {
    const culminado = await post(`/servicios/${servicioId}/culminar`, analista, {
      fechaHora: '2026-11-20T17:00:00-05:00',
    }).expect(201);
    expect(new Date(culminado.body.plazoValorizacion).toISOString()).toBe(
      '2026-11-21T10:00:00.000Z',
    );

    // La valorización actualizada incluye el adicional autorizado y se envía días después.
    const v2 = await post(`/servicios/${servicioId}/valorizacion/nueva-version`, analista).expect(
      201,
    );
    expect(v2.body.lineas.some((l: { origen: string }) => l.origen === 'ADICIONAL')).toBe(true);
    // Un adicional sin partida va a «Otros»: debe registrar su costo antes de validarse.
    const lineaAdicional = v2.body.lineas.find((l: { origen: string }) => l.origen === 'ADICIONAL');
    await post(`/valorizaciones/${v2.body.id}/lineas/${lineaAdicional.id}/editar`, analista, {
      costoUnitario: '12',
    }).expect(201);
    await post(`/valorizaciones/${v2.body.id}/enviar-validacion`, analista).expect(201);

    const servicio = await prisma.servicio.findUniqueOrThrow({ where: { id: servicioId } });
    expect(servicio.valorizadoEn).not.toBeNull();
    expect(servicio.fueraDePlazo).toBe(true);
    v2Id = v2.body.id;
  });

  it('R4 · solo Coordinación valida a FINAL, y sin FINAL no hay monto presentado', async () => {
    await post(`/servicios/${servicioId}/montos/presentado`, coordinacion, {
      monto: '150',
    }).expect(409);

    await post(`/valorizaciones/${v2Id}/validar`, analista, {
      motivoId: motivoDiferencia,
      comentario: 'Adicional autorizado',
    }).expect(403);
    await post(`/valorizaciones/${v2Id}/validar`, gerencia, {
      motivoId: motivoDiferencia,
      comentario: 'Adicional autorizado',
    }).expect(403);

    const validada = await post(`/valorizaciones/${v2Id}/validar`, coordinacion, {
      motivoId: motivoDiferencia,
      comentario: 'Adicional autorizado por el cliente',
    }).expect(201);
    expect(validada.body.estado).toBe('FINAL');
  });

  it('R5 · cada diferencia distinta de cero exige motivo y comentario', async () => {
    const servicio = await prisma.servicio.findUniqueOrThrow({ where: { id: servicioId } });
    expect(servicio.montoPreliminar?.toString()).toBe('130');
    expect(servicio.montoFinal?.toString()).toBe('150');

    // Δ1 = final − preliminar quedó registrada con su motivo al validar.
    const d1 = await prisma.diferencia.findUniqueOrThrow({
      where: { servicioId_tipo: { servicioId, tipo: 'D1' } },
    });
    expect(d1.montoUsd.toString()).toBe('20');
    expect(d1.motivoId).toBe(motivoDiferencia);

    // Δ2 = presentado − final ≠ 0 sin justificar → rechazado.
    await post(`/servicios/${servicioId}/montos/presentado`, coordinacion, {
      monto: '145',
    }).expect(400);
    await post(`/servicios/${servicioId}/montos/presentado`, coordinacion, {
      monto: '145',
      motivoId: motivoDiferencia,
      comentario: 'Descuento acordado con el cliente',
    }).expect(201);

    // Δ3 = aprobado − presentado = 0 → no exige justificación.
    await post(`/servicios/${servicioId}/montos/aprobado`, coordinacion, { monto: '145' }).expect(
      201,
    );

    const diferencias = await prisma.diferencia.findMany({
      where: { servicioId },
      orderBy: { tipo: 'asc' },
    });
    expect(diferencias.map((d) => [d.tipo, d.montoUsd.toString()])).toEqual([
      ['D1', '20'],
      ['D2', '-5'],
      ['D3', '0'],
    ]);
  });
});
