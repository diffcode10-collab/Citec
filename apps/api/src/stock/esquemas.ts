import { TIPOS_MOVIMIENTO_STOCK } from '@citec/shared';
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

// ───────────── Movimientos de almacén (REQ-116) ─────────────

const textoOpcional = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Máximo ${max} caracteres`)
    .transform((v) => v || null)
    .nullish();

/**
 * `POST /stock-materiales/movimientos`: varios materiales de una vez. La salida y la devolución
 * son de un servicio (la base es la suya); el ingreso indica la base.
 */
export const registrarMovimiento = z
  .object({
    tipo: z.enum(TIPOS_MOVIMIENTO_STOCK, 'Indica si es ingreso, salida o devolución'),
    servicioId: id.nullish(),
    baseId: id.nullish(),
    fecha: fechaDia,
    referencia: textoOpcional(120),
    /** Obligatorio si sale más de lo que hay. */
    motivo: textoOpcional(300),
    lineas: z
      .array(
        z.object({
          materialId: id,
          cantidad: existencia().refine((v) => v.gt(0), 'La cantidad debe ser mayor que cero'),
        }),
        'Indica los materiales',
      )
      .min(1, 'Indica al menos un material')
      .max(200, 'Máximo 200 materiales')
      .refine(
        (lineas) => new Set(lineas.map((l) => l.materialId)).size === lineas.length,
        'Hay un material repetido',
      ),
  })
  .refine((v) => v.tipo === 'INGRESO' || !!v.servicioId, {
    path: ['servicioId'],
    message: 'Elige el servicio',
  })
  .refine((v) => v.tipo !== 'INGRESO' || !!v.baseId, {
    path: ['baseId'],
    message: 'Elige la base',
  });
export type RegistrarMovimiento = z.infer<typeof registrarMovimiento>;

export const consultaMovimientos = z.object({
  baseId: idConsulta,
  servicioId: idConsulta,
  materialId: idConsulta,
  tipo: z.enum(TIPOS_MOVIMIENTO_STOCK).optional(),
  desde: fechaDia.optional(),
  hasta: fechaDia.optional(),
});
export type ConsultaMovimientos = z.infer<typeof consultaMovimientos>;

/** Servicios programados en el rango y cómo va la entrega de su material. */
export const consultaEntregas = z
  .object({ baseId: idConsulta, desde: fechaDia, hasta: fechaDia })
  .refine((v) => v.desde <= v.hasta, {
    message: '«desde» no puede ser posterior a «hasta»',
    path: ['hasta'],
  })
  .refine((v) => v.hasta.getTime() - v.desde.getTime() <= 92 * 86_400_000, {
    message: 'El rango no puede superar tres meses',
    path: ['hasta'],
  });
export type ConsultaEntregas = z.infer<typeof consultaEntregas>;
