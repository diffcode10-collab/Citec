import Decimal from 'decimal.js';
import { type FechaLimite, tieneFechaLimite } from './alertas';
import type { EstadoServicio } from './estados-servicio';
import type { Numero } from './valorizacion';

/**
 * Panel de inicio (REQ-042 a REQ-046): tarjetas del día, indicadores de producción, comparativa
 * por base y tendencia. Código puro: sin base de datos ni reloj («hoy» llega como argumento).
 *
 * Filtros (REQ-042, decidido por la jefatura el 01/12/2026):
 * - El **lote importado** es el filtro principal y lo aplica todo el panel (lo hace la API).
 * - El **mes** (de la fecha de asignación) es secundario: filtra los indicadores del período
 *   (Pendientes, producción, servicios por estado). Las tarjetas «de hoy» y el vencido
 *   acumulado no dependen del mes: un vencido de un mes anterior no se oculta.
 *
 * Los cancelados no cuentan en los indicadores. Montos en USD sin IGV, con aritmética decimal
 * exacta.
 */

// ───────────── Meses ─────────────

const PATRON_MES = /^\d{4}-(0[1-9]|1[0-2])$/;

/** `true` si el texto es un mes `AAAA-MM` válido. */
export function esMes(texto: string): boolean {
  return PATRON_MES.test(texto);
}

/** Mes `AAAA-MM` de una fecha `AAAA-MM-DD` (o ISO). */
export function mesDe(fecha: string): string {
  return fecha.slice(0, 7);
}

/** Suma (o resta, con `delta` negativo) meses a un `AAAA-MM`. */
export function sumarMeses(mes: string, delta: number): string {
  if (!esMes(mes)) throw new RangeError(`Mes no válido: ${mes}`);
  const [anio, numero] = mes.split('-').map(Number) as [number, number];
  const indice = anio * 12 + (numero - 1) + delta;
  const nuevoAnio = Math.floor(indice / 12);
  const nuevoMes = (indice % 12) + 1;
  return `${String(nuevoAnio).padStart(4, '0')}-${String(nuevoMes).padStart(2, '0')}`;
}

/** Los `cantidad` meses que terminan en `hasta` (incluido), del más antiguo al más reciente. */
export function mesesHasta(hasta: string, cantidad: number): string[] {
  return Array.from({ length: cantidad }, (_, i) => sumarMeses(hasta, i - cantidad + 1));
}

/** Primer día del mes y primer día del mes siguiente (`AAAA-MM-DD`), para filtrar `[desde, hasta)`. */
export function rangoDeMes(mes: string): { desde: string; hasta: string } {
  return { desde: `${mes}-01`, hasta: `${sumarMeses(mes, 1)}-01` };
}

const fmtDiaLima = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' });

/** Día calendario de Lima (`AAAA-MM-DD`) de un instante (fecha y hora). */
export function diaEnLima(instante: Date | string): string {
  const fecha = typeof instante === 'string' ? new Date(instante) : instante;
  if (Number.isNaN(fecha.getTime())) throw new RangeError(`Fecha no válida: ${String(instante)}`);
  return fmtDiaLima.format(fecha);
}

/** `AAAA-MM-DD` de una fecha guardada como día (columna `date`, medianoche UTC) o texto. */
const dia = (fecha: Date | string): string =>
  typeof fecha === 'string' ? fecha.slice(0, 10) : fecha.toISOString().slice(0, 10);

// ───────────── Tarjetas del día (REQ-043) ─────────────

/** Estados con el trabajo aún sin concluir: la fecha límite sigue en juego. */
export const ESTADOS_ABIERTOS: readonly EstadoServicio[] = [
  'PENDIENTE',
  'PROGRAMADO',
  'REPROGRAMADO',
  'OBSERVADO',
];

/** Programados para una fecha y aún sin ejecutar. */
const ESTADOS_POR_EJECUTAR: readonly EstadoServicio[] = ['PROGRAMADO', 'REPROGRAMADO'];

/** Tarjetas del panel, en el orden en que se muestran. */
export const TARJETAS_PANEL = [
  'PENDIENTES',
  'PROGRAMADOS_HOY',
  'VENCEN_HOY',
  'VENCIDOS',
  'EJECUTADOS_HOY',
] as const;
export type TarjetaPanel = (typeof TARJETAS_PANEL)[number];

/** `true` si el texto es el código de una tarjeta del panel. */
export function esTarjetaPanel(texto: string): texto is TarjetaPanel {
  return (TARJETAS_PANEL as readonly string[]).includes(texto);
}

