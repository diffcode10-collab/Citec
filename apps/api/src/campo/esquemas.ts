import { MAXIMO_DESCRIPCION_FOTO } from '@citec/shared';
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

/** Historial de la app (REQ-159): por instalación, cliente, acta o actividad. */
export const filtroHistorial = z.object({
  q: z.string().trim().max(100).optional(),
  pagina: z.coerce.number().int().min(1).default(1),
  porPagina: z.coerce.number().int().min(1).max(50).default(20),
});
export type FiltroHistorial = z.infer<typeof filtroHistorial>;

/**
 * Operaciones que la app de campo envía como JSON (REQ-101, REQ-103 a REQ-105, REQ-148, REQ-151).
 * `TRABAJO` ya no sale de la app: se acepta por los teléfonos con una versión anterior.
 */
export const TIPOS_OPERACION = [
  'INICIAR',
  'CERRAR_DIA',
  'GASTO',
  'VIDEO',
  'PUNTO',
  'DESCRIBIR',
  'ENVIAR_INFORME',
  'OK_INTERNO',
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
  PUNTO: 'Agregar un trabajo al informe',
  DESCRIBIR: 'Corregir una descripción',
  ENVIAR_INFORME: 'Enviar el informe',
  OK_INTERNO: 'Registrar el OK dado sin señal',
  TRABAJO: 'Marcar un trabajo realizado',
  ADICIONAL: 'Informar un adicional',
  INCIDENTE: 'Reportar un incidente',
  NO_EJECUTADO: 'Cerrar como no ejecutado',
  REPROGRAMAR: 'Pedir que se reprograme',
  FOTO: 'Subir una foto',
};

/**
 * Lo que solo hace el líder: mover el día y registrar gastos. El informe (fotos, trabajos y
 * videos), los adicionales y los incidentes los llena cualquier técnico de la cuadrilla (REQ-148).
 */
export const SOLO_LIDER: ReadonlySet<TipoOperacion> = new Set([
  'INICIAR',
  'CERRAR_DIA',
  'GASTO',
  'NO_EJECUTADO',
  'REPROGRAMAR',
]);

const id = z.number('Indica un id').int().positive();

/**
 * Sobre de una operación. `id` lo genera el teléfono (UUID): identifica la acción del técnico y hace
 * que un reenvío no se aplique dos veces. `datos` se valida según el tipo al aplicarla, para que un
 * dato inválido rechace esa operación y no todo el envío.
 */
