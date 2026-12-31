import { plazoCierre } from '@citec/shared';
import { Prisma } from '../generated/prisma/client.js';
import { ParametrosService } from '../parametros/parametros.module.js';
import { PrismaService } from '../prisma/prisma.service.js';

/** Servicios que ya se ejecutaron: los que entran al módulo. */
export const EJECUTADOS = {
  anuladoEn: null,
  estado: { not: 'CANCELADO' },
  OR: [{ estado: 'EJECUTADO' }, { culminadoEn: { not: null } }],
} as const satisfies Prisma.ServicioWhereInput;

/**
 * Servicios que la cuadrilla todavía trabaja y ya mandan fotos desde la app (REQ-158): entran para
 * que el analista vea el avance. El PDF definitivo sigue esperando la valorización FINAL.
 */
export const EN_EJECUCION_CON_FOTOS = {
  anuladoEn: null,
  culminadoEn: null,
  estado: { notIn: ['CANCELADO', 'EJECUTADO'] },
  expedienteActa: {
    adjuntos: {
      some: { clase: 'FOTO', retiradoEn: null, operacionCampoId: { not: null } },
    },
  },
} as const satisfies Prisma.ServicioWhereInput;

/** Sin PDF definitivo del expediente ni fecha de envío a Solgas. */
export const SIN_ACTA_DEFINITIVA = {
  AND: [
    { OR: [{ expedienteActa: null }, { expedienteActa: { versiones: { none: {} } } }] },
    { OR: [{ controlSolgas: null }, { controlSolgas: { fechaEnvio: null } }] },
  ],
} as const satisfies Prisma.ServicioWhereInput;

/** Plazo del cierre documentario y días en que avisa (REQ-119). */
export async function ajustesCierre(parametros: ParametrosService) {
  const [plazo, umbrales] = await Promise.all([
    parametros.numero('DIAS_CIERRE_DOCUMENTARIO'),
    parametros.listaNumeros('DIAS_AVISO_CIERRE'),
  ]);
  return { plazoDias: plazo.toNumber(), umbrales };
}

/** Servicios con el cierre documentario por vencer o vencido, del más urgente al menos urgente. */
export async function leerCierresPendientes(
  prisma: PrismaService,
  where: Prisma.ServicioWhereInput,
  hoy: string,
  ajustes: Awaited<ReturnType<typeof ajustesCierre>>,
) {
  const servicios = await prisma.servicio.findMany({
    where: { AND: [EJECUTADOS, SIN_ACTA_DEFINITIVA, { culminadoEn: { not: null } }, where] },
    select: {
      id: true,
      codigoActa: true,
      baseId: true,
      culminadoEn: true,
      base: { select: { codigo: true, nombre: true } },
      instalacion: { select: { numero: true } },
    },
  });
  return servicios
    .flatMap((servicio) => {
      const cierre = plazoCierre(
        { culminadoEn: servicio.culminadoEn, completo: false },
        { ...ajustes, hoy },
      );
      return cierre && cierre.nivel !== 'NORMAL' ? [{ ...servicio, cierre }] : [];
    })
    .sort((a, b) => a.cierre.dias - b.cierre.dias);
}
