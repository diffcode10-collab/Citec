import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { bloqueDeSeccion, calcularDiferencias, type TipoContratacion } from '@citec/shared';
import { api } from './api';
import { descargarArchivo } from './archivos';
import { formatearMonto, redondearDecimal } from './formato';

/**
 * Contrato de `/api/servicios/:id/valorizacion` y `/api/valorizaciones/:versionId` (REQ-031,
 * REQ-032, REQ-035). Los montos llegan como texto Decimal: aquí no se suman con float.
 */

// ───────────── Tipos ─────────────

export type SeccionLinea =
  'SUMINISTRO' | 'MANO_OBRA' | 'FACILIDAD' | 'ACTIVIDAD_SECUNDARIA' | 'GRUA' | 'OTRO';

export type EstadoVersion =
  'BORRADOR' | 'PRELIMINAR' | 'EN_ACTUALIZACION' | 'POR_VALIDAR' | 'OBSERVADA' | 'FINAL';

export type Moneda = 'USD' | 'PEN';

/** `PREVALORIZADA` en la v1; `AJUSTE`, `ADICIONAL` o `SUGERIDA` en las versiones posteriores. */
export type OrigenLinea =
  'PREVALORIZADA' | 'ADICIONAL' | 'SUGERIDA' | 'AJUSTE' | 'REGISTRO_DIARIO' | (string & {});

/** Día del registro diario del que sale una línea (REQ-058). */
export interface GastoDiaDeLinea {
  id: number;
  anuladoEn: string | null;
  dia: { id: number; numero: number; fecha: string };
}

export interface LineaValorizacion {
  id: number;
  seccion: SeccionLinea;
  origen: OrigenLinea;
  orden: number;
  partidaId: number | null;
  materialId: number | null;
  perfilId: number | null;
  tipoOtroId: number | null;
  descripcion: string;
  unidad: string | null;
  cantidad: string;
  moneda: Moneda;
  costoUnitario: string;
  /** Moneda del costo, si no es la del precio (REQ-147). */
  monedaCosto?: Moneda | null;
  precioUnitario: string;
  montoPropuesto: string | null;
  /** Qué se contrata a un tercero en B.3. El proveedor y el detalle son internos. */
  tipoContratacion?: TipoContratacion | null;
  proveedor?: string | null;
  detalle?: string | null;
  cobrable: boolean;
  aplicaRecargo: boolean;
  /** `false`: la partida no se realizó; conserva la cantidad pero no suma. */
  realizada?: boolean | null;
  /** REQ-058: gasto del registro diario del que sale la línea. */
  gastoDiaId?: number | null;
  gastoDia?: GastoDiaDeLinea | null;
  costoUsd: string;
  ingresoUsd: string;
}

export interface VersionValorizacion {
  id: number;
  servicioId: number;
  numero: number;
  estado: EstadoVersion;
  numeroCotizacion: string | null;
  tipoCambio: string;
  fechaTipoCambio: string;
  factorRentabilidad: string;
  recargoPorcentaje: string;
  igvPorcentaje: string;
  ingresoUsd: string;
  costoUsd: string;
  margenUsd: string;
  igvUsd: string;
  totalUsd: string;
  /** Comentario de la observación de Coordinación. */
  comentario?: string | null;
  creadoEn: string;
  cerradoEn: string | null;
  validadoEn?: string | null;
  validadoPor?: { id: number; nombre: string } | null;
  lineas: LineaValorizacion[];
}

export interface ResumenVersion {
  id: number;
  numero: number;
  estado: EstadoVersion;
  ingresoUsd: string;
  totalUsd: string;
  comentario: string | null;
  creadoEn: string;
  cerradoEn: string | null;
  validadoEn: string | null;
  validadoPor?: { id: number; nombre: string } | null;
  /** REQ-142: por qué no se puede eliminar; `null` si se puede. */
  noEliminable?: string | null;
}

export type TipoDiferencia = 'D1' | 'D2' | 'D3';

export interface Diferencia {
  id: number;
  tipo: TipoDiferencia;
  montoUsd: string;
  comentario: string | null;
  creadoEn: string;
  motivo: { id: number; codigo: string; nombre: string } | null;
}

/** Montos de control del servicio (USD sin IGV), diferencias y plazo de valorización. */
export interface MontosServicio {
  servicioId: number;
  montoPreliminar: string | null;
  montoFinal: string | null;
  montoPresentado: string | null;
  montoAprobado: string | null;
  paraRevision: boolean;
  culminadoEn: string | null;
  valorizadoEn: string | null;
  fueraDePlazo: boolean;
  diferencias?: Diferencia[];
}

/** `GET /servicios/:id/valorizacion`: la última versión con el resumen de control. */
export interface ValorizacionActual extends VersionValorizacion {
  servicio?: Omit<MontosServicio, 'diferencias'>;
  diferencias?: Diferencia[];
  versiones?: ResumenVersion[];
}

