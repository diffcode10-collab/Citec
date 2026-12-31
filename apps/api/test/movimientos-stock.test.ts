/**
 * REQ-116: movimientos de almacén. El stock es el último conteo más los ingresos y devoluciones y
 * menos las salidas posteriores; la salida parte del requerimiento del servicio; no sale más de
 * lo que hay sin motivo; lo errado se anula; y el pedido sugerido cubre lo requerido y el mínimo.
 */
import { INestApplication } from '@nestjs/common';
import ExcelJS from 'exceljs';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sumarDias } from '@citec/shared';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { hoyEnLima } from '../src/tipo-cambio/tipo-cambio.module.js';
import { COLUMNAS_INGRESOS } from '../src/stock/movimientos.service.js';
import { construirXlsx, crearApp, crearUsuarioConToken, unico } from './util.js';

type Usuario = Awaited<ReturnType<typeof crearUsuarioConToken>>;

const fecha = (dia: string) => new Date(`${dia}T00:00:00.000Z`);

describe('Movimientos de almacén (REQ-116)', { timeout: 60_000 }, () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let baseId: number;
  let analista: Usuario;
  const hoy = hoyEnLima();
  const ayer = sumarDias(hoy, -1);

  beforeAll(async () => {
    ({ app, prisma } = await crearApp());
    baseId = (
      await prisma.base.create({
        data: { codigo: unico('M').toUpperCase().slice(-10), nombre: 'Base ficticia' },
      })
    ).id;
    analista = await crearUsuarioConToken(app, prisma, 'ANALISTA', [baseId]);
  });

  afterAll(async () => {
    await app.close();
  });

  const http = () => request(app.getHttpServer());
  const get = (ruta: string, usuario = analista) => http().get(`/api${ruta}`).set(usuario.auth);
  const mover = (cuerpo: object, usuario = analista) =>
    http()
      .post('/api/stock-materiales/movimientos')
      .set(usuario.auth)
      .send({ fecha: hoy, ...cuerpo });
  const anular = (id: number, motivo = 'Error de digitación') =>
    http()
      .post(`/api/stock-materiales/movimientos/${id}/anular`)
      .set(analista.auth)
      .send({ motivo });
  const contar = (materialId: number, cantidad: number, fechaConteo = hoy) =>
    http()
      .post('/api/stock-materiales/conteos')
      .set(analista.auth)
      .send({ materialId, baseId, cantidad: String(cantidad), fechaConteo })
      .expect(201);
  const stockDe = async (materialId: number) => {
    const { body } = await get(`/stock-materiales?materialId=${materialId}`).expect(200);
    return body[0]?.stock ?? null;
  };

  const crearMaterial = (costo?: number) =>
    prisma.material.create({
      data: {
        codigo: unico('MV').toUpperCase(),
        descripcion: `Material ficticio ${unico('x')}`,
        unidad: 'UND',
        ...(costo !== undefined && {
          precios: { create: { costo, moneda: 'USD', vigenteDesde: fecha('2020-01-01') } },
        }),
      },
    });

  /** Servicio programado cuyo kit pide `cantidad` del material. */
  async function crearServicio(materialId: number, cantidad: number, dia = sumarDias(hoy, 1)) {
    const actividad = await prisma.actividadPrincipal.create({
      data: {
        codigo: unico('KIT').toUpperCase(),
        nombre: 'Con kit',
        kitMateriales: { create: { materialId, cantidadPorTanque: cantidad, facturable: true } },
      },
    });
    const instalacion = await prisma.instalacion.create({
      data: { numero: unico('INS'), razonSocial: 'Cliente ficticio', baseId },
    });
    return (
      await prisma.servicio.create({
        data: {
          instalacionId: instalacion.id,
          baseId,
          actividadId: actividad.id,
          codigoActa: unico('ACTA').toUpperCase(),
          fechaAsignacion: fecha(sumarDias(hoy, -10)),
          estado: 'PROGRAMADO',
          fechaProgramada: fecha(dia),
          dias: {
            create: { numero: 1, fecha: fecha(dia), horaInicio: '08:00', horaFin: '12:00' },
          },
        },
      })
    ).id;
  }

  it('el stock es el último conteo con los movimientos posteriores', async () => {
    const { id: materialId } = await crearMaterial();
    const servicioId = await crearServicio(materialId, 4);
    const linea = (cantidad: string) => [{ materialId, cantidad }];
    // Sin conteo, cuenta lo que ingresó.
    await mover({ tipo: 'INGRESO', baseId, lineas: linea('3') }).expect(201);
    expect(await stockDe(materialId)).toBe('3');
    // El conteo de hoy ya incluye ese ingreso.
    await contar(materialId, 10);
    expect(await stockDe(materialId)).toBe('10');
    await mover({ tipo: 'SALIDA', servicioId, lineas: linea('4') }).expect(201);
    await mover({ tipo: 'DEVOLUCION', servicioId, lineas: linea('1.5') }).expect(201);
    await mover({ tipo: 'INGRESO', baseId, lineas: linea('2') }).expect(201);
    expect(await stockDe(materialId)).toBe('9.5');
    // Uno con fecha anterior al conteo no lo cambia, y se avisa.
    const anterior = await mover({
      tipo: 'INGRESO',
      baseId,
      fecha: ayer,
      lineas: linea('50'),
    }).expect(201);
    expect(anterior.body.advertencias[0]).toContain('no cambia el stock');
    expect(await stockDe(materialId)).toBe('9.5');
    // Al volver a contar, manda el conteo nuevo.
    await contar(materialId, 7);
    expect(await stockDe(materialId)).toBe('7');
  });

  it('la salida parte de lo requerido y lo entregado deja de pedirse', async () => {
    const material = await crearMaterial();
    const servicioId = await crearServicio(material.id, 5);
    await contar(material.id, 5);
    const antes = await get(`/stock-materiales/servicios/${servicioId}`).expect(200);
    expect(antes.body.lineas).toMatchObject([
      { materialId: material.id, requerido: '5', entregado: '0', pendiente: '5', stock: '5' },
    ]);
    const rango = `baseId=${baseId}&desde=${hoy}&hasta=${sumarDias(hoy, 3)}`;
    const entrega = async () => {
      const { body } = await get(`/stock-materiales/entregas?${rango}`).expect(200);
      return body.find((s: { id: number }) => s.id === servicioId);
    };
    expect(await entrega()).toMatchObject({ estado: 'POR_ENTREGAR', pendientes: 1 });

    const salida = (cantidad: string) =>
      mover({ tipo: 'SALIDA', servicioId, lineas: [{ materialId: material.id, cantidad }] });
    await salida('3').expect(201);
    expect(await entrega()).toMatchObject({ estado: 'PARCIAL', pendientes: 1 });
    // Quedan 2 en almacén y faltan 2: no falta nada, aunque el servicio pedía 5.
    const itemDe = async () => {
      const { body } = await get(`/requerimiento-materiales?${rango}`).expect(200);
      return body.items.find((i: { materialId: number }) => i.materialId === material.id);
    };
    expect(await itemDe()).toMatchObject({ cantidadTotal: '2', stockBase: '2', faltante: '0' });
    await salida('2').expect(201);
    expect(await entrega()).toMatchObject({ estado: 'ENTREGADO', pendientes: 0 });
    expect(await itemDe()).toBeUndefined();
    const dia = await get(
      `/programacion/material-del-dia?baseId=${baseId}&fecha=${sumarDias(hoy, 1)}`,
    ).expect(200);
    expect(dia.body.find((m: { servicioId: number }) => m.servicioId === servicioId)).toMatchObject(
      {
        estado: 'COMPLETO',
      },
    );
    const despues = await get(`/stock-materiales/servicios/${servicioId}`).expect(200);
    expect(despues.body.lineas).toMatchObject([{ requerido: '5', entregado: '5', pendiente: '0' }]);
    expect(despues.body.movimientos).toHaveLength(2);
  });

  it('no saca más de lo que hay sin motivo ni devuelve más de lo que se llevó', async () => {
    const { id: materialId } = await crearMaterial();
    const servicioId = await crearServicio(materialId, 2);
    await contar(materialId, 1);
    const salida = { tipo: 'SALIDA', servicioId, lineas: [{ materialId, cantidad: '2' }] };
    const rechazo = await mover(salida).expect(400);
    expect(rechazo.body.errores[0]).toMatchObject({ campo: 'motivo' });
    expect(await stockDe(materialId)).toBe('1');
    await mover({ ...salida, motivo: 'Había uno más en el camión' }).expect(201);
    expect(await stockDe(materialId)).toBe('-1');
    const devolucion = await mover({
      tipo: 'DEVOLUCION',
      servicioId,
      lineas: [{ materialId, cantidad: '3' }],
    }).expect(400);
    expect(devolucion.body.message).toContain('se llevó 2');
  });

  it('dos salidas a la vez no sacan lo mismo', async () => {
    const { id: materialId } = await crearMaterial();
    const servicioId = await crearServicio(materialId, 5);
    await contar(materialId, 5);
    const salida = () =>
      mover({ tipo: 'SALIDA', servicioId, lineas: [{ materialId, cantidad: '5' }] });
    const estados = (await Promise.all([salida(), salida()])).map((r) => r.status).sort();
    expect(estados).toEqual([201, 400]);
    expect(await stockDe(materialId)).toBe('0');
  });

  it('un movimiento errado se anula con motivo y queda en la bitácora', async () => {
    const { id: materialId } = await crearMaterial();
    const servicioId = await crearServicio(materialId, 5);
    await contar(materialId, 5);
    const lineas = (cantidad: string) => [{ materialId, cantidad }];
    const salida = (await mover({ tipo: 'SALIDA', servicioId, lineas: lineas('4') }).expect(201))
      .body.movimientos[0].id;
    const vuelta = (
      await mover({ tipo: 'DEVOLUCION', servicioId, lineas: lineas('1') }).expect(201)
    ).body.movimientos[0].id;
    // Sin la salida, la devolución quedaría sin sustento.
    await anular(salida).expect(409);
    await anular(vuelta).expect(201);
    await anular(salida, '').expect(400);
    await anular(salida).expect(201);
    await anular(salida).expect(409);
    expect(await stockDe(materialId)).toBe('5');
    const { body } = await get(`/stock-materiales/movimientos?materialId=${materialId}`).expect(
      200,
    );
    expect(body).toHaveLength(2);
    expect(body[1]).toMatchObject({ id: salida, motivoAnulacion: 'Error de digitación' });
    expect(
      await prisma.bitacora.count({
        where: { entidad: 'MovimientoStock', entidadId: String(salida) },
      }),
    ).toBe(2);
  });

  it('el pedido sugerido cubre lo requerido y repone el mínimo', async () => {
    const pedido = await crearMaterial(2);
    const soloMinimo = await crearMaterial();
    const sobra = await crearMaterial();
    await crearServicio(pedido.id, 6);
    await crearServicio(sobra.id, 1);
    await contar(pedido.id, 4);
    await contar(soloMinimo.id, 1);
    await contar(sobra.id, 9);
    for (const [materialId, minimo] of [
      [pedido.id, 3],
      [soloMinimo.id, 5],
      [sobra.id, 2],
    ] as const) {
      await prisma.stockMinimo.create({ data: { materialId, baseId, minimo } });
    }
    const { body } = await get(
      `/requerimiento-materiales/pedido?baseId=${baseId}&desde=${hoy}&hasta=${sumarDias(hoy, 3)}`,
    ).expect(200);
    const de = (id: number) => body.lineas.find((l: { materialId: number }) => l.materialId === id);
    // 6 requeridos + 3 de mínimo − 4 en stock.
    expect(de(pedido.id)).toMatchObject({ pedir: '5', valorUsd: '10' });
    expect(de(soloMinimo.id)).toMatchObject({ requerido: '0', pedir: '4', valorUsd: null });
    expect(de(sobra.id)).toBeUndefined();
  });

  describe('importación de ingresos (REQ-157)', () => {
    type Fila = (string | number | null)[];
    const importar = async (filas: Fila[], simular?: boolean, usuario = analista) =>
      (
        await http()
          .post(
            `/api/stock-materiales/movimientos/importar${simular === undefined ? '' : `?simular=${simular}`}`,
          )
          .set(usuario.auth)
          .attach('archivo', await construirXlsx(COLUMNAS_INGRESOS, filas), 'ingresos.xlsx')
          .expect(201)
      ).body;
    const crearBase = async () => {
      const codigo = unico('B').toUpperCase().slice(-10);
      return prisma.base.create({ data: { codigo, nombre: `Sede ${codigo} Ñandú` } });
    };

    it('un solo archivo registra los ingresos de varias bases y no los repite', async () => {
      const [norte, sur] = [await crearBase(), await crearBase()];
      const usuario = await crearUsuarioConToken(app, prisma, 'ANALISTA', [norte.id, sur.id]);
      const [a, b] = [await crearMaterial(), await crearMaterial()];
      const filas: Fila[] = [
        // La base va con su código o con su nombre, sin importar tildes ni mayúsculas.
        [hoy, norte.codigo.toLowerCase(), a.codigo, 10, 'Guía 001'],
        [hoy, sur.nombre.toUpperCase().replace('Ú', 'U'), a.codigo.toLowerCase(), 4.5, 'Guía 002'],
        [hoy, sur.codigo, b.codigo, 2, null],
      ];
      const stock = async (materialId: number) => {
        const { body } = await get(`/stock-materiales?materialId=${materialId}`, usuario);
        return Object.fromEntries(
          body.map((e: { baseId: number; stock: string }) => [e.baseId, e.stock]),
        );
      };

      // Si no se indica, solo simula.
      const simulado = await importar(filas, undefined, usuario);
      expect(simulado).toMatchObject({
        filas: 3,
        nuevas: 3,
        existentes: 0,
        antesDelConteo: 0,
        porBase: [
          { base: norte.nombre, ingresos: 1 },
          { base: sur.nombre, ingresos: 2 },
        ],
        errores: [],
        simulado: true,
        cargado: false,
      });
      expect(await prisma.movimientoStock.count({ where: { materialId: a.id } })).toBe(0);

      expect(await importar(filas, false, usuario)).toMatchObject({ nuevas: 3, cargado: true });
      expect(await stock(a.id)).toEqual({ [norte.id]: '10', [sur.id]: '4.5' });
      const [registrado] = await prisma.movimientoStock.findMany({
        where: { materialId: a.id, baseId: norte.id },
      });
      expect(registrado).toMatchObject({ tipo: 'INGRESO', referencia: 'Guía 001' });
      const [bitacora] = await prisma.bitacora.findMany({
        where: { entidad: 'MovimientoStock', entidadId: String(registrado!.id) },
      });
      expect(bitacora!.motivo).toBe('Importación desde Excel: ingresos.xlsx');

      // El mismo archivo con una fila nueva: solo entra la nueva.
      const otra: Fila[] = [...filas, [ayer, norte.codigo, b.codigo, 1, 'Guía 003']];
      expect(await importar(otra, false, usuario)).toMatchObject({ nuevas: 1, existentes: 3 });
      expect(await stock(a.id)).toEqual({ [norte.id]: '10', [sur.id]: '4.5' });

      // La misma guía con otra cantidad es un error de digitación, no otro ingreso.
      const cambiado = await importar(
        [[hoy, norte.codigo, a.codigo, 12, 'guia 001']],
        false,
        usuario,
      );
      expect(cambiado).toMatchObject({ nuevas: 0, existentes: 0, cargado: false });
      expect(cambiado.errores).toMatchObject([{ fila: 2, columna: 'Cantidad' }]);

      // Lo anulado ya no cuenta: se puede volver a cargar.
      await http()
        .post(`/api/stock-materiales/movimientos/${registrado!.id}/anular`)
        .set(usuario.auth)
        .send({ motivo: 'Error de digitación' })
        .expect(201);
      expect(await importar([filas[0]!], false, usuario)).toMatchObject({ nuevas: 1 });
    });

    it('avisa los de fecha anterior al último conteo', async () => {
      const material = await crearMaterial();
      await contar(material.id, 7);
      const base = await prisma.base.findUniqueOrThrow({ where: { id: baseId } });
      expect(await importar([[ayer, base.codigo, material.codigo, 3, null]], false)).toMatchObject({
        nuevas: 1,
        antesDelConteo: 1,
        cargado: true,
      });
      expect(await stockDe(material.id)).toBe('7');
    });

    it('con un error no graba nada y dice la fila', async () => {
      const [material, inactivo] = [await crearMaterial(), await crearMaterial()];
      await prisma.material.update({ where: { id: inactivo.id }, data: { activo: false } });
      const base = await prisma.base.findUniqueOrThrow({ where: { id: baseId } });
      const ajena = await crearBase();
      const res = await importar(
        [
          [hoy, base.codigo, material.codigo, 5, 'G-1'],
          [hoy, base.codigo, material.codigo, 6, 'g-1'],
          [sumarDias(hoy, 1), base.codigo, material.codigo, 1, null],
          [hoy, 'Marte', material.codigo, 1, null],
          [hoy, ajena.codigo, material.codigo, 1, null],
          [hoy, base.codigo, 'NO-EXISTE', 1, null],
          [hoy, base.codigo, inactivo.codigo, 1, null],
          [ayer, base.codigo, material.codigo, 0, null],
          [null, base.codigo, material.codigo, -2, null],
        ],
        false,
      );
      expect(res).toMatchObject({ filas: 9, nuevas: 1, cargado: false });
      expect(
        res.errores.map((e: { fila: number; columna: string }) => `${e.fila} ${e.columna}`),
      ).toEqual([
        '3 Material',
        '4 Fecha',
        '5 Base',
        '6 Base',
        '7 Material',
        '8 Material',
        '9 Cantidad',
        '10 Fecha',
        '10 Cantidad',
      ]);
      expect(await prisma.movimientoStock.count({ where: { materialId: material.id } })).toBe(0);
    });

    it('la plantilla se puede llenar y volver a subir, y trae los materiales activos', async () => {
      const material = await crearMaterial();
      const { body } = await get('/stock-materiales/movimientos/plantilla')
        .buffer(true)
        .parse((res, listo) => {
          const partes: Buffer[] = [];
          res.on('data', (parte: Buffer) => partes.push(parte));
          res.on('end', () => listo(null, Buffer.concat(partes)));
        })
        .expect(200);
      const libro = new ExcelJS.Workbook();
      await libro.xlsx.load(body as unknown as ExcelJS.Buffer);
      expect(libro.worksheets.map((h) => h.name)).toEqual(['Ingresos', 'Materiales']);
      const codigos = libro.getWorksheet('Materiales')!.getColumn(1).values;
      expect(codigos).toContain(material.codigo);
      const soma = await crearUsuarioConToken(app, prisma, 'SOMA', [baseId]);
      await get('/stock-materiales/movimientos/plantilla', soma).expect(403);
      await http()
        .post('/api/stock-materiales/movimientos/importar')
        .set(soma.auth)
        .attach('archivo', body as Buffer, 'ingresos.xlsx')
        .expect(403);
    });
  });

  it('valida la entrada, los roles y las bases', async () => {
    const { id: materialId } = await crearMaterial();
    const servicioId = await crearServicio(materialId, 1);
    const lineas = [{ materialId, cantidad: '1' }];
    await mover({ tipo: 'SALIDA', lineas }).expect(400);
    await mover({ tipo: 'INGRESO', lineas }).expect(400);
    await mover({ tipo: 'INGRESO', baseId, lineas: [] }).expect(400);
    await mover({ tipo: 'INGRESO', baseId, lineas: [...lineas, ...lineas] }).expect(400);
    await mover({ tipo: 'INGRESO', baseId, lineas: [{ materialId, cantidad: '0' }] }).expect(400);
    await mover({ tipo: 'INGRESO', baseId, lineas, fecha: sumarDias(hoy, 1) }).expect(400);
    const soma = await crearUsuarioConToken(app, prisma, 'SOMA', [baseId]);
    await get('/stock-materiales/movimientos', soma).expect(403);
    const otra = await prisma.base.create({
      data: { codigo: unico('O').toUpperCase().slice(-10), nombre: 'Otra base ficticia' },
    });
    const ajeno = await crearUsuarioConToken(app, prisma, 'ANALISTA', [otra.id]);
    await mover({ tipo: 'INGRESO', baseId, lineas }, ajeno).expect(403);
    await mover({ tipo: 'SALIDA', servicioId, lineas }, ajeno).expect(403);
    await get(`/stock-materiales/servicios/${servicioId}`, ajeno).expect(404);
    const { body } = await get('/stock-materiales/movimientos', ajeno).expect(200);
    expect(body).toEqual([]);
    const rango = `desde=${hoy}&hasta=${sumarDias(hoy, 3)}`;
    expect((await get(`/stock-materiales/entregas?${rango}`, ajeno).expect(200)).body).toEqual([]);
    const pedido = await get(`/requerimiento-materiales/pedido?${rango}`, ajeno).expect(200);
    expect(pedido.body.lineas).toEqual([]);
  });
});
