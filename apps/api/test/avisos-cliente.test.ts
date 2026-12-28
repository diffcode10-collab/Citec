/** REQ-122: avisos de estado al contacto de la instalación, por etapa y sin datos internos. */
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { sumarDias } from '@citec/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import {
  type MensajeCorreo,
  NotificacionesModule,
  NotificacionesService,
  TRANSPORTE_CORREO,
} from '../src/notificaciones/notificaciones.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { aFecha, hoyEnLima } from '../src/tipo-cambio/tipo-cambio.module.js';
import { unico } from './util.js';

const ETAPAS = ['PROGRAMADO', 'REPROGRAMADO', 'EJECUTADO', 'CANCELADO'] as const;
const MINUTO = 60_000;

describe('Avisos de estado al cliente (REQ-122)', { timeout: 60_000 }, () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let servicio: NotificacionesService;
  const enviados: MensajeCorreo[] = [];
  const manana = sumarDias(hoyEnLima(), 1);

  const activar = async (activo: boolean) => {
    for (const etapa of ETAPAS) {
      const tipo = `CLIENTE_${etapa}`;
      await prisma.avisoCorreo.upsert({
        where: { tipo },
        create: { tipo, activo },
        update: { activo },
      });
    }
  };

  beforeAll(async () => {
    const modulo = await Test.createTestingModule({ imports: [AppModule, NotificacionesModule] })
      .overrideProvider(TRANSPORTE_CORREO)
      .useValue({
        estaConfigurado: async () => true,
        enviar: async (mensaje: MensajeCorreo) => void enviados.push(mensaje),
      })
      .compile();
    app = modulo.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    servicio = app.get(NotificacionesService);
    await prisma.avisoCorreo.deleteMany({ where: { tipo: { startsWith: 'CLIENTE_' } } });
  });

  afterAll(async () => {
    await activar(false);
    await app.close();
  });

  async function crear(
    correo: string | null,
    datos: object,
    historial: { tipo: 'PROGRAMACION' | 'REPROGRAMACION' | 'CULMINACION' },
  ) {
    const codigo = unico('K').toUpperCase().slice(-10);
    const base = await prisma.base.create({ data: { codigo, nombre: 'Base ficticia' } });
    const instalacion = await prisma.instalacion.create({
      data: {
        numero: unico('INS'),
        razonSocial: 'Cliente ficticio',
        baseId: base.id,
        contactoCorreo: correo,
      },
    });
    const actividad = await prisma.actividadPrincipal.create({
      data: { codigo: unico('ACT').toUpperCase(), nombre: 'Actividad ficticia' },
    });
    return prisma.servicio.create({
      data: {
        instalacionId: instalacion.id,
        baseId: base.id,
        actividadId: actividad.id,
        codigoActa: unico('ACTA').toUpperCase(),
        fechaAsignacion: aFecha('2026-12-01'),
        montoFinal: '987.65',
        ...datos,
        historial: { create: { comentario: 'Motivo interno', ...historial } },
      },
    });
  }
  const dia = (fecha: string) => ({
    dias: { create: { numero: 1, fecha: aFecha(fecha), horaInicio: '08:00' } },
  });
  const para = (correo: string) => enviados.filter((m) => m.para.includes(correo));
  const enUnRato = () => new Date(Date.now() + 11 * MINUTO);

  it('viene desactivado y, sin activarlo, no registra nada', async () => {
    const correo = `${unico('a').toLowerCase()}@ejemplo.test`;
    const s = await crear(
      correo,
      { estado: 'PROGRAMADO', ...dia(manana) },
      { tipo: 'PROGRAMACION' },
    );
    await servicio.avisarClientes(enUnRato());
    expect(para(correo)).toHaveLength(0);
    expect(await prisma.notificacion.count({ where: { entidadId: String(s.id) } })).toBe(0);
  });

  it('avisa cada etapa una vez, sin montos ni datos internos, y queda registrado', async () => {
    await activar(true);
    const correo = `${unico('b').toLowerCase()}@ejemplo.test`;
    const s = await crear(
      correo,
      { estado: 'PROGRAMADO', ...dia(manana) },
      { tipo: 'PROGRAMACION' },
    );
    // Recién cambiado: espera por si lo corrigen.
    await servicio.avisarClientes(new Date());
    expect(para(correo)).toHaveLength(0);
    await servicio.avisarClientes(enUnRato());
    await servicio.avisarClientes(enUnRato());
    expect(para(correo)).toHaveLength(1);
    const [programado] = para(correo);
    expect(programado!.texto).toContain('desde las 08:00');
    expect(programado!.texto).not.toMatch(/987|Motivo interno/);
    expect(programado!.texto).not.toContain(s.codigoActa);

    const cambiar = (estado: (typeof ETAPAS)[number], tipo: 'CULMINACION' | 'CANCELACION') =>
      prisma.servicio.update({
        where: { id: s.id },
        data: { estado, culminadoEn: new Date(), historial: { create: { tipo } } },
      });
    await cambiar('EJECUTADO', 'CULMINACION');
    await servicio.avisarClientes(enUnRato());
    await cambiar('CANCELADO', 'CANCELACION');
    await servicio.avisarClientes(enUnRato());
    expect(para(correo).map((m) => m.asunto)).toEqual([
      'Su servicio fue programado',
      'Su servicio fue ejecutado',
      'Su servicio fue cancelado',
    ]);
    const registros = await prisma.notificacion.findMany({
      where: { entidadId: String(s.id), tipo: { startsWith: 'CLIENTE_' } },
    });
    expect(registros.map((n) => n.estado)).toEqual(['ENVIADA', 'ENVIADA', 'ENVIADA']);
  });

  it('sin correo del contacto, o con la fecha ya pasada, no se envía nada', async () => {
    const sinCorreo = await crear(
      null,
      { estado: 'REPROGRAMADO', ...dia(manana) },
      { tipo: 'REPROGRAMACION' },
    );
    const correo = `${unico('c').toLowerCase()}@ejemplo.test`;
    const pasado = await crear(
      correo,
      { estado: 'PROGRAMADO', ...dia(sumarDias(hoyEnLima(), -5)) },
      { tipo: 'PROGRAMACION' },
    );
    await crear(
      correo,
      { estado: 'EJECUTADO', culminadoEn: new Date(Date.now() - 10 * 24 * 60 * MINUTO) },
      { tipo: 'CULMINACION' },
    );
    await servicio.avisarClientes(enUnRato());
    expect(para(correo)).toHaveLength(0);
    expect(
      await prisma.notificacion.count({
        where: { entidadId: { in: [String(sinCorreo.id), String(pasado.id)] } },
      }),
    ).toBe(0);
  });
});