/** Datos mínimos de un servicio para decidir en qué tarjetas cuenta. */
export interface ServicioTarjeta {
  estado: EstadoServicio;
  /** Fecha de asignación (`AAAA-MM-DD`, ISO o Date a medianoche UTC). */
  fechaAsignacion: Date | string;
  fechaProgramada: Date | string | null;
  /**
   * Días del servicio que faltan trabajar (programados o en curso, REQ-057). Si se indican,
   * «Programados para hoy» mira estos días; si no, la fecha programada (resumen del servicio).
   */
  diasPendientes?: readonly (Date | string)[];
  /** `null` mientras el analista no la registre (REQ-054). */
  fechaLimite: FechaLimite;
  /** Instante de la culminación (fecha y hora). */
  culminadoEn: Date | string | null;
}

export interface ContextoTarjetas {
  /** Día de hoy en Lima, `AAAA-MM-DD`. */
  hoy: string;
  /** Mes de asignación elegido (`AAAA-MM`) o `null` para todos los meses. */
  mes: string | null;
}

/**
 * Definición de cada tarjeta:
 * - **Pendientes**: estado «Pendiente»; si se eligió un mes, asignados en ese mes.
 * - **Programados para hoy**: programados o reprogramados con un día por trabajar hoy (REQ-057:
 *   un servicio de varios días cuenta el día que le toca, aunque su primer día haya sido antes).
 * - **Vencen hoy**: abiertos con fecha límite hoy.
 * - **Vencido acumulado**: abiertos con la fecha límite ya pasada, de todos los meses.
 * - **Ejecutados hoy**: culminados hoy (fecha de Lima de la culminación).
 *
 * Los servicios sin fecha límite (REQ-054) no cuentan como vencidos ni «vencen hoy».
 */
export function enTarjeta(
  tarjeta: TarjetaPanel,
  servicio: ServicioTarjeta,
  { hoy, mes }: ContextoTarjetas,
): boolean {
  const abierto = ESTADOS_ABIERTOS.includes(servicio.estado);
  switch (tarjeta) {
    case 'PENDIENTES':
      return (
        servicio.estado === 'PENDIENTE' &&
        (mes === null || mesDe(dia(servicio.fechaAsignacion)) === mes)
      );
    case 'PROGRAMADOS_HOY':
      if (!ESTADOS_POR_EJECUTAR.includes(servicio.estado)) return false;
      if (servicio.diasPendientes) return servicio.diasPendientes.some((d) => dia(d) === hoy);
      return servicio.fechaProgramada !== null && dia(servicio.fechaProgramada) === hoy;
    case 'VENCEN_HOY':
      return abierto && tieneFechaLimite(servicio.fechaLimite) && dia(servicio.fechaLimite) === hoy;
    case 'VENCIDOS':
      return abierto && tieneFechaLimite(servicio.fechaLimite) && dia(servicio.fechaLimite) < hoy;
    case 'EJECUTADOS_HOY':
      return (
        servicio.estado === 'EJECUTADO' &&
        servicio.culminadoEn !== null &&
        diaEnLima(servicio.culminadoEn) === hoy
      );
  }
}

export interface ResumenTarjetas {
  tarjetas: Record<TarjetaPanel, number>;
  /** Abiertos sin fecha límite: no cuentan como vencidos ni «vencen hoy» (REQ-054). */
  abiertosSinFechaLimite: number;
}

/** Cuenta los servicios de cada tarjeta. */
export function resumirTarjetas(
  servicios: readonly ServicioTarjeta[],
  contexto: ContextoTarjetas,
): ResumenTarjetas {
  const tarjetas = Object.fromEntries(TARJETAS_PANEL.map((t) => [t, 0])) as Record<
    TarjetaPanel,
    number
  >;
  let abiertosSinFechaLimite = 0;
  for (const servicio of servicios) {
    for (const tarjeta of TARJETAS_PANEL) {
      if (enTarjeta(tarjeta, servicio, contexto)) tarjetas[tarjeta] += 1;
    }
    if (ESTADOS_ABIERTOS.includes(servicio.estado) && !tieneFechaLimite(servicio.fechaLimite)) {
      abiertosSinFechaLimite += 1;
    }
  }
  return { tarjetas, abiertosSinFechaLimite };
}

// ───────────── Indicadores de producción (REQ-044 a REQ-046) ─────────────

/** Datos mínimos de un servicio para los indicadores de producción. */
export interface ServicioProduccion {
  baseId: number;
  estado: EstadoServicio;
  /** Fecha de asignación, `AAAA-MM-DD` (o ISO; se toman los 10 primeros caracteres). */
  fechaAsignacion: string;
  /** `true` si lo creó un lote de importación de Solgas (REQ-050). */
  importado: boolean;
  /** Se fija al cerrar la prevalorización como PRELIMINAR. */
  montoPreliminar: Numero | null;
  /** Se fija cuando Coordinación valida la valorización FINAL. */
  montoFinal: Numero | null;
}

