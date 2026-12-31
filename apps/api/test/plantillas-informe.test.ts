import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { asegurarBases, crearApp, crearUsuarioConToken, unico } from './util.js';

/** PNG válido de 1 × 1 px. */
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

type Usuario = Awaited<ReturnType<typeof crearUsuarioConToken>>;
interface Grupo {
  id: number;
  descripcion: string;
  modo: string;
  fotosMinimas: number;
  obligatorio: boolean;
  verificado: boolean;
  completo: boolean;
  falta: string | null;
  fotos: { id: number }[];
}

describe('Plantillas de informe por actividad (REQ-100)', { timeout: 120_000 }, () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let bases: Record<'CTN' | 'CTL' | 'CTS', number>;
  let gerencia: Usuario;
  let analista: Usuario;

  beforeAll(async () => {
    ({ app, prisma } = await crearApp());
    bases = await asegurarBases(prisma);
    await prisma.permisoModulo.deleteMany({
      where: { rol: 'ANALISTA', modulo: 'ACTA_LIQUIDACION' },
    });
    gerencia = await crearUsuarioConToken(app, prisma, 'GERENCIA');
    analista = await crearUsuarioConToken(app, prisma, 'ANALISTA', [bases.CTL]);
  }, 60_000);

  afterAll(async () => {
    await app.close();
  });

  const http = () => request(app.getHttpServer());
  const get = (ruta: string, usuario: Usuario) => http().get(`/api${ruta}`).set(usuario.auth);
  const post = (ruta: string, usuario: Usuario, cuerpo: object = {}) =>
    http().post(`/api${ruta}`).set(usuario.auth).send(cuerpo);
  const put = (ruta: string, usuario: Usuario, cuerpo: object = {}) =>
    http().put(`/api${ruta}`).set(usuario.auth).send(cuerpo);
  const foto = (grupoId: number) =>
    http()
      .post(`/api/expedientes-acta/grupos/${grupoId}/fotos`)
      .set(gerencia.auth)
      .attach('archivo', PNG, { filename: 'foto.png', contentType: 'image/png' });

  const ITEMS = [
    { descripcion: 'Fachada demo', modo: 'FOTO' },
    { descripcion: 'Placa demo', modo: 'FOTO', porTanque: true },
    { descripcion: 'Válvula demo', modo: 'ANTES_DESPUES', porTanque: true },
    { descripcion: 'Tablero demo', modo: 'FOTO', obligatorio: false },
    { descripcion: 'Video demo', modo: 'VIDEO' },
  ];

  async function crearActividad() {
    return prisma.actividadPrincipal.create({
      data: { codigo: unico('ACT').toUpperCase(), nombre: 'Actividad demo de plantilla' },
    });
  }

  async function crearPlantilla(actividadIds: number[], extra: object = {}) {
    const respuesta = await post('/plantillas-informe', gerencia, {
      nombre: unico('Plantilla demo'),
      titulo: 'INFORME DEMO DE PLANTILLA',
      conclusiones: ['Se cambiaron las válvulas demo.', 'No hubo fugas en la prueba demo.'],
      actividadIds,
      items: ITEMS,
      ...extra,
    });
    expect(respuesta.status).toBe(201);
    return respuesta.body as {
      id: number;
      nombre: string;
      items: { id: number; descripcion: string; fotosMinimas: number }[];
      actividades: { id: number }[];
    };
  }

  /** Servicio ejecutado ficticio en una instalación con `tanques` tanques. */
  async function crearServicio(actividadId: number, tanques = 2) {
    const instalacion = await prisma.instalacion.create({
      data: { numero: unico('INS'), razonSocial: 'Cliente ficticio', baseId: bases.CTL },
    });
    for (let i = 0; i < tanques; i++) {
      await prisma.tanque.create({
        data: { instalacionId: instalacion.id, serie: unico(`TQ${i}`), capacidadGal: 500 },
      });
    }
    return prisma.servicio.create({
      data: {
        instalacionId: instalacion.id,
        baseId: bases.CTL,
        actividadId,
        codigoActa: unico('ACTA').toUpperCase(),
        fechaAsignacion: new Date('2026-10-15T00:00:00.000Z'),
        estado: 'EJECUTADO',
        inicioReal: new Date('2026-11-26T14:00:00.000Z'),
        culminadoEn: new Date('2026-11-27T20:00:00.000Z'),
      },
    });
  }

  it('solo entran los roles con permiso del módulo', async () => {
    expect((await get('/plantillas-informe', analista)).status).toBe(403);
    expect((await get('/plantillas-informe', gerencia)).status).toBe(200);
  });

  it('trae cargadas las plantillas de los formatos de CITEC', async () => {
    const { body } = await get('/plantillas-informe', gerencia);
    const nombres = body.plantillas.map((p: { nombre: string }) => p.nombre);
    expect(nombres).toEqual(
      expect.arrayContaining([
        'Mantenimiento y visita técnica',
        'Cambio de válvulas',
        'Presurización de nitrógeno',
        'Rotación de tanque',
      ]),
    );
    const mantenimiento = body.plantillas.find(
      (p: { nombre: string }) => p.nombre === 'Mantenimiento y visita técnica',
    );
    expect(mantenimiento.items).toHaveLength(50);
  });

  it('REQ-149: la plantilla de Rotación separa el tanque retirado del nuevo', async () => {
    const { body } = await get('/plantillas-informe', gerencia);
    const rotacion = body.plantillas.find(
      (p: { nombre: string }) => p.nombre === 'Rotación de tanque',
    );
    const items = rotacion.items as { descripcion: string; porTanque: boolean }[];
    expect(items.filter((i) => i.descripcion.startsWith('Tanque retirado:'))).toHaveLength(3);
    expect(items.filter((i) => i.descripcion.startsWith('Tanque nuevo:'))).toHaveLength(3);
    // Son dos tanques distintos: ningún ítem se repite «por tanque».
    expect(items.some((i) => i.porTanque)).toBe(false);
    expect(rotacion.conclusiones.join()).toContain('{retirado}');
    expect(rotacion.conclusiones.join()).toContain('{nuevo}');
  });

  it('REQ-149: en una rotación las conclusiones llevan la serie de cada tanque', async () => {
    const actividad = await crearActividad();
    await crearPlantilla([actividad.id], {
      conclusiones: ['Se retiró el tanque {retirado}.', 'Se instaló el tanque {nuevo}.'],
    });
    const { id } = await crearServicio(actividad.id, 1);
    const tanque = await prisma.tanque.findFirstOrThrow({
      where: { instalacion: { servicios: { some: { id } } } },
    });
    const ot = String(Math.floor(10_000_000 + Math.random() * 89_999_999));
    await prisma.servicio.update({
      where: { id },
      data: { codigoActa: `${ot}ROTTNQCTL${ot}`, tanqueId: tanque.id },
    });
    const { body } = await get(`/expedientes-acta/${id}/conclusiones-propuestas`, gerencia);
    expect(body.map((c: { texto: string }) => c.texto)).toEqual([
      `Se retiró el tanque de serie ${tanque.serie}.`,
      'Se instaló el tanque nuevo.',
    ]);
  });

  it('crea la plantilla, ajusta las fotos al modo y la asigna a la actividad', async () => {
    const actividad = await crearActividad();
    const plantilla = await crearPlantilla([actividad.id]);
    expect(plantilla.items.map((i) => i.fotosMinimas)).toEqual([1, 1, 2, 1, 0]);
    expect(plantilla.actividades.map((a) => a.id)).toEqual([actividad.id]);

    const repetida = await post('/plantillas-informe', gerencia, {
      nombre: plantilla.nombre.toUpperCase(),
      titulo: 'OTRO INFORME',
      items: ITEMS,
    });
    expect(repetida.status).toBe(409);
    const sinItems = await post('/plantillas-informe', gerencia, {
      nombre: unico('Plantilla vacía'),
      titulo: 'INFORME VACÍO',
      items: [],
    });
    expect(sinItems.status).toBe(400);
  });

  it('al editar retira los ítems que ya no vienen y mueve la actividad de plantilla', async () => {
    const actividad = await crearActividad();
    const primera = await crearPlantilla([actividad.id]);
    const segunda = await crearPlantilla([actividad.id]);
    const registro = await prisma.actividadPrincipal.findUniqueOrThrow({
      where: { id: actividad.id },
    });
    expect(registro.plantillaInformeId).toBe(segunda.id);

    const editada = await put(`/plantillas-informe/${primera.id}`, gerencia, {
      nombre: primera.nombre,
      titulo: 'INFORME DEMO EDITADO',
      actividadIds: [],
      items: [
        { id: primera.items[2]!.id, descripcion: 'Válvula demo corregida', modo: 'ANTES_DESPUES' },
        { descripcion: 'Foto nueva demo', modo: 'FOTO', fotosMinimas: 4 },
      ],
    });
    expect(editada.status).toBe(200);
    expect(editada.body.items.map((i: { descripcion: string }) => i.descripcion)).toEqual([
      'Válvula demo corregida',
      'Foto nueva demo',
    ]);
    expect(editada.body.items[1].fotosMinimas).toBe(4);
    const retirados = await prisma.plantillaInformeItem.count({
      where: { plantillaId: primera.id, retiradoEn: { not: null } },
    });
    expect(retirados).toBe(4);

    const ajeno = await put(`/plantillas-informe/${primera.id}`, gerencia, {
      nombre: primera.nombre,
      titulo: 'INFORME DEMO EDITADO',
      items: [{ id: segunda.items[0]!.id, descripcion: 'Ítem ajeno', modo: 'FOTO' }],
    });
    expect(ajeno.status).toBe(409);
  });

  it('aplica la plantilla: casilleros por tanque, sin duplicar y con sus faltantes', async () => {
    const actividad = await crearActividad();
    const plantilla = await crearPlantilla([actividad.id]);
    const servicio = await crearServicio(actividad.id, 2);
    const ruta = `/expedientes-acta/${servicio.id}`;

    const antes = (await get(ruta, gerencia)).body;
    expect(antes.plantilla).toEqual({ id: plantilla.id, nombre: plantilla.nombre, porAplicar: 7 });
    expect(antes.campos.find((c: { clave: string }) => c.clave === 'tituloInforme').valor).toBe(
      'INFORME DEMO DE PLANTILLA',
    );
    expect(antes.faltantes).toContain(
      `Fotos del informe: aplica la plantilla «${plantilla.nombre}»`,
    );

    // Un grupo a mano, previo a la plantilla, queda al final.
    await post(`${ruta}/grupos`, gerencia, { descripcion: 'Grupo a mano demo' });
    const aplicada = await post(`${ruta}/aplicar-plantilla`, gerencia);
    expect(aplicada.status).toBe(201);
    const grupos = aplicada.body.grupos as Grupo[];
    expect(grupos.map((g) => g.descripcion)).toEqual([
      'Fachada demo',
      'Placa demo · Tanque N°1',
      'Válvula demo · Tanque N°1',
      'Placa demo · Tanque N°2',
      'Válvula demo · Tanque N°2',
      'Tablero demo',
      'Video demo',
      'Grupo a mano demo',
    ]);
    expect(aplicada.body.plantilla.porAplicar).toBe(0);
    expect(grupos[2]).toMatchObject({ modo: 'ANTES_DESPUES', falta: 'faltan 2 fotos' });
    expect(grupos[5]).toMatchObject({ obligatorio: false, falta: null });
    expect(grupos[7]).toMatchObject({ modo: 'LIBRE', falta: null });
    // Fachada, 2 placas, 2 válvulas y el video; el tablero es opcional.
    expect(aplicada.body.faltantes).toContain(
      'Fotos del informe: faltan 6 casilleros obligatorios',
    );

    // Volver a aplicar no duplica; un casillero retirado no vuelve.
    await post(`/expedientes-acta/grupos/${grupos[5]!.id}/retirar`, gerencia);
    const otraVez = await post(`${ruta}/aplicar-plantilla`, gerencia);
    expect(otraVez.body.grupos).toHaveLength(7);
    expect(otraVez.body.plantilla.porAplicar).toBe(0);

    // Las fotos completan el casillero.
    expect((await foto(grupos[2]!.id)).status).toBe(201);
    const conDos = (await foto(grupos[2]!.id)).body.grupos as Grupo[];
    expect(conDos.find((g) => g.id === grupos[2]!.id)).toMatchObject({
      completo: true,
      falta: null,
    });

    // El video se verifica sin subir archivo; en otro casillero la marca no aplica.
    const video = grupos[6]!;
    const verificado = await put(`/expedientes-acta/grupos/${video.id}`, gerencia, {
      descripcion: video.descripcion,
      verificado: true,
    });
    expect(verificado.status).toBe(200);
    const despues = verificado.body.grupos as Grupo[];
    expect(despues.find((g) => g.id === video.id)).toMatchObject({ verificado: true, falta: null });
    const enFoto = await put(`/expedientes-acta/grupos/${grupos[0]!.id}`, gerencia, {
      descripcion: grupos[0]!.descripcion,
      verificado: true,
    });
    expect((enFoto.body.grupos as Grupo[]).find((g) => g.id === grupos[0]!.id)!.verificado).toBe(
      false,
    );

    const bitacora = await prisma.bitacora.findFirst({
      where: { entidad: 'ExpedienteActa', accion: 'APLICAR_PLANTILLA' },
      orderBy: { id: 'desc' },
    });
    expect(bitacora).not.toBeNull();
  });

  it('un ítem agregado después a la plantilla entra al volver a aplicarla', async () => {
    const actividad = await crearActividad();
    const plantilla = await crearPlantilla([actividad.id]);
    const servicio = await crearServicio(actividad.id, 1);
    const ruta = `/expedientes-acta/${servicio.id}`;
    const primera = await post(`${ruta}/aplicar-plantilla`, gerencia);
    expect(primera.body.grupos).toHaveLength(5);

    await put(`/plantillas-informe/${plantilla.id}`, gerencia, {
      nombre: plantilla.nombre,
      titulo: 'INFORME DEMO DE PLANTILLA',
      actividadIds: [actividad.id],
      items: [
        { descripcion: 'Ingreso demo', modo: 'FOTO' },
        ...plantilla.items.map((i, n) => ({ id: i.id, ...ITEMS[n] })),
      ],
    });
    expect((await get(ruta, gerencia)).body.plantilla.porAplicar).toBe(1);
    const segunda = await post(`${ruta}/aplicar-plantilla`, gerencia);
    expect((segunda.body.grupos as Grupo[]).map((g) => g.descripcion)).toEqual([
      'Ingreso demo',
      'Fachada demo',
      'Placa demo',
      'Válvula demo',
      'Tablero demo',
      'Video demo',
    ]);
  });

  it('las conclusiones propuestas salen de la plantilla', async () => {
    const actividad = await crearActividad();
    await crearPlantilla([actividad.id]);
    const servicio = await crearServicio(actividad.id, 1);
    const { body } = await get(
      `/expedientes-acta/${servicio.id}/conclusiones-propuestas`,
      gerencia,
    );
    expect(body).toEqual([
      { texto: 'Se cambiaron las válvulas demo.', pendiente: false },
      { texto: 'No hubo fugas en la prueba demo.', pendiente: false },
    ]);
  });

  it('sin plantilla activa la actividad sigue con grupos libres', async () => {
    const actividad = await crearActividad();
    const servicio = await crearServicio(actividad.id, 1);
    const ruta = `/expedientes-acta/${servicio.id}`;
    expect((await get(ruta, gerencia)).body.plantilla).toBeNull();
    expect((await post(`${ruta}/aplicar-plantilla`, gerencia)).status).toBe(409);

    await crearPlantilla([actividad.id], { activo: false });
    expect((await get(ruta, gerencia)).body.plantilla).toBeNull();
  });
});
