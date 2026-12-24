import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  calcularRendicion,
  costoTotalGasto,
  NOMBRE_A_FAVOR_DE,
  NOMBRE_ESTADO_RENDICION,
  NOMBRE_MODALIDAD_GASTO,
  NOMBRE_TIPO_GASTO,
  totalizarRendiciones,
  type ModalidadGasto,
} from '@citec/shared';
import ExcelJS from 'exceljs';
import { ArchivoRecibido } from '../archivos/almacenamiento.js';
import { ArchivosService } from '../archivos/archivos.service.js';
import { BitacoraService } from '../bitacora/bitacora.service.js';
import { exigirBase, filtroBase, UsuarioSesion } from '../comun/sesion.js';
import { aHoraLima } from '../documentos/formato.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService, Tx } from '../prisma/prisma.service.js';
import { agregarHojaTabla, Columna, libroABuffer } from '../reportes/excel-tabla.js';
import { aDia, aFecha, hoy } from '../tarifario/utiles.js';
import {
  CAMPOS_RENDICION,
  CAMPOS_SOLO_SIN_SERVICIO,
  CampoRendicion,
  CrearGasto,
  FiltroGastos,
  GuardarRendicion,
  PaginaGastos,
  TipoComprobante,
} from './esquemas.js';

const archivo = { select: { id: true, nombreOriginal: true } } as const;
const persona = { select: { id: true, nombres: true, apellidos: true } } as const;

const seleccion = {
  id: true,
  gastoDiaId: true,
  fecha: true,
  baseId: true,
  concepto: true,
  detalle: true,
  montoEstimado: true,
  moneda: true,
  modalidad: true,
  montoDepositado: true,
  fechaDeposito: true,
  nombreAbonado: true,
  montoReal: true,
  saldadoEn: true,
  observaciones: true,
  creadoEn: true,
  anuladoEn: true,
  base: { select: { id: true, codigo: true, nombre: true } },
  responsable: persona,
  creadoPor: { select: { nombre: true } },
  abono: archivo,
  sustento: archivo,
  saldo: archivo,
  gastoDia: {
    select: {
      tipo: true,
      descripcion: true,
      unidad: true,
      cantidad: true,
      costoUnitario: true,
      moneda: true,
      creadoEn: true,
      anuladoEn: true,
      operacionCampoId: true,
      creadoPor: { select: { nombre: true } },
      archivo: { select: { id: true, nombreOriginal: true, anuladoEn: true } },
      dia: {
        select: {
          numero: true,
          vehiculo: { select: { placa: true } },
          servicio: {
            select: {
              id: true,
              codigoActa: true,
              instalacion: { select: { numero: true, razonSocial: true } },
            },
          },
        },
      },
    },
  },
} as const satisfies Prisma.RendicionGastoSelect;

type Rendicion = Prisma.RendicionGastoGetPayload<{ select: typeof seleccion }>;

const CAMPO_ARCHIVO = {
  abono: { campo: 'abonoArchivoId', nombre: 'comprobante del depósito' },
  sustento: { campo: 'sustentoArchivoId', nombre: 'sustento del gasto' },
  saldo: { campo: 'saldoArchivoId', nombre: 'comprobante del saldo' },
} as const;

const diaDe = (fecha: Date | null | undefined): string | null => (fecha ? aDia(fecha) : null);
const montoDe = (valor: Prisma.Decimal | null | undefined): string | null =>
  valor?.toFixed(2) ?? null;
const nombreDe = (p: { nombres: string; apellidos: string } | null) =>
  p ? `${p.nombres} ${p.apellidos}`.trim() : null;

type ValorCampo = string | number | null;

function comparable(valor: unknown): ValorCampo {
  if (valor === null || valor === undefined) return null;
  if (valor instanceof Date) return aDia(valor);
  if (valor instanceof Prisma.Decimal) return valor.toFixed(2);
  return valor as string | number;
}

export type GastoPresentado = ReturnType<GastosService['presentar']>;

