/**
 * REQ-067: stock de materiales por base. Conteos con historial (el último es el vigente; se anula
 * con motivo), stock mínimo, importación desde Excel (plantilla, simulación, errores por fila,
 * todo o nada), lista de bajo mínimo y su aviso por correo, y el faltante del requerimiento de
 * materiales frente al stock de la base (valor en USD y «Solicitar»). Roles y bitácora.
 */
import { INestApplication } from '@nestjs/common';
import ExcelJS from 'exceljs';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Prisma } from '../src/generated/prisma/client.js';
import { NotificacionesService } from '../src/notificaciones/notificaciones.service.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { COLUMNAS_STOCK } from '../src/stock/stock.service.js';
import { hoyEnLima } from '../src/tipo-cambio/tipo-cambio.module.js';
import { asegurarBases, construirXlsx, crearApp, crearUsuarioConToken, unico } from './util.js';

type Fila = (string | number | null)[];
type Usuario = Awaited<ReturnType<typeof crearUsuarioConToken>>;

interface ExistenciaRespuesta {
  materialId: number;
  baseId: number;
  stock: string | null;
  fechaConteo: string | null;
  conteoId: number | null;
  minimo: string | null;
  bajoMinimo: boolean;
  material: { codigo: string };
  base: { codigo: string };
}

interface ConteoRespuesta {
  id: number;
  cantidad: string;
  fechaConteo: string;
  anuladoEn: string | null;
  motivoAnulacion: string | null;
  registradoPor: { id: number } | null;
  vigente: boolean;
}

interface PorBaseRespuesta {
  baseId: number;
  requerido: string;
  stock: string | null;
  fechaConteo: string | null;
  minimo: string | null;
  faltante: string;
  valorFaltanteUsd: string | null;
  bajoMinimo: boolean;
  solicitar: boolean;
}

interface ItemRespuesta {
  materialId: number | null;
  cantidadTotal: string;
  stockBase: string | null;
  faltante: string | null;
  valorFaltanteUsd: string | null;
  solicitar: boolean;
  porBase: PorBaseRespuesta[];
}

/** Lee la respuesta completa como Buffer (supertest no lo hace con tipos binarios). */
function binario(res: request.Response, listo: (error: Error | null, cuerpo: Buffer) => void) {
  const flujo = res as unknown as NodeJS.ReadableStream;
  const partes: Buffer[] = [];
  flujo.on('data', (parte: Buffer) => partes.push(parte));
  flujo.on('end', () => listo(null, Buffer.concat(partes)));
}

const DESDE_2020 = new Date('2020-01-01T00:00:00.000Z');
const DIA_MS = 86_400_000;
const diasAtras = (n: number) =>
  new Date(new Date(`${hoyEnLima()}T00:00:00.000Z`).getTime() - n * DIA_MS)
    .toISOString()
    .slice(0, 10);

