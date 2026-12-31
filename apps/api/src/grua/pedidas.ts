import { lineaPideGrua } from '@citec/shared';
import { Prisma } from '../generated/prisma/client.js';
import type { PrismaService } from '../prisma/prisma.service.js';

/** Grúa que pide la última ficha de un servicio (REQ-147). */
export interface GruaPedida {
  servicioId: number;
  codigoActa: string;
  baseId: number;
  base: { codigo: string; nombre: string };
  instalacion: { numero: string; razonSocial: string };
  fechaProgramada: Date | null;
  /** Lo escrito en la ficha: «TR-001 · Servicio de grúa…». */
  descripciones: string[];
  detalle: string | null;
  versionNumero: number;
  contratadaEn: Date | null;
}

/**
 * Servicios por ejecutar cuya última versión de la valorización pide grúa. Se lee de la ficha y no
 * de una marca aparte: si el analista quita la línea, deja de estar pedida.
 */
export async function leerGruasPedidas(
  prisma: PrismaService,
  where: Prisma.ServicioWhereInput,
): Promise<GruaPedida[]> {
  const servicios = await prisma.servicio.findMany({
    where: {
      AND: [
        where,
        {
          anuladoEn: null,
          culminadoEn: null,
          estado: { notIn: ['EJECUTADO', 'CANCELADO'] },
          versiones: {
            some: {
              lineas: {
                some: {
                  OR: [
                    { seccion: 'GRUA' },
                    { tipoContratacion: 'GRUA' },
                    { descripcion: { contains: 'grúa', mode: 'insensitive' } },
                    { descripcion: { contains: 'grua', mode: 'insensitive' } },
                  ],
                },
              },
            },
          },
        },
      ],
    },
    select: {
      id: true,
      codigoActa: true,
      baseId: true,
      base: { select: { codigo: true, nombre: true } },
      instalacion: { select: { numero: true, razonSocial: true } },
      fechaProgramada: true,
      grua: { select: { contratadaEn: true } },
      versiones: {
        orderBy: { numero: 'desc' },
        take: 1,
        select: {
          numero: true,
          lineas: {
            orderBy: [{ orden: 'asc' }, { id: 'asc' }],
            select: {
              seccion: true,
              tipoContratacion: true,
              descripcion: true,
              detalle: true,
              realizada: true,
            },
          },
        },
      },
    },
    orderBy: [{ fechaProgramada: { sort: 'asc', nulls: 'last' } }, { id: 'asc' }],
  });
  return servicios.flatMap(({ id, grua, versiones, ...servicio }) => {
    const lineas = (versiones[0]?.lineas ?? []).filter(lineaPideGrua);
    if (lineas.length === 0) return [];
    return [
      {
        ...servicio,
        servicioId: id,
        descripciones: lineas.map((l) => l.descripcion),
        detalle:
          lineas
            .map((l) => l.detalle)
            .filter(Boolean)
            .join(' · ') || null,
        versionNumero: versiones[0]!.numero,
        contratadaEn: grua?.contratadaEn ?? null,
      },
    ];
  });
}
