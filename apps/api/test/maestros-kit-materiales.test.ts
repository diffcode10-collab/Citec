/**
 * REQ-063: kit de materiales por actividad principal y rango de capacidad.
 * Maestro (alta, edición, rangos que no se cruzan, inactivación con motivo y bitácora, roles),
 * importación desde Excel (plantilla, simulación, errores por fila, todo o nada), propuesta en
 * A. Suministros de la ficha (aceptar o descartar; lo no facturable entra como costo) y suma de
 * los kits en el requerimiento de materiales.
 */
import { INestApplication } from '@nestjs/common';
import ExcelJS from 'exceljs';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { COLUMNAS_KIT_MATERIALES } from '../src/actividades/kit-materiales.service.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { asegurarBases, construirXlsx, crearApp, crearUsuarioConToken, unico } from './util.js';

type Fila = (string | number | null)[];
type Usuario = Awaited<ReturnType<typeof crearUsuarioConToken>>;

interface LineaRespuesta {
  seccion: string;
  origen: string;
  materialId: number | null;
  descripcion: string;
  cantidad: string;
  costoUnitario: string;
  precioUnitario: string;
  cobrable: boolean;
  costoUsd: string;
  ingresoUsd: string;
}

interface SugerenciaRespuesta {
  id: number;
  materialId: number;
  cantidadPropuesta: string;
  facturable: boolean;
  aceptada: boolean | null;
  sinPrecio: boolean;
  material: { codigo: string };
}

/** Lee la respuesta completa como Buffer (supertest no lo hace con tipos binarios). */
function binario(res: request.Response, listo: (error: Error | null, cuerpo: Buffer) => void) {
  const flujo = res as unknown as NodeJS.ReadableStream;
  const partes: Buffer[] = [];
  flujo.on('data', (parte: Buffer) => partes.push(parte));
  flujo.on('end', () => listo(null, Buffer.concat(partes)));
}

const DESDE_2020 = new Date('2020-01-01T00:00:00.000Z');

