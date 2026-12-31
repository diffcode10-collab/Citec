import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, readFile, stat, unlink, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { Readable } from 'node:stream';
import { BitacoraService } from '../bitacora/bitacora.service.js';
import { esGlobal, exigirBase, UsuarioSesion } from '../comun/sesion.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService, Tx } from '../prisma/prisma.service.js';
import { ArchivoRecibido, rutaSegura, sanearNombre, validarArchivo } from './almacenamiento.js';

const catalogo = { select: { id: true, codigo: true, nombre: true } } as const;

export const seleccionArchivo = {
  id: true,
  servicioId: true,
  nombreOriginal: true,
  mime: true,
  tamanoBytes: true,
  creadoEn: true,
  anuladoEn: true,
  motivoAnulacion: true,
  tipoDocumento: catalogo,
  subidoPor: { select: { id: true, nombre: true } },
  adicionalSustento: { select: { id: true } },
  adicionalAutorizacion: { select: { id: true } },
} as const satisfies Prisma.ArchivoSelect;

/** Directorio de adjuntos por defecto, relativo a `apps/api` (donde corre la API). */
const UPLOADS_POR_DEFECTO = '../../data/uploads';

@Injectable()
export class ArchivosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly bitacora: BitacoraService,
    private readonly config: ConfigService,
  ) {}

  /** Directorio raíz de los adjuntos (`UPLOADS_DIR`), como ruta absoluta. */
  raiz(): string {
    return resolve(process.cwd(), this.config.get<string>('UPLOADS_DIR') || UPLOADS_POR_DEFECTO);
  }

  async subir(
    servicioId: number,
    archivo: ArchivoRecibido | undefined,
    tipoDocumentoId: number | undefined,
    autor: UsuarioSesion,
  ) {
    const servicio = await this.prisma.servicio.findUnique({
      where: { id: servicioId },
      select: { id: true, baseId: true, anuladoEn: true },
    });
    if (!servicio) throw new NotFoundException('No se encontró el servicio');
    exigirBase(autor, servicio.baseId);
    if (servicio.anuladoEn) throw new ConflictException('El servicio está anulado');

    const { extension, mime } = validarArchivo(archivo);
    if (tipoDocumentoId !== undefined) {
      const tipo = await this.prisma.catalogoItem.findFirst({
        where: { id: tipoDocumentoId, tipo: 'TIPO_DOCUMENTO', activo: true },
        select: { id: true },
      });
      if (!tipo) {
        throw new BadRequestException(
          'El tipo de documento no existe en el catálogo o está inactivo',
        );
      }
    }

    // El nombre en disco nunca viene del cliente: AAAA/MM/<uuid><ext>.
    const ahora = new Date();
    const anio = String(ahora.getUTCFullYear());
    const mes = String(ahora.getUTCMonth() + 1).padStart(2, '0');
    const relativa = `${anio}/${mes}/${randomUUID()}${extension}`;
    const raiz = this.raiz();
    const destino = rutaSegura(raiz, relativa);
    await mkdir(resolve(raiz, anio, mes), { recursive: true });
    await writeFile(destino, archivo!.buffer, { flag: 'wx' });

    try {
      return await this.prisma.$transaction(async (tx) => {
        const creado = await tx.archivo.create({
          data: {
            servicioId,
            tipoDocumentoId: tipoDocumentoId ?? null,
            nombreOriginal: sanearNombre(archivo!.originalname, extension),
            ruta: relativa,
            mime,
            tamanoBytes: archivo!.buffer.length,
            subidoPorId: autor.id,
          },
          select: seleccionArchivo,
        });
        await this.bitacora.registrar(
          {
            entidad: 'Archivo',
            entidadId: creado.id,
            accion: 'CREAR',
            despues: {
              servicioId,
              nombreOriginal: creado.nombreOriginal,
              mime,
              tamanoBytes: creado.tamanoBytes,
              tipoDocumentoId: tipoDocumentoId ?? null,
            },
            usuarioId: autor.id,
          },
          tx,
        );
        return creado;
      });
    } catch (error) {
      // Si no quedó registrado, el archivo en disco no tiene dueño: se retira.
      await unlink(destino).catch(() => undefined);
      throw error;
    }
  }

  /**
   * Guarda un archivo que no pertenece a un servicio (por ejemplo, un documento de un vehículo,
   * REQ-092) y, en la misma transacción, lo enlaza con `enlazar`. Los permisos los revisa quien
   * llama. `maximo` (bytes) solo se cambia para lo que genera el propio sistema.
   */
  async subirSuelto<T>(
    archivo: ArchivoRecibido | undefined,
    autor: UsuarioSesion,
    enlazar: (tx: Tx, archivoId: number) => Promise<T>,
    maximo?: number,
  ): Promise<T> {
    const { extension, mime } = validarArchivo(archivo, maximo);
    const ahora = new Date();
    const anio = String(ahora.getUTCFullYear());
    const mes = String(ahora.getUTCMonth() + 1).padStart(2, '0');
    const relativa = `${anio}/${mes}/${randomUUID()}${extension}`;
    const raiz = this.raiz();
    const destino = rutaSegura(raiz, relativa);
    await mkdir(resolve(raiz, anio, mes), { recursive: true });
    await writeFile(destino, archivo!.buffer, { flag: 'wx' });
    try {
      return await this.prisma.$transaction(async (tx) => {
        const creado = await tx.archivo.create({
          data: {
            nombreOriginal: sanearNombre(archivo!.originalname, extension),
            ruta: relativa,
            mime,
            tamanoBytes: archivo!.buffer.length,
            subidoPorId: autor.id,
          },
          select: { id: true, nombreOriginal: true, tamanoBytes: true },
        });
        await this.bitacora.registrar(
          {
            entidad: 'Archivo',
            entidadId: creado.id,
            accion: 'CREAR',
            despues: {
              nombreOriginal: creado.nombreOriginal,
              mime,
              tamanoBytes: creado.tamanoBytes,
            },
            usuarioId: autor.id,
          },
          tx,
        );
        return enlazar(tx, creado.id);
      });
    } catch (error) {
      await unlink(destino).catch(() => undefined);
      throw error;
    }
  }

  /** Abre un archivo suelto para descargarlo. Los permisos los revisa quien llama. */
  async abrirSuelto(
    id: number,
  ): Promise<{ flujo: Readable; nombre: string; mime: string; tamano: number }> {
    const archivo = await this.prisma.archivo.findUnique({
      where: { id },
      select: { ruta: true, mime: true, nombreOriginal: true, anuladoEn: true, servicioId: true },
    });
    if (!archivo || archivo.anuladoEn || archivo.servicioId !== null) {
      throw new NotFoundException('No se encontró el archivo');
    }
    const completa = rutaSegura(this.raiz(), archivo.ruta);
    const info = await stat(completa).catch(() => null);
    if (!info?.isFile()) {
      throw new NotFoundException('El archivo no se encuentra en el almacenamiento');
    }
    return {
      flujo: createReadStream(completa),
      nombre: archivo.nombreOriginal,
      mime: archivo.mime,
      tamano: info.size,
    };
  }

  /**
   * Lee completo un archivo suelto (para incrustarlo en un PDF). Los permisos los revisa quien
   * llama. `null` si ya no está en el almacenamiento.
   */
  async leerSuelto(
    id: number,
  ): Promise<{ contenido: Buffer; nombre: string; mime: string } | null> {
    const archivo = await this.prisma.archivo.findUnique({
      where: { id },
      select: { ruta: true, mime: true, nombreOriginal: true, anuladoEn: true, servicioId: true },
    });
    if (!archivo || archivo.anuladoEn || archivo.servicioId !== null) return null;
    const contenido = await readFile(rutaSegura(this.raiz(), archivo.ruta)).catch(() => null);
    return contenido ? { contenido, nombre: archivo.nombreOriginal, mime: archivo.mime } : null;
  }

  async listar(servicioId: number, incluirAnulados: boolean, usuario: UsuarioSesion) {
    const servicio = await this.prisma.servicio.findUnique({
      where: { id: servicioId },
      select: { baseId: true },
    });
    if (!servicio) throw new NotFoundException('No se encontró el servicio');
    exigirBase(usuario, servicio.baseId);
    return this.prisma.archivo.findMany({
      where: { servicioId, ...(incluirAnulados ? {} : { anuladoEn: null }) },
      select: seleccionArchivo,
      orderBy: [{ creadoEn: 'desc' }, { id: 'desc' }],
    });
  }

  /** Abre el archivo para descargarlo. Los anulados no se descargan. */
  async abrir(
    id: number,
    usuario: UsuarioSesion,
  ): Promise<{ flujo: Readable; nombre: string; mime: string; tamano: number }> {
    const archivo = await this.prisma.archivo.findUnique({
      where: { id },
      select: {
        ruta: true,
        mime: true,
        nombreOriginal: true,
        anuladoEn: true,
        servicio: { select: { baseId: true } },
      },
    });
    if (!archivo) throw new NotFoundException('No se encontró el archivo');
    this.exigirAcceso(usuario, archivo.servicio?.baseId);
    if (archivo.anuladoEn) {
      throw new ConflictException('El archivo está anulado y no se puede descargar');
    }
    const completa = rutaSegura(this.raiz(), archivo.ruta);
    const info = await stat(completa).catch(() => null);
    if (!info?.isFile()) {
      throw new NotFoundException('El archivo no se encuentra en el almacenamiento');
    }
    return {
      flujo: createReadStream(completa),
      nombre: archivo.nombreOriginal,
      mime: archivo.mime,
      tamano: info.size,
    };
  }

  async anular(id: number, motivo: string, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      const antes = await tx.archivo.findUnique({
        where: { id },
        select: {
          ...seleccionArchivo,
          servicio: { select: { baseId: true } },
          adicionalSustento: { select: { id: true, anuladoEn: true } },
          adicionalAutorizacion: { select: { id: true, anuladoEn: true } },
        },
      });
      if (!antes) throw new NotFoundException('No se encontró el archivo');
      this.exigirAcceso(autor, antes.servicio?.baseId);
      if (antes.anuladoEn) throw new ConflictException('El archivo ya está anulado');
      // Regla R2: un adicional vigente no puede quedarse sin su sustento ni su autorización.
      const adicional = [antes.adicionalSustento, antes.adicionalAutorizacion].find(
        (a) => a && !a.anuladoEn,
      );
      if (adicional) {
        throw new ConflictException(
          `El archivo sustenta el adicional ${adicional.id}; anula primero el adicional`,
        );
      }
      const despues = await tx.archivo.update({
        where: { id },
        data: { anuladoEn: new Date(), motivoAnulacion: motivo },
        select: seleccionArchivo,
      });
      await this.bitacora.registrar(
        {
          entidad: 'Archivo',
          entidadId: id,
          accion: 'ANULAR',
          antes: { anuladoEn: null },
          despues: { anuladoEn: despues.anuladoEn },
          motivo,
          usuarioId: autor.id,
        },
        tx,
      );
      return despues;
    });
  }

  /**
   * Comprueba que un archivo pueda usarse como sustento o autorización de un adicional:
   * existe, es del mismo servicio, no está anulado y no respalda ya a otro adicional.
   */
  async exigirArchivoDisponible(
    tx: Tx,
    archivoId: number,
    servicioId: number,
    uso: 'sustento' | 'autorización',
  ): Promise<void> {
    const archivo = await tx.archivo.findUnique({
      where: { id: archivoId },
      select: {
        servicioId: true,
        anuladoEn: true,
        adicionalSustento: { select: { id: true } },
        adicionalAutorizacion: { select: { id: true } },
      },
    });
    if (!archivo || archivo.servicioId !== servicioId) {
      throw new BadRequestException(
        `El archivo de ${uso} no existe o no pertenece a este servicio`,
      );
    }
    if (archivo.anuladoEn) {
      throw new ConflictException(`El archivo de ${uso} está anulado`);
    }
    const usado = archivo.adicionalSustento ?? archivo.adicionalAutorizacion;
    if (usado) {
      throw new ConflictException(
        `El archivo de ${uso} ya respalda al adicional ${usado.id}; sube otro archivo`,
      );
    }
  }

  private exigirAcceso(usuario: UsuarioSesion, baseId: number | undefined) {
    if (baseId === undefined) {
      if (!esGlobal(usuario)) throw new ForbiddenException('No tienes permiso sobre este archivo');
      return;
    }
    exigirBase(usuario, baseId);
  }
}
