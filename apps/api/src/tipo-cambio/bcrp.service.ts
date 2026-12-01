import { Injectable } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';

/** Cotización de un día, con la fecha como `AAAA-MM-DD` y los montos como texto (4 decimales máx.). */
export interface CotizacionBcrp {
  fecha: string;
  compra: string;
  venta: string;
}

/** Falla al consultar el BCRP (red, tiempo de espera o respuesta que no se pudo interpretar). */
export class BcrpError extends Error {}

/**
 * Series diarias del BCRP: tipo de cambio del sistema bancario publicado por la SBS
 * (S/ por US$), compra y venta. Es el mismo valor que usa la SUNAT.
 */
export const SERIES_BCRP = { compra: 'PD04639PD', venta: 'PD04640PD' } as const;

const URL_BASE = 'https://estadisticas.bcrp.gob.pe/estadisticas/series/api';
const ESPERA_MS = 10_000;

const MESES: Record<string, string> = {
  ene: '01',
  feb: '02',
  mar: '03',
  abr: '04',
  may: '05',
  jun: '06',
  jul: '07',
  ago: '08',
  set: '09',
  sep: '09',
  oct: '10',
  nov: '11',
  dic: '12',
};

/**
 * Cliente de la API pública de estadísticas del BCRP.
 *
 * Comprobado con una petición real el 27/11/2026 a
 * `…/api/PD04639PD-PD04640PD/json/2026-11-16/2026-11-27/esp`:
 * - Responde 200 con `Content-Type: text/html` (no `application/json`).
 * - El cuerpo es `{"config":{"title","series":[{"name","dec"}…]},"periods":[{"name","values":[…]}…]}`.
 *   `values` sigue el orden de las series pedidas en la URL (compra, venta) y llega como texto
 *   («3.408», «3.47»).
 * - `periods[].name` es la fecha con el formato `16.Nov.26` (día.mes abreviado en español.año de
 *   dos dígitos); setiembre llega como «Set».
 * - Los días hábiles aún sin publicar llegan con «n.d.» en ambos valores; los fines de semana y
 *   feriados no aparecen. El dato se publica con uno o dos días de retraso.
 * - Después del JSON el servidor a veces agrega HTML de avisos de PHP («<br /><font…»), así que
 *   `response.json()` falla: hay que cortar el texto en el primer «<» antes de interpretar.
 * - PD04637PD / PD04638PD (interbancario compra/venta) también responden, con más de 4 decimales.
 */
@Injectable()
export class BcrpService {
  /**
   * Cotizaciones entre dos fechas `AAAA-MM-DD` (inclusive). Omite los días sin dato.
   * Lanza `BcrpError` si el servicio no responde o la respuesta no se entiende.
   */
  async obtener(fechaDesde: string, fechaHasta: string): Promise<CotizacionBcrp[]> {
    const url = `${URL_BASE}/${SERIES_BCRP.compra}-${SERIES_BCRP.venta}/json/${fechaDesde}/${fechaHasta}/esp`;

    let texto: string;
    try {
      const respuesta = await fetch(url, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(ESPERA_MS),
      });
      if (!respuesta.ok) throw new BcrpError(`El BCRP respondió ${respuesta.status}`);
      texto = await respuesta.text();
    } catch (error) {
      if (error instanceof BcrpError) throw error;
      const agotado = error instanceof Error && error.name === 'TimeoutError';
      throw new BcrpError(
        agotado
          ? `El BCRP no respondió en ${ESPERA_MS / 1000} segundos`
          : `No se pudo conectar con el BCRP: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    return interpretarRespuestaBcrp(texto);
  }
}

/** Convierte el cuerpo de la respuesta del BCRP en cotizaciones. Exportada para probarla sin red. */
export function interpretarRespuestaBcrp(texto: string): CotizacionBcrp[] {
  const corte = texto.indexOf('<');
  let cuerpo: unknown;
  try {
    cuerpo = JSON.parse(corte === -1 ? texto : texto.slice(0, corte));
  } catch {
    throw new BcrpError('La respuesta del BCRP no es un JSON válido');
  }
  const periodos = (cuerpo as { periods?: unknown } | null)?.periods;
  if (!Array.isArray(periodos)) {
    throw new BcrpError('La respuesta del BCRP no trae la lista de periodos');
  }

  const cotizaciones: CotizacionBcrp[] = [];
  for (const periodo of periodos as { name?: unknown; values?: unknown }[]) {
    const fecha = typeof periodo?.name === 'string' ? fechaBcrp(periodo.name) : null;
    const valores = Array.isArray(periodo?.values) ? periodo.values : [];
    const compra = monto(valores[0]);
    const venta = monto(valores[1]);
    // Día sin dato («n.d.») o fila que no se entiende: se omite.
    if (!fecha || !compra || !venta) continue;
    cotizaciones.push({ fecha, compra, venta });
  }
  return cotizaciones;
}

/** `16.Nov.26` → `2026-11-16`. Devuelve null si no tiene ese formato. */
function fechaBcrp(nombre: string): string | null {
  const partes = /^(\d{1,2})\.([a-záéíóú]{3})\.(\d{2}|\d{4})$/i.exec(nombre.trim());
  if (!partes) return null;
  const mes = MESES[partes[2]!.toLowerCase()];
  if (!mes) return null;
  const anio = partes[3]!.length === 2 ? `20${partes[3]}` : partes[3]!;
  return `${anio}-${mes}-${partes[1]!.padStart(2, '0')}`;
}

/** Valida el texto del monto y lo redondea a 4 decimales, sin pasar por `number`. */
function monto(valor: unknown): string | null {
  if (typeof valor !== 'string' || !/^\d{1,6}(\.\d+)?$/.test(valor.trim())) return null;
  const decimal = new Prisma.Decimal(valor.trim()).toDecimalPlaces(4);
  return decimal.gt(0) ? decimal.toString() : null;
}
