import { INestApplication } from '@nestjs/common';
import ExcelJS from 'exceljs';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { EstadoDia } from '../src/generated/prisma/enums.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { asegurarBases, crearApp, crearUsuarioConToken, unico } from './util.js';

const fecha = (dia: string) => new Date(`${dia}T00:00:00.000Z`);

// Semana pasada y ficticia: lunes 03/03/2025 a domingo 09/03/2025.
const SEMANA = { desde: '2025-03-03', hasta: '2025-03-09' };

describe('Reporte de personal (REQ-152)', { timeout: 60_000 }, () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let bases: Record<'CTN' | 'CTL' | 'CTS', number>;
  let gerencia: Awaited<ReturnType<typeof crearUsuarioConToken>>;
  let analista: Awaited<ReturnType<typeof crearUsuarioConToken>>;
  let personas: { ocupada: number; pocas: number; libre: number };
  let actividad: string;

  const consultar = (ruta: string, query: object, usuario = gerencia) =>
    request(app.getHttpServer()).get(`/api/reportes/${ruta}`).query(query).set(usuario.auth);

  beforeAll(async () => {
    ({ app, prisma } = await crearApp());
    bases = await asegurarBases(prisma);
    for (const [clave, tipo, valor] of [
      ['HORAS_JORNADA', 'NUMERO', '8'],
      ['OCUPACION_MINIMA', 'PORCENTAJE', '50'],
      ['DIAS_LABORABLES_SEMANA', 'NUMERO', '6'],
    ] as const) {
      await prisma.parametro.upsert({
        where: { clave },
        update: { valor },
        create: { clave, grupo: 'programacion', nombre: clave, tipo, valor },
      });
    }
    gerencia = await crearUsuarioConToken(app, prisma, 'GERENCIA');
    analista = await crearUsuarioConToken(app, prisma, 'ANALISTA', [bases.CTL]);

    const persona = async (nombres: string) =>
      (
        await prisma.persona.create({
          data: { nombres, apellidos: unico('Demo'), baseId: bases.CTL },
        })
      ).id;
    personas = {
      ocupada: await persona('Ocupada'),
      pocas: await persona('Pocas'),
      libre: await persona('Libre'),
    };
    const instalacion = await prisma.instalacion.create({
      data: { numero: unico('INS'), razonSocial: 'Cliente ficticio', baseId: bases.CTL },
    });
    actividad = unico('Actividad demo');
    const { id: actividadId } = await prisma.actividadPrincipal.create({
      data: { codigo: unico('ACT').toUpperCase(), nombre: actividad },
    });

    /** Servicio de un día con esas personas. */
    async function servicio(
      dia: string,
      quienes: number[],
      estado: EstadoDia,
      horas: { estimadas: number; ejecutadas?: number },
      extra: { cancelado?: boolean } = {},
    ) {
      const creado = await prisma.servicio.create({
        data: {
          instalacionId: instalacion.id,
          baseId: bases.CTL,
          actividadId,
          codigoActa: unico('ACTAPER').toUpperCase(),
          fechaAsignacion: fecha(dia),
          estado: extra.cancelado
            ? 'CANCELADO'
            : estado === 'EJECUTADO'
              ? 'EJECUTADO'
              : 'PROGRAMADO',
          dias: {
            create: {
              numero: 1,
              fecha: fecha(dia),
              horaInicio: '08:00',
              horaFin: '17:00',
              estado,
              horasEstimadas: horas.estimadas,
              horasEjecutadas: horas.ejecutadas,
              personal: {
                create: quienes.map((personaId, i) => ({
                  personaId,
                  fecha: fecha(dia),
                  esLider: i === 0,
                  baseOrigenId: bases.CTL,
                })),
              },
            },
          },
        },
        include: { dias: true },
      });
      return creado.dias[0]!.id;
    }
    const conHoras = await servicio('2025-03-03', [personas.ocupada, personas.pocas], 'EJECUTADO', {
      estimadas: 8,
      ejecutadas: 9,
    });
    // A una persona se le registraron sus propias horas-hombre: valen esas.
    await prisma.gastoDia.create({
      data: {
        servicioDiaId: conHoras,
        tipo: 'HORAS_HOMBRE',
        seccion: 'MANO_OBRA',
        personaId: personas.pocas,
        descripcion: 'Horas ficticias',
        cantidad: 6,
        costoUnitario: 10,
      },
    });
    for (const dia of ['2025-03-04', '2025-03-05']) {
      await servicio(dia, [personas.ocupada], 'EJECUTADO', { estimadas: 8, ejecutadas: 8 });
    }
    await servicio('2025-03-06', [personas.ocupada], 'PROGRAMADO', { estimadas: 8 });
    // No cuentan: un día anulado, un servicio cancelado y otra semana.
    await servicio('2025-03-07', [personas.libre], 'ANULADO', { estimadas: 8 });
    await servicio(
      '2025-03-07',
      [personas.libre],
      'PROGRAMADO',
      { estimadas: 8 },
      { cancelado: true },
    );
    await servicio('2025-03-10', [personas.libre], 'PROGRAMADO', { estimadas: 8 });

    await prisma.bitacora.createMany({
      data: [
        // 04/03 a las 23:30 de Lima ya es 05/03 en UTC: cuenta como el 4.
        { fecha: new Date('2025-03-05T04:30:00Z'), accion: 'EDITAR' },
        { fecha: new Date('2025-03-04T15:00:00Z'), accion: 'EDITAR' },
        { fecha: new Date('2025-03-06T15:00:00Z'), accion: 'INICIAR' },
        // Fuera del período: domingo 9 a medianoche de Lima ya es lunes 10.
        { fecha: new Date('2025-03-10T05:00:00Z'), accion: 'EDITAR' },
      ].map((b) => ({ ...b, entidad: 'Servicio', entidadId: '1', usuarioId: analista.id })),
    });
  }, 60_000);

  afterAll(async () => {
    await app.close();
  });

  it('dice qué hizo cada persona, dónde y a quién le falta trabajo', async () => {
    const { body } = await consultar('personal', SEMANA).expect(200);
    const de = (id: number) => body.personas.find((p: { id: number }) => p.id === id);
    expect(de(personas.ocupada).resumen).toMatchObject({
      servicios: 4,
      serviciosEjecutados: 3,
      diasAsignados: 4,
      diasEjecutados: 3,
      instalaciones: 1,
      horasProgramadas: '32.00',
      horasEjecutadas: '25.00',
      ocupacion: '68.75', // (9 + 8 + 8 + 8) ÷ 48
      nivel: 'NORMAL',
    });
    expect(de(personas.ocupada).dias[0]).toMatchObject({
      fecha: '2025-03-03',
      horario: '08:00–17:00',
      esLider: true,
      cliente: 'Cliente ficticio',
      actividad,
      horas: '9.00',
    });
    expect(de(personas.pocas).resumen).toMatchObject({
      horasEjecutadas: '6.00',
      ocupacion: '12.50',
      nivel: 'POCA',
    });
    expect(de(personas.libre)).toMatchObject({ dias: [], resumen: { nivel: 'SIN_ASIGNACION' } });
    expect(
      body.actividades.find((a: { actividad: string }) => a.actividad === actividad),
    ).toMatchObject({ personas: 2, servicios: 4, horasEjecutadas: '31.00' });
    expect(body.usuarios.find((u: { id: number }) => u.id === analista.id)).toMatchObject({
      total: 3,
      diasConRegistros: 2,
      acciones: [
        { nombre: 'Servicio: edición', veces: 2 },
        { nombre: 'Servicio: inicio de ejecución', veces: 1 },
      ],
    });
  });

  it('filtra por base y baja a Excel lo mismo que se ve', async () => {
    const norte = await consultar('personal', { ...SEMANA, baseId: bases.CTN }).expect(200);
    const ids = norte.body.personas.map((p: { id: number }) => p.id);
    expect(ids).not.toContain(personas.ocupada);
    expect(norte.body.usuarios.map((u: { id: number }) => u.id)).not.toContain(analista.id);

    const { body } = await consultar('personal.xlsx', SEMANA)
      .buffer()
      .parse((respuesta, listo) => {
        const partes: Buffer[] = [];
        respuesta.on('data', (parte: Buffer) => partes.push(parte));
        respuesta.on('end', () => listo(null, Buffer.concat(partes)));
      })
      .expect(200);
    const libro = new ExcelJS.Workbook();
    await libro.xlsx.load(body as ExcelJS.Buffer);
    expect(libro.worksheets.map((h) => h.name)).toEqual([
      'Personal',
      'Detalle por día',
      'Horas por actividad',
      'Usuarios del sistema',
    ]);
    const textos = (libro.getWorksheet('Personal')!.getColumn(12).values as unknown[]).map(String);
    expect(textos).toEqual(expect.arrayContaining(['Poca asignación', 'Sin asignación']));
  });

  it('es solo para Gerencia y Coordinación, con un período válido', async () => {
    for (const rol of ['ANALISTA', 'SUPERVISOR', 'ADMINISTRACION', 'SOMA'] as const) {
      const usuario = await crearUsuarioConToken(app, prisma, rol, [bases.CTL]);
      await consultar('personal', SEMANA, usuario).expect(403);
      await consultar('personal.xlsx', SEMANA, usuario).expect(403);
    }
    const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    await consultar('personal', SEMANA, coordinacion).expect(200);
    await consultar('personal', { desde: '2025-03-03' }).expect(400);
    await consultar('personal', { desde: '2025-03-09', hasta: '2025-03-03' }).expect(400);
    await consultar('personal', { desde: '2025-01-01', hasta: '2025-12-31' }).expect(400);
  });
});
