import { calcularValorizacion } from '@citec/shared';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { asegurarBases, crearApp, crearItemCatalogo, crearUsuarioConToken, unico } from './util.js';

interface Linea {
  id: number;
  seccion: string;
  origen: string;
  descripcion: string;
  cantidad: string;
  costoUnitario: string;
  precioUnitario: string;
  moneda: 'USD' | 'PEN';
  cobrable: boolean;
  aplicaRecargo: boolean;
  realizada: boolean | null;
  costoUsd: string;
  ingresoUsd: string;
}

type Usuario = Awaited<ReturnType<typeof crearUsuarioConToken>>;

describe('Valorización final, diferencias y sugerencias', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let bases: Record<'CTN' | 'CTL' | 'CTS', number>;
  let coordinacion: Usuario;
  let motivoId: number;

  beforeAll(async () => {
    ({ app, prisma } = await crearApp());
    bases = await asegurarBases(prisma);
    for (const [clave, grupo, nombre, tipo, valor] of [
      ['FACTOR_RENTABILIDAD', 'calculo', 'Factor', 'NUMERO', '1.3'],
      ['IGV', 'calculo', 'IGV', 'PORCENTAJE', '18'],
      ['FORMATO_COTIZACION', 'cotizacion', 'Formato', 'TEXTO', 'CTC-{BASE}-{AAAA}-{NNN}'],
      ['TOLERANCIA', 'calculo', 'Tolerancia', 'PORCENTAJE', '10'],
      ['HORAS_VALORIZACION', 'alertas', 'Horas para valorizar', 'NUMERO', '12'],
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
    coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    motivoId = await crearItemCatalogo(prisma, 'MOTIVO_DIFERENCIA', 'Mayor alcance');
  });

  afterAll(async () => {
    await app.close();
  });

  const post = (ruta: string, usuario: Usuario, cuerpo: object = {}) =>
    request(app.getHttpServer()).post(`/api${ruta}`).set(usuario.auth).send(cuerpo);
  const get = (ruta: string, usuario: Usuario) =>
    request(app.getHttpServer()).get(`/api${ruta}`).set(usuario.auth);

  async function crearPartida(monto = 10) {
    return prisma.partida.create({
      data: {
        codigo: unico('PT').toUpperCase(),
        descripcion: `Partida ${unico('d')}`,
        unidad: 'UND',
        tarifas: {
          create: { monto, moneda: 'USD', vigenteDesde: new Date('2025-01-01T00:00:00.000Z') },
        },
      },
    });
  }

  async function crearServicio(opciones: { tanques?: number[]; actividadId?: number } = {}) {
    const instalacion = await prisma.instalacion.create({
      data: {
        numero: unico('INS'),
        razonSocial: 'Cliente ficticio',
        baseId: bases.CTL,
        tanques: {
          create: (opciones.tanques ?? []).map((capacidadGal, i) => ({
            serie: `T-${i + 1}`,
            capacidadGal,
          })),
        },
      },
    });
    const actividadId =
      opciones.actividadId ??
      (
        await prisma.actividadPrincipal.create({
          data: { codigo: unico('ACT').toUpperCase(), nombre: 'Actividad' },
        })
      ).id;
    const servicio = await prisma.servicio.create({
      data: {
        instalacionId: instalacion.id,
        baseId: bases.CTL,
        actividadId,
        codigoActa: unico('ACTA'),
        fechaAsignacion: new Date('2026-11-01T00:00:00.000Z'),
        fechaLimite: new Date('2026-12-31T00:00:00.000Z'),
      },
    });
    return servicio.id;
  }

  /** Prevalorización cerrada como PRELIMINAR. Por defecto: un suministro de costo 100 → ingreso 130. */
  async function conPreliminar(
    lineas: object[] = [
      { seccion: 'SUMINISTRO', descripcion: 'Material A', cantidad: 1, costoUnitario: 100 },
    ],
  ) {
    const servicioId = await crearServicio();
    const v1 = await post(`/servicios/${servicioId}/valorizacion`, coordinacion).expect(201);
    for (const linea of lineas) {
      await post(`/valorizaciones/${v1.body.id}/lineas`, coordinacion, linea).expect(201);
    }
    await post(`/valorizaciones/${v1.body.id}/cerrar`, coordinacion).expect(201);
    return { servicioId, v1Id: v1.body.id as number };
  }

  /** PRELIMINAR (130) + v2 con una línea más (suministro de costo 15 → +19.5) enviada a validación. */
  async function porValidar(costoExtra = 15) {
    const { servicioId, v1Id } = await conPreliminar();
    const v2 = await post(
      `/servicios/${servicioId}/valorizacion/nueva-version`,
      coordinacion,
    ).expect(201);
    if (costoExtra > 0) {
      await post(`/valorizaciones/${v2.body.id}/lineas`, coordinacion, {
        seccion: 'SUMINISTRO',
        descripcion: 'Material extra',
        cantidad: 1,
        costoUnitario: costoExtra,
      }).expect(201);
    }
    await post(`/valorizaciones/${v2.body.id}/enviar-validacion`, coordinacion).expect(201);
    return { servicioId, v1Id, v2Id: v2.body.id as number };
  }

  it('la v2 copia la PRELIMINAR sin tocarla y suma solo los adicionales autorizados', async () => {
    const { servicioId, v1Id } = await conPreliminar();
    const partida = await crearPartida();
    const autorizado = await prisma.adicional.create({
      data: {
        servicioId,
        partidaId: partida.id,
        descripcion: 'Pintado adicional',
        cantidad: 2,
        montoUsd: 20,
        estado: 'AUTORIZADO',
      },
    });
    await prisma.adicional.create({
      data: {
        servicioId,
        descripcion: 'Pendiente',
        cantidad: 1,
        montoUsd: 99,
        estado: 'PENDIENTE',
      },
    });
    await prisma.adicional.create({
      data: {
        servicioId,
        descripcion: 'Anulado',
        cantidad: 1,
        montoUsd: 50,
        estado: 'AUTORIZADO',
        anuladoEn: new Date(),
        motivoAnulacion: 'Duplicado',
      },
    });
    const v1Antes = await get(`/valorizaciones/${v1Id}`, coordinacion).expect(200);

    const v2 = await post(
      `/servicios/${servicioId}/valorizacion/nueva-version`,
      coordinacion,
    ).expect(201);
    expect(v2.body.numero).toBe(2);
    expect(v2.body.estado).toBe('EN_ACTUALIZACION');
    expect(v2.body.numeroCotizacion).toBe(v1Antes.body.numeroCotizacion);
    const lineas = v2.body.lineas as Linea[];
    expect(lineas).toHaveLength(2);
    const adicional = lineas.find((l) => l.origen === 'ADICIONAL')!;
    expect(adicional.descripcion).toBe(`Adicional #${autorizado.id}: Pintado adicional`);
    expect(Number(adicional.precioUnitario)).toBe(10);
    expect(Number(adicional.ingresoUsd)).toBe(20);
    expect(Number(v2.body.ingresoUsd)).toBe(150);

    // La PRELIMINAR quedó idéntica.
    const v1Despues = await get(`/valorizaciones/${v1Id}`, coordinacion).expect(200);
    expect(v1Despues.body).toEqual(v1Antes.body);

    // Solo una versión abierta a la vez; la prevalorización no se reabre.
    await post(`/servicios/${servicioId}/valorizacion/nueva-version`, coordinacion).expect(409);
    await post(`/servicios/${servicioId}/valorizacion`, coordinacion).expect(409);
  });

  it('elimina la versión que sobra y guarda su copia en la bitácora (REQ-142)', async () => {
    const { servicioId, v1Id } = await conPreliminar();
    const eliminar = (id: number, usuario = coordinacion, motivo = 'Está de más') =>
      post(`/valorizaciones/${id}/eliminar`, usuario, { motivo });
    const nueva = async () =>
      (await post(`/servicios/${servicioId}/valorizacion/nueva-version`, coordinacion).expect(201))
        .body.id as number;
    const v2Id = await nueva();

    // La preliminar es con la que se compara la v2; el motivo es obligatorio.
    const actual = await get(`/servicios/${servicioId}/valorizacion`, coordinacion).expect(200);
    expect(
      actual.body.versiones.map((v: { noEliminable: string | null }) => v.noEliminable),
    ).toEqual([expect.stringContaining('posteriores'), null]);
    expect((await eliminar(v1Id).expect(409)).body.message).toContain('posteriores');
    await eliminar(v2Id, coordinacion, '').expect(400);
    const ajeno = await crearUsuarioConToken(app, prisma, 'ANALISTA', [bases.CTS]);
    await eliminar(v2Id, ajeno).expect(403);

    await eliminar(v2Id).expect(201);
    expect(await prisma.versionValorizacion.count({ where: { servicioId } })).toBe(1);
    const registro = await prisma.bitacora.findFirstOrThrow({
      where: { entidad: 'VersionValorizacion', entidadId: String(v2Id), accion: 'ELIMINAR' },
    });
    expect(registro).toMatchObject({ motivo: 'Está de más', usuarioId: coordinacion.id });
    expect(registro.antes).toMatchObject({
      numero: 2,
      lineas: [expect.objectContaining({ descripcion: 'Material A' })],
    });

    // Una enviada a validación no se elimina; observada, sí.
    const otra = await nueva();
    await post(`/valorizaciones/${otra}/enviar-validacion`, coordinacion).expect(201);
    await eliminar(otra).expect(409);
    await post(`/valorizaciones/${otra}/observar`, coordinacion, {
      comentario: 'Falta sustento',
    }).expect(201);
    await eliminar(otra).expect(201);

    // Programado, la preliminar es obligatoria (R1); sin programar, vuelve a empezar.
    await prisma.servicio.update({ where: { id: servicioId }, data: { estado: 'PROGRAMADO' } });
    expect((await eliminar(v1Id).expect(409)).body.message).toContain('R1');
    await prisma.servicio.update({ where: { id: servicioId }, data: { estado: 'PENDIENTE' } });
    await eliminar(v1Id).expect(201);
    expect(
      (await prisma.servicio.findUniqueOrThrow({ where: { id: servicioId } })).montoPreliminar,
    ).toBeNull();
    const vuelta = await post(`/servicios/${servicioId}/valorizacion`, coordinacion).expect(201);
    expect(vuelta.body).toMatchObject({ numero: 1, estado: 'BORRADOR' });
  });

  it('no abre una versión nueva sin PRELIMINAR', async () => {
    const servicioId = await crearServicio();
    await post(`/servicios/${servicioId}/valorizacion/nueva-version`, coordinacion).expect(409);
  });

  it('una línea no realizada no suma y los totales coinciden con el motor compartido', async () => {
    const { servicioId, v1Id } = await conPreliminar();
    // En la PRELIMINAR no se marca nada.
    const v1 = await get(`/valorizaciones/${v1Id}`, coordinacion).expect(200);
    await post(`/valorizaciones/${v1Id}/lineas/${v1.body.lineas[0].id}/realizada`, coordinacion, {
      realizada: false,
    }).expect(409);

    const v2 = await post(
      `/servicios/${servicioId}/valorizacion/nueva-version`,
      coordinacion,
    ).expect(201);
    const conExtra = await post(`/valorizaciones/${v2.body.id}/lineas`, coordinacion, {
      seccion: 'SUMINISTRO',
      descripcion: 'Material B',
      cantidad: 1,
      costoUnitario: 50,
    }).expect(201);
    const extra = (conExtra.body.lineas as Linea[]).find((l) => l.descripcion === 'Material B')!;
    expect(extra.origen).toBe('AJUSTE');
    const copiada = (conExtra.body.lineas as Linea[]).find((l) => l.descripcion === 'Material A')!;

    const marcada = await post(
      `/valorizaciones/${v2.body.id}/lineas/${copiada.id}/realizada`,
      coordinacion,
      { realizada: false },
    ).expect(201);
    const lineas = marcada.body.lineas as Linea[];
    const noRealizada = lineas.find((l) => l.id === copiada.id)!;
    expect(noRealizada.realizada).toBe(false);
    expect(Number(noRealizada.cantidad)).toBe(1); // se conserva lo registrado
    expect(Number(noRealizada.ingresoUsd)).toBe(0);
    expect(Number(marcada.body.ingresoUsd)).toBe(65);

    const motor = calcularValorizacion(
      lineas
        .filter((l) => l.realizada !== false)
        .map((l) => ({
          seccion: l.seccion as 'SUMINISTRO',
          cantidad: l.cantidad,
          costoUnitario: l.costoUnitario,
          precioUnitario: l.precioUnitario,
          moneda: l.moneda,
          cobrable: l.cobrable,
          aplicaRecargo: l.aplicaRecargo,
        })),
      {
        tipoCambio: marcada.body.tipoCambio,
        recargoPorcentaje: marcada.body.recargoPorcentaje,
        igvPorcentaje: marcada.body.igvPorcentaje,
      },
    );
    expect(Number(marcada.body.ingresoUsd)).toBe(motor.ingresoUsd.toNumber());
    expect(Number(marcada.body.costoUsd)).toBe(motor.costoUsd.toNumber());
    expect(Number(marcada.body.totalUsd)).toBe(motor.totalUsd.toNumber());
  });

  it('enviar a validación fija valorizadoEn y fueraDePlazo según las 12 h', async () => {
    const casos = [
      { horas: 13, fuera: true },
      { horas: 1, fuera: false },
    ];
    for (const caso of casos) {
      const { servicioId } = await conPreliminar();
      await prisma.servicio.update({
        where: { id: servicioId },
        data: { culminadoEn: new Date(Date.now() - caso.horas * 3_600_000) },
      });
      const v2 = await post(
        `/servicios/${servicioId}/valorizacion/nueva-version`,
        coordinacion,
      ).expect(201);
      const enviada = await post(
        `/valorizaciones/${v2.body.id}/enviar-validacion`,
        coordinacion,
      ).expect(201);
      expect(enviada.body.estado).toBe('POR_VALIDAR');
      const servicio = await prisma.servicio.findUniqueOrThrow({ where: { id: servicioId } });
      expect(servicio.valorizadoEn).not.toBeNull();
      expect(servicio.fueraDePlazo).toBe(caso.fuera);
    }

    // Sin culminación no se fija el momento de valorización.
    const { servicioId } = await porValidar();
    const servicio = await prisma.servicio.findUniqueOrThrow({ where: { id: servicioId } });
    expect(servicio.valorizadoEn).toBeNull();
  });

  it('solo Coordinación valida; Δ1 ≠ 0 exige motivo y superar la tolerancia marca revisión', async () => {
    const { servicioId, v2Id } = await porValidar(15); // 130 → 149.5 (+15 %)
    const analista = await crearUsuarioConToken(app, prisma, 'ANALISTA', [bases.CTL]);
    const gerencia = await crearUsuarioConToken(app, prisma, 'GERENCIA');
    await post(`/valorizaciones/${v2Id}/validar`, analista).expect(403);
    await post(`/valorizaciones/${v2Id}/validar`, gerencia).expect(403);

    const sinMotivo = await post(`/valorizaciones/${v2Id}/validar`, coordinacion).expect(400);
    expect(sinMotivo.body.message).toMatch(/motivo/);
    await post(`/valorizaciones/${v2Id}/validar`, coordinacion, { motivoId }).expect(400);

    const final = await post(`/valorizaciones/${v2Id}/validar`, coordinacion, {
      motivoId,
      comentario: 'Se agregó material',
    }).expect(201);
    expect(final.body.estado).toBe('FINAL');
    expect(final.body.validadoPor.id).toBe(coordinacion.id);

    const servicio = await prisma.servicio.findUniqueOrThrow({ where: { id: servicioId } });
    expect(Number(servicio.montoFinal)).toBe(149.5);
    expect(servicio.paraRevision).toBe(true);
    const d1 = await prisma.diferencia.findUniqueOrThrow({
      where: { servicioId_tipo: { servicioId, tipo: 'D1' } },
    });
    expect(Number(d1.montoUsd)).toBe(19.5);
    expect(d1.motivoId).toBe(motivoId);

    // FINAL es de solo lectura.
    await post(`/valorizaciones/${v2Id}/lineas`, coordinacion, {
      seccion: 'SUMINISTRO',
      descripcion: 'Otra',
      cantidad: 1,
      costoUnitario: 1,
    }).expect(409);
  });

  it('sin diferencia valida sin motivo y dentro de la tolerancia no marca revisión', async () => {
    const { servicioId, v2Id } = await porValidar(0);
    await post(`/valorizaciones/${v2Id}/validar`, coordinacion).expect(201);
    const servicio = await prisma.servicio.findUniqueOrThrow({ where: { id: servicioId } });
    expect(servicio.paraRevision).toBe(false);
    expect(Number(servicio.montoFinal)).toBe(130);
  });

  it('observar exige comentario; la observada se edita y se reenvía', async () => {
    const { v2Id } = await porValidar();
    await post(`/valorizaciones/${v2Id}/observar`, coordinacion, {}).expect(400);
    await post(`/valorizaciones/${v2Id}/observar`, coordinacion, { comentario: '  ' }).expect(400);
    const analista = await crearUsuarioConToken(app, prisma, 'ANALISTA', [bases.CTL]);
    await post(`/valorizaciones/${v2Id}/observar`, analista, { comentario: 'x' }).expect(403);

    const observada = await post(`/valorizaciones/${v2Id}/observar`, coordinacion, {
      comentario: 'Falta el sustento del material',
    }).expect(201);
    expect(observada.body.estado).toBe('OBSERVADA');
    expect(observada.body.comentario).toBe('Falta el sustento del material');

    await post(`/valorizaciones/${v2Id}/lineas`, analista, {
      seccion: 'SUMINISTRO',
      descripcion: 'Corrección',
      cantidad: 1,
      costoUnitario: 5,
    }).expect(201);
    const reenviada = await post(`/valorizaciones/${v2Id}/enviar-validacion`, analista).expect(201);
    expect(reenviada.body.estado).toBe('POR_VALIDAR');
  });

  it('montos presentado y aprobado: R4 sin FINAL y R5 con motivo y comentario', async () => {
    const { servicioId, v2Id } = await porValidar(0);
    await post(`/servicios/${servicioId}/montos/presentado`, coordinacion, { monto: 130 }).expect(
      409,
    );
    await post(`/servicios/${servicioId}/montos/aprobado`, coordinacion, { monto: 130 }).expect(
      409,
    );
    await post(`/valorizaciones/${v2Id}/validar`, coordinacion).expect(201);

    // D2 ≠ 0 sin motivo ni comentario → 400.
    const sinSustento = await post(`/servicios/${servicioId}/montos/presentado`, coordinacion, {
      monto: 125,
    }).expect(400);
    expect(sinSustento.body.message).toMatch(/Δ2/);
    await post(`/servicios/${servicioId}/montos/presentado`, coordinacion, {
      monto: 125,
      motivoId,
    }).expect(400);
    const presentado = await post(`/servicios/${servicioId}/montos/presentado`, coordinacion, {
      monto: 125,
      motivoId,
      comentario: 'Descuento pactado',
    }).expect(201);
    expect(Number(presentado.body.montoPresentado)).toBe(125);

    // D3 ≠ 0 sin sustento → 400; con sustento se registra.
    await post(`/servicios/${servicioId}/montos/aprobado`, coordinacion, { monto: 120 }).expect(
      400,
    );
    await post(`/servicios/${servicioId}/montos/aprobado`, coordinacion, {
      monto: 120,
      motivoId,
      comentario: 'El cliente observó una partida',
    }).expect(201);

    const diferencias = await get(`/servicios/${servicioId}/diferencias`, coordinacion).expect(200);
    const porTipo = Object.fromEntries(
      (diferencias.body as { tipo: string; montoUsd: string }[]).map((d) => [
        d.tipo,
        Number(d.montoUsd),
      ]),
    );
    expect(porTipo).toEqual({ D1: 0, D2: -5, D3: -5 });

    const resumen = await get(`/servicios/${servicioId}/valorizacion`, coordinacion).expect(200);
    expect(resumen.body.estado).toBe('FINAL');
    expect(Number(resumen.body.servicio.montoAprobado)).toBe(120);
    expect(resumen.body.servicio.paraRevision).toBe(false);
    expect(resumen.body.diferencias).toHaveLength(3);
    expect(resumen.body.versiones.map((v: { estado: string }) => v.estado)).toEqual([
      'PRELIMINAR',
      'FINAL',
    ]);

    // Con monto presentado, la valorización final no se reabre.
    await post(`/servicios/${servicioId}/valorizacion/nueva-version`, coordinacion).expect(409);
  });

  it('compara dos versiones línea a línea y en totales', async () => {
    const { servicioId, v1Id } = await conPreliminar([
      { seccion: 'SUMINISTRO', descripcion: 'Material A', cantidad: 1, costoUnitario: 100 },
      { seccion: 'SUMINISTRO', descripcion: 'Material B', cantidad: 1, costoUnitario: 20 },
    ]);
    const v2 = await post(
      `/servicios/${servicioId}/valorizacion/nueva-version`,
      coordinacion,
    ).expect(201);
    const lineas = v2.body.lineas as Linea[];
    const a = lineas.find((l) => l.descripcion === 'Material A')!;
    const b = lineas.find((l) => l.descripcion === 'Material B')!;
    await post(`/valorizaciones/${v2.body.id}/lineas/${a.id}/editar`, coordinacion, {
      cantidad: 2,
    }).expect(201);
    await post(`/valorizaciones/${v2.body.id}/lineas/${b.id}/quitar`, coordinacion).expect(201);
    await post(`/valorizaciones/${v2.body.id}/lineas`, coordinacion, {
      seccion: 'SUMINISTRO',
      descripcion: 'Material C',
      cantidad: 1,
      costoUnitario: 10,
    }).expect(201);

    const comparacion = await get(
      `/servicios/${servicioId}/valorizacion/comparar?desde=${v1Id}&hasta=${v2.body.id}`,
      coordinacion,
    ).expect(200);
    const { lineas: dif, totales } = comparacion.body;
    expect(dif.agregadas.map((l: Linea) => l.descripcion)).toEqual(['Material C']);
    expect(dif.quitadas.map((l: Linea) => l.descripcion)).toEqual(['Material B']);
    expect(dif.cambiadas).toHaveLength(1);
    expect(dif.cambiadas[0].descripcion).toBe('Material A');
    expect(dif.cambiadas[0].cambios).toEqual(['cantidad']);
    expect(Number(dif.cambiadas[0].diferenciaIngresoUsd)).toBe(130);
    // 156 → 273: +130 (A) − 26 (B) + 13 (C)
    expect(Number(totales.ingresoUsd.desde)).toBe(156);
    expect(Number(totales.ingresoUsd.hasta)).toBe(273);
    expect(Number(totales.ingresoUsd.diferencia)).toBe(117);

    // Una versión de otro servicio no se compara.
    const otro = await conPreliminar();
    await get(
      `/servicios/${servicioId}/valorizacion/comparar?desde=${v1Id}&hasta=${otro.v1Id}`,
      coordinacion,
    ).expect(404);
  });

  it('registra las sugerencias por capacidad y tanques, y solo las aceptadas se vuelven líneas', async () => {
    const actividad = await prisma.actividadPrincipal.create({
      data: { codigo: unico('ACT').toUpperCase(), nombre: 'Mantenimiento' },
    });
    const porTanque = await crearPartida(10);
    const unaVez = await crearPartida(5);
    const otraCapacidad = await crearPartida(7);
    await prisma.actividadPartida.createMany({
      data: [
        {
          actividadId: actividad.id,
          partidaId: porTanque.id,
          capacidadMinGal: 0,
          capacidadMaxGal: 600,
          cantidadSugerida: 1,
          porTanque: true,
        },
        { actividadId: actividad.id, partidaId: unaVez.id, cantidadSugerida: 1, porTanque: false },
        {
          actividadId: actividad.id,
          partidaId: otraCapacidad.id,
          capacidadMinGal: 1000,
          capacidadMaxGal: 2000,
          cantidadSugerida: 1,
          porTanque: true,
        },
      ],
    });
    const servicioId = await crearServicio({ tanques: [500, 500], actividadId: actividad.id });
    const v1 = await post(`/servicios/${servicioId}/valorizacion`, coordinacion).expect(201);

    const generadas = await post(`/valorizaciones/${v1.body.id}/sugerencias`, coordinacion).expect(
      201,
    );
    const sugerencias = generadas.body as {
      id: number;
      partidaId: number;
      cantidadPropuesta: string;
      aceptada: boolean | null;
    }[];
    expect(sugerencias).toHaveLength(2);
    const sTanque = sugerencias.find((s) => s.partidaId === porTanque.id)!;
    const sUnaVez = sugerencias.find((s) => s.partidaId === unaVez.id)!;
    expect(Number(sTanque.cantidadPropuesta)).toBe(2); // 1 × 2 tanques de 500 gal
    expect(Number(sUnaVez.cantidadPropuesta)).toBe(1);
    expect(sugerencias.every((s) => s.aceptada === null)).toBe(true);

    // Generar de nuevo con pendientes no duplica.
    const otraVez = await post(`/valorizaciones/${v1.body.id}/sugerencias`, coordinacion).expect(
      201,
    );
    expect(otraVez.body).toHaveLength(2);

    const resuelto = await post(
      `/valorizaciones/${v1.body.id}/sugerencias/resolver`,
      coordinacion,
      {
        items: [
          { sugerenciaId: sTanque.id, aceptada: true, cantidad: 3 },
          { sugerenciaId: sUnaVez.id, aceptada: false },
        ],
      },
    ).expect(201);
    const lineas = resuelto.body.version.lineas as (Linea & { partidaId: number })[];
    expect(lineas).toHaveLength(1);
    expect(lineas[0]!.origen).toBe('SUGERIDA');
    expect(lineas[0]!.partidaId).toBe(porTanque.id);
    expect(Number(lineas[0]!.cantidad)).toBe(3);
    expect(Number(lineas[0]!.precioUnitario)).toBe(10);
    expect(Number(resuelto.body.version.ingresoUsd)).toBe(30);

    const registro = await prisma.sugerenciaPartida.findMany({
      where: { versionId: v1.body.id },
      orderBy: { id: 'asc' },
    });
    const rTanque = registro.find((s) => s.id === sTanque.id)!;
    const rUnaVez = registro.find((s) => s.id === sUnaVez.id)!;
    expect(rTanque.aceptada).toBe(true);
    expect(Number(rTanque.cantidadPropuesta)).toBe(2);
    expect(Number(rTanque.cantidadAceptada)).toBe(3);
    expect(rTanque.usuarioId).toBe(coordinacion.id);
    expect(rTanque.resueltoEn).not.toBeNull();
    expect(rUnaVez.aceptada).toBe(false);
    expect(rUnaVez.cantidadAceptada).toBeNull();

    // Lo resuelto no se vuelve a resolver.
    await post(`/valorizaciones/${v1.body.id}/sugerencias/resolver`, coordinacion, {
      items: [{ sugerenciaId: sUnaVez.id, aceptada: true }],
    }).expect(409);

    // En una versión cerrada no se generan sugerencias.
    await post(`/valorizaciones/${v1.body.id}/cerrar`, coordinacion).expect(201);
    await post(`/valorizaciones/${v1.body.id}/sugerencias`, coordinacion).expect(409);
  });

  it('«Otros» (sin ayuda memoria): sugerir no propone nada y las líneas se agregan a mano', async () => {
    // Como la actividad «Otros» del seed: sin actividades secundarias predeterminadas.
    const otros = await prisma.actividadPrincipal.create({
      data: { codigo: unico('OTROS').toUpperCase(), nombre: 'Otros' },
    });
    const partida = await crearPartida(12);
    const servicioId = await crearServicio({ tanques: [500], actividadId: otros.id });
    const v1 = await post(`/servicios/${servicioId}/valorizacion`, coordinacion).expect(201);

    // La ayuda memoria vacía no es un error: no hay nada que sugerir.
    await get(`/actividades/${otros.id}/sugerencias`, coordinacion)
      .expect(200)
      .expect(({ body }) => expect(body).toEqual([]));
    const generadas = await post(`/valorizaciones/${v1.body.id}/sugerencias`, coordinacion).expect(
      201,
    );
    expect(generadas.body).toEqual([]);

    // El analista agrega la actividad secundaria a mano, con la tarifa del contrato.
    const conLinea = await post(`/valorizaciones/${v1.body.id}/lineas`, coordinacion, {
      seccion: 'ACTIVIDAD_SECUNDARIA',
      descripcion: partida.descripcion,
      cantidad: 2,
      partidaId: partida.id,
    }).expect(201);
    const lineas = conLinea.body.lineas as (Linea & { partidaId: number })[];
    expect(lineas).toHaveLength(1);
    expect(lineas[0]!.origen).toBe('PREVALORIZADA');
    expect(lineas[0]!.partidaId).toBe(partida.id);
    expect(Number(lineas[0]!.ingresoUsd)).toBe(24);

    // Y la versión se cierra como cualquier otra.
    await post(`/valorizaciones/${v1.body.id}/cerrar`, coordinacion).expect(201);
  });
});