describe('Stock de materiales por base (REQ-067)', { timeout: 60_000 }, () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let bases: Record<'CTN' | 'CTL' | 'CTS', number>;
  let coordinacion: Usuario;
  let analistaCtl: Usuario;

  beforeAll(async () => {
    ({ app, prisma } = await crearApp());
    bases = await asegurarBases(prisma);
    coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    analistaCtl = await crearUsuarioConToken(app, prisma, 'ANALISTA', [bases.CTL]);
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

  /** Material ficticio; con `costo` le registra un precio vigente desde 2020. */
  async function crearMaterial(
    opciones: { activo?: boolean; costo?: number; moneda?: 'USD' | 'PEN' } = {},
  ) {
    return prisma.material.create({
      data: {
        codigo: unico('MS').toUpperCase(),
        descripcion: 'Material ficticio de stock',
        unidad: 'UND',
        activo: opciones.activo ?? true,
        ...(opciones.costo !== undefined && {
          precios: {
            create: {
              costo: opciones.costo,
              moneda: opciones.moneda ?? 'USD',
              vigenteDesde: DESDE_2020,
            },
          },
        }),
      },
    });
  }

  function registrar(cuerpo: Record<string, unknown>, quien: Usuario = analistaCtl) {
    return request(app.getHttpServer())
      .post('/api/stock-materiales/conteos')
      .set(quien.auth)
      .send(cuerpo);
  }

  function existencias(consulta: string, quien: Usuario = coordinacion) {
    return request(app.getHttpServer())
      .get(`/api/stock-materiales${consulta}`)
      .set(quien.auth)
      .expect(200)
      .then((res) => res.body as ExistenciaRespuesta[]);
  }

  function historial(materialId: number, baseId: number, quien: Usuario = analistaCtl) {
    return request(app.getHttpServer())
      .get(`/api/stock-materiales/conteos?materialId=${materialId}&baseId=${baseId}`)
      .set(quien.auth)
      .expect(200)
      .then((res) => res.body as ConteoRespuesta[]);
  }

  async function importar(filas: Fila[], simular?: boolean, nombre = 'stock.xlsx') {
    const archivo = await construirXlsx(COLUMNAS_STOCK, filas);
    return request(app.getHttpServer())
      .post(`/api/stock-materiales/importar${simular === undefined ? '' : `?simular=${simular}`}`)
      .set(analistaCtl.auth)
      .attach('archivo', archivo, nombre)
      .expect(201);
  }

  // ───────────── Conteos e historial ─────────────

  it('cada conteo queda en el historial; el vigente es el de fecha más reciente y se anula con motivo', async () => {
    const material = await crearMaterial();
    const antiguo = diasAtras(10);
    const reciente = diasAtras(2);

    const primero = await registrar({
      materialId: material.id,
      baseId: bases.CTL,
      cantidad: '20',
      fechaConteo: reciente,
    }).expect(201);
    expect(primero.body).toMatchObject({ stock: '20', fechaConteo: reciente, minimo: null });

    // Un conteo con fecha anterior (registrado después) no reemplaza al vigente.
    await registrar({
      materialId: material.id,
      baseId: bases.CTL,
      cantidad: '35.5',
      fechaConteo: antiguo,
    }).expect(201);
    // A igual fecha, vale el último registrado.
    const corregido = await registrar({
      materialId: material.id,
      baseId: bases.CTL,
      cantidad: '18.25',
      fechaConteo: reciente,
    }).expect(201);
    expect(corregido.body).toMatchObject({ stock: '18.25', fechaConteo: reciente });

    let conteos = await historial(material.id, bases.CTL);
    expect(conteos.map((c) => [c.cantidad, c.fechaConteo, c.vigente])).toEqual([
      ['18.25', reciente, true],
      ['20', reciente, false],
      ['35.5', antiguo, false],
    ]);
    expect(conteos[0]!.registradoPor?.id).toBe(analistaCtl.id);

    // Anular el vigente: vuelve a valer el anterior.
    const vigente = conteos[0]!;
    const anulado = await request(app.getHttpServer())
      .post(`/api/stock-materiales/conteos/${vigente.id}/anular`)
      .set(analistaCtl.auth)
      .send({ motivo: 'Conteo digitado con error' })
      .expect(201);
    expect(anulado.body).toMatchObject({ stock: '20', fechaConteo: reciente });
    conteos = await historial(material.id, bases.CTL);
    expect(conteos[0]).toMatchObject({
      id: vigente.id,
      motivoAnulacion: 'Conteo digitado con error',
      vigente: false,
    });
    expect(conteos[0]!.anuladoEn).not.toBeNull();
    expect(conteos.find((c) => c.vigente)?.cantidad).toBe('20');

    // No se anula dos veces, ni sin motivo, ni un conteo que no existe.
    await request(app.getHttpServer())
      .post(`/api/stock-materiales/conteos/${vigente.id}/anular`)
      .set(analistaCtl.auth)
      .send({ motivo: 'Otra vez' })
      .expect(409);
    await request(app.getHttpServer())
      .post(`/api/stock-materiales/conteos/${conteos[1]!.id}/anular`)
      .set(analistaCtl.auth)
      .send({ motivo: '' })
      .expect(400);
    await request(app.getHttpServer())
      .post('/api/stock-materiales/conteos/999999999/anular')
      .set(analistaCtl.auth)
      .send({ motivo: 'No existe' })
      .expect(404);

    // Bitácora: tres altas y la anulación con su motivo.
    const bitacora = await prisma.bitacora.findMany({
      where: { entidad: 'ConteoStock', entidadId: { in: conteos.map((c) => String(c.id)) } },
      orderBy: { id: 'asc' },
    });
    expect(bitacora.map((b) => b.accion)).toEqual(['CREAR', 'CREAR', 'CREAR', 'ANULAR']);
    expect(bitacora[3]).toMatchObject({
      entidadId: String(vigente.id),
      motivo: 'Conteo digitado con error',
      usuarioId: analistaCtl.id,
    });
  });

  it('rechaza fechas futuras, cantidades negativas y materiales inactivos', async () => {
    const material = await crearMaterial();
    const inactivo = await crearMaterial({ activo: false });
    const manana = new Date(new Date(`${hoyEnLima()}T00:00:00.000Z`).getTime() + DIA_MS)
      .toISOString()
      .slice(0, 10);

    const futuro = await registrar({
      materialId: material.id,
      baseId: bases.CTL,
      cantidad: '1',
      fechaConteo: manana,
    }).expect(400);
    expect(futuro.body.message).toContain('posterior a hoy');
    await registrar({
      materialId: material.id,
      baseId: bases.CTL,
      cantidad: '-1',
      fechaConteo: hoyEnLima(),
    }).expect(400);
    const sinUso = await registrar({
      materialId: inactivo.id,
      baseId: bases.CTL,
      cantidad: '1',
      fechaConteo: hoyEnLima(),
    }).expect(400);
    expect(sinUso.body.message).toContain('inactivo');
    expect(await prisma.conteoStock.count({ where: { materialId: material.id } })).toBe(0);
  });

  // ───────────── Stock mínimo y lista de bajo mínimo ─────────────

  it('fija, cambia y quita el mínimo (con bitácora) y lista lo que está bajo el mínimo', async () => {
    const material = await crearMaterial();
    const sinConteo = await crearMaterial();
    const holgado = await crearMaterial();

    // Conteo y mínimo a la vez: 4 < 10, bajo el mínimo.
    const alta = await registrar({
      materialId: material.id,
      baseId: bases.CTL,
      cantidad: '4',
      fechaConteo: hoyEnLima(),
      stockMinimo: '10',
    }).expect(201);
    expect(alta.body).toMatchObject({ stock: '4', minimo: '10', bajoMinimo: true });

    const fijar = (materialId: number, minimo: string | null) =>
      request(app.getHttpServer())
        .put('/api/stock-materiales/minimo')
        .set(analistaCtl.auth)
        .send({ materialId, baseId: bases.CTL, minimo });

    // Sin conteo el stock cuenta como cero.
    expect((await fijar(sinConteo.id, '2').expect(200)).body).toMatchObject({
      stock: null,
      minimo: '2',
      bajoMinimo: true,
    });
    await registrar({
      materialId: holgado.id,
      baseId: bases.CTL,
      cantidad: '50',
      fechaConteo: hoyEnLima(),
      stockMinimo: '5',
    }).expect(201);

    const bajos = await existencias(`?baseId=${bases.CTL}&bajoMinimo=true`, analistaCtl);
    const ids = bajos.map((e) => e.materialId);
    expect(ids).toEqual(expect.arrayContaining([material.id, sinConteo.id]));
    expect(ids).not.toContain(holgado.id);
    expect(bajos.every((e) => e.bajoMinimo)).toBe(true);

    // Cambiar el mínimo: 4 ya no está bajo 3. Repetir el mismo valor no deja bitácora.
    expect((await fijar(material.id, '3').expect(200)).body.bajoMinimo).toBe(false);
    await fijar(material.id, '3').expect(200);
    // Quitar el mínimo (null): deja de vigilarse.
    expect((await fijar(material.id, null).expect(200)).body).toMatchObject({
      minimo: null,
      bajoMinimo: false,
    });

    const minimo = await prisma.stockMinimo.findUniqueOrThrow({
      where: { materialId_baseId: { materialId: material.id, baseId: bases.CTL } },
    });
    const bitacora = await prisma.bitacora.findMany({
      where: { entidad: 'StockMinimo', entidadId: String(minimo.id) },
      orderBy: { id: 'asc' },
    });
    expect(bitacora.map((b) => b.accion)).toEqual(['CREAR', 'EDITAR', 'EDITAR']);
    expect(bitacora[2]!.antes).toMatchObject({ minimo: '3' });
    expect(bitacora[2]!.despues).toMatchObject({ minimo: null });

    // La lista general incluye el material aunque ya no tenga mínimo (tiene conteo).
    const todo = await existencias(`?baseId=${bases.CTL}&materialId=${material.id}`);
    expect(todo).toHaveLength(1);
    expect(todo[0]).toMatchObject({ stock: '4', minimo: null, bajoMinimo: false });
  });

  it('roles: el SOMA no lo ve, Administración solo consulta y el analista opera solo su base', async () => {
    const material = await crearMaterial();
    const soma = await crearUsuarioConToken(app, prisma, 'SOMA', [bases.CTL]);
    const administracion = await crearUsuarioConToken(app, prisma, 'ADMINISTRACION');
    const analistaCtn = await crearUsuarioConToken(app, prisma, 'ANALISTA', [bases.CTN]);
    const cuerpo = {
      materialId: material.id,
      baseId: bases.CTL,
      cantidad: '7',
      fechaConteo: hoyEnLima(),
    };

    await request(app.getHttpServer()).get('/api/stock-materiales').set(soma.auth).expect(403);
    await registrar(cuerpo, administracion).expect(403);
    await registrar(cuerpo, analistaCtn).expect(403);
    await request(app.getHttpServer())
      .get('/api/stock-materiales/plantilla')
      .set(administracion.auth)
      .expect(403);
    await registrar(cuerpo, analistaCtl).expect(201);

    // Administración consulta todas las bases; el analista de otra base no ve esta.
    expect((await existencias(`?materialId=${material.id}`, administracion)).length).toBe(1);
    expect(await existencias(`?materialId=${material.id}`, analistaCtn)).toEqual([]);
    await request(app.getHttpServer())
      .get(`/api/stock-materiales?baseId=${bases.CTL}`)
      .set(analistaCtn.auth)
      .expect(403);
    await request(app.getHttpServer())
      .get(`/api/stock-materiales/conteos?materialId=${material.id}&baseId=${bases.CTL}`)
      .set(analistaCtn.auth)
      .expect(403);
    const [conteo] = await historial(material.id, bases.CTL);
    await request(app.getHttpServer())
      .post(`/api/stock-materiales/conteos/${conteo!.id}/anular`)
      .set(analistaCtn.auth)
      .send({ motivo: 'No es mi base' })
      .expect(403);
    await request(app.getHttpServer())
      .put('/api/stock-materiales/minimo')
      .set(analistaCtn.auth)
      .send({ materialId: material.id, baseId: bases.CTL, minimo: '1' })
      .expect(403);
  });

  // ───────────── Importación desde Excel ─────────────

  it('descarga la plantilla con las columnas y una fila de ejemplo ficticia', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/stock-materiales/plantilla')
      .set(analistaCtl.auth)
      .buffer(true)
      .parse(binario)
      .expect(200);
    expect(res.headers['content-disposition']).toContain('plantilla-stock-materiales.xlsx');
    const libro = new ExcelJS.Workbook();
    await libro.xlsx.load(res.body as unknown as ExcelJS.Buffer);
    const hoja = libro.worksheets[0]!;
    expect((hoja.getRow(1).values as unknown[]).slice(1)).toEqual([...COLUMNAS_STOCK]);
    expect(hoja.getRow(2).getCell(1).value).toBe('MAT-001');
    expect(hoja.getRow(2).getCell(2).value).toBe('CTL');
  });

  it('importa conteos y mínimos: simula por defecto, carga, no repite conteos y deja bitácora', async () => {
    const a = await crearMaterial();
    const b = await crearMaterial();
    const c = await crearMaterial();
    const ayer = diasAtras(1);
    const filas: Fila[] = [
      [a.codigo, 'CTL', 12.5, ayer, 5],
      [b.codigo.toLowerCase(), 'ctl', 3, ayer, null],
      // Otro conteo del mismo material en otra fecha (el vigente es el de ayer).
      [b.codigo, 'CTL', 9, diasAtras(5), null],
      // Solo el mínimo.
      [c.codigo, 'CTL', null, null, 8],
    ];

    const simulado = await importar(filas);
    expect(simulado.body).toMatchObject({
      filas: 4,
      nuevas: 3,
      minimos: 2,
      sinCambios: 0,
      errores: [],
      simulado: true,
      cargado: false,
    });
    expect(await prisma.conteoStock.count({ where: { materialId: { in: [a.id, b.id] } } })).toBe(0);

    const cargado = await importar(filas, false, 'conteo-diciembre.xlsx');
    expect(cargado.body).toMatchObject({ nuevas: 3, minimos: 2, cargado: true });

    const lista = await existencias(`?baseId=${bases.CTL}`, analistaCtl);
    const de = (id: number) => lista.find((e) => e.materialId === id);
    expect(de(a.id)).toMatchObject({ stock: '12.5', fechaConteo: ayer, minimo: '5' });
    expect(de(b.id)).toMatchObject({ stock: '3', fechaConteo: ayer, minimo: null });
    expect(de(c.id)).toMatchObject({ stock: null, minimo: '8', bajoMinimo: true });

    const altas = await prisma.bitacora.findMany({
      where: {
        entidad: 'ConteoStock',
        motivo: 'Importación desde Excel: conteo-diciembre.xlsx',
        usuarioId: analistaCtl.id,
      },
    });
    expect(altas.length).toBeGreaterThanOrEqual(3);

    // El mismo archivo otra vez: nada nuevo.
    const repetido = await importar(filas, false);
    expect(repetido.body).toMatchObject({ nuevas: 0, minimos: 0, sinCambios: 4, cargado: true });
    expect(await prisma.conteoStock.count({ where: { materialId: { in: [a.id, b.id] } } })).toBe(3);
  });

  it('valida cada fila y no graba nada si hay un error', async () => {
    const valido = await crearMaterial();
    const inactivo = await crearMaterial({ activo: false });
    const manana = new Date(new Date(`${hoyEnLima()}T00:00:00.000Z`).getTime() + DIA_MS)
      .toISOString()
      .slice(0, 10);
    const hoy = hoyEnLima();

    const res = await importar(
      [
        [valido.codigo, 'CTL', 4, hoy, 2], // 2: correcta
        ['NO-EXISTE-XYZ', 'CTL', 1, hoy, null], // 3
        [inactivo.codigo, 'CTL', 1, hoy, null], // 4
        [valido.codigo, 'XXX', 1, hoy, null], // 5
        [valido.codigo, 'CTN', 1, hoy, null], // 6: base ajena al analista
        [valido.codigo, 'CTL', 1, manana, null], // 7
        [valido.codigo, 'CTL', null, null, null], // 8: ni stock ni mínimo
        [valido.codigo, 'CTL', null, hoy, 3], // 9: fecha sin stock
        [valido.codigo, 'CTL', 5, hoy, null], // 10: repite material, base y fecha de la 2
        [valido.codigo, 'CTL', -2, diasAtras(3), null], // 11
        [valido.codigo, 'CTL', 1, diasAtras(4), 9], // 12: otro mínimo para el mismo par
        [valido.codigo, 'CTL', 1, null, null], // 13: stock sin fecha
      ],
      false,
    );
    expect(res.body.cargado).toBe(false);
    const errores = res.body.errores as { fila: number; columna: string; mensaje: string }[];
    const de = (fila: number) => errores.filter((e) => e.fila === fila);
    expect(de(2)).toEqual([]);
    expect(de(3)[0]).toMatchObject({ columna: 'Material' });
    expect(de(4)[0]!.mensaje).toContain('inactivo');
    expect(de(5)[0]).toMatchObject({ columna: 'Base' });
    expect(de(6)[0]!.mensaje).toContain('No tienes permiso');
    expect(de(7)[0]!.mensaje).toContain('posterior a hoy');
    expect(de(8)[0]).toMatchObject({ columna: 'Stock' });
    expect(de(9)[0]!.mensaje).toContain('Indica el stock');
    expect(de(10)[0]!.mensaje).toContain('Fila repetida');
    expect(de(11)[0]).toMatchObject({ columna: 'Stock' });
    expect(de(12)[0]).toMatchObject({ columna: 'Stock mínimo' });
    expect(de(13)[0]).toMatchObject({ columna: 'Fecha de conteo' });
    expect(new Set(errores.map((e) => e.fila))).toEqual(
      new Set([3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]),
    );
    // Todo o nada.
    expect(await prisma.conteoStock.count({ where: { materialId: valido.id } })).toBe(0);
    expect(await prisma.stockMinimo.count({ where: { materialId: valido.id } })).toBe(0);
  });

  // ───────────── Requerimiento de materiales y aviso ─────────────

  it('reparte el stock entre los servicios en el orden de la programación (REQ-113)', async () => {
    // Base y actividad propias: ningún otro servicio compite por el stock.
    const base = await prisma.base.create({
      data: { codigo: unico('B').slice(-8), nombre: unico('Base') },
    });
    const analista = await crearUsuarioConToken(app, prisma, 'ANALISTA', [base.id]);
    const soma = await crearUsuarioConToken(app, prisma, 'SOMA', [base.id]);
    const material = await crearMaterial();
    const conKit = await prisma.actividadPrincipal.create({
      data: {
        codigo: unico('KIT').toUpperCase(),
        nombre: 'Con kit',
        kitMateriales: {
          create: { materialId: material.id, cantidadPorTanque: 2, facturable: true },
        },
      },
    });
    const sinKit = await prisma.actividadPrincipal.create({
      data: { codigo: unico('SIN').toUpperCase(), nombre: 'Sin kit' },
    });
    await prisma.conteoStock.create({
      data: {
        materialId: material.id,
        baseId: base.id,
        cantidad: 5,
        fechaConteo: new Date(`${hoyEnLima()}T00:00:00Z`),
        registradoPorId: analista.id,
      },
    });
    const instalacion = await prisma.instalacion.create({
      data: { numero: unico('INS'), razonSocial: 'Cliente ficticio', baseId: base.id },
    });
    const dia = (n: number) =>
      new Date(new Date(`${hoyEnLima()}T00:00:00.000Z`).getTime() + n * DIA_MS);
    const programar = async (n: number, horaInicio: string, actividadId = conKit.id) =>
      (
        await prisma.servicio.create({
          data: {
            instalacionId: instalacion.id,
            baseId: base.id,
            actividadId,
            codigoActa: unico('ACTA').toUpperCase(),
            fechaAsignacion: dia(-10),
            estado: 'PROGRAMADO',
            fechaProgramada: dia(n),
            dias: {
              create: {
                numero: 1,
                fecha: dia(n),
                horaInicio,
                horaFin: '18:00',
                estado: 'PROGRAMADO',
              },
            },
          },
        })
      ).id;
    // Hay 5: el de mañana usa 2 y el de las 08:00 otros 2; al de las 10:00 le queda 1 de 2.
    const tarde = await programar(2, '10:00');
    const temprano = await programar(2, '08:00');
    await programar(1, '08:00');
    const sinLista = await programar(2, '09:00', sinKit.id);

    const pedir = (auth: { Authorization: string }) =>
      request(app.getHttpServer())
        .get(
          `/api/programacion/material-del-dia?baseId=${base.id}&fecha=${dia(2).toISOString().slice(0, 10)}`,
        )
        .set(auth);
    const { body } = await pedir(analista.auth).expect(200);
    expect(body).toHaveLength(3);
    const de = (id: number) => body.find((m: { servicioId: number }) => m.servicioId === id);
    expect(de(temprano)).toMatchObject({ estado: 'COMPLETO', faltantes: [] });
    expect(de(tarde)).toMatchObject({
      estado: 'FALTA',
      faltantes: [{ materialId: material.id, requerido: '2', falta: '1' }],
    });
    expect(de(sinLista)).toMatchObject({ estado: 'SIN_LISTA' });
    // Sin montos: el SOMA también lo ve. Otra base, no.
    await pedir(soma.auth).expect(200);
    await pedir(analistaCtl.auth).expect(403);
  });

  it('compara el requerimiento con el stock de la base: faltante, valor en USD y «Solicitar»', async () => {
    const actividad = await prisma.actividadPrincipal.create({
      data: { codigo: unico('STK').toUpperCase(), nombre: 'Actividad ficticia' },
    });
    const enDolares = await crearMaterial({ costo: 2.5 });
    const enSoles = await crearMaterial({ costo: 19, moneda: 'PEN' });
    const sinPrecio = await crearMaterial();
    const alcanza = await crearMaterial({ costo: 1 });
    const kit = [
      [enDolares, 10],
      [enSoles, 4],
      [sinPrecio, 3],
      [alcanza, 2],
    ] as const;
    for (const [material, cantidad] of kit) {
      await prisma.kitMaterial.create({
        data: {
          actividadId: actividad.id,
          materialId: material.id,
          cantidadPorTanque: cantidad,
          facturable: true,
        },
      });
    }
    // Día programado único (lejano) para no mezclarse con otras pruebas.
    const dia = `2034-0${1 + (Date.now() % 9)}-${String(10 + (Date.now() % 18)).padStart(2, '0')}`;
    const fecha = new Date(`${dia}T00:00:00.000Z`);
    const instalacion = await prisma.instalacion.create({
      data: { numero: unico('INS'), razonSocial: unico('Cliente ficticio'), baseId: bases.CTL },
    });
    await prisma.servicio.create({
      data: {
        instalacionId: instalacion.id,
        baseId: bases.CTL,
        actividadId: actividad.id,
        codigoActa: unico('ACTA').toUpperCase(),
        fechaAsignacion: new Date('2026-11-01T00:00:00.000Z'),
        fechaLimite: new Date('2035-12-31T00:00:00.000Z'),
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
      },
    });
    // Stock: 4 de 10 (faltan 6), 1 de 4 (faltan 3), sin conteo (faltan 3) y 5 de 2 (alcanza,
    // pero el saldo 3 queda bajo el mínimo 4).
    const hoy = hoyEnLima();
    for (const [material, cantidad, minimo] of [
      [enDolares, '4', undefined],
      [enSoles, '1', undefined],
      [alcanza, '5', '4'],
    ] as const) {
      await registrar({
        materialId: material.id,
        baseId: bases.CTL,
        cantidad,
        fechaConteo: hoy,
        ...(minimo && { stockMinimo: minimo }),
      }).expect(201);
    }

    const res = await request(app.getHttpServer())
      .get(`/api/requerimiento-materiales?baseId=${bases.CTL}&desde=${dia}&hasta=${dia}`)
      .set(analistaCtl.auth)
      .expect(200);
    const item = (id: number) =>
      (res.body.items as ItemRespuesta[]).find((i) => i.materialId === id)!;

    expect(item(enDolares.id)).toMatchObject({
      cantidadTotal: '10',
      stockBase: '4',
      faltante: '6',
      valorFaltanteUsd: '15',
      solicitar: true,
    });
    expect(item(enDolares.id).porBase).toEqual([
      expect.objectContaining({
        baseId: bases.CTL,
        requerido: '10',
        stock: '4',
        fechaConteo: hoy,
        faltante: '6',
        valorFaltanteUsd: '15',
        bajoMinimo: false,
        solicitar: true,
      }),
    ]);
    // En soles: 3 × 19 / tipo de cambio de venta vigente, a 2 decimales.
    expect(res.body.tipoCambio).not.toBeNull();
    const esperado = new Prisma.Decimal(3 * 19)
      .div(res.body.tipoCambio)
      .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP)
      .toString();
    expect(item(enSoles.id).valorFaltanteUsd).toBe(esperado);
    expect(item(enSoles.id)).toMatchObject({ faltante: '3', solicitar: true });
    // Sin conteo el stock es cero; sin precio el valor queda sin calcular.
    expect(item(sinPrecio.id)).toMatchObject({
      stockBase: null,
      faltante: '3',
      valorFaltanteUsd: null,
      solicitar: true,
    });
    expect(item(sinPrecio.id).porBase[0]).toMatchObject({ stock: null, fechaConteo: null });
    // Alcanza, pero el saldo queda bajo el mínimo: se marca «Solicitar» sin faltante.
    expect(item(alcanza.id)).toMatchObject({
      faltante: '0',
      valorFaltanteUsd: '0',
      solicitar: true,
    });
    expect(item(alcanza.id).porBase[0]).toMatchObject({ minimo: '4', bajoMinimo: true });
    expect(res.body.materialesSinPrecio).toBeGreaterThanOrEqual(1);
    expect(Number(res.body.valorFaltanteUsd)).toBeGreaterThanOrEqual(15);
    expect(res.body.fechaCosto).toBe(hoy);

    // El Excel lleva las columnas en el resumen y la hoja «Stock por base».
    const excel = await request(app.getHttpServer())
      .get(`/api/requerimiento-materiales/excel?baseId=${bases.CTL}&desde=${dia}&hasta=${dia}`)
      .set(analistaCtl.auth)
      .buffer(true)
      .parse(binario)
      .expect(200);
    const libro = new ExcelJS.Workbook();
    await libro.xlsx.load(excel.body as unknown as ExcelJS.Buffer);
    const resumen = libro.getWorksheet('Resumen')!;
    expect((resumen.getRow(4).values as unknown[]).slice(7)).toEqual([
      'Stock base',
      'Faltante',
      'Valor faltante (USD)',
      'Solicitar',
    ]);
    let fila: ExcelJS.Row | undefined;
    resumen.eachRow((r) => {
      if (r.getCell(1).value === enDolares.codigo) fila = r;
    });
    expect([7, 8, 9, 10].map((c) => fila!.getCell(c).value)).toEqual([4, 6, 15, 'Sí']);
    const hoja = libro.getWorksheet('Stock por base')!;
    let filaSinPrecio: ExcelJS.Row | undefined;
    hoja.eachRow((r) => {
      if (r.getCell(1).value === sinPrecio.codigo) filaSinPrecio = r;
    });
    expect(filaSinPrecio!.getCell(7).value).toBe('Sin conteo');
    expect(filaSinPrecio!.getCell(11).value).toBe('Sí');
  });

  it('avisa por correo, una vez al día por base, los materiales bajo el mínimo', async () => {
    const material = await crearMaterial();
    await registrar({
      materialId: material.id,
      baseId: bases.CTL,
      cantidad: '1',
      fechaConteo: hoyEnLima(),
      stockMinimo: '6',
    }).expect(201);

    // Día ficticio único: la clave de la notificación incluye el día y la base de pruebas acumula
    // corridas.
    const dia = `${2100 + (Date.now() % 7000)}-01-0${1 + (Date.now() % 9)}`;
    const notificaciones = app.get(NotificacionesService);
    const resultado = await notificaciones.avisarStockBajoMinimo(dia);
    expect(resultado.bajoMinimo).toBeGreaterThanOrEqual(1);
    expect(resultado.notificaciones.creadas).toBeGreaterThanOrEqual(1);

    const aviso = await prisma.notificacion.findUniqueOrThrow({
      where: { clave: `STOCK_BAJO_MINIMO:${bases.CTL}:${dia}` },
    });
    expect(aviso).toMatchObject({
      tipo: 'STOCK_BAJO_MINIMO',
      entidad: 'Base',
      entidadId: String(bases.CTL),
    });
    expect(aviso.asunto).toContain('Stock bajo el mínimo');
    expect(aviso.cuerpo).toContain(`${material.codigo} · Material ficticio de stock: stock 1 UND`);
    expect(aviso.cuerpo).toContain('mínimo 6 UND');

    // El mismo día no se repite.
    const otraVez = await notificaciones.avisarStockBajoMinimo(dia);
    expect(otraVez.notificaciones.creadas).toBe(0);

    // También se ejecuta a pedido (Gerencia/Coordinación).
    await request(app.getHttpServer())
      .post('/api/notificaciones/ejecutar/stock-bajo-minimo')
      .set(analistaCtl.auth)
      .expect(403);
    const aPedido = await request(app.getHttpServer())
      .post('/api/notificaciones/ejecutar/stock-bajo-minimo')
      .set(coordinacion.auth)
      .expect(200);
    expect(aPedido.body.hoy).toBe(hoyEnLima());
  });
});
