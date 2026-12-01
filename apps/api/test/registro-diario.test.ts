import { calcularValorizacion } from '@citec/shared';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { asegurarBases, crearApp, crearItemCatalogo, crearUsuarioConToken, unico } from './util.js';

/**
 * REQ-058: registro diario de ejecución que alimenta la valorización. Valores ficticios.
 */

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
  gastoDiaId: number | null;
  gastoDia: { id: number; dia: { numero: number } } | null;
  costoUsd: string;
  ingresoUsd: string;
}

interface Version {
  id: number;
  numero: number;
  estado: string;
  ingresoUsd: string;
  lineas: Linea[];
}

type Usuario = Awaited<ReturnType<typeof crearUsuarioConToken>>;

describe('Registro diario de ejecución (REQ-058)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let bases: Record<'CTN' | 'CTL' | 'CTS', number>;
  let coordinacion: Usuario;
  let analista: Usuario;
  let perfilTecnico: number;
  let materialId: number;
  let motivoDiferencia: number;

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
    analista = await crearUsuarioConToken(app, prisma, 'ANALISTA', [bases.CTL]);
    motivoDiferencia = await crearItemCatalogo(prisma, 'MOTIVO_DIFERENCIA', 'Registro diario');
    perfilTecnico = (
      await prisma.perfilManoObra.create({
        data: { codigo: unico('TEC').toUpperCase(), nombre: 'Técnico', costo: 20, moneda: 'USD' },
      })
    ).id;
    materialId = (
      await prisma.material.create({
        data: {
          codigo: unico('MAT').toUpperCase(),
          descripcion: 'Válvula ficticia',
          unidad: 'UND',
          precios: {
            create: [
              // El gasto toma el precio vigente en la fecha del día, no el de hoy.
              {
                costo: 50,
                moneda: 'USD',
                vigenteDesde: new Date('2025-01-01T00:00:00.000Z'),
                vigenteHasta: new Date('2026-11-30T00:00:00.000Z'),
              },
              { costo: 70, moneda: 'USD', vigenteDesde: new Date('2026-12-01T00:00:00.000Z') },
            ],
          },
        },
      })
    ).id;
  });

  afterAll(async () => {
    await app.close();
  });

  const post = (ruta: string, usuario: Usuario, cuerpo: object = {}) =>
    request(app.getHttpServer()).post(`/api${ruta}`).set(usuario.auth).send(cuerpo);
  const get = (ruta: string, usuario: Usuario) =>
    request(app.getHttpServer()).get(`/api${ruta}`).set(usuario.auth);

  /**
   * Servicio programado en dos días (20 y 21/11) con su PRELIMINAR: B.1 estimada (8 H-H de
   * técnico), B.2 estimada (movilización 100 USD) y un suministro.
   */
  async function servicioDeDosDias() {
    const instalacion = await prisma.instalacion.create({
      data: { numero: unico('INS'), razonSocial: 'Cliente ficticio', baseId: bases.CTL },
    });
    const actividad = await prisma.actividadPrincipal.create({
      data: { codigo: unico('ACT').toUpperCase(), nombre: 'Actividad ficticia' },
    });
    const cuadrilla = await prisma.cuadrilla.create({
      data: { codigo: unico('CU'), baseId: bases.CTL },
    });
    const servicio = await prisma.servicio.create({
      data: {
        instalacionId: instalacion.id,
        baseId: bases.CTL,
        actividadId: actividad.id,
        codigoActa: unico('ACTA').toUpperCase(),
        fechaAsignacion: new Date('2026-11-01T00:00:00.000Z'),
        fechaLimite: new Date('2026-12-31T00:00:00.000Z'),
        estado: 'PROGRAMADO',
        cuadrillaId: cuadrilla.id,
        fechaProgramada: new Date('2026-11-20T00:00:00.000Z'),
        diasRequeridos: 2,
        dias: {
          create: [1, 2].map((numero) => ({
            numero,
            fecha: new Date(`2026-11-${19 + numero}T00:00:00.000Z`),
            horaInicio: '08:00',
            horaFin: '17:00',
            horasEstimadas: 9,
          })),
        },
      },
      include: { dias: { orderBy: { numero: 'asc' } } },
    });
    const v1 = await post(`/servicios/${servicio.id}/valorizacion`, coordinacion).expect(201);
    for (const linea of [
      {
        seccion: 'MANO_OBRA',
        descripcion: 'Técnico (estimado)',
        cantidad: 8,
        perfilId: perfilTecnico,
      },
      {
        seccion: 'FACILIDAD',
        descripcion: 'Movilización (estimada)',
        cantidad: 1,
        costoUnitario: 100,
      },
      { seccion: 'SUMINISTRO', descripcion: 'Material', cantidad: 1, costoUnitario: 10 },
    ]) {
      await post(`/valorizaciones/${v1.body.id}/lineas`, coordinacion, linea).expect(201);
    }
    await post(`/valorizaciones/${v1.body.id}/cerrar`, coordinacion).expect(201);
    return {
      servicioId: servicio.id,
      v1Id: v1.body.id as number,
      dia1: servicio.dias[0]!.id,
      dia2: servicio.dias[1]!.id,
    };
  }

  const iniciar = (servicioId: number, fechaHora: string) =>
    post(`/servicios/${servicioId}/iniciar`, analista, { fechaHora });
  const cerrarDia = (servicioId: number, fechaHora: string, extra: object = {}) =>
    post(`/servicios/${servicioId}/culminar`, analista, { fechaHora, ...extra });
  const gasto = (servicioId: number, diaId: number, cuerpo: object, usuario = analista) =>
    post(`/servicios/${servicioId}/dias/${diaId}/gastos`, usuario, cuerpo);

  async function versiones(servicioId: number): Promise<Version[]> {
    const filas = await prisma.versionValorizacion.findMany({
      where: { servicioId },
      orderBy: { numero: 'asc' },
      select: { id: true },
    });
    return Promise.all(
      filas.map(async (v) => (await get(`/valorizaciones/${v.id}`, coordinacion)).body as Version),
    );
  }

  it('registra lo gastado por día y, al cerrar el día, lo lleva a una versión nueva', async () => {
    const { servicioId, v1Id, dia1 } = await servicioDeDosDias();
    const preliminarAntes = (await get(`/valorizaciones/${v1Id}`, coordinacion)).body as Version;

    // Un día que aún no empieza no admite gastos.
    const temprano = await gasto(servicioId, dia1, {
      tipo: 'HORAS_HOMBRE',
      perfilId: perfilTecnico,
      cantidad: 8,
    }).expect(409);
    expect(temprano.body.message).toMatch(/aún no empieza/);

    await iniciar(servicioId, '2026-11-20T13:00:00.000Z').expect(201);
    const hh = await gasto(servicioId, dia1, {
      tipo: 'HORAS_HOMBRE',
      perfilId: perfilTecnico,
      cantidad: '9.5',
    }).expect(201);
    expect(hh.body.gasto).toMatchObject({
      tipo: 'HORAS_HOMBRE',
      seccion: 'MANO_OBRA',
      costoUnitario: '20',
      moneda: 'USD',
      unidad: 'H-H',
      cobrable: true,
      costoTotal: '190.00',
    });
    // Mientras el día está en curso no se toca la valorización.
    expect(hh.body.valorizacion).toBeNull();
    await gasto(servicioId, dia1, {
      tipo: 'MOVILIZACION',
      descripcion: 'Camioneta a la instalación',
      unidad: 'VIAJE',
      cantidad: 1,
      costoUnitario: '380',
      moneda: 'PEN',
    }).expect(201);
    const repuesto = await gasto(servicioId, dia1, {
      tipo: 'REPUESTO',
      materialId,
      cantidad: 2,
    }).expect(201);
    // Foto del precio vigente en la fecha del día (50), no el de hoy (70).
    expect(repuesto.body.gasto).toMatchObject({
      seccion: 'SUMINISTRO',
      costoUnitario: '50',
      cobrable: true,
    });
    expect((await versiones(servicioId)).map((v) => v.estado)).toEqual(['PRELIMINAR']);

    const cierre = await cerrarDia(servicioId, '2026-11-20T22:00:00.000Z', {
      realizado: 'Cambio de válvulas del tanque 1',
      horasEjecutadas: '9',
    }).expect(201);
    expect(cierre.body).toMatchObject({
      diasPorTrabajar: 1,
      plazoValorizacion: null,
      culminadoEn: null, // el reloj de 12 h empieza con el último día
      valorizacion: { numero: 2, estado: 'EN_ACTUALIZACION', agregadas: 3, versionNueva: true },
    });

    const [v1, v2] = await versiones(servicioId);
    // La PRELIMINAR nunca se toca.
    expect(v1).toEqual(preliminarAntes);
    const reales = v2!.lineas.filter((l) => l.origen === 'REGISTRO_DIARIO');
    expect(reales.map((l) => [l.seccion, l.descripcion, l.gastoDia?.dia.numero])).toEqual([
      ['MANO_OBRA', 'Día 1 (20/11): Técnico', 1],
      ['FACILIDAD', 'Día 1 (20/11): Camioneta a la instalación', 1],
      ['SUMINISTRO', 'Día 1 (20/11): ' + repuesto.body.gasto.descripcion, 1],
    ]);
    const mo = reales[0]!;
    expect(mo).toMatchObject({
      cantidad: '9.5',
      costoUnitario: '20',
      precioUnitario: '26', // costo × factor 1.3
      aplicaRecargo: true,
      cobrable: true,
    });
    expect(reales[1]).toMatchObject({ moneda: 'PEN', precioUnitario: '494' });
    // Las estimadas de B.1 y B.2 quedan no realizadas; el suministro estimado sigue.
    const estimada = (d: string) => v2!.lineas.find((l) => l.descripcion === d)!;
    expect(estimada('Técnico (estimado)').realizada).toBe(false);
    expect(estimada('Movilización (estimada)').realizada).toBe(false);
    expect(estimada('Material').realizada).toBeNull();
    // Los totales cuadran con el motor compartido.
    const motor = calcularValorizacion(
      v2!.lineas.map((l) => ({
        seccion: l.seccion as 'MANO_OBRA',
        cantidad: l.realizada === false ? 0 : l.cantidad,
        costoUnitario: l.costoUnitario,
        precioUnitario: l.precioUnitario,
        moneda: l.moneda,
        cobrable: l.cobrable,
        aplicaRecargo: l.aplicaRecargo,
      })),
      { tipoCambio: '3.8' },
    );
    expect(v2!.ingresoUsd).toBe(motor.ingresoUsd.toString());

    // El día queda con lo realizado y sus horas.
    const registro = await get(`/servicios/${servicioId}/registro-diario`, analista).expect(200);
    expect(registro.body[0]).toMatchObject({
      numero: 1,
      estado: 'EJECUTADO',
      realizado: 'Cambio de válvulas del tanque 1',
      horasEjecutadas: '9',
      costoTotal: { USD: '290.00', PEN: '380.00' },
    });
    expect(registro.body[0].gastos[0].lineas).toEqual([
      { realizada: null, version: { id: v2!.id, numero: 2, estado: 'EN_ACTUALIZACION' } },
    ]);
  });

  it('el último día entra en la misma versión, fija el reloj de 12 h y es idempotente', async () => {
    const { servicioId, dia1, dia2 } = await servicioDeDosDias();
    await iniciar(servicioId, '2026-11-20T13:00:00.000Z').expect(201);
    await gasto(servicioId, dia1, {
      tipo: 'HORAS_HOMBRE',
      perfilId: perfilTecnico,
      cantidad: 8,
    }).expect(201);
    // Sin horas: se proponen las que hay entre el inicio y el cierre.
    await cerrarDia(servicioId, '2026-11-20T21:30:00.000Z', { realizado: 'Día 1' }).expect(201);
    const dia = await prisma.servicioDia.findUniqueOrThrow({ where: { id: dia1 } });
    expect(dia.horasEjecutadas?.toString()).toBe('8.5');

    const [, v2] = await versiones(servicioId);
    // Con días por trabajar no se envía a validación.
    const pendiente = await post(`/valorizaciones/${v2!.id}/enviar-validacion`, analista).expect(
      409,
    );
    expect(pendiente.body.message).toMatch(/Quedan 1 día\(s\) por trabajar \(día 2\)/);

    await iniciar(servicioId, '2026-11-21T13:00:00.000Z').expect(201);
    await gasto(servicioId, dia2, {
      tipo: 'GRUA',
      descripcion: 'Grúa de 20 t',
      cantidad: 1,
      costoUnitario: 900,
      moneda: 'PEN',
    }).expect(201);
    const ultimo = await cerrarDia(servicioId, '2026-11-21T20:00:00.000Z', {
      realizado: 'Izaje y cierre',
    }).expect(201);
    expect(ultimo.body).toMatchObject({
      estado: 'EJECUTADO',
      culminadoEn: '2026-11-21T20:00:00.000Z',
      diasPorTrabajar: 0,
      valorizacion: { numero: 2, agregadas: 1, versionNueva: false },
    });
    expect(ultimo.body.plazoValorizacion).toBe('2026-11-22T08:00:00.000Z');

    const lista = await versiones(servicioId);
    expect(lista).toHaveLength(2);
    const grua = lista[1]!.lineas.find((l) => l.seccion === 'GRUA')!;
    expect(grua).toMatchObject({
      descripcion: 'Día 2 (21/11): Grúa de 20 t',
      cobrable: false, // la grúa no se cobra salvo que se indique
      costoUnitario: '900',
    });

    // Idempotente: enviar a validación vuelve a incorporar y no duplica nada.
    const antes = lista[1]!.lineas.length;
    const enviada = await post(
      `/valorizaciones/${lista[1]!.id}/enviar-validacion`,
      analista,
    ).expect(201);
    expect(enviada.body.lineas).toHaveLength(antes);
    expect(enviada.body.estado).toBe('POR_VALIDAR');
  });

  it('un gasto anulado deja su línea no realizada; en POR_VALIDAR o FINAL entra en la versión siguiente', async () => {
    const { servicioId, dia1, dia2 } = await servicioDeDosDias();
    await iniciar(servicioId, '2026-11-20T13:00:00.000Z').expect(201);
    const hh = await gasto(servicioId, dia1, {
      tipo: 'HORAS_HOMBRE',
      perfilId: perfilTecnico,
      cantidad: 8,
    }).expect(201);
    await cerrarDia(servicioId, '2026-11-20T21:00:00.000Z', { realizado: 'Día 1' }).expect(201);
    await iniciar(servicioId, '2026-11-21T13:00:00.000Z').expect(201);
    await cerrarDia(servicioId, '2026-11-21T21:00:00.000Z', { realizado: 'Día 2' }).expect(201);

    // Anular en la versión abierta: la línea queda no realizada (no se borra).
    const anulado = await post(
      `/servicios/${servicioId}/gastos/${hh.body.gasto.id}/anular`,
      analista,
      { motivo: 'Horas cargadas dos veces' },
    ).expect(201);
    expect(anulado.body.gasto.anuladoEn).not.toBeNull();
    expect(anulado.body.valorizacion).toMatchObject({ numero: 2, agregadas: 0 });
    let [, v2] = await versiones(servicioId);
    const linea = v2!.lineas.find((l) => l.gastoDiaId === hh.body.gasto.id)!;
    expect(linea.realizada).toBe(false);
    expect(linea.ingresoUsd).toBe('0');
    await post(`/servicios/${servicioId}/gastos/${hh.body.gasto.id}/anular`, analista, {
      motivo: 'Otra vez',
    }).expect(409);
    // No se vuelve a marcar como realizada ni se quita: se anula en el registro diario.
    await post(`/valorizaciones/${v2!.id}/lineas/${linea.id}/realizada`, analista, {
      realizada: true,
    }).expect(409);
    await post(`/valorizaciones/${v2!.id}/lineas/${linea.id}/quitar`, analista).expect(409);

    // En POR_VALIDAR no se incorpora nada: queda para la versión siguiente.
    await post(`/valorizaciones/${v2!.id}/enviar-validacion`, analista).expect(201);
    const tarde = await gasto(servicioId, dia2, {
      tipo: 'OTRO',
      descripcion: 'Andamio',
      cantidad: 1,
      costoUnitario: 50,
      moneda: 'USD',
      cobrable: true,
    }).expect(201);
    expect(tarde.body.valorizacion).toBeNull();
    [, v2] = await versiones(servicioId);
    expect(v2!.lineas.some((l) => l.gastoDiaId === tarde.body.gasto.id)).toBe(false);

    // Validada (FINAL), la versión siguiente copia lo registrado y agrega el gasto pendiente.
    await post(`/valorizaciones/${v2!.id}/validar`, coordinacion, {
      motivoId: motivoDiferencia,
      comentario: 'Lo registrado en los días',
    }).expect(201);
    const v3 = await post(
      `/servicios/${servicioId}/valorizacion/nueva-version`,
      coordinacion,
    ).expect(201);
    const lineasV3 = v3.body.lineas as Linea[];
    expect(lineasV3.find((l) => l.gastoDiaId === hh.body.gasto.id)?.realizada).toBe(false);
    expect(lineasV3.find((l) => l.gastoDiaId === tarde.body.gasto.id)).toMatchObject({
      origen: 'REGISTRO_DIARIO',
      seccion: 'OTRO',
      descripcion: 'Día 2 (21/11): Andamio',
      cobrable: true,
      precioUnitario: '65',
    });
    // La FINAL no cambia.
    const final = (await get(`/valorizaciones/${v2!.id}`, coordinacion)).body as Version;
    expect(final.estado).toBe('FINAL');
    expect(final.lineas.some((l) => l.gastoDiaId === tarde.body.gasto.id)).toBe(false);
  });

  it('propone el perfil de la persona y valida los datos del gasto', async () => {
    const { servicioId, dia1 } = await servicioDeDosDias();
    await iniciar(servicioId, '2026-11-20T13:00:00.000Z').expect(201);
    const conPerfil = await prisma.persona.create({
      data: {
        nombres: 'Persona',
        apellidos: 'Ficticia',
        baseId: bases.CTL,
        perfilManoObraId: perfilTecnico,
      },
    });
    const sinPerfil = await prisma.persona.create({
      data: { nombres: 'Otra', apellidos: 'Ficticia', baseId: bases.CTL },
    });
    const hh = await gasto(servicioId, dia1, {
      tipo: 'HORAS_HOMBRE',
      personaId: conPerfil.id,
      cantidad: 4,
    }).expect(201);
    expect(hh.body.gasto).toMatchObject({
      descripcion: 'Técnico — Persona Ficticia',
      perfil: { id: perfilTecnico },
      persona: { id: conPerfil.id },
    });
    const sin = await gasto(servicioId, dia1, {
      tipo: 'HORAS_HOMBRE',
      personaId: sinPerfil.id,
      cantidad: 4,
    }).expect(400);
    expect(sin.body.message).toMatch(/no tiene perfil/);
    await gasto(servicioId, dia1, { tipo: 'HORAS_HOMBRE', cantidad: 4 }).expect(400);
    await gasto(servicioId, dia1, {
      tipo: 'HORAS_HOMBRE',
      perfilId: perfilTecnico,
      cantidad: 25,
    }).expect(400);
    await gasto(servicioId, dia1, { tipo: 'REPUESTO', cantidad: 1 }).expect(400);
    await gasto(servicioId, dia1, {
      tipo: 'GRUA',
      descripcion: 'Grúa',
      cantidad: 1,
      costoUnitario: 0,
    }).expect(400);
    await gasto(servicioId, dia1, {
      tipo: 'MOVILIZACION',
      descripcion: 'Viaje',
      cantidad: 1,
    }).expect(400);
    // El día de otro servicio no se acepta.
    const otro = await servicioDeDosDias();
    await gasto(servicioId, otro.dia1, {
      tipo: 'HORAS_HOMBRE',
      perfilId: perfilTecnico,
      cantidad: 1,
    }).expect(404);
  });

  it('permisos: por base, roles de operación y el SOMA no ve montos', async () => {
    const { servicioId, dia1 } = await servicioDeDosDias();
    await iniciar(servicioId, '2026-11-20T13:00:00.000Z').expect(201);
    const soma = await crearUsuarioConToken(app, prisma, 'SOMA', [bases.CTL]);
    const otraBase = await crearUsuarioConToken(app, prisma, 'ANALISTA', [bases.CTN]);
    const practicante = await crearUsuarioConToken(app, prisma, 'PRACTICANTE', [bases.CTL]);
    const cuerpo = { tipo: 'HORAS_HOMBRE', perfilId: perfilTecnico, cantidad: 1 };

    await get(`/servicios/${servicioId}/registro-diario`, soma).expect(403);
    await get(`/servicios/${servicioId}/registro-diario`, otraBase).expect(403);
    await get(`/servicios/${servicioId}/registro-diario`, practicante).expect(200);
    await gasto(servicioId, dia1, cuerpo, soma).expect(403);
    await gasto(servicioId, dia1, cuerpo, practicante).expect(403);
    await gasto(servicioId, dia1, cuerpo, otraBase).expect(403);
    const creado = await gasto(servicioId, dia1, cuerpo).expect(201);
    await post(`/servicios/${servicioId}/gastos/${creado.body.gasto.id}/anular`, otraBase, {
      motivo: 'Sin permiso',
    }).expect(403);
  });
});
