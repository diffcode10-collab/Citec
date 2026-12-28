/** REQ-121: ficha de la instalación con historial, documentos, vencimientos e indicadores. */
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { NotificacionesService } from '../src/notificaciones/notificaciones.service.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { aFecha, aTexto, hoyEnLima } from '../src/tipo-cambio/tipo-cambio.module.js';
import { crearApp, crearUsuarioConToken, unico } from './util.js';

type Usuario = Awaited<ReturnType<typeof crearUsuarioConToken>>;
const enDias = (n: number) => aTexto(new Date(aFecha(hoyEnLima()).getTime() + n * 86_400_000));

describe('Ficha de la instalación (REQ-121)', { timeout: 60_000 }, () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let baseId: number;
  let instalacionId: number;
  let tanqueId: number;
  let analista: Usuario;

  beforeAll(async () => {
    ({ app, prisma } = await crearApp());
    baseId = (
      await prisma.base.create({
        data: { codigo: unico('F').toUpperCase().slice(-10), nombre: 'Base ficha ficticia' },
      })
    ).id;
    const instalacion = await prisma.instalacion.create({
      data: {
        numero: unico('INS'),
        razonSocial: 'Cliente ficticio',
        baseId,
        tanques: { create: { serie: unico('T'), capacidadGal: 500 } },
      },
      include: { tanques: true },
    });
    instalacionId = instalacion.id;
    tanqueId = instalacion.tanques[0]!.id;
    const actividad = await prisma.actividadPrincipal.create({
      data: { codigo: unico('ACT').toUpperCase(), nombre: 'Actividad ficticia' },
    });
    const servicio = (extra: object) =>
      prisma.servicio.create({
        data: {
          instalacionId,
          baseId,
          actividadId: actividad.id,
          codigoActa: unico('ACTA').toUpperCase(),
          fechaAsignacion: aFecha('2026-11-02'),
          ...extra,
        },
      });
    const culminadoEn = new Date('2026-11-20T18:00:00.000Z');
    await servicio({
      estado: 'EJECUTADO',
      culminadoEn,
      fechaLimite: aFecha('2026-11-30'),
      montoFinal: '150',
      montoPreliminar: '120',
      archivos: {
        create: {
          nombreOriginal: 'informe-ficticio.pdf',
          ruta: 'x/ficticio.pdf',
          mime: 'application/pdf',
          tamanoBytes: 10,
        },
      },
    });
    await servicio({
      estado: 'EJECUTADO',
      culminadoEn,
      fechaLimite: aFecha('2026-11-10'),
      reprogramaciones: 2,
    });
    await servicio({ montoPreliminar: '80', fechaAsignacion: aFecha('2026-12-01') });
    await servicio({ anuladoEn: new Date(), montoFinal: '999' });
    analista = await crearUsuarioConToken(app, prisma, 'ANALISTA', [baseId]);
  });

  afterAll(async () => {
    await app.close();
  });

  const leer = (usuario = analista) =>
    request(app.getHttpServer()).get(`/api/instalaciones/${instalacionId}/ficha`).set(usuario.auth);
  const post = (ruta: string, cuerpo: object, usuario = analista) =>
    request(app.getHttpServer())
      .post(`/api/instalaciones/${instalacionId}/vencimientos${ruta}`)
      .set(usuario.auth)
      .send(cuerpo);

  it('reúne el historial, los documentos y los indicadores; el SOMA no ve montos', async () => {
    const { body } = await leer().expect(200);
    expect(body.indicadores).toEqual({
      servicios: 3,
      ejecutados: 2,
      reprogramaciones: 2,
      cumplimiento: 50,
      montoTotal: '230',
    });
    expect(body.servicios[0]).toMatchObject({
      estado: 'PENDIENTE',
      actividad: { nombre: 'Actividad ficticia' },
      monto: '80',
      montoEsFinal: false,
    });
    expect(body.documentos).toMatchObject([{ nombreOriginal: 'informe-ficticio.pdf' }]);
    expect(body.tanques).toHaveLength(1);

    const soma = await crearUsuarioConToken(app, prisma, 'SOMA', [baseId]);
    const sinMontos = await leer(soma).expect(200);
    expect(sinMontos.body.servicios).toHaveLength(3);
    expect(JSON.stringify(sinMontos.body)).not.toMatch(/monto/i);
    await post('', { tipo: 'PREVENTIVO', vence: enDias(5) }, soma).expect(403);

    const otra = await prisma.base.create({
      data: { codigo: unico('H').toUpperCase().slice(-10), nombre: 'Otra base ficticia' },
    });
    const ajeno = await crearUsuarioConToken(app, prisma, 'ANALISTA', [otra.id]);
    await leer(ajeno).expect(404);
    await post('', { tipo: 'PREVENTIVO', vence: enDias(5) }, ajeno).expect(404);
  });

  it('registra vencimientos, avisa a 30 y 7 días y al realizarlos programa el siguiente', async () => {
    await post('', { tipo: 'OTRO', vence: enDias(5) }).expect(400);
    await post('', { tipo: 'RECERTIFICACION', tanqueId: 0, vence: enDias(5) }).expect(400);
    const recert = { tipo: 'RECERTIFICACION', tanqueId, vence: enDias(30) };
    const { body } = await post('', recert).expect(201);
    const [vencimiento] = body.vencimientos;
    expect(vencimiento).toMatchObject({ semaforo: { nivel: 'ALERTA', dias: 30, umbral: 30 } });
    await post('', { ...recert, vence: enDias(60) }).expect(409);
    // El de toda la instalación es otro vencimiento.
    await post('', { tipo: 'RECERTIFICACION', vence: enDias(90) }).expect(201);

    const alertas = await request(app.getHttpServer())
      .get(`/api/alertas/instalaciones?baseId=${baseId}`)
      .set(analista.auth)
      .expect(200);
    expect(alertas.body).toMatchObject([{ id: vencimiento.id, dias: 30 }]);

    const notificaciones = app.get(NotificacionesService);
    const aviso = async (dia: string) => {
      await notificaciones.avisarVencimientosInstalacion(dia);
      return prisma.notificacion.findUnique({
        where: { clave: `VENCIMIENTO_INSTALACION:${baseId}:${dia}` },
      });
    };
    expect((await aviso(enDias(0)))?.cuerpo).toContain('Recertificación vence en 30 día(s)');
    expect(await aviso(enDias(-1))).toBeNull();
    expect((await aviso(enDias(23)))?.cuerpo).toContain('vence en 7 día(s)');

    const realizar = (cuerpo: object) => post(`/${vencimiento.id}/realizar`, cuerpo);
    await realizar({ realizadoEn: enDias(1) }).expect(400);
    await realizar({ realizadoEn: enDias(0), proximoVence: enDias(-1) }).expect(400);
    const hecho = await realizar({ realizadoEn: enDias(0), proximoVence: enDias(365) }).expect(201);
    const delTanque = hecho.body.vencimientos.filter((v: { tanque: unknown }) => v.tanque);
    expect(delTanque).toMatchObject([
      { realizadoEn: enDias(0), semaforo: null },
      { realizadoEn: null, vence: enDias(365), semaforo: { nivel: 'NORMAL' } },
    ]);
    await realizar({ realizadoEn: enDias(0) }).expect(409);

    const siguiente = delTanque[1].id;
    await post(`/${siguiente}/anular`, {}).expect(400);
    const anulado = await post(`/${siguiente}/anular`, { motivo: 'Fecha errada' }).expect(201);
    expect(anulado.body.vencimientos.map((v: { id: number }) => v.id)).not.toContain(siguiente);
  });
});
