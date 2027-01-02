import {
  CATEGORIAS_SEMAFORO,
  errorCodigoActa,
  ESTADOS_LIQUIDACION,
  MAX_DIAS_SERVICIO,
  normalizarCodigoActa,
} from '@citec/shared';
import { z } from 'zod';
import { EstadoHomologacion, EstadoServicio } from '../generated/prisma/enums.js';
import { accionTomada, diaReprogramado } from '../programacion/esquemas.js';

const id = z.number().int().positive();
const idConsulta = z.coerce.number().int().positive().optional();
const booleanoConsulta = z
  .enum(['true', 'false'], 'Usa true o false')
  .transform((v) => v === 'true')
  .optional();

/** Texto opcional: recorta espacios y convierte el vacío en `null`. */
const textoOpcional = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Máximo ${max} caracteres`)
    .transform((v) => (v === '' ? null : v))
    .nullish();

/** Día calendario `AAAA-MM-DD` → `Date` (medianoche UTC), como las columnas `date` de Prisma. */
const fecha = z
  .string('Indica la fecha')
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'La fecha debe tener el formato AAAA-MM-DD')
  .refine((v) => {
    const d = new Date(`${v}T00:00:00.000Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
  }, 'La fecha no existe')
  .transform((v) => new Date(`${v}T00:00:00.000Z`));

/**
 * Código de acta asignado por Solgas: llega tal cual y solo se normaliza (extremos y mayúsculas).
 * El formato no se exige; solo que no esté vacío, sin espacios y con 80 caracteres como máximo.
 */
const codigoActa = z
  .string('Indica el código de acta')
  .transform(normalizarCodigoActa)
  .superRefine((valor, ctx) => {
    const error = errorCodigoActa(valor);
    if (error) ctx.addIssue({ code: 'custom', message: error });
  });

const estadoHomologacion = z.enum(EstadoHomologacion, 'Estado de homologación no válido');

/**
 * El estado de la homologación no se edita en la ficha: lo mueve el módulo de Homologación
 * (REQ-056). Marcar «requiere homologación» lo deja en «Elaborado».
 */
export const crearServicio = z.object({
  codigoActa,
  instalacionId: id,
  /** Base del servicio. Si no se indica, se lee del código de acta o se usa la de la instalación. */
  baseId: id.optional(),
  actividadId: id,
  tanqueId: id.nullish(),
  /** Si no se indican, se leen del código de acta o se usan los de la actividad. */
  codigoServicioId: id.nullish(),
  activoActaId: id.nullish(),
  fechaAsignacion: fecha.optional(),
  /**
   * Opcional (REQ-054): Solgas asigna muchos servicios sin fecha límite y el analista la completa
   * después. Sin ella el servicio queda marcado «Sin fecha límite» y no cuenta para vencidos.
   */
  fechaLimite: fecha.nullish(),
  condicionHorariaId: id.nullish(),
  ingenieroSolgas: textoOpcional(120),
  requiereHomologacion: z.boolean().default(false),
  indicaciones: textoOpcional(2000),
  observaciones: textoOpcional(2000),
});
export type CrearServicio = z.infer<typeof crearServicio>;

export const editarServicio = z.object({
  /** REQ-071: el vínculo del servicio también se corrige al editar (queda en el historial). */
  instalacionId: id.optional(),
  baseId: id.optional(),
  actividadId: id.optional(),
  tanqueId: id.nullish(),
  fechaAsignacion: fecha.optional(),
  /**
   * Completa la fecha límite que faltaba o la cambia (queda en el historial). Una fecha límite
   * registrada no se puede dejar vacía.
   */
  fechaLimite: fecha.optional(),
  codigoActa: codigoActa.optional(),
  condicionHorariaId: id.nullish(),
  ingenieroSolgas: textoOpcional(120),
  requiereHomologacion: z.boolean().optional(),
  indicaciones: textoOpcional(2000),
  observaciones: textoOpcional(2000),
});
export type EditarServicio = z.infer<typeof editarServicio>;

/**
 * Reprograma el servicio. `dias` (REQ-161) son los días pendientes que se mueven, cada uno a su
 * nueva fecha; `fechaProgramada` sola mueve el primero que aún no empieza.
 */