/**
 * Módulo Gastos (REQ-098): rendición de viáticos y gastos. Cada gasto del registro diario de un
 * servicio tiene su rendición; también se registran gastos sin servicio. La valorización no se
 * toca: conserva el monto registrado al inicio (consulta P17 a CITEC). Fuera del contrato.
 */
@Injectable()
export class GastosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly bitacora: BitacoraService,
    private readonly archivos: ArchivosService,
  ) {}

  /**
   * Crea la rendición de los gastos del registro diario que aún no la tienen y actualiza la
   * fecha y la base si el día cambió. Así el módulo no depende de quién registre el gasto.
   */
  async sincronizar(): Promise<void> {
    await this.prisma.$executeRaw`
      INSERT INTO "rendicion_gasto"
        ("gastoDiaId", "fecha", "baseId", "responsableId", "moneda", "creadoPorId", "creadoEn")
      SELECT g."id", d."fecha", s."baseId", g."personaId", g."moneda", g."creadoPorId", g."creadoEn"
      FROM "gasto_dia" g
      JOIN "servicio_dia" d ON d."id" = g."servicioDiaId"
      JOIN "servicio" s ON s."id" = d."servicioId"
      WHERE NOT EXISTS (SELECT 1 FROM "rendicion_gasto" r WHERE r."gastoDiaId" = g."id")
      ON CONFLICT ("gastoDiaId") DO NOTHING`;
    await this.prisma.$executeRaw`
      UPDATE "rendicion_gasto" r
      SET "fecha" = d."fecha", "baseId" = s."baseId", "moneda" = g."moneda"
      FROM "gasto_dia" g
      JOIN "servicio_dia" d ON d."id" = g."servicioDiaId"
      JOIN "servicio" s ON s."id" = d."servicioId"
      WHERE r."gastoDiaId" = g."id"
        AND (r."fecha" <> d."fecha" OR r."baseId" <> s."baseId" OR r."moneda" <> g."moneda")`;
  }

  async listar(filtro: PaginaGastos, usuario: UsuarioSesion) {
    const gastos = await this.buscar(filtro, usuario);
    const inicio = (filtro.pagina - 1) * filtro.porPagina;
    return {
      total: gastos.length,
      pagina: filtro.pagina,
      porPagina: filtro.porPagina,
      totales: this.totales(gastos),
      datos: gastos.slice(inicio, inicio + filtro.porPagina),
    };
  }

  async obtener(id: number, usuario: UsuarioSesion) {
    return this.presentar(await this.leer(this.prisma, id, usuario));
  }

  /** Gasto sin servicio, a cargo de un responsable. */
  async crear(datos: CrearGasto, autor: UsuarioSesion) {
    exigirBase(autor, datos.baseId);
    if (datos.fecha > hoy()) {
      throw new BadRequestException('La fecha del gasto no puede ser posterior a hoy');
    }
    return this.prisma.$transaction(async (tx) => {
      await this.exigirResponsable(tx, datos.responsableId);
      const base = await tx.base.findUnique({ where: { id: datos.baseId }, select: { id: true } });
      if (!base) throw new BadRequestException('La base no existe');
      const creado = await tx.rendicionGasto.create({
        data: {
          fecha: datos.fecha,
          baseId: datos.baseId,
          responsableId: datos.responsableId,
          concepto: datos.concepto,
          detalle: datos.detalle ?? null,
          montoEstimado: datos.montoEstimado,
          moneda: datos.moneda,
          modalidad: datos.modalidad ?? null,
          creadoPorId: autor.id,
        },
        select: seleccion,
      });
      await this.bitacora.registrar(
        {
          entidad: 'RendicionGasto',
          entidadId: creado.id,
          accion: 'CREAR',
          despues: {
            fecha: aDia(creado.fecha),
            baseId: creado.baseId,
            responsableId: datos.responsableId,
            concepto: creado.concepto,
            montoEstimado: montoDe(creado.montoEstimado),
            moneda: creado.moneda,
          },
          usuarioId: autor.id,
        },
        tx,
      );
      return this.presentar(creado);
    });
  }

  /** Guarda la rendición. Lo que cambió (antes y después) queda en la bitácora. */
  async guardar(id: number, datos: GuardarRendicion, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      const actual = await this.leer(tx, id, autor);
      this.exigirVigente(actual);

      const cambiados = CAMPOS_RENDICION.filter(
        (campo) =>
          datos[campo] !== undefined &&
          comparable(datos[campo]) !== this.valorActual(actual, campo),
      );
      if (cambiados.length === 0) return this.presentar(actual);

      const propios = cambiados.filter((c) => CAMPOS_SOLO_SIN_SERVICIO.includes(c));
      if (actual.gastoDiaId !== null && propios.length > 0) {
        throw new ConflictException(
          'El concepto y el monto estimado de un gasto de servicio se corrigen en el registro diario del servicio',
        );
      }
      if (actual.gastoDiaId === null) {
        if (cambiados.includes('concepto') && !datos.concepto) {
          throw new BadRequestException('Indica el concepto');
        }
        if (cambiados.includes('montoEstimado') && !datos.montoEstimado) {
          throw new BadRequestException('Indica el monto estimado');
        }
        if (cambiados.includes('responsableId') && !datos.responsableId) {
          throw new BadRequestException('Un gasto sin servicio necesita un responsable');
        }
      }
      const limite = hoy();
      for (const campo of ['fechaDeposito', 'saldadoEn'] as const) {
        const valor = datos[campo];
        if (cambiados.includes(campo) && valor && valor > limite) {
          throw new BadRequestException('Las fechas registradas no pueden ser posteriores a hoy');
        }
      }
      if (cambiados.includes('responsableId') && datos.responsableId) {
        await this.exigirResponsable(tx, datos.responsableId);
      }
      const montoReal = cambiados.includes('montoReal') ? datos.montoReal : actual.montoReal;
      const saldadoEn = cambiados.includes('saldadoEn') ? datos.saldadoEn : actual.saldadoEn;
      if (saldadoEn && !montoReal) {
        throw new BadRequestException(
          'Registra primero el monto realmente gastado: sin él no hay diferencia que saldar',
        );
      }

      const cambios = Object.fromEntries(cambiados.map((c) => [c, datos[c] ?? null]));
      await tx.rendicionGasto.update({ where: { id }, data: cambios });
      await this.bitacora.registrar(
        {
          entidad: 'RendicionGasto',
          entidadId: id,
          accion: 'EDITAR',
          antes: Object.fromEntries(cambiados.map((c) => [c, this.valorActual(actual, c)])),
          despues: Object.fromEntries(cambiados.map((c) => [c, comparable(datos[c])])),
          usuarioId: autor.id,
        },
        tx,
      );
      return this.presentar(await this.leer(tx, id, autor));
    });
  }

  /** Anula un gasto sin servicio. El del servicio se anula en su registro diario. */
  async anular(id: number, motivo: string, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      const actual = await this.leer(tx, id, autor);
      this.exigirVigente(actual);
      if (actual.gastoDiaId !== null) {
        throw new ConflictException(
          'Este gasto pertenece a un servicio: se anula en el registro diario del servicio',
        );
      }
      await tx.rendicionGasto.update({
        where: { id },
        data: { anuladoEn: new Date(), motivoAnulacion: motivo },
      });
      await this.bitacora.registrar(
        { entidad: 'RendicionGasto', entidadId: id, accion: 'ANULAR', motivo, usuarioId: autor.id },
        tx,
      );
      return { id, anulado: true };
    });
  }

  /** Adjunta (o reemplaza) un comprobante: depósito, sustento o saldo. */
  async subirComprobante(
    id: number,
    tipo: TipoComprobante,
    recibido: ArchivoRecibido | undefined,
    autor: UsuarioSesion,
  ) {
    const { campo, nombre } = CAMPO_ARCHIVO[tipo];
    this.exigirVigente(await this.leer(this.prisma, id, autor));
    await this.archivos.subirSuelto(recibido, autor, async (tx, archivoId) => {
      const antes = await tx.rendicionGasto.findUniqueOrThrow({
        where: { id },
        select: { abonoArchivoId: true, sustentoArchivoId: true, saldoArchivoId: true },
      });
      const anterior = antes[campo];
      await tx.rendicionGasto.update({ where: { id }, data: { [campo]: archivoId } });
      if (anterior !== null) {
        await tx.archivo.update({
          where: { id: anterior },
          data: { anuladoEn: new Date(), motivoAnulacion: `Reemplazado por otro ${nombre}` },
        });
      }
      await this.bitacora.registrar(
        {
          entidad: 'RendicionGasto',
          entidadId: id,
          accion: 'ADJUNTAR_DOCUMENTO',
          antes: { [campo]: anterior },
          despues: { [campo]: archivoId },
          usuarioId: autor.id,
        },
        tx,
      );
    });
    return this.obtener(id, autor);
  }

  async abrirComprobante(id: number, tipo: TipoComprobante, usuario: UsuarioSesion) {
    const { campo, nombre } = CAMPO_ARCHIVO[tipo];
    const gasto = await this.prisma.rendicionGasto.findFirst({
      where: { id, ...filtroBase(usuario) },
      select: { abonoArchivoId: true, sustentoArchivoId: true, saldoArchivoId: true },
    });
    if (!gasto) throw new NotFoundException('No se encontró el gasto');
    const archivoId = gasto[campo];
    if (archivoId === null) throw new NotFoundException(`El gasto no tiene ${nombre}`);
    return this.archivos.abrirSuelto(archivoId);
  }

  /** Excel con todos los gastos del filtro. */
  async excel(filtro: FiltroGastos, usuario: UsuarioSesion): Promise<Buffer> {
    const filas = await this.buscar(filtro, usuario);
    type Fila = (typeof filas)[number];
    const fecha = (dia: string | null) => (dia ? aFecha(dia) : null);
    const dinero = (valor: string | null) => (valor === null ? null : new Prisma.Decimal(valor));
    const columnas: Columna<Fila>[] = [
      {
        titulo: 'Marca temporal',
        tipo: 'fechaHora',
        valor: (f) => aHoraLima(new Date(f.creadoEn)),
      },
      { titulo: 'N.° instalación', tipo: 'texto', valor: (f) => f.servicio?.instalacion },
      { titulo: 'Usuario', tipo: 'texto', valor: (f) => f.registradoPor },
      { titulo: 'Código de acta', tipo: 'texto', valor: (f) => f.servicio?.codigoActa },
      { titulo: 'Base', tipo: 'texto', valor: (f) => f.base.nombre },
      { titulo: 'Técnico / responsable', tipo: 'texto', valor: (f) => f.responsable?.nombre },
      { titulo: 'Tipo', tipo: 'texto', valor: (f) => f.tipo },
      { titulo: 'Descripción del requerimiento', tipo: 'texto', valor: (f) => f.concepto },
      { titulo: 'Detalle', tipo: 'texto', valor: (f) => f.detalle },
      { titulo: 'Cantidad', tipo: 'texto', valor: (f) => f.cantidad },
      { titulo: 'Placa', tipo: 'texto', valor: (f) => f.placa },
      { titulo: 'Fecha de servicio', tipo: 'fecha', valor: (f) => fecha(f.fecha) },
      { titulo: 'Moneda', tipo: 'texto', valor: (f) => f.moneda },
      { titulo: 'Monto estimado', tipo: 'dinero', valor: (f) => dinero(f.montoEstimado) },
      {
        titulo: 'Modalidad',
        tipo: 'texto',
        valor: (f) => (f.modalidad ? NOMBRE_MODALIDAD_GASTO[f.modalidad] : null),
      },
      { titulo: 'Pagado', tipo: 'texto', valor: (f) => (f.montoDepositado ? 'Sí' : 'No') },
      { titulo: 'Monto depositado', tipo: 'dinero', valor: (f) => dinero(f.montoDepositado) },
      { titulo: 'Fecha de depósito', tipo: 'fecha', valor: (f) => fecha(f.fechaDeposito) },
      { titulo: 'Nombre abonado', tipo: 'texto', valor: (f) => f.nombreAbonado },
      { titulo: 'Monto gastado', tipo: 'dinero', valor: (f) => dinero(f.montoReal) },
      { titulo: 'Diferencia', tipo: 'dinero', valor: (f) => dinero(f.saldo) },
      {
        titulo: 'A favor de',
        tipo: 'texto',
        valor: (f) => (f.aFavorDe ? NOMBRE_A_FAVOR_DE[f.aFavorDe] : null),
      },
      { titulo: 'Estado', tipo: 'texto', valor: (f) => NOMBRE_ESTADO_RENDICION[f.estado] },
      { titulo: 'Fecha de saldo', tipo: 'fecha', valor: (f) => fecha(f.saldadoEn) },
      { titulo: 'Abono', tipo: 'texto', valor: (f) => (f.abono ? 'Adjunto' : 'Sin adjunto') },
      {
        titulo: 'Sustento',
        tipo: 'texto',
        valor: (f) => (f.sustento || f.sustentoDelServicio ? 'Adjunto' : 'Sin adjunto'),
      },
      { titulo: 'Observaciones', tipo: 'texto', valor: (f) => f.observaciones },
    ];
    const libro = new ExcelJS.Workbook();
    agregarHojaTabla(libro, 'Gastos', columnas, filas);
    return libroABuffer(libro);
  }

  /** Gastos del filtro, del más reciente al más antiguo. El estado se deduce: se filtra aquí. */
  private async buscar(filtro: FiltroGastos, usuario: UsuarioSesion) {
    if (filtro.desde && filtro.hasta && filtro.desde > filtro.hasta) {
      throw new BadRequestException('«Desde» no puede ser posterior a «hasta»');
    }
    await this.sincronizar();
    const condiciones: Prisma.RendicionGastoWhereInput[] = [
      filtroBase(usuario),
      {
        anuladoEn: null,
        baseId: filtro.baseId,
        responsableId: filtro.responsableId,
        fecha: { gte: filtro.desde, lte: filtro.hasta },
      },
      // El gasto anulado en el servicio deja de rendirse.
      { OR: [{ gastoDiaId: null }, { gastoDia: { is: { anuladoEn: null } } }] },
    ];
    if (filtro.origen === 'servicio') condiciones.push({ gastoDiaId: { not: null } });
    if (filtro.origen === 'sin-servicio') condiciones.push({ gastoDiaId: null });
    if (filtro.q) {
      const contiene = { contains: filtro.q, mode: 'insensitive' } as const;
      condiciones.push({
        OR: [
          { concepto: contiene },
          { detalle: contiene },
          { nombreAbonado: contiene },
          { gastoDia: { is: { descripcion: contiene } } },
          {
            gastoDia: {
              is: { dia: { is: { servicio: { is: { codigoActa: contiene } } } } },
            },
          },
          {
            gastoDia: {
              is: {
                dia: {
                  is: { servicio: { is: { instalacion: { is: { numero: contiene } } } } },
                },
              },
            },
          },
        ],
      });
    }
    const filas = await this.prisma.rendicionGasto.findMany({
      where: { AND: condiciones },
      select: seleccion,
      orderBy: [{ fecha: 'desc' }, { id: 'desc' }],
    });
    const gastos = filas.map((f) => this.presentar(f));
    return filtro.estado ? gastos.filter((g) => g.estado === filtro.estado) : gastos;
  }

  /** Totales por moneda: no se suman soles con dólares. */
  private totales(gastos: GastoPresentado[]) {
    const monedas = [...new Set(gastos.map((g) => g.moneda))].sort();
    return monedas.map((moneda) => {
      const total = totalizarRendiciones(gastos.filter((g) => g.moneda === moneda));
      return {
        moneda,
        cantidad: total.cantidad,
        estimado: total.estimado.toFixed(2),
        depositado: total.depositado.toFixed(2),
        gastado: total.gastado.toFixed(2),
        porRendir: total.porRendir.toFixed(2),
        aFavorDelTrabajador: total.aFavorDelTrabajador.toFixed(2),
        aFavorDeCitec: total.aFavorDeCitec.toFixed(2),
      };
    });
  }

  private valorActual(actual: Rendicion, campo: CampoRendicion): ValorCampo {
    if (campo === 'responsableId') return actual.responsable?.id ?? null;
    return comparable(actual[campo]);
  }

  private exigirVigente(gasto: Rendicion): void {
    if (gasto.anuladoEn || gasto.gastoDia?.anuladoEn) {
      throw new ConflictException('El gasto está anulado');
    }
  }

  private async exigirResponsable(tx: Tx, personaId: number): Promise<void> {
    const existe = await tx.persona.findUnique({ where: { id: personaId }, select: { id: true } });
    if (!existe) throw new BadRequestException('El responsable no existe');
  }

  private async leer(db: Tx | PrismaService, id: number, usuario: UsuarioSesion) {
    const gasto = await db.rendicionGasto.findUnique({ where: { id }, select: seleccion });
    if (!gasto) throw new NotFoundException('No se encontró el gasto');
    exigirBase(usuario, gasto.baseId);
    return gasto;
  }

  presentar(gasto: Rendicion) {
    const origen = gasto.gastoDia;
    const estimado = origen
      ? costoTotalGasto(origen.cantidad.toString(), origen.costoUnitario.toString()).toFixed(2)
      : montoDe(gasto.montoEstimado);
    const rendicion = calcularRendicion({
      montoDepositado: gasto.montoDepositado?.toString() ?? null,
      montoReal: gasto.montoReal?.toString() ?? null,
      saldadoEn: gasto.saldadoEn,
    });
    const sustentoServicio = origen?.archivo && !origen.archivo.anuladoEn ? origen.archivo : null;
    return {
      id: gasto.id,
      deServicio: origen !== null,
      /** Lo registró el líder desde la app de campo (REQ-105). */
      desdeCampo: Boolean(origen?.operacionCampoId),
      fecha: aDia(gasto.fecha),
      creadoEn: (origen?.creadoEn ?? gasto.creadoEn).toISOString(),
      registradoPor: (origen?.creadoPor ?? gasto.creadoPor)?.nombre ?? null,
      base: gasto.base,
      servicio: origen
        ? {
            id: origen.dia.servicio.id,
            codigoActa: origen.dia.servicio.codigoActa,
            instalacion: origen.dia.servicio.instalacion.numero,
            cliente: origen.dia.servicio.instalacion.razonSocial,
            dia: origen.dia.numero,
          }
        : null,
      placa: origen?.dia.vehiculo?.placa ?? null,
      tipo: origen ? NOMBRE_TIPO_GASTO[origen.tipo] : 'Sin servicio',
      concepto: origen ? origen.descripcion : (gasto.concepto ?? ''),
      detalle: origen ? null : gasto.detalle,
      cantidad: origen
        ? `${origen.cantidad.toString()}${origen.unidad ? ` ${origen.unidad}` : ''}`
        : null,
      moneda: gasto.moneda,
      montoEstimado: estimado,
      responsable: gasto.responsable
        ? { id: gasto.responsable.id, nombre: nombreDe(gasto.responsable)! }
        : null,
      modalidad: gasto.modalidad as ModalidadGasto | null,
      montoDepositado: montoDe(gasto.montoDepositado),
      fechaDeposito: diaDe(gasto.fechaDeposito),
      nombreAbonado: gasto.nombreAbonado,
      montoReal: montoDe(gasto.montoReal),
      diferencia: rendicion.diferencia?.toFixed(2) ?? null,
      saldo: rendicion.saldo?.toFixed(2) ?? null,
      aFavorDe: rendicion.aFavorDe,
      estado: rendicion.estado,
      saldadoEn: diaDe(gasto.saldadoEn),
      observaciones: gasto.observaciones,
      abono: gasto.abono,
      sustento: gasto.sustento,
      saldoArchivo: gasto.saldo,
      /** Sustento que ya se adjuntó al registrar el gasto en el servicio. */
      sustentoDelServicio: sustentoServicio
        ? { id: sustentoServicio.id, nombreOriginal: sustentoServicio.nombreOriginal }
        : null,
    };
  }
}
