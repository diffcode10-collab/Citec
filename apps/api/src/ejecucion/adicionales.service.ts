import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ArchivosService } from '../archivos/archivos.service.js';
import { BitacoraService } from '../bitacora/bitacora.service.js';
import { exigirBase, UsuarioSesion } from '../comun/sesion.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService, Tx } from '../prisma/prisma.service.js';
import { TarifarioService } from '../tarifario/tarifario.service.js';
import { aDia, hoy } from '../tarifario/utiles.js';
import { TipoCambioService } from '../tipo-cambio/tipo-cambio.module.js';
import { AutorizarAdicional, CrearAdicional } from './esquemas.js';

const catalogo = { select: { id: true, codigo: true, nombre: true } } as const;
const archivoResumen = {
  select: { id: true, nombreOriginal: true, mime: true, tamanoBytes: true, anuladoEn: true },
} as const;

export const seleccionAdicional = {
  id: true,
  servicioId: true,
  partidaId: true,
  descripcion: true,
  cantidad: true,
  montoUsd: true,
  estado: true,
  requiereAutorizacion: true,
  comentario: true,
  creadoEn: true,
  resueltoEn: true,
  anuladoEn: true,
  motivoAnulacion: true,
  partida: { select: { id: true, codigo: true, descripcion: true, unidad: true } },
  motivo: catalogo,
  sustento: archivoResumen,
  autorizacion: archivoResumen,
} as const satisfies Prisma.AdicionalSelect;

/** Máximo que admite `Decimal(14, 4)`. */
const MAXIMO_MONTO = new Prisma.Decimal('9999999999.9999');

