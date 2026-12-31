import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import argon2 from 'argon2';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { TipoOperacion } from '../src/campo/esquemas.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { hoyEnLima } from '../src/tipo-cambio/tipo-cambio.module.js';
import { asegurarBases, CLAVE_PRUEBA, crearApp, crearUsuarioConToken, unico } from './util.js';

type Usuario = Awaited<ReturnType<typeof crearUsuarioConToken>>;

interface Toma {
  adjuntoId: number;
  operacionId: string | null;
  momento: string | null;
  descripcion: string | null;
  por: string | null;
}

interface DiaCampo {
  id: number;
  numero: number;
  total: number;
  fecha: string;
  estado: string;
  bloqueo: string | null;
  bloqueoCodigo: string | null;
  servicio: { id: number; codigoActa: string; actividad: string };
  instalacion: {
    numero: string;
    razonSocial: string;
    latitud: number | null;
    longitud: number | null;
  };
  soyLider: boolean;
  personal: { nombre: string; esLider: boolean }[];
  gastos: { operacionId: string; descripcion: string; monto: string; moneda: string }[];
  fotos: {
    clave: string;
    plantillaItemId: number;
    tanqueId: number | null;
    descripcion: string;
    modo: string;
    fotosMinimas: number;
    obligatorio: boolean;
    fotos: number;
    antes: number;
    despues: number;
    verificado: boolean;
    tomas: Toma[];
  }[];
  puntos: { operacionId: string; descripcion: string; tomas: Toma[] }[];
  adicionales: {
    operacionId: string;
    por: string;
    descripcion: string;
    cantidad: string;
    conFoto: boolean;
    estado: string;
    respuesta: string | null;
  }[];
  incidentes: { descripcion: string }[];
  sinEjecutar: { resultado: string; motivo: string } | null;
  informe: {
    estado: string;
    enviadoPor: string;
    okInternoDe: string | null;
    resueltoPor: string | null;
    nota: string | null;
  } | null;
  analistas: string[];
}