export const operacion = z.object({
  id: z.uuid('El identificador de la operación debe ser un UUID'),
  tipo: z.enum(TIPOS_OPERACION, 'Tipo de operación desconocido'),
  servicioId: id,
  diaId: id,
  /** Hora del teléfono cuando se hizo la acción (puede ser horas antes del envío). */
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

/** Lo que se ve o se hizo en la foto (REQ-148): texto escrito o dictado. Vacío equivale a nada. */
const descripcionFoto = z
  .string()
  .trim()
  .max(MAXIMO_DESCRIPCION_FOTO, `Máximo ${MAXIMO_DESCRIPCION_FOTO} caracteres`)
  .nullish()
  .transform((v) => v || null);

const deLaFoto = {
  descripcion: descripcionFoto,
  momento: z
    .enum(['ANTES', 'DESPUES'])
    .nullish()
    .transform((v) => v ?? null),
  /** Operación de la foto que esta reemplaza: la anterior sale del informe. */
  reemplazaA: z
    .uuid()
    .nullish()
    .transform((v) => v ?? null),
};

/** Foto de un casillero de la plantilla de informe (REQ-103). El archivo viaja aparte. */
export const datosFoto = z.object({ ...casillero, ...deLaFoto });

/** Foto de un trabajo que el técnico agregó: `referencia` es la operación `PUNTO` (REQ-148). */
export const datosFotoTrabajo = z.object({
  ...deLaFoto,
  referencia: z.uuid('Indica a qué trabajo pertenece la foto'),
});

const descripcionTrabajo = z
  .string('Describe el trabajo')
  .trim()
  .min(3, 'Describe el trabajo')
  .max(300, 'Máximo 300 caracteres');

/** Trabajo que la plantilla no pide y el técnico agrega al informe (REQ-148). */
export const datosPunto = z.object({ descripcion: descripcionTrabajo });

/** Corrige lo escrito en una foto, o en un trabajo agregado, por el id de su operación. */
export const datosDescribirFoto = z.object({ foto: z.uuid(), descripcion: descripcionFoto });
export const datosDescribirTrabajo = z.object({
  trabajo: z.uuid(),
  descripcion: descripcionTrabajo,
});

/** Sin señal: el analista que dio el OK del informe por teléfono (REQ-151). */
export const datosOkInterno = z.object({
  analista: z
    .string('Indica qué analista dio el OK')
    .trim()
    .min(3, 'Indica qué analista dio el OK')
    .max(120, 'Máximo 120 caracteres'),
});

/** El video no se sube: solo se marca que se grabó. */
export const datosVideo = z.object({ ...casillero, verificado: z.boolean().default(true) });

/** Partida cotizada que el líder marca como hecha (o desmarca) (REQ-104). */
export const datosTrabajo = z.object({ lineaId: id, realizado: z.boolean().default(true) });

/** Adicional que se propone desde campo: sin monto ni partida, que los pone la oficina (REQ-104). */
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

/** La oficina anota qué hizo con lo que se informó desde campo. */
export const atenderReporte = z.object({
  nota: z.string('Indica qué se hizo').trim().min(3, 'Indica qué se hizo').max(500),
});
export type AtenderReporte = z.infer<typeof atenderReporte>;

/** La oficina descarta lo que se informó desde campo, con su motivo. */
export const descartarReporte = z.object({
  motivo: z.string('Indica el motivo').trim().min(3, 'Indica el motivo').max(500),
});
export type DescartarReporte = z.infer<typeof descartarReporte>;

/** El analista devuelve el informe: qué hay que corregir (REQ-151). */
export const devolverInforme = z.object({
  motivo: z.string('Indica qué falta').trim().min(3, 'Indica qué falta').max(500),
});
export type DevolverInforme = z.infer<typeof devolverInforme>;

/** Un campo de formulario vacío equivale a «no enviado». */
const opcional = (valor: unknown) => (valor === '' || valor === undefined ? undefined : valor);

/** Campos del formulario `multipart` de `POST /campo/fotos` (llegan como texto). */
export const envioFoto = z.object({
  id: z.uuid('El identificador de la foto debe ser un UUID'),
  servicioId: z.coerce.number().int().positive(),
  diaId: z.coerce.number().int().positive(),
  /** A qué pertenece: un casillero de la lista, un trabajo agregado, un gasto o un reporte. */
  destino: z.preprocess(
    opcional,
    z.enum(['CASILLERO', 'PUNTO', 'GASTO', 'REPORTE']).default('CASILLERO'),
  ),
  /** Para `PUNTO`, `GASTO` y `REPORTE`: el id de la operación que lo registró. */
  referencia: z.preprocess(opcional, z.uuid().optional()),
  plantillaItemId: z.preprocess(opcional, z.coerce.number().int().positive().optional()),
  tanqueId: z.preprocess(opcional, z.coerce.number().int().positive().optional()),
  momento: z.preprocess(opcional, z.enum(['ANTES', 'DESPUES']).optional()),
  descripcion: z.preprocess(opcional, z.string().max(2000).optional()),
  /** Operación de la foto que esta reemplaza (REQ-148). */
  reemplazaA: z.preprocess(opcional, z.uuid().optional()),
  ocurridoEn: z.iso
    .datetime({ offset: true, error: 'La fecha y hora debe ser ISO 8601 con zona horaria' })
    .transform((v) => new Date(v)),
  latitud: z.preprocess(opcional, z.coerce.number().min(-90).max(90).optional()),
  longitud: z.preprocess(opcional, z.coerce.number().min(-180).max(180).optional()),
});
export type EnvioFoto = z.infer<typeof envioFoto>;