describe('Kit de materiales por actividad y capacidad (REQ-063)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let bases: Record<'CTN' | 'CTL' | 'CTS', number>;
  let coordinacion: Usuario;

  beforeAll(async () => {
    ({ app, prisma } = await crearApp());
    bases = await asegurarBases(prisma);
    coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    // Parámetros de cálculo (en la BD de pruebas no corre el seed).
    for (const [clave, grupo, nombre, tipo, valor] of [
      ['FACTOR_RENTABILIDAD', 'calculo', 'Factor', 'NUMERO', '1.3'],
      ['IGV', 'calculo', 'IGV', 'PORCENTAJE', '18'],
      ['FORMATO_COTIZACION', 'cotizacion', 'Formato', 'TEXTO', 'CTC-{BASE}-{AAAA}-{NNN}'],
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
  });

  afterAll(async () => {
    await app.close();
  });

  // ───────────── Datos ficticios ─────────────

  async function crearActividad(activo = true) {
    return prisma.actividadPrincipal.create({
      data: { codigo: unico('KIT').toUpperCase(), nombre: 'Actividad ficticia', activo },
    });
  }

  /** Material ficticio; con `costo` le registra un precio vigente desde 2020 (en USD). */
  async function crearMaterial(
    opciones: { facturable?: boolean; activo?: boolean; costo?: number; unidad?: string } = {},
  ) {
    return prisma.material.create({
      data: {
        codigo: unico('MK').toUpperCase(),
        descripcion: 'Material ficticio',
        unidad: opciones.unidad ?? 'UND',
        facturable: opciones.facturable ?? true,
        activo: opciones.activo ?? true,
        ...(opciones.costo !== undefined && {
          precios: {
            create: { costo: opciones.costo, moneda: 'USD', vigenteDesde: DESDE_2020 },
          },
        }),
      },
    });
  }

  /** Servicio ficticio con tanques en su instalación (capacidades en galones). */
  async function crearServicio(
    actividadId: number,
    capacidades: number[],
    opciones: { programadoEl?: string; conTanqueDelServicio?: boolean } = {},
  ) {
    const instalacion = await prisma.instalacion.create({
      data: { numero: unico('INS'), razonSocial: unico('Cliente ficticio'), baseId: bases.CTL },
    });
    const tanques = [];
    for (const capacidadGal of capacidades) {
      tanques.push(
        await prisma.tanque.create({
          data: { instalacionId: instalacion.id, serie: unico('TQ'), capacidadGal },
        }),
      );
    }
    const fecha = opciones.programadoEl
      ? new Date(`${opciones.programadoEl}T00:00:00.000Z`)
      : undefined;
    return prisma.servicio.create({
      data: {
        instalacionId: instalacion.id,
        baseId: bases.CTL,
        actividadId,
        tanqueId: opciones.conTanqueDelServicio ? tanques[0]!.id : null,
        codigoActa: unico('ACTA').toUpperCase(),
        fechaAsignacion: new Date('2026-11-01T00:00:00.000Z'),
        fechaLimite: new Date('2031-12-31T00:00:00.000Z'),
        ...(fecha && {
          estado: 'PROGRAMADO',
          fechaProgramada: fecha,
          diasRequeridos: 1,
          dias: {
            create: {
              numero: 1,
              fecha,
              horaInicio: '08:00',
              horaFin: '12:00',
              horasEstimadas: 4,
              estado: 'PROGRAMADO',
            },
          },
        }),
      },
    });
  }

  function agregarAlKit(
    actividadId: number,
    cuerpo: Record<string, unknown>,
    quien = coordinacion,
  ) {
    return request(app.getHttpServer())
      .post(`/api/actividades/${actividadId}/kit-materiales`)
      .set(quien.auth)
      .send(cuerpo);
  }

  async function importar(filas: Fila[], simular: boolean, nombre = 'kit.xlsx') {
    const archivo = await construirXlsx(COLUMNAS_KIT_MATERIALES, filas);
    return request(app.getHttpServer())
      .post(`/api/actividades/kit-materiales/importar?simular=${simular}`)
      .set(coordinacion.auth)
      .attach('archivo', archivo, nombre)
      .expect(201);
  }

  // ───────────── Maestro ─────────────

  it('agrega materiales al kit por rango, sin rangos que se crucen, y lo lista por capacidad', async () => {
    const actividad = await crearActividad();
    const pintura = await crearMaterial({ facturable: true, unidad: 'GLN' });
    const empaque = await crearMaterial({ facturable: false });

    // «Facturable» se toma del material si no se indica; la cantidad admite decimales.
    const chica = await agregarAlKit(actividad.id, {
      materialId: pintura.id,
      capacidadMinGal: 0,
      capacidadMaxGal: '500',
      cantidadPorTanque: '0.25',
      facturable: false,
    }).expect(201);
    expect(chica.body).toMatchObject({
      materialId: pintura.id,
      capacidadMinGal: '0',
      capacidadMaxGal: '500',
      cantidadPorTanque: '0.25',
      facturable: false,
      activo: true,
      material: { codigo: pintura.codigo, unidad: 'GLN' },
    });
    const empaqueKit = await agregarAlKit(actividad.id, {
      materialId: empaque.id,
      cantidadPorTanque: 2,
    }).expect(201);
    expect(empaqueKit.body).toMatchObject({
      capacidadMinGal: null,
      capacidadMaxGal: null,
      facturable: false,
    });

    // Mismo material con un rango que se cruza: 409. Contiguo (501 en adelante): se acepta.
    const cruce = await agregarAlKit(actividad.id, {
      materialId: pintura.id,
      capacidadMinGal: 500,
      cantidadPorTanque: 1,
    }).expect(409);
    expect(cruce.body.message).toContain('0–500 gal');
    const grande = await agregarAlKit(actividad.id, {
      materialId: pintura.id,
      capacidadMinGal: 501,
      cantidadPorTanque: 0.5,
    }).expect(201);

    // Validaciones: cantidad 0, rango invertido, material inexistente.
    await agregarAlKit(actividad.id, { materialId: empaque.id, cantidadPorTanque: 0 }).expect(400);
    await agregarAlKit(actividad.id, {
      materialId: pintura.id,
      capacidadMinGal: 900,
      capacidadMaxGal: 100,
      cantidadPorTanque: 1,
    }).expect(400);
    await agregarAlKit(actividad.id, { materialId: 999_999_999, cantidadPorTanque: 1 }).expect(400);

    // Lista completa y filtrada por capacidad (solo lo que aplica a 1000 gal).
    const lista = await request(app.getHttpServer())
      .get(`/api/actividades/${actividad.id}/kit-materiales`)
      .set(coordinacion.auth)
      .expect(200);
    expect(lista.body).toHaveLength(3);
    const para1000 = await request(app.getHttpServer())
      .get(`/api/actividades/${actividad.id}/kit-materiales?capacidadGal=1000`)
      .set(coordinacion.auth)
      .expect(200);
    expect(para1000.body.map((k: { id: number }) => k.id).sort()).toEqual(
      [grande.body.id, empaqueKit.body.id].sort(),
    );

    // La lista de actividades cuenta las filas activas del kit.
    const actividades = await request(app.getHttpServer())
      .get('/api/actividades')
      .set(coordinacion.auth)
      .expect(200);
    expect(actividades.body.find((a: { id: number }) => a.id === actividad.id).materialesKit).toBe(
      3,
    );

    // Edición: el rango tampoco puede cruzarse; la cantidad y «facturable» cambian.
    await request(app.getHttpServer())
      .patch(`/api/actividades/kit-materiales/${grande.body.id}`)
      .set(coordinacion.auth)
      .send({ capacidadMinGal: 400 })
      .expect(409);
    const editada = await request(app.getHttpServer())
      .patch(`/api/actividades/kit-materiales/${grande.body.id}`)
      .set(coordinacion.auth)
      .send({ cantidadPorTanque: '0.75', facturable: true })
      .expect(200);
    expect(editada.body).toMatchObject({ cantidadPorTanque: '0.75', facturable: true });
    // El material no se cambia (estricto).
    await request(app.getHttpServer())
      .patch(`/api/actividades/kit-materiales/${grande.body.id}`)
      .set(coordinacion.auth)
      .send({ materialId: empaque.id })
      .expect(400);
    const bitacora = await prisma.bitacora.findMany({
      where: { entidad: 'KitMaterial', entidadId: String(grande.body.id) },
      orderBy: { id: 'asc' },
    });
    expect(bitacora.map((b) => b.accion)).toEqual(['CREAR', 'EDITAR']);
    expect(bitacora[1]!.antes).toMatchObject({ cantidadPorTanque: '0.5', facturable: true });
  });

  it('nada se borra: un material del kit se inactiva con motivo y queda en la bitácora', async () => {
    const actividad = await crearActividad();
    const material = await crearMaterial();
    const fila = await agregarAlKit(actividad.id, {
      materialId: material.id,
      capacidadMaxGal: 120,
      cantidadPorTanque: 1,
    }).expect(201);
    const kitId = fila.body.id as number;

    // Sin motivo no se inactiva.
    await request(app.getHttpServer())
      .post(`/api/actividades/kit-materiales/${kitId}/inactivar`)
      .set(coordinacion.auth)
      .send({})
      .expect(400);
    const inactiva = await request(app.getHttpServer())
      .post(`/api/actividades/kit-materiales/${kitId}/inactivar`)
      .set(coordinacion.auth)
      .send({ motivo: 'Ya no se usa en campo' })
      .expect(201);
    expect(inactiva.body.activo).toBe(false);
    expect(await prisma.kitMaterial.count({ where: { id: kitId } })).toBe(1);
    const registro = await prisma.bitacora.findFirstOrThrow({
      where: { entidad: 'KitMaterial', entidadId: String(kitId), accion: 'INACTIVAR' },
    });
    expect(registro).toMatchObject({ motivo: 'Ya no se usa en campo', usuarioId: coordinacion.id });

    // Inactiva, ya no cuenta para los cruces: se puede agregar otro rango que se cruza.
    const otra = await agregarAlKit(actividad.id, {
      materialId: material.id,
      capacidadMaxGal: 250,
      cantidadPorTanque: 2,
    }).expect(201);
    // Y entonces la anterior no se puede reactivar.
    await request(app.getHttpServer())
      .post(`/api/actividades/kit-materiales/${kitId}/activar`)
      .set(coordinacion.auth)
      .send({ motivo: 'Se vuelve a usar' })
      .expect(409);
    await request(app.getHttpServer())
      .post(`/api/actividades/kit-materiales/${otra.body.id}/inactivar`)
      .set(coordinacion.auth)
      .send({ motivo: 'Rango equivocado' })
      .expect(201);
    const activa = await request(app.getHttpServer())
      .post(`/api/actividades/kit-materiales/${kitId}/activar`)
      .set(coordinacion.auth)
      .send({ motivo: 'Se vuelve a usar' })
      .expect(201);
    expect(activa.body.activo).toBe(true);

    const soloActivas = await request(app.getHttpServer())
      .get(`/api/actividades/${actividad.id}/kit-materiales?activo=true`)
      .set(coordinacion.auth)
      .expect(200);
    expect(soloActivas.body.map((k: { id: number }) => k.id)).toEqual([kitId]);
  });

  it('solo Gerencia y Coordinación editan el kit; el SOMA no lo ve', async () => {
    const actividad = await crearActividad();
    const material = await crearMaterial();
    const analista = await crearUsuarioConToken(app, prisma, 'ANALISTA', [bases.CTL]);
    const soma = await crearUsuarioConToken(app, prisma, 'SOMA', [bases.CTL]);

    await agregarAlKit(
      actividad.id,
      { materialId: material.id, cantidadPorTanque: 1 },
      analista,
    ).expect(403);
    const fila = await agregarAlKit(actividad.id, {
      materialId: material.id,
      cantidadPorTanque: 1,
    }).expect(201);
    await request(app.getHttpServer())
      .patch(`/api/actividades/kit-materiales/${fila.body.id}`)
      .set(analista.auth)
      .send({ cantidadPorTanque: 2 })
      .expect(403);
    await request(app.getHttpServer())
      .post(`/api/actividades/kit-materiales/${fila.body.id}/inactivar`)
      .set(analista.auth)
      .send({ motivo: 'Prueba' })
      .expect(403);
    // El analista lo consulta; el SOMA no ve materiales (REQ-056).
    await request(app.getHttpServer())
      .get(`/api/actividades/${actividad.id}/kit-materiales`)
      .set(analista.auth)
      .expect(200);
    await request(app.getHttpServer())
      .get(`/api/actividades/${actividad.id}/kit-materiales`)
      .set(soma.auth)
      .expect(403);
    await request(app.getHttpServer())
      .get('/api/actividades/kit-materiales/plantilla')
      .set(analista.auth)
      .expect(403);
    await request(app.getHttpServer())
      .post('/api/actividades/kit-materiales/importar?simular=true')
      .set(analista.auth)
      .attach('archivo', await construirXlsx(COLUMNAS_KIT_MATERIALES, []), 'x.xlsx')
      .expect(403);
  });

  // ───────────── Importación desde Excel ─────────────

  it('descarga la plantilla con las columnas y una fila de ejemplo', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/actividades/kit-materiales/plantilla')
      .set(coordinacion.auth)
      .buffer(true)
      .parse(binario)
      .expect(200);
    expect(res.headers['content-type']).toContain('spreadsheetml');
    expect(res.headers['content-disposition']).toContain('plantilla-kit-materiales.xlsx');
    const libro = new ExcelJS.Workbook();
    await libro.xlsx.load(res.body as unknown as ExcelJS.Buffer);
    const hoja = libro.worksheets[0]!;
    expect((hoja.getRow(1).values as unknown[]).slice(1)).toEqual([...COLUMNAS_KIT_MATERIALES]);
    expect(hoja.getRow(2).getCell(4).value).toBe('MAT-001');
  });

  it('importa: simula sin grabar, crea, actualiza e inactiva con bitácora', async () => {
    const actividad = await crearActividad();
    const [m1, m2, m3] = [await crearMaterial(), await crearMaterial(), await crearMaterial()];
    const filas: Fila[] = [
      [actividad.codigo, 0, 120, m1.codigo, 0.25, 'No', 'Sí', ''],
      [actividad.codigo, 121, 250, m1.codigo, 0.5, 'No', '', ''],
      [actividad.codigo.toLowerCase(), '', '', m2.codigo.toLowerCase(), 2, 'Sí', 'Sí', ''],
      [actividad.codigo, 1001, '', m3.codigo, 1, 'Sí', 'Sí', ''],
    ];

    // Sin `?simular=` solo se simula.
    const simulacion = await request(app.getHttpServer())
      .post('/api/actividades/kit-materiales/importar')
      .set(coordinacion.auth)
      .attach('archivo', await construirXlsx(COLUMNAS_KIT_MATERIALES, filas), 'kit.xlsx')
      .expect(201);
    expect(simulacion.body).toEqual({
      filas: 4,
      nuevas: 4,
      existentes: 0,
      actualizadas: 0,
      sinCambios: 0,
      inactivadas: 0,
      errores: [],
      simulado: true,
      cargado: false,
    });
    expect(await prisma.kitMaterial.count({ where: { actividadId: actividad.id } })).toBe(0);

    const carga = await importar(filas, false, 'kit-inicial.xlsx');
    expect(carga.body).toMatchObject({ nuevas: 4, cargado: true, errores: [] });
    const creadas = await prisma.kitMaterial.findMany({
      where: { actividadId: actividad.id },
      orderBy: { id: 'asc' },
    });
    expect(
      creadas.map((k) => [
        k.materialId,
        k.capacidadMinGal?.toString() ?? null,
        k.capacidadMaxGal?.toString() ?? null,
        k.cantidadPorTanque.toString(),
        k.facturable,
      ]),
    ).toEqual([
      [m1.id, '0', '120', '0.25', false],
      [m1.id, '121', '250', '0.5', false],
      [m2.id, null, null, '2', true],
      [m3.id, '1001', null, '1', true],
    ]);
    const altas = await prisma.bitacora.findMany({
      where: {
        entidad: 'KitMaterial',
        entidadId: { in: creadas.map((k) => String(k.id)) },
        accion: 'CREAR',
      },
    });
    expect(altas).toHaveLength(4);
    expect(altas[0]!.motivo).toBe('Importación desde Excel: kit-inicial.xlsx');

    // Segunda carga: cambia la cantidad de una fila, otra queda igual («120.00» = 120), se
    // inactiva otra con motivo y entra un rango nuevo contiguo.
    const segunda: Fila[] = [
      [actividad.codigo, '0.00', '120.00', m1.codigo, 0.25, 'No', 'Sí', ''],
      [actividad.codigo, 121, 250, m1.codigo, 0.75, 'Sí', 'Sí', ''],
      [actividad.codigo, '', '', m2.codigo, '', '', 'No', 'Ya no se usa en campo'],
      [actividad.codigo, 251, 1000, m3.codigo, 1, 'Sí', 'Sí', ''],
    ];
    const previa = await importar(segunda, true);
    expect(previa.body).toMatchObject({
      nuevas: 1,
      existentes: 3,
      actualizadas: 1,
      sinCambios: 1,
      inactivadas: 1,
      errores: [],
    });
    const cambios = await importar(segunda, false, 'depuracion.xlsx');
    expect(cambios.body).toMatchObject({
      nuevas: 1,
      actualizadas: 1,
      inactivadas: 1,
      cargado: true,
    });
    const editada = await prisma.kitMaterial.findUniqueOrThrow({ where: { id: creadas[1]!.id } });
    expect(editada.cantidadPorTanque.toString()).toBe('0.75');
    expect(editada.facturable).toBe(true);
    const inactivada = await prisma.kitMaterial.findUniqueOrThrow({
      where: { id: creadas[2]!.id },
    });
    expect(inactivada.activo).toBe(false);
    const baja = await prisma.bitacora.findFirstOrThrow({
      where: { entidad: 'KitMaterial', entidadId: String(creadas[2]!.id), accion: 'INACTIVAR' },
    });
    expect(baja.motivo).toBe('Ya no se usa en campo · Importación desde Excel: depuracion.xlsx');

    // Volver a inactivar lo ya inactivo no cambia nada.
    const repetida = await importar([segunda[2]!], true);
    expect(repetida.body).toMatchObject({ sinCambios: 1, inactivadas: 0, errores: [] });
  });

  it('informa los errores por fila y no graba nada (todo o nada)', async () => {
    const actividad = await crearActividad();
    const inactiva = await crearActividad(false);
    const [m1, m2] = [await crearMaterial(), await crearMaterial()];
    const materialInactivo = await crearMaterial({ activo: false });
    await prisma.kitMaterial.create({
      data: {
        actividadId: actividad.id,
        materialId: m2.id,
        capacidadMinGal: 0,
        capacidadMaxGal: 500,
        cantidadPorTanque: 1,
      },
    });

    const filas: Fila[] = [
      /* 2 */ [actividad.codigo, 0, 120, m1.codigo, 1, 'Sí', 'Sí', ''], // válida
      /* 3 */ ['NO-EXISTE', '', '', m1.codigo, 1, 'Sí', '', ''],
      /* 4 */ [actividad.codigo, '', '', 'MAT-NO-EXISTE', 1, 'Sí', '', ''],
      /* 5 */ [inactiva.codigo, '', '', m1.codigo, 1, 'Sí', '', ''],
      /* 6 */ [actividad.codigo, '', '', materialInactivo.codigo, 1, 'Sí', '', ''],
      /* 7 */ [actividad.codigo, 300, 100, m1.codigo, 1, 'Sí', '', ''],
      /* 8 */ [actividad.codigo, 500, 600, m1.codigo, 0, 'Sí', '', ''],
      /* 9 */ [actividad.codigo, 700, 800, m1.codigo, 1, 'Quizás', '', ''],
      /* 10 */ [actividad.codigo, 0, 120, m1.codigo, 2, 'No', '', ''], // repetida de la 2
      /* 11 */ [actividad.codigo, 100, 200, m1.codigo, 1, 'Sí', '', ''], // se cruza con la 2
      /* 12 */ [actividad.codigo, 400, 900, m2.codigo, 1, 'Sí', '', ''], // se cruza con 0–500
      /* 13 */ [actividad.codigo, 1, 2, m1.codigo, '', '', 'No', 'Error'], // no existe ese rango
      /* 14 */ [actividad.codigo, 0, 500, m2.codigo, '', '', 'No', 'ab'], // motivo corto
      /* 15 */ [actividad.codigo, 0, 500, m2.codigo, '', '', 'No', ''], // sin motivo
    ];
    const res = await importar(filas, false);
    expect(res.body.cargado).toBe(false);
    const errores = res.body.errores as { fila: number; columna: string; mensaje: string }[];
    const de = (fila: number) => errores.filter((e) => e.fila === fila);
    expect(de(2)).toEqual([]);
    expect(de(3)[0]).toMatchObject({
      columna: 'Actividad',
      mensaje: expect.stringContaining('No existe'),
    });
    expect(de(4)[0]).toMatchObject({
      columna: 'Material',
      mensaje: expect.stringContaining('No existe'),
    });
    expect(de(5)[0]!.mensaje).toContain('está inactiva');
    expect(de(6)[0]!.mensaje).toContain('está inactivo');
    expect(de(7)[0]).toMatchObject({ columna: 'Capacidad máx (gal)' });
    expect(de(8)[0]).toMatchObject({ columna: 'Cantidad por tanque' });
    expect(de(9)[0]).toMatchObject({ columna: 'Facturable', mensaje: 'Debe ser Sí o No' });
    expect(de(10)[0]!.mensaje).toContain('Fila repetida');
    expect(de(11)[0]).toMatchObject({
      columna: 'Capacidad mín (gal)',
      mensaje: expect.stringContaining('fila 2'),
    });
    expect(de(12)[0]!.mensaje).toContain('0–500 gal');
    expect(de(13)[0]).toMatchObject({ columna: 'Activo' });
    expect(de(14)[0]).toMatchObject({ columna: 'Motivo' });
    expect(de(15)[0]).toMatchObject({ columna: 'Motivo', mensaje: 'Dato obligatorio' });

    // Nada se grabó: ni siquiera la fila válida.
    expect(
      await prisma.kitMaterial.count({ where: { actividadId: actividad.id, materialId: m1.id } }),
    ).toBe(0);

    // Inactivar el rango 0–500 en la misma carga permite reemplazarlo por uno que se cruza.
    const reemplazo = await importar(
      [
        [actividad.codigo, 0, 500, m2.codigo, '', '', 'No', 'Se divide en dos rangos'],
        [actividad.codigo, 0, 250, m2.codigo, 1, 'Sí', 'Sí', ''],
        [actividad.codigo, 251, 500, m2.codigo, 2, 'Sí', 'Sí', ''],
      ],
      false,
    );
    expect(reemplazo.body).toMatchObject({ nuevas: 2, inactivadas: 1, errores: [], cargado: true });
  });

  // ───────────── Propuesta en la ficha (A. Suministros) ─────────────

  it('propone el kit en Suministros según los tanques; lo no facturable entra como costo', async () => {
    const analista = await crearUsuarioConToken(app, prisma, 'ANALISTA', [bases.CTL]);
    const actividad = await crearActividad();
    const pintura = await crearMaterial({ costo: 40, unidad: 'GLN' });
    const empaque = await crearMaterial({ costo: 10 });
    const accesorio = await crearMaterial({ costo: 100 });
    const sinPrecio = await crearMaterial();
    const enFicha = await crearMaterial({ costo: 5 });
    const filasKit = [
      // Pintura: no se factura (la incluye la partida de pintado); 0.25 hasta 500 y 0.5 más arriba.
      {
        materialId: pintura.id,
        capacidadMinGal: 0,
        capacidadMaxGal: 500,
        cantidadPorTanque: 0.25,
        facturable: false,
      },
      {
        materialId: pintura.id,
        capacidadMinGal: 501,
        capacidadMaxGal: null,
        cantidadPorTanque: 0.5,
        facturable: false,
      },
      {
        materialId: empaque.id,
        capacidadMinGal: null,
        capacidadMaxGal: null,
        cantidadPorTanque: 2,
        facturable: true,
      },
      {
        materialId: accesorio.id,
        capacidadMinGal: 2000,
        capacidadMaxGal: null,
        cantidadPorTanque: 1,
        facturable: true,
      },
      {
        materialId: sinPrecio.id,
        capacidadMinGal: null,
        capacidadMaxGal: null,
        cantidadPorTanque: 1,
        facturable: true,
      },
      {
        materialId: enFicha.id,
        capacidadMinGal: null,
        capacidadMaxGal: null,
        cantidadPorTanque: 1,
        facturable: true,
      },
    ];
    for (const fila of filasKit) {
      await prisma.kitMaterial.create({ data: { actividadId: actividad.id, ...fila } });
    }
    // Un material inactivo del kit no se propone.
    const inactivo = await crearMaterial({ costo: 1, activo: false });
    await prisma.kitMaterial.create({
      data: { actividadId: actividad.id, materialId: inactivo.id, cantidadPorTanque: 1 },
    });

    // Dos tanques de 500 gal y uno de 1000 gal en la instalación.
    const servicio = await crearServicio(actividad.id, [500, 500, 1000]);
    const version = await request(app.getHttpServer())
      .post(`/api/servicios/${servicio.id}/valorizacion`)
      .set(analista.auth)
      .send({})
      .expect(201);
    const versionId = version.body.id as number;
    // Un material del kit ya está como suministro en la versión: no se vuelve a proponer.
    await request(app.getHttpServer())
      .post(`/api/valorizaciones/${versionId}/lineas`)
      .set(analista.auth)
      .send({
        seccion: 'SUMINISTRO',
        descripcion: 'Ya puesto',
        cantidad: 1,
        materialId: enFicha.id,
      })
      .expect(201);

    const generadas = await request(app.getHttpServer())
      .post(`/api/valorizaciones/${versionId}/sugerencias-materiales`)
      .set(analista.auth)
      .expect(201);
    const sugerencias = generadas.body as SugerenciaRespuesta[];
    const por = (materialId: number) => sugerencias.find((s) => s.materialId === materialId)!;
    expect(sugerencias.map((s) => s.materialId).sort()).toEqual(
      [pintura.id, empaque.id, sinPrecio.id].sort(),
    );
    expect(por(pintura.id)).toMatchObject({ cantidadPropuesta: '1', facturable: false }); // 0.25×2 + 0.5
    expect(por(empaque.id)).toMatchObject({ cantidadPropuesta: '6', facturable: true }); // 2×3
    expect(por(sinPrecio.id).sinPrecio).toBe(true);
    expect(por(empaque.id).sinPrecio).toBe(false);

    // Volver a pedir con propuestas pendientes devuelve las mismas.
    const otraVez = await request(app.getHttpServer())
      .post(`/api/valorizaciones/${versionId}/sugerencias-materiales`)
      .set(analista.auth)
      .expect(201);
    expect(otraVez.body.map((s: SugerenciaRespuesta) => s.id)).toEqual(
      sugerencias.map((s) => s.id),
    );

    // Aceptar un material sin precio vigente: 400 con el código, y no se resuelve nada.
    const sinPrecioRes = await request(app.getHttpServer())
      .post(`/api/valorizaciones/${versionId}/sugerencias-materiales/resolver`)
      .set(analista.auth)
      .send({
        items: [
          { sugerenciaId: por(empaque.id).id, aceptada: true },
          { sugerenciaId: por(sinPrecio.id).id, aceptada: true },
        ],
      })
      .expect(400);
    expect(sinPrecioRes.body.message).toContain(sinPrecio.codigo);

    // Acepta la pintura (cantidad corregida) y el empaque; descarta el material sin precio.
    const resuelto = await request(app.getHttpServer())
      .post(`/api/valorizaciones/${versionId}/sugerencias-materiales/resolver`)
      .set(analista.auth)
      .send({
        items: [
          { sugerenciaId: por(pintura.id).id, aceptada: true, cantidad: '1.5' },
          { sugerenciaId: por(empaque.id).id, aceptada: true },
          { sugerenciaId: por(sinPrecio.id).id, aceptada: false },
        ],
      })
      .expect(201);
    const lineas = resuelto.body.version.lineas as LineaRespuesta[];
    const lineaPintura = lineas.find((l) => l.materialId === pintura.id)!;
    const lineaEmpaque = lineas.find((l) => l.materialId === empaque.id)!;
    expect(lineaPintura).toMatchObject({
      seccion: 'SUMINISTRO',
      origen: 'SUGERIDA',
      descripcion: `${pintura.codigo} · Material ficticio`,
      cantidad: '1.5',
      cobrable: false,
    });
    // Costo de CITEC sin ingreso: 1.5 × 40 = 60 USD de costo y 0 de ingreso.
    expect(Number(lineaPintura.costoUsd)).toBe(60);
    expect(Number(lineaPintura.ingresoUsd)).toBe(0);
    // Facturable: precio = costo × factor (10 × 1.3) × 6 = 78 USD de ingreso.
    expect(lineaEmpaque).toMatchObject({ cantidad: '6', cobrable: true });
    expect(Number(lineaEmpaque.precioUnitario)).toBe(13);
    expect(Number(lineaEmpaque.ingresoUsd)).toBe(78);
    expect(lineas.some((l) => l.materialId === sinPrecio.id)).toBe(false);
    expect(
      (resuelto.body.sugerencias as SugerenciaRespuesta[]).every((s) => s.aceptada !== null),
    ).toBe(true);

    // Resolver de nuevo: 409. Queda en la bitácora qué se propuso y qué se aceptó.
    await request(app.getHttpServer())
      .post(`/api/valorizaciones/${versionId}/sugerencias-materiales/resolver`)
      .set(analista.auth)
      .send({ items: [{ sugerenciaId: por(pintura.id).id, aceptada: false }] })
      .expect(409);
    const acciones = await prisma.bitacora.findMany({
      where: { entidad: 'VersionValorizacion', entidadId: String(versionId) },
      select: { accion: true, usuarioId: true },
    });
    expect(acciones.map((a) => a.accion)).toEqual(
      expect.arrayContaining([
        'SUGERENCIAS_MATERIALES_GENERADAS',
        'SUGERENCIAS_MATERIALES_RESUELTAS',
      ]),
    );
    const guardadas = await prisma.sugerenciaMaterial.findMany({ where: { versionId } });
    expect(guardadas.find((s) => s.materialId === pintura.id)).toMatchObject({
      aceptada: true,
      usuarioId: analista.id,
    });
    expect(guardadas.find((s) => s.materialId === pintura.id)!.cantidadAceptada?.toString()).toBe(
      '1.5',
    );

    // Lo descartado se puede volver a proponer; lo aceptado ya está en la ficha y no.
    const tercera = await request(app.getHttpServer())
      .post(`/api/valorizaciones/${versionId}/sugerencias-materiales`)
      .set(analista.auth)
      .expect(201);
    const pendientes = (tercera.body as SugerenciaRespuesta[]).filter((s) => s.aceptada === null);
    expect(pendientes.map((s) => s.materialId)).toEqual([sinPrecio.id]);

    // El SOMA no ve las propuestas (montos); otra base tampoco.
    const soma = await crearUsuarioConToken(app, prisma, 'SOMA', [bases.CTL]);
    await request(app.getHttpServer())
      .get(`/api/valorizaciones/${versionId}/sugerencias-materiales`)
      .set(soma.auth)
      .expect(403);
    const analistaSur = await crearUsuarioConToken(app, prisma, 'ANALISTA', [bases.CTS]);
    await request(app.getHttpServer())
      .post(`/api/valorizaciones/${versionId}/sugerencias-materiales`)
      .set(analistaSur.auth)
      .expect(403);
  });

  it('con el tanque del servicio usa solo ese tanque; sin tanques, solo lo que aplica a cualquier capacidad', async () => {
    const actividad = await crearActividad();
    const empaque = await crearMaterial({ costo: 10 });
    const pintura = await crearMaterial({ costo: 40 });
    await prisma.kitMaterial.create({
      data: { actividadId: actividad.id, materialId: empaque.id, cantidadPorTanque: 2 },
    });
    await prisma.kitMaterial.create({
      data: {
        actividadId: actividad.id,
        materialId: pintura.id,
        capacidadMaxGal: 500,
        cantidadPorTanque: 0.25,
      },
    });

    async function proponer(servicioId: number) {
      const version = await request(app.getHttpServer())
        .post(`/api/servicios/${servicioId}/valorizacion`)
        .set(coordinacion.auth)
        .send({})
        .expect(201);
      const res = await request(app.getHttpServer())
        .post(`/api/valorizaciones/${version.body.id}/sugerencias-materiales`)
        .set(coordinacion.auth)
        .expect(201);
      return (res.body as SugerenciaRespuesta[]).map((s) => [s.materialId, s.cantidadPropuesta]);
    }

    const conTanque = await crearServicio(actividad.id, [250, 250, 250], {
      conTanqueDelServicio: true,
    });
    expect(await proponer(conTanque.id)).toEqual(
      expect.arrayContaining([
        [empaque.id, '2'],
        [pintura.id, '0.25'],
      ]),
    );
    const sinTanques = await crearServicio(actividad.id, []);
    expect(await proponer(sinTanques.id)).toEqual([[empaque.id, '2']]);
  });

  it('REQ-076: recomienda los materiales del kit que aplican al tanque del servicio', async () => {
    const actividad = await crearActividad();
    const empaque = await crearMaterial({ costo: 10 });
    const paraGrandes = await crearMaterial({ costo: 40 });
    await prisma.kitMaterial.create({
      data: { actividadId: actividad.id, materialId: empaque.id, cantidadPorTanque: 2 },
    });
    await prisma.kitMaterial.create({
      data: {
        actividadId: actividad.id,
        materialId: paraGrandes.id,
        capacidadMinGal: 2000,
        cantidadPorTanque: 1,
      },
    });
    const recomendaciones = async (servicioId: number) =>
      (
        await request(app.getHttpServer())
          .get(`/api/servicios/${servicioId}/recomendaciones-tanque`)
          .set(coordinacion.auth)
          .expect(200)
      ).body as { tanque: { serie: string } | null; materialIds: number[]; partidaIds: number[] };

    // Tanque de 250 gal: aplica el empaque, no el material para tanques de 2000 gal o más.
    const conTanque = await crearServicio(actividad.id, [250], { conTanqueDelServicio: true });
    const propuesta = await recomendaciones(conTanque.id);
    expect(propuesta.tanque?.serie).toBeTruthy();
    expect(propuesta.materialIds).toEqual([empaque.id]);
    expect(propuesta.partidaIds).toEqual([]);

    // Sin tanque en el servicio no se recomienda nada: la lista se muestra completa.
    const sinTanque = await crearServicio(actividad.id, [250]);
    expect(await recomendaciones(sinTanque.id)).toEqual({
      tanque: null,
      partidaIds: [],
      materialIds: [],
    });
  });

  // ───────────── Requerimiento de materiales ─────────────

  it('lo que se acepta en un borrador se pide desde la ficha y no se suma otra vez del kit', async () => {
    const actividad = await crearActividad();
    const pintura = await crearMaterial({ costo: 40, unidad: 'GLN' });
    await prisma.kitMaterial.create({
      data: { actividadId: actividad.id, materialId: pintura.id, cantidadPorTanque: 0.25 },
    });
    const dia = '2032-02-17';
    const servicio = await crearServicio(actividad.id, [500, 500], { programadoEl: dia });
    const datosVersion = {
      servicioId: servicio.id,
      tipoCambio: 3.8,
      fechaTipoCambio: new Date('2026-01-01T00:00:00.000Z'),
      factorRentabilidad: 1.3,
    };
    // v1 cerrada sin la pintura; v2 abierta, donde el analista ya la aceptó (5 gal).
    await prisma.versionValorizacion.create({
      data: { ...datosVersion, numero: 1, estado: 'PRELIMINAR', cerradoEn: new Date() },
    });
    const borrador = await prisma.versionValorizacion.create({
      data: {
        ...datosVersion,
        numero: 2,
        estado: 'BORRADOR',
        lineas: {
          create: {
            seccion: 'SUMINISTRO',
            origen: 'SUGERIDA',
            descripcion: 'Pintura',
            unidad: 'GLN',
            cantidad: 5,
            materialId: pintura.id,
          },
        },
      },
    });
    await prisma.sugerenciaMaterial.create({
      data: {
        versionId: borrador.id,
        materialId: pintura.id,
        cantidadPropuesta: 0.5,
        facturable: true,
        aceptada: true,
        cantidadAceptada: 5,
      },
    });

    const res = await request(app.getHttpServer())
      .get(`/api/requerimiento-materiales?baseId=${bases.CTL}&desde=${dia}&hasta=${dia}`)
      .set(coordinacion.auth)
      .expect(200);
    const item = res.body.items.find(
      (i: { materialId: number | null }) => i.materialId === pintura.id,
    );
    // REQ-141: manda la última versión, aunque siga en borrador (5 gal, no 5 + 0.5 del kit).
    expect(item.servicios).toEqual([
      expect.objectContaining({
        servicioId: servicio.id,
        origen: 'FICHA',
        versionNumero: 2,
        borrador: true,
      }),
    ]);
    expect(Number(item.cantidadTotal)).toBe(5);
  });

  it('el requerimiento suma los kits de los servicios programados sin contar dos veces', async () => {
    const actividad = await crearActividad();
    const pintura = await crearMaterial({ costo: 40, unidad: 'GLN' });
    const empaque = await crearMaterial({ costo: 10 });
    await prisma.kitMaterial.create({
      data: {
        actividadId: actividad.id,
        materialId: pintura.id,
        cantidadPorTanque: 0.25,
        facturable: false,
      },
    });
    await prisma.kitMaterial.create({
      data: { actividadId: actividad.id, materialId: empaque.id, cantidadPorTanque: 2 },
    });
    const dia = '2032-02-10';

    // A: ficha cerrada sin el kit (armada antes): suma todo el kit (2 tanques).
    const a = await crearServicio(actividad.id, [500, 500], { programadoEl: dia });
    await prisma.versionValorizacion.create({
      data: {
        servicioId: a.id,
        numero: 1,
        estado: 'PRELIMINAR',
        tipoCambio: 3.8,
        fechaTipoCambio: new Date('2026-01-01T00:00:00.000Z'),
        factorRentabilidad: 1.3,
        cerradoEn: new Date(),
      },
    });
    // B: el analista aceptó la pintura (3 gal en la ficha) y descartó el empaque: solo la ficha.
    const b = await crearServicio(actividad.id, [500], { programadoEl: dia });
    const versionB = await prisma.versionValorizacion.create({
      data: {
        servicioId: b.id,
        numero: 1,
        estado: 'PRELIMINAR',
        tipoCambio: 3.8,
        fechaTipoCambio: new Date('2026-01-01T00:00:00.000Z'),
        factorRentabilidad: 1.3,
        cerradoEn: new Date(),
        lineas: {
          create: {
            seccion: 'SUMINISTRO',
            origen: 'SUGERIDA',
            descripcion: 'Pintura',
            unidad: 'GLN',
            cantidad: 3,
            materialId: pintura.id,
            cobrable: false,
          },
        },
      },
    });
    await prisma.sugerenciaMaterial.createMany({
      data: [
        {
          versionId: versionB.id,
          materialId: pintura.id,
          cantidadPropuesta: 0.25,
          facturable: false,
          aceptada: true,
          cantidadAceptada: 3,
        },
        {
          versionId: versionB.id,
          materialId: empaque.id,
          cantidadPropuesta: 2,
          facturable: true,
          aceptada: false,
        },
      ],
    });
    // C: sin prevalorización cerrada (dato antiguo): igual suma su kit (1 tanque).
    const c = await crearServicio(actividad.id, [1000], { programadoEl: dia });

    const res = await request(app.getHttpServer())
      .get(`/api/requerimiento-materiales?baseId=${bases.CTL}&desde=${dia}&hasta=${dia}`)
      .set(coordinacion.auth)
      .expect(200);
    const item = (materialId: number) =>
      res.body.items.find((i: { materialId: number | null }) => i.materialId === materialId);

    // Pintura: A kit 0.5 + B ficha 3 + C kit 0.25.
    const lineaPintura = item(pintura.id);
    expect(Number(lineaPintura.cantidadTotal)).toBe(3.75);
    expect(Number(lineaPintura.cantidadKit)).toBe(0.75);
    expect(
      lineaPintura.servicios.map((s: { servicioId: number; origen: string; cantidad: string }) => [
        s.servicioId,
        s.origen,
        Number(s.cantidad),
      ]),
    ).toEqual(
      expect.arrayContaining([
        [a.id, 'KIT', 0.5],
        [b.id, 'FICHA', 3],
        [c.id, 'KIT', 0.25],
      ]),
    );
    expect(lineaPintura.servicios).toHaveLength(3);
    // Empaque: A 4 + C 2; B lo descartó.
    const lineaEmpaque = item(empaque.id);
    expect(Number(lineaEmpaque.cantidadTotal)).toBe(6);
    expect(lineaEmpaque.servicios.map((s: { servicioId: number }) => s.servicioId).sort()).toEqual(
      [a.id, c.id].sort(),
    );
    expect(
      lineaEmpaque.servicios.find((s: { servicioId: number }) => s.servicioId === c.id)
        .versionNumero,
    ).toBeNull();
    expect(res.body.serviciosSinValorizacion).toBeGreaterThanOrEqual(1);

    // El Excel marca el origen de cada cantidad.
    const excel = await request(app.getHttpServer())
      .get(`/api/requerimiento-materiales/excel?baseId=${bases.CTL}&desde=${dia}&hasta=${dia}`)
      .set(coordinacion.auth)
      .buffer(true)
      .parse(binario)
      .expect(200);
    const libro = new ExcelJS.Workbook();
    await libro.xlsx.load(excel.body as unknown as ExcelJS.Buffer);
    const detalle = libro.getWorksheet('Detalle')!;
    expect(detalle.getRow(1).getCell(11).value).toBe('Origen');
    const origenes: string[] = [];
    detalle.eachRow((fila) => {
      if (fila.getCell(1).value === pintura.codigo) origenes.push(String(fila.getCell(11).value));
    });
    expect(origenes.sort()).toEqual(['Ficha v1', 'Kit de materiales', 'Kit de materiales']);
  });
});
