/**
 * Homologación de un servicio (REQ-056). Algunas instalaciones exigen documentación de acceso
 * antes de ingresar: el analista registra los requisitos y el SOMA (seguridad, salud ocupacional
 * y medio ambiente) los subsana y mueve el estado hasta concluir.
 *
 * Flujo: Elaborado → Pendiente de homologación → (Observado → Levantamiento de observaciones →
 * Pendiente de homologación …) → Concluido. Desde «Levantamiento» también se puede concluir.
 *
 * REQ-072: cada requisito tiene su propio estado, con el mismo flujo, y el estado de la
 * homologación se calcula con los de sus requisitos (`estadoHomologacionDesdeRequisitos`).
 * Un estado «Concluido» solo lo reabren Gerencia y Coordinación, con motivo.
 */
export const ESTADOS_HOMOLOGACION = [
  'ELABORADO',
  'PENDIENTE_HOMOLOGACION',
  'OBSERVADO',
  'LEVANTAMIENTO_OBSERVACIONES',
  'CONCLUIDO',
] as const;

export type EstadoHomologacion = (typeof ESTADOS_HOMOLOGACION)[number];

/** El requisito sigue el mismo flujo que la homologación. */
export type EstadoRequisito = EstadoHomologacion;

export const NOMBRE_ESTADO_HOMOLOGACION: Record<EstadoHomologacion, string> = {
  ELABORADO: 'Elaborado',
  PENDIENTE_HOMOLOGACION: 'Pendiente de homologación',
  OBSERVADO: 'Observado',
  LEVANTAMIENTO_OBSERVACIONES: 'Levantamiento de observaciones',
  CONCLUIDO: 'Concluido',
};

/** Estado con el que empieza un servicio al marcarse «requiere homologación». */
export const ESTADO_INICIAL_HOMOLOGACION: EstadoHomologacion = 'ELABORADO';

/** Etiqueta que muestra el servicio cuando su homologación está concluida. */
export const ETIQUETA_HOMOLOGACION_LISTA = 'Homologación lista';

const TRANSICIONES: Record<EstadoHomologacion, readonly EstadoHomologacion[]> = {
  ELABORADO: ['PENDIENTE_HOMOLOGACION'],
  PENDIENTE_HOMOLOGACION: ['OBSERVADO', 'CONCLUIDO'],
  OBSERVADO: ['LEVANTAMIENTO_OBSERVACIONES'],
  LEVANTAMIENTO_OBSERVACIONES: ['PENDIENTE_HOMOLOGACION', 'CONCLUIDO'],
  // Solo Gerencia y Coordinación reabren (con motivo): lo valida `errorCambioHomologacion`.
  CONCLUIDO: ['LEVANTAMIENTO_OBSERVACIONES'],
};

/** Estados a los que se puede pasar desde `desde` (desde «Concluido», solo reabrir). */
export function transicionesHomologacion(desde: EstadoHomologacion): readonly EstadoHomologacion[] {
  return TRANSICIONES[desde];
}

export function esTransicionHomologacionValida(
  desde: EstadoHomologacion,
  hacia: EstadoHomologacion,
): boolean {
  return TRANSICIONES[desde].includes(hacia);
}

/** Estados que exigen comentario al llegar a ellos. */
export function exigeComentarioHomologacion(hacia: EstadoHomologacion): boolean {
  return hacia === 'OBSERVADO';
}

/** Reabrir lo concluido siempre exige motivo. */
export function esReaperturaHomologacion(desde: EstadoHomologacion): boolean {
  return desde === 'CONCLUIDO';
}

export const MENSAJE_SOLO_GESTION_REABRE =
  'Lo concluido solo lo reabren Gerencia o Coordinación, con un motivo';

export interface CambioHomologacion {
  desde: EstadoHomologacion;
  hacia: EstadoHomologacion;
  comentario?: string | null;
  /** Requisitos vigentes (sin anular) del servicio y cuántos están concluidos. */
  requisitos: { total: number; subsanados: number };
  /** Gerencia o Coordinación: pueden reabrir lo concluido. */
  puedeReabrir?: boolean;
}

/**
 * Valida un cambio de estado. Devuelve el mensaje de error (en español) o `null` si procede.
 * - La transición debe ser una de las permitidas.
 * - «Observado» exige comentario (qué observó la homologación).
 * - Para enviar a homologación debe haber al menos un requisito registrado.
 * - Para concluir, todos los requisitos vigentes deben estar subsanados.
 */
export function errorCambioHomologacion(cambio: CambioHomologacion): string | null {
  const { desde, hacia, requisitos } = cambio;
  if (desde === hacia) {
    return `La homologación ya está en «${NOMBRE_ESTADO_HOMOLOGACION[desde]}»`;
  }
  if (esReaperturaHomologacion(desde)) {
    if (!cambio.puedeReabrir) return MENSAJE_SOLO_GESTION_REABRE;
    if (!esTransicionHomologacionValida(desde, hacia)) {
      return 'Una homologación concluida solo se reabre pasándola a «Levantamiento de observaciones»';
    }
    return cambio.comentario?.trim() ? null : 'Indica el motivo de la reapertura';
  }
  if (!esTransicionHomologacionValida(desde, hacia)) {
    const posibles = TRANSICIONES[desde].map((e) => `«${NOMBRE_ESTADO_HOMOLOGACION[e]}»`);
    return (
      `No se puede pasar de «${NOMBRE_ESTADO_HOMOLOGACION[desde]}» a ` +
      `«${NOMBRE_ESTADO_HOMOLOGACION[hacia]}»` +
      (posibles.length > 0 ? `. Desde aquí solo se puede pasar a ${posibles.join(' o ')}` : '')
    );
  }
  if (exigeComentarioHomologacion(hacia) && !cambio.comentario?.trim()) {
    return 'Indica qué observó la homologación: el comentario es obligatorio';
  }
  if (hacia === 'PENDIENTE_HOMOLOGACION' && requisitos.total === 0) {
    return 'Registra al menos un requisito antes de enviar a homologación';
  }
  if (hacia === 'CONCLUIDO' && requisitos.subsanados < requisitos.total) {
    const faltan = requisitos.total - requisitos.subsanados;
    return `Faltan subsanar ${faltan} requisito${faltan === 1 ? '' : 's'} antes de concluir`;
  }
  return null;
}

