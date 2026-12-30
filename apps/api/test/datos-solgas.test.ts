/**
 * REQ-073: datos de referencia de Solgas por instalación (base B2B). Importación desde Excel
 * (plantilla, simulación, errores por fila, todo o nada, actualización con bitácora), roles y su
 * presencia en el detalle del servicio.
 */
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { COLUMNAS_DATOS_SOLGAS } from '../src/instalaciones/datos-solgas.service.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { asegurarBases, construirXlsx, crearApp, crearUsuarioConToken, unico } from './util.js';

type Fila = (string | number | null)[];
type Usuario = Awaited<ReturnType<typeof crearUsuarioConToken>>;

describe('Datos de Solgas por instalación (REQ-073)', { timeout: 60_000 }, () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let bases: Record<'CTN' | 'CTL' | 'CTS', number>;
  let coordinacion: Usuario;
  let analista: Usuario;

  beforeAll(async () => {
    ({ app, prisma } = await crearApp());
    bases = await asegurarBases(prisma);
    coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    analista = await crearUsuarioConToken(app, prisma, 'ANALISTA', [bases.CTL]);
  });

  afterAll(async () => {
    await app.close();
  });

  const http = () => request(app.getHttpServer());

  async function importar(filas: Fila[], simular?: boolean, usuario: Usuario = coordinacion) {
    const archivo = await construirXlsx(COLUMNAS_DATOS_SOLGAS, filas);
    return http()
      .post(
        `/api/instalaciones/datos-solgas/importar${simular === undefined ? '' : `?simular=${simular}`}`,
      )
      .set(usuario.auth)
      .attach('archivo', archivo, 'datos-solgas.xlsx');
  }

  /** Fila ficticia completa para una instalación. */
  const fila = (numero: string, cambios: Partial<Record<number, string | null>> = {}): Fila => {
    const base: Fila = [
      numero,
      'CONT-CLIENTE FICTICIO',
      'dc',
      '00000-400-2020',
      'AV. FICTICIA 123',
      'DISTRITO DEMO',
      'PROVINCIA DEMO',
      'DEPARTAMENTO DEMO',
      '-12.1200000,-77.0300000',
      'TQ-0001:1000; S/S:500',
    ];
    for (const [indice, valor] of Object.entries(cambios)) base[Number(indice)] = valor ?? null;
    return base;
  };

  it('la plantilla es un Excel con las columnas de la importación; solo la descargan los roles de administración', async () => {
    const res = await http()
      .get('/api/instalaciones/datos-solgas/plantilla')
      .set(coordinacion.auth)
      .expect(200);
    expect(res.headers['content-disposition']).toContain('plantilla-datos-solgas.xlsx');
    await http().get('/api/instalaciones/datos-solgas/plantilla').set(analista.auth).expect(403);
  });

  it('sin indicar «simular» solo valida; con simular=false carga y el detalle del servicio muestra los datos', async () => {
    const numero = unico('INS');
    const simulada = await importar([fila(numero)]);
    expect(simulada.status).toBe(201);
    expect(simulada.body).toMatchObject({ filas: 1, nuevas: 1, simulado: true, cargado: false });
    expect(await prisma.instalacionSolgas.count({ where: { numero } })).toBe(0);

    const cargada = await importar([fila(numero)], false);
    expect(cargada.body).toMatchObject({ nuevas: 1, actualizadas: 0, cargado: true, errores: [] });

    // Los datos se buscan por número: la instalación del maestro se crea después de la carga.
    const instalacion = await prisma.instalacion.create({
      data: { numero, razonSocial: 'Cliente Ficticio S.A.', baseId: bases.CTL },
    });
    const actividad = await prisma.actividadPrincipal.create({
      data: { codigo: unico('ACT').toUpperCase(), nombre: 'Mantenimiento demo' },
    });
    const servicio = await prisma.servicio.create({
      data: {
        instalacionId: instalacion.id,
        baseId: bases.CTL,
        actividadId: actividad.id,
        codigoActa: unico('ACTA').toUpperCase(),
        fechaAsignacion: new Date('2026-10-01T00:00:00.000Z'),
      },
    });
    const detalle = await http()
      .get(`/api/servicios/${servicio.id}`)
      .set(analista.auth)
      .expect(200);
    expect(detalle.body.instalacion.solgas).toMatchObject({
      nombreInstalacion: 'CONT-CLIENTE FICTICIO',
      canal: 'DC',
      fichaSap: '00000-400-2020',
      direccionOsinergmin: 'AV. FICTICIA 123',
      distritoOsinergmin: 'DISTRITO DEMO',
      provinciaOsinergmin: 'PROVINCIA DEMO',
      departamentoOsinergmin: 'DEPARTAMENTO DEMO',
      latitud: '-12.1200000',
      longitud: '-77.0300000',
      tanquesSap: [
        { serie: 'TQ-0001', capacidadGal: '1000' },
        { serie: null, capacidadGal: '500' },
      ],
    });

    // REQ-131: la ubicación registrada en la instalación manda; la de Solgas solo la completa.
    const ubicacion = async () => {
      const { body } = await http()
        .get(`/api/servicios/${servicio.id}`)
        .set(analista.auth)
        .expect(200);
      return [body.instalacion.latitud, body.instalacion.longitud].map(Number);
    };
    const registrar = (datos: { latitud: string; longitud: string | null }) =>
      prisma.instalacion.update({ where: { id: instalacion.id }, data: datos });
    expect(await ubicacion()).toEqual([-12.12, -77.03]);
    await registrar({ latitud: '-16.4', longitud: null });
    expect(await ubicacion()).toEqual([-12.12, -77.03]);
    await registrar({ latitud: '-16.4', longitud: '-71.5' });
    expect(await ubicacion()).toEqual([-16.4, -71.5]);
    await prisma.instalacionSolgas.update({
      where: { numero },
      data: { latitud: null, longitud: null },
    });
    expect(await ubicacion()).toEqual([-16.4, -71.5]);
  });

  it('una instalación sin datos de Solgas devuelve solgas = null en el detalle del servicio', async () => {
    const instalacion = await prisma.instalacion.create({
      data: { numero: unico('INS'), razonSocial: 'Cliente Ficticio S.A.', baseId: bases.CTL },
    });
    const actividad = await prisma.actividadPrincipal.create({
      data: { codigo: unico('ACT').toUpperCase(), nombre: 'Mantenimiento demo' },
    });
    const servicio = await prisma.servicio.create({
      data: {
        instalacionId: instalacion.id,
        baseId: bases.CTL,
        actividadId: actividad.id,
        codigoActa: unico('ACTA').toUpperCase(),
        fechaAsignacion: new Date('2026-10-01T00:00:00.000Z'),
      },
    });
    const detalle = await http()
      .get(`/api/servicios/${servicio.id}`)
      .set(coordinacion.auth)
      .expect(200);
    expect(detalle.body.instalacion.solgas).toBeNull();
  });

  it('volver a importar actualiza lo que cambió, deja la bitácora y no toca lo que sigue igual', async () => {
    const igual = unico('INS');
    const cambia = unico('INS');
    await importar([fila(igual), fila(cambia)], false).then((r) => expect(r.status).toBe(201));

    const segunda = await importar(
      [fila(igual), fila(cambia, { 3: '11111-400-2024', 8: null, 9: 'TQ-0009:250.5' })],
      false,
    );
    expect(segunda.body).toMatchObject({
      nuevas: 0,
      existentes: 2,
      actualizadas: 1,
      sinCambios: 1,
      cargado: true,
    });
    const registro = await prisma.instalacionSolgas.findUniqueOrThrow({
      where: { numero: cambia },
    });
    expect(registro.fichaSap).toBe('11111-400-2024');
    expect(registro.latitud).toBeNull();
    expect(registro.tanquesSap).toEqual([{ serie: 'TQ-0009', capacidadGal: '250.5' }]);

    const bitacora = await prisma.bitacora.findMany({
      where: { entidad: 'InstalacionSolgas', entidadId: { in: [igual, cambia] } },
    });
    expect(bitacora).toHaveLength(1);
    expect(bitacora[0]).toMatchObject({
      entidadId: cambia,
      accion: 'EDITAR',
      usuarioId: coordinacion.id,
    });
    expect((bitacora[0]!.antes as { fichaSap: string }).fichaSap).toBe('00000-400-2020');
  });

  it('con errores no carga nada: coordenadas o tanques mal escritos, número repetido o faltante', async () => {
    const buena = unico('INS');
    const repetida = unico('INS');
    const res = await importar(
      [
        fila(buena),
        fila(unico('INS'), { 8: 'norte, sur' }),
        fila(unico('INS'), { 9: 'TQ-1:mil' }),
        fila(repetida),
        fila(repetida),
        fila('', { 1: 'SIN NÚMERO' }),
      ],
      false,
    );
    expect(res.status).toBe(201);
    expect(res.body.cargado).toBe(false);
    expect(
      (res.body.errores as { fila: number; columna: string }[]).map((e) => [e.fila, e.columna]),
    ).toEqual([
      [3, 'Latitud y longitud'],
      [4, 'Tanques según SAP'],
      [6, 'Instalación'],
      [7, 'Instalación'],
    ]);
    expect(await prisma.instalacionSolgas.count({ where: { numero: buena } })).toBe(0);
  });

  it('solo Gerencia y Coordinación importan', async () => {
    const res = await importar([fila(unico('INS'))], false, analista);
    expect(res.status).toBe(403);
  });
});
