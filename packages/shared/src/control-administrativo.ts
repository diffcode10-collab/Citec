import Decimal from 'decimal.js';

/**
 * Control administrativo del servicio (REQ-097): reglas del módulo Administrativo. Los montos
 * están en USD, igual que la valorización. Fuera del contrato: va a la adenda (docs/16).
 */

export const STATUS_INFORME = ['PENDIENTE', 'ELABORADO'] as const;
export type StatusInforme = (typeof STATUS_INFORME)[number];
export const NOMBRE_STATUS_INFORME: Record<StatusInforme, string> = {
  PENDIENTE: 'Pendiente',
  ELABORADO: 'Elaborado',
};

export const ESTADOS_DETRACCION = ['PENDIENTE', 'PAGADO', 'NO_APLICA'] as const;
export type EstadoDetraccion = (typeof ESTADOS_DETRACCION)[number];
export const NOMBRE_ESTADO_DETRACCION: Record<EstadoDetraccion, string> = {
  PENDIENTE: 'Pendiente',
  PAGADO: 'Pagado',
  NO_APLICA: 'No aplica',
};

export type EstadoFacturacion = 'PENDIENTE' | 'FACTURADO';
export const NOMBRE_ESTADO_FACTURACION: Record<EstadoFacturacion, string> = {
  PENDIENTE: 'Pendiente',
  FACTURADO: 'Facturado',
};

export type EstadoPago = 'PENDIENTE' | 'PAGADO';
export const NOMBRE_ESTADO_PAGO: Record<EstadoPago, string> = {
  PENDIENTE: 'Pendiente',
  PAGADO: 'Pagado',
};

export type StatusDocumentoSolgas = 'SI' | 'SOLICITADO' | 'NO';
export const NOMBRE_STATUS_DOCUMENTO: Record<StatusDocumentoSolgas, string> = {
  SI: 'Sí',
  SOLICITADO: 'Solicitado',
  NO: 'No',
};

/** Estado del servicio como lo lee Administración: lo que aún no se ejecuta está «asignado». */
export type EstadoServicioAdministrativo = 'ASIGNADO' | 'EJECUTADO' | 'OBSERVADO' | 'CANCELADO';
export const NOMBRE_ESTADO_SERVICIO_ADMINISTRATIVO: Record<EstadoServicioAdministrativo, string> = {
  ASIGNADO: 'Asignado',
  EJECUTADO: 'Ejecutado',
  OBSERVADO: 'Observado',
  CANCELADO: 'Cancelado',
};

export function estadoServicioAdministrativo(estado: string): EstadoServicioAdministrativo {
  if (estado === 'EJECUTADO' || estado === 'OBSERVADO' || estado === 'CANCELADO') return estado;
  return 'ASIGNADO';
}

/** Monto con IGV, a dos decimales. `igvPorcentaje` viene de Parámetros (18 = 18 %). */
export function montoConIgv(sinIgv: Decimal.Value, igvPorcentaje: Decimal.Value): Decimal {
  return new Decimal(sinIgv)
    .times(new Decimal(igvPorcentaje).div(100).plus(1))
    .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}

/**
 * Detracción sugerida: porcentaje de Parámetros sobre el monto con IGV, redondeada al entero
 * (así se paga). Es solo una sugerencia: el analista puede escribir otro monto.
 */
export function detraccionSugerida(conIgv: Decimal.Value, porcentaje: Decimal.Value): Decimal {
  return new Decimal(conIgv)
    .times(new Decimal(porcentaje).div(100))
    .toDecimalPlaces(0, Decimal.ROUND_HALF_UP);
}

/**
 * Detracción que rige: nada si no aplica; el monto escrito por el analista si lo hay; si no, la
 * sugerida.
 */
export function detraccionVigente(datos: {
  estado: EstadoDetraccion | null;
  monto: Decimal.Value | null;
  sugerida: Decimal.Value;
}): Decimal {
  if (datos.estado === 'NO_APLICA') return new Decimal(0);
  return new Decimal(datos.monto ?? datos.sugerida);
}

/** Lo que se cobra en cuenta corriente: monto con IGV menos la detracción (aproximado). */
export function totalSinDetraccion(conIgv: Decimal.Value, detraccion: Decimal.Value): Decimal {
  return new Decimal(conIgv).minus(detraccion).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}

export function estadoFacturacion(numeroFactura: string | null | undefined): EstadoFacturacion {
  return numeroFactura?.trim() ? 'FACTURADO' : 'PENDIENTE';
}

export function estadoPago(fechaPago: string | Date | null | undefined): EstadoPago {
  return fechaPago ? 'PAGADO' : 'PENDIENTE';
}

/** Orden de compra: «Sí» con número; «Solicitado» si solo hay Solped; si no, «No». */
export function statusOrdenCompra(datos: {
  solped: string | null | undefined;
  ordenCompra: string | null | undefined;
}): StatusDocumentoSolgas {
  if (datos.ordenCompra?.trim()) return 'SI';
  return datos.solped?.trim() ? 'SOLICITADO' : 'NO';
}

export function statusHes(hes: string | null | undefined): StatusDocumentoSolgas {
  return hes?.trim() ? 'SI' : 'NO';
}

/**
 * Vencido: se culminó después de la fecha límite o, si aún no se culmina, la fecha límite ya
 * pasó. Las fechas son días `AAAA-MM-DD`. Sin fecha límite no vence.
 */
export function servicioVencido(datos: {
  fechaLimite: string | null;
  fechaCulminacion: string | null;
  hoy: string;
}): boolean {
  if (!datos.fechaLimite) return false;
  return (datos.fechaCulminacion ?? datos.hoy) > datos.fechaLimite;
}

const MESES = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Setiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
] as const;

/** Nombre del mes de un día `AAAA-MM-DD` («Setiembre»); vacío si no hay fecha. */
export function nombreMesDe(dia: string | null | undefined): string {
  if (!dia) return '';
  return MESES[Number(dia.slice(5, 7)) - 1] ?? '';
}

/** Mes como `AAAA/MM`, igual que el control en Excel; vacío si no hay fecha. */
export function periodoDe(dia: string | null | undefined): string {
  return dia ? `${dia.slice(0, 4)}/${dia.slice(5, 7)}` : '';
}

/** Largo máximo de los textos que escribe el analista. */
export const LARGO_CONTROL_ADMINISTRATIVO = {
  ot: 40,
  numeroFactura: 40,
  ordenTelebanking: 40,
  observaciones: 1000,
} as const;
