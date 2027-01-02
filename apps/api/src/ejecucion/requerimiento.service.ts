import { Injectable, NotFoundException } from '@nestjs/common';
import {
  calcularFaltante,
  costoEnUsd,
  detalleMaterial,
  ETIQUETA_MATERIAL,
  pedidoSugerido,
} from '@citec/shared';
import ExcelJS from 'exceljs';
import { esGlobal, filtroBase, UsuarioSesion } from '../comun/sesion.js';
import { Prisma } from '../generated/prisma/client.js';
import { MaterialesService } from '../materiales/materiales.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { DIAS_VIGENTES } from '../programacion/resumen.js';
import { leerExistencias } from '../stock/stock.service.js';
import { aDia, hoy } from '../tarifario/utiles.js';
import { TipoCambioService } from '../tipo-cambio/tipo-cambio.module.js';
import { PdfService } from '../documentos/pdf.service.js';
import {
  htmlRequerimiento,
  textoContratacion,
} from '../documentos/plantillas/requerimiento.html.js';
import {
  DemandaMaterialesService,
  type ItemRequerimiento,
  type ServicioRequerimiento,
} from './demanda-materiales.service.js';
import { ConsultaRequerimiento } from './esquemas.js';

const aPrisma = (valor: { toString(): string }) => new Prisma.Decimal(valor.toString());

const etiquetaFicha = (s: { versionNumero: number | null; borrador: boolean }) =>
  `Ficha v${s.versionNumero}${s.borrador ? ' (borrador)' : ''}`;

const ETIQUETA_ORIGEN = (s: ServicioRequerimiento) =>
  s.origen === 'KIT' ? 'Kit de materiales' : etiquetaFicha(s);

