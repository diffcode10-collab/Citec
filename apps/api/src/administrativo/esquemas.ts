import { ESTADOS_DETRACCION, LARGO_CONTROL_ADMINISTRATIVO, STATUS_INFORME } from '@citec/shared';
import { z } from 'zod';
import { decimal, fechaDia } from '../tarifario/utiles.js';

/** Texto de una línea: el vacío borra el dato (`null`); omitir el campo lo deja como está. */
const texto = (max: number) =>
  z
    .string('Debe ser texto')
    .trim()
    .max(max, `Máximo ${max} caracteres`)
    .regex(/^[^\r\n\t]*$/, 'Sin saltos de línea ni tabulaciones')
    .transform((v) => (v === '' ? null : v))
    .nullish();

const fecha = z.preprocess((v) => (v === '' ? null : v), fechaDia.nullish());
const monto = z.preprocess((v) => (v === '' ? null : v), decimal(12, 2).nullish());
const idCatalogo = z.preprocess(
  (v) => (v === '' ? null : v),
  z.coerce.number('Valor no válido').int().positive('Valor no válido').nullish(),
);

/** Campos que Administración registra a mano. Solo cambian los que llegan. */
export const CAMPOS_CONTROL_ADMINISTRATIVO = [
  'ot',
  'estadoManttoneId',
  'estadoPagoManttoneId',
  'statusInforme',
  'statusActaId',
  'fechaFirmaActa',
  'detraccionEstado',
  'detraccionFechaPago',
  'detraccionMonto',
  'fechaOrdenCompra',
  'fechaHes',
  'numeroFactura',
  'fechaFacturacion',
  'fechaVencimiento',
  'pagoReal',
  'fechaPago',
  'ordenTelebanking',
  'observaciones',
] as const;
export type CampoControlAdministrativo = (typeof CAMPOS_CONTROL_ADMINISTRATIVO)[number];

export const guardarControlAdministrativo = z
  .object({
    ot: texto(LARGO_CONTROL_ADMINISTRATIVO.ot),
    estadoManttoneId: idCatalogo,
    estadoPagoManttoneId: idCatalogo,
    statusInforme: z.preprocess(
      (v) => (v === '' ? null : v),
      z.enum(STATUS_INFORME, 'Status de informe no válido').nullish(),
    ),
    statusActaId: idCatalogo,
    fechaFirmaActa: fecha,
    detraccionEstado: z.preprocess(
      (v) => (v === '' ? null : v),
      z.enum(ESTADOS_DETRACCION, 'Status de detracción no válido').nullish(),
    ),
    detraccionFechaPago: fecha,
    detraccionMonto: monto,
    fechaOrdenCompra: fecha,
    fechaHes: fecha,
    numeroFactura: texto(LARGO_CONTROL_ADMINISTRATIVO.numeroFactura),
    fechaFacturacion: fecha,
    fechaVencimiento: fecha,
    pagoReal: monto,
    fechaPago: fecha,
    ordenTelebanking: texto(LARGO_CONTROL_ADMINISTRATIVO.ordenTelebanking),
    observaciones: z
      .string('Debe ser texto')
      .trim()
      .max(
        LARGO_CONTROL_ADMINISTRATIVO.observaciones,
        `Máximo ${LARGO_CONTROL_ADMINISTRATIVO.observaciones} caracteres`,
      )
      .transform((v) => (v === '' ? null : v))
      .nullish(),
  })
  .refine((datos) => CAMPOS_CONTROL_ADMINISTRATIVO.some((campo) => datos[campo] !== undefined), {
    message: 'Indica al menos un dato',
  });
export type GuardarControlAdministrativo = z.infer<typeof guardarControlAdministrativo>;

export const filtroAdministrativo = z.object({
  baseId: z.coerce.number().int().positive('Base no válida').optional(),
  q: z.string().trim().max(80).optional(),
  /** ASIGNADO agrupa pendiente, programado y reprogramado. */
  estado: z.enum(['ASIGNADO', 'EJECUTADO', 'OBSERVADO', 'CANCELADO']).optional(),
  statusActaId: z.coerce.number().int().positive().optional(),
  facturacion: z.enum(['PENDIENTE', 'FACTURADO']).optional(),
  pago: z.enum(['PENDIENTE', 'PAGADO']).optional(),
  /** Mes de culminación, `AAAA-MM`. */
  mes: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'El mes debe tener el formato AAAA-MM')
    .optional(),
});
export type FiltroAdministrativo = z.infer<typeof filtroAdministrativo>;

export const paginaAdministrativo = filtroAdministrativo.extend({
  pagina: z.coerce.number().int().min(1).default(1),
  porPagina: z.coerce.number().int().min(1).max(200).default(50),
});
export type PaginaAdministrativo = z.infer<typeof paginaAdministrativo>;
