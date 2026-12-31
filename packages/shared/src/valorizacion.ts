import Decimal from 'decimal.js';

/**
 * Motor de cálculo de la valorización. Reproduce la «Ficha de control operativo» del Excel
 * de Operaciones de CITEC:
 *
 *   A. Suministros            precio = costo de compra × factor de rentabilidad
 *   B.1 Mano de obra          cantidad × precio, más el recargo horario sobre el subtotal
 *   B.2 Actividades           cantidad × tarifa del contrato
 *   B.3 Facilidades y otras actividades  cantidad × precio (la grúa se compara además con el
 *                             monto propuesto por el supervisor)
 *
 *   Total sin IGV = A + B · IGV = total × % · Total con IGV = total + IGV
 *
 * Es código puro (sin base de datos ni fechas del sistema) y usa aritmética decimal exacta.
 * Todos los resultados están en USD; los montos en soles se convierten con el tipo de cambio.
 */

export const SECCIONES = [
  'SUMINISTRO',
  'MANO_OBRA',
  'FACILIDAD',
  'ACTIVIDAD_SECUNDARIA',
  'GRUA',
  'OTRO',
] as const;
export type Seccion = (typeof SECCIONES)[number];

/**
 * Bloques con que se muestra la ficha en la pantalla, el PDF y el Excel (REQ-135). Una sección es
 * cómo se calcula y de dónde viene la línea; un bloque, dónde se ve. Toda sección está en uno solo:
 * la movilización y la grúa se ven en B.3 para que su monto nunca quede fuera de la vista.
 * `principal` es la sección de las líneas que se agregan a mano en el bloque.
 */
export const BLOQUES_FICHA = [
  { codigo: 'A', nombre: 'Suministros', principal: 'SUMINISTRO', secciones: ['SUMINISTRO'] },
  { codigo: 'B.1', nombre: 'Mano de obra', principal: 'MANO_OBRA', secciones: ['MANO_OBRA'] },
  {
    codigo: 'B.2',
    nombre: 'Actividades',
    principal: 'ACTIVIDAD_SECUNDARIA',
    secciones: ['ACTIVIDAD_SECUNDARIA'],
  },
  {
    codigo: 'B.3',
    nombre: 'Facilidades y otras actividades',
    principal: 'OTRO',
    secciones: ['FACILIDAD', 'GRUA', 'OTRO'],
  },
] as const satisfies readonly {
  codigo: string;
  nombre: string;
  principal: Seccion;
  secciones: readonly Seccion[];
}[];
export type BloqueFicha = (typeof BLOQUES_FICHA)[number];

/** Bloque en que se ve una sección. */
export function bloqueDeSeccion(seccion: Seccion): BloqueFicha {
  return BLOQUES_FICHA.find((b) => (b.secciones as readonly Seccion[]).includes(seccion))!;
}

export type MonedaCalculo = 'USD' | 'PEN';
export type Numero = Decimal.Value;

export interface LineaEntrada {
  seccion: Seccion;
  cantidad: Numero;
  /** Costo unitario para CITEC, en `moneda`. */
  costoUnitario: Numero;
  /** Precio unitario al cliente, en `moneda`. */
  precioUnitario: Numero;
  moneda?: MonedaCalculo;
  /** Moneda del costo si no es la del precio: el proveedor cobra en soles y Solgas paga en dólares. */
  monedaCosto?: MonedaCalculo | null;
  /** Si no es cobrable, suma al costo pero no al ingreso. */
  cobrable?: boolean;
  /** Si le aplica el recargo horario. Por defecto, solo a la mano de obra. */
  aplicaRecargo?: boolean;
  /** Grúa: monto total propuesto por el supervisor del cliente, en `moneda`. */
  montoPropuesto?: Numero | null;
}

export interface ParametrosCalculo {
  /** Soles por dólar. */
  tipoCambio: Numero;
  /** Recargo horario en porcentaje (20 = +20 %). */
  recargoPorcentaje?: Numero;
  /** IGV en porcentaje (18 = 18 %). */
  igvPorcentaje?: Numero;
}

export interface LineaCalculada {
  costoUsd: Decimal;
  ingresoUsd: Decimal;
  margenUsd: Decimal;
  /** Grúa: monto propuesto − costo. `null` si no hay monto propuesto. */
  rentabilidadPropuestaUsd: Decimal | null;
}

export interface ResultadoCalculo {
  lineas: LineaCalculada[];
  /** Subtotales de ingreso y costo por sección (sin el recargo). */
  secciones: Record<Seccion, { ingresoUsd: Decimal; costoUsd: Decimal }>;
  /** Recargo horario: base sobre la que se aplica y monto resultante. */
  recargo: { baseUsd: Decimal; porcentaje: Decimal; montoUsd: Decimal };
  totalSuministrosUsd: Decimal;
  totalServicioUsd: Decimal;
  /** Total al cliente sin IGV. */
  ingresoUsd: Decimal;
  costoUsd: Decimal;
  margenUsd: Decimal;
  /** Margen sobre el ingreso, en porcentaje. `null` si el ingreso es cero. */
  margenPorcentaje: Decimal | null;
  igvUsd: Decimal;
  totalUsd: Decimal;
  /** Los mismos totales en soles. */
  ingresoPen: Decimal;
  igvPen: Decimal;
  totalPen: Decimal;
}

