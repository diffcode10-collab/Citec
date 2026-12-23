import { INestApplication } from '@nestjs/common';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hoyEnPeru } from '../src/personal/habilitacion.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { asegurarBases, crearApp, crearUsuarioConToken, unico } from './util.js';

type Usuario = Awaited<ReturnType<typeof crearUsuarioConToken>>;

interface VehiculoRespuesta {
  id: number;
  placa: string;
  odometroKm: number;
  activo: boolean;
  soatVence: string | null;
  ultimoMantenimientoKm: number | null;
  ultimoMantenimientoFecha: string | null;
  frecuenciaMantenimientoKm: number | null;
  mantenimiento: { nivel: string; proximoKm: number | null; faltanKm: number | null };
  alertas: { tipo: string; nivel: string; mensaje: string }[];
  cuadrillas: { id: number }[];
  lecturas?: { km: number; kmAnterior: number; origen: string; servicio: { id: number } | null }[];
}

/** Placa ficticia única: tres letras y cuatro números. */
let serie = 0;
function placaFicticia(): string {
  serie += 1;
  const sufijo = String((Date.now() + serie) % 10_000).padStart(4, '0');
  const letras = String.fromCharCode(65 + (serie % 26), 65 + ((serie * 7) % 26), 88);
  return `${letras}-${sufijo}`;
}

const sumarDias = (dia: string, dias: number) =>
  new Date(Date.parse(`${dia}T00:00:00.000Z`) + dias * 86_400_000).toISOString().slice(0, 10);