export interface LineaComparada {
  id: number;
  seccion: SeccionLinea;
  origen: OrigenLinea;
  descripcion: string;
  unidad: string | null;
  cantidad: string;
  moneda: Moneda;
  costoUnitario: string;
  monedaCosto?: Moneda | null;
  precioUnitario: string;
  cobrable: boolean;
  realizada: boolean | null;
  gastoDia?: GastoDiaDeLinea | null;
  costoUsd: string;
  ingresoUsd: string;
}

export type CampoComparado =
  'cantidad' | 'costoUnitario' | 'precioUnitario' | 'moneda' | 'cobrable' | 'realizada';

export interface Comparacion {
  desde: { id: number; numero: number; estado: EstadoVersion };
  hasta: { id: number; numero: number; estado: EstadoVersion };
  lineas: {
    agregadas: LineaComparada[];
    quitadas: LineaComparada[];
    cambiadas: {
      seccion: SeccionLinea;
      descripcion: string;
      cambios: CampoComparado[];
      antes: LineaComparada;
      despues: LineaComparada;
      diferenciaIngresoUsd: string;
    }[];
  };
  totales: Record<
    'ingresoUsd' | 'costoUsd' | 'margenUsd' | 'igvUsd' | 'totalUsd',
    { desde: string; hasta: string; diferencia: string }
  >;
}

export interface SugerenciaPartida {
  id: number;
  partidaId: number;
  cantidadPropuesta: string;
  /** `null` mientras no se resuelve. */
  aceptada: boolean | null;
  cantidadAceptada: string | null;
  creadoEn: string;
  resueltoEn: string | null;
  partida: { codigo: string; descripcion: string; unidad: string | null };
}

/** Material del kit propuesto en A. Suministros (REQ-063). */
export interface SugerenciaMaterial {
  id: number;
  materialId: number;
  /** Cantidad por tanque × tanques del rango, sumada en todos los tanques del servicio. */
  cantidadPropuesta: string;
  /** `false`: entra como costo de CITEC, sin ingreso (no se cobra a Solgas). */
  facturable: boolean;
  /** `null` mientras no se resuelve. */
  aceptada: boolean | null;
  cantidadAceptada: string | null;
  creadoEn: string;
  resueltoEn: string | null;
  /** Pendiente y sin precio vigente en la fecha de cálculo: no se puede aceptar. */
  sinPrecio: boolean;
  material: { codigo: string; descripcion: string; unidad: string };
}

export interface ItemResolucion {
  sugerenciaId: number;
  aceptada: boolean;
  cantidad?: string;
}

// ───────────── Etiquetas y reglas de presentación ─────────────

export const ETIQUETA_ESTADO_VERSION: Record<EstadoVersion, string> = {
  BORRADOR: 'Borrador',
  PRELIMINAR: 'Preliminar',
  EN_ACTUALIZACION: 'En actualización',
  POR_VALIDAR: 'Por validar',
  OBSERVADA: 'Observada',
  FINAL: 'Final',
};

export const ETIQUETA_ORIGEN: Record<string, string> = {
  ADICIONAL: 'Adicional',
  SUGERIDA: 'Sugerida',
  AJUSTE: 'Ajuste',
  REGISTRO_DIARIO: 'Registro diario',
};

/** Nombre del bloque en que se ve cada línea (REQ-135). */
export const etiquetaSeccion = (seccion: SeccionLinea): string => bloqueDeSeccion(seccion).nombre;

export const ETIQUETA_CAMPO: Record<CampoComparado, string> = {
  cantidad: 'Cantidad',
  costoUnitario: 'Costo unitario',
  precioUnitario: 'Precio unitario',
  moneda: 'Moneda',
  cobrable: 'Cobrable',
  realizada: 'Realizada',
};

export const ETIQUETA_DIFERENCIA: Record<TipoDiferencia, { titulo: string; formula: string }> = {
  D1: { titulo: 'Δ1', formula: 'final − preliminar' },
  D2: { titulo: 'Δ2', formula: 'presentado − final' },
  D3: { titulo: 'Δ3', formula: 'aprobado − presentado' },
};

/** Estados en los que se editan las líneas (coincide con la API). */
export const ESTADOS_EDITABLES: readonly EstadoVersion[] = [
  'BORRADOR',
  'EN_ACTUALIZACION',
  'OBSERVADA',
];
/** Versiones posteriores a la PRELIMINAR que aún se trabajan: se marca lo realizado. */
export const ESTADOS_ACTUALIZACION: readonly EstadoVersion[] = ['EN_ACTUALIZACION', 'OBSERVADA'];
/** Una versión abierta impide abrir otra. */
export const ESTADOS_ABIERTOS: readonly EstadoVersion[] = [
  'BORRADOR',
  'EN_ACTUALIZACION',
  'POR_VALIDAR',
  'OBSERVADA',
];

