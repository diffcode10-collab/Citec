import { PRIORIDADES } from '@citec/shared';
import { z } from 'zod';
import { cantidad } from '../tarifario/utiles.js';

const id = z.number().int().positive();
const idConsulta = z.coerce.number().int().positive().optional();

/** Día calendario `AAAA-MM-DD` → `Date` (medianoche UTC). */
const fecha = z
  .string('Indica la fecha')
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'La fecha debe tener el formato AAAA-MM-DD')
  .refine((v) => {
    const d = new Date(`${v}T00:00:00.000Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
  }, 'La fecha no existe')
  .transform((v) => new Date(`${v}T00:00:00.000Z`));

/** Hora del día en formato de 24 h `HH:mm`. */
const hora = z
  .string()
  .trim()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'La hora debe tener el formato HH:mm');

export const programar = z.object({
  cuadrillaId: id,
  fechaProgramada: fecha,
  horaProgramada: hora.nullish(),
  duracionHoras: cantidad().nullish(),
  /** REQ-055: solo Baja, Media o Alta. */
  prioridad: z.enum(PRIORIDADES, 'La prioridad debe ser Baja, Media o Alta').nullish(),
  /** Si no se indica y la hora cae fuera del horario contractual, se marca automáticamente. */
  coordinadoConCliente: z.boolean().optional(),
});
export type Programar = z.infer<typeof programar>;

export const desprogramar = z.object({
  motivo: z.string().trim().max(300).nullish(),
});
export type Desprogramar = z.infer<typeof desprogramar>;

export const filtroAgenda = z.object({
  baseId: idConsulta,
  cuadrillaId: idConsulta,
  desde: fecha,
  hasta: fecha,
});
export type FiltroAgenda = z.infer<typeof filtroAgenda>;
