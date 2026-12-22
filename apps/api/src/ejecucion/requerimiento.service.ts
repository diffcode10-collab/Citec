import { Injectable, NotFoundException } from '@nestjs/common';
import { calcularFaltante, kitPorSumar } from '@citec/shared';
import ExcelJS from 'exceljs';
import { KitMaterialesService } from '../actividades/kit-materiales.service.js';
import { exigirBase, filtroBase, UsuarioSesion } from '../comun/sesion.js';
import { Prisma } from '../generated/prisma/client.js';
import { MaterialesService } from '../materiales/materiales.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { DIAS_VIGENTES } from '../programacion/resumen.js';
import { leerExistencias } from '../stock/stock.service.js';
import { aDia, hoy } from '../tarifario/utiles.js';
import { TipoCambioService } from '../tipo-cambio/tipo-cambio.module.js';
import { PdfService } from '../documentos/pdf.service.js';
import { htmlRequerimiento } from '../documentos/plantillas/requerimiento.html.js';
import { ConsultaRequerimiento } from './esquemas.js';

/**
 * De dónde sale la cantidad de un servicio: los suministros de su ficha (la versión cerrada más
 * reciente) o el kit de materiales de su actividad y tanques (REQ-063).
 */
export type OrigenRequerimiento = 'FICHA' | 'KIT';

export interface ServicioRequerimiento {
  servicioId: number;
  /** Código de acta de Solgas: identifica al servicio. */
  codigoActa: string;
  /** N.° de instalación. */
  instalacion: string;
  /** Nombre de la instalación (razón social). */
  razonSocial: string;
  baseId: number;
  base: string;
  /** Primer día programado del servicio dentro del rango (REQ-057). */
  fechaProgramada: string | null;
  /** Días programados del servicio dentro del rango (`AAAA-MM-DD`). */
  dias: string[];
  /** Versión cerrada de la que salen los suministros (`null` si no tiene ninguna). */
  versionNumero: number | null;
  origen: OrigenRequerimiento;
  cantidad: Prisma.Decimal;
}

export interface ItemRequerimiento {
  materialId: number | null;
  codigo: string | null;
  descripcion: string;
  unidad: string | null;
  cantidadTotal: Prisma.Decimal;
  /** Parte de `cantidadTotal` que viene del kit de materiales (REQ-063). */
  cantidadKit: Prisma.Decimal;
  servicios: ServicioRequerimiento[];
  /**
   * Stock vigente sumado de las bases que piden el material (REQ-067); `null` si ninguna lo contó
   * o si la línea no tiene material.
   */
  stockBase: Prisma.Decimal | null;
  /** Suma de los faltantes de cada base; `null` si la línea no tiene material. */
  faltante: Prisma.Decimal | null;
  /** Faltante × costo vigente en USD; `null` si falta y el material no tiene precio. */
  valorFaltanteUsd: Prisma.Decimal | null;
  /** Hay que pedirlo: falta en alguna base o su saldo queda bajo el mínimo. */
  solicitar: boolean;
  /** Comparación con el stock de cada base que pide el material. */
  porBase: StockBaseRequerimiento[];
}

/** Lo requerido de un material en una base frente a su stock (REQ-067). */
export interface StockBaseRequerimiento {
  baseId: number;
  base: string;
  requerido: Prisma.Decimal;
  /** Stock vigente (último conteo); `null` si la base nunca contó el material. */
  stock: Prisma.Decimal | null;
  fechaConteo: string | null;
  minimo: Prisma.Decimal | null;
  faltante: Prisma.Decimal;
  valorFaltanteUsd: Prisma.Decimal | null;
  bajoMinimo: boolean;
  solicitar: boolean;
}

const aPrisma = (valor: { toString(): string }) => new Prisma.Decimal(valor.toString());

const normalizar = (texto: string) =>
  texto.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();

const ETIQUETA_ORIGEN = (s: ServicioRequerimiento) =>
  s.origen === 'KIT' ? 'Kit de materiales' : `Ficha v${s.versionNumero}`;

