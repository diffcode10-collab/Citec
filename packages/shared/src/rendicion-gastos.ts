import Decimal from 'decimal.js';
import { TIPOS_GASTO_DIA, type TipoGastoDia } from './registro-diario';
import type { EstadoServicio } from './estados-servicio';

/**
 * Rendición de gastos (REQ-098): reglas del módulo Gastos. El monto registrado al inicio es
 * aproximado; después se anota lo depositado al trabajador y lo que realmente gastó según su
 * sustento. La diferencia dice quién le debe a quién. Fuera del contrato: va a la adenda.
 */

export const MODALIDADES_GASTO = ['ADELANTO', 'REEMBOLSO'] as const;
export type ModalidadGasto = (typeof MODALIDADES_GASTO)[number];
export const NOMBRE_MODALIDAD_GASTO: Record<ModalidadGasto, string> = {
  ADELANTO: 'Adelanto',
  REEMBOLSO: 'Reembolso',
};
export const DESCRIPCION_MODALIDAD_GASTO: Record<ModalidadGasto, string> = {
  ADELANTO: 'CITEC deposita antes y el trabajador rinde lo gastado.',
  REEMBOLSO: 'El trabajador pone el dinero y CITEC se lo repone.',
};

export const ESTADOS_RENDICION = ['SIN_SUSTENTO', 'POR_SALDAR', 'SALDADO'] as const;
export type EstadoRendicion = (typeof ESTADOS_RENDICION)[number];
export const NOMBRE_ESTADO_RENDICION: Record<EstadoRendicion, string> = {
  SIN_SUSTENTO: 'Pendiente de sustento',
  POR_SALDAR: 'Por saldar',
  SALDADO: 'Saldado',
};

export type AFavorDe = 'TRABAJADOR' | 'CITEC';
export const NOMBRE_A_FAVOR_DE: Record<AFavorDe, string> = {
  TRABAJADOR: 'Trabajador',
  CITEC: 'CITEC',
};
export const ACCION_A_FAVOR_DE: Record<AFavorDe, string> = {
  TRABAJADOR: 'CITEC le repone',
  CITEC: 'El trabajador devuelve',
};

/** Conceptos frecuentes en los viáticos; el campo admite cualquier otro texto. */
export const CONCEPTOS_GASTO_SUGERIDOS = [
  'Alimentación',
  'Hidratación',
  'Peaje',
  'Movilidad',
  'Hospedaje',
  'Pasaje',
  'Cochera',
  'Combustible',
  'Encomienda',
  'Compras menores',
  'Horas extra',
  'Repuestos',
] as const;

export interface DatosRendicion {
  /** Lo entregado al trabajador; vacío cuenta como cero. */
  montoDepositado: Decimal.Value | null;
  /** Lo realmente gastado según el sustento; vacío mientras no se rinde. */
  montoReal: Decimal.Value | null;
  /** Día en que se devolvió o se repuso la diferencia. */
  saldadoEn: string | Date | null;
}

export interface ResultadoRendicion {
  /** Depositado menos gastado; `null` mientras no hay monto real. */
  diferencia: Decimal | null;
  /** Valor absoluto de la diferencia. */
  saldo: Decimal | null;
  aFavorDe: AFavorDe | null;
  estado: EstadoRendicion;
}

/**
 * Diferencia de un gasto: depositado − gastado. Si sobra, queda a favor de CITEC (el trabajador
 * devuelve); si falta, a favor del trabajador (CITEC le repone). Sin diferencia, o con fecha de
 * saldo, el gasto está saldado.
 */
export function calcularRendicion(datos: DatosRendicion): ResultadoRendicion {
  if (datos.montoReal === null) {
    return { diferencia: null, saldo: null, aFavorDe: null, estado: 'SIN_SUSTENTO' };
  }
  const diferencia = new Decimal(datos.montoDepositado ?? 0)
    .minus(datos.montoReal)
    .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  const aFavorDe: AFavorDe | null = diferencia.isZero()
    ? null
    : diferencia.isPositive()
      ? 'CITEC'
      : 'TRABAJADOR';
  return {
    diferencia,
    saldo: diferencia.abs(),
    aFavorDe,
    estado: aFavorDe === null || datos.saldadoEn ? 'SALDADO' : 'POR_SALDAR',
  };
}

export interface TotalesRendicion {
  cantidad: number;
  estimado: Decimal;
  depositado: Decimal;
  gastado: Decimal;
  /** Depositado que aún no tiene sustento: lo que el trabajador todavía debe rendir. */
  porRendir: Decimal;
  /** Diferencias sin saldar que CITEC debe reponer. */
  aFavorDelTrabajador: Decimal;
  /** Diferencias sin saldar que el trabajador debe devolver. */
  aFavorDeCitec: Decimal;
}

/** Totales de un grupo de gastos de la misma moneda. */
export function totalizarRendiciones(
  gastos: readonly (DatosRendicion & { montoEstimado: Decimal.Value | null })[],
): TotalesRendicion {
  const total: TotalesRendicion = {
    cantidad: gastos.length,
    estimado: new Decimal(0),
    depositado: new Decimal(0),
    gastado: new Decimal(0),
    porRendir: new Decimal(0),
    aFavorDelTrabajador: new Decimal(0),
    aFavorDeCitec: new Decimal(0),
  };
  for (const gasto of gastos) {
    const depositado = new Decimal(gasto.montoDepositado ?? 0);
    total.estimado = total.estimado.plus(gasto.montoEstimado ?? 0);
    total.depositado = total.depositado.plus(depositado);
    const rendicion = calcularRendicion(gasto);
    if (gasto.montoReal === null) {
      total.porRendir = total.porRendir.plus(depositado);
      continue;
    }
    total.gastado = total.gastado.plus(gasto.montoReal);
    if (rendicion.estado !== 'POR_SALDAR' || rendicion.saldo === null) continue;
    if (rendicion.aFavorDe === 'TRABAJADOR') {
      total.aFavorDelTrabajador = total.aFavorDelTrabajador.plus(rendicion.saldo);
    } else {
      total.aFavorDeCitec = total.aFavorDeCitec.plus(rendicion.saldo);
    }
  }
  return total;
}

export const LARGO_RENDICION_GASTO = {
  concepto: 120,
  detalle: 300,
  nombreAbonado: 120,
  observaciones: 1000,
} as const;

/** Estados en los que el servicio todavía no se ejecuta. */
const ESTADOS_SIN_EJECUTAR: readonly EstadoServicio[] = [
  'PENDIENTE',
  'PROGRAMADO',
  'REPROGRAMADO',
  'OBSERVADO',
];

/**
 * Si se pueden anticipar gastos (REQ-140): el servicio está vigente y no se inició. Una vez
 * iniciado, los gastos se registran en su día.
 */
export function admiteGastosPrevistos(servicio: {
  estado: EstadoServicio;
  inicioReal?: string | Date | null;
  anuladoEn: string | Date | null;
}): boolean {
  return (
    !servicio.anuladoEn && !servicio.inicioReal && ESTADOS_SIN_EJECUTAR.includes(servicio.estado)
  );
}

/**
 * Tipos que se pueden anticipar: todos menos las horas-hombre, que ya van en la prevalorización
 * y toman su costo y su moneda del perfil.
 */
export const TIPOS_GASTO_PREVISTO: readonly Exclude<TipoGastoDia, 'HORAS_HOMBRE'>[] =
  TIPOS_GASTO_DIA.filter((tipo) => tipo !== 'HORAS_HOMBRE');
