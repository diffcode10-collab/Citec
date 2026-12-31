import { TIPOS_CONTRATACION } from '@citec/shared';
import { z } from 'zod';
import { SeccionLinea } from '../generated/prisma/enums.js';
import { cantidad, dinero, moneda } from '../tarifario/utiles.js';

const id = z.number().int().positive();

const fechaDia = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'La fecha debe tener el formato AAAA-MM-DD')
  .refine((v) => {
    const d = new Date(`${v}T00:00:00.000Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
  }, 'La fecha no existe')
  .transform((v) => new Date(`${v}T00:00:00.000Z`));

const seccion = z.enum(SeccionLinea, 'Sección de la línea no válida');

const textoOpcional = (maximo: number) =>
  z
    .string()
    .trim()
    .max(maximo, `Máximo ${maximo} caracteres`)
    .transform((v) => v || null)
    .nullish();

/** Lo que se contrata a un tercero en B.3 (REQ-147). Nada de esto lo ve Solgas. */
const contratacion = {
  tipoContratacion: z.enum(TIPOS_CONTRATACION, 'Tipo de contratación no válido').nullish(),
  proveedor: textoOpcional(160),
  /** Descripción adicional. */
  detalle: textoOpcional(600),
  /** Moneda del costo, si no es la del precio. */
  monedaCosto: moneda.nullish(),
};

/** Al crear una versión se puede fijar la fecha de cálculo (tipo de cambio y tarifas de ese día). */
export const crearVersion = z.object({
  fechaCalculo: fechaDia.optional(),
});
export type CrearVersion = z.infer<typeof crearVersion>;

export const agregarLinea = z
  .object({
    ...contratacion,
    seccion,
    descripcion: z.string().trim().min(1, 'Indica la descripción').max(400),
    unidad: z.string().trim().max(20).nullish(),
    cantidad: cantidad(),
    /** Costo unitario para CITEC (en `moneda`). Se puede derivar de material/perfil/tarifa. */
    costoUnitario: dinero().optional(),
    /** Precio al cliente (en `moneda`). Si no se indica: tarifa (contractual) o costo × factor. */
    precioUnitario: dinero().optional(),
    moneda: moneda.optional(),
    cobrable: z.boolean().optional(),
    aplicaRecargo: z.boolean().optional(),
    /** Grúa: monto propuesto por el supervisor del cliente (en `moneda`). */
    montoPropuesto: dinero().nullish(),
    partidaId: id.nullish(),
    materialId: id.nullish(),
    perfilId: id.nullish(),
    tipoOtroId: id.nullish(),
  })
  .refine((l) => !l.tipoContratacion || l.seccion === 'OTRO' || l.seccion === 'GRUA', {
    path: ['tipoContratacion'],
    message: 'Lo que se contrata a un tercero va en B.3 Facilidades y otras actividades',
  });
export type AgregarLinea = z.infer<typeof agregarLinea>;

export const editarLinea = z.object({
  ...contratacion,
  descripcion: z.string().trim().min(1).max(400).optional(),
  unidad: z.string().trim().max(20).nullish(),
  cantidad: cantidad().optional(),
  costoUnitario: dinero().optional(),
  precioUnitario: dinero().optional(),
  moneda: moneda.optional(),
  cobrable: z.boolean().optional(),
  aplicaRecargo: z.boolean().optional(),
  montoPropuesto: dinero().nullish(),
});
export type EditarLinea = z.infer<typeof editarLinea>;

export const cerrarVersion = z.object({
  numeroCotizacion: z.string().trim().max(40).optional(),
});
export type CerrarVersion = z.infer<typeof cerrarVersion>;

/** Texto de una firma: vacío vuelve al valor por defecto del documento. */
const textoFirma = (maximo: number) =>
  z
    .string()
    .trim()
    .max(maximo)
    .nullish()
    .transform((valor) => (valor ? valor : null));

/** Firmas del documento de prevalorización (REQ-090). */
export const firmasVersion = z.object({
  elaboradoNombre: textoFirma(120),
  elaboradoCargo: textoFirma(80),
  revisadoNombre: textoFirma(120),
  revisadoCargo: textoFirma(80),
});
export type FirmasVersion = z.infer<typeof firmasVersion>;

// ───────────── Valorización final y validación (REQ-031) ─────────────

export const marcarRealizada = z.object({
  realizada: z.boolean({ error: 'Indica si la partida se realizó (true o false)' }),
});
export type MarcarRealizada = z.infer<typeof marcarRealizada>;

/** Texto opcional: una cadena vacía cuenta como «no viene». */
const comentarioOpcional = z
  .string()
  .trim()
  .max(1000, 'El comentario admite hasta 1000 caracteres')
  .optional()
  .transform((v) => (v ? v : undefined));

/** Motivo (catálogo MOTIVO_DIFERENCIA) y comentario: obligatorios si la diferencia no es cero. */
const sustentoDiferencia = {
  motivoId: id.nullish().transform((v) => v ?? undefined),
  comentario: comentarioOpcional,
};

export const validarVersion = z.object(sustentoDiferencia);
export type ValidarVersion = z.infer<typeof validarVersion>;

export const observarVersion = z.object({
  comentario: z
    .string({ error: 'Indica el comentario de la observación' })
    .trim()
    .min(1, 'Indica el comentario de la observación')
    .max(1000, 'El comentario admite hasta 1000 caracteres'),
});
export type ObservarVersion = z.infer<typeof observarVersion>;

export const compararVersiones = z.object({
  desde: z.coerce.number({ error: 'Indica la versión «desde»' }).int().positive(),
  hasta: z.coerce.number({ error: 'Indica la versión «hasta»' }).int().positive(),
});
export type CompararVersiones = z.infer<typeof compararVersiones>;

// ───────────── Diferencias y tolerancia (REQ-032) ─────────────

export const registrarMonto = z.object({
  /** Monto en USD sin IGV. */
  monto: dinero(),
  ...sustentoDiferencia,
});
export type RegistrarMonto = z.infer<typeof registrarMonto>;

// ───────────── Sugerencia de partidas (REQ-035) ─────────────

export const resolverSugerencias = z.object({
  items: z
    .array(
      z.object({
        sugerenciaId: id,
        aceptada: z.boolean({ error: 'Indica si se acepta la sugerencia' }),
        /** Cantidad corregida; si no viene, se usa la propuesta. */
        cantidad: cantidad().optional(),
      }),
    )
    .min(1, 'Indica al menos una sugerencia')
    .refine(
      (items) => new Set(items.map((i) => i.sugerenciaId)).size === items.length,
      'Una sugerencia aparece más de una vez',
    ),
});
export type ResolverSugerencias = z.infer<typeof resolverSugerencias>;

// ───────────── Eliminar una versión que sobra (REQ-142) ─────────────

export const eliminarVersion = z.object({
  motivo: z
    .string({ error: 'Indica el motivo' })
    .trim()
    .min(3, 'Indica el motivo (al menos 3 caracteres)')
    .max(500, 'El motivo no puede pasar de 500 caracteres'),
});
export type EliminarVersion = z.infer<typeof eliminarVersion>;