@Injectable()
export class RequerimientoMaterialesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly kit: KitMaterialesService,
    private readonly materiales: MaterialesService,
    private readonly tipoCambio: TipoCambioService,
    private readonly pdf: PdfService,
  ) {}

  /**
   * Materiales que piden los servicios aún no ejecutados (REQ-084) con algún día programado en el
   * rango (REQ-057; un servicio de varios días cuenta una vez), agrupados por material o, si la línea no tiene material, por
   * descripción y unidad. Por cada servicio suma:
   * - las líneas de SUMINISTRO de su versión cerrada más reciente (la PRELIMINAR o la última
   *   cerrada), como en REQ-030;
   * - el kit de materiales de su actividad y tanques (REQ-063) que la ficha aún no refleja: los
   *   materiales del kit que no están en esas líneas y que el analista no aceptó ni descartó en
   *   ninguna versión (ver `kitPorSumar`). Así una ficha armada antes del kit, o sin
   *   prevalorización cerrada, igual suma su kit, y nada se cuenta dos veces.
   *
   * Cada material se compara con el stock vigente de cada base que lo pide (REQ-067): faltante,
   * su valor en USD (costo vigente hoy; en soles, con el tipo de cambio de venta vigente) y la
   * marca «Solicitar» (ver `calcularFaltante`).
   */
  async calcular(filtro: ConsultaRequerimiento, usuario: UsuarioSesion) {
    if (filtro.baseId !== undefined) exigirBase(usuario, filtro.baseId);
    const enRango = { fecha: { gte: filtro.desde, lte: filtro.hasta } };
    const encontrados = await this.prisma.servicio.findMany({
      where: {
        ...filtroBase(usuario),
        ...(filtro.baseId !== undefined && { baseId: filtro.baseId }),
        dias: { some: { ...enRango, estado: { in: DIAS_VIGENTES } } },
        anuladoEn: null,
        // REQ-084: un servicio ya ejecutado no pide materiales; lo que no se llegó a pedir sobra.
        estado: { notIn: ['CANCELADO', 'EJECUTADO'] },
        culminadoEn: null,
      },
      select: {
        id: true,
        codigoActa: true,
        actividadId: true,
        instalacionId: true,
        tanqueId: true,
        dias: {
          where: { ...enRango, estado: { in: DIAS_VIGENTES } },
          orderBy: { fecha: 'asc' },
          select: { fecha: true },
        },
        instalacion: { select: { numero: true, razonSocial: true } },
        baseId: true,
        base: { select: { codigo: true } },
        versiones: {
          where: { cerradoEn: { not: null } },
          orderBy: { numero: 'desc' },
          take: 1,
          select: {
            numero: true,
            lineas: {
              where: { seccion: 'SUMINISTRO' },
              orderBy: [{ orden: 'asc' }, { id: 'asc' }],
              select: {
                materialId: true,
                descripcion: true,
                unidad: true,
                cantidad: true,
                material: { select: { codigo: true, descripcion: true, unidad: true } },
              },
            },
          },
        },
      },
    });

    // Por el primer día en el rango (un servicio de varios días puede empezar antes).
    const servicios = encontrados
      .map((s) => ({ ...s, dias: s.dias.map((d) => aDia(d.fecha)) }))
      .sort((a, b) => a.dias[0]!.localeCompare(b.dias[0]!) || a.id - b.id);

    const kits = await this.kit.proponerParaServicios(this.prisma, servicios);
    // Solo cuentan las decisiones de versiones cerradas: lo aceptado en un borrador todavía no está
    // en las líneas que se leen arriba, y el material del kit no debe desaparecer mientras tanto.
    const revisadas = await this.prisma.sugerenciaMaterial.findMany({
      where: {
        aceptada: { not: null },
        version: { servicioId: { in: servicios.map((s) => s.id) }, cerradoEn: { not: null } },
      },
      select: { materialId: true, version: { select: { servicioId: true } } },
    });
    const revisadosPorServicio = new Map<number, Set<number>>();
    for (const r of revisadas) {
      const conjunto = revisadosPorServicio.get(r.version.servicioId) ?? new Set<number>();
      conjunto.add(r.materialId);
      revisadosPorServicio.set(r.version.servicioId, conjunto);
    }

    const grupos = new Map<string, ItemRequerimiento>();
    const sumar = (
      servicio: (typeof servicios)[number],
      material: {
        materialId: number | null;
        codigo: string | null;
        descripcion: string;
        unidad: string | null;
      },
      cantidad: Prisma.Decimal,
      origen: OrigenRequerimiento,
    ) => {
      const clave = material.materialId
        ? `M:${material.materialId}:${normalizar(material.unidad ?? '')}`
        : `D:${normalizar(material.descripcion)}:${normalizar(material.unidad ?? '')}`;
      let item = grupos.get(clave);
      if (!item) {
        item = {
          ...material,
          cantidadTotal: new Prisma.Decimal(0),
          cantidadKit: new Prisma.Decimal(0),
          servicios: [],
          stockBase: null,
          faltante: null,
          valorFaltanteUsd: null,
          solicitar: false,
          porBase: [],
        };
        grupos.set(clave, item);
      }
      item.cantidadTotal = item.cantidadTotal.add(cantidad);
      if (origen === 'KIT') item.cantidadKit = item.cantidadKit.add(cantidad);
      const previo = item.servicios.find(
        (s) => s.servicioId === servicio.id && s.origen === origen,
      );
      if (previo) {
        previo.cantidad = previo.cantidad.add(cantidad);
        return;
      }
      item.servicios.push({
        servicioId: servicio.id,
        codigoActa: servicio.codigoActa,
        instalacion: servicio.instalacion.numero,
        razonSocial: servicio.instalacion.razonSocial,
        baseId: servicio.baseId,
        base: servicio.base.codigo,
        fechaProgramada: servicio.dias[0] ?? null,
        dias: servicio.dias,
        versionNumero: servicio.versiones[0]?.numero ?? null,
        origen,
        cantidad,
      });
    };

    let sinValorizacion = 0;
    for (const servicio of servicios) {
      const version = servicio.versiones[0];
      if (!version) sinValorizacion++;
      const lineas = version?.lineas ?? [];
      for (const linea of lineas) {
        sumar(
          servicio,
          {
            materialId: linea.materialId,
            codigo: linea.material?.codigo ?? null,
            descripcion: linea.material?.descripcion ?? linea.descripcion,
            unidad: linea.unidad ?? linea.material?.unidad ?? null,
          },
          linea.cantidad,
          'FICHA',
        );
      }
      const enFicha = new Set(lineas.flatMap((l) => (l.materialId ? [l.materialId] : [])));
      const delKit = kitPorSumar(
        kits.get(servicio.id) ?? [],
        enFicha,
        revisadosPorServicio.get(servicio.id) ?? new Set(),
      );
      for (const material of delKit) {
        sumar(
          servicio,
          {
            materialId: material.materialId,
            codigo: material.codigo,
            descripcion: material.descripcion,
            unidad: material.unidad,
          },
          material.cantidad,
          'KIT',
        );
      }
    }

    const items = [...grupos.values()].sort(
      (a, b) =>
        a.descripcion.localeCompare(b.descripcion, 'es') ||
        (a.unidad ?? '').localeCompare(b.unidad ?? '', 'es'),
    );
    const stock = await this.compararConStock(items);
    return {
      desde: aDia(filtro.desde),
      hasta: aDia(filtro.hasta),
      baseId: filtro.baseId ?? null,
      totalServicios: servicios.length,
      serviciosSinValorizacion: sinValorizacion,
      ...stock,
      items,
    };
  }

  /**
   * Completa cada material con su stock por base, faltante, valor y «Solicitar» (REQ-067).
   * Devuelve el total del faltante en USD, cuántos materiales faltan sin precio y la fecha y el
   * tipo de cambio usados.
   */
  private async compararConStock(items: ItemRequerimiento[]) {
    const conMaterial = items.filter((i) => i.materialId !== null);
    const materialIds = [...new Set(conMaterial.map((i) => i.materialId!))];
    const baseIds = [...new Set(conMaterial.flatMap((i) => i.servicios.map((s) => s.baseId)))];
    const fecha = hoy();
    const [existencias, precios] = await Promise.all([
      materialIds.length ? leerExistencias(this.prisma, { materialIds, baseIds }) : [],
      this.materiales.preciosVigentes(materialIds, fecha),
    ]);
    const existenciaDe = new Map(existencias.map((e) => [`${e.materialId}|${e.baseId}`, e]));
    let tipoCambio: Prisma.Decimal | null = null;
    if ([...precios.values()].some((p) => p.moneda === 'PEN')) {
      try {
        tipoCambio = (await this.tipoCambio.vigente(fecha)).venta;
      } catch (error) {
        // Sin tipo de cambio registrado, lo que cuesta en soles queda sin valorizar.
        if (!(error instanceof NotFoundException)) throw error;
      }
    }

    let valorTotal = new Prisma.Decimal(0);
    let sinPrecio = 0;
    for (const item of conMaterial) {
      const precio = precios.get(item.materialId!);
      const requeridoPorBase = new Map<number, { base: string; requerido: Prisma.Decimal }>();
      for (const s of item.servicios) {
        const actual = requeridoPorBase.get(s.baseId);
        requeridoPorBase.set(s.baseId, {
          base: s.base,
          requerido: (actual?.requerido ?? new Prisma.Decimal(0)).add(s.cantidad),
        });
      }
      item.porBase = [...requeridoPorBase.entries()]
        .sort((a, b) => a[1].base.localeCompare(b[1].base, 'es'))
        .map(([baseId, { base, requerido }]) => {
          const existencia = existenciaDe.get(`${item.materialId}|${baseId}`);
          const resultado = calcularFaltante({
            requerido: requerido.toString(),
            stock: existencia?.stock?.toString() ?? null,
            minimo: existencia?.minimo?.toString() ?? null,
            costo: precio?.costo.toString() ?? null,
            moneda: precio?.moneda ?? null,
            tipoCambio: tipoCambio?.toString() ?? null,
          });
          return {
            baseId,
            base,
            requerido,
            stock: existencia?.stock ?? null,
            fechaConteo: existencia?.fechaConteo ?? null,
            minimo: existencia?.minimo ?? null,
            faltante: aPrisma(resultado.faltante),
            valorFaltanteUsd: resultado.valorFaltanteUsd && aPrisma(resultado.valorFaltanteUsd),
            bajoMinimo: resultado.bajoMinimo,
            solicitar: resultado.solicitar,
          };
        });
      const contados = item.porBase.filter((b) => b.stock !== null);
      item.stockBase = contados.length
        ? contados.reduce((suma, b) => suma.add(b.stock!), new Prisma.Decimal(0))
        : null;
      item.faltante = item.porBase.reduce((suma, b) => suma.add(b.faltante), new Prisma.Decimal(0));
      item.valorFaltanteUsd = item.porBase.some((b) => b.valorFaltanteUsd === null)
        ? null
        : item.porBase.reduce((suma, b) => suma.add(b.valorFaltanteUsd!), new Prisma.Decimal(0));
      item.solicitar = item.porBase.some((b) => b.solicitar);
      if (item.valorFaltanteUsd) valorTotal = valorTotal.add(item.valorFaltanteUsd);
      else sinPrecio++;
    }
    return {
      fechaCosto: aDia(fecha),
      tipoCambio,
      valorFaltanteUsd: valorTotal,
      materialesSinPrecio: sinPrecio,
    };
  }

  /** Mismo cálculo en un .xlsx: hoja «Resumen» por material y hoja «Detalle» por servicio. */
  /** REQ-084: el mismo requerimiento de la pantalla, en PDF (A4 horizontal). */
  async pdfDocumento(filtro: ConsultaRequerimiento, usuario: UsuarioSesion): Promise<Buffer> {
    const resultado = await this.calcular(filtro, usuario);
    const base =
      filtro.baseId === undefined
        ? null
        : await this.prisma.base.findUnique({
            where: { id: filtro.baseId },
            select: { codigo: true, nombre: true },
          });
    return this.pdf.generar(
      htmlRequerimiento(resultado, base ? `${base.codigo} · ${base.nombre}` : 'Todas las bases'),
      {
        horizontal: true,
        pie: `Requerimiento de materiales · ${resultado.desde} a ${resultado.hasta}`,
      },
    );
  }

  async excel(filtro: ConsultaRequerimiento, usuario: UsuarioSesion): Promise<Buffer> {
    const resultado = await this.calcular(filtro, usuario);
    const libro = new ExcelJS.Workbook();
    const numero = (valor: Prisma.Decimal) => Number(valor.toFixed(4));
    const opcional = (valor: Prisma.Decimal | null) => (valor === null ? '' : numero(valor));

    const resumen = libro.addWorksheet('Resumen');
    resumen.addRow([
      `Requerimiento de materiales del ${resultado.desde} al ${resultado.hasta}`,
    ]).font = { bold: true, size: 13 };
    resumen.addRow([
      `Servicios en el rango: ${resultado.totalServicios}` +
        (resultado.serviciosSinValorizacion
          ? ` (${resultado.serviciosSinValorizacion} sin valorización cerrada: solo su kit)`
          : ''),
    ]);
    resumen.addRow([
      `Faltante valorizado: USD ${resultado.valorFaltanteUsd.toFixed(2)} (costo vigente al ${resultado.fechaCosto}` +
        (resultado.materialesSinPrecio
          ? `; ${resultado.materialesSinPrecio} material(es) sin precio no se valorizan)`
          : ')'),
    ]);
    resumen.addRow([
      'Código',
      'Material',
      'Unidad',
      'Cantidad total',
      'Servicios (código de acta · instalación)',
      'Del kit',
      'Stock base',
      'Faltante',
      'Valor faltante (USD)',
      'Solicitar',
    ]).font = { bold: true };
    for (const item of resultado.items) {
      resumen.addRow([
        item.codigo ?? '',
        item.descripcion,
        item.unidad ?? '',
        numero(item.cantidadTotal),
        [...new Set(item.servicios.map((s) => `${s.codigoActa} · ${s.razonSocial}`))].join(', '),
        numero(item.cantidadKit),
        opcional(item.stockBase),
        opcional(item.faltante),
        opcional(item.valorFaltanteUsd),
        item.materialId === null ? '' : item.solicitar ? 'Sí' : 'No',
      ]);
    }
    for (const columna of [4, 6, 7, 8]) resumen.getColumn(columna).numFmt = '#,##0.####';
    resumen.getColumn(9).numFmt = '#,##0.00';
    [16, 50, 10, 16, 80, 12, 12, 12, 16, 10].forEach(
      (ancho, i) => (resumen.getColumn(i + 1).width = ancho),
    );
    resumen.views = [{ state: 'frozen', ySplit: 4 }];

    const detalle = libro.addWorksheet('Detalle');
    detalle.addRow([
      'Código',
      'Material',
      'Unidad',
      'Código de acta',
      'N.° instalación',
      'Instalación',
      'Base',
      'Días programados',
      'Versión',
      'Cantidad',
      'Origen',
    ]).font = { bold: true };
    for (const item of resultado.items) {
      for (const s of item.servicios) {
        detalle.addRow([
          item.codigo ?? '',
          item.descripcion,
          item.unidad ?? '',
          s.codigoActa,
          s.instalacion,
          s.razonSocial,
          s.base,
          s.dias.join(', '),
          s.versionNumero ?? '',
          numero(s.cantidad),
          ETIQUETA_ORIGEN(s),
        ]);
      }
    }
    detalle.getColumn(10).numFmt = '#,##0.####';
    [16, 50, 10, 30, 14, 40, 8, 16, 9, 12, 18].forEach(
      (ancho, i) => (detalle.getColumn(i + 1).width = ancho),
    );
    detalle.views = [{ state: 'frozen', ySplit: 1 }];

    // REQ-067: lo requerido frente al stock de cada base.
    const stock = libro.addWorksheet('Stock por base');
    stock.addRow([
      'Código',
      'Material',
      'Unidad',
      'Base',
      'Requerido',
      'Stock',
      'Fecha de conteo',
      'Stock mínimo',
      'Faltante',
      'Valor faltante (USD)',
      'Solicitar',
    ]).font = { bold: true };
    for (const item of resultado.items) {
      for (const b of item.porBase) {
        stock.addRow([
          item.codigo ?? '',
          item.descripcion,
          item.unidad ?? '',
          b.base,
          numero(b.requerido),
          opcional(b.stock),
          b.fechaConteo ?? 'Sin conteo',
          opcional(b.minimo),
          numero(b.faltante),
          opcional(b.valorFaltanteUsd),
          b.solicitar ? 'Sí' : 'No',
        ]);
      }
    }
    for (const columna of [5, 6, 8, 9]) stock.getColumn(columna).numFmt = '#,##0.####';
    stock.getColumn(10).numFmt = '#,##0.00';
    [16, 50, 10, 8, 12, 12, 14, 12, 12, 16, 10].forEach(
      (ancho, i) => (stock.getColumn(i + 1).width = ancho),
    );
    stock.views = [{ state: 'frozen', ySplit: 1 }];

    return Buffer.from((await libro.xlsx.writeBuffer()) as unknown as ArrayBuffer);
  }
}
