import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { calcularValorizacion, precioDesdeCosto, type LineaEntrada } from '@citec/shared';
import { BitacoraService } from '../bitacora/bitacora.service.js';
import { exigirBase, UsuarioSesion } from '../comun/sesion.js';
import { Prisma } from '../generated/prisma/client.js';
import { Moneda, SeccionLinea } from '../generated/prisma/enums.js';
import { MaterialesService } from '../materiales/materiales.service.js';
import { ParametrosService } from '../parametros/parametros.module.js';
import { PrismaService, Tx } from '../prisma/prisma.service.js';
import { TarifarioService } from '../tarifario/tarifario.service.js';
import { hoyEnLima } from '../tipo-cambio/tipo-cambio.module.js';
import { TipoCambioService } from '../tipo-cambio/tipo-cambio.module.js';
import { AgregarLinea, CerrarVersion, CrearVersion, EditarLinea } from './esquemas.js';

/** Normaliza cualquier decimal (Prisma, decimal.js o texto) a `Prisma.Decimal`. */
const D = (valor: { toString(): string }) => new Prisma.Decimal(valor.toString());

const seleccionLinea = {
  id: true,
  seccion: true,
  origen: true,
  orden: true,
  partidaId: true,
  materialId: true,
  perfilId: true,
  tipoOtroId: true,
  descripcion: true,
  unidad: true,
  cantidad: true,
  moneda: true,
  costoUnitario: true,
  precioUnitario: true,
  montoPropuesto: true,
  cobrable: true,
  aplicaRecargo: true,
  costoUsd: true,
  ingresoUsd: true,
} as const satisfies Prisma.LineaValorizacionSelect;

const seleccionVersion = {
  id: true,
  servicioId: true,
  numero: true,
  estado: true,
  numeroCotizacion: true,
  tipoCambio: true,
  fechaTipoCambio: true,
  factorRentabilidad: true,
  recargoPorcentaje: true,
  igvPorcentaje: true,
  ingresoUsd: true,
  costoUsd: true,
  margenUsd: true,
  igvUsd: true,
  totalUsd: true,
  creadoEn: true,
  cerradoEn: true,
  lineas: { select: seleccionLinea, orderBy: [{ orden: 'asc' }, { id: 'asc' }] },
} as const satisfies Prisma.VersionValorizacionSelect;

