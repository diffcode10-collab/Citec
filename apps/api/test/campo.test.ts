import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import argon2 from 'argon2';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { hoyEnLima } from '../src/tipo-cambio/tipo-cambio.module.js';
import { asegurarBases, CLAVE_PRUEBA, crearApp, crearUsuarioConToken, unico } from './util.js';

type Usuario = Awaited<ReturnType<typeof crearUsuarioConToken>>;

interface DiaCampo {
  id: number;
  numero: number;
  total: number;
  fecha: string;
  estado: string;
  bloqueo: string | null;
  bloqueoCodigo: string | null;
  servicio: { id: number; codigoActa: string; actividad: string };
  instalacion: { numero: string; razonSocial: string; latitud: number | null };
  personal: { nombre: string; esLider: boolean }[];
  gastos: { operacionId: string; descripcion: string; monto: string; moneda: string }[];
}

const DIA_MS = 86_400_000;

/**
 * REQ-101: API de la app de campo. Datos ficticios. La base de pruebas se comparte: cada prueba
 * crea su líder y sus servicios, y nunca cuenta totales globales.
 */
describe('API de campo (REQ-101)', { timeout: 60_000 }, () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let bases: Record<'CTN' | 'CTL' | 'CTS', number>;
  let coordinacion: Usuario;
  let analista: Usuario;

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
        update: {},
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
  }, 60_000);

  afterAll(async () => {
    await app.close();
  });

  const http = () => request(app.getHttpServer());
  const post = (ruta: string, usuario: { auth: Record<string, string> }, cuerpo: object = {}) =>
    http().post(`/api${ruta}`).set(usuario.auth).send(cuerpo);

  /** Persona del maestro con su usuario de campo ya con sesión en la app. */
  async function crearLider() {
    const persona = await prisma.persona.create({
      data: { nombres: 'Lider', apellidos: unico('Demo'), baseId: bases.CTL },
    });
    const usuario = unico('campo').toLowerCase();
    const registro = await prisma.usuario.create({
      data: {
        usuario,
        nombre: 'Líder de prueba',
        rol: 'CAMPO',
        personaId: persona.id,
        claveHash: await argon2.hash(CLAVE_PRUEBA),
      },
    });
    const sesion = await http()
      .post('/api/campo/login')
      .send({ usuario, clave: CLAVE_PRUEBA })
      .expect(200);
    return {
      id: registro.id,
      usuario,
      personaId: persona.id,
      refreshToken: sesion.body.refreshToken as string,
      auth: { Authorization: `Bearer ${sesion.body.accessToken}` },
    };
  }
  type Lider = Awaited<ReturnType<typeof crearLider>>;

  /**
   * Servicio programado en dos días (hoy y mañana) con el líder asignado en ambos. Con
   * `conPreliminar` (por defecto) cierra su prevalorización, que la regla R1 exige para iniciar.
   */
  async function servicioDe(lider: Lider, conPreliminar = true) {
    const hoy = new Date(`${hoyEnLima()}T00:00:00.000Z`);
    const instalacion = await prisma.instalacion.create({
      data: {
        numero: unico('INS'),
        razonSocial: 'Cliente ficticio',
        baseId: bases.CTL,
        latitud: -12.05,
        longitud: -77.04,
      },
    });
    const actividad = await prisma.actividadPrincipal.create({
      data: { codigo: unico('ACT').toUpperCase(), nombre: 'Mantenimiento demo' },
    });
    const cuadrilla = await prisma.cuadrilla.create({
      data: { codigo: unico('CU'), baseId: bases.CTL },
    });
    const servicio = await prisma.servicio.create({
      data: {
        instalacionId: instalacion.id,
        baseId: bases.CTL,
        actividadId: actividad.id,
        codigoActa: unico('ACTACAMPO').toUpperCase(),
        fechaAsignacion: hoy,
        estado: 'PROGRAMADO',
        cuadrillaId: cuadrilla.id,
        fechaProgramada: hoy,
        diasRequeridos: 2,
        dias: {
          create: [0, 1].map((i) => ({
            numero: i + 1,
            fecha: new Date(hoy.getTime() + i * DIA_MS),
            horaInicio: '08:00',
            horaFin: '17:00',
            horasEstimadas: 9,
            personal: {
              create: [
                {
                  personaId: lider.personaId,
                  fecha: new Date(hoy.getTime() + i * DIA_MS),
                  esLider: true,
                  baseOrigenId: bases.CTL,
                },
              ],
            },
          })),
        },
      },
      include: { dias: { orderBy: { numero: 'asc' } } },
    });
    if (conPreliminar) {
      const v1 = await post(`/servicios/${servicio.id}/valorizacion`, coordinacion).expect(201);
      await post(`/valorizaciones/${v1.body.id}/lineas`, coordinacion, {
        seccion: 'SUMINISTRO',
        descripcion: 'Material',
        cantidad: 1,
        costoUnitario: 10,
      }).expect(201);
      await post(`/valorizaciones/${v1.body.id}/cerrar`, coordinacion).expect(201);
    }
    return {
      servicioId: servicio.id,
      codigoActa: servicio.codigoActa,
      instalacion: instalacion.numero,
      dia1: servicio.dias[0]!.id,
      dia2: servicio.dias[1]!.id,
    };
  }

  const haceMinutos = (minutos: number) => new Date(Date.now() - minutos * 60_000).toISOString();

  function operacion(
    tipo: 'INICIAR' | 'CERRAR_DIA' | 'GASTO',
    servicioId: number,
    diaId: number,
    ocurridoEn: string,
    datos: object = {},
  ) {
    return { id: randomUUID(), tipo, servicioId, diaId, ocurridoEn, datos };
  }

  const enviar = (lider: Lider, operaciones: object[]) =>
    post('/campo/operaciones', lider, { operaciones });

  async function diasDe(lider: Lider): Promise<DiaCampo[]> {
    const respuesta = await http().get('/api/campo/servicios').set(lider.auth).expect(200);
    return respuesta.body.dias as DiaCampo[];
  }

  it('el usuario de campo solo entra por la app, y la app es solo para él', async () => {
    const lider = await crearLider();

    // No entra al sistema web ni con su clave ni con su token.
    const web = await http()
      .post('/api/auth/login')
      .send({ usuario: lider.usuario, clave: CLAVE_PRUEBA })
      .expect(403);
    expect(web.body.message).toContain('app de campo');
    await http().get('/api/servicios').set(lider.auth).expect(403);
    await http().get('/api/auth/yo').set(lider.auth).expect(403);

    // Un usuario de oficina no entra a la app.
    await http()
      .post('/api/campo/login')
      .send({ usuario: analista.usuario, clave: CLAVE_PRUEBA })
      .expect(403);
    await http().get('/api/campo/servicios').set(analista.auth).expect(403);
    await http().get('/api/campo/servicios').expect(401);
  });

  it('la sesión de la app dura 30 días y se renueva sin rotar el token', async () => {
    const lider = await crearLider();
    const sesion = await prisma.sesion.findFirstOrThrow({ where: { usuarioId: lider.id } });
    const dias = (sesion.expiraEn.getTime() - Date.now()) / DIA_MS;
    expect(dias).toBeGreaterThan(29);
    expect(dias).toBeLessThanOrEqual(30);

    // Si la respuesta se pierde por falta de señal, el mismo token sigue sirviendo.
    for (let i = 0; i < 2; i++) {
      const renovada = await http()
        .post('/api/campo/renovar')
        .send({ refreshToken: lider.refreshToken })
        .expect(200);
      expect(renovada.body.accessToken).toEqual(expect.any(String));
      expect(renovada.body.refreshToken).toBeUndefined();
    }
    // El token de la app no sirve en la renovación de la web.
    await http()
      .post('/api/auth/refresh')
      .set('Cookie', `citec_rt=${lider.refreshToken}`)
      .expect(401);

    await http().post('/api/campo/salir').send({ refreshToken: lider.refreshToken }).expect(204);
    await http().post('/api/campo/renovar').send({ refreshToken: lider.refreshToken }).expect(401);
  });

  it('descarga solo los días donde la persona es líder, con lo necesario para trabajar', async () => {
    const lider = await crearLider();
    const otro = await crearLider();
    const propio = await servicioDe(lider);
    const ajeno = await servicioDe(otro);

    const dias = await diasDe(lider);
    expect(dias.map((d) => d.id)).toEqual([propio.dia1, propio.dia2]);
    expect(dias.some((d) => d.servicio.id === ajeno.servicioId)).toBe(false);
    expect(dias[0]).toMatchObject({
      numero: 1,
      total: 2,
      fecha: hoyEnLima(),
      estado: 'PROGRAMADO',
      bloqueo: null,
      servicio: { codigoActa: propio.codigoActa, actividad: 'Mantenimiento demo' },
      instalacion: { numero: propio.instalacion, razonSocial: 'Cliente ficticio', latitud: -12.05 },
      personal: [{ esLider: true }],
      gastos: [],
    });
    // El segundo día no se inicia antes de cerrar el primero.
    expect(dias[1]).toMatchObject({
      bloqueoCodigo: 'DIA_ANTERIOR',
      bloqueo: expect.stringContaining('día 1'),
    });
    // No viajan montos del servicio.
    expect(JSON.stringify(dias)).not.toMatch(/monto(Preliminar|Final|Presentado|Aprobado)/);
  });

  it('avisa cuando el servicio aún no se puede iniciar por falta de prevalorización', async () => {
    const lider = await crearLider();
    const { servicioId, dia1 } = await servicioDe(lider, false);

    const [dia] = await diasDe(lider);
    expect(dia).toMatchObject({
      bloqueoCodigo: 'SIN_PRELIMINAR',
      bloqueo: expect.stringContaining('prevalorización'),
    });

    const op = operacion('INICIAR', servicioId, dia1, haceMinutos(30));
    const envio = await enviar(lider, [op]).expect(200);
    expect(envio.body.resultados).toEqual([
      { id: op.id, estado: 'RECHAZADA', error: expect.stringContaining('prevalorización') },
    ]);
    // Queda registrada con su motivo y a la vista del analista en el historial del servicio.
    const guardada = await prisma.operacionCampo.findUniqueOrThrow({ where: { id: op.id } });
    expect(guardada).toMatchObject({ estado: 'RECHAZADA', tipo: 'INICIAR', usuarioId: lider.id });
    const historial = await prisma.historialServicio.findMany({
      where: { servicioId, tipo: 'CAMPO' },
    });
    expect(historial).toHaveLength(1);
    expect(historial[0]!.comentario).toContain('Iniciar el día');

    // Reenviarla devuelve lo mismo y no vuelve a anotar.
    const otra = await enviar(lider, [op]).expect(200);
    expect(otra.body.resultados).toEqual(envio.body.resultados);
    expect(await prisma.historialServicio.count({ where: { servicioId, tipo: 'CAMPO' } })).toBe(1);
  });

  it('aplica en orden iniciar, gasto y cierre, y un reenvío no duplica nada', async () => {
    const lider = await crearLider();
    const { servicioId, dia1, dia2 } = await servicioDe(lider);

    const inicio = haceMinutos(120);
    const cierre = haceMinutos(10);
    const ops = [
      operacion('INICIAR', servicioId, dia1, inicio),
      operacion('GASTO', servicioId, dia1, haceMinutos(60), {
        concepto: 'Alimentación',
        detalle: 'Almuerzo de la cuadrilla',
        monto: '45.50',
      }),
      operacion('CERRAR_DIA', servicioId, dia1, cierre, { realizado: 'Se cambió la válvula' }),
    ];
    const envio = await enviar(lider, ops).expect(200);
    expect(envio.body.resultados).toEqual(
      ops.map((op) => ({ id: op.id, estado: 'APLICADA', error: null })),
    );

    const dia = await prisma.servicioDia.findUniqueOrThrow({ where: { id: dia1 } });
    expect(dia).toMatchObject({
      estado: 'EJECUTADO',
      realizado: 'Se cambió la válvula',
      cerradoPorId: lider.id,
    });
    expect(dia.inicioReal?.toISOString()).toBe(inicio);
    expect(dia.finReal?.toISOString()).toBe(cierre);
    // Queda un día por trabajar: el servicio sigue en ejecución.
    const servicio = await prisma.servicio.findUniqueOrThrow({ where: { id: servicioId } });
    expect(servicio.estado).toBe('PROGRAMADO');

    // El analista ve el gasto en el registro diario, marcado como registrado desde campo.
    const registro = await http()
      .get(`/api/servicios/${servicioId}/registro-diario`)
      .set(analista.auth)
      .expect(200);
    const gastos = registro.body[0].gastos;
    expect(gastos).toHaveLength(1);
    expect(gastos[0]).toMatchObject({
      tipo: 'OTRO',
      descripcion: 'Alimentación: Almuerzo de la cuadrilla',
      costoTotal: '45.50',
      moneda: 'PEN',
      desdeCampo: true,
      creadoPor: { id: lider.id },
    });

    // El teléfono no recibió la respuesta y reenvía todo: mismos resultados, nada duplicado.
    const reenvio = await enviar(lider, ops).expect(200);
    expect(reenvio.body.resultados).toEqual(envio.body.resultados);
    expect(await prisma.gastoDia.count({ where: { servicioDiaId: dia1 } })).toBe(1);

    // La app ve el día cerrado, su gasto y el siguiente día ya sin bloqueo.
    const dias = await diasDe(lider);
    expect(dias.find((d) => d.id === dia1)).toMatchObject({
      estado: 'EJECUTADO',
      gastos: [{ operacionId: ops[1]!.id, monto: '45.50', moneda: 'PEN' }],
    });
    expect(dias.find((d) => d.id === dia2)!.bloqueo).toBeNull();
  });

  it('cerrar el último día culmina el servicio', async () => {
    const lider = await crearLider();
    const { servicioId, dia1, dia2 } = await servicioDe(lider);
    const envio = await enviar(lider, [
      operacion('INICIAR', servicioId, dia1, haceMinutos(240)),
      operacion('CERRAR_DIA', servicioId, dia1, haceMinutos(180)),
      operacion('INICIAR', servicioId, dia2, haceMinutos(120)),
      operacion('CERRAR_DIA', servicioId, dia2, haceMinutos(5), { horasEjecutadas: '1.5' }),
    ]).expect(200);
    expect(envio.body.resultados.map((r: { estado: string }) => r.estado)).toEqual([
      'APLICADA',
      'APLICADA',
      'APLICADA',
      'APLICADA',
    ]);
    const servicio = await prisma.servicio.findUniqueOrThrow({ where: { id: servicioId } });
    expect(servicio).toMatchObject({ estado: 'EJECUTADO', culminadoPorId: lider.id });
  });

  it('rechaza lo que la regla no permite sin frenar el resto del envío', async () => {
    const lider = await crearLider();
    const { servicioId, dia1, dia2 } = await servicioDe(lider);
    const ops = [
      // El día 2 no se inicia antes del 1.
      operacion('INICIAR', servicioId, dia2, haceMinutos(50)),
      // Un gasto en un día que no empezó.
      operacion('GASTO', servicioId, dia1, haceMinutos(40), { concepto: 'Peaje', monto: 12 }),
      operacion('INICIAR', servicioId, dia1, haceMinutos(30)),
      // Dato inválido.
      operacion('GASTO', servicioId, dia1, haceMinutos(20), { concepto: 'Peaje', monto: 0 }),
      operacion('GASTO', servicioId, dia1, haceMinutos(10), { concepto: 'Peaje', monto: 12 }),
    ];
    const envio = await enviar(lider, ops).expect(200);
    const resultados = envio.body.resultados as { estado: string; error: string | null }[];
    expect(resultados.map((r) => r.estado)).toEqual([
      'RECHAZADA',
      'RECHAZADA',
      'APLICADA',
      'RECHAZADA',
      'APLICADA',
    ]);
    expect(resultados[0]!.error).toContain('día 1');
    expect(resultados[1]!.error).toContain('aún no empieza');
    expect(resultados[3]!.error).toContain('mayor que cero');
  });

  it('no deja operar un día ajeno ni anota en el historial de ese servicio', async () => {
    const lider = await crearLider();
    const otro = await crearLider();
    const ajeno = await servicioDe(otro);

    const op = operacion('INICIAR', ajeno.servicioId, ajeno.dia1, haceMinutos(15));
    const envio = await enviar(lider, [op]).expect(200);
    expect(envio.body.resultados[0]).toMatchObject({
      estado: 'RECHAZADA',
      error: expect.stringContaining('líder'),
    });
    const dia = await prisma.servicioDia.findUniqueOrThrow({ where: { id: ajeno.dia1 } });
    expect(dia.estado).toBe('PROGRAMADO');
    expect(
      await prisma.historialServicio.count({
        where: { servicioId: ajeno.servicioId, tipo: 'CAMPO' },
      }),
    ).toBe(0);

    // El identificador de otro usuario no se reutiliza.
    const mismoId = await enviar(otro, [{ ...op }]).expect(200);
    expect(mismoId.body.resultados[0].estado).toBe('RECHAZADA');
  });

  it('si el reloj del teléfono va adelantado, registra la hora del servidor', async () => {
    const lider = await crearLider();
    const { servicioId, dia1 } = await servicioDe(lider);
    const futuro = new Date(Date.now() + 3 * 3_600_000).toISOString();
    const envio = await enviar(lider, [operacion('INICIAR', servicioId, dia1, futuro)]).expect(200);
    expect(envio.body.resultados[0].estado).toBe('APLICADA');
    const dia = await prisma.servicioDia.findUniqueOrThrow({ where: { id: dia1 } });
    expect(dia.inicioReal!.getTime()).toBeLessThanOrEqual(Date.now());
  });

  it('el usuario de campo exige una persona del maestro, y una persona tiene un solo usuario', async () => {
    const persona = await prisma.persona.create({
      data: { nombres: 'Tecnico', apellidos: unico('Demo'), baseId: bases.CTL },
    });
    const nuevo = (extra: object) => ({
      usuario: unico('lider').toLowerCase(),
      nombre: 'Líder ficticio',
      rol: 'CAMPO',
      clave: CLAVE_PRUEBA,
      ...extra,
    });

    await post('/usuarios', coordinacion, nuevo({})).expect(400);
    const creado = await post('/usuarios', coordinacion, nuevo({ personaId: persona.id })).expect(
      201,
    );
    expect(creado.body).toMatchObject({ rol: 'CAMPO', persona: { id: persona.id } });
    await post('/usuarios', coordinacion, nuevo({ personaId: persona.id })).expect(409);

    // Al pasar a un rol de oficina se suelta la ficha de personal.
    const editado = await http()
      .patch(`/api/usuarios/${creado.body.id}`)
      .set(coordinacion.auth)
      .send({ rol: 'ALMACEN' })
      .expect(200);
    expect(editado.body.persona).toBeNull();
  });
});