@Injectable()
export class RequerimientoMaterialesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly demanda: DemandaMaterialesService,
    private readonly materiales: MaterialesService,
    private readonly tipoCambio: TipoCambioService,
    private readonly pdf: PdfService,
  ) {}

  /**
   * Materiales que piden los servicios aún no ejecutados (REQ-084) con algún día programado en el
   * rango (REQ-057; un servicio de varios días cuenta una vez), agrupados por material o, si la línea no tiene material, por
   * descripción y unidad. Por cada servicio suma:
   * - las líneas de SUMINISTRO de su última versión, aunque siga en borrador (REQ-141);
   * - el kit de materiales de su actividad y tanques (REQ-063) que la ficha aún no refleja: los
   *   materiales del kit que no están en esas líneas y que el analista no aceptó ni descartó en
   *   ninguna versión (ver `kitPorSumar`). Así una ficha armada antes del kit, o un
   *   servicio sin prevalorización, igual suma su kit, y nada se cuenta dos veces.
   *
   * REQ-141: suma también los servicios con ficha que aún no tienen fecha, y lista aparte las
   * actividades y facilidades de las fichas (B.2 y B.3). La mano de obra no se pide aquí.
   *
   * Cada material se compara con el stock vigente de cada base que lo pide (REQ-067): faltante,
   * su valor en USD (costo vigente hoy; en soles, con el tipo de cambio de venta vigente) y la
   * marca «Solicitar» (ver `calcularFaltante`).
   */
  async calcular(filtro: ConsultaRequerimiento, usuario: UsuarioSesion, sinProgramar = true) {
    const [{ servicios, sinValorizacion, items: demandados, actividades }, fueraDeRango] =
      await Promise.all([
        this.demanda.calcular({ ...filtro, sinProgramar }, usuario),
        this.fueraDeRango(filtro, usuario),
      ]);
    // REQ-116: lo que el almacén ya entregó no se vuelve a pedir.
    const items = demandados
      .map((item) => ({
        ...item,
        servicios: item.servicios.filter((s) => !(s.cantidad.isZero() && s.entregado.gt(0))),
      }))
      .filter((item) => item.servicios.length > 0);
    const stock = await this.compararConStock(items);
    return {
      desde: aDia(filtro.desde),
      hasta: aDia(filtro.hasta),
      baseId: filtro.baseId ?? null,
      totalServicios: servicios.length,
      serviciosSinValorizacion: sinValorizacion,
      serviciosSinProgramar: servicios.filter((s) => s.dias.length === 0).length,
      fueraDeRango,
      ...stock,
      items,
      actividades,
    };
  }

  /**
   * Servicios con prevalorización, por ejecutar, programados solo fuera del rango (REQ-141): la
   * pantalla avisa que existen para que nada quede sin pedir. `null` si no hay ninguno.
   */
  private async fueraDeRango(filtro: ConsultaRequerimiento, usuario: UsuarioSesion) {
    const vigentes = { estado: { in: DIAS_VIGENTES } };
    const dias = await this.prisma.servicioDia.groupBy({
      by: ['servicioId'],
      where: {
        ...vigentes,
        servicio: {
          ...filtroBase(usuario),
          ...(filtro.baseId !== undefined && { baseId: filtro.baseId }),
          anuladoEn: null,
          culminadoEn: null,
          estado: { notIn: ['CANCELADO', 'EJECUTADO'] },
          versiones: { some: {} },
          dias: { none: { ...vigentes, fecha: { gte: filtro.desde, lte: filtro.hasta } } },
        },
      },
      _min: { fecha: true },
      _max: { fecha: true },
    });
    if (dias.length === 0) return null;
    const fechas = dias.flatMap((d) => [d._min.fecha!, d._max.fecha!]).map(aDia);
    fechas.sort();
    return { cantidad: dias.length, desde: fechas[0]!, hasta: fechas.at(-1)! };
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
    const tipoCambio = await this.ventaVigente(precios.values());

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

  /**
   * Pedido sugerido (REQ-116): por material y base, lo que falta para atender los servicios del
   * rango y dejar el stock en su mínimo. Incluye los que están bajo el mínimo aunque ningún
   * servicio los pida. Las líneas escritas a mano no tienen stock: van aparte, en `porVerificar`.
   */
  async pedido(filtro: ConsultaRequerimiento, usuario: UsuarioSesion) {
    const { items, tipoCambio, fechaCosto } = await this.calcular(filtro, usuario, false);
    const baseIds =
      filtro.baseId !== undefined
        ? [filtro.baseId]
        : esGlobal(usuario)
          ? undefined
          : usuario.baseIds;
    const existencias = await leerExistencias(this.prisma, { baseIds });
    interface Linea {
      materialId: number;
      codigo: string | null;
      descripcion: string;
      unidad: string | null;
      baseId: number;
      base: string;
      requerido: Prisma.Decimal;
      stock: Prisma.Decimal | null;
      minimo: Prisma.Decimal | null;
    }
    const lineas = new Map<string, Linea>();
    for (const e of existencias) {
      if (!e.material.activo) continue;
      lineas.set(`${e.materialId}|${e.baseId}`, {
        materialId: e.materialId,
        codigo: e.material.codigo,
        descripcion: e.material.descripcion,
        unidad: e.material.unidad,
        baseId: e.baseId,
        base: e.base.codigo,
        requerido: new Prisma.Decimal(0),
        stock: e.stock,
        minimo: e.minimo,
      });
    }
    for (const item of items) {
      if (item.materialId === null) continue;
      for (const b of item.porBase) {
        const clave = `${item.materialId}|${b.baseId}`;
        const linea = lineas.get(clave) ?? {
          materialId: item.materialId,
          codigo: item.codigo,
          descripcion: item.descripcion,
          unidad: item.unidad,
          baseId: b.baseId,
          base: b.base,
          requerido: new Prisma.Decimal(0),
          stock: b.stock,
          minimo: b.minimo,
        };
        linea.requerido = linea.requerido.add(b.requerido);
        lineas.set(clave, linea);
      }
    }
    const aPedir = [...lineas.values()].flatMap((linea) => {
      const pedir = pedidoSugerido({
        requerido: linea.requerido.toString(),
        stock: linea.stock?.toString() ?? null,
        minimo: linea.minimo?.toString() ?? null,
      });
      return pedir.isZero() ? [] : [{ ...linea, pedir: aPrisma(pedir) }];
    });
    const precios = await this.materiales.preciosVigentes(
      [...new Set(aPedir.map((l) => l.materialId))],
      hoy(),
    );
    const cambio = tipoCambio ?? (await this.ventaVigente(precios.values()));
    const pedido = aPedir
      .map((linea) => {
        const precio = precios.get(linea.materialId);
        const unitario = costoEnUsd(
          precio?.costo.toString() ?? null,
          precio?.moneda ?? null,
          cambio?.toString() ?? null,
        );
        return {
          ...linea,
          valorUsd: unitario && aPrisma(unitario.times(linea.pedir.toString()).toDecimalPlaces(2)),
        };
      })
      .sort(
        (a, b) => a.descripcion.localeCompare(b.descripcion, 'es') || a.base.localeCompare(b.base),
      );
    return {
      desde: aDia(filtro.desde),
      hasta: aDia(filtro.hasta),
      fechaCosto,
      lineas: pedido,
      valorUsd: pedido.reduce((suma, l) => suma.add(l.valorUsd ?? 0), new Prisma.Decimal(0)),
      sinPrecio: pedido.filter((l) => l.valorUsd === null).length,
      porVerificar: items.filter((i) => i.materialId === null).map((i) => i.descripcion),
    };
  }

  /** Tipo de cambio de venta de hoy si algún precio está en soles; `null` si no hace falta o no hay. */
  private async ventaVigente(
    precios: Iterable<{ moneda: 'USD' | 'PEN' }>,
  ): Promise<Prisma.Decimal | null> {
    if (![...precios].some((p) => p.moneda === 'PEN')) return null;
    try {
      return (await this.tipoCambio.vigente(hoy())).venta;
    } catch (error) {
      // Sin tipo de cambio registrado, lo que cuesta en soles queda sin valorizar.
      if (!(error instanceof NotFoundException)) throw error;
      return null;
    }
  }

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

  /**
   * Mismo cálculo en un .xlsx: «Resumen» por material, «Detalle» por servicio, a quién le alcanza el
   * stock (REQ-113) y el stock por base.
   */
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
      `Servicios por atender: ${resultado.totalServicios}` +
        (resultado.serviciosSinProgramar
          ? `, ${resultado.serviciosSinProgramar} sin fecha programada`
          : '') +
        (resultado.serviciosSinValorizacion
          ? ` (${resultado.serviciosSinValorizacion} sin prevalorización: solo su kit)`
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
          s.dias.join(', ') || 'Sin fecha',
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

    // REQ-141: lo que se escribió como actividad o facilidad, por servicio.
    const hojaActividades = libro.addWorksheet('Actividades');
    hojaActividades.addRow([
      'Bloque',
      'Actividad o facilidad',
      'Se contrata',
      'Descripción adicional',
      'Unidad',
      'Cantidad',
      'Código de acta',
      'N.° instalación',
      'Instalación',
      'Base',
      'Días programados',
      'Origen',
    ]).font = { bold: true };
    for (const actividad of resultado.actividades) {
      for (const s of actividad.servicios) {
        hojaActividades.addRow([
          actividad.bloque,
          actividad.descripcion,
          textoContratacion(actividad.tipoContratacion, s.gruaContratada),
          s.detalle ?? '',
          actividad.unidad ?? '',
          numero(s.cantidad),
          s.codigoActa,
          s.instalacion,
          s.razonSocial,
          s.base,
          s.dias.join(', ') || 'Sin fecha',
          etiquetaFicha(s),
        ]);
      }
    }
    hojaActividades.getColumn(6).numFmt = '#,##0.####';
    [30, 60, 30, 40, 10, 12, 30, 14, 40, 8, 16, 18].forEach(
      (ancho, i) => (hojaActividades.getColumn(i + 1).width = ancho),
    );
    hojaActividades.views = [{ state: 'frozen', ySplit: 1 }];

    // REQ-113: a qué servicios les alcanza el stock, repartido en el orden de la programación.
    const demanda = await this.demanda.calcular({ ...filtro, sinProgramar: true }, usuario);
    const materiales = new Map(
      (await this.demanda.repartir(demanda)).map((m) => [m.servicioId, m] as const),
    );
    const porServicio = libro.addWorksheet('Material por servicio');
    porServicio.addRow([
      'Código de acta',
      'Instalación',
      'Primer día',
      'Material',
      'Detalle',
    ]).font = { bold: true };
    for (const s of demanda.servicios) {
      const material = materiales.get(s.id)!;
      porServicio.addRow([
        s.codigoActa,
        s.razonSocial,
        s.dias[0] ?? 'Sin fecha',
        ETIQUETA_MATERIAL[material.estado],
        detalleMaterial(material),
      ]);
    }
    [30, 40, 12, 18, 80].forEach((ancho, i) => (porServicio.getColumn(i + 1).width = ancho));
    porServicio.views = [{ state: 'frozen', ySplit: 1 }];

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

    // REQ-116: qué pedir para atender el rango y reponer el mínimo.
    const pedido = await this.pedido(filtro, usuario);
    const hojaPedido = libro.addWorksheet('Pedido sugerido');
    hojaPedido.addRow([
      'Código',
      'Material',
      'Unidad',
      'Base',
      'Requerido',
      'Stock',
      'Stock mínimo',
      'Pedir',
      'Valor (USD)',
    ]).font = { bold: true };
    for (const l of pedido.lineas) {
      hojaPedido.addRow([
        l.codigo ?? '',
        l.descripcion,
        l.unidad ?? '',
        l.base,
        numero(l.requerido),
        opcional(l.stock),
        opcional(l.minimo),
        numero(l.pedir),
        opcional(l.valorUsd),
      ]);
    }
    for (const columna of [5, 6, 7, 8]) hojaPedido.getColumn(columna).numFmt = '#,##0.####';
    hojaPedido.getColumn(9).numFmt = '#,##0.00';
    [16, 50, 10, 8, 12, 12, 14, 12, 14].forEach(
      (ancho, i) => (hojaPedido.getColumn(i + 1).width = ancho),
    );
    hojaPedido.views = [{ state: 'frozen', ySplit: 1 }];

    return Buffer.from((await libro.xlsx.writeBuffer()) as unknown as ArrayBuffer);
  }
}
