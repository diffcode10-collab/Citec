import { INestApplication } from '@nestjs/common';
import { sumarDias } from '@citec/shared';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EstadoServicio } from '../src/generated/prisma/enums.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { hoyEnLima } from '../src/tipo-cambio/tipo-cambio.module.js';
import { crearApp, crearUsuarioConToken, unico } from './util.js';

type Usuario = Awaited<ReturnType<typeof crearUsuarioConToken>>;

const fecha = (dia: string) => new Date(`${dia}T00:00:00.000Z`);
/** Instante de Lima (UTC−5) a la hora indicada. */
const instante = (dia: string, hora: string) => new Date(`${dia}T${hora}:00.000-05:00`);

interface Fila {
  id: number;
  estado: string;
  cuadrillaId: number | null;
  armada: boolean;
  diasProgramados: string[];
  vehiculo: { placa: string } | null;
  tramo: {
    desde: string;
    hasta: string;
    conPlan: boolean;
    plazo: string;
    motivoPlazo: string;
    vencidoDesde: string | null;
    diasVencido: number;
  };
}

describe(
  'Gantt de seguimiento: servicios de todos los estados (REQ-089)',
  { timeout: 60_000 },
  () => {
    let app: INestApplication;
    let prisma: PrismaService;
    let coordinacion: Usuario;
    const hoy = hoyEnLima();
    const dia = (delta: number) => sumarDias(hoy, delta);

    beforeAll(async () => {
      ({ app, prisma } = await crearApp());
      coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    });

    afterAll(async () => {
      await app.close();
    });

    const get = (ruta: string, usuario: Usuario = coordinacion) =>
      request(app.getHttpServer()).get(`/api${ruta}`).set(usuario.auth);

    /** Base nueva por prueba: la BD de pruebas persiste y aquí se cuenta por base. */
    async function crearBase() {
      const codigo = `G${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`
        .toUpperCase()
        .slice(0, 10);
      return (await prisma.base.create({ data: { codigo, nombre: 'Base ficticia' } })).id;
    }

    /** Servicio creado directo en la base de datos, para poder ubicarlo en fechas pasadas. */
    async function crearServicio(
      baseId: number,
      opciones: {
        estado?: EstadoServicio;
        fechaLimite?: string | null;
        /** Rango tentativo (días relativos a hoy). */
        rango?: [number, number];
        /** Días de trabajo (relativos a hoy). */
        trabajo?: number[];
        cuadrillaId?: number;
        vehiculoId?: number;
        anulado?: boolean;
      } = {},
    ) {
      const instalacion = await prisma.instalacion.create({
        data: { numero: unico('INS'), razonSocial: 'Cliente ficticio S.A.C.', baseId },
      });
      const actividad = await prisma.actividadPrincipal.create({
        data: { codigo: unico('ACT').toUpperCase(), nombre: 'Actividad ficticia' },
      });
      const trabajo = opciones.trabajo ?? [];
      const servicio = await prisma.servicio.create({
        data: {
          instalacionId: instalacion.id,
          baseId,
          actividadId: actividad.id,
          codigoActa: unico('ACTA').toUpperCase(),
          fechaAsignacion: fecha(dia(-60)),
          fechaLimite: opciones.fechaLimite ? fecha(opciones.fechaLimite) : null,
          estado: opciones.estado ?? 'PENDIENTE',
          cuadrillaId: opciones.cuadrillaId ?? null,
          fechaProgramada: trabajo.length > 0 ? fecha(dia(trabajo[0]!)) : null,
          inicioTentativo: opciones.rango ? instante(dia(opciones.rango[0]), '08:00') : null,
          finTentativo: opciones.rango ? instante(dia(opciones.rango[1]), '18:00') : null,
          anuladoEn: opciones.anulado ? new Date() : null,
          motivoAnulacion: opciones.anulado ? 'Duplicado (prueba)' : null,
          dias: {
            create: trabajo.map((delta, indice) => ({
              numero: indice + 1,
              fecha: fecha(dia(delta)),
              horaInicio: '08:00',
              horaFin: '12:00',
              cuadrillaId: opciones.cuadrillaId ?? null,
              vehiculoId: opciones.vehiculoId ?? null,
            })),
          },
        },
      });
      return servicio.id;
    }

    const consultar = async (baseId: number, desde: number, hasta: number) =>
      (
        await get(
          `/programacion/seguimiento?baseId=${baseId}&desde=${dia(desde)}&hasta=${dia(hasta)}`,
        ).expect(200)
      ).body as Fila[];

    it('trae el rango completo del servicio, no solo sus días de trabajo', async () => {
      const baseId = await crearBase();
      const cuadrilla = await prisma.cuadrilla.create({
        data: { codigo: unico('CU').toUpperCase(), baseId },
      });
      const vehiculo = await prisma.vehiculo.create({
        data: {
          placa: unico('').slice(-6).toUpperCase(),
          marca: 'Marca',
          modelo: 'Modelo',
          baseId,
        },
      });
      // Rango de +10 a +14; trabaja el +11 y el +13.
      const id = await crearServicio(baseId, {
        estado: 'PROGRAMADO',
        rango: [10, 14],
        trabajo: [11, 13],
        cuadrillaId: cuadrilla.id,
        vehiculoId: vehiculo.id,
      });
      // Se ve aunque en las fechas pedidas no tenga día de trabajo (solo el +10 del rango).
      const filas = await consultar(baseId, 9, 10);
      expect(filas).toHaveLength(1);
      expect(filas[0]).toMatchObject({
        id,
        estado: 'PROGRAMADO',
        cuadrillaId: cuadrilla.id,
        armada: false,
        diasProgramados: [dia(11), dia(13)],
        vehiculo: { placa: vehiculo.placa },
        tramo: {
          desde: dia(10),
          hasta: dia(14),
          conPlan: true,
          plazo: dia(14),
          motivoPlazo: 'PLAN',
          vencidoDesde: null,
          diasVencido: 0,
        },
      });
      // Fuera del rango no sale.
      expect(await consultar(baseId, 15, 20)).toEqual([]);
      expect(await consultar(baseId, 5, 9)).toEqual([]);
    });

    it('un servicio abierto con el plazo pasado se arrastra hasta hoy; los cerrados no', async () => {
      const baseId = await crearBase();
      // Los tres con el mismo rango pasado: de −10 a −8.
      const vencido = await crearServicio(baseId, {
        estado: 'PROGRAMADO',
        rango: [-10, -8],
        trabajo: [-9],
      });
      const ejecutado = await crearServicio(baseId, {
        estado: 'EJECUTADO',
        rango: [-10, -8],
        trabajo: [-9],
      });
      const cancelado = await crearServicio(baseId, {
        estado: 'CANCELADO',
        rango: [-10, -8],
        trabajo: [-9],
      });

      // En la semana del rango salen los tres, cada uno con su estado.
      const enRango = await consultar(baseId, -10, -8);
      expect(enRango.map((f) => f.id).sort()).toEqual([vencido, ejecutado, cancelado].sort());
      // Días después, solo el que sigue abierto, con los días que lleva vencido.
      const despues = await consultar(baseId, -3, 0);
      expect(despues.map((f) => f.id)).toEqual([vencido]);
      expect(despues[0]!.tramo).toMatchObject({
        plazo: dia(-8),
        vencidoDesde: dia(-7),
        diasVencido: 8,
      });
      // Después de hoy ya no se arrastra.
      expect(await consultar(baseId, 1, 7)).toEqual([]);
    });

    it('un pendiente sin plan sale en su fecha límite; sin fecha límite no sale', async () => {
      const baseId = await crearBase();
      const conLimite = await crearServicio(baseId, { fechaLimite: dia(5) });
      await crearServicio(baseId, { fechaLimite: null });
      const filas = await consultar(baseId, 0, 7);
      expect(filas.map((f) => f.id)).toEqual([conLimite]);
      expect(filas[0]).toMatchObject({
        estado: 'PENDIENTE',
        cuadrillaId: null,
        diasProgramados: [],
        tramo: { desde: dia(5), hasta: dia(5), conPlan: false, motivoPlazo: 'FECHA_LIMITE' },
      });
    });

    it('no trae anulados, respeta las bases del usuario y valida las fechas', async () => {
      const baseId = await crearBase();
      const otraBase = await crearBase();
      const propio = await crearServicio(baseId, {
        estado: 'PROGRAMADO',
        rango: [2, 3],
        trabajo: [2],
      });
      await crearServicio(baseId, {
        estado: 'PROGRAMADO',
        rango: [2, 3],
        trabajo: [2],
        anulado: true,
      });
      const ajeno = await crearServicio(otraBase, {
        estado: 'PROGRAMADO',
        rango: [2, 3],
        trabajo: [2],
      });

      expect((await consultar(baseId, 0, 7)).map((f) => f.id)).toEqual([propio]);
      // Sin base: todas las del usuario (Coordinación ve todas).
      const todas = (
        await get(`/programacion/seguimiento?desde=${dia(0)}&hasta=${dia(7)}`).expect(200)
      ).body as Fila[];
      expect(todas.map((f) => f.id)).toEqual(expect.arrayContaining([propio, ajeno]));

      const analista = await crearUsuarioConToken(app, prisma, 'ANALISTA', [baseId]);
      const suyas = (
        await get(`/programacion/seguimiento?desde=${dia(0)}&hasta=${dia(7)}`, analista).expect(200)
      ).body as Fila[];
      expect(suyas.map((f) => f.id)).toEqual([propio]);
      await get(
        `/programacion/seguimiento?baseId=${otraBase}&desde=${dia(0)}&hasta=${dia(7)}`,
        analista,
      ).expect(200, []);

      await get(`/programacion/seguimiento?desde=${dia(7)}&hasta=${dia(0)}`).expect(400);
      await get('/programacion/seguimiento?desde=ayer&hasta=hoy').expect(400);
    });
  },
);
