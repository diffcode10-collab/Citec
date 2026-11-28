import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { aFecha, hoyEnLima } from '../src/tipo-cambio/tipo-cambio.module.js';
import { EstadoServicio } from '../src/generated/prisma/enums.js';
import { asegurarBases, crearApp, crearUsuarioConToken, unico } from './util.js';

const DIA_MS = 86_400_000;
const diaRelativo = (n: number) => new Date(aFecha(hoyEnLima()).getTime() + n * DIA_MS);

describe('Tablero de inicio (indicadores del día)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let bases: Record<'CTN' | 'CTL' | 'CTS', number>;
  // Base propia y nueva por corrida: la BD de pruebas persiste y el tablero cuenta por base,
  // así que necesitamos aislamiento para afirmar conteos exactos.
  let baseAislada: number;

  beforeAll(async () => {
    ({ app, prisma } = await crearApp());
    bases = await asegurarBases(prisma);
    const codigo = `T${Date.now().toString(36)}`.toUpperCase().slice(0, 10);
    baseAislada = (await prisma.base.create({ data: { codigo, nombre: 'Tablero prueba' } })).id;
    await prisma.parametro.upsert({
      where: { clave: 'DIAS_ALERTA_FECHA_LIMITE' },
      update: { valor: '14,7,3,1' },
      create: {
        clave: 'DIAS_ALERTA_FECHA_LIMITE',
        grupo: 'alertas',
        nombre: 'Días de alerta',
        tipo: 'LISTA_NUMEROS',
        valor: '14,7,3,1',
      },
    });
  });

  afterAll(async () => {
    await app.close();
  });

  async function crearServicio(opciones: {
    baseId: number;
    estado?: EstadoServicio;
    fechaLimite?: Date;
    fechaProgramada?: Date | null;
  }) {
    const instalacion = await prisma.instalacion.create({
      data: { numero: unico('INS'), razonSocial: 'Cliente', baseId: opciones.baseId },
    });
    const actividad = await prisma.actividadPrincipal.create({
      data: { codigo: unico('ACT').toUpperCase(), nombre: 'Actividad' },
    });
    return prisma.servicio.create({
      data: {
        ot: '90000001',
        instalacionId: instalacion.id,
        baseId: opciones.baseId,
        actividadId: actividad.id,
        codigoActa: 'ACTA',
        estado: opciones.estado ?? 'PENDIENTE',
        fechaAsignacion: diaRelativo(-30),
        fechaLimite: opciones.fechaLimite ?? diaRelativo(40),
        fechaProgramada: opciones.fechaProgramada ?? null,
      },
    });
  }

  it('cuenta los servicios por estado, los programados de hoy y las alertas de la base', async () => {
    const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    const base = baseAislada; // base nueva por corrida para aislar los conteos
    await crearServicio({ baseId: base, estado: 'PROGRAMADO', fechaProgramada: diaRelativo(0) });
    await crearServicio({ baseId: base, estado: 'PENDIENTE', fechaLimite: diaRelativo(-2) }); // vencido
    await crearServicio({ baseId: base, estado: 'PENDIENTE', fechaLimite: diaRelativo(3) }); // por vencer
    await crearServicio({ baseId: base, estado: 'EJECUTADO' }); // no cuenta como alerta
    // Del día: ejecutado hoy (cuenta en el día, ya no por ejecutar) y cancelado (no cuenta).
    await crearServicio({ baseId: base, estado: 'EJECUTADO', fechaProgramada: diaRelativo(0) });
    await crearServicio({ baseId: base, estado: 'CANCELADO', fechaProgramada: diaRelativo(0) });
    // Programado para mañana: no es del día.
    await crearServicio({ baseId: base, estado: 'PROGRAMADO', fechaProgramada: diaRelativo(1) });

    const respuesta = await request(app.getHttpServer())
      .get(`/api/tablero?baseId=${base}`)
      .set(coordinacion.auth)
      .expect(200);

    const { porEstado, serviciosHoy, programadosHoy, alertas, total } = respuesta.body;
    expect(porEstado.PROGRAMADO).toBe(2);
    expect(porEstado.PENDIENTE).toBe(2);
    expect(porEstado.EJECUTADO).toBe(2);
    expect(porEstado.CANCELADO).toBe(1);
    expect(total).toBe(7);
    expect(serviciosHoy).toBe(2);
    expect(programadosHoy).toBe(1);
    expect(alertas.vencidos).toBe(1);
    expect(alertas.porVencer).toBe(1);
  });

  it('un analista solo ve los indicadores de su base y no puede pedir otra', async () => {
    const analistaLima = await crearUsuarioConToken(app, prisma, 'ANALISTA', [bases.CTL]);

    const propio = await request(app.getHttpServer())
      .get('/api/tablero')
      .set(analistaLima.auth)
      .expect(200);
    expect(propio.body.bases.map((b: { id: number }) => b.id)).toEqual([bases.CTL]);

    await request(app.getHttpServer())
      .get(`/api/tablero?baseId=${bases.CTS}`)
      .set(analistaLima.auth)
      .expect(403);
  });
});
