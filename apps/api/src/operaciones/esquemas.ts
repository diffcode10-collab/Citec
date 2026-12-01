import { z } from 'zod';
import { crearServicio } from '../servicios/esquemas.js';
import { cantidad } from '../tarifario/utiles.js';

const id = z.number().int().positive();
const idConsulta = z.coerce.number().int().positive();

/** Consulta de la ayuda memoria: actividad + instalación (y el tanque del acta, si lo hay). */
export const consultaAyudaMemoria = z.object({
  actividadId: idConsulta,
  instalacionId: idConsulta,
  tanqueId: idConsulta.optional(),
});
export type ConsultaAyudaMemoria = z.infer<typeof consultaAyudaMemoria>;

/** Actividad secundaria marcada: partida de la ayuda memoria y su cantidad. */
const partidaMarcada = z.object({ partidaId: id, cantidad: cantidad() });

const partidas = z
  .array(partidaMarcada)
  .max(200, 'Demasiadas partidas en un acta')
  .refine(
    (lista) => new Set(lista.map((p) => p.partidaId)).size === lista.length,
    'Una partida aparece más de una vez',
  );

/**
 * Ficha de un servicio que ya existe (importado de Solgas, REQ-050). El tanque solo se indica
 * si el servicio aún no lo tiene (por ejemplo, porque se acaba de registrar en la instalación).
 */
const fichaExistente = z.object({
  servicioId: id,
  tanqueId: id.nullish(),
  partidas,
});

/**
 * Ficha de un acta pegada a mano: se registra el servicio con las mismas reglas que
 * «Nuevo servicio» (`crearServicio`), con la base confirmada por el usuario.
 */
const fichaNueva = crearServicio
  .pick({ codigoActa: true, actividadId: true, tanqueId: true, fechaLimite: true })
  .extend({ baseId: id, partidas });

export type FichaExistente = z.infer<typeof fichaExistente>;
export type FichaNueva = z.infer<typeof fichaNueva>;

/**
 * Cada ficha es de un servicio existente (`servicioId`) o de un acta nueva (`codigoActa`…).
 * Se elige el esquema según venga `servicioId`, para que los errores apunten al campo correcto
 * (una unión de Zod solo diría «entrada no válida»).
 */
const ficha = z.unknown().transform((valor, ctx): FichaExistente | FichaNueva => {
  const existente =
    typeof valor === 'object' &&
    valor !== null &&
    'servicioId' in valor &&
    valor.servicioId != null;
  const resultado = (existente ? fichaExistente : fichaNueva).safeParse(valor);
  if (resultado.success) return resultado.data;
  for (const issue of resultado.error.issues) {
    ctx.addIssue({ code: 'custom', message: issue.message, path: issue.path });
  }
  return z.NEVER;
});

export const crearFichas = z.object({
  /** Instalación del asistente: todas las actas deben ser suyas. */
  instalacionId: id,
  fichas: z
    .array(ficha)
    .min(1, 'Elige al menos un código de acta')
    .max(50, 'Como máximo 50 fichas a la vez')
    .refine((lista) => {
      const claves = lista.map((f) => (esFichaExistente(f) ? `s:${f.servicioId}` : f.codigoActa));
      return new Set(claves).size === claves.length;
    }, 'Un código de acta aparece más de una vez'),
});
export type CrearFichas = z.infer<typeof crearFichas>;

export function esFichaExistente(ficha: FichaExistente | FichaNueva): ficha is FichaExistente {
  return 'servicioId' in ficha;
}
