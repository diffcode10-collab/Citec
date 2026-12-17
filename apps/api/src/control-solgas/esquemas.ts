import { CAMPOS_CONTROL_SOLGAS, LARGO_CONTROL_SOLGAS } from '@citec/shared';
import { z } from 'zod';
import { fechaDia } from '../tarifario/utiles.js';

/**
 * Código de Solgas (AFI, Solped, OC, HES…): texto libre, sin saltos de línea. El vacío borra el
 * dato (`null`); omitir el campo lo deja como está.
 */
const codigo = (max: number) =>
  z
    .string('Debe ser texto')
    .trim()
    .max(max, `Máximo ${max} caracteres`)
    .regex(/^[^\r\n\t]*$/, 'Sin saltos de línea ni tabulaciones')
    .transform((v) => (v === '' ? null : v))
    .nullish();

/**
 * Datos de Solgas del servicio (REQ-068). Solo cambian los campos que llegan; `null` (o vacío)
 * quita un dato. Corregir o quitar un dato ya registrado exige el motivo (queda en la bitácora).
 */
export const guardarControlSolgas = z
  .object({
    /** Día en que se envió el acta de liquidación o el informe a Solgas (`AAAA-MM-DD`). */
    fechaEnvio: z.preprocess((v) => (v === '' ? null : v), fechaDia.nullish()),
    numeroAfiGasto: codigo(LARGO_CONTROL_SOLGAS.numeroAfiGasto),
    tipoTrabajo: codigo(LARGO_CONTROL_SOLGAS.tipoTrabajo),
    solped: codigo(LARGO_CONTROL_SOLGAS.solped),
    ordenCompra: codigo(LARGO_CONTROL_SOLGAS.ordenCompra),
    hes: codigo(LARGO_CONTROL_SOLGAS.hes),
    motivo: z
      .string('El motivo debe ser texto')
      .trim()
      .max(300, 'El motivo admite hasta 300 caracteres')
      .transform((v) => (v === '' ? undefined : v))
      .optional(),
  })
  .refine((datos) => CAMPOS_CONTROL_SOLGAS.some((campo) => datos[campo] !== undefined), {
    message: 'Indica al menos un dato de Solgas',
  });
export type GuardarControlSolgas = z.infer<typeof guardarControlSolgas>;
