import { z } from 'zod';
import { booleanoConsulta, decimal, fechaDia, motivoObligatorio } from '../tarifario/utiles.js';

const id = z.number({ error: 'Indica el identificador' }).int().positive();
const idConsulta = z.coerce.number().int().positive().optional();

/** Stock y mínimo: `Decimal(14, 4)`, no negativos. */
export const existencia = () => decimal(10, 4);

/** `POST /stock-materiales/conteos`: un conteo físico; el mínimo es opcional. */
export const registrarConteo = z.object({
  materialId: id,
  baseId: id,
  cantidad: existencia(),
  fechaConteo: fechaDia,
  /** Si viene, también fija el stock mínimo del material en la base. */
  stockMinimo: existencia().optional(),
});
export type RegistrarConteo = z.infer<typeof registrarConteo>;

/** `PUT /stock-materiales/minimo`: `minimo = null` quita el mínimo (queda en la bitácora). */
export const fijarMinimo = z.object({
  materialId: id,
  baseId: id,
  minimo: existencia().nullable(),
});
export type FijarMinimo = z.infer<typeof fijarMinimo>;

export const anularConteo = z.object({ motivo: motivoObligatorio });
export type AnularConteo = z.infer<typeof anularConteo>;

export const consultaStock = z.object({
  baseId: idConsulta,
  materialId: idConsulta,
  /** Solo los materiales por debajo de su mínimo. */
  bajoMinimo: booleanoConsulta.optional(),
});
export type ConsultaStock = z.infer<typeof consultaStock>;

export const consultaHistorial = z.object({
  materialId: z.coerce.number().int().positive(),
  baseId: z.coerce.number().int().positive(),
});
export type ConsultaHistorial = z.infer<typeof consultaHistorial>;
