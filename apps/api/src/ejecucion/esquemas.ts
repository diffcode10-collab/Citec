import { MAX_HORAS_DIA } from '@citec/shared';
import { z } from 'zod';
import { TipoGastoDia } from '../generated/prisma/enums.js';
import { cantidad, decimal, dinero, moneda } from '../tarifario/utiles.js';

const id = z.number('Indica un id').int().positive();

/** Fecha y hora ISO 8601 con zona (`2026-11-28T09:30:00-05:00` o `…Z`). */
const fechaHora = z.iso
  .datetime({ offset: true, error: 'La fecha y hora debe ser ISO 8601 con zona horaria' })
  .transform((v) => new Date(v));

const textoOpcional = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Máximo ${max} caracteres`)
    .transform((v) => (v === '' ? null : v))
    .nullish();

/** Día calendario `AAAA-MM-DD` → `Date` (medianoche UTC), como las columnas `date`. */
const fechaDia = z
  .string('Indica la fecha')
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'La fecha debe tener el formato AAAA-MM-DD')
  .refine((v) => {
    const d = new Date(`${v}T00:00:00.000Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
  }, 'La fecha no existe')
  .transform((v) => new Date(`${v}T00:00:00.000Z`));

// ───────────── Inicio y culminación (REQ-027) ─────────────

export const iniciar = z.object({
  /** Si no se indica, se toma la hora actual. */
  fechaHora: fechaHora.optional(),
});
export type Iniciar = z.infer<typeof iniciar>;

/** Horas ejecutadas en un día: mayores que cero y hasta 24, con 2 decimales (REQ-058). */
const horasDia = decimal(2, 2).refine(
  (v) => v.gt(0) && v.lte(MAX_HORAS_DIA),
  `Las horas ejecutadas deben ser mayores que cero y hasta ${MAX_HORAS_DIA}`,
);

export const culminar = z.object({
  fechaHora: fechaHora.optional(),
  comentario: textoOpcional(1000),
  /** REQ-125: por qué se culmina sin las fotos obligatorias. Solo se usa si falta alguna. */
  motivoSinFotos: textoOpcional(300).refine(
    (v) => !v || v.length >= 3,
    'Escribe el motivo (al menos 3 caracteres)',
  ),
  /** REQ-058: lo realizado en el día que se cierra (queda en el día y en el historial). */
  realizado: textoOpcional(2000),
  /** REQ-058: horas ejecutadas del día. Si no se indican, las que hay entre inicio y cierre. */
  horasEjecutadas: horasDia.nullish(),
  /**
   * REQ-083: odómetro del vehículo de la cuadrilla al terminar el día. Opcional; no acepta un
   * valor menor que el anterior.
   */
  odometroKm: z
    .number('Indica el odómetro')
    .int('El odómetro es un número entero de kilómetros')
    .min(0, 'No puede ser negativo')
    .max(9_999_999, 'Máximo 9 999 999 km')
    .nullish(),
});
export type Culminar = z.infer<typeof culminar>;

// ───────────── Adicionales (REQ-028) ─────────────

export const crearAdicional = z.object({
  partidaId: id.nullish(),
  descripcion: z.string('Indica la descripción').trim().min(1, 'Indica la descripción').max(400),
  cantidad: cantidad().refine((v) => v.gt(0), 'La cantidad debe ser mayor que cero'),
  /** Monto total en USD sin IGV. Obligatorio si no hay partida; con partida se calcula. */
  montoUsd: dinero().nullish(),
  motivoId: id,
  requiereAutorizacion: z.boolean('Indica si requiere autorización del cliente'),
  /** Regla R2: el adicional no se guarda sin su archivo de sustento. */
  sustentoArchivoId: z
    .number('Regla R2: adjunta el archivo de sustento del adicional')
    .int()
    .positive(),
  /** Propuesta del líder (app de campo) de la que sale el adicional (REQ-104). */
  reporteCampoId: id.nullish(),
});
export type CrearAdicional = z.infer<typeof crearAdicional>;

export const autorizarAdicional = z.object({
  autorizacionArchivoId: id.nullish(),
});
export type AutorizarAdicional = z.infer<typeof autorizarAdicional>;

