import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { estadoEntrega } from '@citec/shared';
import { BitacoraService } from '../bitacora/bitacora.service.js';
import { exigirBase, filtroBase, UsuarioSesion } from '../comun/sesion.js';
import {
  DemandaMaterialesService,
  entregadoPorServicio,
} from '../ejecucion/demanda-materiales.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService, Tx } from '../prisma/prisma.service.js';
import { aDia, hoy } from '../tarifario/utiles.js';
import { ConsultaEntregas, ConsultaMovimientos, RegistrarMovimiento } from './esquemas.js';
import { leerExistencias } from './stock.service.js';

/** Tope de la lista: los más recientes. */
const MAX_MOVIMIENTOS = 500;

const seleccion = {
  id: true,
  tipo: true,
  cantidad: true,
  fecha: true,
  referencia: true,
  motivo: true,
  creadoEn: true,
  anuladoEn: true,
  motivoAnulacion: true,
  material: { select: { id: true, codigo: true, descripcion: true, unidad: true } },
  base: { select: { id: true, codigo: true, nombre: true } },
  servicio: {
    select: {
      id: true,
      codigoActa: true,
      instalacion: { select: { numero: true, razonSocial: true } },
    },
  },
  registradoPor: { select: { id: true, nombre: true } },
} as const satisfies Prisma.MovimientoStockSelect;

const presentar = <T extends { fecha: Date }>(m: T) => ({ ...m, fecha: aDia(m.fecha) });

