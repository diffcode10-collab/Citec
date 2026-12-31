import { lunesDeSemana, sumarDias } from '@citec/shared';

/** Período con botones «Día», «Semana» y «Mes». Las fechas son `AAAA-MM-DD`. */
export type Periodo = 'dia' | 'semana' | 'mes';

export const PERIODOS = [
  ['dia', 'Día'],
  ['semana', 'Semana'],
  ['mes', 'Mes'],
] as const satisfies readonly (readonly [Periodo, string])[];

/** Primer día del mes que está a `meses` del de la fecha. */
export function primerDiaDeMes(iso: string, meses = 0): string {
  const fecha = new Date(`${iso.slice(0, 10)}T00:00:00.000Z`);
  return new Date(Date.UTC(fecha.getUTCFullYear(), fecha.getUTCMonth() + meses, 1))
    .toISOString()
    .slice(0, 10);
}

/** Primer y último día del período que contiene la fecha. La semana va de lunes a domingo. */
export function rangoDePeriodo(periodo: Periodo, ancla: string): { desde: string; hasta: string } {
  if (periodo === 'dia') return { desde: ancla, hasta: ancla };
  if (periodo === 'mes') {
    return { desde: primerDiaDeMes(ancla), hasta: sumarDias(primerDiaDeMes(ancla, 1), -1) };
  }
  const lunes = lunesDeSemana(ancla);
  return { desde: lunes, hasta: sumarDias(lunes, 6) };
}

/** Una fecha del período anterior (−1) o del siguiente (1). */
export function moverPeriodo(periodo: Periodo, ancla: string, sentido: 1 | -1): string {
  if (periodo === 'mes') return primerDiaDeMes(ancla, sentido);
  return sumarDias(ancla, sentido * (periodo === 'semana' ? 7 : 1));
}