/** JPG mínimo: basta la firma para que el servidor lo acepte como foto. */
const JPG = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0xff, 0xd9,
]);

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
      ['HORA_INICIO_CONTRACTUAL', 'programacion', 'Inicio', 'TEXTO', '07:00'],
      ['HORA_FIN_CONTRACTUAL', 'programacion', 'Fin', 'TEXTO', '18:00'],
      ['CAPACIDAD_CUADRILLA_DIA', 'programacion', 'Capacidad', 'NUMERO', '2'],
      ['ESCALAR_SUPERVISOR_DESDE', 'programacion', 'Supervisor', 'NUMERO', '2'],
      ['ESCALAR_GERENCIA_DESDE', 'programacion', 'Gerencia', 'NUMERO', '3'],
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
    tipo: TipoOperacion,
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

  it('REQ-124: sin coordenadas en el maestro, la app y el acta usan las de Solgas', async () => {
    const lider = await crearLider();
    const { servicioId, instalacion: numero } = await servicioDe(lider);
    // Con una sola coordenada el par no sirve: se toma entero el de Solgas.
    await prisma.instalacion.update({
      where: { numero },
      data: { latitud: null, longitud: -70 },
    });
    const ubicacion = async () => (await diasDe(lider))[0]!.instalacion;
    expect(await ubicacion()).toMatchObject({ latitud: null, longitud: null });

    await prisma.instalacionSolgas.create({
      data: { numero, latitud: -12.1234567, longitud: -76.7654321 },
    });
    expect(await ubicacion()).toMatchObject({ latitud: -12.1234567, longitud: -76.7654321 });
    const acta = await http()
      .get(`/api/expedientes-acta/${servicioId}`)
      .set(coordinacion.auth)
      .expect(200);
    expect(
      acta.body.campos.find((c: { clave: string }) => c.clave === 'coordenadas').automatico,
    ).toBe('-12.1234567, -76.7654321');

    // El maestro de CITEC manda en cuanto tiene las dos.
    await prisma.instalacion.update({ where: { numero }, data: { latitud: -12, longitud: -77 } });
    expect(await ubicacion()).toMatchObject({ latitud: -12, longitud: -77 });
  });

  /** El analista ya le dio el OK a ese día (el flujo completo lo prueban REQ-151 y REQ-158). */
  async function conOkDado(lider: { id: number }, servicioId: number, diaId: number) {
    await prisma.informeCampo.create({
      data: {
        operacionCampoId: randomUUID(),
        servicioId,
        servicioDiaId: diaId,
        enviadoPorId: lider.id,
        enviadoEn: new Date(),
        estado: 'APROBADO',
        resueltoPorId: analista.id,
        resueltoEn: new Date(),
      },
    });
  }

  it('descarga solo los días donde la persona está asignada, con lo necesario para trabajar', async () => {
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
    await conOkDado(lider, servicioId, dia1);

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
    await conOkDado(lider, servicioId, dia1);
    const envio = await enviar(lider, [
      operacion('INICIAR', servicioId, dia1, haceMinutos(240)),
      operacion('CERRAR_DIA', servicioId, dia1, haceMinutos(180)),
      operacion('INICIAR', servicioId, dia2, haceMinutos(120)),
    ]).expect(200);
    await conOk(lider, servicioId, dia2);
    const cierre = await enviar(lider, [
      operacion('CERRAR_DIA', servicioId, dia2, haceMinutos(5), { horasEjecutadas: '1.5' }),
    ]).expect(200);
    expect([...envio.body.resultados, ...cierre.body.resultados]).toMatchObject(
      Array(4).fill({ estado: 'APLICADA' }),
    );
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
      error: 'Ya no figuras en la cuadrilla de este día de servicio',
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

  // ───────────── REQ-103: fotos del servicio ─────────────

  /** Le pone a la actividad del servicio una plantilla: foto, antes y después, y video. */
  async function conPlantilla(servicioId: number) {
    const plantilla = await prisma.plantillaInforme.create({
      data: {
        nombre: unico('Plantilla'),
        titulo: 'INFORME DEMO',
        items: {
          create: [
            { orden: 1, descripcion: 'Fachada de la instalación', modo: 'FOTO', fotosMinimas: 1 },
            { orden: 2, descripcion: 'Válvula de llenado', modo: 'ANTES_DESPUES', fotosMinimas: 2 },
            { orden: 3, descripcion: 'Video de pruebas', modo: 'VIDEO', fotosMinimas: 0 },
          ],
        },
      },
      include: { items: { orderBy: { orden: 'asc' } } },
    });
    const servicio = await prisma.servicio.findUniqueOrThrow({ where: { id: servicioId } });
    await prisma.actividadPrincipal.update({
      where: { id: servicio.actividadId },
      data: { plantillaInformeId: plantilla.id },
    });
    const [fachada, valvula, video] = plantilla.items;
    return { fachada: fachada!.id, valvula: valvula!.id, video: video!.id };
  }

  function subirFoto(
    lider: Lider,
    campos: Record<string, string | number>,
    archivo: Buffer = JPG,
    nombre = 'foto.jpg',
  ) {
    const envio = http().post('/api/campo/fotos').set(lider.auth);
    for (const [clave, valor] of Object.entries(campos)) envio.field(clave, String(valor));
    return envio.attach('archivo', archivo, nombre);
  }

  /** Agrega un trabajo con su foto, envía el informe y el analista le da el OK. */
  async function conOk(lider: Lider, servicioId: number, diaId: number) {
    const trabajo = operacion('PUNTO', servicioId, diaId, haceMinutos(9), {
      descripcion: 'Trabajo ficticio',
    });
    await enviar(lider, [trabajo]).expect(200);
    const foto = await subirFoto(lider, {
      id: randomUUID(),
      servicioId,
      diaId,
      destino: 'PUNTO',
      referencia: trabajo.id,
      ocurridoEn: haceMinutos(8),
    }).expect(200);
    expect(foto.body.estado).toBe('APLICADA');
    await enviar(lider, [operacion('ENVIAR_INFORME', servicioId, diaId, haceMinutos(7))]).expect(
      200,
    );
    const informe = await prisma.informeCampo.findFirstOrThrow({
      where: { servicioDiaId: diaId },
    });
    await post(`/informes-campo/${informe.id}/aprobar`, analista).expect(201);
  }

  it('descarga la lista de fotos de la plantilla y recibe las fotos sin duplicarlas', async () => {
    const lider = await crearLider();
    const { servicioId, dia1, dia2 } = await servicioDe(lider);
    const items = await conPlantilla(servicioId);

    const antes = (await diasDe(lider)).find((d) => d.id === dia1)!;
    expect(antes.fotos.map((f) => [f.descripcion, f.modo, f.fotosMinimas, f.fotos])).toEqual([
      ['Fachada de la instalación', 'FOTO', 1, 0],
      ['Válvula de llenado', 'ANTES_DESPUES', 2, 0],
      ['Video de pruebas', 'VIDEO', 0, 0],
    ]);

    const foto = {
      id: randomUUID(),
      servicioId,
      diaId: dia1,
      plantillaItemId: items.fachada,
      ocurridoEn: haceMinutos(20),
      latitud: -12.05,
      longitud: -77.04,
    };
    // En un día que todavía no llega no se aceptan fotos.
    const temprana = await subirFoto(lider, {
      ...foto,
      id: randomUUID(),
      diaId: dia2,
    }).expect(200);
    expect(temprana.body).toMatchObject({
      estado: 'RECHAZADA',
      error: 'El día 2 todavía no llega: no se puede informar',
    });

    await enviar(lider, [operacion('INICIAR', servicioId, dia1, haceMinutos(60))]).expect(200);
    const subida = await subirFoto(lider, foto).expect(200);
    expect(subida.body).toEqual({ id: foto.id, estado: 'APLICADA', error: null });
    const otraVez = await subirFoto(lider, foto).expect(200);
    expect(otraVez.body).toEqual(subida.body);
    await subirFoto(lider, {
      id: randomUUID(),
      servicioId,
      diaId: dia1,
      plantillaItemId: items.valvula,
      momento: 'ANTES',
      ocurridoEn: haceMinutos(15),
    }).expect(200);

    const adjuntos = await prisma.expedienteAdjunto.findMany({
      where: { expediente: { servicioId } },
      orderBy: { id: 'asc' },
      include: { grupo: true },
    });
    expect(adjuntos).toHaveLength(2);
    expect(adjuntos[0]).toMatchObject({ clase: 'FOTO', operacionCampoId: foto.id, titulo: null });
    expect(adjuntos[0]!.latitud?.toString()).toBe('-12.05');
    expect(adjuntos[0]!.grupo).toMatchObject({ plantillaItemId: items.fachada, orden: 1 });
    expect(adjuntos[1]).toMatchObject({ titulo: 'Antes' });

    const despues = (await diasDe(lider)).find((d) => d.id === dia1)!;
    expect(despues.fotos.map((f) => [f.fotos, f.antes, f.despues])).toEqual([
      [1, 0, 0],
      [1, 1, 0],
      [0, 0, 0],
    ]);
  });

  it('REQ-125: culminar desde la web sin las fotos obligatorias pide un motivo; la app no', async () => {
    const lider = await crearLider();
    const { servicioId, dia1, dia2 } = await servicioDe(lider);
    const items = await conPlantilla(servicioId);
    const pendientes = async () =>
      (
        await http()
          .get(`/api/servicios/${servicioId}/evidencias-pendientes`)
          .set(coordinacion.auth)
          .expect(200)
      ).body.faltan;
    await enviar(lider, [operacion('INICIAR', servicioId, dia1, haceMinutos(60))]).expect(200);
    await subirFoto(lider, {
      id: randomUUID(),
      servicioId,
      diaId: dia1,
      plantillaItemId: items.fachada,
      ocurridoEn: haceMinutos(20),
      latitud: -12.06,
      longitud: -77.04,
    }).expect(200);
    await subirFoto(lider, {
      id: randomUUID(),
      servicioId,
      diaId: dia1,
      plantillaItemId: items.valvula,
      momento: 'ANTES',
      ocurridoEn: haceMinutos(15),
    }).expect(200);

    // Con otro día por trabajar no se piden: se cierra sin motivo.
    expect(await pendientes()).toEqual([]);
    await post(`/servicios/${servicioId}/culminar`, coordinacion, { realizado: 'Avance' }).expect(
      201,
    );

    expect(await pendientes()).toEqual([
      { descripcion: 'Válvula de llenado', falta: 'falta 1 foto' },
      { descripcion: 'Video de pruebas', falta: 'falta verificar el video' },
    ]);
    const rechazo = await post(`/servicios/${servicioId}/culminar`, coordinacion, {}).expect(400);
    expect(rechazo.body.message).toContain(
      'Faltan 2 evidencias obligatorias: Válvula de llenado, Video de pruebas',
    );
    await post(`/servicios/${servicioId}/culminar`, coordinacion, { motivoSinFotos: 'x' }).expect(
      400,
    );
    expect(await prisma.servicioDia.findUniqueOrThrow({ where: { id: dia2 } })).toMatchObject({
      estado: 'PROGRAMADO',
    });
    await post(`/servicios/${servicioId}/culminar`, coordinacion, {
      motivoSinFotos: 'El líder las envía al llegar a la base',
    }).expect(201);
    const historial = await prisma.historialServicio.findFirstOrThrow({
      where: { servicioId, tipo: 'CULMINACION' },
    });
    expect(historial.comentario).toContain('Motivo: El líder las envía al llegar a la base');

    // La oficina ve cuándo y a qué distancia se tomó cada una.
    const acta = await http()
      .get(`/api/expedientes-acta/${servicioId}`)
      .set(coordinacion.auth)
      .expect(200);
    const fotos = acta.body.grupos.flatMap((g: { fotos: { campo: object }[] }) => g.fotos);
    expect(fotos.map((f: { campo: object }) => f.campo)).toMatchObject([
      { texto: 'A 1.1 km', revisar: true },
      { texto: 'Sin ubicación', revisar: true },
    ]);

    // Desde la app, el informe del último día no se envía sin las obligatorias.
    const otro = await servicioDe(lider);
    await conPlantilla(otro.servicioId);
    await conOkDado(lider, otro.servicioId, otro.dia1);
    const { body } = await enviar(lider, [
      operacion('INICIAR', otro.servicioId, otro.dia1, haceMinutos(50)),
      operacion('CERRAR_DIA', otro.servicioId, otro.dia1, haceMinutos(40)),
      operacion('INICIAR', otro.servicioId, otro.dia2, haceMinutos(30)),
      operacion('ENVIAR_INFORME', otro.servicioId, otro.dia2, haceMinutos(20)),
    ]).expect(200);
    expect(body.resultados.map((r: { estado: string }) => r.estado)).toEqual([
      'APLICADA',
      'APLICADA',
      'APLICADA',
      'RECHAZADA',
    ]);
    expect(body.resultados[3].error).toContain('evidencias obligatorias');
  });

  it('rechaza lo que no es una foto JPG o no está en la lista, y marca el video', async () => {
    const lider = await crearLider();
    const { servicioId, dia1 } = await servicioDe(lider);
    const items = await conPlantilla(servicioId);
    await enviar(lider, [operacion('INICIAR', servicioId, dia1, haceMinutos(60))]).expect(200);
    const base = { servicioId, diaId: dia1, ocurridoEn: haceMinutos(5) };

    const noEsFoto = await subirFoto(
      lider,
      { ...base, id: randomUUID(), plantillaItemId: items.fachada },
      Buffer.from('%PDF-1.4'),
      'foto.jpg',
    ).expect(200);
    expect(noEsFoto.body.estado).toBe('RECHAZADA');
    const ajena = await subirFoto(lider, {
      ...base,
      id: randomUUID(),
      plantillaItemId: items.fachada + 100_000,
    }).expect(200);
    expect(ajena.body).toMatchObject({ estado: 'RECHAZADA' });
    const esVideo = await subirFoto(lider, {
      ...base,
      id: randomUUID(),
      plantillaItemId: items.video,
    }).expect(200);
    expect(esVideo.body.estado).toBe('RECHAZADA');
    expect(await prisma.expedienteAdjunto.count({ where: { expediente: { servicioId } } })).toBe(0);

    const marca = operacion('VIDEO', servicioId, dia1, haceMinutos(4), {
      plantillaItemId: items.video,
      verificado: true,
    });
    const envio = await enviar(lider, [marca]).expect(200);
    expect(envio.body.resultados).toEqual([{ id: marca.id, estado: 'APLICADA', error: null }]);
    const dia = (await diasDe(lider)).find((d) => d.id === dia1)!;
    expect(dia.fotos.find((f) => f.modo === 'VIDEO')).toMatchObject({ verificado: true });

    // Otro líder no puede subir fotos a un servicio ajeno.
    const otro = await crearLider();
    const intrusa = await subirFoto(otro, {
      ...base,
      id: randomUUID(),
      plantillaItemId: items.fachada,
    }).expect(200);
    expect(intrusa.body).toMatchObject({ estado: 'RECHAZADA' });
  });

  // ───────────── REQ-148: informe de toda la cuadrilla ─────────────

  /** Suma a otro técnico, que no es líder, a los días del servicio. */
  async function conCompanero(dias: number[], nombre = 'Técnico de prueba') {
    const companero = await crearLider();
    await prisma.usuario.update({ where: { id: companero.id }, data: { nombre } });
    for (const diaId of dias) {
      const dia = await prisma.servicioDia.findUniqueOrThrow({ where: { id: diaId } });
      await prisma.asignacionPersonal.create({
        data: {
          servicioDiaId: diaId,
          personaId: companero.personaId,
          fecha: dia.fecha,
          esLider: false,
          baseOrigenId: bases.CTL,
        },
      });
    }
    return companero;
  }

  it('REQ-148: cualquier técnico llena el informe, pero solo el líder mueve el día y los gastos', async () => {
    const lider = await crearLider();
    const { servicioId, dia1, dia2 } = await servicioDe(lider);
    const items = await conPlantilla(servicioId);
    const tecnico = await conCompanero([dia1, dia2]);

    const [suyo] = await diasDe(tecnico);
    expect(suyo).toMatchObject({ id: dia1, soyLider: false, gastos: [] });
    expect((await diasDe(lider))[0]).toMatchObject({ id: dia1, soyLider: true });

    // Lo que solo hace el líder se rechaza con su motivo.
    const gasto = operacion('GASTO', servicioId, dia1, haceMinutos(20), {
      concepto: 'Peaje',
      monto: '10',
    });
    const vetado = await enviar(tecnico, [
      operacion('INICIAR', servicioId, dia1, haceMinutos(60)),
      gasto,
      operacion('REPROGRAMAR', servicioId, dia1, haceMinutos(10), { motivo: 'Lluvia ficticia' }),
      operacion('CERRAR_DIA', servicioId, dia1, haceMinutos(5)),
    ]).expect(200);
    for (const r of vetado.body.resultados) {
      expect(r).toMatchObject({
        estado: 'RECHAZADA',
        error: 'Solo el líder de la cuadrilla puede hacer este registro',
      });
    }

    // Sus fotos llegan antes que el inicio del líder, que sigue sin señal: se aceptan.
    const foto = {
      id: randomUUID(),
      servicioId,
      diaId: dia1,
      plantillaItemId: items.fachada,
      ocurridoEn: haceMinutos(20),
      descripcion: '  Fachada ficticia con el ingreso despejado  ',
    };
    expect((await subirFoto(tecnico, foto).expect(200)).body.estado).toBe('APLICADA');
    await enviar(tecnico, [
      operacion('INCIDENTE', servicioId, dia1, haceMinutos(18), { descripcion: 'Golpe ficticio' }),
    ]).expect(200);

    // El líder ve lo que ya hizo su compañero, y quién fue; y lo registrado del gasto, solo él.
    await enviar(lider, [
      operacion('INICIAR', servicioId, dia1, haceMinutos(60)),
      { ...gasto, id: randomUUID() },
    ]).expect(200);
    const delLider = (await diasDe(lider)).find((d) => d.id === dia1)!;
    expect(delLider.fotos[0]).toMatchObject({
      fotos: 1,
      tomas: [
        {
          operacionId: foto.id,
          momento: null,
          descripcion: 'Fachada ficticia con el ingreso despejado',
          por: 'Técnico de prueba',
        },
      ],
    });
    expect(delLider.incidentes).toMatchObject([{ por: 'Técnico de prueba' }]);
    expect(delLider.gastos).toHaveLength(1);
    expect((await diasDe(tecnico)).find((d) => d.id === dia1)!.gastos).toEqual([]);

    // Fuera de la cuadrilla no se ve nada.
    const ajeno = await crearLider();
    const { adjuntoId } = delLider.fotos[0]!.tomas[0]!;
    await http().get(`/api/campo/fotos/${adjuntoId}`).set(ajeno.auth).expect(404);
    const vista = await http().get(`/api/campo/fotos/${adjuntoId}`).set(lider.auth).expect(200);
    expect(vista.headers['content-type']).toContain('image/jpeg');
  });

  it('REQ-148: trabajos agregados, foto reemplazada y descripciones llegan al acta', async () => {
    const lider = await crearLider();
    const { servicioId, dia1 } = await servicioDe(lider);
    const items = await conPlantilla(servicioId);
    const base = { servicioId, diaId: dia1 };
    const trabajo = operacion('PUNTO', servicioId, dia1, haceMinutos(40), {
      descripcion: 'Cambio de manguera ficticia',
    });
    const envio = await enviar(lider, [
      operacion('INICIAR', servicioId, dia1, haceMinutos(60)),
      trabajo,
      operacion('PUNTO', servicioId, dia1, haceMinutos(39), { descripcion: 'x' }),
    ]).expect(200);
    expect(envio.body.resultados.map((r: { error: string | null }) => r.error)).toEqual([
      null,
      null,
      'Describe el trabajo',
    ]);

    const delTrabajo = {
      ...base,
      id: randomUUID(),
      destino: 'PUNTO',
      referencia: trabajo.id,
      momento: 'ANTES',
      ocurridoEn: haceMinutos(35),
      descripcion: 'Manguera anterior',
    };
    expect((await subirFoto(lider, delTrabajo).expect(200)).body.estado).toBe('APLICADA');
    const huerfana = { ...delTrabajo, id: randomUUID(), referencia: randomUUID() };
    expect((await subirFoto(lider, huerfana).expect(200)).body).toMatchObject({
      estado: 'RECHAZADA',
      error: 'El trabajo de esta foto no llegó al sistema',
    });

    // La foto de «antes» salió mal: la nueva ocupa su lugar y la anterior se conserva.
    const antes = {
      ...base,
      id: randomUUID(),
      plantillaItemId: items.valvula,
      momento: 'ANTES',
      ocurridoEn: haceMinutos(30),
      descripcion: 'Movida',
    };
    const despues = {
      ...antes,
      id: randomUUID(),
      momento: 'DESPUES',
      descripcion: 'Válvula nueva',
    };
    const otraToma = {
      ...antes,
      id: randomUUID(),
      reemplazaA: antes.id,
      descripcion: 'Válvula con óxido',
    };
    for (const foto of [antes, despues, otraToma, otraToma]) {
      expect((await subirFoto(lider, foto).expect(200)).body.estado).toBe('APLICADA');
    }

    // Se corrige lo escrito, en la foto y en el trabajo.
    const correccion = await enviar(lider, [
      operacion('DESCRIBIR', servicioId, dia1, haceMinutos(9), {
        foto: delTrabajo.id,
        descripcion: 'Manguera anterior, agrietada',
      }),
      operacion('DESCRIBIR', servicioId, dia1, haceMinutos(8), {
        trabajo: trabajo.id,
        descripcion: 'Cambio de manguera ficticia de 1"',
      }),
      operacion('DESCRIBIR', servicioId, dia1, haceMinutos(7), {
        foto: antes.id,
        descripcion: 'La que ya no está',
      }),
    ]).expect(200);
    expect(correccion.body.resultados.map((r: { error: string | null }) => r.error)).toEqual([
      null,
      null,
      'Esa foto ya no está en el informe',
    ]);

    const dia = (await diasDe(lider)).find((d) => d.id === dia1)!;
    expect(dia.fotos.find((f) => f.modo === 'ANTES_DESPUES')).toMatchObject({
      fotos: 2,
      antes: 1,
      despues: 1,
      tomas: [
        { operacionId: otraToma.id, momento: 'ANTES', descripcion: 'Válvula con óxido' },
        { operacionId: despues.id, momento: 'DESPUES', descripcion: 'Válvula nueva' },
      ],
    });
    expect(dia.puntos).toMatchObject([
      {
        operacionId: trabajo.id,
        descripcion: 'Cambio de manguera ficticia de 1"',
        tomas: [{ operacionId: delTrabajo.id, descripcion: 'Manguera anterior, agrietada' }],
      },
    ]);
    expect(await prisma.expedienteAdjunto.count({ where: { expediente: { servicioId } } })).toBe(4);
    expect(
      await prisma.expedienteAdjunto.findUniqueOrThrow({ where: { operacionCampoId: antes.id } }),
    ).toMatchObject({ retiradoEn: expect.any(Date) });

    // El analista lo encuentra en el acta, con autor, y puede corregir el pie de la foto.
    const ver = () =>
      http().get(`/api/expedientes-acta/${servicioId}`).set(coordinacion.auth).expect(200);
    const grupos = (await ver()).body.grupos;
    expect(grupos.map((g: { descripcion: string }) => g.descripcion)).toEqual([
      'Fachada de la instalación',
      'Válvula de llenado',
      'Video de pruebas',
      'Cambio de manguera ficticia de 1"',
    ]);
    expect(grupos[3]).toMatchObject({ deCampo: true, modo: 'LIBRE' });
    const [foto] = grupos[3].fotos;
    expect(foto).toMatchObject({
      momento: 'Antes',
      descripcion: 'Manguera anterior, agrietada',
      campo: { por: 'Líder de prueba' },
    });
    const describir = (cuerpo: object, usuario = coordinacion) =>
      http().put(`/api/expedientes-acta/adjuntos/${foto.id}`).set(usuario.auth).send(cuerpo);
    await describir({ descripcion: 'x'.repeat(501) }).expect(400);
    await describir({ descripcion: 'Manguera anterior (agrietada)' }).expect(200);
    expect((await ver()).body.grupos[3].fotos[0].descripcion).toBe('Manguera anterior (agrietada)');
    await describir({ descripcion: '' }).expect(200);
    expect((await ver()).body.grupos[3].fotos[0].descripcion).toBeNull();
  });

  // ───────────── REQ-105: gasto con pagador y comprobante ─────────────

  it('el gasto de campo llega a Gastos con su responsable, quién pagó y el comprobante', async () => {
    const lider = await crearLider();
    const { servicioId, dia1 } = await servicioDe(lider);
    const gasto = operacion('GASTO', servicioId, dia1, haceMinutos(30), {
      concepto: 'Peaje',
      monto: '12.50',
      pagador: 'LIDER',
    });
    const envio = await enviar(lider, [
      operacion('INICIAR', servicioId, dia1, haceMinutos(60)),
      gasto,
    ]).expect(200);
    expect(envio.body.resultados.map((r: { estado: string }) => r.estado)).toEqual([
      'APLICADA',
      'APLICADA',
    ]);

    const comprobante = {
      id: randomUUID(),
      servicioId,
      diaId: dia1,
      destino: 'GASTO',
      referencia: gasto.id,
      ocurridoEn: haceMinutos(29),
    };
    const subida = await subirFoto(lider, comprobante).expect(200);
    expect(subida.body).toEqual({ id: comprobante.id, estado: 'APLICADA', error: null });
    // Un reenvío con otro id (la app reintenta tras un corte) no cambia el comprobante.
    await subirFoto(lider, { ...comprobante, id: randomUUID() }).expect(200);

    const registrado = await prisma.gastoDia.findUniqueOrThrow({
      where: { operacionCampoId: gasto.id },
      include: { rendicion: true, archivo: true },
    });
    expect(registrado.archivo).toMatchObject({ servicioId, mime: 'image/jpeg' });
    expect(registrado.rendicion).toMatchObject({
      modalidad: 'REEMBOLSO',
      responsableId: lider.personaId,
    });
    expect(await prisma.archivo.count({ where: { servicioId } })).toBe(1);

    const lista = await http()
      .get('/api/gastos')
      .query({ q: registrado.descripcion, origen: 'servicio' })
      .set(coordinacion.auth)
      .expect(200);
    const fila = (lista.body.datos as { id: number; desdeCampo: boolean }[]).find(
      (g) => g.id === registrado.rendicion!.id,
    );
    expect(fila).toMatchObject({ desdeCampo: true });

    // Un comprobante sin su gasto se rechaza con el motivo.
    const huerfano = await subirFoto(lider, {
      ...comprobante,
      id: randomUUID(),
      referencia: randomUUID(),
    }).expect(200);
    expect(huerfano.body).toMatchObject({ estado: 'RECHAZADA' });
  });

  // ───────────── REQ-104: trabajos realizados y adicionales ─────────────

  /** Agrega una partida del contrato a la prevalorización cerrada del servicio. */
  async function conPartida(servicioId: number, descripcion = 'Cambio de válvula demo') {
    const version = await prisma.versionValorizacion.findFirstOrThrow({
      where: { servicioId, estado: 'PRELIMINAR' },
    });
    const linea = await prisma.lineaValorizacion.create({
      data: {
        versionId: version.id,
        seccion: 'ACTIVIDAD_SECUNDARIA',
        descripcion,
        unidad: 'UND',
        cantidad: 2,
        precioUnitario: 77.77,
      },
    });
    return linea.id;
  }

  const reportesDe = (servicioId: number, usuario: Usuario = analista) =>
    http().get(`/api/servicios/${servicioId}/reportes-campo`).set(usuario.auth);

  it('REQ-148: las partidas ya no bajan a la app; la marca de una versión anterior se acepta', async () => {
    const lider = await crearLider();
    const { servicioId, dia1, dia2 } = await servicioDe(lider);
    const lineaId = await conPartida(servicioId);

    const bajada = (await diasDe(lider)).find((d) => d.id === dia1)!;
    expect(bajada).not.toHaveProperty('trabajos');
    expect(JSON.stringify(bajada)).not.toContain('Cambio de válvula demo');
    expect(JSON.stringify(bajada)).not.toContain('77.77');

    const marca = (realizado: boolean, minutos: number) =>
      operacion('TRABAJO', servicioId, dia1, haceMinutos(minutos), { lineaId, realizado });
    // Un día que todavía no llega no se informa; una partida ajena tampoco.
    const envio = await enviar(lider, [
      { ...marca(true, 90), diaId: dia2 },
      operacion('INICIAR', servicioId, dia1, haceMinutos(60)),
      marca(true, 50),
      operacion('TRABAJO', servicioId, dia1, haceMinutos(49), { lineaId: lineaId + 100_000 }),
    ]).expect(200);
    expect(envio.body.resultados.map((r: { estado: string }) => r.estado)).toEqual([
      'RECHAZADA',
      'APLICADA',
      'APLICADA',
      'RECHAZADA',
    ]);
    const web = await reportesDe(servicioId).expect(200);
    expect(web.body.trabajos).toMatchObject([
      { lineaId, realizado: true, marcadoPor: 'Líder de prueba' },
    ]);
    // No toca la valorización: eso lo decide el analista.
    expect(
      (await prisma.lineaValorizacion.findUniqueOrThrow({ where: { id: lineaId } })).realizada,
    ).toBeNull();

    // Se puede desmarcar.
    await enviar(lider, [marca(false, 40)]).expect(200);
    expect((await reportesDe(servicioId).expect(200)).body.trabajos[0].realizado).toBe(false);
  });

  it('el adicional llega con su foto, la oficina lo registra y el líder ve la respuesta', async () => {
    const lider = await crearLider();
    const { servicioId, dia1 } = await servicioDe(lider);
    const adicional = operacion('ADICIONAL', servicioId, dia1, haceMinutos(30), {
      descripcion: 'Cambio de manguera ficticia',
      cantidad: '3',
    });
    const otro = operacion('ADICIONAL', servicioId, dia1, haceMinutos(25), {
      descripcion: 'Pintado ficticio',
      cantidad: '1',
    });
    const ops = [operacion('INICIAR', servicioId, dia1, haceMinutos(60)), adicional, otro];
    await enviar(lider, ops).expect(200);
    await enviar(lider, ops).expect(200);
    const invalido = await enviar(lider, [
      operacion('ADICIONAL', servicioId, dia1, haceMinutos(20), { descripcion: 'x', cantidad: 0 }),
    ]).expect(200);
    expect(invalido.body.resultados[0].estado).toBe('RECHAZADA');

    const foto = {
      id: randomUUID(),
      servicioId,
      diaId: dia1,
      destino: 'REPORTE',
      referencia: adicional.id,
      ocurridoEn: haceMinutos(29),
    };
    expect((await subirFoto(lider, foto).expect(200)).body.estado).toBe('APLICADA');
    await subirFoto(lider, { ...foto, id: randomUUID() }).expect(200);
    expect(await prisma.archivo.count({ where: { servicioId } })).toBe(1);
    const huerfana = await subirFoto(lider, {
      ...foto,
      id: randomUUID(),
      referencia: randomUUID(),
    }).expect(200);
    expect(huerfana.body.estado).toBe('RECHAZADA');

    const web = await reportesDe(servicioId).expect(200);
    expect(web.body.reportes).toHaveLength(2);
    const [segundo, primero] = web.body.reportes;
    expect(primero).toMatchObject({
      tipo: 'ADICIONAL',
      descripcion: 'Cambio de manguera ficticia',
      cantidad: '3',
      estado: 'PENDIENTE',
      archivo: { mime: 'image/jpeg' },
      adicional: null,
    });
    expect(await prisma.historialServicio.count({ where: { servicioId, tipo: 'CAMPO' } })).toBe(4); // los dos adicionales y los dos rechazos

    // La propuesta no es un adicional hasta que la oficina lo registra con la regla R2.
    expect(await prisma.adicional.count({ where: { servicioId } })).toBe(0);
    const motivo = await prisma.catalogoItem.create({
      data: { tipo: 'MOTIVO_ADICIONAL', codigo: unico('MOT').toUpperCase(), nombre: 'Demo' },
    });
    const datos = {
      descripcion: primero.descripcion,
      cantidad: primero.cantidad,
      montoUsd: '100',
      motivoId: motivo.id,
      requiereAutorizacion: true,
      sustentoArchivoId: primero.archivo.id,
      reporteCampoId: primero.id,
    };
    const creado = await post(`/servicios/${servicioId}/adicionales`, analista, datos).expect(201);
    expect(creado.body).toMatchObject({ estado: 'PENDIENTE' });
    const verLider = async () =>
      (await diasDe(lider))
        .find((d) => d.id === dia1)!
        .adicionales.map((a) => [a.estado, a.respuesta, a.conFoto]);
    expect(await verLider()).toEqual([
      ['PENDIENTE', null, true],
      ['PENDIENTE', null, false],
    ]);

    // Descartar exige motivo y solo ocurre una vez.
    await post(`/reportes-campo/${segundo.id}/descartar`, analista, {}).expect(400);
    await post(`/reportes-campo/${segundo.id}/descartar`, analista, {
      motivo: 'Ya estaba cotizado',
    }).expect(201);
    await post(`/reportes-campo/${segundo.id}/descartar`, analista, { motivo: 'otra' }).expect(409);
    await post(`/reportes-campo/${primero.id}/descartar`, analista, { motivo: 'otra' }).expect(409);
    await post(`/adicionales/${creado.body.id}/rechazar`, analista, {
      comentario: 'El cliente no lo aprobó',
    }).expect(201);
    expect(await verLider()).toEqual([
      ['RECHAZADO', 'El cliente no lo aprobó', true],
      ['RECHAZADO', 'Ya estaba cotizado', false],
    ]);
    expect(JSON.stringify(await diasDe(lider))).not.toContain('montoUsd');
  });

  it('una propuesta ya atendida no genera otro adicional, y otra base no la ve', async () => {
    const lider = await crearLider();
    const { servicioId, dia1 } = await servicioDe(lider);
    const adicional = operacion('ADICIONAL', servicioId, dia1, haceMinutos(30), {
      descripcion: 'Trabajo extra ficticio',
      cantidad: '1',
    });
    await enviar(lider, [
      operacion('INICIAR', servicioId, dia1, haceMinutos(60)),
      adicional,
    ]).expect(200);
    const reporte = await prisma.reporteCampo.findUniqueOrThrow({
      where: { operacionCampoId: adicional.id },
    });
    const ajeno = await crearUsuarioConToken(app, prisma, 'ANALISTA', [bases.CTN]);
    await reportesDe(servicioId, ajeno).expect(403);
    await post(`/reportes-campo/${reporte.id}/descartar`, ajeno, { motivo: 'No va' }).expect(403);
    await http().get(`/api/servicios/${servicioId}/reportes-campo`).set(lider.auth).expect(403);

    await post(`/reportes-campo/${reporte.id}/descartar`, analista, { motivo: 'No va' }).expect(
      201,
    );
    const motivo = await prisma.catalogoItem.create({
      data: { tipo: 'MOTIVO_ADICIONAL', codigo: unico('MOT').toUpperCase(), nombre: 'Demo' },
    });
    const archivo = await prisma.archivo.create({
      data: {
        servicioId,
        nombreOriginal: 'foto.jpg',
        ruta: unico('ruta'),
        mime: 'image/jpeg',
        tamanoBytes: 10,
      },
    });
    await post(`/servicios/${servicioId}/adicionales`, analista, {
      descripcion: 'Trabajo extra ficticio',
      cantidad: '1',
      montoUsd: '10',
      motivoId: motivo.id,
      requiereAutorizacion: false,
      sustentoArchivoId: archivo.id,
      reporteCampoId: reporte.id,
    }).expect(409);
    expect(await prisma.adicional.count({ where: { servicioId } })).toBe(0);
  });

  // ───────────── REQ-105: incidentes y cierre sin ejecutar ─────────────

  const pendientesDe = async (servicioId: number) => {
    const lista = await http().get('/api/reportes-campo/pendientes').set(analista.auth).expect(200);
    return (lista.body as { id: number; tipo: string; servicio: { id: number } }[]).filter(
      (r) => r.servicio.id === servicioId,
    );
  };

  it('el incidente queda en el historial, con foto opcional, plazo y atención de la oficina', async () => {
    const lider = await crearLider();
    const { servicioId, dia1 } = await servicioDe(lider);
    const incidente = operacion('INCIDENTE', servicioId, dia1, haceMinutos(20), {
      descripcion: 'Fuga ficticia controlada',
    });
    const ops = [operacion('INICIAR', servicioId, dia1, haceMinutos(60)), incidente];
    await enviar(lider, ops).expect(200);
    await enviar(lider, ops).expect(200);
    await subirFoto(lider, {
      id: randomUUID(),
      servicioId,
      diaId: dia1,
      destino: 'REPORTE',
      referencia: incidente.id,
      ocurridoEn: haceMinutos(19),
    }).expect(200);

    const historial = await prisma.historialServicio.findMany({
      where: { servicioId, tipo: 'CAMPO' },
    });
    expect(historial.map((h) => h.comentario)).toEqual([
      'App de campo: se reportó un incidente. Fuga ficticia controlada',
    ]);
    const [reporte] = (await reportesDe(servicioId).expect(200)).body.reportes;
    expect(reporte).toMatchObject({ tipo: 'INCIDENTE', archivo: { mime: 'image/jpeg' } });
    // Contrato 351: el informe escrito se debe en 12 horas.
    expect(Date.parse(reporte.limiteInforme) - Date.parse(incidente.ocurridoEn)).toBe(
      12 * 3_600_000,
    );
    expect(await pendientesDe(servicioId)).toMatchObject([{ id: reporte.id, tipo: 'INCIDENTE' }]);
    expect((await diasDe(lider))[0]!.incidentes).toMatchObject([
      { descripcion: 'Fuga ficticia controlada' },
    ]);

    // Un incidente no se descarta: se atiende con una nota.
    await post(`/reportes-campo/${reporte.id}/descartar`, analista, { motivo: 'No va' }).expect(
      409,
    );
    await post(`/reportes-campo/${reporte.id}/atender`, analista, {}).expect(400);
    // Lo atiende la oficina o el SOMA de la base.
    const soma = await crearUsuarioConToken(app, prisma, 'SOMA', [bases.CTL]);
    const atendido = await post(`/reportes-campo/${reporte.id}/atender`, soma, {
      nota: 'Informe enviado',
    }).expect(201);
    expect(atendido.body).toMatchObject({ estado: 'ATENDIDO', respuesta: 'Informe enviado' });
    expect(await pendientesDe(servicioId)).toEqual([]);
  });

  it('«Hay que reprogramar» devuelve el día a la oficina, que decide la nueva fecha', async () => {
    const lider = await crearLider();
    const { servicioId, dia1, dia2 } = await servicioDe(lider);
    const aviso = operacion('REPROGRAMAR', servicioId, dia1, haceMinutos(20), {
      motivo: 'El cliente no dio acceso',
    });
    const sinMotivo = operacion('NO_EJECUTADO', servicioId, dia1, haceMinutos(25), { motivo: ' ' });
    const sinIniciar = operacion('NO_EJECUTADO', servicioId, dia2, haceMinutos(10), {
      motivo: 'No empezó',
    });
    const ops = [
      operacion('INICIAR', servicioId, dia1, haceMinutos(60)),
      sinMotivo,
      aviso,
      sinIniciar,
    ];
    const envio = await enviar(lider, ops).expect(200);
    expect(envio.body.resultados.map((r: { estado: string }) => r.estado)).toEqual([
      'APLICADA',
      'RECHAZADA',
      'APLICADA',
      'RECHAZADA',
    ]);
    expect((await enviar(lider, ops).expect(200)).body).toEqual(envio.body);

    const dia = await prisma.servicioDia.findUniqueOrThrow({ where: { id: dia1 } });
    expect(dia).toMatchObject({ estado: 'PROGRAMADO', inicioReal: null, finReal: null });
    const servicio = await prisma.servicio.findUniqueOrThrow({ where: { id: servicioId } });
    expect(servicio).toMatchObject({ estado: 'PROGRAMADO', inicioReal: null });
    expect((await diasDe(lider))[0]).toMatchObject({
      estado: 'PROGRAMADO',
      sinEjecutar: { resultado: 'REPROGRAMAR', motivo: 'El cliente no dio acceso' },
    });
    const [pedido] = await pendientesDe(servicioId);
    expect(pedido).toMatchObject({ tipo: 'REPROGRAMAR' });
    // La programación no es del SOMA: solo atiende incidentes.
    const soma = await crearUsuarioConToken(app, prisma, 'SOMA', [bases.CTL]);
    await post(`/reportes-campo/${pedido!.id}/atender`, soma, { nota: 'Visto' }).expect(403);

    // La oficina mueve el día con la regla de siempre y el aviso deja de estar pendiente.
    const motivo = await prisma.catalogoItem.create({
      data: { tipo: 'MOTIVO_REPROGRAMACION', codigo: unico('REP').toUpperCase(), nombre: 'Demo' },
    });
    const nueva = new Date(Date.now() + 5 * DIA_MS).toISOString().slice(0, 10);
    await post(`/servicios/${servicioId}/dias/${dia1}/reprogramar`, analista, {
      fecha: nueva,
      motivoId: motivo.id,
      accionTomada: 'Se coordinó otra fecha',
    }).expect((r) => expect(r.status, JSON.stringify(r.body)).toBeLessThan(300));
    expect(await pendientesDe(servicioId)).toEqual([]);
    expect((await reportesDe(servicioId).expect(200)).body.reportes[0].estado).toBe('ATENDIDO');
  });

  it('si el líder logra iniciar otra vez el día, lo informado queda atendido', async () => {
    const lider = await crearLider();
    const { servicioId, dia1 } = await servicioDe(lider);
    await conOkDado(lider, servicioId, dia1);
    const envio = await enviar(lider, [
      operacion('INICIAR', servicioId, dia1, haceMinutos(60)),
      operacion('NO_EJECUTADO', servicioId, dia1, haceMinutos(50), { motivo: 'Lluvia ficticia' }),
      operacion('INICIAR', servicioId, dia1, haceMinutos(30)),
      operacion('CERRAR_DIA', servicioId, dia1, haceMinutos(5)),
    ]).expect(200);
    expect(envio.body.resultados.every((r: { estado: string }) => r.estado === 'APLICADA')).toBe(
      true,
    );
    expect((await reportesDe(servicioId).expect(200)).body.reportes).toMatchObject([
      { estado: 'ATENDIDO', respuesta: 'El líder volvió a iniciar el día' },
    ]);
    const dia = await prisma.servicioDia.findUniqueOrThrow({ where: { id: dia1 } });
    expect(dia.estado).toBe('EJECUTADO');
  });

  // ───────────── REQ-151: envío del informe y OK del analista ─────────────

  /** Servicio en su último día (el 2), iniciado y con un trabajo fotografiado. */
  async function enUltimoDia(lider: Lider) {
    const servicio = await servicioDe(lider);
    const { servicioId, dia1, dia2 } = servicio;
    await conOkDado(lider, servicioId, dia1);
    const trabajo = operacion('PUNTO', servicioId, dia2, haceMinutos(100), {
      descripcion: 'Cambio de manguera ficticia',
    });
    await enviar(lider, [
      operacion('INICIAR', servicioId, dia1, haceMinutos(240)),
      operacion('CERRAR_DIA', servicioId, dia1, haceMinutos(180)),
      operacion('INICIAR', servicioId, dia2, haceMinutos(120)),
      trabajo,
    ]).expect(200);
    const fotografiar = () =>
      subirFoto(lider, {
        id: randomUUID(),
        servicioId,
        diaId: dia2,
        destino: 'PUNTO',
        referencia: trabajo.id,
        descripcion: 'Manguera nueva',
        ocurridoEn: haceMinutos(90),
      }).expect(200);
    return { ...servicio, fotografiar };
  }
  const errores = (r: { body: { resultados: { error: string | null }[] } }) =>
    r.body.resultados.map((x) => x.error);
  const avisosDe = async (usuario: Usuario, servicioId: number) =>
    ((await http().get('/api/avisos').set(usuario.auth).expect(200)).body as object[]).filter(
      (a) => (a as { servicioId: number }).servicioId === servicioId,
    );

  it('REQ-151: sin el OK del analista no se cierra; devuelto, se corrige y se envía otra vez', async () => {
    const lider = await crearLider();
    const { servicioId, dia2, fotografiar } = await enUltimoDia(lider);
    const tecnico = await conCompanero([dia2]);
    const cerrar = () =>
      enviar(lider, [operacion('CERRAR_DIA', servicioId, dia2, haceMinutos(5))]).expect(200);

    // Ni sin informe, ni con un informe vacío.
    expect(errores(await cerrar())).toEqual([
      'Primero envía el informe del día y espera el OK del analista',
    ]);
    const envio = operacion('ENVIAR_INFORME', servicioId, dia2, haceMinutos(60));
    expect(errores(await enviar(tecnico, [envio]).expect(200))).toEqual([
      'Agrega al menos una foto de este día antes de enviarlo',
    ]);

    // Lo envía cualquiera de la cuadrilla. Si el líder también lo envía, es el mismo informe.
    await fotografiar();
    const bueno = { ...envio, id: randomUUID() };
    await enviar(tecnico, [bueno]).expect(200);
    await enviar(tecnico, [bueno]).expect(200);
    await enviar(lider, [{ ...envio, id: randomUUID() }]).expect(200);
    const [informe, ...otros] = await prisma.informeCampo.findMany({
      where: { servicioDiaId: dia2 },
    });
    expect(otros).toEqual([]);
    expect((await diasDe(lider)).find((d) => d.id === dia2)!.informe).toMatchObject({
      estado: 'ENVIADO',
      enviadoPor: 'Técnico de prueba',
    });
    expect(errores(await cerrar())).toEqual([
      'El informe del día todavía no tiene el OK del analista',
    ]);

    // Le avisa al analista de la base y a Coordinación, por la campana y por correo (una vez).
    const gerencia = await crearUsuarioConToken(app, prisma, 'GERENCIA');
    const deOtraBase = await crearUsuarioConToken(app, prisma, 'ANALISTA', [bases.CTN]);
    for (const quien of [analista, coordinacion]) {
      expect(await avisosDe(quien, servicioId)).toMatchObject([
        {
          tipo: 'INFORME_CAMPO',
          titulo: 'Informe de campo por aprobar',
          detalle: expect.stringMatching(/^Día 2 de 2 · /),
        },
      ]);
    }
    for (const quien of [gerencia, deOtraBase]) {
      expect(await avisosDe(quien, servicioId)).toEqual([]);
    }
    const clave = `INFORME_CAMPO:${informe!.id}`;
    expect(await prisma.notificacion.findMany({ where: { clave } })).toMatchObject([
      { asunto: expect.stringContaining('Informe de campo del día 2 de 2 por aprobar') },
    ]);

    // El analista lo revisa con sus fotos sin entrar al Acta de liquidación, y lo devuelve.
    const vista = await http()
      .get(`/api/servicios/${servicioId}/informe-campo`)
      .set(analista.auth)
      .expect(200);
    expect(vista.body).toMatchObject({
      totalDias: 2,
      dias: [
        { numero: 1, estado: 'EJECUTADO', puedeResolver: false, envios: [{ estado: 'APROBADO' }] },
        {
          id: dia2,
          numero: 2,
          vigente: true,
          puedeResolver: true,
          envios: [{ id: informe!.id, estado: 'ENVIADO' }],
        },
      ],
      puntos: [
        {
          descripcion: 'Cambio de manguera ficticia',
          fotos: [{ descripcion: 'Manguera nueva', diaId: dia2 }],
        },
      ],
    });
    const { adjuntoId } = vista.body.puntos[0].fotos[0];
    const ruta = `/api/servicios/${servicioId}/informe-campo/fotos/${adjuntoId}`;
    await http().get(ruta).set(analista.auth).expect(200);
    await http().get(ruta).set(deOtraBase.auth).expect(403);
    await post(`/informes-campo/${informe!.id}/aprobar`, gerencia).expect(403);
    await post(`/informes-campo/${informe!.id}/aprobar`, deOtraBase).expect(403);
    await post(`/informes-campo/${informe!.id}/devolver`, analista, {}).expect(400);
    await post(`/informes-campo/${informe!.id}/devolver`, analista, {
      motivo: 'Falta la placa ficticia',
    }).expect(201);
    expect((await diasDe(tecnico)).find((d) => d.id === dia2)!.informe).toMatchObject({
      estado: 'DEVUELTO',
      nota: 'Falta la placa ficticia',
    });
    expect(errores(await cerrar())[0]).toContain('Falta la placa ficticia');

    // Corregido, es otro envío; con el OK se cierra. El segundo clic dice quién se adelantó.
    await enviar(lider, [{ ...envio, id: randomUUID() }]).expect(200);
    const nuevo = await prisma.informeCampo.findFirstOrThrow({
      where: { servicioId, estado: 'ENVIADO' },
    });
    expect(nuevo.id).not.toBe(informe!.id);
    await post(`/informes-campo/${nuevo.id}/aprobar`, coordinacion).expect(201);
    const tarde = await post(`/informes-campo/${nuevo.id}/devolver`, analista, { motivo: 'Tarde' });
    expect(tarde.status).toBe(409);
    expect(tarde.body.message).toContain('ya aprobó este informe');
    expect(await avisosDe(analista, servicioId)).toEqual([]);
    expect(errores(await cerrar())).toEqual([null]);

    // Queda en la bitácora quién dio el OK.
    const bitacora = await prisma.bitacora.findMany({
      where: {
        entidad: 'Servicio',
        entidadId: String(servicioId),
        accion: { contains: 'INFORME' },
      },
      orderBy: { id: 'asc' },
    });
    expect(bitacora.map((b) => [b.accion, b.usuarioId])).toEqual([
      ['ENVIAR_INFORME', tecnico.id],
      ['DEVOLVER_INFORME', analista.id],
      ['ENVIAR_INFORME', lider.id],
      ['APROBAR_INFORME', coordinacion.id],
    ]);
  });

  it('REQ-151: sin señal se cierra con el OK dado por teléfono y el analista lo confirma', async () => {
    const lider = await crearLider();
    const { servicioId, dia2, fotografiar } = await enUltimoDia(lider);
    const nombre = (await prisma.usuario.findUniqueOrThrow({ where: { id: analista.id } })).nombre;
    expect((await diasDe(lider)).find((d) => d.id === dia2)!.analistas).toContain(nombre);

    // Todo se hizo sin señal y llega junto, en orden.
    await fotografiar();
    const envio = await enviar(lider, [
      operacion('OK_INTERNO', servicioId, dia2, haceMinutos(70), { analista: nombre }),
      operacion('ENVIAR_INFORME', servicioId, dia2, haceMinutos(60)),
      operacion('OK_INTERNO', servicioId, dia2, haceMinutos(50), { analista: ' ' }),
      operacion('OK_INTERNO', servicioId, dia2, haceMinutos(50), { analista: nombre }),
      operacion('CERRAR_DIA', servicioId, dia2, haceMinutos(40)),
    ]).expect(200);
    expect(errores(envio)).toEqual([
      'Primero envía el informe',
      null,
      'Indica qué analista dio el OK',
      null,
      null,
    ]);
    const informe = await prisma.informeCampo.findFirstOrThrow({
      where: { servicioDiaId: dia2 },
    });
    expect(informe).toMatchObject({
      estado: 'ENVIADO',
      okInternoDe: nombre,
      okInternoPorId: lider.id,
    });
    expect(await avisosDe(analista, servicioId)).toMatchObject([
      { titulo: 'Informe validado sin señal: confírmalo' },
    ]);

    // Cancelado el servicio, ya no hay nada que aprobar.
    await prisma.servicio.update({ where: { id: servicioId }, data: { estado: 'CANCELADO' } });
    expect(await avisosDe(analista, servicioId)).toEqual([]);
    await prisma.servicio.update({ where: { id: servicioId }, data: { estado: 'EJECUTADO' } });

    await post(`/informes-campo/${informe.id}/aprobar`, analista).expect(201);
    const historial = await prisma.historialServicio.findMany({
      where: { servicioId, tipo: 'CAMPO', comentario: { contains: nombre } },
      orderBy: { id: 'asc' },
    });
    const textos = historial.map((h) => h.comentario);
    expect(textos[0]).toContain('Por falta de señal');
    expect(textos[1]).toContain('confirma el OK dado sin señal');
  });

  // ───────────── REQ-158: el OK de cada día y el avance en la web ─────────────

  it('REQ-158: cada día se envía y se cierra con su propio OK, y la web lo ve avanzar', async () => {
    const lider = await crearLider();
    const { servicioId, codigoActa, dia1, dia2 } = await servicioDe(lider);
    const items = await conPlantilla(servicioId);
    const actas = async (consulta = '') =>
      (
        await http()
          .get(`/api/expedientes-acta?q=${codigoActa}${consulta}`)
          .set(coordinacion.auth)
          .expect(200)
      ).body;
    const armar = () =>
      http()
        .post(`/api/expedientes-acta/${servicioId}/grupos`)
        .set(coordinacion.auth)
        .send({ descripcion: 'Grupo ficticio' });
    const cerrar = (diaId: number, hace = 5) =>
      operacion('CERRAR_DIA', servicioId, diaId, haceMinutos(hace));
    const enviarDia = (diaId: number) =>
      operacion('ENVIAR_INFORME', servicioId, diaId, haceMinutos(10));
    const fotografiar = (diaId: number, campos: Record<string, string | number>) => {
      const id = randomUUID();
      return subirFoto(lider, { id, servicioId, diaId, ocurridoEn: haceMinutos(20), ...campos })
        .expect(200)
        .then((r) => ({ id, ...(r.body as { estado: string; error: string | null }) }));
    };
    const aprobar = async (diaId: number) => {
      const { id } = await prisma.informeCampo.findFirstOrThrow({
        where: { servicioDiaId: diaId, estado: 'ENVIADO' },
      });
      await post(`/informes-campo/${id}/aprobar`, analista).expect(201);
    };

    // Sin fotos, el servicio en curso no está en Actas ni se arma.
    await enviar(lider, [operacion('INICIAR', servicioId, dia1, haceMinutos(60))]).expect(200);
    expect(await actas()).toEqual([]);
    expect((await armar()).status).toBe(409);

    // El primer día pide una foto suya, no las obligatorias de todo el servicio.
    expect(errores(await enviar(lider, [cerrar(dia1), enviarDia(dia1)]).expect(200))).toEqual([
      'Primero envía el informe del día y espera el OK del analista',
      'Agrega al menos una foto de este día antes de enviarlo',
    ]);
    const fachada = await fotografiar(dia1, { plantillaItemId: items.fachada });
    expect(fachada.estado).toBe('APLICADA');
    expect(errores(await enviar(lider, [enviarDia(dia1), cerrar(dia1)]).expect(200))).toEqual([
      null,
      'El informe del día todavía no tiene el OK del analista',
    ]);

    // El analista ya ve el avance en Actas y puede ir armando el expediente.
    expect(await actas()).toMatchObject([
      {
        servicioId,
        culminadoEn: null,
        tieneFinal: false,
        porAprobar: 1,
        cierre: null,
        avance: { diasCerrados: 0, dias: 2, fotos: 1 },
      },
    ]);
    expect(await actas(`&desde=${hoyEnLima()}`)).toEqual([]);
    expect((await armar()).status).toBe(201);
    await aprobar(dia1);

    // Aprobado el día, su foto ya no se cambia, ni siquiera desde el día siguiente.
    const op = operacion;
    expect(
      errores(
        await enviar(lider, [
          cerrar(dia1),
          op('INICIAR', servicioId, dia2, haceMinutos(4)),
          op('DESCRIBIR', servicioId, dia2, haceMinutos(3), {
            foto: fachada.id,
            descripcion: 'Otra cosa',
          }),
        ]).expect(200),
      ),
    ).toEqual([null, null, 'El analista ya dio el OK a ese día: lo aprobado no se cambia']);
    const otra = await fotografiar(dia2, {
      plantillaItemId: items.fachada,
      reemplazaA: fachada.id,
    });
    expect(otra).toMatchObject({ estado: 'RECHAZADA' });
    const enLaApp = (await diasDe(lider)).find((d) => d.id === dia2) as unknown as {
      fotos: { plantillaItemId: number; tomas: object[] }[];
    };
    expect(enLaApp.fotos.find((f) => f.plantillaItemId === items.fachada)!.tomas).toMatchObject([
      { operacionId: fachada.id, diaId: dia1, aprobado: true },
    ]);

    // El último sí completa las obligatorias. Una foto de ayer no cuenta como de hoy.
    expect(errores(await enviar(lider, [enviarDia(dia2)]).expect(200))[0]).toContain(
      'evidencias obligatorias',
    );
    for (const momento of ['ANTES', 'DESPUES']) {
      await fotografiar(dia2, { plantillaItemId: items.valvula, momento });
    }
    const video = op('VIDEO', servicioId, dia2, haceMinutos(3), {
      plantillaItemId: items.video,
      tanqueId: null,
      verificado: true,
    });
    expect(errores(await enviar(lider, [video, enviarDia(dia2)]).expect(200))).toEqual([
      null,
      null,
    ]);
    await aprobar(dia2);
    expect(errores(await enviar(lider, [cerrar(dia2, 1)]).expect(200))).toEqual([null]);
    expect(await actas()).toMatchObject([{ servicioId, porAprobar: 0, avance: null }]);
    const historial = await prisma.historialServicio.findMany({
      where: { servicioId, comentario: { contains: 'dio el OK al informe' } },
      orderBy: { id: 'asc' },
      select: { comentario: true },
    });
    expect(historial.map((h) => /del día \d de \d/.exec(h.comentario ?? '')?.[0])).toEqual([
      'del día 1 de 2',
      'del día 2 de 2',
    ]);
  });

  it('REQ-159: lo atrasado y lo de los últimos 15 días siguen en el teléfono', async () => {
    const lider = await crearLider();
    const { dia1, dia2 } = await servicioDe(lider);
    const hoy = new Date(`${hoyEnLima()}T00:00:00.000Z`).getTime();
    const mover = (id: number, dias: number, datos: object = {}) =>
      prisma.servicioDia.update({
        where: { id },
        data: { fecha: new Date(hoy + dias * DIA_MS), ...datos },
      });
    const enElTelefono = async () => (await diasDe(lider)).map((d) => d.id);

    // Programado hace un mes y sin hacer: no se pierde de vista.
    await mover(dia1, -30);
    expect(await enElTelefono()).toEqual([dia1, dia2]);

    // Cerrado: queda 15 días, desde su fecha o desde que se cerró.
    await mover(dia1, -15, { estado: 'EJECUTADO', finReal: new Date(hoy - 15 * DIA_MS) });
    expect(await enElTelefono()).toEqual([dia1, dia2]);
    await mover(dia1, -16, { finReal: new Date(hoy - 16 * DIA_MS) });
    expect(await enElTelefono()).toEqual([dia2]);
    await mover(dia1, -16, { finReal: new Date(hoy - DIA_MS) });
    expect(await enElTelefono()).toEqual([dia1, dia2]);
  });

  it('REQ-159: el historial es de cada técnico, se busca y no lleva montos', async () => {
    const lider = await crearLider();
    const { dia1, dia2, codigoActa, instalacion, servicioId } = await servicioDe(lider);
    const historial = async (quien: Lider, consulta = '') => {
      const { body } = await http()
        .get(`/api/campo/historial${consulta}`)
        .set(quien.auth)
        .expect(200);
      return body as { total: number; dias: { id: number; fotos: number; informe: string }[] };
    };
    expect(await historial(lider)).toMatchObject({ total: 0, dias: [] });
    await enviar(lider, [operacion('INICIAR', servicioId, dia1, haceMinutos(10))]).expect(200);
    await conOk(lider, servicioId, dia1);

    // Dos meses atrás: ya no baja al teléfono, pero sigue en el historial.
    const hoy = new Date(`${hoyEnLima()}T00:00:00.000Z`).getTime();
    for (const [id, dias] of [
      [dia1, 61],
      [dia2, 60],
    ] as const) {
      const fecha = new Date(hoy - dias * DIA_MS);
      await prisma.servicioDia.update({
        where: { id },
        data: { fecha, estado: 'EJECUTADO', inicioReal: fecha, finReal: fecha },
      });
    }
    expect(await diasDe(lider)).toEqual([]);
    const todo = await historial(lider);
    expect(todo.dias.map((d) => d.id)).toEqual([dia2, dia1]);
    expect(todo.dias[1]).toMatchObject({
      numero: 1,
      total: 2,
      codigoActa,
      numeroInstalacion: instalacion,
      cliente: 'Cliente ficticio',
      informe: 'APROBADO',
      fotos: 1,
    });
    expect(todo.dias[0]).toMatchObject({ informe: null, fotos: 0 });
    expect(await historial(lider, '?porPagina=1&pagina=2')).toMatchObject({
      total: 2,
      dias: [{ id: dia1 }],
    });

    for (const [q, cuantos] of [
      [codigoActa.toLowerCase(), 2],
      [instalacion, 2],
      ['cliente ficticio', 2],
      ['mantenimiento', 2],
      ['no existe', 0],
    ] as const) {
      expect((await historial(lider, `?q=${encodeURIComponent(q)}`)).total, q).toBe(cuantos);
    }

    // El detalle tiene la misma forma que la descarga, sin montos del servicio.
    const detalle = await http().get(`/api/campo/historial/${dia1}`).set(lider.auth).expect(200);
    expect(detalle.body).toMatchObject({ id: dia1, estado: 'EJECUTADO', soyLider: true });
    expect(JSON.stringify(detalle.body)).not.toContain('costoUnitario');

    // A otro técnico no le aparece ni lo puede abrir; la oficina no usa estas rutas.
    const otro = await crearLider();
    expect((await historial(otro)).total).toBe(0);
    await http().get(`/api/campo/historial/${dia1}`).set(otro.auth).expect(404);
    await http().get('/api/campo/historial').set(coordinacion.auth).expect(403);
  });
});
