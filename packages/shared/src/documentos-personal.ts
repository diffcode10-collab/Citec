/**
 * Vencimiento de los documentos del personal (REQ-111): SCTR, examen médico e inducción. Un
 * documento vencido impide programar a la persona (regla 6), así que se avisa con anticipación.
 * Código puro: «hoy» se recibe como argumento.
 */
import { semaforoFechaLimite, type FechaLimite, type SemaforoFechaLimite } from './alertas';

export const DOCUMENTOS_PERSONAL = [
  { campo: 'sctrVence', nombre: 'SCTR' },
  { campo: 'examenMedicoVence', nombre: 'Examen médico' },
  { campo: 'induccionVence', nombre: 'Inducción' },
] as const;

export type CampoDocumentoPersonal = (typeof DOCUMENTOS_PERSONAL)[number]['campo'];

/** Días de anticipación por defecto (parámetro DIAS_AVISO_DOCUMENTOS). */
export const DIAS_AVISO_DOCUMENTOS = [30, 7] as const;

export interface DocumentoPorVencer extends SemaforoFechaLimite {
  campo: CampoDocumentoPersonal;
  nombre: string;
}

/**
 * Documentos vencidos o dentro del mayor umbral, del más urgente al menos urgente. Uno sin fecha
 * registrada no avisa: no inhabilita a la persona.
 */
export function documentosPorVencer(
  fechas: Partial<Record<CampoDocumentoPersonal, FechaLimite>>,
  hoy: Date | string,
  umbrales: Iterable<number> = DIAS_AVISO_DOCUMENTOS,
): DocumentoPorVencer[] {
  const lista = [...umbrales];
  return DOCUMENTOS_PERSONAL.flatMap(({ campo, nombre }) => {
    const semaforo = semaforoFechaLimite(fechas[campo], hoy, lista);
    return semaforo && semaforo.nivel !== 'NORMAL' ? [{ campo, nombre, ...semaforo }] : [];
  }).sort((a, b) => a.dias - b.dias);
}

/**
 * `true` si hoy toca avisar por correo de este documento: el día en que cruza un umbral, el día
 * en que vence y el siguiente, ya vencido.
 */
export function tocaAvisarDocumento(dias: number, umbrales: Iterable<number>): boolean {
  return dias === 0 || dias === -1 || [...umbrales].includes(dias);
}
