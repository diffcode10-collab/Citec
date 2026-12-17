import { z } from 'zod';
import { EstadoHomologacion } from '../generated/prisma/enums.js';

const idConsulta = z.coerce.number().int().positive().optional();

const estadoHomologacion = z.enum(EstadoHomologacion, 'Estado de homologación no válido');

/** Texto opcional: recorta espacios y convierte el vacío en `null`. */
const textoOpcional = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Máximo ${max} caracteres`)
    .transform((v) => (v === '' ? null : v))
    .nullish();

const descripcion = z
  .string('Describe el requisito')
  .trim()
  .min(3, 'Describe el requisito (mínimo 3 caracteres)')
  .max(300, 'Máximo 300 caracteres');

export const filtroHomologacion = z.object({
  baseId: idConsulta,
  estado: estadoHomologacion.optional(),
  /** Busca por código de acta, número de instalación o razón social. */
  q: z.string().trim().max(100).optional(),
  pagina: z.coerce.number().int().min(1).default(1),
  porPagina: z.coerce.number().int().min(1).max(200).default(25),
});
export type FiltroHomologacion = z.infer<typeof filtroHomologacion>;

export const crearRequisito = z.object({
  descripcion,
  observacion: textoOpcional(1000),
});
export type CrearRequisito = z.infer<typeof crearRequisito>;

/** Corrige la descripción (quien registra requisitos) o la observación (cualquiera del módulo). */
export const editarRequisito = z
  .object({
    descripcion: descripcion.optional(),
    observacion: textoOpcional(1000),
  })
  .refine((v) => v.descripcion !== undefined || v.observacion !== undefined, 'No hay cambios');
export type EditarRequisito = z.infer<typeof editarRequisito>;

/**
 * El SOMA cambia el estado de un requisito. El comentario queda como observación del requisito;
 * es obligatorio para «Observado» y para reabrir uno concluido (lo valida la regla compartida).
 */
export const cambiarEstadoRequisito = z.object({
  estado: estadoHomologacion,
  comentario: textoOpcional(1000),
});
export type CambiarEstadoRequisito = z.infer<typeof cambiarEstadoRequisito>;

export const anularRequisito = z.object({
  motivo: z.string('Indica el motivo').trim().min(3, 'Indica el motivo').max(300),
});
export type AnularRequisito = z.infer<typeof anularRequisito>;

export const cambiarEstado = z.object({
  estado: estadoHomologacion,
  /** Obligatorio para «Observado» (lo valida la regla compartida). */
  comentario: textoOpcional(1000),
});
export type CambiarEstado = z.infer<typeof cambiarEstado>;

export const comentar = z.object({
  comentario: z
    .string('Escribe el comentario')
    .trim()
    .min(3, 'Escribe el comentario (mínimo 3 caracteres)')
    .max(1000, 'Máximo 1000 caracteres'),
});
export type Comentar = z.infer<typeof comentar>;