const CERO = new Decimal(0);
const DECIMALES_LINEA = 4;
const DECIMALES_TOTAL = 2;

const redondear = (valor: Decimal, decimales: number) =>
  valor.toDecimalPlaces(decimales, Decimal.ROUND_HALF_UP);

function exigirNoNegativo(valor: Decimal, nombre: string) {
  if (!valor.isFinite() || valor.isNegative()) {
    throw new RangeError(`${nombre} debe ser un número mayor o igual a cero`);
  }
}

/** Precio de lo no contractual: costo de compra × factor de rentabilidad. */
export function precioDesdeCosto(costo: Numero, factorRentabilidad: Numero): Decimal {
  const c = new Decimal(costo);
  const f = new Decimal(factorRentabilidad);
  exigirNoNegativo(c, 'El costo');
  if (!f.isFinite() || f.lte(0))
    throw new RangeError('El factor de rentabilidad debe ser mayor que cero');
  return redondear(c.times(f), DECIMALES_LINEA);
}

export function calcularValorizacion(
  lineas: LineaEntrada[],
  parametros: ParametrosCalculo,
): ResultadoCalculo {
  const tipoCambio = new Decimal(parametros.tipoCambio);
  if (!tipoCambio.isFinite() || tipoCambio.lte(0)) {
    throw new RangeError('El tipo de cambio debe ser mayor que cero');
  }
  const recargoPct = new Decimal(parametros.recargoPorcentaje ?? 0);
  const igvPct = new Decimal(parametros.igvPorcentaje ?? 18);
  exigirNoNegativo(recargoPct, 'El recargo');
  exigirNoNegativo(igvPct, 'El IGV');

  const aUsd = (monto: Decimal, moneda: MonedaCalculo | undefined) =>
    moneda === 'PEN' ? monto.div(tipoCambio) : monto;

  const secciones = Object.fromEntries(
    SECCIONES.map((seccion) => [seccion, { ingresoUsd: CERO, costoUsd: CERO }]),
  ) as ResultadoCalculo['secciones'];

  let baseRecargo = CERO;

  const calculadas = lineas.map((linea, indice): LineaCalculada => {
    const cantidad = new Decimal(linea.cantidad);
    const costoUnitario = new Decimal(linea.costoUnitario);
    const precioUnitario = new Decimal(linea.precioUnitario);
    exigirNoNegativo(cantidad, `La cantidad de la línea ${indice + 1}`);
    exigirNoNegativo(costoUnitario, `El costo de la línea ${indice + 1}`);
    exigirNoNegativo(precioUnitario, `El precio de la línea ${indice + 1}`);

    const cobrable = linea.cobrable ?? true;
    const costoUsd = redondear(
      aUsd(cantidad.times(costoUnitario), linea.monedaCosto ?? linea.moneda),
      DECIMALES_LINEA,
    );
    const ingresoUsd = cobrable
      ? redondear(aUsd(cantidad.times(precioUnitario), linea.moneda), DECIMALES_LINEA)
      : CERO;

    const subtotal = secciones[linea.seccion];
    subtotal.costoUsd = subtotal.costoUsd.plus(costoUsd);
    subtotal.ingresoUsd = subtotal.ingresoUsd.plus(ingresoUsd);

    if (linea.aplicaRecargo ?? linea.seccion === 'MANO_OBRA') {
      baseRecargo = baseRecargo.plus(ingresoUsd);
    }

    const propuesto =
      linea.montoPropuesto === null || linea.montoPropuesto === undefined
        ? null
        : redondear(aUsd(new Decimal(linea.montoPropuesto), linea.moneda), DECIMALES_LINEA);

    return {
      costoUsd,
      ingresoUsd,
      margenUsd: ingresoUsd.minus(costoUsd),
      rentabilidadPropuestaUsd: propuesto ? propuesto.minus(costoUsd) : null,
    };
  });

  const montoRecargo = redondear(baseRecargo.times(recargoPct).div(100), DECIMALES_LINEA);

  const totalSuministros = secciones.SUMINISTRO.ingresoUsd;
  const totalServicio = SECCIONES.filter((s) => s !== 'SUMINISTRO')
    .reduce((suma, s) => suma.plus(secciones[s].ingresoUsd), CERO)
    .plus(montoRecargo);

  const ingresoUsd = redondear(totalSuministros.plus(totalServicio), DECIMALES_TOTAL);
  const costoUsd = redondear(
    SECCIONES.reduce((suma, s) => suma.plus(secciones[s].costoUsd), CERO),
    DECIMALES_TOTAL,
  );
  const margenUsd = ingresoUsd.minus(costoUsd);
  const igvUsd = redondear(ingresoUsd.times(igvPct).div(100), DECIMALES_TOTAL);
  const totalUsd = ingresoUsd.plus(igvUsd);

  return {
    lineas: calculadas,
    secciones,
    recargo: { baseUsd: baseRecargo, porcentaje: recargoPct, montoUsd: montoRecargo },
    totalSuministrosUsd: redondear(totalSuministros, DECIMALES_TOTAL),
    totalServicioUsd: redondear(totalServicio, DECIMALES_TOTAL),
    ingresoUsd,
    costoUsd,
    margenUsd,
    margenPorcentaje: ingresoUsd.isZero()
      ? null
      : redondear(margenUsd.div(ingresoUsd).times(100), DECIMALES_TOTAL),
    igvUsd,
    totalUsd,
    ingresoPen: redondear(ingresoUsd.times(tipoCambio), DECIMALES_TOTAL),
    igvPen: redondear(igvUsd.times(tipoCambio), DECIMALES_TOTAL),
    totalPen: redondear(totalUsd.times(tipoCambio), DECIMALES_TOTAL),
  };
}

