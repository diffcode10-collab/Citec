import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Rol } from '../src/generated/prisma/enums.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { COLUMNAS_PARTIDAS, MENSAJE_RANGO } from '../src/tarifario/tarifario.service.js';
import { SIN_CAMBIOS_VIGENCIA } from '../src/tarifario/utiles.js';
import { asegurarBases, construirXlsx, crearApp, crearUsuarioConToken, unico } from './util.js';

/** REQ-062: corregir el monto, la moneda y la fecha de inicio de una tarifa o un precio. */

interface Tarifa {
  id: number;
  monto: string;
  moneda: string;
  vigenteDesde: string;
  vigenteHasta: string | null;
  referencia: string | null;
}

interface Precio {
  id: number;
  costo: string;
  moneda: string;
  vigenteDesde: string;
  vigenteHasta: string | null;
}

interface Linea {
  seccion: string;
  partidaId: number | null;
  materialId: number | null;
  moneda: string;
  costoUnitario: string;
  precioUnitario: string;
}

const dia = (texto: string) => new Date(`${texto}T00:00:00.000Z`);

describe('Corrección de tarifas y precios (REQ-062)', () => {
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

  /** Partida con tres vigencias contiguas: 10 desde ene, 12 desde mar y 14 desde jun (2026). */
  async function partidaConTresVigencias() {
    const partida = await prisma.partida.create({
      data: {
        codigo: unico('PT').toUpperCase(),
        descripcion: 'Partida ficticia con vigencias',
        unidad: 'UND',
        tarifas: {
          create: [
            {
              monto: 10,
              moneda: 'USD',
              vigenteDesde: dia('2026-01-01'),
              vigenteHasta: dia('2026-02-28'),
              referencia: 'Contrato ficticio',
            },
            {
              monto: 12,
              moneda: 'USD',
              vigenteDesde: dia('2026-03-01'),
              vigenteHasta: dia('2026-05-31'),
            },
            { monto: 14, moneda: 'USD', vigenteDesde: dia('2026-06-01') },
          ],
        },
      },
      include: { tarifas: { orderBy: { vigenteDesde: 'asc' } } },
    });
    const [primera, segunda, tercera] = partida.tarifas;
    return { id: partida.id, primera: primera!, segunda: segunda!, tercera: tercera! };
  }

  function corregirTarifa(
    partidaId: number,
    tarifaId: number,
    cuerpo: object,
    auth = coordinacion.auth,
  ) {
    return request(app.getHttpServer())
      .patch(`/api/partidas/${partidaId}/tarifas/${tarifaId}`)
      .set(auth)
      .send(cuerpo);
  }

  function corregirPrecio(
    materialId: number,
    precioId: number,
    cuerpo: object,
    auth = coordinacion.auth,
  ) {
    return request(app.getHttpServer())
      .patch(`/api/materiales/${materialId}/precios/${precioId}`)
      .set(auth)
      .send(cuerpo);
  }

  // ───────────── Tarifas de partidas ─────────────

  it('corrige el monto y la moneda y lo deja en la bitácora con el antes, el después y el motivo', async () => {
    const partida = await partidaConTresVigencias();

    const res = await corregirTarifa(partida.id, partida.segunda.id, {
      monto: '12.3456',
      moneda: 'PEN',
      motivo: 'Se cargó el monto equivocado',
    }).expect(200);

    const tarifas = res.body.tarifas as Tarifa[];
    expect(tarifas).toHaveLength(3);
    const corregida = tarifas.find((t) => t.id === partida.segunda.id)!;
    expect(corregida).toMatchObject({
      monto: '12.3456',
      moneda: 'PEN',
      vigenteDesde: '2026-03-01',
      vigenteHasta: '2026-05-31',
    });
    // Las vecinas no cambian.
    expect(tarifas.find((t) => t.id === partida.primera.id)).toMatchObject({
      monto: '10',
      vigenteHasta: '2026-02-28',
    });

    const registro = await prisma.bitacora.findFirstOrThrow({
      where: { entidad: 'Partida', entidadId: String(partida.id), accion: 'CORREGIR_TARIFA' },
    });
    expect(registro.motivo).toBe('Se cargó el monto equivocado');
    expect(registro.usuarioId).toBe(coordinacion.id);
    expect(registro.antes).toMatchObject({
      id: partida.segunda.id,
      monto: '12',
      moneda: 'USD',
      vigenteDesde: '2026-03-01',
    });
    expect(registro.despues).toMatchObject({
      id: partida.segunda.id,
      monto: '12.3456',
      moneda: 'PEN',
      vigenteDesde: '2026-03-01',
    });
    // Sin cambio de fecha no se toca la vigencia anterior.
    expect(registro.antes).not.toHaveProperty('vigenciaAnterior');

    // Nada se borra: siguen las tres vigencias.
    expect(await prisma.tarifaPartida.count({ where: { partidaId: partida.id } })).toBe(3);
  });

  it('corregir la fecha de inicio ajusta el fin de la vigencia anterior al día previo', async () => {
    const partida = await partidaConTresVigencias();

    // Antes de lo registrado.
    let res = await corregirTarifa(partida.id, partida.segunda.id, {
      vigenteDesde: '2026-02-15',
      motivo: 'La adenda rige desde mediados de febrero',
    }).expect(200);
    let tarifas = res.body.tarifas as Tarifa[];
    expect(tarifas.find((t) => t.id === partida.primera.id)!.vigenteHasta).toBe('2026-02-14');
    expect(tarifas.find((t) => t.id === partida.segunda.id)).toMatchObject({
      vigenteDesde: '2026-02-15',
      vigenteHasta: '2026-05-31',
    });

    // Después de lo registrado.
    res = await corregirTarifa(partida.id, partida.segunda.id, {
      vigenteDesde: '2026-04-01',
      motivo: 'En realidad rige desde abril',
    }).expect(200);
    tarifas = res.body.tarifas as Tarifa[];
    expect(tarifas.find((t) => t.id === partida.primera.id)!.vigenteHasta).toBe('2026-03-31');
    expect(tarifas.find((t) => t.id === partida.segunda.id)!.vigenteDesde).toBe('2026-04-01');
    expect(tarifas.find((t) => t.id === partida.tercera.id)).toMatchObject({
      vigenteDesde: '2026-06-01',
      vigenteHasta: null,
    });

    // La bitácora guarda también el ajuste de la vigencia anterior.
    const registro = await prisma.bitacora.findFirstOrThrow({
      where: { entidad: 'Partida', entidadId: String(partida.id), accion: 'CORREGIR_TARIFA' },
      orderBy: { id: 'desc' },
    });
    expect(registro.antes).toMatchObject({
      vigenteDesde: '2026-02-15',
      vigenciaAnterior: { id: partida.primera.id, vigenteHasta: '2026-02-14' },
    });
    expect(registro.despues).toMatchObject({
      vigenteDesde: '2026-04-01',
      vigenciaAnterior: { id: partida.primera.id, vigenteHasta: '2026-03-31' },
    });

    // La primera vigencia no tiene anterior: puede empezar antes.
    res = await corregirTarifa(partida.id, partida.primera.id, {
      vigenteDesde: '2025-12-01',
      motivo: 'El contrato empezó en diciembre',
    }).expect(200);
    tarifas = res.body.tarifas as Tarifa[];
    expect(tarifas.find((t) => t.id === partida.primera.id)).toMatchObject({
      vigenteDesde: '2025-12-01',
      vigenteHasta: '2026-03-31',
    });
  });

  it('rechaza un inicio que se cruza con la vigencia anterior o con la siguiente', async () => {
    const partida = await partidaConTresVigencias();
    const motivo = 'Prueba de cruce';

    for (const vigenteDesde of ['2026-01-01', '2025-12-31']) {
      const res = await corregirTarifa(partida.id, partida.segunda.id, {
        vigenteDesde,
        motivo,
      }).expect(409);
      expect(res.body.message).toContain('posterior al 2026-01-01');
    }
    for (const vigenteDesde of ['2026-06-01', '2026-07-15']) {
      const res = await corregirTarifa(partida.id, partida.segunda.id, {
        vigenteDesde,
        motivo,
      }).expect(409);
      expect(res.body.message).toContain('anterior al 2026-06-01');
    }
    // La última vigencia tampoco puede empezar el día de la anterior o antes.
    await corregirTarifa(partida.id, partida.tercera.id, {
      vigenteDesde: '2026-03-01',
      motivo,
    }).expect(409);

    // Nada cambió ni quedó en la bitácora.
    const enBd = await prisma.tarifaPartida.findMany({
      where: { partidaId: partida.id },
      orderBy: { vigenteDesde: 'asc' },
    });
    expect(enBd.map((t) => [t.vigenteDesde.toISOString().slice(0, 10), t.vigenteHasta])).toEqual([
      ['2026-01-01', dia('2026-02-28')],
      ['2026-03-01', dia('2026-05-31')],
      ['2026-06-01', null],
    ]);
    expect(
      await prisma.bitacora.count({
        where: { entidad: 'Partida', entidadId: String(partida.id), accion: 'CORREGIR_TARIFA' },
      }),
    ).toBe(0);
  });

  it('pide el motivo y rechaza un cuerpo sin cambios, con campos de más o de otra partida', async () => {
    const partida = await partidaConTresVigencias();
    const otra = await partidaConTresVigencias();

    let res = await corregirTarifa(partida.id, partida.segunda.id, { monto: 20 }).expect(400);
    expect(res.body.message).toMatch(/^motivo: Indica el motivo/);
    await corregirTarifa(partida.id, partida.segunda.id, { monto: 20, motivo: '  ab ' }).expect(
      400,
    );

    // Sin campos o con los mismos valores (12 = 12.0000) no hay nada que corregir.
    res = await corregirTarifa(partida.id, partida.segunda.id, { motivo: 'Sin cambios' }).expect(
      400,
    );
    expect(res.body.message).toBe(SIN_CAMBIOS_VIGENCIA);
    res = await corregirTarifa(partida.id, partida.segunda.id, {
      monto: '12.0000',
      moneda: 'USD',
      vigenteDesde: '2026-03-01',
      motivo: 'Mismos valores',
    }).expect(400);
    expect(res.body.message).toBe(SIN_CAMBIOS_VIGENCIA);

    // El fin de la vigencia no se envía: lo fija la siguiente.
    await corregirTarifa(partida.id, partida.segunda.id, {
      vigenteHasta: '2026-12-31',
      motivo: 'Campo de más',
    }).expect(400);
    await corregirTarifa(partida.id, partida.segunda.id, {
      monto: '-1',
      motivo: 'Monto negativo',
    }).expect(400);

    // La tarifa debe ser de la partida de la ruta.
    await corregirTarifa(partida.id, otra.segunda.id, {
      monto: 20,
      motivo: 'Tarifa de otra partida',
    }).expect(404);
  });

  it('solo Gerencia y Coordinación corrigen tarifas y precios', async () => {
    const partida = await partidaConTresVigencias();
    const material = await prisma.material.create({
      data: {
        codigo: unico('MT').toUpperCase(),
        descripcion: 'Material ficticio',
        unidad: 'UND',
        precios: { create: { costo: 5, moneda: 'PEN', vigenteDesde: dia('2026-01-01') } },
      },
      include: { precios: true },
    });
    const precioId = material.precios[0]!.id;

    for (const rol of [Rol.ANALISTA, Rol.SUPERVISOR, Rol.ADMINISTRACION, Rol.SOMA]) {
      const usuario = await crearUsuarioConToken(app, prisma, rol);
      await corregirTarifa(
        partida.id,
        partida.segunda.id,
        { monto: 99, motivo: 'Sin permiso' },
        usuario.auth,
      ).expect(403);
      await corregirPrecio(
        material.id,
        precioId,
        { costo: 99, motivo: 'Sin permiso' },
        usuario.auth,
      ).expect(403);
    }

    const gerencia = await crearUsuarioConToken(app, prisma, Rol.GERENCIA);
    await corregirTarifa(
      partida.id,
      partida.segunda.id,
      { monto: 13, motivo: 'Gerencia corrige' },
      gerencia.auth,
    ).expect(200);
    await corregirPrecio(
      material.id,
      precioId,
      { costo: 6, motivo: 'Gerencia corrige' },
      gerencia.auth,
    ).expect(200);
  });

  // ───────────── Precios de materiales ─────────────

  it('corrige el costo, la moneda y la fecha de un precio con las mismas reglas', async () => {
    const material = await prisma.material.create({
      data: {
        codigo: unico('MT').toUpperCase(),
        descripcion: 'Material ficticio con vigencias',
        unidad: 'UND',
        precios: {
          create: [
            {
              costo: 20,
              moneda: 'PEN',
              vigenteDesde: dia('2026-01-01'),
              vigenteHasta: dia('2026-04-30'),
            },
            { costo: 22, moneda: 'PEN', vigenteDesde: dia('2026-05-01') },
          ],
        },
      },
      include: { precios: { orderBy: { vigenteDesde: 'asc' } } },
    });
    const [primero, segundo] = material.precios;

    const res = await corregirPrecio(material.id, segundo!.id, {
      costo: '21.5',
      moneda: 'USD',
      vigenteDesde: '2026-03-15',
      motivo: 'El proveedor cambió el precio en marzo',
    }).expect(200);
    const precios = res.body.precios as Precio[];
    expect(precios.find((p) => p.id === primero!.id)).toMatchObject({
      costo: '20',
      vigenteHasta: '2026-03-14',
    });
    expect(precios.find((p) => p.id === segundo!.id)).toMatchObject({
      costo: '21.5',
      moneda: 'USD',
      vigenteDesde: '2026-03-15',
      vigenteHasta: null,
    });

    const registro = await prisma.bitacora.findFirstOrThrow({
      where: { entidad: 'Material', entidadId: String(material.id), accion: 'CORREGIR_PRECIO' },
    });
    expect(registro.motivo).toBe('El proveedor cambió el precio en marzo');
    expect(registro.antes).toMatchObject({
      costo: '22',
      moneda: 'PEN',
      vigenteDesde: '2026-05-01',
      vigenciaAnterior: { vigenteHasta: '2026-04-30' },
    });
    expect(registro.despues).toMatchObject({
      costo: '21.5',
      moneda: 'USD',
      vigenteDesde: '2026-03-15',
      vigenciaAnterior: { vigenteHasta: '2026-03-14' },
    });

    // Cruces, motivo, sin cambios y campos de más.
    await corregirPrecio(material.id, segundo!.id, {
      vigenteDesde: '2026-01-01',
      motivo: 'Cruce con la anterior',
    }).expect(409);
    await corregirPrecio(material.id, primero!.id, {
      vigenteDesde: '2026-03-15',
      motivo: 'Cruce con la siguiente',
    }).expect(409);
    await corregirPrecio(material.id, segundo!.id, { costo: 30 }).expect(400);
    const sinCambios = await corregirPrecio(material.id, segundo!.id, {
      costo: '21.5000',
      motivo: 'Mismo costo',
    }).expect(400);
    expect(sinCambios.body.message).toBe(SIN_CAMBIOS_VIGENCIA);
    await corregirPrecio(material.id, segundo!.id, {
      referencia: 'No aplica a materiales',
      motivo: 'Campo de más',
    }).expect(400);
    expect(await prisma.precioMaterial.count({ where: { materialId: material.id } })).toBe(2);
  });

  // ───────────── Lo ya valorizado no cambia ─────────────

  describe('valorizaciones', () => {
    let bases: Record<'CTN' | 'CTL' | 'CTS', number>;

    beforeAll(async () => {
      bases = await asegurarBases(prisma);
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
        where: { fecha: dia('2026-01-01') },
        update: {},
        create: { fecha: dia('2026-01-01'), compra: 3.7, venta: 3.8, fuente: 'MANUAL' },
      });
    });

    async function crearServicio() {
      const instalacion = await prisma.instalacion.create({
        data: { numero: unico('INS'), razonSocial: 'Cliente ficticio', baseId: bases.CTL },
      });
      const actividad = await prisma.actividadPrincipal.create({
        data: { codigo: unico('ACT').toUpperCase(), nombre: 'Actividad ficticia' },
      });
      const servicio = await prisma.servicio.create({
        data: {
          instalacionId: instalacion.id,
          baseId: bases.CTL,
          actividadId: actividad.id,
          codigoActa: unico('ACTA').toUpperCase(),
          fechaAsignacion: dia('2026-11-01'),
          fechaLimite: dia('2026-12-31'),
        },
      });
      return servicio.id;
    }

    async function abrirVersion() {
      const servicioId = await crearServicio();
      const version = await request(app.getHttpServer())
        .post(`/api/servicios/${servicioId}/valorizacion`)
        .set(coordinacion.auth)
        .send({})
        .expect(201);
      return version.body.id as number;
    }

    function agregarLinea(versionId: number, cuerpo: object) {
      return request(app.getHttpServer())
        .post(`/api/valorizaciones/${versionId}/lineas`)
        .set(coordinacion.auth)
        .send(cuerpo)
        .expect(201);
    }

    async function leerVersion(versionId: number) {
      const res = await request(app.getHttpServer())
        .get(`/api/valorizaciones/${versionId}`)
        .set(coordinacion.auth)
        .expect(200);
      return res.body as { estado: string; ingresoUsd: string; costoUsd: string; lineas: Linea[] };
    }

    async function partidaYMaterial() {
      const partida = await prisma.partida.create({
        data: {
          codigo: unico('PT').toUpperCase(),
          descripcion: 'Partida ficticia valorizada',
          unidad: 'UND',
          tarifas: { create: { monto: 10, moneda: 'USD', vigenteDesde: dia('2026-01-01') } },
        },
        include: { tarifas: true },
      });
      const material = await prisma.material.create({
        data: {
          codigo: unico('MT').toUpperCase(),
          descripcion: 'Material ficticio valorizado',
          unidad: 'UND',
          precios: { create: { costo: 20, moneda: 'USD', vigenteDesde: dia('2026-01-01') } },
        },
        include: { precios: true },
      });
      return {
        partidaId: partida.id,
        tarifaId: partida.tarifas[0]!.id,
        materialId: material.id,
        precioId: material.precios[0]!.id,
      };
    }

    it('una valorización cerrada conserva la tarifa y el costo con que se calculó', async () => {
      const { partidaId, tarifaId, materialId, precioId } = await partidaYMaterial();
      const versionId = await abrirVersion();
      await agregarLinea(versionId, {
        seccion: 'ACTIVIDAD_SECUNDARIA',
        descripcion: 'Partida',
        cantidad: 2,
        partidaId,
      });
      await agregarLinea(versionId, {
        seccion: 'SUMINISTRO',
        descripcion: 'Material',
        cantidad: 1,
        materialId,
      });
      await request(app.getHttpServer())
        .post(`/api/valorizaciones/${versionId}/cerrar`)
        .set(coordinacion.auth)
        .send({})
        .expect(201);
      const antes = await leerVersion(versionId);
      expect(antes.estado).toBe('PRELIMINAR');

      await corregirTarifa(partidaId, tarifaId, {
        monto: 15,
        vigenteDesde: '2025-06-01',
        motivo: 'Tarifa mal cargada',
      }).expect(200);
      await corregirPrecio(materialId, precioId, {
        costo: 30,
        moneda: 'PEN',
        motivo: 'Costo mal cargado',
      }).expect(200);

      const despues = await leerVersion(versionId);
      expect(despues.lineas).toEqual(antes.lineas);
      expect(despues.ingresoUsd).toBe(antes.ingresoUsd);
      expect(despues.costoUsd).toBe(antes.costoUsd);
      const partida = despues.lineas.find((l) => l.partidaId === partidaId)!;
      const material = despues.lineas.find((l) => l.materialId === materialId)!;
      expect(Number(partida.precioUnitario)).toBe(10);
      expect(Number(material.costoUnitario)).toBe(20);
      expect(material.moneda).toBe('USD');
    });

    it('en una versión abierta, las líneas ya agregadas tampoco cambian; las nuevas usan lo corregido', async () => {
      const { partidaId, tarifaId } = await partidaYMaterial();
      const versionId = await abrirVersion();
      await agregarLinea(versionId, {
        seccion: 'ACTIVIDAD_SECUNDARIA',
        descripcion: 'Antes de corregir',
        cantidad: 1,
        partidaId,
      });

      await corregirTarifa(partidaId, tarifaId, { monto: 15, motivo: 'Tarifa mal cargada' }).expect(
        200,
      );
      await agregarLinea(versionId, {
        seccion: 'ACTIVIDAD_SECUNDARIA',
        descripcion: 'Después de corregir',
        cantidad: 1,
        partidaId,
      });

      const version = await leerVersion(versionId);
      const precios = version.lineas.map((l) => Number(l.precioUnitario));
      expect(precios).toEqual([10, 15]);
    });
  });

  // ───────────── Mensaje del rango de capacidades (Zod 4) ─────────────

  it('el rango de capacidades inválido avisa con su mensaje al editar y al importar', async () => {
    const partida = await prisma.partida.create({
      data: {
        codigo: unico('PT').toUpperCase(),
        descripcion: 'Partida ficticia con rango',
        unidad: 'UND',
        capacidadMaxGal: 100,
      },
    });
    // Solo la mínima: el cruce con la máxima guardada lo detecta el servicio.
    const editar = await request(app.getHttpServer())
      .patch(`/api/partidas/${partida.id}`)
      .set(coordinacion.auth)
      .send({ capacidadMinGal: 500 })
      .expect(400);
    expect(editar.body.message).toBe(MENSAJE_RANGO);

    const archivo = await construirXlsx(COLUMNAS_PARTIDAS, [
      [
        unico('PT').toUpperCase(),
        'Partida con rango invertido',
        'UND',
        500,
        100,
        'Sí',
        10,
        'USD',
        '2026-01-01',
      ],
    ]);
    const importar = await request(app.getHttpServer())
      .post('/api/partidas/importar?simular=true')
      .set(coordinacion.auth)
      .attach('archivo', archivo, 'partidas.xlsx')
      .expect(201);
    expect(importar.body.errores).toEqual([
      expect.objectContaining({ columna: 'Capacidad máx (gal)', mensaje: MENSAJE_RANGO }),
    ]);
  });
});
