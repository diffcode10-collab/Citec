import { type TipoVencimientoInstalacion, semaforoFechaLimite } from '@citec/shared';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

/** Vencimientos que siguen en juego: ni realizados ni anulados. */
export const VENCIMIENTO_VIGENTE = {
  realizadoEn: null,
  anuladoEn: null,
} as const satisfies Prisma.VencimientoInstalacionWhereInput;

/**
 * Preventivos, recertificaciones e inspecciones vencidos o por vencer de las instalaciones activas
 * (REQ-121), del más urgente al menos urgente. Lo usan el inicio y el aviso por correo.
 */
export async function leerVencimientosInstalacion(
  prisma: PrismaService,
  where: Prisma.InstalacionWhereInput,
  hoy: string,
  umbrales: number[],
) {
  const vencimientos = await prisma.vencimientoInstalacion.findMany({
    where: {
      ...VENCIMIENTO_VIGENTE,
      OR: [{ tanqueId: null }, { tanque: { activo: true } }],
      instalacion: { AND: [where, { activo: true }] },
    },
    orderBy: [{ vence: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      tipo: true,
      vence: true,
      tanque: { select: { serie: true } },
      instalacion: {
        select: {
          id: true,
          numero: true,
          razonSocial: true,
          baseId: true,
          base: { select: { codigo: true, nombre: true } },
        },
      },
    },
  });
  return vencimientos.flatMap((v) => {
    const semaforo = semaforoFechaLimite(v.vence, hoy, umbrales);
    if (semaforo.nivel === 'NORMAL') return [];
    return [
      {
        ...v,
        tipo: v.tipo as TipoVencimientoInstalacion,
        vence: v.vence.toISOString().slice(0, 10),
        nivel: semaforo.nivel,
        dias: semaforo.dias,
      },
    ];
  });
}
