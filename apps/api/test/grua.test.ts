/**
 * REQ-118: marca de grúa por regla (actividad, tipo de tanque y capacidad), corrección con motivo
 * y cuadro comparativo de cotizaciones.
 */
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { crearApp, crearUsuarioConToken, unico } from './util.js';

type Usuario = Awaited<ReturnType<typeof crearUsuarioConToken>>;

describe('Grúa y cotizaciones (REQ-118)', { timeout: 60_000 }, () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let baseId: number;
  let actividadId: number;
  let tipoTanqueId: number;
  let analista: Usuario;
  let coordinacion: Usuario;

  beforeAll(async () => {
    ({ app, prisma } = await crearApp());
    baseId = (
      await prisma.base.create({
        data: { codigo: unico('G').toUpperCase().slice(-10), nombre: 'Base ficticia' },
      })
    ).id;
    actividadId = (
      await prisma.actividadPrincipal.create({
        data: { codigo: unico('ROT').toUpperCase(), nombre: 'Rotación ficticia' },
      })
    ).id;
    tipoTanqueId = (
      await prisma.catalogoItem.create({
        data: { tipo: 'TIPO_TANQUE', codigo: unico('AER').toUpperCase(), nombre: 'Aéreo ficticio' },
      })
    ).id;
    analista = await crearUsuarioConToken(app, prisma, 'ANALISTA', [baseId]);
    coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
  });

  afterAll(async () => {
    await app.close();
  });

  const pedir = (
    metodo: 'get' | 'post' | 'put' | 'patch',
    ruta: string,
    cuerpo?: object,
    usuario = analista,
  ) => {
    const peticion = request(app.getHttpServer())[metodo](`/api${ruta}`).set(usuario.auth);
    return cuerpo ? peticion.send(cuerpo) : peticion;
  };

  async function crearServicio(capacidadGal: number | null, horas?: number) {
    const instalacion = await prisma.instalacion.create({
      data: {
        numero: unico('INS'),
        razonSocial: 'Cliente ficticio',
        baseId,
        ...(capacidadGal !== null && {
          tanques: { create: { serie: unico('T'), capacidadGal, tipoId: tipoTanqueId } },
        }),
      },
    });
    return (
      await prisma.servicio.create({
        data: {
          instalacionId: instalacion.id,
          baseId,
          actividadId,
          codigoActa: unico('ACTA').toUpperCase(),
          fechaAsignacion: new Date('2026-12-01T00:00:00.000Z'),
          duracionHoras: horas ?? null,
        },
      })
    ).id;
  }

  it('la regla marca el servicio, el analista la corrige con motivo y puede volver', async () => {
    const grande = await crearServicio(1000);
    const chico = await crearServicio(250);
    const sinTanque = await crearServicio(null);
    const regla = { actividadId, tipoTanqueId, capacidadMinGal: '500' };
    await pedir('post', '/reglas-grua', regla).expect(403);
    await pedir('post', '/reglas-grua', {}, coordinacion).expect(400);
    const creada = await pedir('post', '/reglas-grua', regla, coordinacion).expect(201);

    const necesidad = async (id: number) =>
      (await pedir('get', `/servicios/${id}/grua`).expect(200)).body.necesidad;
    expect(await necesidad(grande)).toBe('SI');
    expect(await necesidad(chico)).toBe('NO');
    expect(await necesidad(sinTanque)).toBe('FALTA_DATO');
    const bolsa = await pedir('get', `/servicios?baseId=${baseId}&porPagina=100`).expect(200);
    const enBolsa = (id: number) => bolsa.body.datos.find((s: { id: number }) => s.id === id);
    expect(enBolsa(grande).necesitaGrua).toBe(true);
    expect(enBolsa(chico).necesitaGrua).toBe(false);

    await pedir('put', `/servicios/${chico}/grua`, { necesita: true }).expect(400);
    const corregido = await pedir('put', `/servicios/${chico}/grua`, {
      necesita: true,
      motivo: 'Está en una azotea',
    }).expect(200);
    expect(corregido.body).toMatchObject({
      necesidad: 'SI',
      segunRegla: 'NO',
      corregida: true,
      motivo: 'Está en una azotea',
    });
    expect((await pedir('get', `/servicios/${chico}`).expect(200)).body.necesitaGrua).toBe(true);
    await pedir('put', `/servicios/${chico}/grua`, {
      necesita: null,
      motivo: 'Ya no aplica',
    }).expect(200);
    expect(await necesidad(chico)).toBe('NO');

    await pedir(
      'patch',
      `/reglas-grua/${creada.body.id}`,
      { actividadId, capacidadMinGal: '200' },
      coordinacion,
    ).expect(200);
    expect(await necesidad(chico)).toBe('SI');
    await pedir(
      'post',
      `/reglas-grua/${creada.body.id}/inactivar`,
      { motivo: 'Prueba' },
      coordinacion,
    ).expect(201);
    expect(await necesidad(chico)).not.toBe('SI');
  });

  it('compara las cotizaciones para las horas del trabajo y registra la elegida', async () => {
    const id = await crearServicio(1000, 6);
    const cotizar = (datos: object) =>
      pedir('post', `/servicios/${id}/grua/cotizaciones`, { moneda: 'USD', ...datos });
    await cotizar({ proveedor: 'Grúas Uno' }).expect(400);
    await cotizar({ proveedor: 'Grúas Uno', precioHora: '50', horasMinimas: '8' }).expect(201);
    const { body } = await cotizar({
      proveedor: 'Grúas Dos',
      precioHora: '55',
      movilizacion: '20',
      certOperatividad: true,
      operadorCertificado: true,
      riggerCertificado: true,
      planIzaje: true,
      soat: true,
      poliza: true,
    }).expect(201);
    // Uno: 50 × 8 mínimas = 400. Dos: 55 × 6 + 20 = 350.
    const [uno, dos] = body.cotizaciones;
    expect(uno.comparacion).toMatchObject({ total: '400', masEconomica: false });
    expect(dos.comparacion).toMatchObject({
      total: '350',
      faltan: [],
      masEconomica: true,
      masEconomicaCompleta: true,
    });
    // Con 10 horas se invierte.
    const conDiez = await pedir('put', `/servicios/${id}/grua/horas`, { horas: '10' }).expect(200);
    expect(conDiez.body.cotizaciones[0].comparacion).toMatchObject({
      total: '500',
      masEconomica: true,
      masEconomicaCompleta: false,
    });

    const accion = (cotizacionId: number, cual: string, motivo?: string) =>
      pedir('post', `/servicios/${id}/grua/cotizaciones/${cotizacionId}/${cual}`, { motivo });
    await accion(uno.id, 'elegir').expect(400);
    await accion(uno.id, 'elegir', 'Llega antes').expect(201);
    const cambio = await accion(dos.id, 'elegir', 'Trae certificados').expect(201);
    expect(cambio.body.cotizaciones[0].elegidaEn).toBeNull();
    expect(cambio.body.cotizaciones[1]).toMatchObject({
      motivoEleccion: 'Trae certificados',
      elegidaPor: { id: expect.any(Number) },
    });
    const anulada = await accion(dos.id, 'anular', 'Se retiró').expect(201);
    expect(anulada.body.cotizaciones[1]).toMatchObject({
      elegidaEn: null,
      motivoAnulacion: 'Se retiró',
      comparacion: null,
    });
    await accion(dos.id, 'elegir', 'Otra vez').expect(409);
  });

  describe('servicios contratados en B.3 (REQ-147)', () => {
    let gerencia: Usuario;
    beforeAll(async () => {
      gerencia = await crearUsuarioConToken(app, prisma, 'GERENCIA');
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

    const abrirFicha = async (servicioId: number) => {
      const { body } = await pedir('post', `/servicios/${servicioId}/valorizacion`, {}).expect(201);
      return {
        id: body.id as number,
        tipoCambio: Number(body.tipoCambio),
        factor: Number(body.factorRentabilidad),
      };
    };
    const agregar = (versionId: number, datos: object) =>
      pedir('post', `/valorizaciones/${versionId}/lineas`, {
        seccion: 'OTRO',
        cantidad: '1',
        ...datos,
      });

    it('guarda el costo en soles y el precio en dólares, y avisa a Gerencia una vez', async () => {
      const id = await crearServicio(1000);
      const ficha = await abrirFicha(id);
      const { body } = await agregar(ficha.id, {
        descripcion: 'Alquiler de grúa ficticia',
        tipoContratacion: 'GRUA',
        proveedor: 'Grúas Uno',
        detalle: 'Brazo de 20 m, turno noche',
        costoUnitario: '380',
        monedaCosto: 'PEN',
        precioUnitario: '150',
        moneda: 'USD',
      }).expect(201);
      const [linea] = body.lineas;
      expect(linea).toMatchObject({
        seccion: 'GRUA',
        tipoContratacion: 'GRUA',
        proveedor: 'Grúas Uno',
        detalle: 'Brazo de 20 m, turno noche',
        moneda: 'USD',
        monedaCosto: 'PEN',
      });
      expect(Number(linea.costoUsd)).toBeCloseTo(380 / ficha.tipoCambio, 2);
      expect(Number(linea.ingresoUsd)).toBe(150);

      const avisos = () => prisma.notificacion.count({ where: { clave: `GRUA_SOLICITADA:${id}` } });
      expect(await avisos()).toBe(1);
      await pedir('post', `/valorizaciones/${ficha.id}/lineas/${linea.id}/editar`, {
        precioUnitario: '160',
      }).expect(201);
      expect(await avisos()).toBe(1);

      const pendiente = async (usuario: Usuario) =>
        (await pedir('get', '/avisos', undefined, usuario).expect(200)).body.some(
          (a: { servicioId: number }) => a.servicioId === id,
        );
      expect(await pendiente(gerencia)).toBe(true);
      expect(await pendiente(analista)).toBe(false);

      // El analista la marca como contratada: sale de los pendientes y se puede deshacer.
      const contratada = await pedir('put', `/servicios/${id}/grua/contratacion`, {
        contratada: true,
        proveedor: 'Grúas Uno',
        nota: 'Llega a las 22:00',
      }).expect(200);
      expect(contratada.body.contratacion).toMatchObject({
        proveedor: 'Grúas Uno',
        nota: 'Llega a las 22:00',
        por: { id: expect.any(Number) },
      });
      expect(contratada.body.pedida.descripciones).toEqual(['Alquiler de grúa ficticia']);
      expect(await pendiente(gerencia)).toBe(false);
      const requerimiento = await pedir(
        'get',
        `/requerimiento-materiales?baseId=${baseId}&desde=2026-12-01&hasta=2026-12-31`,
      ).expect(200);
      expect(
        requerimiento.body.actividades.find(
          (a: { descripcion: string }) => a.descripcion === 'Alquiler de grúa ficticia',
        ),
      ).toMatchObject({
        tipoContratacion: 'GRUA',
        servicios: [{ gruaContratada: true, detalle: 'Brazo de 20 m, turno noche' }],
      });
      await pedir('put', `/servicios/${id}/grua/contratacion`, { contratada: false }).expect(400);
      await pedir('put', `/servicios/${id}/grua/contratacion`, {
        contratada: false,
        nota: 'El proveedor canceló',
      }).expect(200);
      expect(await pendiente(gerencia)).toBe(true);
      expect(
        await prisma.bitacora.count({
          where: { entidad: 'GruaServicio', entidadId: String(id), accion: 'QUITAR_CONTRATACION' },
        }),
      ).toBe(1);
      const supervisor = await crearUsuarioConToken(app, prisma, 'SUPERVISOR', [baseId]);
      await pedir(
        'put',
        `/servicios/${id}/grua/contratacion`,
        { contratada: true },
        supervisor,
      ).expect(403);
    });

    it('la grúa puede quedar por negociar con la tarifa del contrato; lo demás exige su costo', async () => {
      const partida = await prisma.partida.create({
        data: {
          codigo: unico('GR').toUpperCase(),
          descripcion: 'Servicio de grúa ficticio',
          unidad: 'DIA',
          tarifas: {
            create: {
              monto: 200,
              moneda: 'USD',
              vigenteDesde: new Date('2026-01-01T00:00:00.000Z'),
            },
          },
        },
      });
      const ficha = await abrirFicha(await crearServicio(1000));
      const grua = await agregar(ficha.id, {
        descripcion: partida.descripcion,
        tipoContratacion: 'GRUA',
        partidaId: partida.id,
        monedaCosto: 'PEN',
      }).expect(201);
      expect(Number(grua.body.lineas[0].precioUnitario)).toBe(200);
      expect(Number(grua.body.lineas[0].costoUnitario)).toBe(0);
      await agregar(ficha.id, { descripcion: 'Izaje', tipoContratacion: 'GRUA' }).expect(400);

      const empresa = { descripcion: 'Obra civil', tipoContratacion: 'EMPRESA' };
      await agregar(ficha.id, { ...empresa, precioUnitario: '90' }).expect(400);
      const conCosto = await agregar(ficha.id, {
        ...empresa,
        costoUnitario: '100',
        monedaCosto: 'PEN',
      }).expect(201);
      const linea = conCosto.body.lineas.find(
        (l: { tipoContratacion: string }) => l.tipoContratacion === 'EMPRESA',
      );
      // Sin precio: costo × factor, en la moneda del costo.
      expect(linea).toMatchObject({ seccion: 'OTRO', moneda: 'PEN', monedaCosto: null });
      expect(Number(linea.precioUnitario)).toBeCloseTo(100 * ficha.factor, 4);
      await agregar(ficha.id, { ...empresa, seccion: 'SUMINISTRO', costoUnitario: '10' }).expect(
        400,
      );

      // Cambiar qué se contrata mueve la línea a su sección.
      const cambiada = await pedir(
        'post',
        `/valorizaciones/${ficha.id}/lineas/${linea.id}/editar`,
        {
          tipoContratacion: 'GRUA',
        },
      ).expect(201);
      expect(cambiada.body.lineas.find((l: { id: number }) => l.id === linea.id).seccion).toBe(
        'GRUA',
      );
    });
  });

  it('respeta roles y bases', async () => {
    const id = await crearServicio(1000);
    const soma = await crearUsuarioConToken(app, prisma, 'SOMA', [baseId]);
    await pedir('get', `/servicios/${id}/grua`, undefined, soma).expect(403);
    const otra = await prisma.base.create({
      data: { codigo: unico('H').toUpperCase().slice(-10), nombre: 'Otra base ficticia' },
    });
    const ajeno = await crearUsuarioConToken(app, prisma, 'ANALISTA', [otra.id]);
    await pedir('get', `/servicios/${id}/grua`, undefined, ajeno).expect(404);
    await pedir('put', `/servicios/${id}/grua/horas`, { horas: '4' }, ajeno).expect(404);
  });
});
