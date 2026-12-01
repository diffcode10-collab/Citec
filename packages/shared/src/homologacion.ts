/**
 * Homologación de un servicio (REQ-056). Algunas instalaciones exigen documentación de acceso
 * antes de ingresar: el analista registra los requisitos y el SOMA (seguridad, salud ocupacional
 * y medio ambiente) los subsana y mueve el estado hasta concluir.
 *
 * Flujo: Elaborado → Pendiente de homologación → (Observado → Levantamiento de observaciones →
 * Pendiente de homologación …) → Concluido. Desde «Levantamiento» también se puede concluir.
 */
export const ESTADOS_HOMOLOGACION = [
  'ELABORADO',
  'PENDIENTE_HOMOLOGACION',
  'OBSERVADO',
  'LEVANTAMIENTO_OBSERVACIONES',
  'CONCLUIDO',
] as const;

export type EstadoHomologacion = (typeof ESTADOS_HOMOLOGACION)[number];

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
  CONCLUIDO: [],
};

/** Estados a los que se puede pasar desde `desde` (vacío si ya está concluida). */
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

export interface CambioHomologacion {
  desde: EstadoHomologacion;
  hacia: EstadoHomologacion;
  comentario?: string | null;
  /** Requisitos vigentes (sin anular) del servicio y cuántos están subsanados. */
  requisitos: { total: number; subsanados: number };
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
  if (!esTransicionHomologacionValida(desde, hacia)) {
    const posibles = TRANSICIONES[desde].map((e) => `«${NOMBRE_ESTADO_HOMOLOGACION[e]}»`);
    return (
      `No se puede pasar de «${NOMBRE_ESTADO_HOMOLOGACION[desde]}» a ` +
      `«${NOMBRE_ESTADO_HOMOLOGACION[hacia]}»` +
      (posibles.length > 0
        ? `. Desde aquí solo se puede pasar a ${posibles.join(' o ')}`
        : ': la homologación ya está concluida')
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
