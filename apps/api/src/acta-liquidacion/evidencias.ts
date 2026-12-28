import {
  casillerosDePlantilla,
  claveCasillero,
  faltaEnCasillero,
  type ItemDePlantilla,
  type ModoItemInforme,
} from '@citec/shared';
import type { Prisma } from '../generated/prisma/client.js';
import type { PrismaService, Tx } from '../prisma/prisma.service.js';

/** Plantilla de informe de la actividad, con los ítems vigentes. */
export const seleccionPlantilla = {
  activo: true,
  items: {
    where: { retiradoEn: null },
    orderBy: [{ orden: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      descripcion: true,
      modo: true,
      fotosMinimas: true,
      porTanque: true,
      obligatorio: true,
    },
  },
} as const satisfies Prisma.PlantillaInformeSelect;

/** Lo que el servidor ya recibió en cada casillero de la plantilla. */
export const seleccionRecibido = {
  grupos: {
    where: { plantillaItemId: { not: null } },
    orderBy: { id: 'asc' },
    select: {
      plantillaItemId: true,
      tanqueId: true,
      verificado: true,
      retiradoEn: true,
      fotos: { where: { retiradoEn: null, clase: 'FOTO' }, select: { titulo: true } },
    },
  },
} as const satisfies Prisma.ExpedienteActaSelect;

export interface ServicioConEvidencias {
  tanqueId: number | null;
  actividad: {
    plantillaInforme: Prisma.PlantillaInformeGetPayload<{
      select: typeof seleccionPlantilla;
    }> | null;
  };
  expedienteActa: Prisma.ExpedienteActaGetPayload<{ select: typeof seleccionRecibido }> | null;
  /** Tanques activos de la instalación. */
  instalacion: { tanques: { id: number }[] };
}

/**
 * Lista de fotos que la plantilla de informe pide para el servicio (REQ-103), con lo que el
 * servidor ya recibió en cada casillero. Los que la oficina retiró del informe no salen. Sin
 * plantilla activa, la lista va vacía.
 */
export function casillerosConRecibido(servicio: ServicioConEvidencias) {
  const plantilla = servicio.actividad.plantillaInforme;
  if (!plantilla?.activo) return [];
  const tanques = servicio.instalacion.tanques.map((t) => t.id);
  const items: ItemDePlantilla[] = plantilla.items.map((i) => ({
    ...i,
    modo: i.modo as ModoItemInforme,
  }));
  const grupos = new Map(
    (servicio.expedienteActa?.grupos ?? []).map((g) => [
      claveCasillero(g.plantillaItemId!, g.tanqueId),
      g,
    ]),
  );
  return casillerosDePlantilla(items, servicio.tanqueId ? [servicio.tanqueId] : tanques).flatMap(
    (casillero) => {
      const clave = claveCasillero(casillero.plantillaItemId, casillero.tanqueId);
      const grupo = grupos.get(clave);
      if (grupo?.retiradoEn) return [];
      const fotos = grupo?.fotos ?? [];
      return [
        {
          clave,
          ...casillero,
          fotos: fotos.length,
          antes: fotos.filter((f) => f.titulo === 'Antes').length,
          despues: fotos.filter((f) => f.titulo === 'Después').length,
          verificado: grupo?.verificado ?? false,
        },
      ];
    },
  );
}

export interface EvidenciaPendiente {
  descripcion: string;
  /** «falta 1 foto», «falta verificar el video»… */
  falta: string;
}

/** Evidencias obligatorias que al servicio le faltan para culminar (REQ-125). */
export async function evidenciasPendientes(
  db: PrismaService | Tx,
  servicioId: number,
): Promise<EvidenciaPendiente[]> {
  const servicio = await db.servicio.findUniqueOrThrow({
    where: { id: servicioId },
    select: {
      tanqueId: true,
      actividad: { select: { plantillaInforme: { select: seleccionPlantilla } } },
      expedienteActa: { select: seleccionRecibido },
      instalacion: {
        select: {
          tanques: { where: { activo: true }, orderBy: { serie: 'asc' }, select: { id: true } },
        },
      },
    },
  });
  return casillerosConRecibido(servicio).flatMap((casillero) => {
    const falta = faltaEnCasillero(casillero);
    return falta ? [{ descripcion: casillero.descripcion, falta }] : [];
  });
}
