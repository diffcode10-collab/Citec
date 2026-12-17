/**
 * REQ-056 · Módulo de Homologación con rol SOMA.
 *
 * - El analista registra los requisitos; el SOMA los subsana y mueve el estado.
 * - REQ-072: cada requisito tiene su estado y el de la homologación se calcula con ellos.
 * - Transiciones válidas (función compartida) y «Observado» con comentario.
 * - Regla nueva: un servicio que requiere homologación no se programa, reprograma ni reasigna
 *   hasta que esté concluida.
 * - Filtro de la bolsa y permisos (el SOMA no ve montos).
 */
import { INestApplication } from '@nestjs/common';
import { MENSAJE_HOMOLOGACION_PENDIENTE } from '@citec/shared';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { asegurarBases, crearApp, crearItemCatalogo, crearUsuarioConToken, unico } from './util.js';

type Usuario = Awaited<ReturnType<typeof crearUsuarioConToken>>;

const PDF = Buffer.from('%PDF-1.4\n% sustento ficticio\n%%EOF\n');

describe('Homologación (REQ-056)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let carpetaAdjuntos: string;
  let bases: Awaited<ReturnType<typeof asegurarBases>>;
  let analista: Usuario;
  let soma: Usuario;
  let somaNorte: Usuario;
  let coordinacion: Usuario;
  let gerencia: Usuario;
  let practicante: Usuario;
  let instalacionId: number;
  let actividadId: number;
  let cuadrillaId: number;
  let otraCuadrillaId: number;
  let motivoReprogramacion: number;
  let motivoReasignacion: number;

  beforeAll(async () => {
    carpetaAdjuntos = mkdtempSync(join(tmpdir(), 'citec-homologacion-'));
    process.env.UPLOADS_DIR = carpetaAdjuntos;
    ({ app, prisma } = await crearApp());
    bases = await asegurarBases(prisma);

    for (const [clave, grupo, nombre, tipo, valor] of [
      ['FACTOR_RENTABILIDAD', 'calculo', 'Factor', 'NUMERO', '1.3'],
      ['IGV', 'calculo', 'IGV', 'PORCENTAJE', '18'],
      ['FORMATO_COTIZACION', 'cotizacion', 'Formato', 'TEXTO', 'CTC-{BASE}-{AAAA}-{NNN}'],
      ['TOLERANCIA', 'calculo', 'Tolerancia', 'PORCENTAJE', '10'],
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
    soma = await crearUsuarioConToken(app, prisma, 'SOMA', [bases.CTL]);
    somaNorte = await crearUsuarioConToken(app, prisma, 'SOMA', [bases.CTN]);
    coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    gerencia = await crearUsuarioConToken(app, prisma, 'GERENCIA');
    practicante = await crearUsuarioConToken(app, prisma, 'PRACTICANTE', [bases.CTL]);
    motivoReprogramacion = await crearItemCatalogo(prisma, 'MOTIVO_REPROGRAMACION', 'Clima');
    motivoReasignacion = await crearItemCatalogo(prisma, 'MOTIVO_REASIGNACION', 'Carga');

    const instalacion = await prisma.instalacion.create({
      data: { numero: unico('INS'), razonSocial: 'Cliente ficticio S.A.C.', baseId: bases.CTL },
    });
    instalacionId = instalacion.id;
    const actividad = await prisma.actividadPrincipal.create({
      data: { codigo: unico('ACT').toUpperCase(), nombre: 'Mantenimiento preventivo' },
    });
    actividadId = actividad.id;
    cuadrillaId = (
      await prisma.cuadrilla.create({ data: { codigo: unico('CU'), baseId: bases.CTL } })
    ).id;
    otraCuadrillaId = (
      await prisma.cuadrilla.create({ data: { codigo: unico('CU'), baseId: bases.CTL } })
    ).id;
  });

  afterAll(async () => {
    await app.close();
    rmSync(carpetaAdjuntos, { recursive: true, force: true });
  });

  const http = () => request(app.getHttpServer());
  const post = (ruta: string, usuario: Usuario, cuerpo: object = {}) =>
    http().post(`/api${ruta}`).set(usuario.auth).send(cuerpo);
  const get = (ruta: string, usuario: Usuario) => http().get(`/api${ruta}`).set(usuario.auth);

  /** Servicio nuevo en Lima, con la prevalorización cerrada (R1 cumplida). */
  async function servicioConPreliminar(requiereHomologacion: boolean) {
    const creado = await post('/servicios', analista, {
      codigoActa: unico('ACTA'),
      instalacionId,
      actividadId,
      fechaLimite: '2027-12-31',
      requiereHomologacion,
    }).expect(201);
    const v1 = await post(`/servicios/${creado.body.id}/valorizacion`, analista).expect(201);
    await post(`/valorizaciones/${v1.body.id}/lineas`, analista, {
      seccion: 'SUMINISTRO',
      descripcion: 'Válvula ficticia',
      cantidad: 1,
      costoUnitario: 100,
    }).expect(201);
    await post(`/valorizaciones/${v1.body.id}/cerrar`, analista).expect(201);
    return creado.body as { id: number; codigoActa: string; estadoHomologacion: string | null };
  }

  const programar = (servicioId: number, usuario: Usuario = analista) =>
    post(`/servicios/${servicioId}/programar`, usuario, {
      cuadrillaId,
      inicioTentativo: '2027-01-15T09:00',
      finTentativo: '2027-01-15T13:00',
      diasRequeridos: 1,
      dias: [{ fecha: '2027-01-15', horaInicio: '09:00', horaFin: '13:00' }],
    });

  it('el rol SOMA se asigna en la administración de usuarios, con sus bases', async () => {
    const respuesta = await post('/usuarios', gerencia, {
      usuario: unico('soma').toLowerCase(),
      nombre: 'Responsable SOMA',
      rol: 'SOMA',
      baseIds: [bases.CTL],
      clave: 'clave-segura-123',
    }).expect(201);
    expect(respuesta.body.rol).toBe('SOMA');
  });

  it('flujo completo: requisitos del analista, subsanación y estados del SOMA, y bloqueo de programación', async () => {
    const servicio = await servicioConPreliminar(true);
    expect(servicio.estadoHomologacion).toBe('ELABORADO');

    // Regla: sin homologación concluida no se programa (aunque tenga la PRELIMINAR).
    const bloqueado = await programar(servicio.id).expect(409);
    expect(bloqueado.body.message).toBe(MENSAJE_HOMOLOGACION_PENDIENTE);

    // Sin requisitos no se envía a homologación.
    const sinRequisitos = await post(`/homologacion/${servicio.id}/estado`, soma, {
      estado: 'PENDIENTE_HOMOLOGACION',
    }).expect(409);
    expect(sinRequisitos.body.message).toMatch(/al menos un requisito/);

    // El analista registra los requisitos; el SOMA no los registra.
    await post(`/homologacion/${servicio.id}/requisitos`, soma, {
      descripcion: 'SCTR vigente',
    }).expect(403);
    const sctr = await post(`/homologacion/${servicio.id}/requisitos`, analista, {
      descripcion: 'SCTR vigente del personal',
      observacion: 'Pedido por el cliente',
    }).expect(201);
    const charla = await post(`/homologacion/${servicio.id}/requisitos`, analista, {
      descripcion: 'Charla de inducción',
    }).expect(201);
    const duplicado = await post(`/homologacion/${servicio.id}/requisitos`, analista, {
      descripcion: 'Requisito duplicado',
    }).expect(201);

    const estadoRequisito = (id: number, usuario: Usuario, cuerpo: object) =>
      post(`/homologacion/requisitos/${id}/estado`, usuario, cuerpo);
    const detalle = async () => (await get(`/homologacion/${servicio.id}`, soma).expect(200)).body;

    // El analista no mueve el estado; el SOMA sí, solo por transiciones válidas.
    await post(`/homologacion/${servicio.id}/estado`, analista, {
      estado: 'PENDIENTE_HOMOLOGACION',
    }).expect(403);
    await post(`/homologacion/${servicio.id}/estado`, soma, { estado: 'CONCLUIDO' }).expect(409);
    // «Enviar a homologación» pasa los requisitos elaborados a pendientes (REQ-072).
    await post(`/homologacion/${servicio.id}/estado`, soma, {
      estado: 'PENDIENTE_HOMOLOGACION',
    }).expect(201);
    let actual = await detalle();
    expect(actual.estadoHomologacion).toBe('PENDIENTE_HOMOLOGACION');
    expect(actual.requisitos.map((r: { estado: string }) => r.estado)).toEqual([
      'PENDIENTE_HOMOLOGACION',
      'PENDIENTE_HOMOLOGACION',
      'PENDIENTE_HOMOLOGACION',
    ]);

    // «Observado» exige comentario.
    const sinComentario = await post(`/homologacion/${servicio.id}/estado`, soma, {
      estado: 'OBSERVADO',
    }).expect(409);
    expect(sinComentario.body.message).toMatch(/comentario/);
    await post(`/homologacion/${servicio.id}/estado`, soma, {
      estado: 'OBSERVADO',
      comentario: 'El SCTR está vencido',
    }).expect(201);
    await post(`/homologacion/${servicio.id}/estado`, soma, {
      estado: 'LEVANTAMIENTO_OBSERVACIONES',
    }).expect(201);
    actual = await detalle();
    expect(
      actual.requisitos.every(
        (r: { estado: string }) => r.estado === 'LEVANTAMIENTO_OBSERVACIONES',
      ),
    ).toBe(true);

    // No concluye a mano con requisitos sin concluir.
    const faltan = await post(`/homologacion/${servicio.id}/estado`, soma, {
      estado: 'CONCLUIDO',
    }).expect(409);
    expect(faltan.body.message).toBe('Faltan subsanar 3 requisitos antes de concluir');

    // El analista no cambia el estado de un requisito; el SOMA sí, con sustento y observación.
    await estadoRequisito(sctr.body.id, analista, { estado: 'CONCLUIDO' }).expect(403);
    const conSustento = await http()
      .post(`/api/homologacion/requisitos/${sctr.body.id}/sustento`)
      .set(soma.auth)
      .attach('archivo', PDF, { filename: 'sctr.pdf', contentType: 'application/pdf' })
      .expect(201);
    expect(conSustento.body.sustento.nombreOriginal).toBe('sctr.pdf');
    const concluidoSctr = await estadoRequisito(sctr.body.id, soma, {
      estado: 'CONCLUIDO',
      comentario: 'SCTR renovado',
    }).expect(201);
    expect(concluidoSctr.body).toMatchObject({
      estado: 'CONCLUIDO',
      subsanado: true,
      observacion: 'SCTR renovado',
    });
    await estadoRequisito(charla.body.id, soma, { estado: 'CONCLUIDO' }).expect(201);
    // Con un requisito sin concluir, la homologación sigue en su estado.
    expect((await detalle()).estadoHomologacion).toBe('LEVANTAMIENTO_OBSERVACIONES');

    await post(`/homologacion/${servicio.id}/comentarios`, soma, {
      comentario: 'Documentación enviada al cliente',
    }).expect(201);

    // Nada se borra: el requisito sobrante se anula con motivo y deja de contar. Con eso todos
    // los vigentes quedan concluidos y la homologación concluye sola.
    await post(`/homologacion/requisitos/${duplicado.body.id}/anular`, soma, {
      motivo: 'Duplicado',
    }).expect(403);
    await post(`/homologacion/requisitos/${duplicado.body.id}/anular`, analista, {
      motivo: 'Duplicado',
    }).expect(201);
    const concluido = await detalle();
    expect(concluido.estadoHomologacion).toBe('CONCLUIDO');
    expect(concluido.requisitos).toHaveLength(3);
    expect(
      concluido.requisitos.find((r: { id: number }) => r.id === duplicado.body.id).anuladoEn,
    ).not.toBeNull();

    // Concluida, no admite cambios de requisitos ni de estado, y el SOMA no la reabre.
    await post(`/homologacion/${servicio.id}/requisitos`, analista, {
      descripcion: 'Otro requisito',
    }).expect(409);
    await post(`/homologacion/${servicio.id}/estado`, soma, {
      estado: 'LEVANTAMIENTO_OBSERVACIONES',
      comentario: 'Reabrir',
    }).expect(409);
    const noReabre = await estadoRequisito(sctr.body.id, soma, {
      estado: 'LEVANTAMIENTO_OBSERVACIONES',
      comentario: 'Otro SCTR',
    }).expect(409);
    expect(noReabre.body.message).toMatch(/Gerencia o Coordinación/);

    // Gerencia reabre un requisito, con motivo: la homologación sale de «Concluido» y se
    // vuelve a bloquear la programación; al concluirlo otra vez, concluye sola.
    await estadoRequisito(sctr.body.id, gerencia, { estado: 'LEVANTAMIENTO_OBSERVACIONES' }).expect(
      409,
    );
    await estadoRequisito(sctr.body.id, gerencia, {
      estado: 'LEVANTAMIENTO_OBSERVACIONES',
      comentario: 'Solgas pidió otro SCTR',
    }).expect(201);
    expect((await detalle()).estadoHomologacion).toBe('LEVANTAMIENTO_OBSERVACIONES');
    await programar(servicio.id).expect(409);
    await estadoRequisito(sctr.body.id, soma, { estado: 'CONCLUIDO' }).expect(201);
    expect((await detalle()).estadoHomologacion).toBe('CONCLUIDO');

    // Cada cambio de estado queda en el historial y en la bitácora.
    const historial = await prisma.historialServicio.findMany({
      where: { servicioId: servicio.id, tipo: 'HOMOLOGACION' },
      orderBy: { id: 'asc' },
    });
    const estados = historial
      .map((h) => (h.despues as { estadoHomologacion?: string } | null)?.estadoHomologacion)
      .filter(Boolean);
    expect(estados).toEqual([
      'PENDIENTE_HOMOLOGACION',
      'OBSERVADO',
      'LEVANTAMIENTO_OBSERVACIONES',
      'CONCLUIDO',
      'LEVANTAMIENTO_OBSERVACIONES',
      'CONCLUIDO',
    ]);
    expect(historial.some((h) => h.comentario === 'El SCTR está vencido')).toBe(true);
    expect(historial.some((h) => h.comentario === 'Documentación enviada al cliente')).toBe(true);
    expect(historial.some((h) => h.comentario?.includes('Solgas pidió otro SCTR'))).toBe(true);
    const bitacora = await prisma.bitacora.count({
      where: { entidad: 'Servicio', entidadId: String(servicio.id), accion: 'HOMOLOGACION_ESTADO' },
    });
    expect(bitacora).toBe(6);

    // Concluida: ya se programa.
    await programar(servicio.id).expect(201);
  });

  it('el estado de la homologación sigue al más urgente de sus requisitos (REQ-072)', async () => {
    const servicio = await servicioConPreliminar(true);
    const [a, b] = await Promise.all(
      ['Póliza de responsabilidad civil', 'Examen médico'].map(
        async (descripcion) =>
          (
            await post(`/homologacion/${servicio.id}/requisitos`, analista, { descripcion }).expect(
              201,
            )
          ).body as { id: number },
      ),
    );
    const estado = (id: number, estadoNuevo: string, comentario?: string) =>
      post(`/homologacion/requisitos/${id}/estado`, soma, { estado: estadoNuevo, comentario });
    const actual = async () =>
      (await get(`/homologacion/${servicio.id}`, soma).expect(200)).body.estadoHomologacion;

    // Saltos que no están en el flujo, y «Observado» sin comentario.
    await estado(a.id, 'CONCLUIDO').expect(409);
    await estado(a.id, 'PENDIENTE_HOMOLOGACION').expect(201);
    expect(await actual()).toBe('PENDIENTE_HOMOLOGACION');
    await estado(a.id, 'OBSERVADO').expect(409);
    await estado(a.id, 'OBSERVADO', 'Falta la póliza').expect(201);
    expect(await actual()).toBe('OBSERVADO');

    // Uno concluido y el otro observado: gana el observado. Al levantarse y concluir, concluye todo.
    await estado(b.id, 'PENDIENTE_HOMOLOGACION').expect(201);
    await estado(b.id, 'CONCLUIDO').expect(201);
    expect(await actual()).toBe('OBSERVADO');
    await estado(a.id, 'LEVANTAMIENTO_OBSERVACIONES').expect(201);
    expect(await actual()).toBe('LEVANTAMIENTO_OBSERVACIONES');
    await estado(a.id, 'CONCLUIDO').expect(201);
    expect(await actual()).toBe('CONCLUIDO');
    await programar(servicio.id).expect(201);
  });

  it('tampoco se reprograma ni reasigna un servicio que pasa a requerir homologación', async () => {
    const servicio = await servicioConPreliminar(false);
    await programar(servicio.id).expect(201);
    const marcado = await http()
      .patch(`/api/servicios/${servicio.id}`)
      .set(analista.auth)
      .send({ requiereHomologacion: true })
      .expect(200);
    expect(marcado.body.estadoHomologacion).toBe('ELABORADO');

    const reprogramado = await post(`/servicios/${servicio.id}/reprogramar`, analista, {
      fechaProgramada: '2027-01-20',
      motivoId: motivoReprogramacion,
      accionTomada: 'Se coordinó la nueva fecha con el cliente',
    }).expect(409);
    expect(reprogramado.body.message).toBe(MENSAJE_HOMOLOGACION_PENDIENTE);
    await post(`/servicios/${servicio.id}/reasignar`, analista, {
      cuadrillaId: otraCuadrillaId,
      motivoId: motivoReasignacion,
    }).expect(409);

    // Mientras siga en «Elaborado», el analista puede corregir la marca.
    await http()
      .patch(`/api/servicios/${servicio.id}`)
      .set(analista.auth)
      .send({ requiereHomologacion: false })
      .expect(200);
    await post(`/servicios/${servicio.id}/reprogramar`, analista, {
      fechaProgramada: '2027-01-20',
      motivoId: motivoReprogramacion,
      accionTomada: 'Se coordinó la nueva fecha con el cliente',
    }).expect(201);
  });

  it('con la homologación en curso, solo Gerencia o Coordinación quitan la marca', async () => {
    const servicio = await servicioConPreliminar(true);
    await post(`/homologacion/${servicio.id}/requisitos`, analista, {
      descripcion: 'Póliza vigente',
    }).expect(201);
    await post(`/homologacion/${servicio.id}/estado`, coordinacion, {
      estado: 'PENDIENTE_HOMOLOGACION',
    }).expect(201);
    await http()
      .patch(`/api/servicios/${servicio.id}`)
      .set(analista.auth)
      .send({ requiereHomologacion: false })
      .expect(403);
    const desmarcado = await http()
      .patch(`/api/servicios/${servicio.id}`)
      .set(coordinacion.auth)
      .send({ requiereHomologacion: false })
      .expect(200);
    expect(desmarcado.body.estadoHomologacion).toBeNull();
  });

  it('la bolsa filtra por «requiere homologación» y por su estado', async () => {
    const con = await servicioConPreliminar(true);
    const sin = await servicioConPreliminar(false);

    // Por acta: la base de pruebas se comparte y puede tener más de 200 servicios.
    const acta = (s: { codigoActa: string }) => encodeURIComponent(s.codigoActa);
    const requieren = await get(
      `/servicios?requiereHomologacion=true&porPagina=200&q=${acta(con)}`,
      analista,
    ).expect(200);
    const ids = requieren.body.datos.map((s: { id: number }) => s.id);
    expect(ids).toContain(con.id);
    const requierenSin = await get(
      `/servicios?requiereHomologacion=true&porPagina=200&q=${acta(sin)}`,
      analista,
    ).expect(200);
    expect(requierenSin.body.datos.map((s: { id: number }) => s.id)).not.toContain(sin.id);
    expect(
      requieren.body.datos.every((s: { requiereHomologacion: boolean }) => s.requiereHomologacion),
    ).toBe(true);

    const noRequieren = await get(
      `/servicios?requiereHomologacion=false&porPagina=200&q=${acta(sin)}`,
      analista,
    ).expect(200);
    expect(noRequieren.body.datos.map((s: { id: number }) => s.id)).toContain(sin.id);

    const elaborados = await get(
      `/servicios?estadoHomologacion=ELABORADO&porPagina=200&q=${acta(con)}`,
      analista,
    ).expect(200);
    expect(elaborados.body.datos.map((s: { id: number }) => s.id)).toContain(con.id);
    const concluidos = await get(
      `/servicios?estadoHomologacion=CONCLUIDO&porPagina=200&q=${acta(con)}`,
      analista,
    ).expect(200);
    expect(concluidos.body.datos.map((s: { id: number }) => s.id)).not.toContain(con.id);
    await get('/servicios?estadoHomologacion=APROBADA', analista).expect(400);
  });

  it('el módulo lista solo los servicios que requieren homologación, por estado y base', async () => {
    const con = await servicioConPreliminar(true);
    const sin = await servicioConPreliminar(false);
    const lista = await get(`/homologacion?baseId=${bases.CTL}&porPagina=200`, soma).expect(200);
    const fila = lista.body.datos.find((s: { id: number }) => s.id === con.id);
    expect(fila).toMatchObject({
      estadoHomologacion: 'ELABORADO',
      requisitos: { total: 0, subsanados: 0 },
    });
    expect(lista.body.datos.map((s: { id: number }) => s.id)).not.toContain(sin.id);
    // Sin montos: el SOMA no los ve.
    expect(fila).not.toHaveProperty('montoPreliminar');

    const porEstado = await get('/homologacion?estado=CONCLUIDO&porPagina=200', soma).expect(200);
    expect(porEstado.body.datos.map((s: { id: number }) => s.id)).not.toContain(con.id);

    // Cada SOMA ve solo sus bases.
    const otraBase = await get('/homologacion?porPagina=200', somaNorte).expect(200);
    expect(otraBase.body.datos.map((s: { id: number }) => s.id)).not.toContain(con.id);
    await get(`/homologacion/${con.id}`, somaNorte).expect(404);
    await post(`/homologacion/${con.id}/comentarios`, somaNorte, {
      comentario: 'No es de mi base',
    }).expect(403);

    // Roles fuera del módulo.
    await get('/homologacion', practicante).expect(403);
  });

  it('el SOMA no ve valorizaciones ni montos', async () => {
    const servicio = await servicioConPreliminar(true);
    await get(`/servicios/${servicio.id}/valorizacion`, soma).expect(403);
    await get(`/servicios/${servicio.id}/adicionales`, soma).expect(403);
    await get('/tablero', soma).expect(403);
    await get('/tablero/tarjetas/PENDIENTES', soma).expect(403);
    await get('/reportes', soma).expect(403);
    await get('/partidas', soma).expect(403);
    await get('/materiales', soma).expect(403);
    // Sí ve el servicio (sin montos), la programación y los archivos.
    const detalle = await get(`/servicios/${servicio.id}`, soma).expect(200);
    expect(detalle.body).not.toHaveProperty('montoPreliminar');
    await get(`/servicios/${servicio.id}/archivos`, soma).expect(200);
    // Y no opera la programación.
    await programar(servicio.id, soma).expect(403);
  });
});