interface MarcaHomologacion {
  requiereHomologacion: boolean;
  estadoHomologacion: EstadoHomologacion | null;
}

/** `true` si el servicio requiere homologación y ya está concluida («Homologación lista»). */
export function homologacionLista(servicio: MarcaHomologacion): boolean {
  return servicio.requiereHomologacion && servicio.estadoHomologacion === 'CONCLUIDO';
}

/**
 * Regla de programación (REQ-056): un servicio que requiere homologación no se programa,
 * reprograma ni reasigna hasta que la homologación esté concluida.
 */
export function bloqueaProgramacionPorHomologacion(servicio: MarcaHomologacion): boolean {
  return servicio.requiereHomologacion && servicio.estadoHomologacion !== 'CONCLUIDO';
}

export const MENSAJE_HOMOLOGACION_PENDIENTE =
  'El servicio requiere homologación y aún no está concluida: no se puede programar, ' +
  'reprogramar ni reasignar hasta que el SOMA la concluya';

// ───────────── Estado propio de cada requisito (REQ-072) ─────────────

export interface CambioRequisito {
  desde: EstadoRequisito;
  hacia: EstadoRequisito;
  comentario?: string | null;
  puedeReabrir?: boolean;
}

/**
 * Valida el cambio de estado de un requisito (mismo flujo que la homologación). «Observado» y
 * reabrir un requisito concluido exigen comentario; reabrir solo lo hace Gerencia o Coordinación.
 */
export function errorCambioRequisito(cambio: CambioRequisito): string | null {
  const { desde, hacia } = cambio;
  const nombre = (e: EstadoRequisito) => `«${NOMBRE_ESTADO_HOMOLOGACION[e]}»`;
  if (desde === hacia) return `El requisito ya está en ${nombre(desde)}`;
  if (esReaperturaHomologacion(desde)) {
    if (!cambio.puedeReabrir) return MENSAJE_SOLO_GESTION_REABRE;
    if (!esTransicionHomologacionValida(desde, hacia)) {
      return 'Un requisito concluido solo se reabre pasándolo a «Levantamiento de observaciones»';
    }
    return cambio.comentario?.trim() ? null : 'Indica el motivo de la reapertura';
  }
  if (!esTransicionHomologacionValida(desde, hacia)) {
    const posibles = TRANSICIONES[desde].map(nombre);
    return `No se puede pasar de ${nombre(desde)} a ${nombre(hacia)}. Desde aquí solo se puede pasar a ${posibles.join(' o ')}`;
  }
  if (exigeComentarioHomologacion(hacia) && !cambio.comentario?.trim()) {
    return 'Indica qué se observó: el comentario es obligatorio';
  }
  return null;
}

/**
 * Estado de la homologación según el de sus requisitos vigentes (sin anular):
 * sin requisitos, Elaborado; todos Concluidos, Concluido; si no, el más urgente:
 * Observado, Levantamiento de observaciones, Pendiente de homologación o Elaborado.
 */
export function estadoHomologacionDesdeRequisitos(
  estados: readonly EstadoRequisito[],
): EstadoHomologacion {
  if (estados.length === 0) return 'ELABORADO';
  if (estados.every((e) => e === 'CONCLUIDO')) return 'CONCLUIDO';
  for (const prioridad of [
    'OBSERVADO',
    'LEVANTAMIENTO_OBSERVACIONES',
    'PENDIENTE_HOMOLOGACION',
  ] as const) {
    if (estados.includes(prioridad)) return prioridad;
  }
  return 'ELABORADO';
}

/**
 * Cambio manual del estado de la homologación: a qué estado pasa un requisito.
 * Devuelve `null` si ese requisito no cambia. «Concluido» no se aplica en bloque: la
 * homologación concluye sola cuando todos sus requisitos están concluidos.
 */
export function estadoRequisitoAlMoverHomologacion(
  requisito: EstadoRequisito,
  desde: EstadoHomologacion,
  hacia: EstadoHomologacion,
): EstadoRequisito | null {
  switch (hacia) {
    case 'PENDIENTE_HOMOLOGACION':
      return requisito === 'ELABORADO' || requisito === 'LEVANTAMIENTO_OBSERVACIONES'
        ? hacia
        : null;
    case 'OBSERVADO':
      return requisito === 'PENDIENTE_HOMOLOGACION' ? hacia : null;
    case 'LEVANTAMIENTO_OBSERVACIONES':
      // Reabrir la homologación concluida reabre sus requisitos concluidos.
      return requisito === 'OBSERVADO' || (desde === 'CONCLUIDO' && requisito === 'CONCLUIDO')
        ? hacia
        : null;
    default:
      return null;
  }
}
