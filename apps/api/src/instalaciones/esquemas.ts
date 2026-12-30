import { z } from 'zod';

/** Texto opcional: recorta espacios y convierte el vacío en `null`. */
const textoOpcional = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Máximo ${max} caracteres`)
    .transform((v) => (v === '' ? null : v))
    .nullish();

const id = z.number().int().positive();
const idConsulta = z.coerce.number().int().positive().optional();
const booleanoConsulta = z
  .enum(['true', 'false'], 'Usa true o false')
  .transform((v) => v === 'true')
  .optional();

export const REGEX_COORDENADA = /^-?\d{1,3}(\.\d{1,7})?$/;
export const REGEX_CAPACIDAD = /^\d{1,8}(\.\d{1,2})?$/;
export const REGEX_UBIGEO = /^\d{6}$/;

/** `true` si el texto es una coordenada válida dentro de ±limite (90 para latitud, 180 para longitud). */
export function esCoordenada(texto: string, limite: number): boolean {
  // Number() solo se usa para comprobar el rango; el valor viaja a Prisma como texto (Decimal).
  return REGEX_COORDENADA.test(texto) && Math.abs(Number(texto)) <= limite;
}

/** `true` si el texto es una capacidad en galones mayor que cero, con hasta 2 decimales. */
export function esCapacidad(texto: string): boolean {
  return REGEX_CAPACIDAD.test(texto) && Number(texto) > 0;
}

/** Decimal que entra como texto o número y sale como texto validado. */
const coordenada = (limite: number, nombre: string) =>
  z
    .union([z.string(), z.number()])
    .transform((v) => String(v).trim())
    .refine(
      (v) => esCoordenada(v, limite),
      `${nombre} inválida: usa grados decimales entre -${limite} y ${limite}, con hasta 7 decimales`,
    )
    .nullish();

const capacidadGal = z
  .union([z.string(), z.number()])
  .transform((v) => String(v).trim())
  .refine(esCapacidad, 'La capacidad debe ser mayor que cero, con hasta 2 decimales');

export const cambioEstado = z.object({
  motivo: z.string().trim().min(3, 'Indica el motivo').max(300),
});
export type CambioEstado = z.infer<typeof cambioEstado>;

// ── Instalaciones ──

export const crearInstalacion = z.object({
  numero: z.string().trim().min(1, 'Indica el número de instalación').max(20),
  razonSocial: z.string().trim().min(2, 'Indica la razón social').max(200),
  tipoId: id.nullish(),
  baseId: id,
  direccion: textoOpcional(300),
  distrito: textoOpcional(80),
  provincia: textoOpcional(80),
  departamento: textoOpcional(80),
  ubigeo: z.string().trim().regex(REGEX_UBIGEO, 'El ubigeo tiene 6 dígitos').nullish(),
  latitud: coordenada(90, 'Latitud'),
  longitud: coordenada(180, 'Longitud'),
  enlaceMapa: textoOpcional(500),
  zonaMovilizacion: textoOpcional(60),
  contactoNombre: textoOpcional(120),
  contactoTelefono: textoOpcional(60),
  contactoCorreo: z
    .string()
    .trim()
    .max(120, 'Máximo 120 caracteres')
    .refine((v) => v === '' || z.email().safeParse(v).success, 'El correo no es válido')
    .transform((v) => (v === '' ? null : v))
    .nullish(),
  requisitosAcceso: textoOpcional(1000),
  observaciones: textoOpcional(2000),
});
export type CrearInstalacion = z.infer<typeof crearInstalacion>;

export const editarInstalacion = crearInstalacion.partial();
export type EditarInstalacion = z.infer<typeof editarInstalacion>;

export const filtroInstalaciones = z.object({
  baseId: idConsulta,
  tipoId: idConsulta,
  activo: booleanoConsulta,
  /** REQ-132: solo las que tienen la ubicación por revisar. */
  ubicacionPorRevisar: booleanoConsulta,
  q: z.string().trim().max(100).optional(),
  pagina: z.coerce.number().int().min(1).default(1),
  porPagina: z.coerce.number().int().min(1).max(200).default(25),
});
export type FiltroInstalaciones = z.infer<typeof filtroInstalaciones>;

// ── Tanques ──

export const crearTanque = z.object({
  serie: z.string().trim().min(1, 'Indica la serie').max(40),
  capacidadGal,
  tipoId: id.nullish(),
  anioFabricacion: z
    .number()
    .int()
    .min(1950, 'Año de fabricación fuera de rango')
    .max(2100, 'Año de fabricación fuera de rango')
    .nullish(),
});
export type CrearTanque = z.infer<typeof crearTanque>;

export const editarTanque = crearTanque.partial();
export type EditarTanque = z.infer<typeof editarTanque>;

// ── Importación ──

export const consultaImportar = z.object({
  /** Por seguridad, si no se indica, solo se simula. */
  simular: z
    .enum(['true', 'false'], 'Usa true o false')
    .default('true')
    .transform((v) => v === 'true'),
});
export type ConsultaImportar = z.infer<typeof consultaImportar>;
