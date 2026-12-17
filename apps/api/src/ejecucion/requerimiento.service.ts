import { Injectable } from '@nestjs/common';
import { kitPorSumar } from '@citec/shared';
import ExcelJS from 'exceljs';
import { KitMaterialesService } from '../actividades/kit-materiales.service.js';
import { exigirBase, filtroBase, UsuarioSesion } from '../comun/sesion.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { DIAS_VIGENTES } from '../programacion/resumen.js';
import { aDia } from '../tarifario/utiles.js';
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
}

const normalizar = (texto: string) =>
  texto.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();

const ETIQUETA_ORIGEN = (s: ServicioRequerimiento) =>
  s.origen === 'KIT' ? 'Kit de materiales' : `Ficha v${s.versionNumero}`;

@Injectable()
export class RequerimientoMaterialesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly kit: KitMaterialesService,
  ) {}

  /**
   * Materiales que piden los servicios con algún día programado en el rango (REQ-057; un servicio
   * de varios días cuenta una vez), agrupados por material o, si la línea no tiene material, por
   * descripción y unidad. Por cada servicio suma:
   * - las líneas de SUMINISTRO de su versión cerrada más reciente (la PRELIMINAR o la última
   *   cerrada), como en REQ-030;
   * - el kit de materiales de su actividad y tanques (REQ-063) que la ficha aún no refleja: los
   *   materiales del kit que no están en esas líneas y que el analista no aceptó ni descartó en
   *   ninguna versión (ver `kitPorSumar`). Así una ficha armada antes del kit, o sin
   *   prevalorización cerrada, igual suma su kit, y nada se cuenta dos veces.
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
        estado: { not: 'CANCELADO' },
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
    const revisadas = await this.prisma.sugerenciaMaterial.findMany({
      where: {
        aceptada: { not: null },
        version: { servicioId: { in: servicios.map((s) => s.id) } },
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
    return {
      desde: aDia(filtro.desde),
      hasta: aDia(filtro.hasta),
      baseId: filtro.baseId ?? null,
      totalServicios: servicios.length,
      serviciosSinValorizacion: sinValorizacion,
      items,
    };
  }

  /** Mismo cálculo en un .xlsx: hoja «Resumen» por material y hoja «Detalle» por servicio. */
  async excel(filtro: ConsultaRequerimiento, usuario: UsuarioSesion): Promise<Buffer> {
    const resultado = await this.calcular(filtro, usuario);
    const libro = new ExcelJS.Workbook();
    const numero = (valor: Prisma.Decimal) => Number(valor.toFixed(4));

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
    resumen.addRow([]);
    resumen.addRow([
      'Código',
      'Material',
      'Unidad',
      'Cantidad total',
      'Servicios (código de acta · instalación)',
      'Del kit',
    ]).font = { bold: true };
    for (const item of resultado.items) {
      resumen.addRow([
        item.codigo ?? '',
        item.descripcion,
        item.unidad ?? '',
        numero(item.cantidadTotal),
        [...new Set(item.servicios.map((s) => `${s.codigoActa} · ${s.razonSocial}`))].join(', '),
        numero(item.cantidadKit),
      ]);
    }
    resumen.getColumn(4).numFmt = '#,##0.####';
    resumen.getColumn(6).numFmt = '#,##0.####';
    [16, 50, 10, 16, 80, 12].forEach((ancho, i) => (resumen.getColumn(i + 1).width = ancho));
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

    return Buffer.from((await libro.xlsx.writeBuffer()) as unknown as ArrayBuffer);
  }
}
