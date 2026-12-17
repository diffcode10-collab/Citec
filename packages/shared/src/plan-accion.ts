import { type FechaLimite, tieneFechaLimite } from './alertas';
import type { EstadoServicio } from './estados-servicio';
import { ESTADOS_ABIERTOS } from './tablero';

/**
 * Plan de acción y escalamiento de las reprogramaciones (REQ-064, fuera del contrato).
 *
 * Cada motivo de reprogramación (catálogo MOTIVO_REPROGRAMACION) tiene un plan: categoría,
 * responsable de la acción, acción sugerida y plazo en días para reprogramar. Un servicio abierto
 * **requiere acción** si está vencido, si su programación ya pasó sin culminarse o si fue
 * reprogramado. Con varias reprogramaciones se escala: al supervisor de Solgas desde la N.ª y a
 * Gerencia desde la N.ª (parámetros, 2 y 3 por defecto).
 *
 * Código puro: sin base de datos ni reloj («hoy» llega como argumento, día de Lima).
 */

// ───────────── Plan del motivo ─────────────

export const CATEGORIAS_MOTIVO = [
  'CLIENTE_FINAL',
  'SOLGAS',
  'CITEC_INTERNO',
  'SEGURIDAD',
  'EXTERNO',
  'OTRO',
] as const;
export type CategoriaMotivo = (typeof CATEGORIAS_MOTIVO)[number];

export const NOMBRE_CATEGORIA_MOTIVO: Record<CategoriaMotivo, string> = {
  CLIENTE_FINAL: 'Cliente final',
  SOLGAS: 'Solgas',
  CITEC_INTERNO: 'CITEC interno',
  SEGURIDAD: 'Seguridad',
  EXTERNO: 'Externo',
  OTRO: 'Otro',
};

/** Plazo para reprogramar, en días calendario (el planificador usa de 2 a 7). */
export const PLAZO_MOTIVO_MIN = 1;
export const PLAZO_MOTIVO_MAX = 30;

/** Plan de acción de un motivo de reprogramación. */
export interface AccionMotivo {
  categoria: CategoriaMotivo;
  /** Quién actúa: «Coordinador CITEC», «Ejecutivo comercial Solgas»… (texto libre). */
  responsable: string;
  accionSugerida: string;
  /** Días calendario para reprogramar, desde la fecha que se movió. */
  plazoDias: number;
}

export interface MotivoConAccion {
  id: number;
  nombre: string;
  /** `null` si aún no se configuró su plan en Catálogos. */
  accion: AccionMotivo | null;
}

// ───────────── Escalamiento ─────────────

export type NivelEscalamiento = 'SUPERVISOR_SOLGAS' | 'GERENCIA';

export interface UmbralesEscalamiento {
  /** Desde esta reprogramación se escala al supervisor de Solgas (parámetro, 2). */
  supervisor: number;
  /** Desde esta reprogramación se escala a Gerencia (parámetro, 3). */
  gerencia: number;
}

export const UMBRALES_ESCALAMIENTO_POR_DEFECTO: UmbralesEscalamiento = {
  supervisor: 2,
  gerencia: 3,
};

export const TEXTO_ESCALAMIENTO: Record<NivelEscalamiento, string> = {
  SUPERVISOR_SOLGAS: 'Escalar al supervisor de Solgas',
  GERENCIA: 'Escalar a Gerencia',
};

/**
 * Nivel de escalamiento según la cantidad de reprogramaciones: Gerencia desde su umbral; si no,
 * el supervisor de Solgas desde el suyo. Un umbral 0 (o menor) no escala.
 */
export function nivelEscalamiento(
  reprogramaciones: number,
  umbrales: UmbralesEscalamiento = UMBRALES_ESCALAMIENTO_POR_DEFECTO,
): NivelEscalamiento | null {
  if (umbrales.gerencia > 0 && reprogramaciones >= umbrales.gerencia) return 'GERENCIA';
  if (umbrales.supervisor > 0 && reprogramaciones >= umbrales.supervisor) {
    return 'SUPERVISOR_SOLGAS';
  }
  return null;
}

const RANGO_ESCALAMIENTO: Record<NivelEscalamiento, number> = {
  SUPERVISOR_SOLGAS: 1,
  GERENCIA: 2,
};

/** Orden del escalamiento: sin escalamiento 0, supervisor 1, Gerencia 2. */
export function rangoEscalamiento(nivel: NivelEscalamiento | null): number {
  return nivel === null ? 0 : RANGO_ESCALAMIENTO[nivel];
}

// ───────────── Fechas ─────────────

const DIA_MS = 86_400_000;

/** `AAAA-MM-DD` de una fecha guardada como día (medianoche UTC), de un ISO o de un texto. */
const dia = (fecha: Date | string): string =>
  typeof fecha === 'string' ? fecha.slice(0, 10) : fecha.toISOString().slice(0, 10);

