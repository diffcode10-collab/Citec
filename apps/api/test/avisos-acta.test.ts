import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { asegurarBases, crearApp, crearUsuarioConToken, unico } from './util.js';

type Usuario = Awaited<ReturnType<typeof crearUsuarioConToken>>;

interface Aviso {
  tipo: string;
  texto: string;
  detalle: string[];
}

interface LineaDemo {
  descripcion: string;
  precio: number;
  moneda?: 'USD' | 'PEN';
  partidaId?: number;
  cobrable?: boolean;
}

describe('Avisos antes de generar el acta (REQ-154)', { timeout: 120_000 }, () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let bases: Record<'CTN' | 'CTL' | 'CTS', number>;
  let gerencia: Usuario;
  let analista: Usuario;

  beforeAll(async () => {
    ({ app, prisma } = await crearApp());
    bases = await asegurarBases(prisma);
    await prisma.permisoModulo.upsert({
      where: { rol_modulo: { rol: 'ANALISTA', modulo: 'ACTA_LIQUIDACION' } },
      update: {},
      create: { rol: 'ANALISTA', modulo: 'ACTA_LIQUIDACION' },
    });
    gerencia = await crearUsuarioConToken(app, prisma, 'GERENCIA');
    analista = await crearUsuarioConToken(app, prisma, 'ANALISTA', [bases.CTL]);
  }, 60_000);

  afterAll(async () => {
    // Otros archivos cuentan con que el analista no entra al módulo.
    await prisma.permisoModulo.deleteMany({
      where: { rol: 'ANALISTA', modulo: 'ACTA_LIQUIDACION' },
    });
    await app.close();
  });

  const http = () => request(app.getHttpServer());
  const avisosDe = async (servicioId: number, usuario = gerencia) => {
    const { body } = await http()
      .get(`/api/expedientes-acta/${servicioId}`)
      .set(usuario.auth)
      .expect(200);
    return body.avisos as Aviso[];
  };

  /** Partida ficticia con una tarifa que cambia el 01/11/2026. */
  async function crearPartida(antes: number, despues: number, contractual = true) {
    return prisma.partida.create({
      data: {
        codigo: unico('PT').toUpperCase(),
        descripcion: 'Partida demo',
        unidad: 'GLOBAL',
        contractual,
        tarifas: {
          create: [
            {
              monto: antes,
              vigenteDesde: new Date('2026-01-01'),
              vigenteHasta: new Date('2026-10-31'),
            },
            { monto: despues, vigenteDesde: new Date('2026-11-01') },
          ],
        },
      },
    });
  }

  /** Servicio ficticio valorizado el 15/10/2026, con un tipo de cambio de 4. */
  async function crearServicio(
    numeroCotizacion: string | null,
    lineas: LineaDemo[] = [],
    baseId = bases.CTL,
  ) {
    const instalacion = await prisma.instalacion.create({
      data: { numero: unico('INS'), razonSocial: 'Cliente ficticio', baseId },
    });
    const actividad = await prisma.actividadPrincipal.create({
      data: { codigo: unico('ACT').toUpperCase(), nombre: 'Actividad demo' },
    });
    const servicio = await prisma.servicio.create({
      data: {
        instalacionId: instalacion.id,
        baseId,
        actividadId: actividad.id,
        codigoActa: unico('ACTA').toUpperCase(),
        fechaAsignacion: new Date('2026-10-15'),
        estado: 'EJECUTADO',
        culminadoEn: new Date('2026-11-27T20:00:00.000Z'),
        versiones: {
          create: {
            numero: 1,
            estado: 'FINAL',
            numeroCotizacion,
            tipoCambio: 4,
            fechaTipoCambio: new Date('2026-10-15'),
            factorRentabilidad: 1.3,
            validadoEn: new Date('2026-12-01T15:00:00.000Z'),
            lineas: {
              create: lineas.map((l, orden) => ({
                seccion: 'ACTIVIDAD_SECUNDARIA' as const,
                partidaId: l.partidaId,
                descripcion: l.descripcion,
                cantidad: 1,
                moneda: l.moneda ?? 'USD',
                precioUnitario: l.precio,
                ingresoUsd: l.moneda === 'PEN' ? l.precio / 4 : l.precio,
                cobrable: l.cobrable ?? true,
                orden,
              })),
            },
          },
        },
      },
    });
    return servicio;
  }

  it('avisa si el número de cotización ya está en otra acta, no en otra versión de la misma', async () => {
    const numero = unico('COT-DEMO');
    const primero = await crearServicio(numero);
    await prisma.versionValorizacion.create({
      data: {
        servicioId: primero.id,
        numero: 2,
        estado: 'FINAL',
        numeroCotizacion: numero,
        tipoCambio: 4,
        fechaTipoCambio: new Date('2026-10-15'),
        factorRentabilidad: 1.3,
      },
    });
    expect(await avisosDe(primero.id)).toEqual([]);

    const segundo = await crearServicio(numero.toLowerCase());
    expect(await avisosDe(primero.id)).toEqual([
      {
        tipo: 'COTIZACION_REPETIDA',
        texto: `El número de cotización ${numero} ya está en otra acta`,
        detalle: [segundo.codigoActa],
      },
    ]);
    // Un servicio anulado no cuenta.
    await prisma.servicio.update({ where: { id: segundo.id }, data: { anuladoEn: new Date() } });
    expect(await avisosDe(primero.id)).toEqual([]);
  });

  it('cuenta el número escrito a mano en el acta y no nombra servicios de otra base', async () => {
    const numero = unico('COT-MANO');
    const deLima = await crearServicio(null);
    const delNorte = await crearServicio(null, [], bases.CTN);
    const escribir = (servicioId: number) =>
      http()
        .put(`/api/expedientes-acta/${servicioId}`)
        .set(gerencia.auth)
        .send({
          datos: {
            campos: { numeroCotizacion: numero },
            documentos: {},
            conclusiones: null,
            tanques: {},
            gruposLinea: {},
          },
          responsableId: null,
          cotizadorId: null,
          ingenieroId: null,
          incluirLegajo: false,
        });
    await escribir(delNorte.id).expect(200);
    const { body } = await escribir(deLima.id).expect(200);
    // El aviso llega al guardar, sin volver a abrir el acta.
    expect((body.avisos as Aviso[])[0]!.detalle).toEqual([delNorte.codigoActa]);
    const [aviso] = await avisosDe(deLima.id, analista);
    expect(aviso!.texto).toContain('ya está en otra acta');
    expect(aviso!.detalle).toEqual(['En una base que no tienes asignada']);
  });

  it('compara cada precio con la tarifa vigente al valorizar, en su moneda', async () => {
    const partida = await crearPartida(60, 100);
    const libre = await crearPartida(10, 10, false);
    const servicio = await crearServicio(null, [
      { descripcion: 'Trasiego demo', precio: 70.5, partidaId: partida.id },
      { descripcion: 'Igual al contrato', precio: 60, partidaId: partida.id },
      { descripcion: 'En soles, igual', precio: 240, moneda: 'PEN', partidaId: partida.id },
      { descripcion: 'En soles, mayor', precio: 240.01, moneda: 'PEN', partidaId: partida.id },
      { descripcion: 'Sin partida', precio: 999 },
      { descripcion: 'Partida fuera del contrato', precio: 999, partidaId: libre.id },
      { descripcion: 'No se cobra', precio: 999, partidaId: partida.id, cobrable: false },
    ]);
    expect(await avisosDe(servicio.id)).toEqual([
      {
        tipo: 'PRECIO_SOBRE_CONTRATO',
        texto: '2 precios superan el del contrato',
        detalle: [
          'Trasiego demo: USD 70.50; el contrato dice USD 60.00',
          'En soles, mayor: PEN 240.01; el contrato dice USD 60.00',
        ],
      },
    ]);
  });

  it('avisa del hospedaje y la alimentación, y de su sustento, sin impedir el PDF', async () => {
    const servicio = await crearServicio(null, [
      { descripcion: 'Alimentación y hospedaje demo', precio: 50 },
      { descripcion: 'Cambio de línea de alimentación demo', precio: 80 },
    ]);
    const [aviso] = await avisosDe(servicio.id);
    expect(aviso).toEqual({
      tipo: 'HOSPEDAJE_ALIMENTACION',
      texto: 'La cotización cobra hospedaje o alimentación y falta adjuntar el sustento económico',
      detalle: ['Alimentación y hospedaje demo'],
    });
    const PNG = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
      'base64',
    );
    await http()
      .post(`/api/expedientes-acta/${servicio.id}/anexos`)
      .set(gerencia.auth)
      .field('tipo', 'SUSTENTO_ECONOMICO')
      .attach('archivo', PNG, { filename: 'sustento.png', contentType: 'image/png' })
      .expect(201);
    expect((await avisosDe(servicio.id))[0]!.texto).toBe(
      'La cotización cobra hospedaje o alimentación',
    );
    const { body } = await http()
      .post(`/api/expedientes-acta/${servicio.id}/generar`)
      .set(gerencia.auth)
      .expect(201);
    expect(body.versiones).toHaveLength(1);
    const registro = await prisma.bitacora.findFirstOrThrow({
      where: { entidad: 'ExpedienteActa', accion: 'GENERAR' },
      orderBy: { id: 'desc' },
    });
    expect(registro.despues).toMatchObject({
      avisos: ['La cotización cobra hospedaje o alimentación'],
    });
  });
});
