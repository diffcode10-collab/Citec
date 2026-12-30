import { ESTADOS_RENDICION, LARGO_RENDICION_GASTO, MODALIDADES_GASTO } from '@citec/shared';
import { z } from 'zod';
import { decimal, fechaDia, moneda } from '../tarifario/utiles.js';

const vacioANulo = (v: unknown) => (v === '' ? null : v);

const texto = (max: number) =>
  z
    .string('Debe ser texto')
    .trim()
    .max(max, `Máximo ${max} caracteres`)
    .transform((v) => (v === '' ? null : v))
    .nullish();

const fecha = z.preprocess(vacioANulo, fechaDia.nullish());
const monto = z.preprocess(vacioANulo, decimal(12, 2).nullish());
const id = z.coerce.number('Valor no válido').int().positive('Valor no válido');

/** Campos de la rendición. Solo cambian los que llegan; el vacío borra el dato. */
export const CAMPOS_RENDICION = [
  'servicioId',
  'responsableId',
  'modalidad',
  'montoDepositado',
  'fechaDeposito',
  'nombreAbonado',
  'montoReal',
  'saldadoEn',
  'observaciones',
  'concepto',
  'detalle',
  'montoEstimado',
] as const;
export type CampoRendicion = (typeof CAMPOS_RENDICION)[number];

/** Datos propios del gasto registrado en el módulo: en el del registro diario vienen de su día. */
export const CAMPOS_PROPIOS: readonly CampoRendicion[] = [
  'servicioId',
  'concepto',
  'detalle',
  'montoEstimado',
];

export const guardarRendicion = z
  .object({
    /** REQ-139: servicio del gasto registrado en el módulo; vacío lo suelta. */
    servicioId: z.preprocess(vacioANulo, id.nullish()),
    responsableId: z.preprocess(vacioANulo, id.nullish()),
    modalidad: z.preprocess(vacioANulo, z.enum(MODALIDADES_GASTO, 'Modalidad no válida').nullish()),
    montoDepositado: monto,
    fechaDeposito: fecha,
    nombreAbonado: texto(LARGO_RENDICION_GASTO.nombreAbonado),
    montoReal: monto,
    saldadoEn: fecha,
    observaciones: texto(LARGO_RENDICION_GASTO.observaciones),
    concepto: texto(LARGO_RENDICION_GASTO.concepto),
    detalle: texto(LARGO_RENDICION_GASTO.detalle),
    montoEstimado: monto,
  })
  .refine((datos) => CAMPOS_RENDICION.some((campo) => datos[campo] !== undefined), {
    message: 'Indica al menos un dato',
  });
export type GuardarRendicion = z.infer<typeof guardarRendicion>;

/**
 * Gasto registrado en el módulo, a cargo de un responsable. Con servicio (REQ-139), la base es la
 * del servicio; sin él, se indica.
 */
export const crearGasto = z.object({
  fecha: fechaDia,
  servicioId: z.preprocess(vacioANulo, id.nullish()),
  baseId: z.preprocess(vacioANulo, id.nullish()),
  responsableId: id,
  concepto: z
    .string('Indica el concepto')
    .trim()
    .min(2, 'Indica el concepto')
    .max(LARGO_RENDICION_GASTO.concepto, `Máximo ${LARGO_RENDICION_GASTO.concepto} caracteres`),
  detalle: texto(LARGO_RENDICION_GASTO.detalle),
  montoEstimado: decimal(12, 2),
  moneda: moneda.default('PEN'),
  modalidad: z.preprocess(vacioANulo, z.enum(MODALIDADES_GASTO, 'Modalidad no válida').nullish()),
});
export type CrearGasto = z.infer<typeof crearGasto>;

/** Buscador de servicios para asociar un gasto (REQ-139). */
export const buscarServicios = z.object({ q: z.string().trim().max(80).default('') });
export type BuscarServicios = z.infer<typeof buscarServicios>;

export const filtroGastos = z.object({
  desde: fechaDia.optional(),
  hasta: fechaDia.optional(),
  baseId: id.optional(),
  responsableId: id.optional(),
  estado: z.enum(ESTADOS_RENDICION).optional(),
  /** `servicio` o `sin-servicio`. */
  origen: z.enum(['servicio', 'sin-servicio']).optional(),
  q: z.string().trim().max(80).optional(),
});
export type FiltroGastos = z.infer<typeof filtroGastos>;

export const paginaGastos = filtroGastos.extend({
  pagina: z.coerce.number().int().min(1).default(1),
  porPagina: z.coerce.number().int().min(1).max(200).default(50),
});
export type PaginaGastos = z.infer<typeof paginaGastos>;

export const TIPOS_COMPROBANTE = ['abono', 'sustento', 'saldo'] as const;
export type TipoComprobante = (typeof TIPOS_COMPROBANTE)[number];
