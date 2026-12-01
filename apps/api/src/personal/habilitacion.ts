/** Fechas de vencimiento que habilitan a una persona para ser programada (regla 6 de negocio). */
export interface FechasHabilitacion {
  sctrVence: Date | null;
  examenMedicoVence: Date | null;
  induccionVence: Date | null;
}

/** Fecha de hoy en Perú como `AAAA-MM-DD` (las fechas de vencimiento no tienen hora). */
export function hoyEnPeru(ahora: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(ahora);
}

/** `AAAA-MM-DD` de una columna `@db.Date` (Prisma la entrega a medianoche UTC). */
export function soloFecha(fecha: Date | null): string | null {
  return fecha ? fecha.toISOString().slice(0, 10) : null;
}

/**
 * Una persona está habilitada si ninguna de sus tres fechas ya venció.
 * Una fecha sin registrar no inhabilita; el día del vencimiento todavía cuenta como vigente.
 */
export function evaluarHabilitacion(
  fechas: FechasHabilitacion,
  hoy: string = hoyEnPeru(),
): { habilitado: boolean; motivosNoHabilitado: string[] } {
  const vencio = (fecha: Date | null) => fecha !== null && soloFecha(fecha)! < hoy;
  const motivosNoHabilitado: string[] = [];
  if (vencio(fechas.sctrVence)) motivosNoHabilitado.push('SCTR vencido');
  if (vencio(fechas.examenMedicoVence)) motivosNoHabilitado.push('Examen médico vencido');
  if (vencio(fechas.induccionVence)) motivosNoHabilitado.push('Inducción vencida');
  return { habilitado: motivosNoHabilitado.length === 0, motivosNoHabilitado };
}
