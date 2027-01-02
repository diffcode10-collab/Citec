import {
  casillerosDePlantilla,
  claveCasillero,
  faltaEnCasillero,
  type ItemDePlantilla,
  type ModoItemInforme,
  type MotivoSinFoto,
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

/** Lo que el servidor ya recibió: los casilleros de la plantilla y los trabajos de la app. */
export const seleccionRecibido = {
  grupos: {
    where: { OR: [{ plantillaItemId: { not: null } }, { operacionCampoId: { not: null } }] },
    orderBy: { id: 'asc' },
    select: {
      plantillaItemId: true,
      tanqueId: true,
      operacionCampoId: true,
      descripcion: true,
      verificado: true,
      sinFoto: true,
      retiradoEn: true,
      fotos: {
        where: { retiradoEn: null, clase: 'FOTO' },
        orderBy: [{ orden: 'asc' }, { id: 'asc' }],
        select: {
          id: true,
          titulo: true,
          descripcion: true,
          operacionCampoId: true,
          tomadaEn: true,
          archivo: { select: { subidoPor: { select: { nombre: true } } } },
        },
      },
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

type GrupoRecibido = NonNullable<ServicioConEvidencias['expedienteActa']>['grupos'][number];

/** Una foto ya recibida, como la ve la app de campo (REQ-148). */
export interface TomaRecibida {
  adjuntoId: number;
  /** Operación que la subió; `null` si la agregó la oficina (la app no la reemplaza). */
  operacionId: string | null;
  momento: 'ANTES' | 'DESPUES' | null;
  descripcion: string | null;
  tomadaEn: Date | null;
  por: string | null;
}

const MOMENTO_DE_TITULO: Record<string, TomaRecibida['momento']> = {
  Antes: 'ANTES',
  Después: 'DESPUES',
};

const tomasDe = (grupo: GrupoRecibido | undefined): TomaRecibida[] =>
  (grupo?.fotos ?? []).map((f) => ({
    adjuntoId: f.id,
    operacionId: f.operacionCampoId,
    momento: MOMENTO_DE_TITULO[f.titulo ?? ''] ?? null,
    descripcion: f.descripcion,
    tomadaEn: f.tomadaEn,
    por: f.archivo.subidoPor?.nombre ?? null,
  }));

/** Trabajos que los técnicos agregaron al informe, aparte de lo que pide la plantilla (REQ-148). */
export function trabajosAgregados(servicio: Pick<ServicioConEvidencias, 'expedienteActa'>) {
  return (servicio.expedienteActa?.grupos ?? []).flatMap((g) =>
    g.operacionCampoId && !g.retiradoEn
      ? [{ operacionId: g.operacionCampoId, descripcion: g.descripcion, tomas: tomasDe(g) }]
      : [],
  );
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
    (servicio.expedienteActa?.grupos ?? [])
      .filter((g) => g.plantillaItemId !== null)
      .map((g) => [claveCasillero(g.plantillaItemId!, g.tanqueId), g]),
  );
  return casillerosDePlantilla(items, servicio.tanqueId ? [servicio.tanqueId] : tanques).flatMap(
    (casillero) => {
      const clave = claveCasillero(casillero.plantillaItemId, casillero.tanqueId);
      const grupo = grupos.get(clave);
      if (grupo?.retiradoEn) return [];
      const tomas = tomasDe(grupo);
      return [
        {
          clave,
          ...casillero,
          fotos: tomas.length,
          antes: tomas.filter((t) => t.momento === 'ANTES').length,
          despues: tomas.filter((t) => t.momento === 'DESPUES').length,
          verificado: grupo?.verificado ?? false,
          sinFoto: (grupo?.sinFoto ?? null) as MotivoSinFoto | null,
          tomas,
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

/** «Faltan 5 evidencias obligatorias: Fachada, Placa y 3 más.» */
export function textoSinFotos(pendientes: EvidenciaPendiente[]): string {
  const nombres = pendientes.slice(0, 2).map((p) => p.descripcion);
  const mas = pendientes.length - nombres.length;
  return `${
    pendientes.length === 1
      ? 'Falta 1 evidencia obligatoria'
      : `Faltan ${pendientes.length} evidencias obligatorias`
  }: ${nombres.join(', ')}${mas > 0 ? ` y ${mas} más` : ''}`;
}
