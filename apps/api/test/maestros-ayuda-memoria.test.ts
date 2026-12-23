/**
 * REQ-061: importar la ayuda memoria (actividad × partida por capacidad) desde Excel.
 * Plantilla, simulación sin grabar, altas, cambios, inactivación con motivo, errores por fila,
 * todo o nada (transacción) y registro en la bitácora.
 */
import { INestApplication } from '@nestjs/common';
import ExcelJS from 'exceljs';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { COLUMNAS_AYUDA_MEMORIA } from '../src/actividades/actividades.service.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { construirXlsx, crearApp, crearUsuarioConToken, unico } from './util.js';

type Fila = (string | number | null)[];

/** Lee la respuesta completa como Buffer (supertest no lo hace con tipos binarios). */
function binario(res: request.Response, listo: (error: Error | null, cuerpo: Buffer) => void) {
  const flujo = res as unknown as NodeJS.ReadableStream;
  const partes: Buffer[] = [];
  flujo.on('data', (parte: Buffer) => partes.push(parte));
  flujo.on('end', () => listo(null, Buffer.concat(partes)));
}

describe('Importación de la ayuda memoria desde Excel (REQ-061)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let coordinacion: Awaited<ReturnType<typeof crearUsuarioConToken>>;

  beforeAll(async () => {
    ({ app, prisma } = await crearApp());
    coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
  });

  afterAll(async () => {
    await app.close();
  });

  async function crearActividad(activo = true) {
    return prisma.actividadPrincipal.create({
      data: { codigo: unico('AM').toUpperCase(), nombre: 'Actividad ficticia', activo },
    });
  }

  async function crearPartida(activo = true) {
    return prisma.partida.create({
      data: {
        codigo: unico('PAM').toUpperCase(),
        descripcion: 'Partida ficticia',
        unidad: 'UND',
        activo,
      },
    });
  }

  async function importar(filas: Fila[], simular: boolean, nombre = 'ayuda-memoria.xlsx') {
    const archivo = await construirXlsx(COLUMNAS_AYUDA_MEMORIA, filas);
    return request(app.getHttpServer())
      .post(`/api/actividades/ayuda-memoria/importar?simular=${simular}`)
      .set(coordinacion.auth)
      .attach('archivo', archivo, nombre)
      .expect(201);
  }

  it('descarga la plantilla con las columnas y una fila de ejemplo (solo quien edita)', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/actividades/ayuda-memoria/plantilla')
      .set(coordinacion.auth)
      .buffer(true)
      .parse(binario)
      .expect(200);
    expect(res.headers['content-type']).toContain('spreadsheetml');
    expect(res.headers['content-disposition']).toContain('plantilla-ayuda-memoria.xlsx');

    const libro = new ExcelJS.Workbook();
    await libro.xlsx.load(res.body as unknown as ExcelJS.Buffer);
    const hoja = libro.worksheets[0]!;
    const cabecera = (hoja.getRow(1).values as unknown[]).slice(1);
    expect(cabecera).toEqual([...COLUMNAS_AYUDA_MEMORIA]);
    expect(hoja.getRow(2).getCell(2).value).toBe('EJ-001');

    const analista = await crearUsuarioConToken(app, prisma, 'ANALISTA');
    await request(app.getHttpServer())
      .get('/api/actividades/ayuda-memoria/plantilla')
      .set(analista.auth)
      .expect(403);
    await request(app.getHttpServer())
      .post('/api/actividades/ayuda-memoria/importar?simular=true')
      .set(analista.auth)
      .attach('archivo', await construirXlsx(COLUMNAS_AYUDA_MEMORIA, []), 'x.xlsx')
      .expect(403);
  });

  it('la simulación cuenta los cambios sin grabar nada', async () => {
    const actividad = await crearActividad();
    const [p1, p2] = [await crearPartida(), await crearPartida()];
    const filas: Fila[] = [
      [actividad.codigo, p1.codigo, '', 500, 1, 'Sí', 'No', 'Sí', ''],
      [actividad.codigo, p2.codigo, 501, 1000, 2, 'Sí', 'Sí', '', ''],
    ];

    // Sin `?simular=` también solo se simula.
    const archivo = await construirXlsx(COLUMNAS_AYUDA_MEMORIA, filas);
    const res = await request(app.getHttpServer())
      .post('/api/actividades/ayuda-memoria/importar')
      .set(coordinacion.auth)
      .attach('archivo', archivo, 'ayuda-memoria.xlsx')
      .expect(201);
    expect(res.body).toEqual({
      filas: 2,
      nuevas: 2,
      existentes: 0,
      actualizadas: 0,
      sinCambios: 0,
      inactivadas: 0,
      errores: [],
      simulado: true,
      cargado: false,
    });
    expect(await prisma.actividadPartida.count({ where: { actividadId: actividad.id } })).toBe(0);
  });

  it('crea, actualiza e inactiva vínculos con registro en la bitácora', async () => {
    const actividad = await crearActividad();
    const [p1, p2, p3, p4] = [
      await crearPartida(),
      await crearPartida(),
      await crearPartida(),
      await crearPartida(),
    ];

    // 1) Carga inicial: tres vínculos nuevos (la actividad se reconoce sin importar mayúsculas).
    const carga = await importar(
      [
        [actividad.codigo, p1.codigo, '', 500, 1, 'Sí', 'No', 'Sí', ''],
        [actividad.codigo.toLowerCase(), p2.codigo, '', '', 1.5, 'No', 'Sí', '', ''],
        [actividad.codigo, p4.codigo, 100, 200, 2, 'Sí', 'No', '', ''],
      ],
      false,
      'carga-inicial.xlsx',
    );
    expect(carga.body).toMatchObject({ nuevas: 3, existentes: 0, errores: [], cargado: true });
    const creados = await prisma.actividadPartida.findMany({
      where: { actividadId: actividad.id },
      orderBy: { id: 'asc' },
    });
    expect(creados).toHaveLength(3);
    expect(
      creados.map((v) => [
        v.partidaId,
        v.capacidadMinGal?.toString() ?? null,
        v.capacidadMaxGal?.toString() ?? null,
      ]),
    ).toEqual([
      [p1.id, null, '500'],
      [p2.id, null, null],
      [p4.id, '100', '200'],
    ]);
    expect(creados[1]).toMatchObject({ porTanque: false, obligatoria: true, activo: true });
    expect(creados[1]!.cantidadSugerida.toString()).toBe('1.5');

    const altas = await prisma.bitacora.findMany({
      where: {
        entidad: 'ActividadPartida',
        entidadId: { in: creados.map((v) => String(v.id)) },
        accion: 'CREAR',
      },
    });
    expect(altas).toHaveLength(3);
    expect(altas.every((b) => b.usuarioId === coordinacion.id)).toBe(true);
    expect(altas[0]!.motivo).toBe('Importación desde Excel: carga-inicial.xlsx');
    expect(altas[0]!.despues).toMatchObject({ actividadId: actividad.id, activo: true });

    // 2) Segunda carga: p1 cambia de rango y cantidad, p4 queda igual, se quita p2 y entra p3.
    const filas: Fila[] = [
      [actividad.codigo, p1.codigo, 0, 800, 3, 'Sí', 'No', 'Sí', ''],
      [actividad.codigo, p2.codigo, '', '', '', '', '', 'No', 'Ya no se usa en campo'],
      [actividad.codigo, p3.codigo, 0, 200, 1, 'Sí', 'No', 'Sí', ''],
      [actividad.codigo, p4.codigo, '100.00', 200, 2, 'Sí', 'No', 'Sí', ''],
    ];
    const simulacion = await importar(filas, true);
    expect(simulacion.body).toMatchObject({
      filas: 4,
      nuevas: 1,
      existentes: 3,
      actualizadas: 1,
      sinCambios: 1,
      inactivadas: 1,
      errores: [],
      cargado: false,
    });

    const cambios = await importar(filas, false, 'depuracion.xlsx');
    expect(cambios.body).toMatchObject({
      nuevas: 1,
      actualizadas: 1,
      inactivadas: 1,
      cargado: true,
    });

    const editado = await prisma.actividadPartida.findUniqueOrThrow({
      where: { id: creados[0]!.id },
    });
    expect(editado.capacidadMinGal?.toString()).toBe('0');
    expect(editado.capacidadMaxGal?.toString()).toBe('800');
    expect(editado.cantidadSugerida.toString()).toBe('3');
    const quitado = await prisma.actividadPartida.findUniqueOrThrow({
      where: { id: creados[1]!.id },
    });
    expect(quitado.activo).toBe(false); // se inactiva, no se borra
    expect(await prisma.actividadPartida.count({ where: { actividadId: actividad.id } })).toBe(4);

    const edicion = await prisma.bitacora.findFirstOrThrow({
      where: { entidad: 'ActividadPartida', entidadId: String(creados[0]!.id), accion: 'EDITAR' },
    });
    expect(edicion.motivo).toBe('Importación desde Excel: depuracion.xlsx');
    expect(edicion.antes).toMatchObject({
      capacidadMinGal: null,
      capacidadMaxGal: '500',
      cantidadSugerida: '1',
    });
    expect(edicion.despues).toMatchObject({
      capacidadMinGal: '0',
      capacidadMaxGal: '800',
      cantidadSugerida: '3',
    });
    const baja = await prisma.bitacora.findFirstOrThrow({
      where: {
        entidad: 'ActividadPartida',
        entidadId: String(creados[1]!.id),
        accion: 'INACTIVAR',
      },
    });
    expect(baja.antes).toEqual({ activo: true });
    expect(baja.despues).toEqual({ activo: false });
    expect(baja.motivo).toBe('Ya no se usa en campo · Importación desde Excel: depuracion.xlsx');

    // La sugerencia por capacidad ya refleja la ayuda memoria importada.
    const para600 = await request(app.getHttpServer())
      .get(`/api/actividades/${actividad.id}/sugerencias?capacidadGal=600`)
      .set(coordinacion.auth)
      .expect(200);
    expect(para600.body.map((v: { partidaId: number }) => v.partidaId)).toEqual([p1.id]);
    const para150 = await request(app.getHttpServer())
      .get(`/api/actividades/${actividad.id}/sugerencias?capacidadGal=150`)
      .set(coordinacion.auth)
      .expect(200);
    const sugeridas = (para150.body as { partidaId: number; cantidadSugerida: string }[])
      .map((v) => [v.partidaId, v.cantidadSugerida] as const)
      .sort((a, b) => a[0] - b[0]);
    expect(sugeridas).toEqual([
      [p1.id, '3'],
      [p3.id, '1'],
      [p4.id, '2'],
    ]);

    // 3) El mismo archivo otra vez no cambia nada (lo inactivo queda inactivo).
    const repetida = await importar(filas, false);
    expect(repetida.body).toMatchObject({
      nuevas: 0,
      actualizadas: 0,
      sinCambios: 4,
      inactivadas: 0,
      cargado: true,
    });

    // 4) Volver a sugerir una partida quitada crea un vínculo nuevo, como en «Agregar partida».
    const vuelta = await importar(
      [[actividad.codigo, p2.codigo, '', '', 1, 'Sí', 'No', 'Sí', '']],
      false,
    );
    expect(vuelta.body).toMatchObject({ nuevas: 1, existentes: 0, cargado: true });
    expect(
      await prisma.actividadPartida.count({
        where: { actividadId: actividad.id, partidaId: p2.id },
      }),
    ).toBe(2);
  });

  it('informa los errores por fila y, si hay alguno, no graba nada', async () => {
    const actividad = await crearActividad();
    const inactiva = await crearActividad(false);
    const partidaInactiva = await crearPartida(false);
    const [partida, p7, p8, p10, p11, p12] = [
      await crearPartida(),
      await crearPartida(),
      await crearPartida(),
      await crearPartida(),
      await crearPartida(),
      await crearPartida(),
    ];
    const filas: Fila[] = [
      /* 2 */ [actividad.codigo, partida.codigo, '', '', 1, 'Sí', 'No', 'Sí', ''], // válida
      /* 3 */ ['NO-EXISTE-AM', partida.codigo, '', '', 1, 'Sí', 'No', '', ''],
      /* 4 */ [actividad.codigo, 'NO-EXISTE-PAM', '', '', 1, 'Sí', 'No', '', ''],
      /* 5 */ [inactiva.codigo, partida.codigo, '', '', 1, 'Sí', 'No', '', ''],
      /* 6 */ [actividad.codigo, partidaInactiva.codigo, '', '', 1, 'Sí', 'No', '', ''],
      /* 7 */ [actividad.codigo, p7.codigo, 800, 500, 1, 'Sí', 'No', '', ''],
      /* 8 */ [actividad.codigo, p8.codigo, '', 100, 0, 'Sí', 'No', '', ''],
      // Repite actividad + partida de la fila 2, aunque con otro rango de capacidad.
      /* 9 */ [actividad.codigo, partida.codigo, 0, 500, 2, 'Sí', 'No', '', ''],
      /* 10 */ [actividad.codigo, p10.codigo, '', '', '', '', '', 'No', 'Motivo ficticio'],
      /* 11 */ [actividad.codigo, p11.codigo, '', '', '', '', '', 'No', ''],
      /* 12 */ [actividad.codigo, p12.codigo, '', '', 1, 'Talvez', 'No', '', ''],
    ];

    const res = await importar(filas, false);
    expect(res.body.cargado).toBe(false);
    const errores = res.body.errores as { fila: number; columna: string; mensaje: string }[];
    const de = (fila: number) => errores.filter((e) => e.fila === fila);

    expect(de(2)).toEqual([]);
    expect(de(3)).toEqual([
      expect.objectContaining({
        columna: 'Actividad',
        mensaje: expect.stringContaining('No existe'),
      }),
    ]);
    expect(de(4)).toEqual([
      expect.objectContaining({
        columna: 'Partida',
        mensaje: expect.stringContaining('No existe'),
      }),
    ]);
    expect(de(5)).toEqual([
      expect.objectContaining({
        columna: 'Actividad',
        mensaje: expect.stringContaining('inactiva'),
      }),
    ]);
    expect(de(6)).toEqual([
      expect.objectContaining({ columna: 'Partida', mensaje: expect.stringContaining('inactiva') }),
    ]);
    expect(de(7)).toEqual([
      expect.objectContaining({
        columna: 'Capacidad máx (gal)',
        mensaje: 'La capacidad mínima no puede ser mayor que la máxima',
      }),
    ]);
    expect(de(8)).toEqual([
      expect.objectContaining({
        columna: 'Cantidad sugerida',
        mensaje: 'La cantidad sugerida debe ser mayor que cero',
      }),
    ]);
    expect(de(9)).toEqual([
      expect.objectContaining({
        columna: 'Partida',
        mensaje: expect.stringMatching(/^Fila repetida.*\(fila 2\)$/),
      }),
    ]);
    expect(de(10)).toEqual([
      expect.objectContaining({
        columna: 'Activo',
        mensaje: 'La actividad no tiene esta partida en su ayuda memoria',
      }),
    ]);
    expect(de(11)).toEqual([expect.objectContaining({ columna: 'Motivo' })]);
    expect(de(12)).toEqual([expect.objectContaining({ columna: 'Por tanque' })]);

    // Todo o nada: la fila válida tampoco se grabó.
    expect(await prisma.actividadPartida.count({ where: { actividadId: actividad.id } })).toBe(0);
  });

  it('rechaza un archivo sin las columnas obligatorias', async () => {
    const archivo = await construirXlsx(['Actividad', 'Partida'], [['X', 'Y']]);
    const res = await request(app.getHttpServer())
      .post('/api/actividades/ayuda-memoria/importar?simular=true')
      .set(coordinacion.auth)
      .attach('archivo', archivo, 'incompleto.xlsx')
      .expect(201);
    const faltantes = (res.body.errores as { columna: string }[]).map((e) => e.columna);
    expect(faltantes).toEqual([
      'Capacidad mín (gal)',
      'Capacidad máx (gal)',
      'Cantidad sugerida',
      'Por tanque',
      'Obligatoria',
    ]);
  });
});
