import { z } from 'zod';
import { culminar } from '../ejecucion/esquemas.js';
import { cantidad, dinero, moneda } from '../tarifario/utiles.js';

export const credencialesCampo = z.object({
  usuario: z.string().min(1, 'Ingresa tu usuario').max(60),
  clave: z.string().min(1, 'Ingresa tu contraseña').max(200),
});
export type CredencialesCampo = z.infer<typeof credencialesCampo>;

export const tokenCampo = z.object({
  refreshToken: z.string().min(20, 'Sesión no válida').max(200),
});
export type TokenCampo = z.infer<typeof tokenCampo>;

export const cambioClaveCampo = z.object({
  claveActual: z.string().min(1).max(200),
  claveNueva: z.string().min(10, 'La contraseña debe tener al menos 10 caracteres').max(200),
  refreshToken: z.string().max(200).optional(),
});
export type CambioClaveCampo = z.infer<typeof cambioClaveCampo>;

/** Operaciones que la app de campo envía como JSON (REQ-101, REQ-103 a REQ-105). */
export const TIPOS_OPERACION = [
  'INICIAR',
  'CERRAR_DIA',
  'GASTO',
  'VIDEO',
  'TRABAJO',
  'ADICIONAL',
  'INCIDENTE',
  'NO_EJECUTADO',
  'REPROGRAMAR',
] as const;
/** Todas las operaciones: la foto llega aparte, con su archivo (`POST /campo/fotos`). */
export type TipoOperacion = (typeof TIPOS_OPERACION)[number] | 'FOTO';

export const NOMBRE_OPERACION: Record<TipoOperacion, string> = {
  INICIAR: 'Iniciar el día',
  CERRAR_DIA: 'Cerrar el día',
  GASTO: 'Registrar un gasto',
  VIDEO: 'Marcar un video',
  TRABAJO: 'Marcar un trabajo realizado',
  ADICIONAL: 'Informar un adicional',
  INCIDENTE: 'Reportar un incidente',
  NO_EJECUTADO: 'Cerrar como no ejecutado',
  REPROGRAMAR: 'Pedir que se reprograme',
  FOTO: 'Subir una foto',
};

const id = z.number('Indica un id').int().positive();

/**
 * Sobre de una operación. `id` lo genera el teléfono (UUID): identifica la acción del líder y hace
 * que un reenvío no se aplique dos veces. `datos` se valida según el tipo al aplicarla, para que un
 * dato inválido rechace esa operación y no todo el envío.
 */
export const operacion = z.object({
  id: z.uuid('El identificador de la operación debe ser un UUID'),
  tipo: z.enum(TIPOS_OPERACION, 'Tipo de operación desconocido'),
  servicioId: id,
  diaId: id,
  /** Hora del teléfono cuando el líder hizo la acción (puede ser horas antes del envío). */
  ocurridoEn: z.iso
    .datetime({ offset: true, error: 'La fecha y hora debe ser ISO 8601 con zona horaria' })
    .transform((v) => new Date(v)),
  latitud: z.number().min(-90).max(90).nullish(),
  longitud: z.number().min(-180).max(180).nullish(),
  datos: z.record(z.string(), z.unknown()).default({}),
});
/** Operación ya validada, venga del envío JSON o de la subida de una foto. */
export type Operacion = Omit<z.infer<typeof operacion>, 'tipo'> & { tipo: TipoOperacion };

export const envioOperaciones = z.object({
  operaciones: z
    .array(operacion)
    .min(1, 'Envía al menos una operación')
    .max(50, 'Máximo 50 operaciones por envío'),
});
export type EnvioOperaciones = z.infer<typeof envioOperaciones>;

/** Cierre del día desde la app: lo mismo que en la web, sin la hora (es `ocurridoEn`). */
export const datosCierre = culminar.omit({ fechaHora: true });

/** Quién pagó un gasto de campo, y la modalidad de rendición que le corresponde. */
export const PAGADORES = ['LIDER', 'DEPOSITO'] as const;
export const MODALIDAD_DE_PAGADOR = { LIDER: 'REEMBOLSO', DEPOSITO: 'ADELANTO' } as const;

/**
 * Gasto desde la app: el líder indica en qué gastó y cuánto (un «otro» del registro diario). Los
 * repuestos y las horas-hombre los sigue registrando el analista en la web.
 */
