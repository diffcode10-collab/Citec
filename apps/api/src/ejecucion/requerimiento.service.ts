import { Injectable } from '@nestjs/common';
import ExcelJS from 'exceljs';
import { exigirBase, filtroBase, UsuarioSesion } from '../comun/sesion.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { DIAS_VIGENTES } from '../programacion/resumen.js';
import { aDia } from '../tarifario/utiles.js';
import { ConsultaRequerimiento } from './esquemas.js';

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
  versionNumero: number;
  cantidad: Prisma.Decimal;
}

export interface ItemRequerimiento {
  materialId: number | null;
  codigo: string | null;
  descripcion: string;
  unidad: string | null;
  cantidadTotal: Prisma.Decimal;
  servicios: ServicioRequerimiento[];
}

const normalizar = (texto: string) =>
  texto.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();

@Injectable()
export class RequerimientoMaterialesService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Suma las líneas de SUMINISTRO de la versión cerrada más reciente (la PRELIMINAR o la
   * última cerrada) de los servicios con algún día programado en el rango (REQ-057; un
   * servicio de varios días cuenta una vez), agrupadas por material o, si la línea no tiene
   * material, por descripción y unidad.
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
    const grupos = new Map<string, ItemRequerimiento>();
    let sinValorizacion = 0;
    for (const servicio of servicios) {
      const version = servicio.versiones[0];
      if (!version) {
        sinValorizacion++;
        continue;
      }
      for (const linea of version.lineas) {
        const unidad = linea.unidad ?? linea.material?.unidad ?? null;
        const clave = linea.materialId
          ? `M:${linea.materialId}:${normalizar(unidad ?? '')}`
          : `D:${normalizar(linea.descripcion)}:${normalizar(unidad ?? '')}`;
        let item = grupos.get(clave);
        if (!item) {
          item = {
            materialId: linea.materialId,
            codigo: linea.material?.codigo ?? null,
            descripcion: linea.material?.descripcion ?? linea.descripcion,
            unidad,
            cantidadTotal: new Prisma.Decimal(0),
            servicios: [],
          };
          grupos.set(clave, item);
        }
        item.cantidadTotal = item.cantidadTotal.add(linea.cantidad);
        const previo = item.servicios.find((s) => s.servicioId === servicio.id);
        if (previo) {
          previo.cantidad = previo.cantidad.add(linea.cantidad);
        } else {
          item.servicios.push({
            servicioId: servicio.id,
            codigoActa: servicio.codigoActa,
            instalacion: servicio.instalacion.numero,
            razonSocial: servicio.instalacion.razonSocial,
            base: servicio.base.codigo,
            fechaProgramada: servicio.dias[0] ?? null,
            dias: servicio.dias,
            versionNumero: version.numero,
            cantidad: linea.cantidad,
          });
        }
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
          ? ` (${resultado.serviciosSinValorizacion} sin valorización cerrada)`
          : ''),
    ]);
    resumen.addRow([]);
    resumen.addRow([
      'Código',
      'Material',
      'Unidad',
      'Cantidad total',
      'Servicios (código de acta · instalación)',
    ]).font = { bold: true };
    for (const item of resultado.items) {
      resumen.addRow([
        item.codigo ?? '',
        item.descripcion,
        item.unidad ?? '',
        numero(item.cantidadTotal),
        item.servicios.map((s) => `${s.codigoActa} · ${s.razonSocial}`).join(', '),
      ]);
    }
    resumen.getColumn(4).numFmt = '#,##0.####';
    [16, 50, 10, 16, 80].forEach((ancho, i) => (resumen.getColumn(i + 1).width = ancho));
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
          s.versionNumero,
          numero(s.cantidad),
        ]);
      }
    }
    detalle.getColumn(10).numFmt = '#,##0.####';
    [16, 50, 10, 30, 14, 40, 8, 16, 9, 12].forEach(
      (ancho, i) => (detalle.getColumn(i + 1).width = ancho),
    );
    detalle.views = [{ state: 'frozen', ySplit: 1 }];

    return Buffer.from((await libro.xlsx.writeBuffer()) as unknown as ArrayBuffer);
  }
}
