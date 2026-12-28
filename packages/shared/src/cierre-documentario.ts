/**
 * Cierre documentario (REQ-119): desde la culminación corre un plazo para completar el informe y
 * el acta. Se cumple al generar el PDF definitivo del expediente o al enviarlo a Solgas.
 */
import { semaforoFechaLimite, type SemaforoFechaLimite } from './alertas';
import { sumarDias } from './plan-accion';
import { diaEnLima } from './tablero';

export interface PlazoCierre extends SemaforoFechaLimite {
  /** Último día del plazo, `AAAA-MM-DD`. */
  vence: string;
}

/**
 * Lo que queda del plazo. `null` si no corre: ya está completo, no se registró la culminación o el
 * plazo está desactivado (0 días).
 */
export function plazoCierre(
  servicio: { culminadoEn: Date | string | null; completo: boolean },
  { plazoDias, umbrales, hoy }: { plazoDias: number; umbrales: Iterable<number>; hoy: string },
): PlazoCierre | null {
  if (servicio.completo || !servicio.culminadoEn || plazoDias <= 0) return null;
  const vence = sumarDias(diaEnLima(servicio.culminadoEn), plazoDias);
  return { vence, ...semaforoFechaLimite(vence, hoy, umbrales) };
}