export const datosGasto = z.object({
  concepto: z.string('Indica el concepto').trim().min(2, 'Indica el concepto').max(120),
  detalle: z.string().trim().max(170, 'Máximo 170 caracteres').nullish(),
  monto: dinero().refine((v) => v.gt(0), 'El monto debe ser mayor que cero'),
  moneda: moneda.default('PEN'),
  /** Quién puso el dinero (REQ-105): el líder (CITEC se lo repone) o un depósito de CITEC. */
  pagador: z.enum(PAGADORES).nullish(),
});

const casillero = {
  plantillaItemId: id,
  tanqueId: id.nullish().transform((v) => v ?? null),
};

/** Foto de un casillero de la plantilla de informe (REQ-103). El archivo viaja aparte. */
export const datosFoto = z.object({
  ...casillero,
  momento: z
    .enum(['ANTES', 'DESPUES'])
    .nullish()
    .transform((v) => v ?? null),
});

/** El video no se sube: el líder solo marca que lo grabó. */
export const datosVideo = z.object({ ...casillero, verificado: z.boolean().default(true) });

/** Partida cotizada que el líder marca como hecha (o desmarca) (REQ-104). */
export const datosTrabajo = z.object({ lineaId: id, realizado: z.boolean().default(true) });

/** Adicional que el líder propone: sin monto ni partida, que los pone la oficina (REQ-104). */
export const datosAdicional = z.object({
  descripcion: z
    .string('Describe el adicional')
    .trim()
    .min(3, 'Describe el adicional')
    .max(400, 'Máximo 400 caracteres'),
  cantidad: cantidad().refine((v) => v.gt(0), 'La cantidad debe ser mayor que cero'),
});

/** Incidente en la instalación, con foto opcional (REQ-105). */
export const datosIncidente = z.object({
  descripcion: z
    .string('Describe el incidente')
    .trim()
    .min(3, 'Describe el incidente')
    .max(1000, 'Máximo 1000 caracteres'),
});

/** Por qué el día no se ejecutó o hay que reprogramarlo (REQ-105). */
export const datosSinEjecutar = z.object({
  motivo: z
    .string('Indica el motivo')
    .trim()
    .min(3, 'Indica el motivo')
    .max(1000, 'Máximo 1000 caracteres'),
});

/** La oficina anota qué hizo con lo que el líder informó. */
export const atenderReporte = z.object({
  nota: z.string('Indica qué se hizo').trim().min(3, 'Indica qué se hizo').max(500),
});
export type AtenderReporte = z.infer<typeof atenderReporte>;

/** La oficina descarta lo que el líder informó, con su motivo. */
export const descartarReporte = z.object({
  motivo: z.string('Indica el motivo').trim().min(3, 'Indica el motivo').max(500),
});
export type DescartarReporte = z.infer<typeof descartarReporte>;

/** Un campo de formulario vacío equivale a «no enviado». */
const opcional = (valor: unknown) => (valor === '' || valor === undefined ? undefined : valor);

/** Campos del formulario `multipart` de `POST /campo/fotos` (llegan como texto). */
export const envioFoto = z.object({
  id: z.uuid('El identificador de la foto debe ser un UUID'),
  servicioId: z.coerce.number().int().positive(),
  diaId: z.coerce.number().int().positive(),
  /** A qué pertenece la foto: un casillero de la lista, un gasto o un reporte. */
  destino: z.preprocess(opcional, z.enum(['CASILLERO', 'GASTO', 'REPORTE']).default('CASILLERO')),
  /** Para `GASTO` y `REPORTE`: el id de la operación que lo registró. */
  referencia: z.preprocess(opcional, z.uuid().optional()),
  plantillaItemId: z.preprocess(opcional, z.coerce.number().int().positive().optional()),
  tanqueId: z.preprocess(opcional, z.coerce.number().int().positive().optional()),
  momento: z.preprocess(opcional, z.enum(['ANTES', 'DESPUES']).optional()),
  ocurridoEn: z.iso
    .datetime({ offset: true, error: 'La fecha y hora debe ser ISO 8601 con zona horaria' })
    .transform((v) => new Date(v)),
  latitud: z.preprocess(opcional, z.coerce.number().min(-90).max(90).optional()),
  longitud: z.preprocess(opcional, z.coerce.number().min(-180).max(180).optional()),
});
export type EnvioFoto = z.infer<typeof envioFoto>;
