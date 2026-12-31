import { INestApplication } from '@nestjs/common';
import { PDFDocument } from 'pdf-lib';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  armarExpediente,
  seleccionExpediente,
  type ExpedienteArmado,
} from '../src/acta-liquidacion/expediente.js';
import { evidenciasPendientes } from '../src/acta-liquidacion/evidencias.js';
import { htmlDeTanda, tandasDelExpediente } from '../src/acta-liquidacion/expediente.html.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { asegurarBases, crearApp, crearUsuarioConToken, unico } from './util.js';

const XSS = '<script>alert("x")</script>';
/** PNG válido de 1 × 1 px. */
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

type Usuario = Awaited<ReturnType<typeof crearUsuarioConToken>>;

interface Grupo {
  id: number;
  descripcion: string;
  seccion: string;
  tanqueId: number | null;
  sinFoto: string | null;
  completo: boolean;
  falta: string | null;
}

/** El informe completo en un solo HTML, como si se imprimiera de una vez. */
const htmlDelInforme = (expediente: ExpedienteArmado, borrador = false) =>
  tandasDelExpediente(expediente, true)
    .informe.map((tanda) => htmlDeTanda(expediente, tanda, { imagenes: new Map(), borrador }))
    .join('');

const cuerpoVacio = {
  datos: {
    campos: {},
    documentos: {},
    conclusiones: null,
    tanques: {},
    gruposLinea: {},
    lineasConNota: [],
    tanqueNuevoId: null,
  },
  responsableId: null,
  cotizadorId: null,
  ingenieroId: null,
  incluirLegajo: false,
};

