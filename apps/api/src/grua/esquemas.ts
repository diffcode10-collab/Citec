import { z } from 'zod';
import { capacidad, decimal, dinero, moneda, motivoObligatorio } from '../tarifario/utiles.js';

const id = z.coerce.number().int().positive();
const horas = () => decimal(4, 2);

export const guardarRegla = z
  .object({
    actividadId: id.nullish(),
    tipoTanqueId: id.nullish(),
    capacidadMinGal: capacidad().nullish(),
    capacidadMaxGal: capacidad().nullish(),
  })
  .refine(
    (r) =>
      r.actividadId || r.tipoTanqueId || r.capacidadMinGal != null || r.capacidadMaxGal != null,
    'Indica la actividad, el tipo de tanque o la capacidad',
  )
  .refine(
    (r) => !r.capacidadMinGal || !r.capacidadMaxGal || r.capacidadMinGal.lte(r.capacidadMaxGal),
    {
      path: ['capacidadMaxGal'],
      message: 'La capacidad máxima no puede ser menor que la mínima',
    },
  );
export type GuardarRegla = z.infer<typeof guardarRegla>;

export const corregirMarca = z
  .object({
    /** `null` vuelve a lo que diga la regla. */
    necesita: z.boolean().nullable(),
    motivo: motivoObligatorio,
  })
  .strict();
export type CorregirMarca = z.infer<typeof corregirMarca>;

export const indicarHoras = z.object({
  /** `null` vuelve a las horas programadas del servicio. */
  horas: horas()
    .refine((v) => v.gt(0), 'Las horas deben ser más de cero')
    .nullable(),
});
export type IndicarHoras = z.infer<typeof indicarHoras>;

export const registrarCotizacion = z.object({
  proveedor: z
    .string({ error: 'Indica el proveedor' })
    .trim()
    .min(2, 'Indica el proveedor')
    .max(160, 'Máximo 160 caracteres'),
  moneda,
  precioHora: dinero().refine((v) => v.gt(0), 'El precio por hora debe ser mayor que cero'),
  horasMinimas: horas().default(() => horas().parse(0)),
  movilizacion: dinero().default(() => dinero().parse(0)),
  certOperatividad: z.boolean().default(false),
  operadorCertificado: z.boolean().default(false),
  riggerCertificado: z.boolean().default(false),
  planIzaje: z.boolean().default(false),
  soat: z.boolean().default(false),
  poliza: z.boolean().default(false),
  observaciones: z
    .string()
    .trim()
    .max(500, 'Máximo 500 caracteres')
    .transform((v) => v || null)
    .nullish(),
});
export type RegistrarCotizacion = z.infer<typeof registrarCotizacion>;