describe('Vehículos (REQ-083)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let bases: Record<'CTN' | 'CTL' | 'CTS', number>;
  let coordinacion: Usuario;
  const hoy = hoyEnPeru();

  beforeAll(async () => {
    // Los adjuntos de la prueba van a un directorio temporal.
    process.env.UPLOADS_DIR = await mkdtemp(join(tmpdir(), 'citec-vehiculos-'));
    ({ app, prisma } = await crearApp());
    bases = await asegurarBases(prisma);
    for (const [clave, grupo, valor] of [
      ['VEHICULO_AVISO_KM_MANTENIMIENTO', 'vehiculos', '500'],
      ['VEHICULO_AVISO_DIAS_VENCIMIENTO', 'vehiculos', '30'],
      ['HORAS_VALORIZACION', 'plazos', '12'],
    ] as const) {
      await prisma.parametro.upsert({
        where: { clave },
        update: { valor },
        create: { clave, grupo, nombre: clave, tipo: 'NUMERO', valor },
      });
    }
    coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
  });

  afterAll(async () => {
    await app.close();
  });

  const http = () => request(app.getHttpServer());
  const post = (ruta: string, cuerpo: object, usuario: Usuario = coordinacion) =>
    http().post(`/api${ruta}`).set(usuario.auth).send(cuerpo);
  const get = (ruta: string, usuario: Usuario = coordinacion) =>
    http().get(`/api${ruta}`).set(usuario.auth);

  async function crearVehiculo(datos: Record<string, unknown> = {}) {
    const respuesta = await post('/vehiculos', {
      placa: placaFicticia(),
      marca: 'Marca ficticia',
      modelo: 'Modelo ficticio',
      anio: 2022,
      baseId: bases.CTL,
      ...datos,
    }).expect(201);
    return respuesta.body as VehiculoRespuesta;
  }

  it('registra un vehículo, valida la placa y no la repite', async () => {
    const placa = placaFicticia();
    const vehiculo = await crearVehiculo({
      placa: placa.toLowerCase(),
      soat: 'Póliza ficticia 001',
      soatVence: sumarDias(hoy, 200),
      revisionTecnicaVence: sumarDias(hoy, 200),
      odometroKm: 42_000,
      ultimoMantenimientoFecha: sumarDias(hoy, -30),
      ultimoMantenimientoKm: 40_000,
      frecuenciaMantenimientoKm: 5_000,
    });
    // La placa se guarda en mayúsculas; las fechas, como día.
    expect(vehiculo).toMatchObject({
      placa,
      odometroKm: 42_000,
      soatVence: sumarDias(hoy, 200),
      mantenimiento: { nivel: 'AL_DIA', proximoKm: 45_000, faltanKm: 3_000 },
      alertas: [],
    });

    await post('/vehiculos', {
      placa,
      marca: 'Otra',
      modelo: 'Otro',
      baseId: bases.CTL,
    }).expect(409);
    const invalida = await post('/vehiculos', {
      placa: 'AB-1',
      marca: 'Otra',
      modelo: 'Otro',
      baseId: bases.CTL,
    }).expect(400);
    expect(JSON.stringify(invalida.body)).toContain('6 o 7 letras');
    // El último mantenimiento no puede tener más kilómetros que el odómetro.
    await post('/vehiculos', {
      placa: placaFicticia(),
      marca: 'Otra',
      modelo: 'Otro',
      baseId: bases.CTL,
      odometroKm: 100,
      ultimoMantenimientoKm: 200,
    }).expect(400);

    const bitacora = await prisma.bitacora.findFirst({
      where: { entidad: 'Vehiculo', entidadId: String(vehiculo.id), accion: 'CREAR' },
    });
    expect(bitacora).not.toBeNull();
  });

  it('el odómetro no retrocede y cada lectura queda en el historial', async () => {
    const vehiculo = await crearVehiculo({ odometroKm: 10_000 });
    const menor = await post(`/vehiculos/${vehiculo.id}/odometro`, { km: 9_999 }).expect(400);
    expect(menor.body.message).toMatch(/no puede ser menor/);

    await post(`/vehiculos/${vehiculo.id}/odometro`, { km: 10_350, nota: 'Lectura ficticia' })
      .expect(201)
      .expect((res) => expect((res.body as VehiculoRespuesta).odometroKm).toBe(10_350));
    const detalle = (await get(`/vehiculos/${vehiculo.id}`).expect(200)).body as VehiculoRespuesta;
    expect(detalle.lecturas).toEqual([
      expect.objectContaining({ km: 10_350, kmAnterior: 10_000, origen: 'MANUAL' }),
    ]);
    // El odómetro no se cambia editando el vehículo.
    await http()
      .patch(`/api/vehiculos/${vehiculo.id}`)
      .set(coordinacion.auth)
      .send({ odometroKm: 5 })
      .expect(400);
  });

  it('alerta por kilómetros de mantenimiento y por vencimiento de SOAT y revisión técnica', async () => {
    const vehiculo = await crearVehiculo({
      odometroKm: 44_000,
      ultimoMantenimientoFecha: sumarDias(hoy, -90),
      ultimoMantenimientoKm: 40_000,
      frecuenciaMantenimientoKm: 5_000,
      soatVence: sumarDias(hoy, -3),
      revisionTecnicaVence: sumarDias(hoy, 10),
    });
    expect(vehiculo.alertas.map((a) => [a.tipo, a.nivel])).toEqual([
      ['SOAT', 'VENCIDO'],
      ['REVISION_TECNICA', 'PROXIMO'],
    ]);
    // Al acercarse al kilometraje (faltan 300 km de un aviso de 500) también avisa.
    const conKm = (await post(`/vehiculos/${vehiculo.id}/odometro`, { km: 44_700 }).expect(201))
      .body as VehiculoRespuesta;
    expect(conKm.alertas[0]).toMatchObject({
      tipo: 'MANTENIMIENTO',
      nivel: 'PROXIMO',
      mensaje: 'Mantenimiento en 300 km',
    });
    const conAlerta = (await get(`/vehiculos?conAlerta=true&baseId=${bases.CTL}`).expect(200))
      .body as VehiculoRespuesta[];
    expect(conAlerta.some((v) => v.id === vehiculo.id)).toBe(true);
    expect(conAlerta.every((v) => v.alertas.length > 0)).toBe(true);

    // El umbral de kilómetros es configurable: con 100 km de aviso ya no alerta.
    await prisma.parametro.update({
      where: { clave: 'VEHICULO_AVISO_KM_MANTENIMIENTO' },
      data: { valor: '100' },
    });
    const sinAviso = (await get(`/vehiculos/${vehiculo.id}`).expect(200)).body as VehiculoRespuesta;
    expect(sinAviso.alertas.some((a) => a.tipo === 'MANTENIMIENTO')).toBe(false);
    await prisma.parametro.update({
      where: { clave: 'VEHICULO_AVISO_KM_MANTENIMIENTO' },
      data: { valor: '500' },
    });

    // Registrar el mantenimiento reinicia la cuenta.
    const mantenido = (
      await post(`/vehiculos/${vehiculo.id}/mantenimiento`, {
        fecha: hoy,
        km: 45_100,
        frecuenciaKm: 6_000,
      }).expect(201)
    ).body as VehiculoRespuesta;
    expect(mantenido).toMatchObject({
      odometroKm: 45_100,
      ultimoMantenimientoKm: 45_100,
      ultimoMantenimientoFecha: hoy,
      frecuenciaMantenimientoKm: 6_000,
      mantenimiento: { nivel: 'AL_DIA', proximoKm: 51_100 },
    });
    expect(mantenido.lecturas![0]).toMatchObject({ km: 45_100, origen: 'MANTENIMIENTO' });
    // Un mantenimiento con menos kilómetros que el anterior o con fecha futura no se acepta.
    await post(`/vehiculos/${vehiculo.id}/mantenimiento`, { fecha: hoy, km: 45_000 }).expect(400);
    await post(`/vehiculos/${vehiculo.id}/mantenimiento`, {
      fecha: sumarDias(hoy, 1),
      km: 45_200,
    }).expect(400);
  });

  it('la cuadrilla lleva un vehículo de su base; al inactivarlo queda sin vehículo', async () => {
    const vehiculo = await crearVehiculo();
    const ajeno = await crearVehiculo({ baseId: bases.CTN });
    const cuadrilla = await post('/cuadrillas', {
      codigo: unico('CU'),
      baseId: bases.CTL,
      vehiculoId: vehiculo.id,
    }).expect(201);
    expect(cuadrilla.body.vehiculo).toMatchObject({ id: vehiculo.id, placa: vehiculo.placa });
    await http()
      .patch(`/api/cuadrillas/${cuadrilla.body.id}`)
      .set(coordinacion.auth)
      .send({ vehiculoId: ajeno.id })
      .expect(409);

    await post(`/vehiculos/${vehiculo.id}/inactivar`, {}).expect(400);
    const inactivo = (
      await post(`/vehiculos/${vehiculo.id}/inactivar`, { motivo: 'Vendido (ficticio)' }).expect(
        201,
      )
    ).body as VehiculoRespuesta;
    expect(inactivo).toMatchObject({ activo: false, cuadrillas: [] });
    const sinVehiculo = await get(`/cuadrillas/${cuadrilla.body.id}`).expect(200);
    expect(sinVehiculo.body.vehiculoId).toBeNull();
    // Inactivo, no admite lecturas.
    await post(`/vehiculos/${vehiculo.id}/odometro`, { km: 10 }).expect(409);
  });

  it('al culminar un servicio se registra el odómetro del vehículo de la cuadrilla', async () => {
    const vehiculo = await crearVehiculo({ odometroKm: 20_000 });
    const crearServicio = async (vehiculoId: number | null) => {
      const instalacion = await prisma.instalacion.create({
        data: { numero: unico('INS'), razonSocial: 'Cliente ficticio', baseId: bases.CTL },
      });
      const actividad = await prisma.actividadPrincipal.create({
        data: { codigo: unico('ACT').toUpperCase(), nombre: 'Actividad ficticia' },
      });
      const cuadrilla = await prisma.cuadrilla.create({
        data: { codigo: unico('CU'), baseId: bases.CTL, vehiculoId },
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
          diasRequeridos: 1,
          dias: {
            create: {
              numero: 1,
              fecha: new Date('2026-11-20T00:00:00.000Z'),
              horaInicio: '08:00',
              horaFin: '12:00',
              horasEstimadas: 4,
              cuadrillaId: cuadrilla.id,
            },
          },
          versiones: {
            create: {
              numero: 1,
              estado: 'PRELIMINAR',
              tipoCambio: 3.8,
              fechaTipoCambio: new Date('2026-01-01T00:00:00.000Z'),
              factorRentabilidad: 1.3,
              cerradoEn: new Date(),
            },
          },
        },
      });
      return servicio.id;
    };

    const servicioId = await crearServicio(vehiculo.id);
    // La pantalla pregunta qué vehículo lleva el servicio para pedir su odómetro.
    const delServicio = await get(`/servicios/${servicioId}/vehiculo`).expect(200);
    expect(delServicio.body.vehiculo).toMatchObject({ id: vehiculo.id, odometroKm: 20_000 });
    // Un odómetro menor que el anterior no deja culminar: el servicio sigue abierto.
    await post(`/servicios/${servicioId}/culminar`, { odometroKm: 19_000 }).expect(400);
    expect((await prisma.servicio.findUniqueOrThrow({ where: { id: servicioId } })).estado).toBe(
      'PROGRAMADO',
    );
    await post(`/servicios/${servicioId}/culminar`, { odometroKm: 20_180 }).expect(201);
    const detalle = (await get(`/vehiculos/${vehiculo.id}`).expect(200)).body as VehiculoRespuesta;
    expect(detalle.odometroKm).toBe(20_180);
    expect(detalle.lecturas![0]).toMatchObject({
      km: 20_180,
      kmAnterior: 20_000,
      origen: 'SERVICIO',
      servicio: { id: servicioId },
    });

    // Sin vehículo en la cuadrilla, el odómetro no se puede registrar; sin odómetro, culmina.
    const sinVehiculo = await crearServicio(null);
    expect((await get(`/servicios/${sinVehiculo}/vehiculo`).expect(200)).body.vehiculo).toBeNull();
    const rechazo = await post(`/servicios/${sinVehiculo}/culminar`, { odometroKm: 5 }).expect(400);
    expect(rechazo.body.message).toMatch(/no tiene un vehículo asignado/);
    await post(`/servicios/${sinVehiculo}/culminar`, {}).expect(201);
  });

  it('REQ-092: adjunta el SOAT y la revisión técnica como archivos; reemplazar anula el anterior', async () => {
    const PDF = Buffer.from('%PDF-1.4\n% documento ficticio de prueba\n%%EOF\n');
    const vehiculo = await crearVehiculo();
    const subir = (tipo: string, nombre: string, usuario: Usuario = coordinacion) =>
      http()
        .post(`/api/vehiculos/${vehiculo.id}/documentos/${tipo}`)
        .set(usuario.auth)
        .attach('archivo', PDF, { filename: nombre, contentType: 'application/pdf' });

    // Sin archivo adjunto todavía: no hay nada que descargar.
    await get(`/vehiculos/${vehiculo.id}/documentos/soat`).expect(404);
    await subir('licencia', 'otro.pdf').expect(400);

    const conSoat = (await subir('soat', 'SOAT ficticio.pdf').expect(201)).body as {
      soatArchivo: { id: number; nombreOriginal: string } | null;
      revisionTecnicaArchivo: { id: number } | null;
    };
    expect(conSoat.soatArchivo?.nombreOriginal).toBe('SOAT ficticio.pdf');
    expect(conSoat.revisionTecnicaArchivo).toBeNull();
    const descarga = await get(`/vehiculos/${vehiculo.id}/documentos/soat`).expect(200);
    expect(descarga.headers['content-type']).toContain('application/pdf');
    expect(descarga.headers['content-disposition']).toContain('attachment;');

    // Reemplazar: el anterior queda anulado, no borrado.
    const reemplazo = (await subir('soat', 'SOAT nuevo.pdf').expect(201)).body as typeof conSoat;
    expect(reemplazo.soatArchivo?.nombreOriginal).toBe('SOAT nuevo.pdf');
    const anterior = await prisma.archivo.findUniqueOrThrow({
      where: { id: conSoat.soatArchivo!.id },
    });
    expect(anterior.anuladoEn).not.toBeNull();

    await subir('revision-tecnica', 'Revision ficticia.pdf').expect(201);
    await get(`/vehiculos/${vehiculo.id}/documentos/revision-tecnica`).expect(200);

    // Otra base no lo ve ni lo cambia; un tipo de archivo no permitido se rechaza.
    const analista = await crearUsuarioConToken(app, prisma, 'ANALISTA', [bases.CTS]);
    await get(`/vehiculos/${vehiculo.id}/documentos/soat`, analista).expect(404);
    await subir('soat', 'ajeno.pdf', analista).expect(403);
    await http()
      .post(`/api/vehiculos/${vehiculo.id}/documentos/soat`)
      .set(coordinacion.auth)
      .attach('archivo', Buffer.from('texto'), { filename: 'nota.txt', contentType: 'text/plain' })
      .expect(400);
  });

  it('un analista solo ve y opera los vehículos de su base; el SOMA no los modifica', async () => {
    const analista = await crearUsuarioConToken(app, prisma, 'ANALISTA', [bases.CTS]);
    const soma = await crearUsuarioConToken(app, prisma, 'SOMA');
    const deLima = await crearVehiculo();
    const lista = (await get('/vehiculos', analista).expect(200)).body as VehiculoRespuesta[];
    expect(lista.some((v) => v.id === deLima.id)).toBe(false);
    await get(`/vehiculos/${deLima.id}`, analista).expect(404);
    await post(`/vehiculos/${deLima.id}/odometro`, { km: 50 }, analista).expect(403);
    await post(`/vehiculos/${deLima.id}/odometro`, { km: 50 }, soma).expect(403);
  });
});