@Injectable()
export class ValorizacionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly bitacora: BitacoraService,
    private readonly tarifario: TarifarioService,
    private readonly materiales: MaterialesService,
    private readonly parametros: ParametrosService,
    private readonly tipoCambio: TipoCambioService,
  ) {}

  // ───────────── Consulta ─────────────

  /** Última versión del servicio (la que se está editando o la PRELIMINAR), o `null` si no hay. */
  async actual(servicioId: number, usuario: UsuarioSesion) {
    const servicio = await this.servicioConPermiso(this.prisma, servicioId, usuario);
    const version = await this.prisma.versionValorizacion.findFirst({
      where: { servicioId: servicio.id },
      orderBy: { numero: 'desc' },
      select: seleccionVersion,
    });
    return version ?? null;
  }

  async obtenerVersion(versionId: number, usuario: UsuarioSesion) {
    const version = await this.prisma.versionValorizacion.findUnique({
      where: { id: versionId },
      select: { ...seleccionVersion, servicio: { select: { baseId: true } } },
    });
    if (!version) throw new NotFoundException('No se encontró la valorización');
    const { servicio, ...resto } = version;
    exigirBase(usuario, servicio.baseId);
    return resto;
  }

  // ───────────── Versión (prevalorización) ─────────────

  /** Abre una versión nueva en BORRADOR con el snapshot de tipo de cambio, factor, recargo e IGV. */
  async crearVersion(servicioId: number, datos: CrearVersion, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      const servicio = await this.servicioConPermiso(tx, servicioId, autor);
      if (servicio.anuladoEn) throw new ConflictException('El servicio está anulado');
      const abierta = await tx.versionValorizacion.findFirst({
        where: { servicioId, estado: 'BORRADOR' },
        select: { id: true },
      });
      if (abierta) {
        throw new ConflictException('Ya hay una versión en borrador; ciérrala antes de abrir otra');
      }

      const fecha = datos.fechaCalculo ?? servicio.fechaAsignacion;
      const tc = await this.tipoCambio.vigente(fecha, tx);
      const factorRentabilidad = await this.parametros.numero('FACTOR_RENTABILIDAD', tx);
      const igvPorcentaje = await this.parametros.numero('IGV', tx);
      const recargoPorcentaje =
        servicio.condicionHoraria?.recargoPorcentaje ?? new Prisma.Decimal(0);
      const ultimo = await tx.versionValorizacion.aggregate({
        where: { servicioId },
        _max: { numero: true },
      });

      const version = await tx.versionValorizacion.create({
        data: {
          servicioId,
          numero: (ultimo._max.numero ?? 0) + 1,
          estado: 'BORRADOR',
          tipoCambio: tc.venta,
          fechaTipoCambio: new Date(`${tc.fechaUsada}T00:00:00.000Z`),
          factorRentabilidad,
          recargoPorcentaje,
          igvPorcentaje,
          creadoPorId: autor.id,
        },
        select: { id: true },
      });
      await this.bitacora.registrar(
        {
          entidad: 'VersionValorizacion',
          entidadId: version.id,
          accion: 'CREAR',
          despues: { servicioId, numero: (ultimo._max.numero ?? 0) + 1, estado: 'BORRADOR' },
          usuarioId: autor.id,
        },
        tx,
      );
      return this.leerVersion(tx, version.id);
    });
  }

  async agregarLinea(versionId: number, datos: AgregarLinea, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      const version = await this.versionEditable(tx, versionId, autor);
      const { moneda, costoUnitario, precioUnitario } = await this.resolverPrecio(
        tx,
        version,
        datos,
      );
      const orden = await tx.lineaValorizacion.count({ where: { versionId } });
      await tx.lineaValorizacion.create({
        data: {
          versionId,
          seccion: datos.seccion,
          orden,
          partidaId: datos.partidaId ?? null,
          materialId: datos.materialId ?? null,
          perfilId: datos.perfilId ?? null,
          tipoOtroId: datos.tipoOtroId ?? null,
          descripcion: datos.descripcion,
          unidad: datos.unidad ?? null,
          cantidad: datos.cantidad,
          moneda,
          costoUnitario,
          precioUnitario,
          montoPropuesto: datos.montoPropuesto ?? null,
          cobrable: datos.cobrable ?? true,
          aplicaRecargo: datos.aplicaRecargo ?? datos.seccion === SeccionLinea.MANO_OBRA,
        },
      });
      await this.recalcular(tx, versionId);
      await this.bitacora.registrar(
        {
          entidad: 'VersionValorizacion',
          entidadId: versionId,
          accion: 'LINEA_AGREGADA',
          despues: { seccion: datos.seccion, descripcion: datos.descripcion },
          usuarioId: autor.id,
        },
        tx,
      );
      return this.leerVersion(tx, versionId);
    });
  }

  async editarLinea(versionId: number, lineaId: number, datos: EditarLinea, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      await this.versionEditable(tx, versionId, autor);
      const linea = await tx.lineaValorizacion.findFirst({
        where: { id: lineaId, versionId },
        select: { id: true },
      });
      if (!linea) throw new NotFoundException('No se encontró la línea en esta valorización');
      await tx.lineaValorizacion.update({
        where: { id: lineaId },
        data: {
          descripcion: datos.descripcion,
          unidad: datos.unidad,
          cantidad: datos.cantidad,
          costoUnitario: datos.costoUnitario,
          precioUnitario: datos.precioUnitario,
          moneda: datos.moneda,
          cobrable: datos.cobrable,
          aplicaRecargo: datos.aplicaRecargo,
          montoPropuesto: datos.montoPropuesto,
        },
      });
      await this.recalcular(tx, versionId);
      await this.bitacora.registrar(
        {
          entidad: 'VersionValorizacion',
          entidadId: versionId,
          accion: 'LINEA_EDITADA',
          usuarioId: autor.id,
        },
        tx,
      );
      return this.leerVersion(tx, versionId);
    });
  }

  /** Mientras la versión está en BORRADOR, una línea aún se puede quitar (no es un registro cerrado). */
  async quitarLinea(versionId: number, lineaId: number, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      await this.versionEditable(tx, versionId, autor);
      const linea = await tx.lineaValorizacion.findFirst({
        where: { id: lineaId, versionId },
        select: { id: true },
      });
      if (!linea) throw new NotFoundException('No se encontró la línea en esta valorización');
      await tx.lineaValorizacion.delete({ where: { id: lineaId } });
      await this.recalcular(tx, versionId);
      await this.bitacora.registrar(
        {
          entidad: 'VersionValorizacion',
          entidadId: versionId,
          accion: 'LINEA_QUITADA',
          usuarioId: autor.id,
        },
        tx,
      );
      return this.leerVersion(tx, versionId);
    });
  }

  /** Cierra la versión como PRELIMINAR (solo lectura) y le asigna el número de cotización. */
  async cerrar(versionId: number, datos: CerrarVersion, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      const version = await this.versionEditable(tx, versionId, autor);
      const lineas = await tx.lineaValorizacion.count({ where: { versionId } });
      if (lineas === 0) {
        throw new BadRequestException('No se puede cerrar una valorización sin líneas');
      }
      const totales = await this.recalcular(tx, versionId);
      const numeroCotizacion =
        datos.numeroCotizacion ?? (await this.siguienteCotizacion(tx, version.baseCodigo));
      await tx.versionValorizacion.update({
        where: { id: versionId },
        data: { estado: 'PRELIMINAR', numeroCotizacion, cerradoEn: new Date() },
      });
      // Monto preliminar de control del servicio (ingreso en USD sin IGV).
      await tx.servicio.update({
        where: { id: version.servicioId },
        data: { montoPreliminar: totales.ingresoUsd },
      });
      await this.bitacora.registrar(
        {
          entidad: 'VersionValorizacion',
          entidadId: versionId,
          accion: 'CERRAR_PRELIMINAR',
          despues: { numeroCotizacion, ingresoUsd: totales.ingresoUsd },
          usuarioId: autor.id,
        },
        tx,
      );
      return this.leerVersion(tx, versionId);
    });
  }

  // ───────────── Cálculo ─────────────

  /** Reproduce el motor compartido sobre todas las líneas y persiste subtotales y totales. */
  private async recalcular(tx: Tx, versionId: number) {
    const version = await tx.versionValorizacion.findUniqueOrThrow({
      where: { id: versionId },
      select: { tipoCambio: true, recargoPorcentaje: true, igvPorcentaje: true },
    });
    const lineas = await tx.lineaValorizacion.findMany({
      where: { versionId },
      orderBy: [{ orden: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        seccion: true,
        cantidad: true,
        costoUnitario: true,
        precioUnitario: true,
        moneda: true,
        cobrable: true,
        aplicaRecargo: true,
        montoPropuesto: true,
      },
    });
    const entradas: LineaEntrada[] = lineas.map((l) => ({
      seccion: l.seccion,
      cantidad: l.cantidad.toString(),
      costoUnitario: l.costoUnitario.toString(),
      precioUnitario: l.precioUnitario.toString(),
      moneda: l.moneda,
      cobrable: l.cobrable,
      aplicaRecargo: l.aplicaRecargo,
      montoPropuesto: l.montoPropuesto?.toString() ?? null,
    }));
    const resultado = calcularValorizacion(entradas, {
      tipoCambio: version.tipoCambio.toString(),
      recargoPorcentaje: version.recargoPorcentaje.toString(),
      igvPorcentaje: version.igvPorcentaje.toString(),
    });

    await Promise.all(
      lineas.map((l, i) =>
        tx.lineaValorizacion.update({
          where: { id: l.id },
          data: {
            costoUsd: D(resultado.lineas[i]!.costoUsd),
            ingresoUsd: D(resultado.lineas[i]!.ingresoUsd),
          },
        }),
      ),
    );
    const totales = {
      ingresoUsd: D(resultado.ingresoUsd),
      costoUsd: D(resultado.costoUsd),
      margenUsd: D(resultado.margenUsd),
      igvUsd: D(resultado.igvUsd),
      totalUsd: D(resultado.totalUsd),
    };
    await tx.versionValorizacion.update({ where: { id: versionId }, data: totales });
    return totales;
  }

  /**
   * Precio y costo unitarios de una línea nueva:
   * - Actividad secundaria con partida: precio = tarifa del contrato (no se recalcula con factor).
   * - Lo demás: costo (de material/perfil o indicado) y precio = costo × factor si no se indica.
   */
  private async resolverPrecio(
    tx: Tx,
    version: { factorRentabilidad: Prisma.Decimal; fechaTipoCambio: Date },
    datos: AgregarLinea,
  ): Promise<{ moneda: Moneda; costoUnitario: Prisma.Decimal; precioUnitario: Prisma.Decimal }> {
    let moneda = datos.moneda;
    let costo = datos.costoUnitario;
    let precio = datos.precioUnitario;

    if (datos.seccion === SeccionLinea.ACTIVIDAD_SECUNDARIA && datos.partidaId) {
      const tarifa = await this.tarifario.tarifaVigente(
        datos.partidaId,
        version.fechaTipoCambio,
        tx,
      );
      if (!tarifa) {
        throw new BadRequestException(
          'La partida no tiene una tarifa vigente en la fecha de cálculo',
        );
      }
      precio = precio ?? tarifa.monto;
      moneda = moneda ?? tarifa.moneda;
      costo = costo ?? new Prisma.Decimal(0);
    } else {
      if (datos.materialId && costo == null) {
        const p = await this.materiales.precioVigente(
          datos.materialId,
          version.fechaTipoCambio,
          tx,
        );
        if (!p) throw new BadRequestException('El material no tiene un precio vigente');
        costo = p.costo;
        moneda = moneda ?? p.moneda;
      }
      if (datos.perfilId && costo == null) {
        const perfil = await tx.perfilManoObra.findFirst({
          where: { id: datos.perfilId, activo: true },
          select: { costo: true, moneda: true },
        });
        if (!perfil)
          throw new BadRequestException('El perfil de mano de obra no existe o está inactivo');
        costo = perfil.costo;
        moneda = moneda ?? perfil.moneda;
      }
      if (costo == null) throw new BadRequestException('Indica el costo unitario de la línea');
      moneda = moneda ?? Moneda.USD;
      precio =
        precio ?? D(precioDesdeCosto(costo.toString(), version.factorRentabilidad.toString()));
    }

    // «Ningún otro se guarda sin costo»: grúa y otros exigen costo mayor que cero.
    if (
      (datos.seccion === SeccionLinea.OTRO || datos.seccion === SeccionLinea.GRUA) &&
      D(costo).lte(0)
    ) {
      throw new BadRequestException('La grúa y los otros adicionales deben registrar su costo');
    }
    return { moneda, costoUnitario: D(costo), precioUnitario: D(precio) };
  }

  // ───────────── Apoyo ─────────────

  private async servicioConPermiso(
    db: Tx | PrismaService,
    servicioId: number,
    usuario: UsuarioSesion,
  ) {
    const servicio = await db.servicio.findUnique({
      where: { id: servicioId },
      select: {
        id: true,
        baseId: true,
        anuladoEn: true,
        fechaAsignacion: true,
        base: { select: { codigo: true } },
        condicionHoraria: { select: { recargoPorcentaje: true } },
      },
    });
    if (!servicio) throw new NotFoundException('No se encontró el servicio');
    exigirBase(usuario, servicio.baseId);
    return servicio;
  }

  private async versionEditable(tx: Tx, versionId: number, usuario: UsuarioSesion) {
    const version = await tx.versionValorizacion.findUnique({
      where: { id: versionId },
      select: {
        id: true,
        servicioId: true,
        estado: true,
        factorRentabilidad: true,
        fechaTipoCambio: true,
        servicio: { select: { baseId: true, base: { select: { codigo: true } } } },
      },
    });
    if (!version) throw new NotFoundException('No se encontró la valorización');
    exigirBase(usuario, version.servicio.baseId);
    if (version.estado !== 'BORRADOR') {
      throw new ConflictException(
        'La valorización ya está cerrada; abre una versión nueva para cambiarla',
      );
    }
    return {
      id: version.id,
      servicioId: version.servicioId,
      factorRentabilidad: version.factorRentabilidad,
      fechaTipoCambio: version.fechaTipoCambio,
      baseCodigo: version.servicio.base.codigo,
    };
  }

  private async leerVersion(tx: Tx, versionId: number) {
    return tx.versionValorizacion.findUniqueOrThrow({
      where: { id: versionId },
      select: seleccionVersion,
    });
  }

  /** Correlativo de cotización con el formato configurable de parámetros. */
  private async siguienteCotizacion(tx: Tx, baseCodigo: string): Promise<string> {
    const formato = await this.parametros.texto('FORMATO_COTIZACION', tx);
    const [anio, mes] = hoyEnLima().split('-');
    const clave = `COTIZACION:${baseCodigo}:${anio}`;
    const correlativo = await tx.correlativo.upsert({
      where: { clave },
      create: { clave, ultimo: 1 },
      update: { ultimo: { increment: 1 } },
      select: { ultimo: true },
    });
    return formato
      .replace(/\{BASE\}/g, baseCodigo)
      .replace(/\{AAAA\}/g, anio!)
      .replace(/\{AA\}/g, anio!.slice(2))
      .replace(/\{MM\}/g, mes!)
      .replace(/\{NNN\}/g, String(correlativo.ultimo).padStart(3, '0'));
  }
}