/** Un indicador en cantidad de servicios y en monto (USD sin IGV, texto con 2 decimales). */
export interface Indicador {
  cantidad: number;
  montoUsd: string;
}

export interface ResumenProduccion {
  /** Servicios importados desde Solgas (con lote). Monto: el de referencia. */
  actasCargadas: Indicador;
  /** Con prevalorización PRELIMINAR (lo que se estima gastar). Monto: el preliminar. */
  prevalorizado: Indicador;
  /** Culminados (estado «Ejecutado»). Monto (el ingreso): el de referencia. */
  ejecutado: Indicador;
  /** Con valorización FINAL (lo que realmente se gastó). Monto: el final. */
  valorizado: Indicador;
  /**
   * Diferencia porcentual del valorizado frente al prevalorizado (2 decimales, con signo), de los
   * servicios que tienen ambos montos. `null` si ninguno los tiene.
   */
  diferenciaPorcentaje: string | null;
}

export interface PuntoTendencia {
  /** `AAAA-MM` */
  mes: string;
  prevalorizadoUsd: string;
  valorizadoUsd: string;
}

const dos = (valor: Decimal) => valor.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);

/**
 * Monto de referencia de un servicio: el final si ya tiene valorización FINAL; si no, el
 * preliminar; si no tiene ninguno, cero.
 */
export function montoReferencia(
  servicio: Pick<ServicioProduccion, 'montoPreliminar' | 'montoFinal'>,
) {
  return new Decimal(servicio.montoFinal ?? servicio.montoPreliminar ?? 0);
}

class Acumulador {
  cantidad = 0;
  monto = new Decimal(0);
  sumar(monto: Numero) {
    this.cantidad += 1;
    this.monto = this.monto.plus(monto);
  }
  indicador(): Indicador {
    return { cantidad: this.cantidad, montoUsd: dos(this.monto) };
  }
}

/** Resume la producción de una lista de servicios (ya filtrada por lote, período y base). */
export function resumirProduccion(servicios: readonly ServicioProduccion[]): ResumenProduccion {
  const actas = new Acumulador();
  const prevalorizado = new Acumulador();
  const ejecutado = new Acumulador();
  const valorizado = new Acumulador();
  let preliminarComparable = new Decimal(0);
  let finalComparable = new Decimal(0);
  let comparables = 0;

  for (const servicio of servicios) {
    if (servicio.estado === 'CANCELADO') continue;
    const referencia = montoReferencia(servicio);
    if (servicio.importado) actas.sumar(referencia);
    if (servicio.montoPreliminar !== null) prevalorizado.sumar(servicio.montoPreliminar);
    if (servicio.estado === 'EJECUTADO') ejecutado.sumar(referencia);
    if (servicio.montoFinal !== null) {
      valorizado.sumar(servicio.montoFinal);
      if (servicio.montoPreliminar !== null) {
        comparables += 1;
        preliminarComparable = preliminarComparable.plus(servicio.montoPreliminar);
        finalComparable = finalComparable.plus(servicio.montoFinal);
      }
    }
  }

  const diferenciaPorcentaje =
    comparables === 0 || preliminarComparable.isZero()
      ? null
      : dos(finalComparable.minus(preliminarComparable).div(preliminarComparable).times(100));

  return {
    actasCargadas: actas.indicador(),
    prevalorizado: prevalorizado.indicador(),
    ejecutado: ejecutado.indicador(),
    valorizado: valorizado.indicador(),
    diferenciaPorcentaje,
  };
}

/** Prevalorizado y valorizado de cada mes pedido, según el mes de asignación (REQ-046). */
export function tendenciaMensual(
  servicios: readonly ServicioProduccion[],
  meses: readonly string[],
): PuntoTendencia[] {
  const porMes = new Map<string, ServicioProduccion[]>(meses.map((mes) => [mes, []]));
  for (const servicio of servicios) porMes.get(mesDe(servicio.fechaAsignacion))?.push(servicio);
  return meses.map((mes) => {
    const { prevalorizado, valorizado } = resumirProduccion(porMes.get(mes) ?? []);
    return { mes, prevalorizadoUsd: prevalorizado.montoUsd, valorizadoUsd: valorizado.montoUsd };
  });
}

/** `true` si la diferencia porcentual (con signo) supera la tolerancia en valor absoluto. */
export function diferenciaFueraDeTolerancia(
  diferenciaPorcentaje: Numero | null,
  toleranciaPorcentaje: Numero,
): boolean {
  if (diferenciaPorcentaje === null) return false;
  return new Decimal(diferenciaPorcentaje).abs().gt(toleranciaPorcentaje);
}