const diaLegible = (dia: string) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}/${dia.slice(0, 4)}`;

/** Un registro de almacén a la vez por base: dos salidas juntas no pueden sacar lo mismo. */
const bloquearAlmacen = (tx: Tx, baseId: number) =>
  tx.$executeRaw`SELECT pg_advisory_xact_lock(116, ${baseId}::int)`;

/**
 * Movimientos de almacén (REQ-116): lo que ingresa a la base, lo que se lleva cada servicio y lo
 * que devuelve. El stock vigente lo calcula `leerExistencias` desde el último conteo.
 */
@Injectable()
export class MovimientosStockService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly bitacora: BitacoraService,
    private readonly demanda: DemandaMaterialesService,
  ) {}

  async listar(consulta: ConsultaMovimientos, usuario: UsuarioSesion) {
    if (consulta.baseId !== undefined) exigirBase(usuario, consulta.baseId);
    const filas = await this.prisma.movimientoStock.findMany({
      where: {
        AND: [filtroBase(usuario), { baseId: consulta.baseId }],
        servicioId: consulta.servicioId,
        materialId: consulta.materialId,
        tipo: consulta.tipo,
        fecha: { gte: consulta.desde, lte: consulta.hasta },
      },
      orderBy: [{ fecha: 'desc' }, { id: 'desc' }],
      take: MAX_MOVIMIENTOS,
      select: seleccion,
    });
    return filas.map(presentar);
  }

  /** Servicios programados en el rango, en el orden de la programación, con su entrega. */
  async entregas(consulta: ConsultaEntregas, usuario: UsuarioSesion) {
    const { servicios, items } = await this.demanda.calcular(consulta, usuario);
    return servicios.map((servicio) => {
      const propios = items.flatMap((item) =>
        item.servicios
          .filter((s) => s.servicioId === servicio.id)
          .map((s) => ({
            conMaterial: item.materialId !== null,
            descripcion: item.descripcion,
            pendiente: s.cantidad.toString(),
            entregado: s.entregado.toString(),
          })),
      );
      const lineas = propios.filter((l) => l.conMaterial);
      return {
        ...servicio,
        estado: estadoEntrega(lineas),
        materiales: lineas.length,
        pendientes: lineas.filter((l) => Number(l.pendiente) > 0).length,
        // Escritos a mano en la ficha: no tienen stock y no se pueden descontar.
        porVerificar: propios.filter((l) => !l.conMaterial).map((l) => l.descripcion),
      };
    });
  }

  /** Requerido, entregado y stock de cada material del servicio, y sus movimientos. */
  async delServicio(servicioId: number, usuario: UsuarioSesion) {
    const servicio = await this.prisma.servicio.findFirst({
      where: { id: servicioId, ...filtroBase(usuario) },
      select: {
        id: true,
        codigoActa: true,
        estado: true,
        anuladoEn: true,
        base: { select: { id: true, codigo: true, nombre: true } },
        instalacion: { select: { numero: true, razonSocial: true } },
      },
    });
    if (!servicio) throw new NotFoundException('No se encontró el servicio');
    const [{ items }, neto, movimientos] = await Promise.all([
      this.demanda.calcular({ servicioIds: [servicioId] }, usuario),
      entregadoPorServicio(this.prisma, [servicioId]),
      this.listar({ servicioId }, usuario),
    ]);

    interface Linea {
      materialId: number;
      codigo: string | null;
      descripcion: string;
      unidad: string | null;
      pendiente: Prisma.Decimal;
    }
    const lineas = new Map<number, Linea>();
    for (const item of items) {
      if (item.materialId === null) continue;
      const previa = lineas.get(item.materialId);
      if (previa) previa.pendiente = previa.pendiente.add(item.cantidadTotal);
      else {
        lineas.set(item.materialId, {
          materialId: item.materialId,
          codigo: item.codigo,
          descripcion: item.descripcion,
          unidad: item.unidad,
          pendiente: item.cantidadTotal,
        });
      }
    }
    // Lo que se llevó sin estar en su lista también se puede devolver.
    for (const { material } of movimientos) {
      if (!lineas.has(material.id)) {
        lineas.set(material.id, {
          materialId: material.id,
          codigo: material.codigo,
          descripcion: material.descripcion,
          unidad: material.unidad,
          pendiente: new Prisma.Decimal(0),
        });
      }
    }
    const requeridos = new Map<number, Prisma.Decimal>();
    for (const item of items) {
      if (item.materialId === null) continue;
      const requerido = item.servicios.reduce(
        (suma, s) => suma.add(s.cantidad).add(s.entregado),
        new Prisma.Decimal(0),
      );
      requeridos.set(
        item.materialId,
        (requeridos.get(item.materialId) ?? new Prisma.Decimal(0)).add(requerido),
      );
    }
    const existencias = lineas.size
      ? await leerExistencias(this.prisma, {
          baseIds: [servicio.base.id],
          materialIds: [...lineas.keys()],
        })
      : [];
    const stock = new Map(existencias.map((e) => [e.materialId, e]));
    return {
      servicio,
      lineas: [...lineas.values()]
        .map((linea) => ({
          ...linea,
          requerido: requeridos.get(linea.materialId) ?? new Prisma.Decimal(0),
          entregado: neto.get(`${servicioId}|${linea.materialId}`) ?? new Prisma.Decimal(0),
          stock: stock.get(linea.materialId)?.stock ?? null,
          fechaConteo: stock.get(linea.materialId)?.fechaConteo ?? null,
        }))
        .sort((a, b) => a.descripcion.localeCompare(b.descripcion, 'es')),
      porVerificar: items.filter((i) => i.materialId === null).map((i) => i.descripcion),
      movimientos,
    };
  }

  /**
   * Registra el movimiento de uno o varios materiales. Una salida que pasa el stock de la base
   * exige motivo; una devolución no puede pasar lo que el servicio se llevó.
   */
  async registrar(datos: RegistrarMovimiento, autor: UsuarioSesion) {
    if (datos.fecha > hoy()) {
      throw new BadRequestException('La fecha no puede ser posterior a hoy');
    }
    return this.prisma.$transaction(async (tx) => {
      const servicioId = datos.tipo === 'INGRESO' ? null : datos.servicioId!;
      const baseId =
        servicioId === null
          ? await this.exigirBaseDelIngreso(tx, datos.baseId!, autor)
          : await this.exigirServicio(tx, servicioId, datos.tipo, autor);
      await bloquearAlmacen(tx, baseId);

      const materialIds = datos.lineas.map((l) => l.materialId);
      const materiales = new Map(
        (
          await tx.material.findMany({
            where: { id: { in: materialIds } },
            select: { id: true, descripcion: true, unidad: true, activo: true },
          })
        ).map((m) => [m.id, m]),
      );
      const existencias = new Map(
        (await leerExistencias(tx, { baseIds: [baseId], materialIds })).map((e) => [
          e.materialId,
          e,
        ]),
      );
      const entregado = servicioId === null ? null : await entregadoPorServicio(tx, [servicioId]);

      const errores: { campo: string; mensaje: string }[] = [];
      const advertencias: string[] = [];
      const fecha = aDia(datos.fecha);
      for (const { materialId, cantidad } of datos.lineas) {
        const material = materiales.get(materialId);
        if (!material) {
          errores.push({ campo: 'lineas', mensaje: 'Un material indicado no existe' });
          continue;
        }
        if (!material.activo && datos.tipo !== 'DEVOLUCION') {
          errores.push({ campo: 'lineas', mensaje: `${material.descripcion} está inactivo` });
        }
        if (datos.tipo === 'DEVOLUCION') {
          const llevado = entregado!.get(`${servicioId}|${materialId}`) ?? new Prisma.Decimal(0);
          if (cantidad.gt(llevado)) {
            errores.push({
              campo: 'lineas',
              mensaje: `${material.descripcion}: el servicio se llevó ${llevado.toString()} ${material.unidad} y no puede devolver ${cantidad.toString()}`,
            });
          }
        }
        const existencia = existencias.get(materialId);
        if (existencia?.fechaConteo && fecha < existencia.fechaConteo) {
          advertencias.push(
            `${material.descripcion}: la fecha es anterior al último conteo (${diaLegible(existencia.fechaConteo)}), así que no cambia el stock`,
          );
        } else if (datos.tipo === 'SALIDA' && !datos.motivo) {
          const stock = Prisma.Decimal.max(0, existencia?.stock ?? 0);
          if (cantidad.gt(stock)) {
            errores.push({
              campo: 'motivo',
              mensaje: `${material.descripcion}: hay ${stock.toString()} ${material.unidad} y salen ${cantidad.toString()}. Indica el motivo`,
            });
          }
        }
      }
      if (errores.length > 0) {
        throw new BadRequestException({
          statusCode: 400,
          message: errores.map((e) => e.mensaje).join('. '),
          errores,
        });
      }

      const creados = [];
      for (const { materialId, cantidad } of datos.lineas) {
        creados.push(
          await tx.movimientoStock.create({
            data: {
              tipo: datos.tipo,
              materialId,
              baseId,
              servicioId,
              cantidad,
              fecha: datos.fecha,
              referencia: datos.referencia ?? null,
              motivo: datos.motivo ?? null,
              registradoPorId: autor.id,
            },
            select: seleccion,
          }),
        );
      }
      await this.bitacora.registrarVarios(
        creados.map((m) => ({
          entidad: 'MovimientoStock',
          entidadId: m.id,
          accion: 'CREAR',
          despues: presentar(m),
          motivo: m.motivo,
          usuarioId: autor.id,
        })),
        tx,
      );
      return { movimientos: creados.map(presentar), advertencias };
    });
  }

  /** Un movimiento errado se anula con motivo: deja de contar en el stock y queda a la vista. */
  async anular(id: number, motivo: string, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      const ubicado = await tx.movimientoStock.findUnique({
        where: { id },
        select: { baseId: true },
      });
      if (!ubicado) throw new NotFoundException('No existe el movimiento');
      exigirBase(autor, ubicado.baseId);
      await bloquearAlmacen(tx, ubicado.baseId);
      const movimiento = await tx.movimientoStock.findUniqueOrThrow({
        where: { id },
        select: seleccion,
      });
      if (movimiento.anuladoEn) throw new ConflictException('El movimiento ya está anulado');
      if (movimiento.tipo === 'SALIDA' && movimiento.servicio) {
        const neto = (await entregadoPorServicio(tx, [movimiento.servicio.id])).get(
          `${movimiento.servicio.id}|${movimiento.material.id}`,
        );
        if (neto && neto.lt(movimiento.cantidad)) {
          throw new ConflictException(
            'El servicio ya devolvió parte de este material: anula primero la devolución',
          );
        }
      }
      const anulado = await tx.movimientoStock.update({
        where: { id },
        data: { anuladoEn: new Date(), motivoAnulacion: motivo },
        select: seleccion,
      });
      await this.bitacora.registrar(
        {
          entidad: 'MovimientoStock',
          entidadId: id,
          accion: 'ANULAR',
          antes: presentar(movimiento),
          motivo,
          usuarioId: autor.id,
        },
        tx,
      );
      return presentar(anulado);
    });
  }

  // ───────────── Apoyo ─────────────

  private async exigirBaseDelIngreso(tx: Tx, baseId: number, autor: UsuarioSesion) {
    exigirBase(autor, baseId);
    const base = await tx.base.findUnique({ where: { id: baseId }, select: { id: true } });
    if (!base) throw new BadRequestException('La base no existe');
    return baseId;
  }

  /** Devuelve la base del servicio. A uno anulado o cancelado ya no se le entrega material. */
  private async exigirServicio(
    tx: Tx,
    servicioId: number,
    tipo: RegistrarMovimiento['tipo'],
    autor: UsuarioSesion,
  ) {
    const servicio = await tx.servicio.findUnique({
      where: { id: servicioId },
      select: { baseId: true, anuladoEn: true, estado: true },
    });
    if (!servicio) throw new NotFoundException('No se encontró el servicio');
    exigirBase(autor, servicio.baseId);
    if (tipo === 'SALIDA' && (servicio.anuladoEn || servicio.estado === 'CANCELADO')) {
      throw new ConflictException(
        'El servicio está anulado o cancelado: solo puede devolver material',
      );
    }
    return servicio.baseId;
  }
}
