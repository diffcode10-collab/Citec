import { z } from 'zod';
import { cantidad, dinero } from '../tarifario/utiles.js';

const id = z.number('Indica un id').int().positive();

/** Fecha y hora ISO 8601 con zona (`2026-11-28T09:30:00-05:00` o `…Z`). */
const fechaHora = z.iso
  .datetime({ offset: true, error: 'La fecha y hora debe ser ISO 8601 con zona horaria' })
  .transform((v) => new Date(v));

const textoOpcional = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Máximo ${max} caracteres`)
    .transform((v) => (v === '' ? null : v))
    .nullish();

/** Día calendario `AAAA-MM-DD` → `Date` (medianoche UTC), como las columnas `date`. */
const fechaDia = z
  .string('Indica la fecha')
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'La fecha debe tener el formato AAAA-MM-DD')
  .refine((v) => {
    const d = new Date(`${v}T00:00:00.000Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
  }, 'La fecha no existe')
  .transform((v) => new Date(`${v}T00:00:00.000Z`));

// ───────────── Inicio y culminación (REQ-027) ─────────────

export const iniciar = z.object({
  /** Si no se indica, se toma la hora actual. */
  fechaHora: fechaHora.optional(),
});
export type Iniciar = z.infer<typeof iniciar>;

export const culminar = z.object({
  fechaHora: fechaHora.optional(),
  comentario: textoOpcional(1000),
});
export type Culminar = z.infer<typeof culminar>;

// ───────────── Adicionales (REQ-028) ─────────────

export const crearAdicional = z.object({
  partidaId: id.nullish(),
  descripcion: z.string('Indica la descripción').trim().min(1, 'Indica la descripción').max(400),
  cantidad: cantidad().refine((v) => v.gt(0), 'La cantidad debe ser mayor que cero'),
  /** Monto total en USD sin IGV. Obligatorio si no hay partida; con partida se calcula. */
  montoUsd: dinero().nullish(),
  motivoId: id,
  requiereAutorizacion: z.boolean('Indica si requiere autorización del cliente'),
  /** Regla R2: el adicional no se guarda sin su archivo de sustento. */
  sustentoArchivoId: z
    .number('Regla R2: adjunta el archivo de sustento del adicional')
    .int()
    .positive(),
});
export type CrearAdicional = z.infer<typeof crearAdicional>;

export const autorizarAdicional = z.object({
  autorizacionArchivoId: id.nullish(),
});
export type AutorizarAdicional = z.infer<typeof autorizarAdicional>;

export const rechazarAdicional = z.object({
  comentario: z
    .string('Indica el motivo del rechazo')
    .trim()
    .min(3, 'Indica el motivo del rechazo')
    .max(1000),
});
export type RechazarAdicional = z.infer<typeof rechazarAdicional>;

export const anular = z.object({
  motivo: z.string('Indica el motivo').trim().min(3, 'Indica el motivo').max(300),
});
export type Anular = z.infer<typeof anular>;

export const consultaAdicionales = z.object({
  incluirAnulados: z
    .enum(['true', 'false'], 'Usa true o false')
    .transform((v) => v === 'true')
    .optional(),
});
export type ConsultaAdicionales = z.infer<typeof consultaAdicionales>;

// ───────────── Requerimiento de materiales (REQ-030) ─────────────

export const consultaRequerimiento = z
  .object({
    baseId: z.coerce.number().int().positive().optional(),
    desde: fechaDia,
    hasta: fechaDia,
  })
  .refine((v) => v.desde <= v.hasta, {
    message: '«desde» no puede ser posterior a «hasta»',
    path: ['hasta'],
  })
  .refine((v) => v.hasta.getTime() - v.desde.getTime() <= 366 * 24 * 60 * 60 * 1000, {
    message: 'El rango no puede superar un año',
    path: ['hasta'],
  });
export type ConsultaRequerimiento = z.infer<typeof consultaRequerimiento>;
