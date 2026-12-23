import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { ArchivoRecibido } from '../archivos/almacenamiento.js';
import { ArchivosService } from '../archivos/archivos.service.js';
import { BitacoraService } from '../bitacora/bitacora.service.js';
import { UsuarioSesion } from '../comun/sesion.js';
import { dia } from '../documentos/formato.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { hoy } from '../tarifario/utiles.js';
import { GuardarFirmante } from './esquemas.js';
import { EXTENSIONES_UNIBLES, exigirExtension } from './expediente.service.js';

const MAXIMO_LEGAJO = 60;
/** La firma se estampa dentro del HTML: solo imagen, y liviana. */
const MAX_BYTES_FIRMA = 2 * 1024 * 1024;

const seleccion = {
  id: true,
  nombre: true,
  cargo: true,
  documento: true,
  colegiatura: true,
  telefono: true,
  correo: true,
  activo: true,
  firmaArchivoId: true,
  documentos: {
    where: { retiradoEn: null },
    orderBy: [{ orden: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      titulo: true,
      vence: true,
      archivo: { select: { nombreOriginal: true, mime: true, tamanoBytes: true } },
    },
  },
} as const satisfies Prisma.FirmanteSelect;

type Registro = Prisma.FirmanteGetPayload<{ select: typeof seleccion }>;

/**
 * Biblioteca de firmantes de las actas (REQ-099): sus datos, su firma escaneada y su legajo se
 * registran una vez y se eligen en cada acta.
 */
@Injectable()
export class FirmantesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly bitacora: BitacoraService,
    private readonly archivos: ArchivosService,
  ) {}

  async listar() {
    const firmantes = await this.prisma.firmante.findMany({
      select: seleccion,
      orderBy: [{ activo: 'desc' }, { nombre: 'asc' }],
    });
    return firmantes.map((f) => this.presentar(f));
  }

  async crear(datos: GuardarFirmante, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      const creado = await tx.firmante.create({ data: datos, select: seleccion });
      await this.bitacora.registrar(
        {
          entidad: 'Firmante',
          entidadId: creado.id,
          accion: 'CREAR',
          despues: { nombre: creado.nombre, cargo: creado.cargo },
          usuarioId: autor.id,
        },
        tx,
      );
      return this.presentar(creado);
    });
  }

  async editar(id: number, datos: GuardarFirmante, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      const antes = await tx.firmante.findUnique({
        where: { id },
        select: { nombre: true, cargo: true, activo: true },
      });
      if (!antes) throw new NotFoundException('No se encontró el firmante');
      const despues = await tx.firmante.update({ where: { id }, data: datos, select: seleccion });
      await this.bitacora.registrar(
        {
          entidad: 'Firmante',
          entidadId: id,
          accion: 'EDITAR',
          antes,
          despues: { nombre: despues.nombre, cargo: despues.cargo, activo: despues.activo },
          usuarioId: autor.id,
        },
        tx,
      );
      return this.presentar(despues);
    });
  }

  /** Sube o reemplaza la firma escaneada. La anterior se conserva en el almacenamiento. */
  async subirFirma(id: number, archivo: ArchivoRecibido | undefined, autor: UsuarioSesion) {
    exigirExtension(archivo, ['.png', '.jpg', '.jpeg'], 'La firma debe ser una imagen PNG o JPG');
    if (archivo && archivo.buffer.length > MAX_BYTES_FIRMA) {
      throw new ConflictException('La imagen de la firma supera el máximo de 2 MB');
    }
    await this.exigir(id);
    await this.archivos.subirSuelto(archivo, autor, async (tx, archivoId) => {
      await tx.firmante.update({ where: { id }, data: { firmaArchivoId: archivoId } });
      await this.bitacora.registrar(
        { entidad: 'Firmante', entidadId: id, accion: 'FIRMA', usuarioId: autor.id },
        tx,
      );
    });
    return this.obtener(id);
  }

  async abrirFirma(id: number) {
    const firmante = await this.prisma.firmante.findUnique({
      where: { id },
      select: { firmaArchivoId: true },
    });
    if (!firmante?.firmaArchivoId) throw new NotFoundException('El firmante no tiene firma');
    return this.archivos.abrirSuelto(firmante.firmaArchivoId);
  }

  async subirDocumento(
    id: number,
    titulo: string,
    vence: string | undefined,
    archivo: ArchivoRecibido | undefined,
    autor: UsuarioSesion,
  ) {
    exigirExtension(archivo, EXTENSIONES_UNIBLES, 'El documento debe ser PDF, JPG o PNG');
    await this.exigir(id);
    await this.archivos.subirSuelto(archivo, autor, async (tx, archivoId) => {
      const cuenta = await tx.firmanteDocumento.aggregate({
        where: { firmanteId: id, retiradoEn: null },
        _count: true,
        _max: { orden: true },
      });
      if (cuenta._count >= MAXIMO_LEGAJO) {
        throw new ConflictException(`Máximo ${MAXIMO_LEGAJO} documentos por firmante`);
      }
      await tx.firmanteDocumento.create({
        data: {
          firmanteId: id,
          titulo,
          archivoId,
          vence: vence ? new Date(`${vence}T00:00:00Z`) : null,
          orden: (cuenta._max.orden ?? 0) + 1,
        },
      });
    });
    return this.obtener(id);
  }

  /** Retira un documento del legajo. El archivo se conserva. */
  async retirarDocumento(documentoId: number, autor: UsuarioSesion) {
    const firmanteId = await this.prisma.$transaction(async (tx) => {
      const documento = await tx.firmanteDocumento.findUnique({
        where: { id: documentoId },
        select: { firmanteId: true, titulo: true, retiradoEn: true },
      });
      if (!documento || documento.retiradoEn) {
        throw new NotFoundException('No se encontró el documento');
      }
      await tx.firmanteDocumento.update({
        where: { id: documentoId },
        data: { retiradoEn: new Date() },
      });
      await this.bitacora.registrar(
        {
          entidad: 'Firmante',
          entidadId: documento.firmanteId,
          accion: 'RETIRAR',
          antes: { documentoId, titulo: documento.titulo },
          usuarioId: autor.id,
        },
        tx,
      );
      return documento.firmanteId;
    });
    return this.obtener(firmanteId);
  }

  async abrirDocumento(documentoId: number) {
    const documento = await this.prisma.firmanteDocumento.findUnique({
      where: { id: documentoId },
      select: { archivoId: true, retiradoEn: true },
    });
    if (!documento || documento.retiradoEn) {
      throw new NotFoundException('No se encontró el documento');
    }
    return this.archivos.abrirSuelto(documento.archivoId);
  }

  private async exigir(id: number): Promise<void> {
    const existe = await this.prisma.firmante.findUnique({ where: { id }, select: { id: true } });
    if (!existe) throw new NotFoundException('No se encontró el firmante');
  }

  private async obtener(id: number) {
    const firmante = await this.prisma.firmante.findUnique({ where: { id }, select: seleccion });
    if (!firmante) throw new NotFoundException('No se encontró el firmante');
    return this.presentar(firmante);
  }

  private presentar(firmante: Registro) {
    const { firmaArchivoId, documentos, ...datos } = firmante;
    const ahora = hoy();
    return {
      ...datos,
      tieneFirma: firmaArchivoId !== null,
      documentos: documentos.map((d) => ({
        id: d.id,
        titulo: d.titulo,
        vence: d.vence ? d.vence.toISOString().slice(0, 10) : null,
        venceTexto: d.vence ? dia(d.vence) : null,
        vencido: d.vence !== null && d.vence < ahora,
        nombre: d.archivo.nombreOriginal,
        mime: d.archivo.mime,
        tamanoBytes: d.archivo.tamanoBytes,
      })),
    };
  }
}
