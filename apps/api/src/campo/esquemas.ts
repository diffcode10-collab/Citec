import { z } from 'zod';
import { culminar } from '../ejecucion/esquemas.js';
import { dinero, moneda } from '../tarifario/utiles.js';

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

/** Operaciones que la app de campo envía como JSON (REQ-101, REQ-103). */
export const TIPOS_OPERACION = ['INICIAR', 'CERRAR_DIA', 'GASTO', 'VIDEO'] as const;
/** Todas las operaciones: la foto llega aparte, con su archivo (`POST /campo/fotos`). */
export type TipoOperacion = (typeof TIPOS_OPERACION)[number] | 'FOTO';

export const NOMBRE_OPERACION: Record<TipoOperacion, string> = {
  INICIAR: 'Iniciar el día',
  CERRAR_DIA: 'Cerrar el día',
  GASTO: 'Registrar un gasto',
  VIDEO: 'Marcar un video',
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

/** Un campo de formulario vacío equivale a «no enviado». */
const opcional = (valor: unknown) => (valor === '' || valor === undefined ? undefined : valor);

/** Campos del formulario `multipart` de `POST /campo/fotos` (llegan como texto). */
export const envioFoto = z.object({
  id: z.uuid('El identificador de la foto debe ser un UUID'),
  servicioId: z.coerce.number().int().positive(),
  diaId: z.coerce.number().int().positive(),
  /** A qué pertenece la foto: a un casillero de la lista o al comprobante de un gasto. */
  destino: z.preprocess(opcional, z.enum(['CASILLERO', 'GASTO']).default('CASILLERO')),
  /** Para `GASTO`: el id de la operación que registró el gasto. */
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
