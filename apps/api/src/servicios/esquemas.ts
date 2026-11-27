import { z } from 'zod';
import { EstadoHomologacion, EstadoServicio } from '../generated/prisma/enums.js';

const id = z.number().int().positive();
const idConsulta = z.coerce.number().int().positive().optional();
const booleanoConsulta = z
  .enum(['true', 'false'], 'Usa true o false')
  .transform((v) => v === 'true')
  .optional();

/** Texto opcional: recorta espacios y convierte el vacío en `null`. */
const textoOpcional = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Máximo ${max} caracteres`)
    .transform((v) => (v === '' ? null : v))
    .nullish();

/** Día calendario `AAAA-MM-DD` → `Date` (medianoche UTC), como las columnas `date` de Prisma. */
const fecha = z
  .string('Indica la fecha')
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'La fecha debe tener el formato AAAA-MM-DD')
  .refine((v) => {
    const d = new Date(`${v}T00:00:00.000Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
  }, 'La fecha no existe')
  .transform((v) => new Date(`${v}T00:00:00.000Z`));

/** La OT de Solgas tiene exactamente 8 dígitos. */
const ot = z
  .string('Indica la OT')
  .trim()
  .regex(/^\d{8}$/, 'La OT debe tener exactamente 8 dígitos');

const estadoHomologacion = z.enum(EstadoHomologacion, 'Estado de homologación no válido');

export const crearServicio = z.object({
  ot,
  instalacionId: id,
  actividadId: id,
  tanqueId: id.nullish(),
  codigoServicioId: id.nullish(),
  activoActaId: id.nullish(),
  /** Si no se indica, se arma con los catálogos (admite edición manual). */
  codigoActa: z.string().trim().max(80).optional(),
  fechaAsignacion: fecha.optional(),
  fechaLimite: fecha,
  condicionHorariaId: id.nullish(),
  ingenieroSolgas: textoOpcional(120),
  requiereHomologacion: z.boolean().default(false),
  estadoHomologacion: estadoHomologacion.nullish(),
  indicaciones: textoOpcional(2000),
  observaciones: textoOpcional(2000),
});
export type CrearServicio = z.infer<typeof crearServicio>;

export const editarServicio = z.object({
  fechaLimite: fecha.optional(),
  codigoActa: z.string().trim().min(1, 'Indica el código de acta').max(80).optional(),
  condicionHorariaId: id.nullish(),
  ingenieroSolgas: textoOpcional(120),
  requiereHomologacion: z.boolean().optional(),
  estadoHomologacion: estadoHomologacion.nullish(),
  indicaciones: textoOpcional(2000),
  observaciones: textoOpcional(2000),
});
export type EditarServicio = z.infer<typeof editarServicio>;

export const reprogramar = z.object({
  fechaProgramada: fecha,
  motivoId: id,
  comentario: textoOpcional(500),
});
export type Reprogramar = z.infer<typeof reprogramar>;

export const cancelar = z.object({
  motivoId: id,
  comentario: textoOpcional(500),
});
export type Cancelar = z.infer<typeof cancelar>;

export const reasignar = z.object({
  cuadrillaId: id,
  motivoId: id,
  comentario: textoOpcional(500),
});
export type Reasignar = z.infer<typeof reasignar>;

export const anular = z.object({
  motivo: z.string().trim().min(3, 'Indica el motivo').max(300),
});
export type Anular = z.infer<typeof anular>;

export const filtroBolsa = z.object({
  baseId: idConsulta,
  actividadId: idConsulta,
  estado: z.enum(EstadoServicio, 'Estado no válido').optional(),
  desde: fecha.optional(),
  hasta: fecha.optional(),
  /** Solo los servicios listos para programar (pendientes y sin cuadrilla). */
  listos: booleanoConsulta,
  incluirAnulados: booleanoConsulta,
  /** Busca por OT o número de instalación. */
  q: z.string().trim().max(100).optional(),
  pagina: z.coerce.number().int().min(1).default(1),
  porPagina: z.coerce.number().int().min(1).max(200).default(25),
});
export type FiltroBolsa = z.infer<typeof filtroBolsa>;
