import { esFecha, MAX_DIAS_SERVICIO, PRIORIDADES } from '@citec/shared';
import { z } from 'zod';

const id = z.number().int().positive();
const idConsulta = z.coerce.number().int().positive().optional();

/** Día calendario `AAAA-MM-DD` (se mantiene como texto para las reglas de `@citec/shared`). */
const fechaTexto = z
  .string('Indica la fecha')
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'La fecha debe tener el formato AAAA-MM-DD')
  .refine(esFecha, 'La fecha no existe');

/** Día calendario `AAAA-MM-DD` → `Date` (medianoche UTC). */
const fecha = fechaTexto.transform((v) => new Date(`${v}T00:00:00.000Z`));

/** Hora del día en formato de 24 h `HH:mm`. */
const hora = z
  .string('Indica la hora')
  .trim()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'La hora debe tener el formato HH:mm');

/** Fecha y hora de Lima `AAAA-MM-DDTHH:mm` (como la da un `datetime-local`). */
const fechaHoraLima = z
  .string('Indica la fecha y hora')
  .trim()
  .regex(
    /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/,
    'La fecha y hora debe tener el formato AAAA-MM-DDTHH:mm',
  )
  .refine((v) => esFecha(v.slice(0, 10)), 'La fecha no existe');

const motivoTexto = z
  .string('Indica el motivo')
  .trim()
  .min(3, 'Indica el motivo (al menos 3 caracteres)')
  .max(300, 'Máximo 300 caracteres');

const textoOpcional = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Máximo ${max} caracteres`)
    .transform((v) => (v === '' ? null : v))
    .nullish();

export const diaPlan = z.object({ fecha: fechaTexto, horaInicio: hora, horaFin: hora });

/**
 * Programación por días (REQ-057): cuadrilla, inicio y fin tentativos, cantidad de días y los
 * días elegidos (no tienen que ser seguidos) con su horario. Las reglas del plan (rango, fechas
 * distintas, cantidad) están en `validarPlan` de `@citec/shared`.
 */
export const programar = z.object({
  cuadrillaId: id,
  inicioTentativo: fechaHoraLima,
  finTentativo: fechaHoraLima,
  diasRequeridos: z
    .number('Indica la cantidad de días')
    .int('La cantidad de días debe ser un número entero')
    .min(1, 'La cantidad de días debe ser al menos 1')
    .max(MAX_DIAS_SERVICIO, `La cantidad de días no puede pasar de ${MAX_DIAS_SERVICIO}`),
  dias: z
    .array(diaPlan, 'Elige los días a trabajar')
    .min(1, 'Elige los días a trabajar')
    .max(MAX_DIAS_SERVICIO, `No se pueden programar más de ${MAX_DIAS_SERVICIO} días`),
  /** REQ-055: solo Baja, Media o Alta. */
  prioridad: z.enum(PRIORIDADES, 'La prioridad debe ser Baja, Media o Alta').nullish(),
  /** Si no se indica y algún día cae fuera del horario contractual, se marca automáticamente. */
  coordinadoConCliente: z.boolean().optional(),
});
export type Programar = z.infer<typeof programar>;

export const desprogramar = z.object({
  motivo: z.string().trim().max(300).nullish(),
});
export type Desprogramar = z.infer<typeof desprogramar>;

/** Agrega un día al plan de un servicio ya programado. */
export const agregarDia = diaPlan.extend({ motivo: motivoTexto });
export type AgregarDia = z.infer<typeof agregarDia>;

/**
 * Reprograma un día pendiente: cuenta como reprogramación del servicio (motivo del catálogo).
 * Sin horas, conserva las del día.
 */
export const reprogramarDia = z.object({
  fecha: fechaTexto,
  horaInicio: hora.optional(),
  horaFin: hora.optional(),
  motivoId: id,
  comentario: textoOpcional(500),
});
export type ReprogramarDia = z.infer<typeof reprogramarDia>;

export const anularDia = z.object({ motivo: motivoTexto });
export type AnularDia = z.infer<typeof anularDia>;

export const filtroAgenda = z.object({
  baseId: idConsulta,
  cuadrillaId: idConsulta,
  desde: fecha,
  hasta: fecha,
});
export type FiltroAgenda = z.infer<typeof filtroAgenda>;
