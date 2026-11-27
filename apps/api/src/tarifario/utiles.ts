import { z } from 'zod';
import { Prisma } from '../generated/prisma/client.js';
import { Moneda } from '../generated/prisma/enums.js';

/**
 * Número decimal no negativo que entra como texto o número y sale como `Prisma.Decimal`.
 * Se valida el formato con una expresión regular: nunca pasa por `parseFloat`.
 */
export function decimal(enteros: number, decimales: number) {
  const formato = new RegExp(`^\\d{1,${enteros}}(\\.\\d{1,${decimales}})?$`);
  return z
    .union([z.string(), z.number()], { error: 'Indica un número' })
    .transform((v) => String(v).trim())
    .pipe(
      z
        .string()
        .regex(formato, `Debe ser un número no negativo con hasta ${decimales} decimales`)
        .transform((v) => new Prisma.Decimal(v)),
    );
}

/** Montos, costos y tarifas: `Decimal(14, 4)`. */
export const dinero = () => decimal(10, 4);
/** Capacidad en galones: `Decimal(10, 2)`. */
export const capacidad = () => decimal(8, 2);
/** Cantidades: `Decimal(12, 4)`. */
export const cantidad = () => decimal(8, 4);

export const moneda = z.enum(Moneda, { error: 'La moneda debe ser USD o PEN' });

/** Convierte `AAAA-MM-DD` en la fecha (medianoche UTC) que Prisma guarda en una columna `date`. */
export function aFecha(texto: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(texto)) return null;
  const fecha = new Date(`${texto}T00:00:00.000Z`);
  return Number.isNaN(fecha.getTime()) || aDia(fecha) !== texto ? null : fecha;
}

/** Día calendario `AAAA-MM-DD` de una fecha guardada en una columna `date`. */
export function aDia(fecha: Date): string {
  return fecha.toISOString().slice(0, 10);
}

/** Día calendario `AAAA-MM-DD` que entra como texto y sale como `Date` (medianoche UTC). */
export const fechaDia = z
  .string({ error: 'Indica la fecha' })
  .transform((v, ctx) => {
    const fecha = aFecha(v.trim());
    if (!fecha) {
      ctx.addIssue({ code: 'custom', message: 'La fecha debe tener el formato AAAA-MM-DD' });
      return z.NEVER;
    }
    return fecha;
  });

/** Hoy en el Perú (America/Lima), como fecha de calendario a medianoche UTC. */
export function hoy(): Date {
  const dia = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(new Date());
  return new Date(`${dia}T00:00:00.000Z`);
}

/** Deja solo el día calendario (medianoche UTC) de una fecha. */
export function soloDia(fecha: Date): Date {
  return new Date(Date.UTC(fecha.getUTCFullYear(), fecha.getUTCMonth(), fecha.getUTCDate()));
}

export function diaAnterior(fecha: Date): Date {
  return new Date(soloDia(fecha).getTime() - 24 * 60 * 60 * 1000);
}

/** Filtro de Prisma para la vigencia que cubre el día indicado. */
export function vigenteEn(fecha: Date) {
  const dia = soloDia(fecha);
  return {
    vigenteDesde: { lte: dia },
    OR: [{ vigenteHasta: null }, { vigenteHasta: { gte: dia } }],
  };
}

/** Valor booleano en la cadena de consulta (`?activo=true`). */
export const booleanoConsulta = z
  .enum(['true', 'false', '1', '0'], { error: 'Usa true o false' })
  .transform((v) => v === 'true' || v === '1');

export const cambioEstado = z.object({
  motivo: z.string({ error: 'Indica el motivo' }).trim().min(3, 'Indica el motivo').max(300),
});
export type CambioEstado = z.infer<typeof cambioEstado>;

export const consultaImportar = z.object({ simular: booleanoConsulta.optional() });

/** Presenta una vigencia (tarifa o precio) con las fechas como día calendario. */
export function presentarVigencia<T extends { vigenteDesde: Date; vigenteHasta: Date | null }>(
  vigencia: T,
) {
  return {
    ...vigencia,
    vigenteDesde: aDia(vigencia.vigenteDesde),
    vigenteHasta: vigencia.vigenteHasta ? aDia(vigencia.vigenteHasta) : null,
  };
}