export const rechazarAdicional = z.object({
  comentario: z
    .string('Indica el motivo del rechazo')
    .trim()
    .min(3, 'Indica el motivo del rechazo')
    .max(1000),
});
export type RechazarAdicional = z.infer<typeof rechazarAdicional>;

export const anular = z.object({
  motivo: z.string('Indica el motivo').trim().min(3, 'Indica el motivo').max(300),
});
export type Anular = z.infer<typeof anular>;

export const consultaAdicionales = z.object({
  incluirAnulados: z
    .enum(['true', 'false'], 'Usa true o false')
    .transform((v) => v === 'true')
    .optional(),
});
export type ConsultaAdicionales = z.infer<typeof consultaAdicionales>;

// ───────────── Requerimiento de materiales (REQ-030) ─────────────

export const consultaRequerimiento = z
  .object({
    baseId: z.coerce.number().int().positive().optional(),
    desde: fechaDia,
    hasta: fechaDia,
  })
  .refine((v) => v.desde <= v.hasta, {
    message: '«desde» no puede ser posterior a «hasta»',
    path: ['hasta'],
  })
  .refine((v) => v.hasta.getTime() - v.desde.getTime() <= 366 * 24 * 60 * 60 * 1000, {
    message: 'El rango no puede superar un año',
    path: ['hasta'],
  });
export type ConsultaRequerimiento = z.infer<typeof consultaRequerimiento>;

// ───────────── Registro diario (REQ-058) ─────────────

export const registrarGasto = z
  .object({
    tipo: z.enum(TipoGastoDia, 'Indica el tipo de gasto'),
    /** Horas-hombre: quién trabajó (propone el perfil de la persona). */
    personaId: id.nullish(),
    /** Horas-hombre: perfil de mano de obra (su costo queda congelado en el gasto). */
    perfilId: id.nullish(),
    /** Repuesto: material (su precio vigente en la fecha del día). */
    materialId: id.nullish(),
    /** Grúa u otros: tipo del catálogo TIPO_OTRO. */
    tipoOtroId: id.nullish(),
    descripcion: textoOpcional(300),
    unidad: textoOpcional(20),
    cantidad: cantidad().refine((v) => v.gt(0), 'La cantidad debe ser mayor que cero'),
    /** Si no se indica: el del perfil o el precio vigente del material. */
    costoUnitario: dinero().nullish(),
    moneda: moneda.nullish(),
    /** Por defecto: horas-hombre y movilización sí; repuesto según el material; grúa y otros no. */
    cobrable: z.boolean().nullish(),
    /** Archivo de sustento ya subido a los documentos del servicio. */
    archivoId: id.nullish(),
    /** REQ-140: gasto previsto que este concreta; conserva su depósito y sus comprobantes. */
    previstoId: id.nullish(),
  })
  .superRefine((g, ctx) => {
    const falta = (campo: string, mensaje: string) =>
      ctx.addIssue({ code: 'custom', path: [campo], message: mensaje });
    if (g.tipo === 'HORAS_HOMBRE') {
      if (!g.perfilId && !g.personaId) falta('perfilId', 'Indica el perfil o la persona');
      if (g.cantidad.gt(MAX_HORAS_DIA)) {
        falta('cantidad', `Las horas-hombre de una persona no pasan de ${MAX_HORAS_DIA} por día`);
      }
    }
    if (g.tipo === 'REPUESTO' && !g.materialId) falta('materialId', 'Indica el material');
    if (g.tipo === 'MOVILIZACION' || g.tipo === 'GRUA' || g.tipo === 'OTRO') {
      if (!g.descripcion) falta('descripcion', 'Indica la descripción');
      if (!g.costoUnitario) falta('costoUnitario', 'Indica el costo unitario');
    }
    // «Ningún otro se registra sin costo»: grúa y otros exigen un costo mayor que cero.
    if ((g.tipo === 'GRUA' || g.tipo === 'OTRO') && g.costoUnitario?.lte(0)) {
      falta('costoUnitario', 'La grúa y los otros deben registrar un costo mayor que cero');
    }
  });
export type RegistrarGasto = z.infer<typeof registrarGasto>;