export const reprogramar = z
  .object({
    fechaProgramada: fecha.optional(),
    dias: z
      .array(diaReprogramado)
      .min(1, 'Indica qué días se reprograman')
      .max(MAX_DIAS_SERVICIO, `No se pueden mover más de ${MAX_DIAS_SERVICIO} días`)
      .optional(),
    motivoId: id,
    /** REQ-064: acción tomada o compromiso (obligatoria, queda en el historial). */
    accionTomada,
    comentario: textoOpcional(500),
  })
  .refine((v) => (v.dias === undefined) !== (v.fechaProgramada === undefined), {
    message: 'Indica los días que se reprograman',
    path: ['dias'],
  });
export type Reprogramar = z.infer<typeof reprogramar>;

export const cancelar = z.object({
  motivoId: id,
  comentario: textoOpcional(500),
});
export type Cancelar = z.infer<typeof cancelar>;

export const reasignar = z.object({
  cuadrillaId: id,
  motivoId: id,
  comentario: textoOpcional(500),
});
export type Reasignar = z.infer<typeof reasignar>;

export const anular = z.object({
  motivo: z.string().trim().min(3, 'Indica el motivo').max(300),
});
export type Anular = z.infer<typeof anular>;

/** REQ-137: reactivar un servicio anulado, con su motivo. */
export const reactivar = anular;
export type Reactivar = z.infer<typeof reactivar>;

export const filtroBolsa = z.object({
  baseId: idConsulta,
  actividadId: idConsulta,
  estado: z.enum(EstadoServicio, 'Estado no válido').optional(),
  desde: fecha.optional(),
  hasta: fecha.optional(),
  /** Qué fecha filtran `desde` y `hasta`: la límite o los días programados (REQ-156). */
  porFecha: z.enum(['LIMITE', 'PROGRAMADA'], 'Fecha no válida').default('LIMITE'),
  /**
   * Solo los que se pueden programar ya: pendientes, sin cuadrilla, con la prevalorización
   * cerrada (regla R1) y sin homologación por concluir (REQ-156).
   */
  listos: booleanoConsulta,
  /** `true`: solo los que no tienen fecha límite (REQ-054); `false`: solo los que la tienen. */
  sinFechaLimite: booleanoConsulta,
  /** Servicios creados por un lote de importación de Solgas (REQ-050). */
  loteId: idConsulta,
  /** `true`: solo los que un lote marcó para revisión. */
  revisarImportacion: booleanoConsulta,
  /** `true`: solo los que tienen la base sugerida por el acta sin confirmar. */
  baseSinConfirmar: booleanoConsulta,
  /** `true`: solo los que aún no tienen ficha (ninguna versión de valorización). */
  sinFicha: booleanoConsulta,
  /** `true`: solo los que requieren homologación; `false`: solo los que no (REQ-056). */
  requiereHomologacion: booleanoConsulta,
  /** Estado de la homologación (implica que la requiere). */
  estadoHomologacion: estadoHomologacion.optional(),
  /**
   * Estado de liquidación con Solgas (REQ-068): por enviar, enviado, con orden de compra o con
   * HES. Cada servicio está en la etapa más avanzada que alcanzó.
   */
  liquidacion: z.enum(ESTADOS_LIQUIDACION, 'Estado de liquidación no válido').optional(),
  /** Categoría del semáforo (REQ-112): solo servicios abiertos. */
  semaforo: z.enum(CATEGORIAS_SEMAFORO, 'Categoría no válida').optional(),
  incluirAnulados: booleanoConsulta,
  /** `true`: solo los anulados (REQ-137). */
  soloAnulados: booleanoConsulta,
  /** Busca por código de acta, número de instalación, razón social o nombre según Solgas. */
  q: z.string().trim().max(100).optional(),
  pagina: z.coerce.number().int().min(1).default(1),
  porPagina: z.coerce.number().int().min(1).max(200).default(25),
});
export type FiltroBolsa = z.infer<typeof filtroBolsa>;

/** Confirma la base sugerida por el código de acta (REQ-050); se puede corregir al confirmarla. */
export const confirmarBase = z.object({
  baseId: id.optional(),
});
export type ConfirmarBase = z.infer<typeof confirmarBase>;
