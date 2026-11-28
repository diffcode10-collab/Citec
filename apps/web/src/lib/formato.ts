/** Formatos de presentación en español (Perú). El dinero se muestra tal cual llega de la API. */

const fechaCorta = new Intl.DateTimeFormat('es-PE', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});

const fechaHora = new Intl.DateTimeFormat('es-PE', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

const diaCalendario = new Intl.DateTimeFormat('es-PE', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  timeZone: 'UTC',
});

/**
 * Columnas `date` de la API: llegan como `AAAA-MM-DD` o como medianoche UTC. Son un día
 * calendario, así que se muestran sin convertir a la hora de Lima (que restaría un día).
 */
const DIA_CALENDARIO = /^\d{4}-\d{2}-\d{2}(T00:00:00(\.000)?Z)?$/;

/** Fecha (ISO o `AAAA-MM-DD`) como `DD/MM/AAAA`. Devuelve «—» si no hay dato. */
export function formatearFecha(valor: string | Date | null | undefined): string {
  if (!valor) return '—';
  const fecha = valor instanceof Date ? valor : new Date(valor);
  if (Number.isNaN(fecha.getTime())) return '—';
  if (typeof valor === 'string' && DIA_CALENDARIO.test(valor)) {
    return diaCalendario.format(new Date(`${valor.slice(0, 10)}T00:00:00.000Z`));
  }
  return fechaCorta.format(fecha);
}

/** Fecha y hora (ISO) como `DD/MM/AAAA HH:mm`. Devuelve «—» si no hay dato. */
export function formatearFechaHora(valor: string | Date | null | undefined): string {
  if (!valor) return '—';
  const fecha = valor instanceof Date ? valor : new Date(valor);
  if (Number.isNaN(fecha.getTime())) return '—';
  return fechaHora.format(fecha);
}

/** Día de hoy en Lima como `AAAA-MM-DD` (para inputs de tipo date). */
export function hoyISO(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(new Date());
}

/** Monto con su moneda, tal como llega de la API (no se recalcula). */
export function formatearDinero(
  monto: string | number | null | undefined,
  moneda?: string | null,
): string {
  if (monto === null || monto === undefined || monto === '') return '—';
  const texto = String(monto);
  return moneda ? `${moneda} ${texto}` : texto;
}