/**
 * Diferencias de control (regla 5):
 * Δ1 = final − preliminar, Δ2 = presentado − final, Δ3 = aprobado − presentado.
 * Devuelve `null` en la diferencia cuyo par de montos aún no existe.
 */
export function calcularDiferencias(montos: {
  preliminar?: Numero | null;
  final?: Numero | null;
  presentado?: Numero | null;
  aprobado?: Numero | null;
}): { d1: Decimal | null; d2: Decimal | null; d3: Decimal | null } {
  const resta = (a?: Numero | null, b?: Numero | null) =>
    a === null || a === undefined || b === null || b === undefined ? null : new Decimal(a).minus(b);
  return {
    d1: resta(montos.final, montos.preliminar),
    d2: resta(montos.presentado, montos.final),
    d3: resta(montos.aprobado, montos.presentado),
  };
}

/** Indica si la variación entre el monto preliminar y el final supera la tolerancia (en %). */
export function superaTolerancia(
  preliminar: Numero,
  final: Numero,
  toleranciaPorcentaje: Numero,
): boolean {
  const base = new Decimal(preliminar);
  const diferencia = new Decimal(final).minus(base).abs();
  if (base.isZero()) return !diferencia.isZero();
  return diferencia.div(base).times(100).gt(toleranciaPorcentaje);
}

/**
 * Por qué una versión de la valorización no se puede eliminar (REQ-142), o `null` si se puede.
 * Se eliminan las que sobran: nunca lo validado, lo que ya tiene trabajo real detrás ni la
 * preliminar que otra regla necesita (R1 para programar y ejecutar; R5 para comparar).
 */
export function motivoNoEliminarVersion({
  version,
  hayPosteriores,
  tieneRegistroDiario,
  tieneTrabajoCampo,
  servicio,
}: {
  version: { estado: string };
  /** Hay versiones con número mayor. */
  hayPosteriores: boolean;
  /** Alguna línea viene de un gasto de un día trabajado. */
  tieneRegistroDiario: boolean;
  /** El líder marcó actividades de esta versión desde la app. */
  tieneTrabajoCampo: boolean;
  servicio: {
    estado: string;
    inicioReal: string | Date | null;
    anuladoEn: string | Date | null;
    montoPresentado: { toString(): string } | null;
  };
}): string | null {
  if (servicio.anuladoEn) return 'El servicio está anulado';
  if (servicio.montoPresentado !== null) return 'El servicio ya tiene monto presentado a Solgas';
  if (version.estado === 'POR_VALIDAR') {
    return 'Espera la validación de Coordinación; si la observa, se podrá eliminar';
  }
  if (!['BORRADOR', 'PRELIMINAR', 'EN_ACTUALIZACION', 'OBSERVADA'].includes(version.estado)) {
    return 'Coordinación ya la validó como final';
  }
  if (tieneRegistroDiario) return 'Tiene gastos registrados en los días trabajados';
  if (tieneTrabajoCampo) return 'El líder ya marcó actividades de esta versión desde la app';
  if (version.estado !== 'PRELIMINAR') return null;
  if (hayPosteriores) {
    return 'Las versiones posteriores se comparan con la preliminar; elimina primero las posteriores';
  }
  if (servicio.inicioReal || servicio.estado === 'EJECUTADO') {
    return 'El servicio ya se inició y necesita su prevalorización cerrada (regla R1)';
  }
  if (servicio.estado === 'PROGRAMADO' || servicio.estado === 'REPROGRAMADO') {
    return 'El servicio está programado y necesita su prevalorización cerrada (regla R1); quítalo primero de la programación';
  }
  return null;
}
