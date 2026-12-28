/**
 * Stock de materiales por base (REQ-067): faltante del requerimiento frente al stock de la base,
 * su valor en USD, la marca «Solicitar» y el aviso de stock bajo el mínimo. Funciones puras con
 * aritmética decimal exacta; la API las usa en el requerimiento y en la lista de bajo mínimo.
 */
import Decimal from 'decimal.js';

type Numero = Decimal.Value;

const D = (valor: Numero) => new Decimal(valor);

export interface EntradaFaltante {
  /** Cantidad que piden los servicios del rango en la base. */
  requerido: Numero;
  /** Stock vigente (último conteo no anulado); `null` si la base nunca contó el material. */
  stock: Numero | null;
  /** Stock mínimo de la base; `null` si no tiene. */
  minimo: Numero | null;
  /** Costo unitario vigente del material; `null` si no tiene precio. */
  costo: Numero | null;
  moneda: 'USD' | 'PEN' | null;
  /** Tipo de cambio (soles por dólar) para pasar a USD un costo en PEN. */
  tipoCambio: Numero | null;
}

export interface ResultadoFaltante {
  /** max(0, requerido − stock); sin conteo, el stock cuenta como cero. */
  faltante: Decimal;
  /** Stock que queda después de atender lo requerido (puede ser negativo). */
  saldo: Decimal;
  /** El saldo queda por debajo del mínimo de la base. */
  bajoMinimo: boolean;
  /**
   * Faltante × costo en USD, con 2 decimales; cero si no falta nada y `null` si falta y no hay
   * precio (o, en soles, tipo de cambio).
   */
  valorFaltanteUsd: Decimal | null;
  /** Hay que pedirlo: falta para el requerimiento o el saldo queda bajo el mínimo. */
  solicitar: boolean;
}

/** Costo unitario en USD: en PEN se divide por el tipo de cambio. `null` si no se puede. */
export function costoEnUsd(
  costo: Numero | null,
  moneda: 'USD' | 'PEN' | null,
  tipoCambio: Numero | null,
): Decimal | null {
  if (costo === null || moneda === null) return null;
  if (moneda === 'USD') return D(costo);
  if (tipoCambio === null || D(tipoCambio).lte(0)) return null;
  return D(costo).div(tipoCambio);
}

/**
 * Compara lo requerido con el stock de la base. Faltante = max(0, requerido − stock); el valor
 * del faltante es faltante × costo vigente en USD (redondeado a 2 decimales, mitad hacia arriba).
 * «Solicitar» se marca si hay faltante o si, atendido el requerimiento, el saldo queda bajo el
 * mínimo de la base.
 */
export function calcularFaltante(entrada: EntradaFaltante): ResultadoFaltante {
  const requerido = D(entrada.requerido);
  // Un stock negativo (salió más de lo contado, REQ-116) no aumenta lo que hay que pedir.
  const stock = Decimal.max(0, entrada.stock ?? 0);
  const saldo = stock.minus(requerido);
  const faltante = Decimal.max(0, requerido.minus(stock));
  const bajoMinimo = entrada.minimo !== null && saldo.lt(entrada.minimo);
  const unitario = costoEnUsd(entrada.costo, entrada.moneda, entrada.tipoCambio);
  const valorFaltanteUsd = faltante.isZero()
    ? new Decimal(0)
    : unitario === null
      ? null
      : faltante.times(unitario).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  return { faltante, saldo, bajoMinimo, valorFaltanteUsd, solicitar: faltante.gt(0) || bajoMinimo };
}

/**
 * Reparte el stock entre las demandas en el orden recibido (REQ-113): la primera toma lo que
 * necesita y la siguiente, lo que queda. `falta` es lo que cada una no alcanzó a cubrir.
 */
