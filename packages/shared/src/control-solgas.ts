import type { Seccion } from './valorizacion';

/**
 * Control Solgas y acta de liquidación (REQ-068, fuera del contrato: adenda de la Fase 4).
 *
 * Cada servicio con valorización FINAL registra los datos de cobro de Solgas: la fecha en que se
 * envió el acta de liquidación (o el informe), el N.° de AFI o gasto, el tipo de trabajo, la
 * Solped, la orden de compra y la hoja de entrada de servicio (HES). Código puro, sin base de
 * datos.
 */

// ───────────── Datos de Solgas ─────────────

/** Campos que se registran por servicio, en el orden en que se muestran. */
export const CAMPOS_CONTROL_SOLGAS = [
  'fechaEnvio',
  'numeroAfiGasto',
  'tipoTrabajo',
  'solped',
  'ordenCompra',
  'hes',
] as const;
export type CampoControlSolgas = (typeof CAMPOS_CONTROL_SOLGAS)[number];

/** Etiqueta de cada campo para la interfaz, el PDF y la bitácora. */
export const ETIQUETAS_CONTROL_SOLGAS: Record<CampoControlSolgas, string> = {
  fechaEnvio: 'Fecha de envío del acta o informe',
  numeroAfiGasto: 'N.° de AFI o gasto',
  tipoTrabajo: 'Tipo de trabajo',
  solped: 'Solped',
  ordenCompra: 'Orden de compra',
  hes: 'Hoja de entrada (HES)',
};

/** Largo máximo de cada código de Solgas (la fecha no tiene largo). */
export const LARGO_CONTROL_SOLGAS: Record<Exclude<CampoControlSolgas, 'fechaEnvio'>, number> = {
  numeroAfiGasto: 40,
  tipoTrabajo: 120,
  solped: 40,
  ordenCompra: 40,
  hes: 40,
};

// ───────────── Estado de liquidación ─────────────

/**
 * Estado de liquidación con Solgas, del primero al último. Un servicio está en la etapa más
 * avanzada que alcanzó (cada filtro devuelve solo los de su etapa):
 *
 * - `POR_ENVIAR`: tiene valorización FINAL, no está cancelado y aún no se registra el envío, la
 *   orden de compra ni la HES.
 * - `ENVIADO`: se registró la fecha de envío del acta o informe; falta la orden de compra.
 * - `CON_ORDEN_COMPRA`: tiene orden de compra; falta la HES.
 * - `CON_HES`: tiene la hoja de entrada (HES): listo para facturar.
 */
export const ESTADOS_LIQUIDACION = [
  'POR_ENVIAR',
  'ENVIADO',
  'CON_ORDEN_COMPRA',
  'CON_HES',
] as const;
export type EstadoLiquidacion = (typeof ESTADOS_LIQUIDACION)[number];

export const ETIQUETAS_LIQUIDACION: Record<EstadoLiquidacion, string> = {
  POR_ENVIAR: 'Por enviar',
  ENVIADO: 'Enviado',
  CON_ORDEN_COMPRA: 'Con orden de compra',
  CON_HES: 'Con HES',
};

export function esEstadoLiquidacion(valor: unknown): valor is EstadoLiquidacion {
  return typeof valor === 'string' && (ESTADOS_LIQUIDACION as readonly string[]).includes(valor);
}

export interface DatosLiquidacion {
  /** `true` si el servicio tiene valorización FINAL (monto final registrado). */
  valorizado: boolean;
  /** Un servicio cancelado no tiene acta por enviar. */
  cancelado?: boolean;
  fechaEnvio?: Date | string | null;
  ordenCompra?: string | null;
  hes?: string | null;
}

const conTexto = (valor: string | null | undefined) =>
  typeof valor === 'string' && valor.trim() !== '';

/**
 * Etapa de liquidación del servicio, o `null` si no tiene acta por enviar (sin valorización
 * FINAL o cancelado) ni datos de Solgas. La API filtra con la misma regla
 * (`whereEstadoLiquidacion`).
 */
export function estadoLiquidacion(datos: DatosLiquidacion): EstadoLiquidacion | null {
  if (conTexto(datos.hes)) return 'CON_HES';
  if (conTexto(datos.ordenCompra)) return 'CON_ORDEN_COMPRA';
  if (datos.fechaEnvio) return 'ENVIADO';
  return datos.valorizado && !datos.cancelado ? 'POR_ENVIAR' : null;
}

// ───────────── Acta de liquidación ─────────────

/**
 * Bloques del cuerpo del acta, en el orden del planificador de CITEC. Cada línea cobrada de la
 * versión FINAL va a uno solo:
 *
 * | Sección de la ficha | Origen de la línea | Bloque del acta |
 * |---|---|---|
 * | B.2 actividades | prevalorizada, sugerida o ajuste | Servicios (tarifa del contrato) |
 * | A. suministros | prevalorizada o sugerida | Materiales facturables |
 * | A. suministros | ajuste, adicional o registro diario | Materiales adicionales |
 * | B.3, movilización | cualquiera | Movilización |
 * | B.2 con origen adicional, B.1, grúa y otros de B.3 | cualquiera | Adicionales (con el recargo horario) |
 */
export const GRUPOS_ACTA = [
  'SERVICIOS',
  'MATERIALES',
  'MATERIALES_ADICIONALES',
  'MOVILIZACION',
  'ADICIONALES',
] as const;
export type GrupoActa = (typeof GRUPOS_ACTA)[number];

export const TITULOS_GRUPO_ACTA: Record<GrupoActa, string> = {
  SERVICIOS: 'SERVICIOS (TARIFA DEL CONTRATO)',
  MATERIALES: 'MATERIALES FACTURABLES',
  MATERIALES_ADICIONALES: 'MATERIALES ADICIONALES',
  MOVILIZACION: 'MOVILIZACIÓN',
  ADICIONALES: 'ADICIONALES',
};

/** Orígenes de una línea que ya estaban en la prevalorización (o la sugerencia aceptada). */
const ORIGENES_PREVALORIZADOS = new Set(['PREVALORIZADA', 'SUGERIDA']);

/** Bloque del acta al que va una línea de la valorización. */
export function grupoActa(seccion: Seccion, origen: string): GrupoActa {
  switch (seccion) {
    case 'ACTIVIDAD_SECUNDARIA':
      return origen === 'ADICIONAL' ? 'ADICIONALES' : 'SERVICIOS';
    case 'SUMINISTRO':
      return ORIGENES_PREVALORIZADOS.has(origen) ? 'MATERIALES' : 'MATERIALES_ADICIONALES';
    case 'FACILIDAD':
      return 'MOVILIZACION';
    default:
      return 'ADICIONALES';
  }
}

/**
 * Una línea entra en el acta solo si se cobra: es cobrable y no se marcó como no realizada.
 * Las demás no suman al total sin IGV de la versión.
 */
export function entraEnActa(linea: { cobrable: boolean; realizada?: boolean | null }): boolean {
  return linea.cobrable && linea.realizada !== false;
}
