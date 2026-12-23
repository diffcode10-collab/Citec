import {
  ACCESORIOS_TANQUE,
  CLAVES_CAMPO_EXPEDIENTE,
  DATOS_ACCESORIO,
  DOCUMENTOS_SUSTENTO_ACTA,
  GRUPOS_COTIZACION,
  TIPOS_ANEXO,
} from '@citec/shared';
import { z } from 'zod';

/** Sin caracteres de control (se admiten tabulación y salto de línea). */
const sinControl = (valor: string) =>
  Array.from(valor).every((c) => {
    const codigo = c.codePointAt(0)!;
    return codigo >= 0x20 || codigo === 0x09 || codigo === 0x0a || codigo === 0x0d;
  });

const texto = (maximo: number) =>
  z
    .string()
    .trim()
    .max(maximo, `Máximo ${maximo} caracteres`)
    .refine(sinControl, 'Texto no válido');

const datosAccesorio = z
  .object(Object.fromEntries(DATOS_ACCESORIO.map((d) => [d.clave, texto(d.maximo).optional()])))
  .strict();

export const accesorios = z
  .object(Object.fromEntries(ACCESORIOS_TANQUE.map((a) => [a.clave, datosAccesorio.optional()])))
  .strict();

/** Lo que el acta corrige de un tanque; lo ausente se lee del maestro. */
const tanqueActa = z
  .object({
    capacidad: texto(20).optional(),
    serie: texto(40).optional(),
    anio: texto(10).optional(),
    tipo: texto(40).optional(),
    fabricante: texto(80).optional(),
    porcentaje: texto(10).optional(),
    accesorios: accesorios.optional(),
  })
  .strict();

const claveNumerica = z.string().regex(/^\d{1,9}$/, 'Identificador no válido');
const NUMEROS_SUSTENTO = DOCUMENTOS_SUSTENTO_ACTA.map((d) => String(d.numero));

/**
 * Contenido de `expediente_acta.datos`: solo lo que el usuario corrigió o llenó a mano. Una clave
 * ausente significa «usa lo que el sistema sabe».
 */
export const datosExpediente = z
  .object({
    campos: z
      .record(z.string(), texto(400))
      .refine(
        (campos) => Object.keys(campos).every((c) => CLAVES_CAMPO_EXPEDIENTE.includes(c)),
        'Hay un campo que el acta no conoce',
      )
      .default({}),
    documentos: z
      .record(z.string(), z.boolean())
      .refine(
        (marcas) => Object.keys(marcas).every((n) => NUMEROS_SUSTENTO.includes(n)),
        'Hay un documento de sustento que el acta no conoce',
      )
      .default({}),
    /** `null`: todavía no se escribieron (el formulario ofrece proponerlas). */
    conclusiones: z
      .array(texto(600).min(1, 'Una conclusión no puede estar vacía'))
      .max(40, 'Máximo 40 conclusiones')
      .nullable()
      .default(null),
    tanques: z.record(claveNumerica, tanqueActa).default({}),
    gruposLinea: z.record(claveNumerica, z.enum(GRUPOS_COTIZACION)).default({}),
  })
  .strict();
export type DatosExpediente = z.infer<typeof datosExpediente>;

export const DATOS_VACIOS: DatosExpediente = {
  campos: {},
  documentos: {},
  conclusiones: null,
  tanques: {},
  gruposLinea: {},
};

/** Lee `datos` de la base sin fallar: si algo quedó con un formato viejo, se ignora. */
export function leerDatos(valor: unknown): DatosExpediente {
  const leido = datosExpediente.safeParse(valor ?? {});
  return leido.success ? leido.data : DATOS_VACIOS;
}

const idOpcional = z.number().int().positive().nullable();

export const guardarExpediente = z
  .object({
    datos: datosExpediente,
    responsableId: idOpcional,
    cotizadorId: idOpcional,
    ingenieroId: idOpcional,
    incluirLegajo: z.boolean(),
  })
  .strict();
export type GuardarExpediente = z.infer<typeof guardarExpediente>;

export const grupoFoto = z
  .object({ descripcion: texto(300).min(3, 'Describe el grupo de fotos') })
  .strict();
export type GrupoFoto = z.infer<typeof grupoFoto>;

export const ordenar = z
  .object({ ids: z.array(z.number().int().positive()).min(1).max(200) })
  .strict();
export type Ordenar = z.infer<typeof ordenar>;

export const subirFoto = z.object({ grupoId: z.coerce.number().int().positive() });
export const subirAnexo = z.object({
  tipo: z.enum(TIPOS_ANEXO, { error: 'Indica qué documento es' }),
  titulo: texto(160).optional(),
});

export const actualizarTanque = z.object({ fabricante: texto(80).nullable(), accesorios }).strict();
export type ActualizarTanque = z.infer<typeof actualizarTanque>;

const textoONulo = (maximo: number) =>
  texto(maximo)
    .nullish()
    .transform((v) => (v ? v : null));

export const guardarFirmante = z
  .object({
    nombre: texto(120).min(3, 'Indica el nombre'),
    cargo: textoONulo(120),
    documento: textoONulo(20),
    colegiatura: textoONulo(40),
    telefono: textoONulo(40),
    correo: textoONulo(120).refine(
      (v) => v === null || z.email().safeParse(v).success,
      'El correo no es válido',
    ),
    activo: z.boolean().default(true),
  })
  .strict();
export type GuardarFirmante = z.infer<typeof guardarFirmante>;

export const subirLegajo = z.object({
  titulo: texto(160).min(3, 'Indica qué documento es'),
  vence: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'La fecha debe ser AAAA-MM-DD')
    .optional()
    .or(z.literal('').transform(() => undefined)),
});

export const consultaLista = z.object({
  baseId: z.coerce.number().int().positive().optional(),
  desde: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  hasta: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  q: z.string().trim().max(80).optional(),
});
export type ConsultaLista = z.infer<typeof consultaLista>;
