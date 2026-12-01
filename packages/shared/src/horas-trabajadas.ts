import Decimal from 'decimal.js';
import type { EstadoServicio } from './estados-servicio';
import { type EstadoDia, esDiaVigente } from './programacion-dias';
import type { Numero } from './valorizacion';

/**
 * Horas trabajadas por actividad (REQ-047), para el panel de inicio. Código puro.
 *
 * Decidido por la jefatura (01/12/2026): las horas trabajadas son la **suma de las horas
 * ejecutadas registradas día a día** (REQ-058), comparadas con las **estimadas al programar**
 * (REQ-057).
 *
 * - **Horas ejecutadas**: suma de `horasEjecutadas` de los días EJECUTADO no anulados.
 * - **Horas estimadas**: suma de `horasEstimadas` de los días del plan vigente (programado, en
 *   curso o ejecutado; los reprogramados y anulados quedan como historial y no suman).
 * - **Horas-hombre**: suma de las horas de los gastos HORAS_HOMBRE no anulados (personas × horas:
 *   dos técnicos 8 h son 16 horas-hombre). Las calcula quien llama, de los días vigentes.
 * - **Promedio por servicio** de cada actividad principal: solo los servicios **comparables**,
 *   los que terminaron su plan (todos sus días vigentes ejecutados) con las horas estimadas y
 *   ejecutadas registradas en cada día. Así no se compara un servicio a medias con su plan
 *   completo. La desviación es (real − estimado) / estimado × 100.
 *
 * Los servicios cancelados no cuentan, como en el resto de los indicadores del panel.
 */

/** Un día de trabajo del servicio, con lo que interesa para las horas. */
export interface DiaHoras {
  estado: EstadoDia;
  /** `true` si el día tiene fecha de anulación (además del estado ANULADO). */
  anulado?: boolean;
  horasEstimadas: Numero | null;
  horasEjecutadas: Numero | null;
}

export interface ActividadHoras {
  id: number;
  codigo: string;
  nombre: string;
}

export interface ServicioHoras {
  estado: EstadoServicio;
  actividad: ActividadHoras;
  dias: readonly DiaHoras[];
  /** Cantidades (horas) de los gastos HORAS_HOMBRE no anulados de sus días vigentes. */
  horasHombre: readonly Numero[];
}

export interface HorasActividad {
  actividad: ActividadHoras;
  /** Servicios con al menos un día ejecutado. */
  servicios: number;
  horasEjecutadas: string;
  horasEstimadas: string;
  horasHombre: string;
  /** Servicios que entran al promedio (plan terminado y con horas en cada día). */
  comparables: number;
  /** Promedios por servicio comparable (2 decimales), o `null` si no hay comparables. */
  promedioEstimadas: string | null;
  promedioEjecutadas: string | null;
  /** (real − estimado) / estimado × 100, con signo y 2 decimales. `null` sin comparables. */
  desviacionPorcentaje: string | null;
}

export interface ResumenHoras {
  horasEjecutadas: string;
  horasEstimadas: string;
  horasHombre: string;
  /** Servicios con al menos un día ejecutado. */
  serviciosConHoras: number;
  /** Actividades con horas estimadas o ejecutadas, de más a menos horas ejecutadas. */
  porActividad: HorasActividad[];
}

const dos = (valor: Decimal) => valor.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);

const vigente = (dia: DiaHoras) => !dia.anulado && esDiaVigente(dia.estado);
const ejecutado = (dia: DiaHoras) => !dia.anulado && dia.estado === 'EJECUTADO';

