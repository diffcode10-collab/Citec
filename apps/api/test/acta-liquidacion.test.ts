import { INestApplication } from '@nestjs/common';
import { PDFDocument } from 'pdf-lib';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { armarExpediente, seleccionExpediente } from '../src/acta-liquidacion/expediente.js';
import { leerImagen } from '../src/acta-liquidacion/expediente.docx.js';
import { htmlExpediente } from '../src/acta-liquidacion/expediente.html.js';
import { unirPdf } from '../src/acta-liquidacion/unir-pdf.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { asegurarBases, crearApp, crearUsuarioConToken, unico } from './util.js';

const XSS = '<script>alert("x")</script>';
/** PNG válido de 1 × 1 px. */
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

type Usuario = Awaited<ReturnType<typeof crearUsuarioConToken>>;

async function pdfDe(paginas: number): Promise<Buffer> {
  const documento = await PDFDocument.create();
  for (let i = 0; i < paginas; i++) documento.addPage([300, 300]);
  return Buffer.from(await documento.save());
}

const paginasDe = async (archivo: Buffer) => (await PDFDocument.load(archivo)).getPageCount();

describe('Acta de liquidación: expediente para Solgas (REQ-099)', { timeout: 120_000 }, () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let bases: Record<'CTN' | 'CTL' | 'CTS', number>;
  let gerencia: Usuario;
  let coordinacion: Usuario;
  let analista: Usuario;

  beforeAll(async () => {
    ({ app, prisma } = await crearApp());
    bases = await asegurarBases(prisma);
    // La migración siembra el permiso; se asegura aquí por si otra prueba lo cambió.
    for (const rol of ['COORDINACION', 'ADMINISTRACION'] as const) {
      await prisma.permisoModulo.upsert({
        where: { rol_modulo: { rol, modulo: 'ACTA_LIQUIDACION' } },
        update: {},
        create: { rol, modulo: 'ACTA_LIQUIDACION' },
      });
    }
    await prisma.permisoModulo.deleteMany({
      where: { rol: 'ANALISTA', modulo: 'ACTA_LIQUIDACION' },
    });
    gerencia = await crearUsuarioConToken(app, prisma, 'GERENCIA');
    coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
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
  const subir = (ruta: string, usuario: Usuario, archivo: Buffer, nombre: string, tipo: string) =>
    http()
      .post(`/api${ruta}`)
      .set(usuario.auth)
      .attach('archivo', archivo, { filename: nombre, contentType: tipo });

  /** Servicio ejecutado ficticio; con `final`, una valorización FINAL de 2 líneas (US$ 150). */
  async function crearServicio({ final = true, ejecutado = true } = {}) {
    const instalacion = await prisma.instalacion.create({
      data: {
        numero: unico('INS'),
        razonSocial: `Cliente ficticio ${XSS}`,
        baseId: bases.CTL,
        direccion: 'Av. Ficticia 123',
        distrito: 'Distrito Demo',
        departamento: 'Región Demo',
        contactoNombre: 'Contacto Demo',
      },
    });
    const tanque = await prisma.tanque.create({
      data: {
        instalacionId: instalacion.id,
        serie: unico('TQ'),
        capacidadGal: 500,
        anioFabricacion: 2010,
      },
    });
    const actividad = await prisma.actividadPrincipal.create({
      data: { codigo: unico('ACT').toUpperCase(), nombre: 'Cambio de válvulas demo' },
    });
    const servicio = await prisma.servicio.create({
      data: {
        instalacionId: instalacion.id,
        baseId: bases.CTL,
        actividadId: actividad.id,
        tanqueId: tanque.id,
        codigoActa: unico('ACTA').toUpperCase(),
        fechaAsignacion: new Date('2026-10-15T00:00:00.000Z'),
        ingenieroSolgas: 'Ingeniero Demo',
        ...(ejecutado && {
          estado: 'EJECUTADO',
          inicioReal: new Date('2026-11-26T14:00:00.000Z'),
          culminadoEn: new Date('2026-11-27T20:00:00.000Z'),
        }),
      },
    });
    let lineaMaterial: number | null = null;
    if (final) {
      const conFrase = await prisma.partida.create({
        data: {
          codigo: unico('PT').toUpperCase(),
          descripcion: 'Trasiego demo',
          unidad: 'GLOBAL',
          fraseConclusion: 'Se realizó el trasiego de GLP hacia un tanque provisional',
        },
      });
      const sinFrase = await prisma.partida.create({
        data: { codigo: unico('PT').toUpperCase(), descripcion: 'Barrido demo', unidad: 'UND' },
      });
      const version = await prisma.versionValorizacion.create({
        data: {
          servicioId: servicio.id,
          numero: 1,
          estado: 'FINAL',
          numeroCotizacion: 'COT-DEMO-001',
          tipoCambio: 3.8,
          fechaTipoCambio: new Date('2026-10-15T00:00:00.000Z'),
          factorRentabilidad: 1.3,
          ingresoUsd: 150,
          validadoEn: new Date('2026-12-01T15:00:00.000Z'),
          lineas: {
            create: [
              {
                seccion: 'ACTIVIDAD_SECUNDARIA',
                partidaId: conFrase.id,
                descripcion: 'Trasiego demo',
                unidad: 'GLOBAL',
                cantidad: 1,
                precioUnitario: 70,
                ingresoUsd: 70,
                orden: 1,
              },
              {
                seccion: 'ACTIVIDAD_SECUNDARIA',
                partidaId: sinFrase.id,
                descripcion: 'Barrido demo',
                unidad: 'UND',
                cantidad: 1,
                precioUnitario: 30,
                ingresoUsd: 30,
                orden: 2,
              },
              {
                seccion: 'SUMINISTRO',
                descripcion: 'Válvula demo',
                unidad: 'UND',
                cantidad: 1,
                precioUnitario: 50,
                ingresoUsd: 50,
                orden: 3,
              },
              {
                seccion: 'OTRO',
                descripcion: 'Andamio no cobrable',
                unidad: 'UND',
                cantidad: 1,
                precioUnitario: 99,
                ingresoUsd: 0,
                cobrable: false,
                orden: 4,
              },
            ],
          },
        },
        select: { lineas: { select: { id: true, seccion: true } } },
      });
      lineaMaterial = version.lineas.find((l) => l.seccion === 'SUMINISTRO')!.id;
    }
    return {
      servicioId: servicio.id,
      codigoActa: servicio.codigoActa,
      tanqueId: tanque.id,
      lineaMaterial,
    };
  }

  const cuerpoVacio = {
    datos: { campos: {}, documentos: {}, conclusiones: null, tanques: {}, gruposLinea: {} },
    responsableId: null,
    cotizadorId: null,
    ingenieroId: null,
    incluirLegajo: true,
  };

  const campoDe = (cuerpo: { campos: { clave: string }[] }, clave: string) =>
    cuerpo.campos.find((c) => c.clave === clave) as unknown as {
      automatico: string;
      manual: string | null;
      valor: string;
      falta: boolean;
    };

  it('solo entran los roles con permiso del módulo', async () => {
    const { servicioId } = await crearServicio();
    await get('/expedientes-acta', analista).expect(403);
    await get(`/expedientes-acta/${servicioId}`, analista).expect(403);
    await get('/firmantes', analista).expect(403);
    await get('/expedientes-acta', coordinacion).expect(200);
    await get('/firmantes', gerencia).expect(200);
  });

  it('lista los servicios ejecutados con el estado del expediente', async () => {
    const ejecutado = await crearServicio();
    const pendiente = await crearServicio({ final: false, ejecutado: false });
    const lista = await get('/expedientes-acta', coordinacion)
      .query({ q: ejecutado.codigoActa })
      .expect(200);
    expect(lista.body).toHaveLength(1);
    expect(lista.body[0]).toMatchObject({
      servicioId: ejecutado.servicioId,
      estado: 'SIN_EMPEZAR',
      tieneFinal: true,
      // Culminó el 27/11: 7 días para el informe y el acta (REQ-119).
      cierre: { vence: '2026-12-04' },
    });
    const otra = await get('/expedientes-acta', coordinacion)
      .query({ q: pendiente.codigoActa })
      .expect(200);
    expect(otra.body).toHaveLength(0);
    // Un servicio que aún no se ejecuta no admite expediente.
    await put(`/expedientes-acta/${pendiente.servicioId}`, coordinacion, cuerpoVacio).expect(409);
  });

  it('llena solo lo que el sistema sabe y marca lo que falta', async () => {
    const { servicioId, codigoActa } = await crearServicio();
    const { body } = await get(`/expedientes-acta/${servicioId}`, coordinacion).expect(200);
    expect(body).toMatchObject({ codigoActa, tieneFinal: true, estado: 'SIN_EMPEZAR' });
    expect(campoDe(body, 'clienteFacturar').valor).toBe('SOLGAS S. A.');
    expect(campoDe(body, 'ingSolicitante').valor).toBe('INGENIERO DEMO');
    expect(campoDe(body, 'direccionDistrito').valor).toBe('Av. Ficticia 123 / Distrito Demo');
    expect(campoDe(body, 'fechaEjecucion').valor).toBe('26/11/2026 AL 27/11/2026');
    expect(campoDe(body, 'numeroCotizacion').valor).toBe('COT-DEMO-001');
    expect(campoDe(body, 'tituloInforme').valor).toBe('INFORME DE CAMBIO DE VÁLVULAS DEMO');
    // Lo que el sistema no tiene queda como faltante; lo opcional, no.
    expect(campoDe(body, 'ot').falta).toBe(true);
    expect(campoDe(body, 'ruc').falta).toBe(true);
    expect(campoDe(body, 'centroCosto').falta).toBe(false);
    expect(body.faltantes).toEqual(
      expect.arrayContaining(['OT', 'RUC o DNI del cliente', 'Conclusiones del informe']),
    );
    // Cotización con el modelo del cliente: la línea no cobrable no entra.
    const grupos = Object.fromEntries(
      body.cotizacion.grupos.map((g: { grupo: string; lineas: unknown[] }) => [
        g.grupo,
        g.lineas.length,
      ]),
    );
    expect(grupos).toEqual({ MATERIALES: 1, MANO_OBRA: 0, FACILIDADES: 0, ACTIVIDADES: 2 });
    expect(body.cotizacion.total).toBe('150.00');
    expect(body.tanques[0].valores).toMatchObject({ capacidad: '500', anio: '2010' });
    expect(body.tanques[0].faltan).toEqual(expect.arrayContaining(['fabricante', 'porcentaje']));
    expect(body.documentos.filter((d: { marcado: boolean }) => d.marcado)).toHaveLength(1);
  });

  it('guarda las correcciones del acta sin tocar el maestro', async () => {
    const { servicioId, tanqueId, lineaMaterial } = await crearServicio();
    const cuerpo = {
      ...cuerpoVacio,
      datos: {
        campos: { ot: '20260001', clienteAtendido: 'Cliente corregido', ruc: '20999999991' },
        documentos: { '13': true },
        conclusiones: ['Primera conclusión.', 'Segunda conclusión.'],
        tanques: {
          [tanqueId]: {
            porcentaje: '75',
            fabricante: 'FABRICANTE DEMO',
            accesorios: { LLENADO: { marca: 'MARCA-A', serie: '001' } },
          },
        },
        gruposLinea: { [lineaMaterial!]: 'FACILIDADES' },
      },
    };
    const { body } = await put(`/expedientes-acta/${servicioId}`, coordinacion, cuerpo).expect(200);
    expect(body.estado).toBe('EN_ARMADO');
    expect(campoDe(body, 'ot')).toMatchObject({ valor: '20260001', falta: false });
    expect(campoDe(body, 'clienteAtendido')).toMatchObject({
      manual: 'Cliente corregido',
      valor: 'Cliente corregido',
    });
    expect(campoDe(body, 'clienteAtendido').automatico).toContain('Cliente ficticio');
    expect(body.conclusiones).toEqual(['Primera conclusión.', 'Segunda conclusión.']);
    expect(body.tanques[0].valores).toMatchObject({
      porcentaje: '75',
      fabricante: 'FABRICANTE DEMO',
    });
    expect(body.tanques[0].accesorios).toEqual({ LLENADO: { marca: 'MARCA-A', serie: '001' } });
    expect(body.tanques[0].difiereDelTanque).toBe(true);
    const facilidades = body.cotizacion.grupos.find(
      (g: { grupo: string }) => g.grupo === 'FACILIDADES',
    );
    expect(facilidades.lineas).toHaveLength(1);
    expect(body.documentos.find((d: { numero: number }) => d.numero === 13).marcado).toBe(true);

    // La razón social y el tanque del maestro no cambian; el RUC sí se aprende (estaba vacío).
    const servicio = await prisma.servicio.findUniqueOrThrow({
      where: { id: servicioId },
      select: { instalacion: { select: { razonSocial: true, ruc: true } } },
    });
    expect(servicio.instalacion.razonSocial).toContain('Cliente ficticio');
    expect(servicio.instalacion.ruc).toBe('20999999991');
    const tanque = await prisma.tanque.findUniqueOrThrow({ where: { id: tanqueId } });
    expect(tanque.fabricante).toBeNull();
    expect(tanque.accesorios).toBeNull();

    // «Actualizar en el tanque» lleva los accesorios al maestro.
    await put(`/expedientes-acta/tanques/${tanqueId}`, coordinacion, {
      fabricante: 'FABRICANTE DEMO',
      accesorios: { LLENADO: { marca: 'MARCA-A', serie: '001' } },
    }).expect(200);
    const despues = await get(`/expedientes-acta/${servicioId}`, coordinacion).expect(200);
    expect(despues.body.tanques[0].difiereDelTanque).toBe(false);
    expect(despues.body.tanques[0].accesoriosTanque).toEqual({
      LLENADO: { marca: 'MARCA-A', serie: '001' },
    });
  });

  it('rechaza campos y tanques que el acta no conoce', async () => {
    const { servicioId } = await crearServicio();
    await put(`/expedientes-acta/${servicioId}`, coordinacion, {
      ...cuerpoVacio,
      datos: { ...cuerpoVacio.datos, campos: { inventado: 'x' } },
    }).expect(400);
    await put(`/expedientes-acta/${servicioId}`, coordinacion, {
      ...cuerpoVacio,
      datos: { ...cuerpoVacio.datos, tanques: { '999999999': { porcentaje: '10' } } },
    }).expect(400);
    await put(`/expedientes-acta/${servicioId}`, coordinacion, {
      ...cuerpoVacio,
      responsableId: 999999999,
    }).expect(400);
  });

  it('propone las conclusiones con la frase de cada actividad', async () => {
    const { servicioId } = await crearServicio();
    const { body } = await get(
      `/expedientes-acta/${servicioId}/conclusiones-propuestas`,
      coordinacion,
    ).expect(200);
    expect(body).toHaveLength(4);
    expect(body[1]).toEqual({
      texto: 'Se realizó el trasiego de GLP hacia un tanque provisional.',
      pendiente: false,
    });
    expect(body[2]).toEqual({ texto: 'Se realizó: barrido demo.', pendiente: true });
  });

  it('agrega fotos por grupos, anexos y los retira sin borrarlos', async () => {
    const { servicioId } = await crearServicio();
    const conGrupo = await post(`/expedientes-acta/${servicioId}/grupos`, coordinacion, {
      descripcion: 'Actividad 1: foto antes y después',
    }).expect(201);
    const grupoId = conGrupo.body.grupos[0].id as number;
    await subir(
      `/expedientes-acta/grupos/${grupoId}/fotos`,
      coordinacion,
      PNG,
      'antes.png',
      'image/png',
    ).expect(201);
    const conFotos = await subir(
      `/expedientes-acta/grupos/${grupoId}/fotos`,
      coordinacion,
      PNG,
      'despues.png',
      'image/png',
    ).expect(201);
    expect(conFotos.body.grupos[0].fotos).toHaveLength(2);
    // Un PDF no es una foto.
    await subir(
      `/expedientes-acta/grupos/${grupoId}/fotos`,
      coordinacion,
      await pdfDe(1),
      'escaneo.pdf',
      'application/pdf',
    ).expect(400);

    const editado = await put(`/expedientes-acta/grupos/${grupoId}`, coordinacion, {
      descripcion: 'Actividad 1: placa y porcentaje',
    }).expect(200);
    expect(editado.body.grupos[0].descripcion).toBe('Actividad 1: placa y porcentaje');

    const conAnexo = await http()
      .post(`/api/expedientes-acta/${servicioId}/anexos`)
      .set(coordinacion.auth)
      .field('tipo', 'ENTREGA_OPERATIVA')
      .attach('archivo', await pdfDe(1), {
        filename: 'entrega.pdf',
        contentType: 'application/pdf',
      })
      .expect(201);
    expect(conAnexo.body.anexos).toHaveLength(1);
    expect(conAnexo.body.anexos[0].titulo).toBe('Acta de entrega operativa');
    // Memoria fotográfica (5) y acta de entrega operativa (9) se marcan solas.
    const marcados = conAnexo.body.documentos
      .filter((d: { marcado: boolean }) => d.marcado)
      .map((d: { numero: number }) => d.numero);
    expect(marcados).toEqual([2, 5, 9]);

    const fotoId = conFotos.body.grupos[0].fotos[0].id as number;
    const foto = await get(`/expedientes-acta/adjuntos/${fotoId}/archivo`, coordinacion).expect(
      200,
    );
    expect(foto.headers['content-type']).toBe('image/png');
    const sinFoto = await post(`/expedientes-acta/adjuntos/${fotoId}/retirar`, coordinacion).expect(
      201,
    );
    expect(sinFoto.body.grupos[0].fotos).toHaveLength(1);
    await get(`/expedientes-acta/adjuntos/${fotoId}/archivo`, coordinacion).expect(404);
    // El archivo sigue guardado: solo se retiró del expediente.
    const retirado = await prisma.expedienteAdjunto.findUniqueOrThrow({
      where: { id: fotoId },
      select: { retiradoEn: true, archivo: { select: { anuladoEn: true } } },
    });
    expect(retirado.retiradoEn).not.toBeNull();
    expect(retirado.archivo.anuladoEn).toBeNull();

    const sinGrupo = await post(`/expedientes-acta/grupos/${grupoId}/retirar`, coordinacion).expect(
      201,
    );
    expect(sinGrupo.body.grupos).toHaveLength(0);
  });

  it('registra firmantes con su firma y su legajo', async () => {
    const creado = await post('/firmantes', coordinacion, {
      nombre: 'Firmante Demo',
      cargo: 'Supervisor demo',
      documento: '00000000',
      colegiatura: '000000',
    }).expect(201);
    const id = creado.body.id as number;
    expect(creado.body).toMatchObject({ tieneFirma: false, documentos: [] });
    await subir(
      `/firmantes/${id}/firma`,
      coordinacion,
      await pdfDe(1),
      'firma.pdf',
      'application/pdf',
    ).expect(400);
    const conFirma = await subir(
      `/firmantes/${id}/firma`,
      coordinacion,
      PNG,
      'firma.png',
      'image/png',
    ).expect(201);
    expect(conFirma.body.tieneFirma).toBe(true);

    const conLegajo = await http()
      .post(`/api/firmantes/${id}/documentos`)
      .set(coordinacion.auth)
      .field('titulo', 'Certificado de habilidad')
      .field('vence', '2020-01-31')
      .attach('archivo', await pdfDe(2), {
        filename: 'habilidad.pdf',
        contentType: 'application/pdf',
      })
      .expect(201);
    expect(conLegajo.body.documentos).toHaveLength(1);
    expect(conLegajo.body.documentos[0]).toMatchObject({
      titulo: 'Certificado de habilidad',
      vence: '2020-01-31',
      vencido: true,
    });
    const documentoId = conLegajo.body.documentos[0].id as number;
    await get(`/firmantes/documentos/${documentoId}/archivo`, coordinacion).expect(200);
    const sinLegajo = await post(
      `/firmantes/documentos/${documentoId}/retirar`,
      coordinacion,
    ).expect(201);
    expect(sinLegajo.body.documentos).toHaveLength(0);

    const editado = await http()
      .patch(`/api/firmantes/${id}`)
      .set(coordinacion.auth)
      .send({ nombre: 'Firmante Demo', cargo: 'Coordinador demo', activo: false })
      .expect(200);
    expect(editado.body).toMatchObject({ cargo: 'Coordinador demo', activo: false });
  });

  it('escapa los datos en el HTML y sombrea lo que falta solo en la vista previa', async () => {
    const { servicioId } = await crearServicio();
    const registro = await prisma.servicio.findUniqueOrThrow({
      where: { id: servicioId },
      select: seleccionExpediente,
    });
    const expediente = armarExpediente(registro, new Date('2026-12-10T00:00:00.000Z'));
    const borrador = htmlExpediente(expediente, { imagenes: new Map(), borrador: true });
    expect(borrador).not.toContain(XSS);
    expect(borrador).toContain('&lt;script&gt;');
    expect(borrador).toContain('ACTA DE LIQUIDACIÓN DE TRABAJO');
    expect(borrador).toContain('ACTIVIDADES RECURRENTES');
    expect(borrador).toContain('class="centro falta"');
    const definitivo = htmlExpediente(expediente, { imagenes: new Map(), borrador: false });
    expect(definitivo).not.toContain(' falta"');

    // REQ-148: lo que se escribió en la foto sale a su pie; sin texto, la foto queda como antes.
    const foto = (id: number, descripcion: string | null) => ({
      id,
      archivo: { id, nombre: `${id}.jpg`, mime: 'image/jpeg' },
      momento: null,
      descripcion,
      campo: null,
    });
    const conTexto = htmlExpediente(
      {
        ...expediente,
        grupos: [
          {
            id: 1,
            descripcion: 'Válvula demo',
            modo: 'LIBRE',
            fotosMinimas: 0,
            obligatorio: false,
            verificado: false,
            completo: true,
            falta: null,
            deCampo: true,
            fotos: [foto(1, `Con óxido ${XSS}`), foto(2, null)],
          },
        ],
      },
      { imagenes: new Map(), borrador: false },
    );
    expect(conTexto).toContain('<p class="texto-foto">Con óxido &lt;script&gt;');
    expect(conTexto).not.toContain(XSS);
    expect(conTexto.match(/class="foto con-texto"/g)).toHaveLength(1);
    expect(conTexto.match(/class="foto"/g)).toHaveLength(1);
  });

  it('une el acta con los anexos y avisa si un PDF no se puede incluir', async () => {
    const unido = await unirPdf([
      { nombre: 'acta', mime: 'application/pdf', contenido: await pdfDe(2) },
      { nombre: 'foto', mime: 'image/png', contenido: PNG },
      { nombre: 'legajo', mime: 'application/pdf', contenido: await pdfDe(3) },
    ]);
    expect(unido.paginas).toBe(6);
    expect(await paginasDe(unido.archivo)).toBe(6);
    await expect(
      unirPdf([
        {
          nombre: 'Certificado dañado',
          mime: 'application/pdf',
          contenido: Buffer.from('no es pdf'),
        },
      ]),
    ).rejects.toThrow('Certificado dañado');
  });

  it('genera el PDF definitivo solo con valorización FINAL y lo guarda como versión', async () => {
    const sinFinal = await crearServicio({ final: false });
    // Sin FINAL se arma y se ve la vista previa, pero no se genera.
    await put(`/expedientes-acta/${sinFinal.servicioId}`, coordinacion, cuerpoVacio).expect(200);
    const previa = await get(
      `/expedientes-acta/${sinFinal.servicioId}/vista-previa.pdf`,
      coordinacion,
    )
      .buffer(true)
      .parse((respuesta, listo) => {
        const partes: Buffer[] = [];
        respuesta.on('data', (parte: Buffer) => partes.push(parte));
        respuesta.on('end', () => listo(null, Buffer.concat(partes)));
      })
      .expect(200);
    expect(previa.headers['content-type']).toBe('application/pdf');
    expect((previa.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
    await post(`/expedientes-acta/${sinFinal.servicioId}/generar`, coordinacion).expect(409);

    const { servicioId } = await crearServicio();
    const firmante = await post('/firmantes', coordinacion, { nombre: 'Ingeniero Demo' }).expect(
      201,
    );
    await subir(
      `/firmantes/${firmante.body.id}/firma`,
      coordinacion,
      PNG,
      'firma.png',
      'image/png',
    ).expect(201);
    await http()
      .post(`/api/firmantes/${firmante.body.id}/documentos`)
      .set(coordinacion.auth)
      .field('titulo', 'Currículum')
      .attach('archivo', await pdfDe(2), { filename: 'cv.pdf', contentType: 'application/pdf' })
      .expect(201);
    await put(`/expedientes-acta/${servicioId}`, coordinacion, {
      ...cuerpoVacio,
      datos: { ...cuerpoVacio.datos, conclusiones: ['Conclusión demo.'] },
      responsableId: firmante.body.id,
      ingenieroId: firmante.body.id,
    }).expect(200);
    await http()
      .post(`/api/expedientes-acta/${servicioId}/anexos`)
      .set(coordinacion.auth)
      .field('tipo', 'PSSR')
      .attach('archivo', PNG, { filename: 'pssr.png', contentType: 'image/png' })
      .expect(201);

    // REQ-146: la vista previa suma anexos y legajo solo si se piden, y dice dónde empiezan.
    const verPrevia = async (legajo: boolean) => {
      const respuesta = await get(
        `/expedientes-acta/${servicioId}/vista-previa.pdf?legajo=${legajo}`,
        coordinacion,
      )
        .buffer(true)
        .parse((entrada, listo) => {
          const partes: Buffer[] = [];
          entrada.on('data', (parte: Buffer) => partes.push(parte));
          entrada.on('end', () => listo(null, Buffer.concat(partes)));
        })
        .expect(200);
      return {
        paginas: await paginasDe(respuesta.body as Buffer),
        inicio: respuesta.headers['x-pagina-adjuntos'] as string | undefined,
      };
    };
    const soloActa = await verPrevia(false);
    const conTodo = await verPrevia(true);
    expect(soloActa.inicio).toBeUndefined();
    expect(conTodo.paginas).toBe(soloActa.paginas + 3);
    expect(conTodo.inicio).toBe(String(soloActa.paginas + 1));

    const generado = await post(`/expedientes-acta/${servicioId}/generar`, coordinacion).expect(
      201,
    );
    expect(generado.body.estado).toBe('GENERADO');
    expect(generado.body.versiones).toHaveLength(1);
    const version = generado.body.versiones[0] as { id: number; numero: number; paginas: number };
    expect(version.numero).toBe(1);
    // Carátula, cotización, informe, hoja de fotos vacía y conclusiones (≥ 4) + PSSR (1) + legajo (2).
    expect(version.paginas).toBeGreaterThanOrEqual(7);
    const descarga = await get(
      `/expedientes-acta/versiones/${version.id}/archivo`,
      coordinacion,
    ).expect(200);
    expect(descarga.headers['content-type']).toBe('application/pdf');

    // El Word lleva lo que el sistema genera (carátula, cotización e informe) y no guarda nada.
    const word = await get(`/expedientes-acta/${servicioId}/word`, coordinacion)
      .buffer(true)
      .parse((respuesta, listo) => {
        const partes: Buffer[] = [];
        respuesta.on('data', (parte: Buffer) => partes.push(parte));
        respuesta.on('end', () => listo(null, Buffer.concat(partes)));
      })
      .expect(200);
    expect(word.headers['content-type']).toContain('wordprocessingml');
    expect((word.body as Buffer).subarray(0, 2).toString()).toBe('PK');
    expect(leerImagen(PNG)).toMatchObject({ tipo: 'png' });
    expect(leerImagen(Buffer.from('RIFF0000WEBPVP8 '))).toBeNull();

    // Un cambio posterior deja el PDF desactualizado; al generar de nuevo queda la versión 2.
    const cambiado = await put(`/expedientes-acta/${servicioId}`, coordinacion, {
      ...cuerpoVacio,
      datos: { ...cuerpoVacio.datos, conclusiones: ['Conclusión corregida.'] },
      responsableId: firmante.body.id,
      ingenieroId: firmante.body.id,
      incluirLegajo: false,
    }).expect(200);
    expect(cambiado.body.estado).toBe('EN_ARMADO');
    const segunda = await post(`/expedientes-acta/${servicioId}/generar`, coordinacion).expect(201);
    expect(segunda.body.versiones.map((v: { numero: number }) => v.numero)).toEqual([2, 1]);
    expect(segunda.body.versiones[0].paginas).toBe(version.paginas - 2);
  });
});
