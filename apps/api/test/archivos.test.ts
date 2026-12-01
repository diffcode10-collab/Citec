import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { FORMATO_RUTA } from '../src/archivos/almacenamiento.js';
import { ArchivosModule } from '../src/archivos/archivos.module.js';
import { EjecucionModule } from '../src/ejecucion/ejecucion.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { asegurarBases, crearItemCatalogo, crearUsuarioConToken, unico } from './util.js';

/** Contenidos ficticios con la firma correcta de cada tipo. */
const PDF = Buffer.from('%PDF-1.4\n% documento ficticio de prueba\n%%EOF\n');
const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from('imagen ficticia'),
]);

/** Lee la respuesta completa como Buffer (supertest no lo hace con tipos binarios). */
function binario(res: request.Response, listo: (error: Error | null, cuerpo: Buffer) => void) {
  const flujo = res as unknown as NodeJS.ReadableStream;
  const partes: Buffer[] = [];
  flujo.on('data', (parte: Buffer) => partes.push(parte));
  flujo.on('end', () => listo(null, Buffer.concat(partes)));
}

describe('Archivos de sustento (REQ-029)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let bases: Record<'CTN' | 'CTL' | 'CTS', number>;
  let directorio: string;

  beforeAll(async () => {
    directorio = await mkdtemp(join(tmpdir(), 'citec-archivos-'));
    process.env.UPLOADS_DIR = directorio;
    const modulo = await Test.createTestingModule({
      imports: [AppModule, ArchivosModule, EjecucionModule],
    }).compile();
    app = modulo.createNestApplication();
    app.setGlobalPrefix('api');
    app.use(cookieParser());
    await app.init();
    prisma = app.get(PrismaService);
    bases = await asegurarBases(prisma);
  });

  afterAll(async () => {
    await app.close();
    await rm(directorio, { recursive: true, force: true });
  });

  async function crearServicio(baseId = bases.CTL) {
    const instalacion = await prisma.instalacion.create({
      data: { numero: unico('INS'), razonSocial: 'Cliente ficticio', baseId },
    });
    const actividad = await prisma.actividadPrincipal.create({
      data: { codigo: unico('ACT').toUpperCase(), nombre: 'Actividad ficticia' },
    });
    const servicio = await prisma.servicio.create({
      data: {
        ot: '70000001',
        instalacionId: instalacion.id,
        baseId,
        actividadId: actividad.id,
        codigoActa: 'ACTA-FICTICIA',
        fechaAsignacion: new Date('2026-11-01T00:00:00.000Z'),
        fechaLimite: new Date('2026-12-31T00:00:00.000Z'),
      },
    });
    return servicio.id;
  }

  it('sube, lista, descarga y anula un documento con bitácora', async () => {
    const analista = await crearUsuarioConToken(app, prisma, 'ANALISTA', [bases.CTL]);
    const servicioId = await crearServicio();
    const tipoDocumentoId = await crearItemCatalogo(prisma, 'TIPO_DOCUMENTO', 'Informe técnico');

    const subido = await request(app.getHttpServer())
      .post(`/api/servicios/${servicioId}/archivos`)
      .set(analista.auth)
      .field('tipoDocumentoId', String(tipoDocumentoId))
      .attach('archivo', PDF, { filename: 'Informe técnico.pdf', contentType: 'application/pdf' })
      .expect(201);
    expect(subido.body.nombreOriginal).toBe('Informe técnico.pdf');
    expect(subido.body.mime).toBe('application/pdf');
    expect(subido.body.tamanoBytes).toBe(PDF.length);
    expect(subido.body.tipoDocumento.id).toBe(tipoDocumentoId);
    expect(subido.body.subidoPor.id).toBe(analista.id);
    expect(subido.body).not.toHaveProperty('ruta');
    const archivoId = subido.body.id as number;

    // En disco: AAAA/MM/<uuid>.pdf dentro de UPLOADS_DIR, nunca el nombre del cliente.
    const registro = await prisma.archivo.findUniqueOrThrow({ where: { id: archivoId } });
    expect(registro.ruta).toMatch(FORMATO_RUTA);
    expect(existsSync(join(directorio, ...registro.ruta.split('/')))).toBe(true);

    const lista = await request(app.getHttpServer())
      .get(`/api/servicios/${servicioId}/archivos`)
      .set(analista.auth)
      .expect(200);
    expect(lista.body.map((a: { id: number }) => a.id)).toContain(archivoId);

    const descarga = await request(app.getHttpServer())
      .get(`/api/archivos/${archivoId}/descargar`)
      .set(analista.auth)
      .buffer(true)
      .parse(binario)
      .expect(200);
    expect(descarga.headers['content-type']).toContain('application/pdf');
    expect(descarga.headers['content-disposition']).toContain('attachment;');
    expect(descarga.headers['content-disposition']).toContain(
      "filename*=UTF-8''Informe%20t%C3%A9cnico.pdf",
    );
    expect(descarga.headers['x-content-type-options']).toBe('nosniff');
    expect(Buffer.compare(descarga.body as Buffer, PDF)).toBe(0);

    // Anular exige motivo.
    await request(app.getHttpServer())
      .post(`/api/archivos/${archivoId}/anular`)
      .set(analista.auth)
      .send({})
      .expect(400);
    const anulado = await request(app.getHttpServer())
      .post(`/api/archivos/${archivoId}/anular`)
      .set(analista.auth)
      .send({ motivo: 'Documento equivocado' })
      .expect(201);
    expect(anulado.body.anuladoEn).not.toBeNull();
    await request(app.getHttpServer())
      .post(`/api/archivos/${archivoId}/anular`)
      .set(analista.auth)
      .send({ motivo: 'Otra vez' })
      .expect(409);

    // Los anulados no se listan por defecto ni se descargan.
    const sinAnulados = await request(app.getHttpServer())
      .get(`/api/servicios/${servicioId}/archivos`)
      .set(analista.auth)
      .expect(200);
    expect(sinAnulados.body.map((a: { id: number }) => a.id)).not.toContain(archivoId);
    const conAnulados = await request(app.getHttpServer())
      .get(`/api/servicios/${servicioId}/archivos?incluirAnulados=true`)
      .set(analista.auth)
      .expect(200);
    expect(conAnulados.body.map((a: { id: number }) => a.id)).toContain(archivoId);
    await request(app.getHttpServer())
      .get(`/api/archivos/${archivoId}/descargar`)
      .set(analista.auth)
      .expect(409);

    const bitacora = await prisma.bitacora.findMany({
      where: { entidad: 'Archivo', entidadId: String(archivoId) },
      orderBy: { id: 'asc' },
    });
    expect(bitacora.map((b) => b.accion)).toEqual(['CREAR', 'ANULAR']);
    expect(bitacora[1]!.motivo).toBe('Documento equivocado');
  });

  it('sanea el nombre: un intento de path traversal no sale del directorio', async () => {
    const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    const servicioId = await crearServicio();
    const subido = await request(app.getHttpServer())
      .post(`/api/servicios/${servicioId}/archivos`)
      .set(coordinacion.auth)
      .attach('archivo', PNG, { filename: '../../secreto.png', contentType: 'image/png' })
      .expect(201);
    expect(subido.body.nombreOriginal).toBe('secreto.png');
    const registro = await prisma.archivo.findUniqueOrThrow({ where: { id: subido.body.id } });
    expect(registro.ruta).toMatch(FORMATO_RUTA);
  });

  it('rechaza extensiones no permitidas, MIME distinto y firmas falsas', async () => {
    const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    const servicioId = await crearServicio();
    const subir = (contenido: Buffer, filename: string, contentType: string) =>
      request(app.getHttpServer())
        .post(`/api/servicios/${servicioId}/archivos`)
        .set(coordinacion.auth)
        .attach('archivo', contenido, { filename, contentType });

    const exe = await subir(Buffer.from('MZ ficticio'), 'programa.exe', 'application/octet-stream');
    expect(exe.status).toBe(400);
    expect(exe.body.message).toMatch(/no permitido/);

    // Firma falsa: dice ser PDF pero el contenido no empieza con %PDF-.
    const falso = await subir(Buffer.from('esto no es un pdf'), 'informe.pdf', 'application/pdf');
    expect(falso.status).toBe(400);
    expect(falso.body.message).toMatch(/contenido/);

    // PNG renombrado como JPG.
    await subir(PNG, 'foto.jpg', 'image/jpeg').expect(400);
    // MIME que no corresponde a la extensión.
    await subir(PDF, 'informe.pdf', 'text/html').expect(400);
    // Sin archivo.
    await request(app.getHttpServer())
      .post(`/api/servicios/${servicioId}/archivos`)
      .set(coordinacion.auth)
      .field('tipoDocumentoId', '')
      .expect(400);
    // Tipo de documento que no es del catálogo TIPO_DOCUMENTO.
    const motivo = await crearItemCatalogo(prisma, 'MOTIVO_ADICIONAL', 'No es un documento');
    await request(app.getHttpServer())
      .post(`/api/servicios/${servicioId}/archivos`)
      .set(coordinacion.auth)
      .field('tipoDocumentoId', String(motivo))
      .attach('archivo', PDF, { filename: 'a.pdf', contentType: 'application/pdf' })
      .expect(400);

    expect(await prisma.archivo.count({ where: { servicioId } })).toBe(0);
  });

  it('respeta la base y los roles: otra base → 403, rol sin operación no sube', async () => {
    const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    const analistaSur = await crearUsuarioConToken(app, prisma, 'ANALISTA', [bases.CTS]);
    const almacenLima = await crearUsuarioConToken(app, prisma, 'ALMACEN', [bases.CTL]);
    const servicioId = await crearServicio(bases.CTL);
    const subido = await request(app.getHttpServer())
      .post(`/api/servicios/${servicioId}/archivos`)
      .set(coordinacion.auth)
      .attach('archivo', PDF, { filename: 'os.pdf', contentType: 'application/pdf' })
      .expect(201);
    const archivoId = subido.body.id as number;

    await request(app.getHttpServer())
      .post(`/api/servicios/${servicioId}/archivos`)
      .set(analistaSur.auth)
      .attach('archivo', PDF, { filename: 'os.pdf', contentType: 'application/pdf' })
      .expect(403);
    await request(app.getHttpServer())
      .get(`/api/servicios/${servicioId}/archivos`)
      .set(analistaSur.auth)
      .expect(403);
    await request(app.getHttpServer())
      .get(`/api/archivos/${archivoId}/descargar`)
      .set(analistaSur.auth)
      .expect(403);
    await request(app.getHttpServer())
      .post(`/api/archivos/${archivoId}/anular`)
      .set(analistaSur.auth)
      .send({ motivo: 'No es mío' })
      .expect(403);

    // Almacén de la misma base puede leer y descargar, pero no subir ni anular.
    await request(app.getHttpServer())
      .get(`/api/servicios/${servicioId}/archivos`)
      .set(almacenLima.auth)
      .expect(200);
    await request(app.getHttpServer())
      .get(`/api/archivos/${archivoId}/descargar`)
      .set(almacenLima.auth)
      .buffer(true)
      .parse(binario)
      .expect(200);
    await request(app.getHttpServer())
      .post(`/api/servicios/${servicioId}/archivos`)
      .set(almacenLima.auth)
      .attach('archivo', PDF, { filename: 'os.pdf', contentType: 'application/pdf' })
      .expect(403);
  });
});