/** Horas de un servicio y si entra al promedio de su actividad. */
function horasDeServicio(servicio: ServicioHoras) {
  const vigentes = servicio.dias.filter(vigente);
  const ejecutados = vigentes.filter(ejecutado);
  const suma = (valores: readonly (Numero | null)[]) =>
    valores.reduce<Decimal>((total, valor) => total.plus(valor ?? 0), new Decimal(0));
  const estimadas = suma(vigentes.map((d) => d.horasEstimadas));
  const ejecutadas = suma(ejecutados.map((d) => d.horasEjecutadas));
  const comparable =
    vigentes.length > 0 &&
    ejecutados.length === vigentes.length &&
    vigentes.every((d) => d.horasEstimadas !== null && d.horasEjecutadas !== null) &&
    estimadas.gt(0);
  return {
    estimadas,
    ejecutadas,
    horasHombre: suma(servicio.horasHombre),
    conHoras: ejecutados.length > 0,
    comparable,
  };
}

class AcumuladoActividad {
  servicios = 0;
  estimadas = new Decimal(0);
  ejecutadas = new Decimal(0);
  horasHombre = new Decimal(0);
  comparables = 0;
  estimadasComparables = new Decimal(0);
  ejecutadasComparables = new Decimal(0);
  /** `true` si algún servicio tiene días en el plan o horas-hombre. */
  conDatos = false;

  constructor(readonly actividad: ActividadHoras) {}

  resultado(): HorasActividad {
    const n = this.comparables;
    return {
      actividad: this.actividad,
      servicios: this.servicios,
      horasEjecutadas: dos(this.ejecutadas),
      horasEstimadas: dos(this.estimadas),
      horasHombre: dos(this.horasHombre),
      comparables: n,
      promedioEstimadas: n === 0 ? null : dos(this.estimadasComparables.div(n)),
      promedioEjecutadas: n === 0 ? null : dos(this.ejecutadasComparables.div(n)),
      desviacionPorcentaje:
        n === 0
          ? null
          : dos(
              this.ejecutadasComparables
                .minus(this.estimadasComparables)
                .div(this.estimadasComparables)
                .times(100),
            ),
    };
  }
}

/** Resume las horas de una lista de servicios (ya filtrada por lote, mes y base). */
export function resumirHoras(servicios: readonly ServicioHoras[]): ResumenHoras {
  const porActividad = new Map<number, AcumuladoActividad>();
  let estimadas = new Decimal(0);
  let ejecutadas = new Decimal(0);
  let horasHombre = new Decimal(0);
  let serviciosConHoras = 0;

  for (const servicio of servicios) {
    if (servicio.estado === 'CANCELADO') continue;
    const horas = horasDeServicio(servicio);
    estimadas = estimadas.plus(horas.estimadas);
    ejecutadas = ejecutadas.plus(horas.ejecutadas);
    horasHombre = horasHombre.plus(horas.horasHombre);
    if (horas.conHoras) serviciosConHoras += 1;

    let acumulado = porActividad.get(servicio.actividad.id);
    if (!acumulado) {
      acumulado = new AcumuladoActividad(servicio.actividad);
      porActividad.set(servicio.actividad.id, acumulado);
    }
    acumulado.estimadas = acumulado.estimadas.plus(horas.estimadas);
    acumulado.ejecutadas = acumulado.ejecutadas.plus(horas.ejecutadas);
    acumulado.horasHombre = acumulado.horasHombre.plus(horas.horasHombre);
    if (horas.conHoras) acumulado.servicios += 1;
    if (servicio.dias.some(vigente) || servicio.horasHombre.length > 0) acumulado.conDatos = true;
    if (horas.comparable) {
      acumulado.comparables += 1;
      acumulado.estimadasComparables = acumulado.estimadasComparables.plus(horas.estimadas);
      acumulado.ejecutadasComparables = acumulado.ejecutadasComparables.plus(horas.ejecutadas);
    }
  }

  const actividades = [...porActividad.values()]
    .filter((a) => a.conDatos)
    .sort(
      (a, b) =>
        b.ejecutadas.comparedTo(a.ejecutadas) ||
        a.actividad.nombre.localeCompare(b.actividad.nombre, 'es'),
    )
    .map((a) => a.resultado());

  return {
    horasEjecutadas: dos(ejecutadas),
    horasEstimadas: dos(estimadas),
    horasHombre: dos(horasHombre),
    serviciosConHoras,
    porActividad: actividades,
  };
}