export function repartirStock<T extends { cantidad: Numero }>(
  stock: Numero,
  demandas: readonly T[],
): { demandas: (T & { falta: Decimal })[]; saldo: Decimal } {
  let saldo = Decimal.max(0, stock);
  const repartidas = demandas.map((demanda) => {
    const pedido = D(demanda.cantidad);
    const tomado = Decimal.min(saldo, pedido);
    saldo = saldo.minus(tomado);
    return { ...demanda, falta: pedido.minus(tomado) };
  });
  return { demandas: repartidas, saldo };
}

/**
 * Un material está bajo el mínimo si tiene mínimo mayor que cero y su stock vigente es menor.
 * Sin conteo, el stock cuenta como cero.
 */
export function stockBajoMinimo(stock: Numero | null, minimo: Numero | null): boolean {
  if (minimo === null || D(minimo).lte(0)) return false;
  return D(stock ?? 0).lt(minimo);
}

/**
 * Pedido sugerido (REQ-116): lo que falta para atender lo requerido y dejar el stock en su
 * mínimo. Cero si alcanza.
 */
export function pedidoSugerido(entrada: {
  requerido: Numero;
  stock: Numero | null;
  minimo: Numero | null;
}): Decimal {
  const stock = Decimal.max(0, entrada.stock ?? 0);
  return Decimal.max(
    0,
    D(entrada.requerido)
      .plus(entrada.minimo ?? 0)
      .minus(stock),
  );
}

// ───────────── Entrega de material a un servicio (REQ-116) ─────────────

export const ESTADOS_ENTREGA = ['POR_ENTREGAR', 'PARCIAL', 'ENTREGADO', 'SIN_LISTA'] as const;
export type EstadoEntrega = (typeof ESTADOS_ENTREGA)[number];

export const ETIQUETA_ENTREGA: Record<EstadoEntrega, string> = {
  POR_ENTREGAR: 'Por entregar',
  PARCIAL: 'Entrega parcial',
  ENTREGADO: 'Entregado',
  SIN_LISTA: 'Sin lista de materiales',
};

/** Cómo va la entrega de un servicio, según lo pendiente y lo ya entregado de cada material. */
export function estadoEntrega(
  lineas: readonly { pendiente: Numero; entregado: Numero }[],
): EstadoEntrega {
  if (lineas.length === 0) return 'SIN_LISTA';
  if (lineas.every((l) => D(l.pendiente).lte(0))) return 'ENTREGADO';
  return lineas.some((l) => D(l.entregado).gt(0)) ? 'PARCIAL' : 'POR_ENTREGAR';
}

export const TIPOS_MOVIMIENTO_STOCK = ['INGRESO', 'SALIDA', 'DEVOLUCION'] as const;
export type TipoMovimientoStock = (typeof TIPOS_MOVIMIENTO_STOCK)[number];

export const ETIQUETA_MOVIMIENTO_STOCK: Record<TipoMovimientoStock, string> = {
  INGRESO: 'Ingreso',
  SALIDA: 'Salida',
  DEVOLUCION: 'Devolución',
};

export interface ConteoOrdenable {
  id: number;
  /** `AAAA-MM-DD` o Date a medianoche UTC. */
  fechaConteo: string | Date;
  anulado: boolean;
}

/**
 * Conteo vigente: el no anulado con la fecha de conteo más reciente; a igual fecha, el último
 * registrado (id mayor). `null` si no hay ninguno.
 */
export function conteoVigente<T extends ConteoOrdenable>(conteos: readonly T[]): T | null {
  let vigente: T | null = null;
  for (const conteo of conteos) {
    if (conteo.anulado) continue;
    if (!vigente) {
      vigente = conteo;
      continue;
    }
    const fecha = dia(conteo.fechaConteo);
    const fechaVigente = dia(vigente.fechaConteo);
    if (fecha > fechaVigente || (fecha === fechaVigente && conteo.id > vigente.id)) {
      vigente = conteo;
    }
  }
  return vigente;
}

const dia = (fecha: string | Date) =>
  typeof fecha === 'string' ? fecha.slice(0, 10) : fecha.toISOString().slice(0, 10);