/** Regla R4: solo Coordinación valida u observa una versión. */
export function puedeValidar(rol: string | undefined): boolean {
  return rol === 'COORDINACION';
}

/** Diferencia Δ entre dos montos (texto Decimal) con el cálculo de `@citec/shared`. */
export function diferenciaEntre(
  tipo: TipoDiferencia,
  montos: {
    preliminar?: string | null;
    final?: string | null;
    presentado?: string | null;
    aprobado?: string | null;
  },
): { texto: string; esCero: boolean } | null {
  const d = calcularDiferencias(montos);
  const valor = tipo === 'D1' ? d.d1 : tipo === 'D2' ? d.d2 : d.d3;
  if (!valor) return null;
  return { texto: valor.toFixed(2), esCero: valor.isZero() };
}

/**
 * Diferencia con signo explícito, 2 decimales y separador de miles («+1,212.50», «−3.00»,
 * «0.00»). Redondea sobre el texto: no convierte a float.
 */
export function conSigno(texto: string | null | undefined): string {
  if (texto === null || texto === undefined || texto === '') return '—';
  const r = redondearDecimal(texto, 2);
  if (!r) return texto.trim();
  const valor = formatearMonto(`${r.entero}.${r.fraccion}`);
  if (esCeroDecimal(`${r.entero}.${r.fraccion}`)) return valor;
  return r.negativo ? `−${valor}` : `+${valor}`;
}

/** `true` si el texto Decimal es cero («0», «0.00», «-0.0000»). */
export function esCeroDecimal(texto: string | null | undefined): boolean {
  if (!texto) return true;
  return /^[-+]?0*(\.0*)?$/.test(texto.trim());
}

/** Número decimal no negativo con hasta 4 decimales (igual que `dinero()` en la API). */
export const DECIMAL_4 = /^\d{1,10}(\.\d{1,4})?$/;

// ───────────── Consultas ─────────────

export function claveValorizacion(servicioId: number) {
  return ['valorizacion', servicioId] as const;
}

/** Última versión del servicio con montos, diferencias y versiones (`null` si no hay). */
export function useValorizacion(servicioId: number) {
  return useQuery({
    queryKey: claveValorizacion(servicioId),
    // Sin versiones la API no devuelve cuerpo: se normaliza a `null` (React Query no admite `undefined`).
    queryFn: async () =>
      (await api.get<ValorizacionActual | null>(`/servicios/${servicioId}/valorizacion`)) ?? null,
    enabled: Number.isFinite(servicioId),
  });
}

/** Una versión concreta (por ejemplo, para ver la PRELIMINAR cuando ya hay otra abierta). */
export function useVersionValorizacion(servicioId: number, versionId: number | null) {
  return useQuery({
    queryKey: [...claveValorizacion(servicioId), 'version', versionId] as const,
    queryFn: () => api.get<VersionValorizacion>(`/valorizaciones/${versionId}`),
    enabled: versionId !== null,
  });
}

export function useComparacion(servicioId: number, desde: number | null, hasta: number | null) {
  return useQuery({
    queryKey: [...claveValorizacion(servicioId), 'comparar', desde, hasta] as const,
    queryFn: () =>
      api.get<Comparacion>(`/servicios/${servicioId}/valorizacion/comparar`, {
        query: { desde, hasta },
      }),
    enabled: desde !== null && hasta !== null && desde !== hasta,
  });
}

export function claveSugerencias(servicioId: number, versionId: number) {
  return [...claveValorizacion(servicioId), 'sugerencias', versionId] as const;
}

export function useSugerencias(servicioId: number, versionId: number, habilitado: boolean) {
  return useQuery({
    queryKey: claveSugerencias(servicioId, versionId),
    queryFn: () => api.get<SugerenciaPartida[]>(`/valorizaciones/${versionId}/sugerencias`),
    enabled: habilitado,
  });
}

export function claveSugerenciasMateriales(servicioId: number, versionId: number) {
  return [...claveValorizacion(servicioId), 'sugerencias-materiales', versionId] as const;
}

export function useSugerenciasMateriales(
  servicioId: number,
  versionId: number,
  habilitado: boolean,
) {
  return useQuery({
    queryKey: claveSugerenciasMateriales(servicioId, versionId),
    queryFn: () =>
      api.get<SugerenciaMaterial[]>(`/valorizaciones/${versionId}/sugerencias-materiales`),
    enabled: habilitado,
  });
}

/**
 * Tras cualquier acción: refresca la valorización (y sus versiones, comparaciones y
 * sugerencias), la ficha del servicio, la bolsa y las alertas.
 */