/** Suma (o resta) días calendario a un `AAAA-MM-DD`. */
export function sumarDias(fecha: string, dias: number): string {
  const ms = Date.parse(`${fecha.slice(0, 10)}T00:00:00.000Z`);
  if (Number.isNaN(ms)) throw new RangeError(`Fecha no válida: ${fecha}`);
  return new Date(ms + dias * DIA_MS).toISOString().slice(0, 10);
}

// ───────────── Servicios que requieren acción ─────────────

/**
 * Por qué un servicio abierto requiere acción:
 * - `VENCIDO`: su fecha límite ya pasó (los que no tienen fecha límite no vencen, REQ-054);
 * - `PROGRAMACION_VENCIDA`: programado o reprogramado con un día por trabajar ya pasado;
 * - `REPROGRAMADO`: tiene al menos una reprogramación.
 */
export const SITUACIONES_PLAN = ['VENCIDO', 'PROGRAMACION_VENCIDA', 'REPROGRAMADO'] as const;
export type SituacionPlan = (typeof SITUACIONES_PLAN)[number];

export const NOMBRE_SITUACION_PLAN: Record<SituacionPlan, string> = {
  VENCIDO: 'Vencido',
  PROGRAMACION_VENCIDA: 'Programación vencida',
  REPROGRAMADO: 'Reprogramado',
};

/** Estados con un día programado por trabajar. */
const ESTADOS_PROGRAMADOS: readonly EstadoServicio[] = ['PROGRAMADO', 'REPROGRAMADO'];

/** La última reprogramación del servicio, del historial. */
export interface UltimaReprogramacion {
  /** Día de Lima en que se registró. */
  fecha: string;
  /** Día que se movió (el que no se trabajó en su fecha); `null` si no se conoce. */
  fechaMovida: string | null;
  motivo: MotivoConAccion | null;
  /** Acción tomada o compromiso que se registró al reprogramar. */
  accionTomada: string | null;
}

export interface ServicioPlan {
  estado: EstadoServicio;
  fechaLimite: FechaLimite;
  /** Primer día por trabajar (resumen del servicio, REQ-057). */
  fechaProgramada: Date | string | null;
  reprogramaciones: number;
  ultimaReprogramacion: UltimaReprogramacion | null;
}

export interface EvaluacionPlan {
  situaciones: SituacionPlan[];
  escalamiento: NivelEscalamiento | null;
  /** Motivo de la última reprogramación; `null` si nunca se reprogramó («sin motivo»). */
  motivo: MotivoConAccion | null;
  /** El motivo existe pero aún no tiene su plan configurado en Catálogos. */
  motivoSinPlan: boolean;
  categoria: CategoriaMotivo | null;
  responsable: string | null;
  /** La del motivo; sin motivo, el paso que corresponde a la situación. */
  accionSugerida: string | null;
  plazoDias: number | null;
  /**
   * «Reprogramar a más tardar»: la fecha que no se cumplió más el plazo del motivo. Si la
   * programación ya pasó, cuenta desde ese día; si no, desde el día que movió la última
   * reprogramación. `null` sin motivo o sin plazo.
   */
  fechaMaxima: string | null;
  /** La nueva fecha (o hoy, si aún no se reprograma) pasa la fecha máxima. */
  fueraDePlazo: boolean;
}

/** Situaciones del servicio; vacío si no requiere acción (cerrado o al día). */
export function situacionesPlan(servicio: ServicioPlan, hoy: string): SituacionPlan[] {
  if (!ESTADOS_ABIERTOS.includes(servicio.estado)) return [];
  const situaciones: SituacionPlan[] = [];
  if (tieneFechaLimite(servicio.fechaLimite) && dia(servicio.fechaLimite) < hoy) {
    situaciones.push('VENCIDO');
  }
  if (
    ESTADOS_PROGRAMADOS.includes(servicio.estado) &&
    servicio.fechaProgramada !== null &&
    dia(servicio.fechaProgramada) < hoy
  ) {
    situaciones.push('PROGRAMACION_VENCIDA');
  }
  if (servicio.reprogramaciones > 0) situaciones.push('REPROGRAMADO');
  return situaciones;
}

/** Paso que se sugiere cuando aún no hay motivo de reprogramación. */
function pasoSinMotivo(situaciones: readonly SituacionPlan[], programado: boolean): string {
  if (situaciones.includes('PROGRAMACION_VENCIDA')) {
    return 'Reprogramar con el motivo y la acción tomada';
  }
  return programado
    ? 'Coordinar con Solgas: la fecha límite ya pasó'
    : 'Programar el servicio o coordinar una nueva fecha límite con Solgas';
}

/**
 * Evalúa un servicio para el plan de acción. Devuelve `null` si no requiere acción.
 * @param hoy día de Lima `AAAA-MM-DD`.
 */
