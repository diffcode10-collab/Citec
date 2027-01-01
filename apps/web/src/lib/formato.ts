/**
 * Formatos de presentación en español (Perú). El dinero llega de la API como texto Decimal y aquí
 * solo se redondea para mostrarlo (sobre el texto, sin float); los cálculos viven en el servidor.
 */

const fechaCorta = new Intl.DateTimeFormat('es-PE', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});

const fechaHora = new Intl.DateTimeFormat('es-PE', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

const diaCalendario = new Intl.DateTimeFormat('es-PE', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  timeZone: 'UTC',
});

/**
 * Columnas `date` de la API: llegan como `AAAA-MM-DD` o como medianoche UTC. Son un día
 * calendario, así que se muestran sin convertir a la hora de Lima (que restaría un día).
 */
const DIA_CALENDARIO = /^\d{4}-\d{2}-\d{2}(T00:00:00(\.000)?Z)?$/;

/** Fecha (ISO o `AAAA-MM-DD`) como `DD/MM/AAAA`. Devuelve «—» si no hay dato. */
export function formatearFecha(valor: string | Date | null | undefined): string {
  if (!valor) return '—';
  const fecha = valor instanceof Date ? valor : new Date(valor);
  if (Number.isNaN(fecha.getTime())) return '—';
  if (typeof valor === 'string' && DIA_CALENDARIO.test(valor)) {
    return diaCalendario.format(new Date(`${valor.slice(0, 10)}T00:00:00.000Z`));
  }
  return fechaCorta.format(fecha);
}

/** Fecha y hora (ISO) como `DD/MM/AAAA HH:mm`. Devuelve «—» si no hay dato. */
export function formatearFechaHora(valor: string | Date | null | undefined): string {
  if (!valor) return '—';
  const fecha = valor instanceof Date ? valor : new Date(valor);
  if (Number.isNaN(fecha.getTime())) return '—';
  // «p. m.» no se parte en dos líneas.
  return fechaHora.format(fecha).replace(/([ap]\.)\s(m\.)/, '$1\u00a0$2');
}

/** Día de hoy en Lima como `AAAA-MM-DD` (para inputs de tipo date). */
export function hoyISO(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(new Date());
}

const DECIMAL_TEXTO = /^([+-])?(\d*)(?:\.(\d*))?$/;

/** Suma 1 a un entero sin signo escrito como texto («199» → «200»), sin pasar por float. */
function sumarUno(digitos: string): string {
  const cifras = digitos.split('');
  for (let i = cifras.length - 1; i >= 0; i--) {
    if (cifras[i] !== '9') {
      cifras[i] = String(Number(cifras[i]) + 1);
      return cifras.join('');
    }
    cifras[i] = '0';
  }
  return `1${cifras.join('')}`;
}

/**
 * Redondea un número decimal escrito como texto a `decimales` cifras (mitad hacia arriba, lejos
 * del cero, igual que `ROUND_HALF_UP` de decimal.js). Trabaja sobre los dígitos: nunca usa float.
 * Devuelve `null` si el texto no es un decimal simple (por ejemplo, notación exponencial).
 */
export function redondearDecimal(
  valor: string | number,
  decimales: number,
): { negativo: boolean; entero: string; fraccion: string } | null {
  const coincidencia = DECIMAL_TEXTO.exec(String(valor).trim());
  if (!coincidencia) return null;
  const [, signo, enteroCrudo = '', fraccionCruda = ''] = coincidencia;
  if (enteroCrudo === '' && fraccionCruda === '') return null;

  const fraccionLarga = fraccionCruda.padEnd(decimales + 1, '0');
  let digitos = (enteroCrudo || '0') + fraccionLarga.slice(0, decimales);
  if (fraccionLarga.charAt(decimales) >= '5') digitos = sumarUno(digitos);

  const corte = digitos.length - decimales;
  const entero = digitos.slice(0, corte).replace(/^0+(?=\d)/, '') || '0';
  const fraccion = digitos.slice(corte);
  const esCero = /^0*$/.test(entero + fraccion);
  return { negativo: signo === '-' && !esCero, entero, fraccion };
}

/** Separa los miles con coma, como en es-PE («1234567» → «1,234,567»). */
function conMiles(entero: string): string {
  return entero.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/**
 * Monto (texto Decimal de la API) con 2 decimales y separador de miles: «1,234.57». Redondea
 * mitad hacia arriba sobre el texto, sin convertir a float. «—» si no hay dato.
 */
export function formatearMonto(monto: string | number | null | undefined): string {
  if (monto === null || monto === undefined || monto === '') return '—';
  const r = redondearDecimal(monto, 2);
  if (!r) return String(monto);
  return `${r.negativo ? '-' : ''}${conMiles(r.entero)}.${r.fraccion}`;
}

/** Monto con su moneda («USD 1,234.57»). Redondea a 2 decimales sin pasar por float. */
export function formatearDinero(
  monto: string | number | null | undefined,
  moneda?: string | null,
): string {
  if (monto === null || monto === undefined || monto === '') return '—';
  const texto = formatearMonto(monto);
  return moneda ? `${moneda} ${texto}` : texto;
}

/**
 * Tarifa o costo unitario de un maestro con al menos 2 y hasta 4 decimales («10.5000» →
 * «10.50», «10.4567» → «10.4567»): en el tarifario se ve el valor exacto del contrato.
 */
export function formatearTarifa(
  monto: string | number | null | undefined,
  moneda?: string | null,
): string {
  if (monto === null || monto === undefined || monto === '') return '—';
  const r = redondearDecimal(monto, 4);
  if (!r) return moneda ? `${moneda} ${String(monto)}` : String(monto);
  const fraccion = r.fraccion.replace(/0{1,2}$/, '').padEnd(2, '0');
  const texto = `${r.negativo ? '-' : ''}${conMiles(r.entero)}.${fraccion}`;
  return moneda ? `${moneda} ${texto}` : texto;
}

/**
 * Cantidad (texto Decimal) con hasta 4 decimales, sin ceros sobrantes y con separador de miles:
 * «2.5000» → «2.5», «1200» → «1,200». «—» si no hay dato.
 */
export function formatearCantidad(cantidad: string | number | null | undefined): string {
  if (cantidad === null || cantidad === undefined || cantidad === '') return '—';
  const r = redondearDecimal(cantidad, 4);
  if (!r) return String(cantidad);
  const fraccion = r.fraccion.replace(/0+$/, '');
  return `${r.negativo ? '-' : ''}${conMiles(r.entero)}${fraccion ? `.${fraccion}` : ''}`;
}

const porcentaje = new Intl.NumberFormat('es-PE', { maximumFractionDigits: 1 });

/** Porcentaje ya calculado (58.3 → «58.3 %»). «—» si no hay dato. */
export function formatearPorcentaje(valor: number | null | undefined): string {
  if (valor === null || valor === undefined || !Number.isFinite(valor)) return '—';
  return `${porcentaje.format(valor)} %`;
}
