import {
  ACCESORIOS_TANQUE,
  CLAVES_CAMPO_EXPEDIENTE,
  DATOS_ACCESORIO,
  DOCUMENTOS_SUSTENTO_ACTA,
  ELEMENTOS_INSTALACION,
  FORMATOS_INFORME,
  GRUPOS_COTIZACION,
  LARGO_LINEA_INFORME,
  LARGO_OBSERVACION_EQUIPO,
  LARGO_PLANTILLA_INFORME,
  MAXIMO_CONCLUSIONES_PLANTILLA,
  MAXIMO_DESCRIPCION_FOTO,
  MAXIMO_ELEMENTOS_POR_TIPO,
  MAXIMO_FOTOS_MINIMAS,
  MAXIMO_GRUPOS_EXPEDIENTE,
  MAXIMO_ITEMS_PLANTILLA,
  MAXIMO_LINEAS_INFORME,
  MODOS_ITEM_INFORME,
  MOTIVOS_SIN_FOTO,
  SECCIONES_FOTO,
  TIPOS_ANEXO,
  ZONAS_OBSERVACION,
  type TipoElemento,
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

/** Accesorios en redes y equipos de la instalación, por tipo y con las columnas de cada uno. */
export const elementos = z
  .object(
    Object.fromEntries(
      (ELEMENTOS_INSTALACION as readonly TipoElemento[]).map((tipo) => [
        tipo.clave,
        z
          .array(
            z
              .object(
                Object.fromEntries(tipo.datos.map((d) => [d.clave, texto(d.maximo).optional()])),
              )
              .strict(),
          )
          .max(MAXIMO_ELEMENTOS_POR_TIPO, `Máximo ${MAXIMO_ELEMENTOS_POR_TIPO} por tipo`)
          .optional(),
      ]),
    ),
  )
  .strict();

const lineasInforme = z
  .array(texto(LARGO_LINEA_INFORME).min(1, 'Una línea no puede estar vacía'))
  .max(MAXIMO_LINEAS_INFORME, `Máximo ${MAXIMO_LINEAS_INFORME} líneas`);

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
    /** Líneas de la cotización que llevan la marca «( * )» de la nota al pie (REQ-149). */
    lineasConNota: z.array(claveNumerica).max(300).default([]),
    /**
     * Rotación (REQ-149): tanque instalado, si ya está en el maestro. Con `null` sus datos se
     * escriben en el acta, en `tanques[TANQUE_POR_ESCRIBIR]`.
     */
    tanqueNuevoId: z.number().int().positive().nullable().default(null),
    /** Informe corto o largo (REQ-153); `null`: el de la plantilla de la actividad. */
    formatoInforme: z.enum(FORMATOS_INFORME).nullable().default(null),
    /** Tipos de accesorios y equipos que el acta corrige; los ausentes salen de la instalación. */
    elementos: elementos.default({}),
    recomendaciones: lineasInforme.default([]),
    observaciones: z
      .object(
        Object.fromEntries(ZONAS_OBSERVACION.map((zona) => [zona.clave, lineasInforme.optional()])),
      )
      .strict()
      .default({}),
    observacionesEquipos: z
      .object(
        Object.fromEntries(
          ELEMENTOS_INSTALACION.filter((e) => e.parte === 'EQUIPO').map((e) => [
            e.clave,
            texto(LARGO_OBSERVACION_EQUIPO).optional(),
          ]),
        ),
      )
      .strict()
      .default({}),
  })
  .strict();
export type DatosExpediente = z.infer<typeof datosExpediente>;

export const DATOS_VACIOS: DatosExpediente = {
  campos: {},
  documentos: {},
  conclusiones: null,
  tanques: {},
  gruposLinea: {},
  lineasConNota: [],
  tanqueNuevoId: null,
  formatoInforme: null,
  elementos: {},
  recomendaciones: [],
  observaciones: {},
  observacionesEquipos: {},
};

/** Clave de `tanques` para el tanque nuevo de una rotación que no está en el maestro. */
export const TANQUE_POR_ESCRIBIR = 0;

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
  .object({
    descripcion: texto(300).min(3, 'Describe el grupo de fotos'),
    /** Solo en un casillero de video: el video ya se comprobó. */
    verificado: z.boolean().optional(),
    /** Sección del informe largo donde sale (REQ-153). */
    seccion: z.enum(SECCIONES_FOTO).optional(),
    /** Tanque del trabajo, si no es de toda la instalación. Los de plantilla ya traen el suyo. */
    tanqueId: idOpcional.optional(),
    /** Por qué no lleva foto; `null` si sí la lleva. */
    sinFoto: z.enum(MOTIVOS_SIN_FOTO).nullable().optional(),
  })
  .strict();
export type GrupoFoto = z.infer<typeof grupoFoto>;

/** Lo que se ve o se hizo en una foto del informe (REQ-148). Vacío la quita. */
export const describirFoto = z
  .object({ descripcion: texto(MAXIMO_DESCRIPCION_FOTO).nullable() })
  .strict();
export type DescribirFoto = z.infer<typeof describirFoto>;

export const ordenar = z
  .object({ ids: z.array(z.number().int().positive()).min(1).max(MAXIMO_GRUPOS_EXPEDIENTE) })
  .strict();
export type Ordenar = z.infer<typeof ordenar>;

export const subirFoto = z.object({ grupoId: z.coerce.number().int().positive() });
export const subirAnexo = z.object({
  tipo: z.enum(TIPOS_ANEXO, { error: 'Indica qué documento es' }),
  titulo: texto(160).optional(),
});

export const actualizarElementos = z.object({ elementos }).strict();
export type ActualizarElementos = z.infer<typeof actualizarElementos>;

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

/** Plantilla de informe por actividad (REQ-100). Los ítems llegan completos y en su orden. */
export const guardarPlantilla = z
  .object({
    nombre: texto(LARGO_PLANTILLA_INFORME.nombre).min(3, 'Indica el nombre de la plantilla'),
    titulo: texto(LARGO_PLANTILLA_INFORME.titulo).min(3, 'Indica el título del informe'),
    conclusiones: z
      .array(texto(LARGO_PLANTILLA_INFORME.conclusion).min(3, 'Escribe la conclusión'))
      .max(MAXIMO_CONCLUSIONES_PLANTILLA)
      .default([]),
    activo: z.boolean().default(true),
    /** Sin indicar, la plantilla conserva el que tiene (REQ-153). */
    formato: z.enum(FORMATOS_INFORME).optional(),
    actividadIds: z.array(z.number().int().positive()).max(60).default([]),
    items: z
      .array(
        z
          .object({
            id: z.number().int().positive().optional(),
            descripcion: texto(LARGO_PLANTILLA_INFORME.item).min(3, 'Describe la foto'),
            modo: z.enum(MODOS_ITEM_INFORME),
            fotosMinimas: z.number().int().min(0).max(MAXIMO_FOTOS_MINIMAS).optional(),
            porTanque: z.boolean().default(false),
            obligatorio: z.boolean().default(true),
            seccion: z.enum(SECCIONES_FOTO).optional(),
          })
          .strict(),
      )
      .min(1, 'La plantilla necesita al menos una foto')
      .max(MAXIMO_ITEMS_PLANTILLA),
  })
  .strict();
export type GuardarPlantilla = z.infer<typeof guardarPlantilla>;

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