export function evaluarPlanAccion(
  servicio: ServicioPlan,
  hoy: string,
  umbrales: UmbralesEscalamiento = UMBRALES_ESCALAMIENTO_POR_DEFECTO,
): EvaluacionPlan | null {
  const situaciones = situacionesPlan(servicio, hoy);
  if (situaciones.length === 0) return null;
  const ultima = servicio.ultimaReprogramacion;
  const motivo = ultima?.motivo ?? null;
  const accion = motivo?.accion ?? null;
  const programada = servicio.fechaProgramada === null ? null : dia(servicio.fechaProgramada);

  const base = situaciones.includes('PROGRAMACION_VENCIDA')
    ? programada
    : (ultima?.fechaMovida ?? ultima?.fecha ?? null);
  const fechaMaxima = accion && base ? sumarDias(base, accion.plazoDias) : null;
  const efectiva = programada !== null && programada > hoy ? programada : hoy;

  return {
    situaciones,
    escalamiento: nivelEscalamiento(servicio.reprogramaciones, umbrales),
    motivo,
    motivoSinPlan: motivo !== null && accion === null,
    categoria: accion?.categoria ?? null,
    responsable: accion?.responsable ?? null,
    accionSugerida:
      accion?.accionSugerida ?? (motivo === null ? pasoSinMotivo(situaciones, !!programada) : null),
    plazoDias: accion?.plazoDias ?? null,
    fechaMaxima,
    fueraDePlazo: fechaMaxima !== null && efectiva > fechaMaxima,
  };
}

/**
 * Orden del plan: primero lo escalado (Gerencia, luego supervisor), lo que está fuera de plazo,
 * la fecha máxima más cercana y la fecha límite más antigua; lo que no tiene fecha va al final.
 */
export function compararPlanAccion(
  a: { evaluacion: EvaluacionPlan; fechaLimite: FechaLimite },
  b: { evaluacion: EvaluacionPlan; fechaLimite: FechaLimite },
): number {
  const fecha = (valor: FechaLimite | string | null) =>
    valor === null || valor === undefined || valor === '' ? '9999-12-31' : dia(valor);
  return (
    rangoEscalamiento(b.evaluacion.escalamiento) - rangoEscalamiento(a.evaluacion.escalamiento) ||
    Number(b.evaluacion.fueraDePlazo) - Number(a.evaluacion.fueraDePlazo) ||
    fecha(a.evaluacion.fechaMaxima).localeCompare(fecha(b.evaluacion.fechaMaxima)) ||
    fecha(a.fechaLimite).localeCompare(fecha(b.fechaLimite))
  );
}

export interface TotalesPlanAccion {
  requierenAccion: number;
  reprogramadosAbiertos: number;
  /** Requieren acción y nunca se reprogramaron: aún no hay motivo ni acción sugerida. */
  sinMotivo: number;
  conEscalamiento: number;
  vencidos: number;
  programacionVencida: number;
  fueraDePlazo: number;
}

/** Totales del plan a partir de las evaluaciones (solo las que requieren acción). */
export function totalesPlanAccion(evaluaciones: readonly EvaluacionPlan[]): TotalesPlanAccion {
  const contar = (filtro: (e: EvaluacionPlan) => boolean) => evaluaciones.filter(filtro).length;
  return {
    requierenAccion: evaluaciones.length,
    reprogramadosAbiertos: contar((e) => e.situaciones.includes('REPROGRAMADO')),
    sinMotivo: contar((e) => e.motivo === null),
    conEscalamiento: contar((e) => e.escalamiento !== null),
    vencidos: contar((e) => e.situaciones.includes('VENCIDO')),
    programacionVencida: contar((e) => e.situaciones.includes('PROGRAMACION_VENCIDA')),
    fueraDePlazo: contar((e) => e.fueraDePlazo),
  };
}

// ───────────── Reprogramaciones por causa ─────────────

/** Una reprogramación (entrada del historial) con su motivo. */
export interface ReprogramacionConCausa {
  motivo: { id: number; nombre: string; categoria?: CategoriaMotivo | null } | null;
}

export interface CausaReprogramacion {
  /** `null` agrupa las reprogramaciones sin motivo (anteriores al catálogo obligatorio). */
  motivoId: number | null;
  nombre: string;
  categoria: CategoriaMotivo | null;
  cantidad: number;
}

export const TEXTO_SIN_MOTIVO = 'Sin motivo';

/** Cuenta las reprogramaciones por motivo, de mayor a menor (a igual cantidad, por nombre). */
export function reprogramacionesPorCausa(
  reprogramaciones: Iterable<ReprogramacionConCausa>,
): CausaReprogramacion[] {
  const porMotivo = new Map<number | null, CausaReprogramacion>();
  for (const { motivo } of reprogramaciones) {
    const clave = motivo?.id ?? null;
    const actual = porMotivo.get(clave);
    if (actual) actual.cantidad += 1;
    else {
      porMotivo.set(clave, {
        motivoId: clave,
        nombre: motivo?.nombre ?? TEXTO_SIN_MOTIVO,
        categoria: motivo?.categoria ?? null,
        cantidad: 1,
      });
    }
  }
  return [...porMotivo.values()].sort(
    (a, b) => b.cantidad - a.cantidad || a.nombre.localeCompare(b.nombre, 'es'),
  );
}
