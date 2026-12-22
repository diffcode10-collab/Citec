import {
  CAPACIDAD_DIA_MAX,
  CAPACIDAD_DIA_MIN,
  errorDocumentoPersona,
  errorNombrePersona,
  errorTelefonoPersona,
} from '@citec/shared';
import { z } from 'zod';

/** Texto opcional: recorta espacios y convierte el vacío en `null`. */
const textoOpcional = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Máximo ${max} caracteres`)
    .transform((v) => (v === '' ? null : v))
    .nullish();

/** Fecha sin hora (`AAAA-MM-DD`), o `null` para quitarla. */
const fechaOpcional = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Usa el formato AAAA-MM-DD')
  .refine((v) => {
    const fecha = new Date(`${v}T00:00:00.000Z`);
    return !Number.isNaN(fecha.getTime()) && fecha.toISOString().slice(0, 10) === v;
  }, 'La fecha no es válida')
  .transform((v) => new Date(`${v}T00:00:00.000Z`))
  .nullish();

const id = z.number().int().positive();
const idConsulta = z.coerce.number().int().positive().optional();
const booleanoConsulta = z
  .enum(['true', 'false'], 'Usa true o false')
  .transform((v) => v === 'true')
  .optional();

export const cambioEstado = z.object({
  motivo: z.string().trim().min(3, 'Indica el motivo').max(300),
});
export type CambioEstado = z.infer<typeof cambioEstado>;

// ── Personas ──

/** Convierte una regla de `@citec/shared` (mensaje o `null`) en una validación de Zod. */
const con = (regla: (texto: string) => string | null) => (texto: string, ctx: z.RefinementCtx) => {
  const mensaje = regla(texto);
  if (mensaje) ctx.addIssue({ code: 'custom', message: mensaje });
};

/** Texto opcional que, si viene, debe cumplir una regla compartida con el formulario (REQ-081). */
const textoValidado = (max: number, regla: (texto: string) => string | null) =>
  z
    .string()
    .trim()
    .max(max, `Máximo ${max} caracteres`)
    .superRefine(con(regla))
    .transform((v) => (v === '' ? null : v))
    .nullish();

export const crearPersona = z.object({
  nombres: z
    .string()
    .trim()
    .min(2, 'Indica los nombres')
    .max(120)
    .superRefine(con(errorNombrePersona)),
  apellidos: z
    .string()
    .trim()
    .min(2, 'Indica los apellidos')
    .max(120)
    .superRefine(con(errorNombrePersona)),
  documento: textoValidado(20, errorDocumentoPersona),
  telefono: textoValidado(30, errorTelefonoPersona),
  cargoId: id.nullish(),
  baseId: id,
  sctrVence: fechaOpcional,
  examenMedicoVence: fechaOpcional,
  induccionVence: fechaOpcional,
  /** Perfil de mano de obra que se propone al registrar sus horas-hombre (REQ-058). */
  perfilManoObraId: id.nullish(),
});
export type CrearPersona = z.infer<typeof crearPersona>;

export const editarPersona = crearPersona.partial();
export type EditarPersona = z.infer<typeof editarPersona>;

export const filtroPersonas = z.object({
  baseId: idConsulta,
  activo: booleanoConsulta,
  q: z.string().trim().max(100).optional(),
});
export type FiltroPersonas = z.infer<typeof filtroPersonas>;

// ── Cuadrillas ──

/** Capacidad de la cuadrilla en servicios por día (REQ-065). */
const capacidadDia = z
  .number('Indica la capacidad en servicios por día')
  .int('La capacidad es un número entero de servicios')
  .min(
    CAPACIDAD_DIA_MIN,
    `La capacidad debe ser de ${CAPACIDAD_DIA_MIN} a ${CAPACIDAD_DIA_MAX} servicios por día`,
  )
  .max(
    CAPACIDAD_DIA_MAX,
    `La capacidad debe ser de ${CAPACIDAD_DIA_MIN} a ${CAPACIDAD_DIA_MAX} servicios por día`,
  );

export const crearCuadrilla = z.object({
  codigo: z
    .string()
    .trim()
    .min(1, 'Indica el código')
    .max(20)
    .transform((v) => v.toUpperCase()),
  nombre: textoOpcional(80),
  baseId: id,
  liderId: id.nullish(),
  placaUnidad: textoOpcional(15),
  /** REQ-065: servicios por día; `null` usa el parámetro CAPACIDAD_CUADRILLA_DIA. */
  capacidadDia: capacidadDia.nullish(),
  /** REQ-083: vehículo en que se traslada la cuadrilla. */
  vehiculoId: id.nullish(),
  personaIds: z.array(id).default([]),
});
export type CrearCuadrilla = z.infer<typeof crearCuadrilla>;

/** La base de una cuadrilla no se cambia: sus integrantes pertenecen a ella. */
export const editarCuadrilla = z.object({
  codigo: crearCuadrilla.shape.codigo.optional(),
  nombre: textoOpcional(80),
  liderId: id.nullish(),
  placaUnidad: textoOpcional(15),
  capacidadDia: capacidadDia.nullish(),
  vehiculoId: id.nullish(),
  personaIds: z.array(id).optional(),
});
export type EditarCuadrilla = z.infer<typeof editarCuadrilla>;

export const filtroCuadrillas = z.object({
  baseId: idConsulta,
  activo: booleanoConsulta,
});
export type FiltroCuadrillas = z.infer<typeof filtroCuadrillas>;
