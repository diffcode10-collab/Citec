import { z } from 'zod';
import { Prisma } from '../generated/prisma/client.js';
import { cantidad, capacidad } from '../tarifario/utiles.js';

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

const codigo = z
  .string()
  .trim()
  .min(1, 'Indica el código')
  .max(30)
  .regex(/^[a-z0-9_-]+$/i, 'Solo letras sin tilde, números, guion y guion bajo')
  .transform((v) => v.toUpperCase());

// ── Actividades principales ──

export const crearActividad = z.object({
  codigo,
  nombre: z.string().trim().min(2, 'Indica el nombre').max(120),
  codigoServicioId: id.nullish(),
  activoActaId: id.nullish(),
  usaSerieTanque: z.boolean().default(false),
  orden: z.number().int().min(0).max(9999).optional(),
});
export type CrearActividad = z.infer<typeof crearActividad>;

export const editarActividad = crearActividad.partial();
export type EditarActividad = z.infer<typeof editarActividad>;

export const filtroActividades = z.object({
  activo: booleanoConsulta,
  q: z.string().trim().max(100).optional(),
});
export type FiltroActividades = z.infer<typeof filtroActividades>;

// ── Ayuda memoria: vínculo actividad ↔ partida por capacidad ──

const rangoValido = (d: {
  capacidadMinGal?: Prisma.Decimal | null;
  capacidadMaxGal?: Prisma.Decimal | null;
}) => !d.capacidadMinGal || !d.capacidadMaxGal || d.capacidadMinGal.lte(d.capacidadMaxGal);
// Constante aparte: `refine` de Zod 4 modifica el objeto de opciones (quita `message`).
export const MENSAJE_RANGO = 'La capacidad mínima no puede ser mayor que la máxima';
const mensajeRango = { message: MENSAJE_RANGO, path: ['capacidadMaxGal'] };

export const vincularPartida = z
  .object({
    partidaId: id,
    capacidadMinGal: capacidad().nullish(),
    capacidadMaxGal: capacidad().nullish(),
    cantidadSugerida: cantidad().optional(),
    porTanque: z.boolean().default(true),
    obligatoria: z.boolean().default(false),
  })
  .refine(rangoValido, mensajeRango);
export type VincularPartida = z.infer<typeof vincularPartida>;

export const editarVinculo = z
  .object({
    capacidadMinGal: capacidad().nullish(),
    capacidadMaxGal: capacidad().nullish(),
    cantidadSugerida: cantidad().optional(),
    porTanque: z.boolean().optional(),
    obligatoria: z.boolean().optional(),
  })
  .refine(rangoValido, mensajeRango);
export type EditarVinculo = z.infer<typeof editarVinculo>;

export const consultaSugerencias = z.object({
  capacidadGal: capacidad().optional(),
});
export type ConsultaSugerencias = z.infer<typeof consultaSugerencias>;

// ── Kit de materiales por actividad y rango de capacidad (REQ-063) ──

export const MENSAJE_CANTIDAD_KIT = 'La cantidad por tanque debe ser mayor que cero';
const cantidadPorTanque = () =>
  cantidad().refine((v) => v.gt(0), { message: MENSAJE_CANTIDAD_KIT });

export const crearKitMaterial = z
  .object({
    materialId: id,
    capacidadMinGal: capacidad().nullish(),
    capacidadMaxGal: capacidad().nullish(),
    cantidadPorTanque: cantidadPorTanque(),
    /** Si no se indica, el del material. */
    facturable: z.boolean().optional(),
  })
  .refine(rangoValido, mensajeRango);
export type CrearKitMaterial = z.infer<typeof crearKitMaterial>;

/** El material no cambia: para otro material se agrega otra fila del kit. */
export const editarKitMaterial = z
  .strictObject(
    {
      capacidadMinGal: capacidad().nullish(),
      capacidadMaxGal: capacidad().nullish(),
      cantidadPorTanque: cantidadPorTanque().optional(),
      facturable: z.boolean().optional(),
    },
    {
      error:
        'Solo se pueden editar el rango de capacidad, la cantidad por tanque y si se factura. ' +
        'Para otro material, agrega otra fila al kit',
    },
  )
  .refine(rangoValido, mensajeRango);
export type EditarKitMaterial = z.infer<typeof editarKitMaterial>;

export const consultaKit = z.object({
  activo: booleanoConsulta,
  /** Solo las filas activas que aplican a esa capacidad (para probar el kit). */
  capacidadGal: capacidad().optional(),
});
export type ConsultaKit = z.infer<typeof consultaKit>;

export { idConsulta, rangoValido, mensajeRango };
