import { ANIO_VEHICULO_MIN, errorPlaca, normalizarPlaca } from '@citec/shared';
import { z } from 'zod';

const id = z.number().int().positive();
const idConsulta = z.coerce.number().int().positive().optional();

const textoOpcional = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Máximo ${max} caracteres`)
    .transform((v) => (v === '' ? null : v))
    .nullish();

/** Fecha sin hora (`AAAA-MM-DD`). */
const fechaDia = z
  .string('Indica la fecha')
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Usa el formato AAAA-MM-DD')
  .refine((v) => {
    const fecha = new Date(`${v}T00:00:00.000Z`);
    return !Number.isNaN(fecha.getTime()) && fecha.toISOString().slice(0, 10) === v;
  }, 'La fecha no es válida')
  .transform((v) => new Date(`${v}T00:00:00.000Z`));

const booleanoConsulta = z
  .enum(['true', 'false'], 'Usa true o false')
  .transform((v) => v === 'true')
  .optional();

const placa = z
  .string('Indica la placa')
  .transform(normalizarPlaca)
  .superRefine((valor, ctx) => {
    const error = errorPlaca(valor);
    if (error) ctx.addIssue({ code: 'custom', message: error });
  });

/** Kilómetros: entero, sin negativos. */
const kilometros = (campo: string) =>
  z
    .number(`Indica ${campo}`)
    .int(`${campo.charAt(0).toUpperCase()}${campo.slice(1)} es un número entero de kilómetros`)
    .min(0, 'No puede ser negativo')
    .max(9_999_999, 'Máximo 9 999 999 km');

const frecuenciaKm = z
  .number('Indica cada cuántos kilómetros')
  .int('La frecuencia es un número entero de kilómetros')
  .min(500, 'La frecuencia debe ser de al menos 500 km')
  .max(100_000, 'La frecuencia no puede pasar de 100 000 km');

const anio = z
  .number('Indica el año')
  .int('El año es un número entero')
  .min(ANIO_VEHICULO_MIN, `El año debe ser ${ANIO_VEHICULO_MIN} o posterior`)
  .refine((v) => v <= new Date().getFullYear() + 1, 'El año no puede ser posterior al próximo');

const campos = {
  placa,
  marca: z.string('Indica la marca').trim().min(2, 'Indica la marca').max(60),
  modelo: z.string('Indica el modelo').trim().min(1, 'Indica el modelo').max(60),
  anio: anio.nullish(),
  soat: textoOpcional(60),
  soatVence: fechaDia.nullish(),
  revisionTecnica: textoOpcional(60),
  revisionTecnicaVence: fechaDia.nullish(),
  frecuenciaMantenimientoKm: frecuenciaKm.nullish(),
};

export const crearVehiculo = z.object({
  ...campos,
  baseId: id,
  odometroKm: kilometros('el odómetro').default(0),
  ultimoMantenimientoFecha: fechaDia.nullish(),
  ultimoMantenimientoKm: kilometros('el odómetro del último mantenimiento').nullish(),
});
export type CrearVehiculo = z.infer<typeof crearVehiculo>;

/**
 * Estricto: la base no cambia, y el odómetro y el mantenimiento se registran con su acción (queda
 * el historial).
 */
export const editarVehiculo = z.strictObject(
  {
    placa: campos.placa.optional(),
    marca: campos.marca.optional(),
    modelo: campos.modelo.optional(),
    anio: campos.anio,
    soat: campos.soat,
    soatVence: campos.soatVence,
    revisionTecnica: campos.revisionTecnica,
    revisionTecnicaVence: campos.revisionTecnicaVence,
    frecuenciaMantenimientoKm: campos.frecuenciaMantenimientoKm,
  },
  {
    error:
      'Solo se editan los datos del vehículo y de sus documentos; el odómetro y el mantenimiento se registran aparte',
  },
);
export type EditarVehiculo = z.infer<typeof editarVehiculo>;

export const cambioEstado = z.object({
  motivo: z.string('Indica el motivo').trim().min(3, 'Indica el motivo').max(300),
});
export type CambioEstado = z.infer<typeof cambioEstado>;

export const registrarOdometro = z.object({
  km: kilometros('el odómetro'),
  nota: textoOpcional(300),
});
export type RegistrarOdometro = z.infer<typeof registrarOdometro>;

export const registrarMantenimiento = z.object({
  fecha: fechaDia,
  km: kilometros('el odómetro del mantenimiento'),
  /** Si se indica, cambia cada cuántos kilómetros toca el siguiente. */
  frecuenciaKm: frecuenciaKm.optional(),
  nota: textoOpcional(300),
});
export type RegistrarMantenimiento = z.infer<typeof registrarMantenimiento>;

export const filtroVehiculos = z.object({
  baseId: idConsulta,
  activo: booleanoConsulta,
  /** Solo los que tienen alguna alerta (mantenimiento o documentos). */
  conAlerta: booleanoConsulta,
  q: z.string().trim().max(60).optional(),
});
export type FiltroVehiculos = z.infer<typeof filtroVehiculos>;
