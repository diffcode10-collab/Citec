/**
 * Plantillas de informe técnico por actividad (REQ-100, Fase 3). Cada plantilla fija el título
 * del informe, la lista de fotos que se deben tomar y las conclusiones. La misma lista es el
 * checklist de fotos mínimas del servicio: en el acta de liquidación crea los casilleros de
 * foto, y la app de campo la usará para exigir las evidencias.
 */

import { SECCION_FOTO_POR_DEFECTO, type MotivoSinFoto, type SeccionFoto } from './informe-largo';

export const MODOS_ITEM_INFORME = ['FOTO', 'ANTES_DESPUES', 'VIDEO'] as const;
export type ModoItemInforme = (typeof MODOS_ITEM_INFORME)[number];
/** Un grupo de fotos agregado a mano en el acta no viene de una plantilla. */
export type ModoCasillero = ModoItemInforme | 'LIBRE';

export const NOMBRE_MODO_ITEM: Record<ModoItemInforme, string> = {
  FOTO: 'Foto',
  ANTES_DESPUES: 'Antes y después',
  VIDEO: 'Video',
};

/** Fotos que pide cada modo si el ítem no indica otra cantidad. El video no se sube. */
export const FOTOS_POR_MODO: Record<ModoItemInforme, number> = {
  FOTO: 1,
  ANTES_DESPUES: 2,
  VIDEO: 0,
};

export const MAXIMO_ITEMS_PLANTILLA = 80;
export const MAXIMO_FOTOS_MINIMAS = 10;
export const MAXIMO_CONCLUSIONES_PLANTILLA = 12;
export const LARGO_PLANTILLA_INFORME = { nombre: 80, titulo: 120, item: 200, conclusion: 400 };

/** Cantidad de fotos válida para el modo: el video no pide fotos; lo demás, al menos una. */
export function fotosMinimasDelModo(modo: ModoItemInforme, pedidas?: number | null): number {
  if (modo === 'VIDEO') return 0;
  const base = FOTOS_POR_MODO[modo];
  if (pedidas === null || pedidas === undefined || !Number.isInteger(pedidas)) return base;
  return Math.min(Math.max(pedidas, base), MAXIMO_FOTOS_MINIMAS);
}

export interface ItemDePlantilla {
  id: number;
  descripcion: string;
  modo: ModoItemInforme;
  fotosMinimas: number;
  /** Se repite por cada tanque del servicio. */
  porTanque: boolean;
  obligatorio: boolean;
  /** Sección del informe largo donde sale (REQ-153); el corto no la usa. */
  seccion?: SeccionFoto;
}

export interface CasilleroDePlantilla {
  plantillaItemId: number;
  tanqueId: number | null;
  descripcion: string;
  modo: ModoItemInforme;
  fotosMinimas: number;
  obligatorio: boolean;
  seccion: SeccionFoto;
}

/**
 * Casilleros de foto que la plantilla pide para un servicio. Los ítems «por tanque» seguidos
 * forman un bloque que se repite completo por cada tanque (todas las fotos del tanque 1, luego
 * las del tanque 2), como en el informe de CITEC. Con un solo tanque no se agrega el número.
 */
export function casillerosDePlantilla(
  items: readonly ItemDePlantilla[],
  tanqueIds: readonly number[],
): CasilleroDePlantilla[] {
  const casilleros: CasilleroDePlantilla[] = [];
  const base = (item: ItemDePlantilla) => ({
    plantillaItemId: item.id,
    modo: item.modo,
    fotosMinimas: fotosMinimasDelModo(item.modo, item.fotosMinimas),
    obligatorio: item.obligatorio,
    seccion: item.seccion ?? SECCION_FOTO_POR_DEFECTO,
  });
  let i = 0;
  while (i < items.length) {
    const item = items[i]!;
    if (!item.porTanque || tanqueIds.length === 0) {
      casilleros.push({ ...base(item), tanqueId: null, descripcion: item.descripcion });
      i += 1;
      continue;
    }
    let fin = i;
    while (fin < items.length && items[fin]!.porTanque) fin += 1;
    const bloque = items.slice(i, fin);
    tanqueIds.forEach((tanqueId, posicion) => {
      for (const delBloque of bloque) {
        casilleros.push({
          ...base(delBloque),
          tanqueId,
          descripcion:
            tanqueIds.length > 1
              ? `${delBloque.descripcion} · Tanque N°${posicion + 1}`
              : delBloque.descripcion,
        });
      }
    });
    i = fin;
  }
  return casilleros;
}

/** Identifica un casillero ya creado para no duplicarlo al volver a aplicar la plantilla. */
export function claveCasillero(plantillaItemId: number, tanqueId: number | null): string {
  return `${plantillaItemId}:${tanqueId ?? 0}`;
}

export interface EstadoDeCasillero {
  modo: ModoCasillero;
  fotosMinimas: number;
  obligatorio: boolean;
  fotos: number;
  /** En un ítem de video: ya se comprobó que el video existe. */
  verificado: boolean;
  /** Por qué no lleva foto (REQ-153): con motivo, el casillero está completo. */
  sinFoto?: MotivoSinFoto | null;
}

/** Fotos que aún le faltan al casillero (0 si está completo o es un video). */
export function fotosPendientes(casillero: EstadoDeCasillero): number {
  if (casillero.modo === 'VIDEO' || casillero.modo === 'LIBRE' || casillero.sinFoto) return 0;
  return Math.max(casillero.fotosMinimas - casillero.fotos, 0);
}

/** `true` si ya cumple: tiene sus fotos, un motivo para no llevarlas o su video verificado. */
export function casilleroCompleto(casillero: EstadoDeCasillero): boolean {
  if (casillero.modo === 'VIDEO') return casillero.verificado;
  if (casillero.sinFoto) return true;
  if (casillero.modo === 'LIBRE') return casillero.fotos > 0;
  return fotosPendientes(casillero) === 0;
}

/** Texto de lo que falta en un casillero obligatorio; `null` si no falta nada o es opcional. */
export function faltaEnCasillero(casillero: EstadoDeCasillero): string | null {
  if (!casillero.obligatorio || casilleroCompleto(casillero)) return null;
  if (casillero.modo === 'VIDEO') return 'falta verificar el video';
  const pendientes = fotosPendientes(casillero);
  return pendientes === 1 ? 'falta 1 foto' : `faltan ${pendientes} fotos`;
}
