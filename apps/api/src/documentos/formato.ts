import { Prisma } from '../generated/prisma/client.js';

/** Normaliza cualquier decimal (Prisma, decimal.js o texto) a `Prisma.Decimal`. */
export const D = (valor: { toString(): string } | number) => new Prisma.Decimal(valor.toString());

export const CERO = new Prisma.Decimal(0);

/** Redondeo comercial a `decimales` (por defecto 2), igual que el motor de cálculo. */
export function redondear(valor: Prisma.Decimal, decimales = 2): Prisma.Decimal {
  return valor.toDecimalPlaces(decimales, Prisma.Decimal.ROUND_HALF_UP);
}

export function sumar(valores: Prisma.Decimal[]): Prisma.Decimal {
  return valores.reduce((suma, v) => suma.plus(v), CERO);
}

/**
 * Escapa texto para insertarlo en HTML (contenido o atributo). Todo dato que venga de la base
 * de datos pasa por aquí antes de entrar en una plantilla: evita inyectar marcado en el PDF.
 */
export function esc(valor: unknown): string {
  if (valor === null || valor === undefined) return '';
  return String(valor)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Texto escapado o un guion largo si no hay dato. */
export function escONada(valor: unknown): string {
  const texto = valor === null || valor === undefined ? '' : String(valor).trim();
  return texto ? esc(texto) : '—';
}

/** Número con separador de miles (coma) y punto decimal, como en el Excel de Operaciones. */
export function numero(valor: Prisma.Decimal | null | undefined, decimales = 2): string {
  if (valor === null || valor === undefined) return '';
  const fijo = redondear(valor, decimales).toFixed(decimales);
  const negativo = fijo.startsWith('-');
  const [enteros, fraccion] = (negativo ? fijo.slice(1) : fijo).split('.');
  const conMiles = enteros!.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${negativo ? '-' : ''}${conMiles}${fraccion ? `.${fraccion}` : ''}`;
}

/** Cantidad sin ceros de relleno (2 → «2», 2.5 → «2.5»). */
export function cantidad(valor: Prisma.Decimal): string {
  return valor
    .toDecimalPlaces(4)
    .toFixed()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** Día calendario de una columna `date` (medianoche UTC) como `DD/MM/AAAA`. */
export function dia(fecha: Date | null | undefined): string {
  if (!fecha) return '';
  const iso = fecha.toISOString().slice(0, 10);
  const [a, m, d] = iso.split('-');
  return `${d}/${m}/${a}`;
}

const formatoLima = new Intl.DateTimeFormat('es-PE', {
  timeZone: 'America/Lima',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});
const formatoLimaHora = new Intl.DateTimeFormat('es-PE', {
  timeZone: 'America/Lima',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

/** Fecha de un instante (timestamp) en la hora del Perú, `DD/MM/AAAA`. */
export function diaLima(fecha: Date | null | undefined): string {
  return fecha ? formatoLima.format(fecha) : '';
}

/** Fecha y hora de un instante en la hora del Perú, `DD/MM/AAAA HH:mm`. */
export function fechaHoraLima(fecha: Date | null | undefined): string {
  return fecha ? formatoLimaHora.format(fecha).replace(',', '') : '';
}

/** Hora del Perú sin horario de verano: UTC−5. */
const DESFASE_LIMA_MS = 5 * 60 * 60 * 1000;

/**
 * Instante como «hora de pared» de Lima, para escribirlo en una celda de Excel (Excel no
 * guarda zona horaria: sin esto, la celda mostraría la hora UTC).
 */
export function aHoraLima(fecha: Date): Date {
  return new Date(fecha.getTime() - DESFASE_LIMA_MS);
}

/** Inicio del día `AAAA-MM-DD` en Lima, como instante UTC. */
export function inicioDiaLima(diaUtc: Date): Date {
  return new Date(diaUtc.getTime() + DESFASE_LIMA_MS);
}

/** Nombre seguro para `Content-Disposition` (solo letras, números, guion y guion bajo). */
export function nombreArchivo(base: string, extension: string): string {
  const limpio = base
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9_-]+/gi, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return `${limpio || 'documento'}.${extension}`;
}