@Injectable()
export class AdicionalesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly bitacora: BitacoraService,
    private readonly archivos: ArchivosService,
    private readonly tarifario: TarifarioService,
    private readonly tipoCambio: TipoCambioService,
  ) {}

  async listar(servicioId: number, incluirAnulados: boolean, usuario: UsuarioSesion) {
    const servicio = await this.prisma.servicio.findUnique({
      where: { id: servicioId },
      select: { baseId: true },
    });
    if (!servicio) throw new NotFoundException('No se encontró el servicio');
    exigirBase(usuario, servicio.baseId);
    return this.prisma.adicional.findMany({
      where: { servicioId, ...(incluirAnulados ? {} : { anuladoEn: null }) },
      select: seleccionAdicional,
      orderBy: [{ creadoEn: 'desc' }, { id: 'desc' }],
    });
  }

  /**
   * Regla R2: todo adicional lleva sustento. Si no requiere autorización del cliente queda
   * AUTORIZADO al crearse; si la requiere, queda PENDIENTE hasta adjuntarla.
   */
  async crear(servicioId: number, datos: CrearAdicional, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      const servicio = await tx.servicio.findUnique({
        where: { id: servicioId },
        select: { id: true, baseId: true, estado: true, anuladoEn: true },
      });
      if (!servicio) throw new NotFoundException('No se encontró el servicio');
      exigirBase(autor, servicio.baseId);
      if (servicio.anuladoEn) throw new ConflictException('El servicio está anulado');
      if (servicio.estado === 'CANCELADO') {
        throw new ConflictException('No se registran adicionales en un servicio cancelado');
      }

      const motivo = await tx.catalogoItem.findFirst({
        where: { id: datos.motivoId, tipo: 'MOTIVO_ADICIONAL', activo: true },
        select: { id: true },
      });
      if (!motivo) {
        throw new BadRequestException(
          'El motivo indicado no existe en el catálogo o está inactivo',
        );
      }
      await this.archivos.exigirArchivoDisponible(
        tx,
        datos.sustentoArchivoId,
        servicioId,
        'sustento',
      );

      const calculo = await this.calcularMonto(tx, datos);
      const autorizadoAlCrear = !datos.requiereAutorizacion;
      const creado = await tx.adicional.create({
        data: {
          servicioId,
          partidaId: datos.partidaId ?? null,
          descripcion: datos.descripcion,
          cantidad: datos.cantidad,
          montoUsd: calculo.montoUsd,
          motivoId: datos.motivoId,
          estado: autorizadoAlCrear ? 'AUTORIZADO' : 'PENDIENTE',
          requiereAutorizacion: datos.requiereAutorizacion,
          sustentoId: datos.sustentoArchivoId,
          resueltoEn: autorizadoAlCrear ? new Date() : null,
        },
        select: seleccionAdicional,
      });
      if (datos.reporteCampoId != null) {
        // REQ-104: la propuesta del líder queda atendida con este adicional.
        const { count } = await tx.reporteCampo.updateMany({
          where: {
            id: datos.reporteCampoId,
            servicioId,
            tipo: 'ADICIONAL',
            estado: 'PENDIENTE',
          },
          data: {
            estado: 'ATENDIDO',
            adicionalId: creado.id,
            atendidoPorId: autor.id,
            atendidoEn: new Date(),
          },
        });
        if (count === 0) {
          throw new ConflictException('El adicional informado desde campo ya fue atendido');
        }
      }
      await this.bitacora.registrar(
        {
          entidad: 'Adicional',
          entidadId: creado.id,
          accion: 'CREAR',
          despues: { ...creado, calculo: calculo.detalle },
          usuarioId: autor.id,
        },
        tx,
      );
      return { ...creado, calculo: calculo.detalle };
    });
  }

  async autorizar(id: number, datos: AutorizarAdicional, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      const adicional = await this.pendiente(tx, id, autor, 'autorizar');
      if (adicional.requiereAutorizacion && datos.autorizacionArchivoId == null) {
        throw new BadRequestException(
          'Regla R2: adjunta el archivo con la autorización del cliente',
        );
      }
      const autorizacionId = datos.autorizacionArchivoId ?? null;
      if (autorizacionId !== null) {
        await this.archivos.exigirArchivoDisponible(
          tx,
          autorizacionId,
          adicional.servicioId,
          'autorización',
        );
      }
      const despues = await tx.adicional.update({
        where: { id },
        data: { estado: 'AUTORIZADO', autorizacionId, resueltoEn: new Date() },
        select: seleccionAdicional,
      });
      await this.bitacora.registrar(
        {
          entidad: 'Adicional',
          entidadId: id,
          accion: 'AUTORIZAR',
          antes: { estado: 'PENDIENTE' },
          despues: { estado: 'AUTORIZADO', autorizacionId },
          usuarioId: autor.id,
        },
        tx,
      );
      return despues;
    });
  }

  async rechazar(id: number, comentario: string, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      await this.pendiente(tx, id, autor, 'rechazar');
      const despues = await tx.adicional.update({
        where: { id },
        data: { estado: 'RECHAZADO', comentario, resueltoEn: new Date() },
        select: seleccionAdicional,
      });
      await this.bitacora.registrar(
        {
          entidad: 'Adicional',
          entidadId: id,
          accion: 'RECHAZAR',
          antes: { estado: 'PENDIENTE' },
          despues: { estado: 'RECHAZADO' },
          motivo: comentario,
          usuarioId: autor.id,
        },
        tx,
      );
      return despues;
    });
  }

  async anular(id: number, motivo: string, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      const antes = await tx.adicional.findUnique({
        where: { id },
        select: { ...seleccionAdicional, servicio: { select: { baseId: true } } },
      });
      if (!antes) throw new NotFoundException('No se encontró el adicional');
      exigirBase(autor, antes.servicio.baseId);
      if (antes.anuladoEn) throw new ConflictException('El adicional ya está anulado');
      const despues = await tx.adicional.update({
        where: { id },
        data: { anuladoEn: new Date(), motivoAnulacion: motivo },
        select: seleccionAdicional,
      });
      await this.bitacora.registrar(
        {
          entidad: 'Adicional',
          entidadId: id,
          accion: 'ANULAR',
          antes: { estado: antes.estado, anuladoEn: null },
          despues: { anuladoEn: despues.anuladoEn },
          motivo,
          usuarioId: autor.id,
        },
        tx,
      );
      return despues;
    });
  }

  // ───────────── Apoyo ─────────────

  /**
   * Monto total en USD sin IGV. Con partida: tarifa vigente hoy × cantidad (convertida con
   * el tipo de cambio vigente si la tarifa está en soles). Sin partida: el monto indicado.
   */
  private async calcularMonto(tx: Tx, datos: CrearAdicional) {
    if (datos.partidaId == null) {
      if (datos.montoUsd == null) {
        throw new BadRequestException('Indica el monto en USD del adicional (no tiene partida)');
      }
      if (datos.montoUsd.lte(0)) {
        throw new BadRequestException(
          'Ningún adicional se registra sin costo: el monto debe ser mayor que cero',
        );
      }
      return { montoUsd: datos.montoUsd, detalle: null };
    }
    if (datos.montoUsd != null) {
      throw new BadRequestException(
        'Con partida, el monto se calcula con la tarifa vigente: no envíes montoUsd',
      );
    }
    const partida = await tx.partida.findFirst({
      where: { id: datos.partidaId, activo: true },
      select: { id: true },
    });
    if (!partida) throw new BadRequestException('La partida indicada no existe o está inactiva');

    const fecha = hoy();
    const tarifa = await this.tarifario.tarifaVigente(datos.partidaId, fecha, tx);
    if (!tarifa) {
      throw new ConflictException(`La partida no tiene una tarifa vigente al ${aDia(fecha)}`);
    }
    const subtotal = tarifa.monto.mul(datos.cantidad);
    let montoUsd = subtotal;
    let tipoCambio: Prisma.Decimal | null = null;
    let fechaTipoCambio: string | null = null;
    if (tarifa.moneda === 'PEN') {
      const tc = await this.tipoCambio.vigente(fecha, tx).catch(() => {
        throw new ConflictException(
          'No hay tipo de cambio registrado para convertir la tarifa en soles; regístralo primero',
        );
      });
      tipoCambio = tc.venta;
      fechaTipoCambio = tc.fechaUsada;
      montoUsd = subtotal.div(tc.venta);
    }
    montoUsd = montoUsd.toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP);
    if (montoUsd.gt(MAXIMO_MONTO)) {
      throw new BadRequestException('El monto del adicional es demasiado grande');
    }
    return {
      montoUsd,
      detalle: {
        fechaTarifa: aDia(fecha),
        tarifaId: tarifa.id,
        tarifa: tarifa.monto,
        moneda: tarifa.moneda,
        tipoCambio,
        fechaTipoCambio,
      },
    };
  }

  private async pendiente(tx: Tx, id: number, autor: UsuarioSesion, accion: string) {
    const adicional = await tx.adicional.findUnique({
      where: { id },
      select: {
        id: true,
        servicioId: true,
        estado: true,
        requiereAutorizacion: true,
        anuladoEn: true,
        servicio: { select: { baseId: true } },
      },
    });
    if (!adicional) throw new NotFoundException('No se encontró el adicional');
    exigirBase(autor, adicional.servicio.baseId);
    if (adicional.anuladoEn) throw new ConflictException('El adicional está anulado');
    if (adicional.estado !== 'PENDIENTE') {
      throw new ConflictException(
        `Solo se puede ${accion} un adicional pendiente (está ${adicional.estado.toLowerCase()})`,
      );
    }
    return adicional;
  }
}