export async function refrescarValorizacion(queryClient: QueryClient, servicioId: number) {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: claveValorizacion(servicioId) }),
    queryClient.invalidateQueries({ queryKey: ['servicio', servicioId] }),
    queryClient.invalidateQueries({ queryKey: ['servicios'] }),
    queryClient.invalidateQueries({ queryKey: ['alertas'] }),
    // REQ-141: el requerimiento sale de la última versión de cada ficha.
    queryClient.invalidateQueries({ queryKey: ['requerimiento-materiales'] }),
    // REQ-068: validar o registrar montos cambia el estado de liquidación y el acta.
    queryClient.invalidateQueries({ queryKey: ['control-solgas', servicioId] }),
  ]);
}

/** Versión de `refrescarValorizacion` ligada al `QueryClient` del contexto. */
export function useRefrescarValorizacion(servicioId: number) {
  const queryClient = useQueryClient();
  return () => refrescarValorizacion(queryClient, servicioId);
}

/**
 * Pone en caché la versión que devuelve una acción sobre líneas sin perder el resumen de
 * control (`servicio`, `diferencias`, `versiones`), que solo trae `GET .../valorizacion`.
 */
export function guardarVersionEnCache(
  queryClient: QueryClient,
  servicioId: number,
  version: VersionValorizacion,
) {
  queryClient.setQueryData<ValorizacionActual | null>(claveValorizacion(servicioId), (previa) =>
    previa && previa.id === version.id ? { ...previa, ...version } : previa,
  );
}

// ───────────── Acciones ─────────────

export const accionesValorizacion = {
  nuevaVersion: (servicioId: number) =>
    api.post<VersionValorizacion>(`/servicios/${servicioId}/valorizacion/nueva-version`),
  marcarRealizada: (versionId: number, lineaId: number, realizada: boolean) =>
    api.post<VersionValorizacion>(`/valorizaciones/${versionId}/lineas/${lineaId}/realizada`, {
      realizada,
    }),
  enviarValidacion: (versionId: number) =>
    api.post<VersionValorizacion>(`/valorizaciones/${versionId}/enviar-validacion`),
  validar: (versionId: number, datos: { motivoId?: number; comentario?: string }) =>
    api.post<VersionValorizacion>(`/valorizaciones/${versionId}/validar`, datos),
  observar: (versionId: number, comentario: string) =>
    api.post<VersionValorizacion>(`/valorizaciones/${versionId}/observar`, { comentario }),
  registrarMonto: (
    servicioId: number,
    tipo: 'presentado' | 'aprobado',
    datos: { monto: string; motivoId?: number; comentario?: string },
  ) => api.post<MontosServicio>(`/servicios/${servicioId}/montos/${tipo}`, datos),
  generarSugerencias: (versionId: number) =>
    api.post<SugerenciaPartida[]>(`/valorizaciones/${versionId}/sugerencias`),
  resolverSugerencias: (versionId: number, items: ItemResolucion[]) =>
    api.post<{ version: VersionValorizacion; sugerencias: SugerenciaPartida[] }>(
      `/valorizaciones/${versionId}/sugerencias/resolver`,
      { items },
    ),
  generarSugerenciasMateriales: (versionId: number) =>
    api.post<SugerenciaMaterial[]>(`/valorizaciones/${versionId}/sugerencias-materiales`),
  resolverSugerenciasMateriales: (versionId: number, items: ItemResolucion[]) =>
    api.post<{ version: VersionValorizacion; sugerencias: SugerenciaMaterial[] }>(
      `/valorizaciones/${versionId}/sugerencias-materiales/resolver`,
      { items },
    ),
};

// ───────────── Documentos ─────────────

export type FormatoDocumento = 'pdf' | 'excel';

/**
 * Descarga el PDF o el Excel de una versión. La ruta exige `Authorization`, así que se pide
 * con `fetch` y el token de la sesión, y se guarda como blob (no sirve un `<a href>` directo).
 */
export function descargarDocumentoVersion(
  version: { id: number; numero: number; numeroCotizacion?: string | null; estado?: string },
  formato: FormatoDocumento,
  codigoActa?: string,
): Promise<void> {
  // REQ-078: el nombre lleva la fase. Hasta el cierre preliminar es la prevalorización.
  const fase =
    version.estado === 'BORRADOR' || version.estado === 'PRELIMINAR'
      ? 'prevalorizacion'
      : 'valorizacion';
  const prefijo = codigoActa ?? version.numeroCotizacion ?? '';
  const base = `${prefijo ? `${prefijo}-` : ''}v${version.numero}`;
  const nombre = `${fase}-${base.replace(/[^\w.-]+/g, '_')}.${formato === 'pdf' ? 'pdf' : 'xlsx'}`;
  return descargarArchivo(`/valorizaciones/${version.id}/${formato}`, nombre);
}