describe('Informe largo de 13 secciones (REQ-153)', { timeout: 120_000 }, () => {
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
  const get = (ruta: string, usuario = gerencia) => http().get(`/api${ruta}`).set(usuario.auth);
  const post = (ruta: string, cuerpo: object = {}, usuario = gerencia) =>
    http().post(`/api${ruta}`).set(usuario.auth).send(cuerpo);
  const put = (ruta: string, cuerpo: object = {}, usuario = gerencia) =>
    http().put(`/api${ruta}`).set(usuario.auth).send(cuerpo);
  const foto = (grupoId: number) =>
    http()
      .post(`/api/expedientes-acta/grupos/${grupoId}/fotos`)
      .set(gerencia.auth)
      .attach('archivo', PNG, { filename: 'foto.png', contentType: 'image/png' });

  const ITEMS = [
    { descripcion: 'Fachada demo', modo: 'FOTO', seccion: 'ESTABLECIMIENTO' },
    { descripcion: 'Placa demo', modo: 'FOTO', porTanque: true, seccion: 'ELEMENTOS' },
    { descripcion: 'Vaporizador demo', modo: 'FOTO', obligatorio: false, seccion: 'ELEMENTOS' },
    { descripcion: 'Quemador demo', modo: 'FOTO', obligatorio: false, seccion: 'ELEMENTOS' },
    { descripcion: 'Válvula de alivio demo', modo: 'FOTO', seccion: 'ELEMENTOS' },
    { descripcion: 'Pintado demo', modo: 'ANTES_DESPUES', porTanque: true },
  ];

  /** Servicio ejecutado ficticio cuya actividad usa el informe largo. */
  async function crearServicio(tanques = 2, plantilla: object = {}) {
    const actividad = await prisma.actividadPrincipal.create({
      data: { codigo: unico('ACT').toUpperCase(), nombre: 'Preventivo demo' },
    });
    const creada = await post('/plantillas-informe', {
      nombre: unico('Plantilla larga'),
      titulo: 'INFORME LARGO DEMO',
      formato: 'LARGO',
      actividadIds: [actividad.id],
      items: ITEMS,
      ...plantilla,
    }).expect(201);
    const instalacion = await prisma.instalacion.create({
      data: { numero: unico('INS'), razonSocial: 'Cliente ficticio', baseId: bases.CTL },
    });
    const ids: number[] = [];
    for (let i = 0; i < tanques; i++) {
      const tanque = await prisma.tanque.create({
        data: { instalacionId: instalacion.id, serie: `TQ${i}-${unico('S')}`, capacidadGal: 500 },
      });
      ids.push(tanque.id);
    }
    const servicio = await prisma.servicio.create({
      data: {
        instalacionId: instalacion.id,
        baseId: bases.CTL,
        actividadId: actividad.id,
        codigoActa: unico('ACTA').toUpperCase(),
        fechaAsignacion: new Date('2026-10-15T00:00:00.000Z'),
        estado: 'EJECUTADO',
        inicioReal: new Date('2026-11-26T14:00:00.000Z'),
        culminadoEn: new Date('2026-11-27T20:00:00.000Z'),
      },
    });
    return {
      servicioId: servicio.id,
      ruta: `/expedientes-acta/${servicio.id}`,
      instalacionId: instalacion.id,
      tanqueIds: ids,
      plantilla: creada.body as { id: number; formato: string; items: { seccion: string }[] },
    };
  }

  const armado = async (servicioId: number) =>
    armarExpediente(
      await prisma.servicio.findUniqueOrThrow({
        where: { id: servicioId },
        select: seleccionExpediente,
      }),
      new Date('2026-12-10T00:00:00.000Z'),
    );
  const grupoDe = (grupos: Grupo[], texto: string) =>
    grupos.find((g) => g.descripcion.startsWith(texto))!;

  it('la plantilla de mantenimiento de CITEC usa el informe largo; las demás, el corto', async () => {
    const { body } = await get('/plantillas-informe').expect(200);
    const de = (nombre: string) =>
      body.plantillas.find((p: { nombre: string }) => p.nombre === nombre) as {
        formato: string;
        items: { descripcion: string; seccion: string }[];
      };
    const mantenimiento = de('Mantenimiento y visita técnica');
    expect(mantenimiento.formato).toBe('LARGO');
    const secciones = Object.fromEntries(
      mantenimiento.items.map((i) => [i.descripcion, i.seccion]),
    );
    expect(secciones).toMatchObject({
      'Fachada de la instalación': 'ESTABLECIMIENTO',
      'Placa del tanque': 'ELEMENTOS',
      Vaporizador: 'ELEMENTOS',
      'Prueba de hermeticidad a la línea de consumo (60 psi)': 'TRABAJOS',
      'Video de las pruebas jabonosas': 'TRABAJOS',
    });
    for (const nombre of ['Cambio de válvulas', 'Rotación de tanque']) {
      expect(de(nombre).formato).toBe('CORTO');
    }
  });

  it('al editar la plantilla sin decir formato ni sección, conserva los que tenía', async () => {
    const { plantilla } = await crearServicio(1);
    expect(plantilla.formato).toBe('LARGO');
    const { body: listado } = await get('/plantillas-informe').expect(200);
    const actual = listado.plantillas.find((p: { id: number }) => p.id === plantilla.id);
    const { body } = await put(`/plantillas-informe/${plantilla.id}`, {
      nombre: actual.nombre,
      titulo: 'INFORME EDITADO',
      items: actual.items.map(({ seccion: _, ...item }: { seccion: string }) => item),
    }).expect(200);
    expect(body.formato).toBe('LARGO');
    expect(body.items.map((i: { seccion: string }) => i.seccion)).toEqual(
      plantilla.items.map((i) => i.seccion),
    );
  });

  it('el acta toma el formato de su plantilla y se puede cambiar solo en ella', async () => {
    const { servicioId, ruta } = await crearServicio(1);
    const { body } = await get(ruta).expect(200);
    expect(body).toMatchObject({ formato: 'LARGO', formatoAutomatico: 'LARGO' });
    expect(body.faltantes).toContain('Accesorios en redes de la instalación: ninguno registrado');

    const corto = await put(ruta, {
      ...cuerpoVacio,
      datos: { ...cuerpoVacio.datos, formatoInforme: 'CORTO' },
    }).expect(200);
    expect(corto.body).toMatchObject({ formato: 'CORTO', formatoAutomatico: 'LARGO' });
    expect(corto.body.faltantes.join()).not.toContain('Accesorios en redes');
    const html = htmlDelInforme(await armado(servicioId));
    expect(html).toContain('6. CONCLUSIONES');
    expect(html).not.toContain('5. ACCESORIOS EN REDES');
  });

  it('imprime las 13 secciones, con «-», «NINGUNA» y «NO APLICA» donde no hay datos', async () => {
    const { servicioId, ruta } = await crearServicio(1);
    await put(ruta, {
      ...cuerpoVacio,
      datos: {
        ...cuerpoVacio.datos,
        conclusiones: ['Conclusión demo.'],
        elementos: {
          REGULADOR_PRIMERA: [
            { marca: 'Marca Demo', codigo: 'COD-1', fabricacion: '01/2026' },
            { marca: XSS },
          ],
          VAPORIZADOR: [{ marca: 'Vapor Demo', capacidad: '40' }],
        },
        recomendaciones: ['Cambiar el regulador demo.'],
        observaciones: { TANQUES: ['Pintura gastada demo.'] },
        observacionesEquipos: { QUEMADOR: 'Llama irregular demo.' },
      },
    }).expect(200);
    const { body: conGrupos } = await post(`${ruta}/aplicar-plantilla`).expect(201);
    for (const grupo of conGrupos.grupos as Grupo[]) await foto(grupo.id).expect(201);
    await post(`${ruta}/grupos`, { descripcion: 'Zona limpia demo', seccion: 'INSTALACION' });
    const { body } = await get(ruta);
    await foto(grupoDe(body.grupos, 'Zona limpia').id).expect(201);

    const html = htmlDelInforme(await armado(servicioId));
    const titulos = [
      '1. INFORMACIÓN DE CLIENTE',
      '2. TIPO DE INSTALACIÓN',
      '3. TANQUES INSPECCIONADOS',
      '4. ACCESORIOS DE LOS TANQUES',
      '5. ACCESORIOS EN REDES',
      '5.7. Válvula Pull Away',
      '6. EQUIPOS DE LA INSTALACIÓN',
      '6.9. Extintor',
      '7. EVIDENCIA FOTOGRÁFICA (DEL ESTABLECIMIENTO)',
      '8. EVIDENCIA FOTOGRÁFICA DE ELEMENTOS DE LA INSTALACIÓN',
      '9. EVIDENCIA FOTOGRÁFICA (MANTENIMIENTO REALIZADO)',
      '10. EVIDENCIA FOTOGRÁFICA DE LA INSTALACIÓN',
      '11. CONCLUSIONES',
      '12. RECOMENDACIONES',
      '13. OBSERVACIONES GENERALES',
      '13.5. Observaciones en equipos varios',
    ];
    const posiciones = titulos.map((t) => html.indexOf(`>${t}</h`));
    expect(posiciones.every((p) => p > 0)).toBe(true);
    expect([...posiciones].sort((a, b) => a - b)).toEqual(posiciones);
    expect(html).not.toContain('6. CONCLUSIONES');
    expect(html).not.toContain(XSS);
    expect(html).toContain('<td class="centro">COD-1</td>');
    expect(html).toContain('<li>Cambiar el regulador demo.</li>');
    expect(html).toContain('<li>Pintura gastada demo.</li>');
    // 13.1, 13.2 y 13.4 sin observaciones; el vaporizador existe y la bomba no.
    expect(html.match(/<p class="sin-observaciones">NINGUNA<\/p>/g)).toHaveLength(3);
    expect(html).toContain('<td class="etq">Vaporizador</td><td>NINGUNA</td>');
    expect(html).toContain('<td class="etq">Quemador</td><td>Llama irregular demo.</td>');
    expect(html).toContain('<td class="etq">Bomba</td><td>NO APLICA</td>');

    const { body: word } = await get(`${ruta}/word`).expect(200).buffer().parse(leerBinario);
    expect((word as Buffer).subarray(0, 2).toString()).toBe('PK');
    const { body: pdf } = await get(`${ruta}/vista-previa.pdf`)
      .expect(200)
      .buffer()
      .parse(leerBinario);
    expect((await PDFDocument.load(pdf as Buffer)).getPageCount()).toBeGreaterThan(5);
  });

  it('cada foto va en su sección: elementos numerados y trabajos por tanque', async () => {
    const { servicioId, ruta, tanqueIds } = await crearServicio(2);
    const { body: conGrupos } = await post(`${ruta}/aplicar-plantilla`).expect(201);
    const grupos = conGrupos.grupos as Grupo[];
    const placa2 = grupos.find(
      (g) => g.descripcion.startsWith('Placa') && g.tanqueId === tanqueIds[1],
    )!;
    const pintado1 = grupos.find(
      (g) => g.descripcion.startsWith('Pintado') && g.tanqueId === tanqueIds[0],
    )!;
    expect(placa2).toMatchObject({ seccion: 'ELEMENTOS' });
    await foto(placa2.id).expect(201);
    await foto(pintado1.id).expect(201);
    await foto(pintado1.id).expect(201);
    // Un trabajo agregado a mano: primero de toda la instalación, luego del segundo tanque.
    const { body: conTrabajo } = await post(`${ruta}/grupos`, {
      descripcion: 'Cambio de regulador demo',
    }).expect(201);
    const trabajo = grupoDe(conTrabajo.grupos, 'Cambio de regulador');
    expect(trabajo).toMatchObject({ seccion: 'TRABAJOS', tanqueId: null });
    await foto(trabajo.id).expect(201);

    const expediente = await armado(servicioId);
    const [serie1, serie2] = expediente.tanques.map((t) => t.valores.serie);
    const numeroDe = (id: number) => expediente.tanques.findIndex((t) => t.id === id) + 1;
    let html = htmlDelInforme(expediente);
    expect(html).toContain(
      `8.1. PLACA DEMO · TANQUE ${numeroDe(placa2.tanqueId!)} DE SERIE: ${
        numeroDe(placa2.tanqueId!) === 1 ? serie1 : serie2
      }`.toUpperCase(),
    );
    expect(html).toContain('9.1. TRABAJOS REALIZADOS EN EL TANQUE');
    expect(html).toContain('(ACTIVIDAD 1: FOTO ANTES Y FOTO DESPUÉS; PINTADO DEMO)');
    expect(html).toContain('9.2. TRABAJOS REALIZADOS EN LA INSTALACIÓN');
    expect(html).toContain('(ACTIVIDAD 1: CAMBIO DE REGULADOR DEMO)');
    // La sección sin fotos no sale y las demás conservan su número.
    expect(html).not.toContain('7. EVIDENCIA FOTOGRÁFICA');
    expect(html).not.toContain('10. EVIDENCIA FOTOGRÁFICA');

    await put(`/expedientes-acta/grupos/${trabajo.id}`, {
      descripcion: 'Cambio de regulador demo',
      tanqueId: pintado1.tanqueId,
    }).expect(200);
    html = htmlDelInforme(await armado(servicioId));
    expect(html).toContain('(ACTIVIDAD 2: CAMBIO DE REGULADOR DEMO)');
    expect(html).not.toContain('EN LA INSTALACIÓN</h3>');

    // Ni un tanque de otra instalación, ni cambiar el que puso la plantilla.
    const otro = await crearServicio(1);
    await put(`/expedientes-acta/grupos/${trabajo.id}`, {
      descripcion: 'Cambio de regulador demo',
      tanqueId: otro.tanqueIds[0],
    }).expect(400);
    await put(`/expedientes-acta/grupos/${placa2.id}`, {
      descripcion: placa2.descripcion,
      tanqueId: null,
    }).expect(409);
  });

  it('un elemento sin foto dice por qué, deja de faltar y vuelve a contar si llega su foto', async () => {
    const { servicioId, ruta } = await crearServicio(1);
    const { body: conGrupos } = await post(`${ruta}/aplicar-plantilla`).expect(201);
    const alivio = grupoDe(conGrupos.grupos, 'Válvula de alivio');
    expect(alivio.falta).toBe('falta 1 foto');
    const marcar = (sinFoto: string | null) =>
      put(`/expedientes-acta/grupos/${alivio.id}`, { descripcion: alivio.descripcion, sinFoto });

    const { body: marcado } = await marcar('INACCESIBLE').expect(200);
    expect(grupoDe(marcado.grupos, 'Válvula de alivio')).toMatchObject({
      sinFoto: 'INACCESIBLE',
      completo: true,
      falta: null,
    });
    const pendientes = await evidenciasPendientes(prisma, servicioId);
    expect(pendientes.map((p) => p.descripcion)).not.toContain('Válvula de alivio demo');

    // Los equipos opcionales sin foto se marcan de una vez; los obligatorios, no.
    const { body: sinEquipos } = await post(`${ruta}/grupos/no-cuenta`).expect(201);
    expect(grupoDe(sinEquipos.grupos, 'Vaporizador').sinFoto).toBe('NO_CUENTA');
    expect(grupoDe(sinEquipos.grupos, 'Quemador').sinFoto).toBe('NO_CUENTA');
    expect(grupoDe(sinEquipos.grupos, 'Placa').sinFoto).toBeNull();
    await post(`${ruta}/grupos/no-cuenta`).expect(409);
    const html = htmlDelInforme(await armado(servicioId));
    expect(html.match(/\*NO CUENTA CON DICHO ELEMENTO/g)).toHaveLength(2);
    expect(html).toContain('*ELEMENTO INACCESIBLE');

    await foto(alivio.id).expect(201);
    const { body: conFoto } = await get(ruta).expect(200);
    expect(grupoDe(conFoto.grupos, 'Válvula de alivio').sinFoto).toBeNull();
    await marcar('NO_CUENTA').expect(409);
  });

  it('los accesorios y equipos se guardan en la instalación y la siguiente acta los trae', async () => {
    const { ruta, instalacionId } = await crearServicio(1);
    const elementos = { EXTINTOR: [{ serie: 'E-1' }, { serie: '  ' }], BOMBA: [] };
    const { body } = await put(`${ruta}/elementos`, { elementos }).expect(200);
    expect(body.elementosInstalacion.EXTINTOR).toEqual([{ serie: 'E-1' }]);
    expect(body.elementos.EXTINTOR).toEqual([{ serie: 'E-1' }]);
    // Solo cambian los tipos que llegan.
    await put(`${ruta}/elementos`, { elementos: { TABLERO: [{ tag: 'T-1' }] } }).expect(200);
    const instalacion = await prisma.instalacion.findUniqueOrThrow({
      where: { id: instalacionId },
    });
    expect(instalacion.elementos).toEqual({
      EXTINTOR: [{ serie: 'E-1' }],
      BOMBA: [],
      TABLERO: [{ tag: 'T-1' }],
    });
    // Lo corregido solo en el acta no toca la instalación.
    const { body: corregida } = await put(ruta, {
      ...cuerpoVacio,
      datos: { ...cuerpoVacio.datos, elementos: { EXTINTOR: [{ serie: 'E-2' }] } },
    }).expect(200);
    expect(corregida.elementos.EXTINTOR).toEqual([{ serie: 'E-2' }]);
    expect(corregida.elementosInstalacion.EXTINTOR).toEqual([{ serie: 'E-1' }]);
    expect(corregida.elementos.TABLERO).toEqual([{ tag: 'T-1' }]);

    await put(`${ruta}/elementos`, { elementos }, analista).expect(403);
    await put(`${ruta}/elementos`, { elementos: { COHETE: [] } }).expect(400);
    await put(`${ruta}/elementos`, { elementos: { TABLERO: [{ marca: 'X' }] } }).expect(400);
    const registro = await prisma.bitacora.findFirst({
      where: { entidad: 'Instalacion', entidadId: String(instalacionId) },
      orderBy: { id: 'desc' },
    });
    expect(registro?.accion).toBe('EDITAR');
  });
});

/** Lee la respuesta como binario (supertest la trata como texto). */
function leerBinario(
  respuesta: request.Response,
  listo: (error: Error | null, cuerpo: Buffer) => void,
) {
  const trozos: Buffer[] = [];
  const flujo = respuesta as unknown as NodeJS.ReadableStream;
  flujo.on('data', (trozo: Buffer) => trozos.push(Buffer.from(trozo)));
  flujo.on('end', () => listo(null, Buffer.concat(trozos)));
}
