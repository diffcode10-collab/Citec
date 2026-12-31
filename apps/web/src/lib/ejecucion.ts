import type { EstadoDia, TipoContratacion } from '@citec/shared';
import { keepPreviousData, useQuery, type QueryClient } from '@tanstack/react-query';
import { api, ApiError, refrescarSesion } from './api';
import type { RefCatalogo } from './datos';
import type { CambioValorizacion } from './registro-diario';
import { limpiarSesion, obtenerSesion } from './sesion';

/**
 * Contratos y consultas de la ejecución del servicio (REQ-027 a REQ-030): inicio y
 * culminación, documentos de sustento, adicionales y requerimiento de materiales.
 * Los montos y cantidades llegan como texto (Decimal) y nunca pasan por `float`.
 */

// ───────────── Tipos (reflejan apps/api/src/ejecucion y apps/api/src/archivos) ─────────────

/** Campos de ejecución que `GET /servicios/:id` devuelve además de la ficha. */
export interface CamposEjecucion {
  /** ISO o null. */
  inicioReal?: string | null;
  /** ISO o null. Inicia el reloj de valorización (regla R3). */
  culminadoEn?: string | null;
  /** ISO o null. Momento en que se cerró la valorización final. */
  valorizadoEn?: string | null;
  fueraDePlazo?: boolean;
}

/** Respuesta de `POST /servicios/:id/iniciar` y `/culminar`. */
export interface ServicioEjecucion {
  id: number;
  baseId: number;
  estado: string;
  cuadrillaId: number | null;
  /** REQ-087: programado con una cuadrilla armada (sin cuadrilla del maestro). */
  cuadrillaArmada?: boolean;
  fechaProgramada: string | null;
  inicioReal: string | null;
  culminadoEn: string | null;
  culminadoPorId: number | null;
  valorizadoEn: string | null;
  fueraDePlazo: boolean;
  culminadoPor: { id: number; nombre: string } | null;
}

/**
 * `POST /servicios/:id/culminar` cierra el día en curso (REQ-057). Si era el último, el servicio
 * se culmina y llega el plazo de valorización; si quedan días, el plazo es `null`.
 */
export interface ResultadoCulminar extends ServicioEjecucion {
  /** Decimal como texto (por defecto «12»). */
  horasValorizacion: string;
  /** ISO, o null si aún quedan días por trabajar. */
  plazoValorizacion: string | null;
  diaCerrado?: { numero: number; total: number } | null;
  diasPorTrabajar?: number;
  /** REQ-058: versión de la valorización que recibió lo gastado en el día (o null). */
  valorizacion?: CambioValorizacion | null;
}

/** Documento de sustento, de `GET /servicios/:id/archivos`. */
export interface ArchivoServicio {
  id: number;
  servicioId: number;
  nombreOriginal: string;
  mime: string;
  tamanoBytes: number;
  creadoEn: string;
  anuladoEn: string | null;
  motivoAnulacion: string | null;
  tipoDocumento: RefCatalogo | null;
  subidoPor: { id: number; nombre: string } | null;
  adicionalSustento: { id: number } | null;
  adicionalAutorizacion: { id: number } | null;
}

/** Resumen del archivo embebido en un adicional. */
export interface ArchivoResumen {
  id: number;
  nombreOriginal: string;
  mime: string;
  tamanoBytes: number;
  anuladoEn: string | null;
}

export type EstadoAdicional = 'PENDIENTE' | 'AUTORIZADO' | 'RECHAZADO';

/** Adicional, de `GET /servicios/:id/adicionales`. */
export interface Adicional {
  id: number;
  servicioId: number;
  partidaId: number | null;
  descripcion: string;
  /** Decimal como texto. */
  cantidad: string;
  /** Decimal como texto, USD sin IGV. */
  montoUsd: string;
  estado: EstadoAdicional;
  requiereAutorizacion: boolean;
  /** Comentario del rechazo. */
  comentario: string | null;
  creadoEn: string;
  resueltoEn: string | null;
  anuladoEn: string | null;
  motivoAnulacion: string | null;
  partida: { id: number; codigo: string; descripcion: string; unidad: string } | null;
  motivo: RefCatalogo;
  sustento: ArchivoResumen | null;
  autorizacion: ArchivoResumen | null;
}

/** Partida activa para el selector del adicional (subconjunto de `GET /partidas`). */
export interface PartidaOpcion {
  id: number;
  codigo: string;
  descripcion: string;
  unidad: string;
  tarifaVigente?: { monto: string; moneda: string } | null;
}

/** Servicio que aporta a un material del requerimiento. */
export interface ServicioRequerimiento {
  servicioId: number;
  /** Código de acta de Solgas: identifica al servicio. */
  codigoActa: string;
  /** N.° de instalación. */
  instalacion: string;
  /** Nombre de la instalación (razón social). */
  razonSocial: string;
  baseId: number;
  base: string;
  /** `AAAA-MM-DD` o null: primer día programado del servicio dentro del rango. */
  fechaProgramada: string | null;
  /** Días programados del servicio dentro del rango (`AAAA-MM-DD`, REQ-057). */
  dias?: string[];
  /** Última versión de la ficha (`null` si el servicio no tiene ninguna). */
  versionNumero: number | null;
  /** REQ-141: esa versión todavía no se cierra. */
  borrador?: boolean;
  /** `FICHA`: suministros de la última versión; `KIT`: kit de materiales (REQ-063). */
  origen: 'FICHA' | 'KIT';
  /** Decimal como texto. */
  cantidad: string;
}

export interface ItemRequerimiento {
  materialId: number | null;
  codigo: string | null;
  descripcion: string;
  unidad: string | null;
  /** Decimal como texto (la suma la hace la API). */
  cantidadTotal: string;
  /** Parte de `cantidadTotal` que viene del kit de materiales (REQ-063). */
  cantidadKit: string;
  servicios: ServicioRequerimiento[];
  /** Stock vigente sumado de las bases que piden el material (REQ-067); null si nadie lo contó. */
  stockBase: string | null;
  /** Suma de los faltantes por base; null si la línea no tiene material. */
  faltante: string | null;
  /** Faltante valorizado en USD; null si falta y el material no tiene precio. */
  valorFaltanteUsd: string | null;
  /** Falta en alguna base o su saldo queda bajo el mínimo. */
  solicitar: boolean;
  porBase: StockBaseRequerimiento[];
}

/** Actividad o facilidad de las fichas que alguien tiene que atender (REQ-141). */
export interface ActividadRequerida {
  descripcion: string;
  unidad: string | null;
  /** «Actividades» o «Facilidades y otras actividades». */
  bloque: string;
  /** REQ-147: qué se contrata a un tercero, si es el caso. */
  tipoContratacion?: TipoContratacion | null;
  cantidadTotal: string;
  servicios: (Omit<ServicioRequerimiento, 'origen'> & {
    /** Descripción adicional de la línea. */
    detalle?: string | null;
    /** Solo si pide grúa: si ya se contrató. */
    gruaContratada?: boolean | null;
  })[];
}

/** Lo requerido de un material en una base frente a su stock (REQ-067). Decimales como texto. */
export interface StockBaseRequerimiento {
  baseId: number;
  base: string;
  requerido: string;
  stock: string | null;
  fechaConteo: string | null;
  minimo: string | null;
  faltante: string;
  valorFaltanteUsd: string | null;
  bajoMinimo: boolean;
  solicitar: boolean;
}

/** `GET /requerimiento-materiales`. */
export interface RequerimientoMateriales {
  desde: string;
  hasta: string;
  baseId: number | null;
  totalServicios: number;
  serviciosSinValorizacion: number;
  /** REQ-141: con prevalorización pero todavía sin fecha. */
  serviciosSinProgramar: number;
  /** Con prevalorización y programados solo fuera del rango. */
  fueraDeRango: { cantidad: number; desde: string; hasta: string } | null;
  /** `AAAA-MM-DD` del costo y tipo de cambio con que se valoriza el faltante. */
  fechaCosto: string;
  /** Tipo de cambio de venta usado para lo que cuesta en soles (null si no hizo falta o no hay). */
  tipoCambio: string | null;
  /** Total del faltante valorizado en USD (sin los materiales sin precio). */
  valorFaltanteUsd: string;
  /** Materiales con faltante que no tienen precio vigente. */
  materialesSinPrecio: number;
  items: ItemRequerimiento[];
  actividades: ActividadRequerida[];
}

export interface FiltroRequerimiento {
  baseId: number | null;
  desde: string;
  hasta: string;
}

// ───────────── Archivos: reglas del cliente (coinciden con almacenamiento.ts de la API) ─────────────

/** Tamaño máximo de un documento de sustento (20 MB). */
export const MAX_BYTES_ARCHIVO = 20 * 1024 * 1024;

export const EXTENSIONES_PERMITIDAS = [
  '.pdf',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.xlsx',
  '.docx',
  '.xls',
  '.doc',
] as const;

/** Valor del atributo `accept` del input de archivo. */
export const ACCEPT_ARCHIVOS = EXTENSIONES_PERMITIDAS.join(',');

/** Texto de ayuda con los formatos admitidos. */
export const AYUDA_ARCHIVOS = `PDF, imagen (PNG, JPG, WEBP), Excel o Word. Máximo 20 MB.`;

/**
 * Valida el archivo antes de subirlo. Devuelve el mensaje de error o `null` si es válido.
 * La API vuelve a validar extensión, tipo y contenido: esto solo evita esperas inútiles.
 */
export function validarArchivoCliente(archivo: File): string | null {
  if (archivo.size === 0) return 'El archivo está vacío.';
  if (archivo.size > MAX_BYTES_ARCHIVO) {
    return `El archivo pesa ${formatearTamano(archivo.size)} y el máximo es 20 MB. Comprímelo o divídelo.`;
  }
  const punto = archivo.name.lastIndexOf('.');
  const extension = punto >= 0 ? archivo.name.slice(punto).toLowerCase() : '';
  if (!(EXTENSIONES_PERMITIDAS as readonly string[]).includes(extension)) {
    return 'Tipo de archivo no permitido. Usa PDF, PNG, JPG, WEBP, XLSX, XLS, DOCX o DOC.';
  }
  return null;
}

/** Tamaño legible: «850 KB», «3,4 MB». */
export function formatearTamano(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toLocaleString('es-PE', { maximumFractionDigits: 1 })} MB`;
}

// ───────────── Números decimales como texto ─────────────

const DECIMAL = /^(-?)(\d+)(?:\.(\d+))?$/;

/** Separa miles con coma (es-PE): «1234567» → «1,234,567». */
function agruparMiles(entera: string): string {
  return entera.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/**
 * Da formato a un decimal que llega como texto, sin pasar por `float`: redondea a
 * `maximo` decimales (mitad hacia arriba), deja al menos `minimo` y separa miles.
 * Si el texto no es un número, lo devuelve tal cual.
 */
export function formatearDecimal(
  valor: string | number | null | undefined,
  minimo: number,
  maximo: number,
): string {
  if (valor === null || valor === undefined || valor === '') return '—';
  const texto = String(valor).trim();
  const partes = DECIMAL.exec(texto);
  if (!partes) return texto;
  const [, signo = '', entera = '0', fraccion = ''] = partes;
  let digitos = BigInt(entera + fraccion.padEnd(maximo, '0').slice(0, maximo));
  if (fraccion.length > maximo && Number(fraccion[maximo]) >= 5) digitos += 1n;
  const relleno = digitos.toString().padStart(maximo + 1, '0');
  const parteEntera = relleno.slice(0, relleno.length - maximo);
  let parteDecimal = relleno.slice(relleno.length - maximo);
  while (parteDecimal.length > minimo && parteDecimal.endsWith('0')) {
    parteDecimal = parteDecimal.slice(0, -1);
  }
  const negativo = signo === '-' && /[1-9]/.test(parteEntera + parteDecimal);
  return `${negativo ? '-' : ''}${agruparMiles(parteEntera)}${parteDecimal ? `.${parteDecimal}` : ''}`;
}

/** Monto con 2 decimales y separador de miles: «1234.5» → «1,234.50». */
export function formatearMonto(valor: string | number | null | undefined): string {
  return formatearDecimal(valor, 2, 2);
}

/** Cantidad con hasta 4 decimales, sin ceros sobrantes: «12.5000» → «12.5». */
export function formatearCantidad(valor: string | number | null | undefined): string {
  return formatearDecimal(valor, 0, 4);
}

/** `true` si el texto es un decimal positivo con hasta 4 decimales (sin pasar por `float`). */
export function esDecimalPositivo(texto: string): boolean {
  const limpio = texto.trim();
  return /^\d{1,10}(\.\d{1,4})?$/.test(limpio) && /[1-9]/.test(limpio);
}

// ───────────── Plazo de valorización (regla R3) ─────────────

const HORAS_POR_DEFECTO = 12;
const HORA_MS = 3_600_000;
const ZONA = 'America/Lima';

const formatoDia = new Intl.DateTimeFormat('en-CA', { timeZone: ZONA });
const formatoHora = new Intl.DateTimeFormat('es-PE', {
  timeZone: ZONA,
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});
const formatoDiaCorto = new Intl.DateTimeFormat('es-PE', {
  timeZone: ZONA,
  day: '2-digit',
  month: '2-digit',
});

export type EstadoPlazo =
  | { tipo: 'sin-culminar' }
  | { tipo: 'a-tiempo'; vence: Date }
  | { tipo: 'valorizado-fuera'; vence: Date }
  | { tipo: 'pendiente'; vence: Date; texto: string; restante: string }
  | { tipo: 'vencido'; vence: Date };

/** «Vence hoy 18:40», «Vence mañana 06:40» o «Vence el 30/11 06:40» (hora de Lima). */
export function textoVencimiento(vence: Date, ahora: Date): string {
  const hora = formatoHora.format(vence);
  const diaVence = formatoDia.format(vence);
  if (diaVence === formatoDia.format(ahora)) return `Vence hoy ${hora}`;
  if (diaVence === formatoDia.format(new Date(ahora.getTime() + 24 * HORA_MS))) {
    return `Vence mañana ${hora}`;
  }
  return `Vence el ${formatoDiaCorto.format(vence)} ${hora}`;
}

/** «Quedan 3 h 20 min» / «Quedan 12 min». */
function textoRestante(ms: number): string {
  const minutos = Math.max(0, Math.floor(ms / 60_000));
  const horas = Math.floor(minutos / 60);
  const resto = minutos % 60;
  if (horas === 0) return `Quedan ${resto} min`;
  return `Quedan ${horas} h${resto ? ` ${resto} min` : ''}`;
}

/**
 * Estado del plazo de valorización: culminación + `HORAS_VALORIZACION` (12 h por defecto).
 * Si el reloj ya pasó, es «Fuera de plazo» aunque el aviso automático aún no lo haya marcado.
 */
export function estadoPlazo(
  servicio: CamposEjecucion,
  horas: number | null | undefined,
  ahora: Date = new Date(),
): EstadoPlazo {
  if (!servicio.culminadoEn) return { tipo: 'sin-culminar' };
  const culminado = new Date(servicio.culminadoEn).getTime();
  if (Number.isNaN(culminado)) return { tipo: 'sin-culminar' };
  const plazoHoras = horas && horas > 0 ? horas : HORAS_POR_DEFECTO;
  const vence = new Date(culminado + plazoHoras * HORA_MS);
  if (servicio.valorizadoEn) {
    return servicio.fueraDePlazo
      ? { tipo: 'valorizado-fuera', vence }
      : { tipo: 'a-tiempo', vence };
  }
  if (servicio.fueraDePlazo || ahora.getTime() > vence.getTime()) return { tipo: 'vencido', vence };
  return {
    tipo: 'pendiente',
    vence,
    texto: textoVencimiento(vence, ahora),
    restante: textoRestante(vence.getTime() - ahora.getTime()),
  };
}

interface GrupoParametros {
  grupo: string;
  parametros: { clave: string; valor: string }[];
}

/** Horas del plazo de valorización (`HORAS_VALORIZACION`). Comparte caché con Parámetros. */
export function useHorasValorizacion() {
  return useQuery({
    queryKey: ['parametros'],
    queryFn: () => api.get<GrupoParametros[]>('/parametros'),
    staleTime: 5 * 60_000,
    select: (grupos) => {
      for (const grupo of grupos) {
        const parametro = grupo.parametros.find((p) => p.clave === 'HORAS_VALORIZACION');
        if (parametro) {
          const horas = Number(parametro.valor);
          return Number.isFinite(horas) && horas > 0 ? horas : HORAS_POR_DEFECTO;
        }
      }
      return HORAS_POR_DEFECTO;
    },
  });
}

// ───────────── Consultas ─────────────

/**
 * Claves bajo `['servicio', id]`: al invalidar la ficha del servicio se refrescan también
 * sus documentos y adicionales.
 */
/** Partida cotizada con la marca que puso el líder en la app (`null`: sin marcar). */
export interface TrabajoCampo {
  lineaId: number;
  descripcion: string;
  /** Decimal como texto. */
  cantidad: string;
  unidad: string | null;
  realizado: boolean | null;
  marcadoEn: string | null;
  marcadoPor: string | null;
}

/** Lo que el líder informó desde la app para que la oficina lo resuelva (REQ-104, REQ-105). */
export interface ReporteCampo {
  id: number;
  servicioId: number;
  tipo: 'ADICIONAL' | 'INCIDENTE' | 'NO_EJECUTADO' | 'REPROGRAMAR';
  descripcion: string;
  /** Decimal como texto. */
  cantidad: string | null;
  estado: 'PENDIENTE' | 'ATENDIDO' | 'DESCARTADO';
  respuesta: string | null;
  ocurridoEn: string;
  atendidoEn: string | null;
  archivo: ArchivoResumen | null;
  /** Incidentes: hasta cuándo se debe enviar el informe escrito (contrato con Solgas). */
  limiteInforme: string | null;
  creadoPor: { id: number; nombre: string };
  atendidoPor: { id: number; nombre: string } | null;
}

export interface ReportesCampo {
  trabajos: TrabajoCampo[];
  reportes: ReporteCampo[];
}

export function useReportesCampo(servicioId: number) {
  return useQuery({
    queryKey: ['servicio', servicioId, 'reportes-campo'],
    queryFn: () => api.get<ReportesCampo>(`/servicios/${servicioId}/reportes-campo`),
  });
}

// ───────────── Informe de campo y OK del analista de cada día (REQ-151, REQ-158) ─────────────

interface Persona {
  id: number;
  nombre: string;
}

export interface EnvioInforme {
  id: number;
  estado: 'ENVIADO' | 'APROBADO' | 'DEVUELTO';
  enviadoPor: Persona;
  enviadoEn: string;
  /** Sin señal: quién dio el OK por teléfono, cuándo y qué técnico lo registró. */
  okInternoDe: string | null;
  okInternoEn: string | null;
  okInternoPor: Persona | null;
  resueltoPor: Persona | null;
  resueltoEn: string | null;
  nota: string | null;
}

export interface FotoInforme {
  adjuntoId: number;
  momento: 'ANTES' | 'DESPUES' | null;
  descripcion: string | null;
  tomadaEn: string | null;
  por: string | null;
  /** Día en que se tomó; `null` si la subió la oficina. */
  diaId: number | null;
}

export interface PuntoInforme {
  clave: string;
  descripcion: string;
  /** Lo agregó la cuadrilla: no está en la plantilla. */
  agregado: boolean;
  /** Solo en los puntos de video. */
  verificado: boolean | null;
  falta: string | null;
  fotos: FotoInforme[];
}

/** Un día de trabajo con sus envíos: cada uno lleva su propio OK. */
export interface DiaInforme {
  id: number;
  numero: number;
  /** `AAAA-MM-DD`. */
  fecha: string;
  estado: EstadoDia;
  /** Falso si el día se movió de fecha o se anuló después de haber informado. */
  vigente: boolean;
  /** El vigente primero. */
  envios: EnvioInforme[];
  puedeResolver: boolean;
}

export interface InformeCampo {
  /** Días del plan vigente. */
  totalDias: number;
  dias: DiaInforme[];
  puntos: PuntoInforme[];
}

export function useInformeCampo(servicioId: number) {
  return useQuery({
    queryKey: ['servicio', servicioId, 'informe-campo'],
    queryFn: () => api.get<InformeCampo>(`/servicios/${servicioId}/informe-campo`),
    // Mientras la cuadrilla trabaja, las fotos van llegando sin recargar la página.
    refetchInterval: ({ state }) =>
      state.data?.dias.some((d) => d.estado === 'EN_CURSO') ? 60_000 : false,
  });
}

export function aprobarInformeCampo(id: number) {
  return api.post<EnvioInforme>(`/informes-campo/${id}/aprobar`);
}

export function devolverInformeCampo(id: number, motivo: string) {
  return api.post<EnvioInforme>(`/informes-campo/${id}/devolver`, { motivo });
}

/** Reporte por atender, con el servicio al que pertenece. */
export interface ReportePendiente extends ReporteCampo {
  servicio: { id: number; codigoActa: string; instalacion: { razonSocial: string } };
}

/** Todo lo que el líder informó y la oficina aún no resuelve, en las bases del usuario. */
export function useReportesPendientes() {
  return useQuery({
    queryKey: ['reportes-campo', 'pendientes'],
    queryFn: () => api.get<ReportePendiente[]>('/reportes-campo/pendientes'),
  });
}

export const TITULO_REPORTE: Record<ReporteCampo['tipo'], string> = {
  ADICIONAL: 'Adicional',
  INCIDENTE: 'Incidente',
  NO_EJECUTADO: 'No ejecutado',
  REPROGRAMAR: 'Pide reprogramar',
};

export function atenderReporteCampo(id: number, nota: string) {
  return api.post<ReporteCampo>(`/reportes-campo/${id}/atender`, { nota });
}

export function descartarReporteCampo(id: number, motivo: string) {
  return api.post<ReporteCampo>(`/reportes-campo/${id}/descartar`, { motivo });
}

export const claveArchivos = (servicioId: number, incluirAnulados: boolean) =>
  ['servicio', servicioId, 'archivos', { incluirAnulados }] as const;

export const claveAdicionales = (servicioId: number, incluirAnulados: boolean) =>
  ['servicio', servicioId, 'adicionales', { incluirAnulados }] as const;

export function useArchivosServicio(servicioId: number, incluirAnulados = false) {
  return useQuery({
    queryKey: claveArchivos(servicioId, incluirAnulados),
    queryFn: () =>
      api.get<ArchivoServicio[]>(`/servicios/${servicioId}/archivos`, {
        query: { incluirAnulados: incluirAnulados || undefined },
      }),
    placeholderData: keepPreviousData,
  });
}

export function useAdicionales(servicioId: number, incluirAnulados = false) {
  return useQuery({
    queryKey: claveAdicionales(servicioId, incluirAnulados),
    queryFn: () =>
      api.get<Adicional[]>(`/servicios/${servicioId}/adicionales`, {
        query: { incluirAnulados: incluirAnulados || undefined },
      }),
    placeholderData: keepPreviousData,
  });
}

/** Partidas activas con su tarifa vigente. Comparte caché con la prevalorización. */
export function usePartidasActivas(habilitado = true) {
  return useQuery({
    queryKey: ['partidas', { activo: true }],
    queryFn: () => api.get<PartidaOpcion[]>('/partidas', { query: { activo: true } }),
    enabled: habilitado,
    staleTime: 60_000,
  });
}

/** Requerimiento de materiales del rango. `baseId = null` suma todas las bases del usuario. */
export function useRequerimientoMateriales({ baseId, desde, hasta }: FiltroRequerimiento) {
  return useQuery({
    queryKey: ['requerimiento-materiales', { baseId, desde, hasta }],
    queryFn: () =>
      api.get<RequerimientoMateriales>('/requerimiento-materiales', {
        query: { baseId: baseId ?? undefined, desde, hasta },
      }),
    enabled: desde !== '' && hasta !== '' && desde <= hasta,
    placeholderData: keepPreviousData,
  });
}

/** Refresca la ficha (con documentos y adicionales) y las vistas que dependen del estado. */
export async function refrescarServicio(queryClient: QueryClient, servicioId: number) {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: ['servicio', servicioId] }),
    queryClient.invalidateQueries({ queryKey: ['servicios'] }),
    queryClient.invalidateQueries({ queryKey: ['programacion'] }),
    queryClient.invalidateQueries({ queryKey: ['alertas'] }),
    queryClient.invalidateQueries({ queryKey: ['reportes-campo'] }),
    queryClient.invalidateQueries({ queryKey: ['tablero'] }),
    queryClient.invalidateQueries({ queryKey: ['requerimiento-materiales'] }),
    // REQ-058: al cerrar un día o registrar un gasto cambia la valorización.
    queryClient.invalidateQueries({ queryKey: ['valorizacion', servicioId] }),
  ]);
}

// ───────────── Acciones ─────────────

export function iniciarServicio(servicioId: number, fechaHora: string) {
  return api.post<ServicioEjecucion>(`/servicios/${servicioId}/iniciar`, { fechaHora });
}

export function culminarServicio(
  servicioId: number,
  fechaHora: string,
  comentario?: string,
  /** REQ-058: lo realizado en el día y las horas ejecutadas (decimal como texto). */
  dia?: { realizado?: string; horasEjecutadas?: string },
  /** REQ-083: odómetro del vehículo de la cuadrilla, en kilómetros. */
  odometroKm?: number,
  /** REQ-125: por qué se culmina sin las fotos obligatorias. */
  motivoSinFotos?: string,
) {
  return api.post<ResultadoCulminar>(`/servicios/${servicioId}/culminar`, {
    fechaHora,
    comentario: comentario || undefined,
    realizado: dia?.realizado || undefined,
    horasEjecutadas: dia?.horasEjecutadas || undefined,
    odometroKm,
    motivoSinFotos: motivoSinFotos || undefined,
  });
}

export interface EvidenciaPendiente {
  descripcion: string;
  /** «falta 1 foto», «falta verificar el video»… */
  falta: string;
}

/** REQ-125: fotos obligatorias que faltan si el próximo cierre culmina el servicio. */
export function useEvidenciasPendientes(servicioId: number, habilitado = true) {
  return useQuery({
    queryKey: ['servicio', servicioId, 'evidencias'],
    queryFn: () =>
      api.get<{ faltan: EvidenciaPendiente[] }>(`/servicios/${servicioId}/evidencias-pendientes`),
    enabled: habilitado,
    // El líder puede estar enviándolas: se mira de nuevo cada vez que se abre.
    staleTime: 0,
    select: (datos) => datos.faltan,
  });
}

/** REQ-083: vehículo de la cuadrilla que cierra el día (o el servicio), con su último odómetro. */
export interface VehiculoDelServicio {
  id: number;
  placa: string;
  marca: string;
  modelo: string;
  odometroKm: number;
}

export function useVehiculoDelServicio(servicioId: number, habilitado = true) {
  return useQuery({
    queryKey: ['servicio', servicioId, 'vehiculo'],
    queryFn: () =>
      api.get<{ vehiculo: VehiculoDelServicio | null }>(`/servicios/${servicioId}/vehiculo`),
    enabled: habilitado,
    select: (datos) => datos.vehiculo,
  });
}

/** `true` si el error es el 409 de la regla R1 (sin prevalorización cerrada). */
export function esErrorR1(error: unknown): boolean {
  return (
    error instanceof ApiError && error.statusCode === 409 && /R1|prevalorizaci/i.test(error.message)
  );
}

export interface DatosAdicional {
  partidaId: number | null;
  descripcion: string;
  cantidad: string;
  montoUsd: string | null;
  motivoId: number;
  requiereAutorizacion: boolean;
  sustentoArchivoId: number;
  /** Propuesta del líder de la que sale el adicional (REQ-104). */
  reporteCampoId?: number;
}

export function crearAdicional(servicioId: number, datos: DatosAdicional) {
  return api.post<Adicional>(`/servicios/${servicioId}/adicionales`, {
    ...datos,
    // Con partida, la API calcula el monto con la tarifa vigente: no se envía.
    montoUsd: datos.partidaId === null ? datos.montoUsd : undefined,
  });
}

export function autorizarAdicional(id: number, autorizacionArchivoId: number | null) {
  return api.post<Adicional>(`/adicionales/${id}/autorizar`, {
    autorizacionArchivoId: autorizacionArchivoId ?? undefined,
  });
}

export function rechazarAdicional(id: number, comentario: string) {
  return api.post<Adicional>(`/adicionales/${id}/rechazar`, { comentario });
}

export function anularAdicional(id: number, motivo: string) {
  return api.post<Adicional>(`/adicionales/${id}/anular`, { motivo });
}

export function anularArchivo(id: number, motivo: string) {
  return api.post<ArchivoServicio>(`/archivos/${id}/anular`, { motivo });
}

// ───────────── Subida y descarga (multipart y blob, con el token del cliente) ─────────────

const BASE = '/api';

/** Como el cliente `api`, pero sin JSON: refresca la sesión una vez ante un 401. */
async function enviarCrudo(ruta: string, init: RequestInit): Promise<Response> {
  const pedir = () => {
    const cabeceras = new Headers(init.headers);
    const { token } = obtenerSesion();
    if (token) cabeceras.set('Authorization', `Bearer ${token}`);
    return fetch(`${BASE}${ruta}`, { ...init, headers: cabeceras, credentials: 'include' });
  };
  let respuesta: Response;
  try {
    respuesta = await pedir();
    if (respuesta.status === 401 && (await refrescarSesion())) respuesta = await pedir();
  } catch {
    throw new ApiError(0, 'No se pudo conectar con el servidor. Revisa tu conexión.');
  }
  if (respuesta.status === 401) {
    limpiarSesion();
    throw new ApiError(401, 'Tu sesión venció. Vuelve a iniciar sesión.');
  }
  return respuesta;
}

async function errorDe(respuesta: Response): Promise<ApiError> {
  let mensaje =
    respuesta.status === 413
      ? 'El archivo supera el máximo de 20 MB.'
      : `Ocurrió un error inesperado (${respuesta.status}).`;
  try {
    const cuerpo: unknown = await respuesta.json();
    if (cuerpo && typeof cuerpo === 'object' && 'message' in cuerpo) {
      const { message } = cuerpo as { message: unknown };
      if (Array.isArray(message)) mensaje = message.join('. ');
      else if (typeof message === 'string' && message) mensaje = message;
    }
  } catch {
    // Sin cuerpo JSON: queda el mensaje genérico.
  }
  return new ApiError(respuesta.status, mensaje);
}

/** Sube un documento de sustento al servicio (campo «archivo» y, si se indica, su tipo). */
export async function subirArchivoServicio(
  servicioId: number,
  archivo: File,
  tipoDocumentoId: number | null,
): Promise<ArchivoServicio> {
  const error = validarArchivoCliente(archivo);
  if (error) throw new ApiError(400, error);
  const cuerpo = new FormData();
  if (tipoDocumentoId !== null) cuerpo.append('tipoDocumentoId', String(tipoDocumentoId));
  cuerpo.append('archivo', archivo);
  const respuesta = await enviarCrudo(`/servicios/${servicioId}/archivos`, {
    method: 'POST',
    body: cuerpo,
  });
  if (!respuesta.ok) throw await errorDe(respuesta);
  return (await respuesta.json()) as ArchivoServicio;
}

/**
 * Sube el archivo de sustento de un requisito de homologación (REQ-056). Queda en los archivos
 * del servicio, con las mismas validaciones. Devuelve el requisito actualizado.
 */
export async function subirSustentoRequisito<T>(requisitoId: number, archivo: File): Promise<T> {
  const error = validarArchivoCliente(archivo);
  if (error) throw new ApiError(400, error);
  const cuerpo = new FormData();
  cuerpo.append('archivo', archivo);
  const respuesta = await enviarCrudo(`/homologacion/requisitos/${requisitoId}/sustento`, {
    method: 'POST',
    body: cuerpo,
  });
  if (!respuesta.ok) throw await errorDe(respuesta);
  return (await respuesta.json()) as T;
}

/** Nombre del archivo según `Content-Disposition` (prefiere `filename*` en UTF-8). */
function nombreDeDisposicion(cabecera: string | null): string | null {
  if (!cabecera) return null;
  const utf8 = /filename\*=UTF-8''([^;]+)/i.exec(cabecera);
  if (utf8?.[1]) {
    try {
      return decodeURIComponent(utf8[1]);
    } catch {
      // Codificación inválida: se intenta con `filename`.
    }
  }
  return /filename="([^"]+)"/i.exec(cabecera)?.[1] ?? null;
}

/** Descarga con la cabecera Authorization y guarda el resultado como archivo. */
async function descargar(ruta: string, nombrePorDefecto: string): Promise<void> {
  const respuesta = await enviarCrudo(ruta, { method: 'GET' });
  if (!respuesta.ok) throw await errorDe(respuesta);
  const blob = await respuesta.blob();
  const nombre =
    nombreDeDisposicion(respuesta.headers.get('Content-Disposition')) ?? nombrePorDefecto;
  const url = URL.createObjectURL(blob);
  const enlace = document.createElement('a');
  enlace.href = url;
  enlace.download = nombre;
  document.body.appendChild(enlace);
  enlace.click();
  enlace.remove();
  // Se libera después: algunos navegadores aún leen la URL tras el clic.
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

/** Documentos del vehículo que se adjuntan como archivo (REQ-092). */
export type DocumentoVehiculo = 'soat' | 'revision-tecnica';

/** Adjunta (o reemplaza) el SOAT o la revisión técnica de un vehículo. */
export async function subirDocumentoVehiculo(
  vehiculoId: number,
  tipo: DocumentoVehiculo,
  archivo: File,
): Promise<void> {
  const error = validarArchivoCliente(archivo);
  if (error) throw new ApiError(400, error);
  const cuerpo = new FormData();
  cuerpo.append('archivo', archivo);
  const respuesta = await enviarCrudo(`/vehiculos/${vehiculoId}/documentos/${tipo}`, {
    method: 'POST',
    body: cuerpo,
  });
  if (!respuesta.ok) throw await errorDe(respuesta);
}

export function descargarDocumentoVehiculo(
  vehiculoId: number,
  tipo: DocumentoVehiculo,
  nombre: string,
) {
  return descargar(`/vehiculos/${vehiculoId}/documentos/${tipo}`, nombre);
}

export function descargarArchivoServicio(archivo: { id: number; nombreOriginal: string }) {
  return descargar(`/archivos/${archivo.id}/descargar`, archivo.nombreOriginal);
}

export function descargarExcelRequerimiento(filtro: FiltroRequerimiento) {
  return descargarRequerimiento(filtro, 'excel');
}

/** REQ-084: el requerimiento en Excel o en PDF, con los filtros de la pantalla. */
export function descargarRequerimiento(
  { baseId, desde, hasta }: FiltroRequerimiento,
  formato: 'excel' | 'pdf',
) {
  const consulta = new URLSearchParams({ desde, hasta });
  if (baseId !== null) consulta.set('baseId', String(baseId));
  return descargar(
    `/requerimiento-materiales/${formato}?${consulta.toString()}`,
    `requerimiento-materiales-${desde}-a-${hasta}.${formato === 'pdf' ? 'pdf' : 'xlsx'}`,
  );
}

/** Comprobantes de la rendición de un gasto (REQ-098): depósito, sustento y saldo. */
export type ComprobanteGasto = 'abono' | 'sustento' | 'saldo';

/** Adjunta (o reemplaza) un comprobante del gasto. Devuelve el gasto actualizado. */
export async function subirComprobanteGasto<T>(
  gastoId: number,
  tipo: ComprobanteGasto,
  archivo: File,
): Promise<T> {
  const error = validarArchivoCliente(archivo);
  if (error) throw new ApiError(400, error);
  const cuerpo = new FormData();
  cuerpo.append('archivo', archivo);
  const respuesta = await enviarCrudo(`/gastos/${gastoId}/comprobantes/${tipo}`, {
    method: 'POST',
    body: cuerpo,
  });
  if (!respuesta.ok) throw await errorDe(respuesta);
  return (await respuesta.json()) as T;
}

export function descargarComprobanteGasto(gastoId: number, tipo: ComprobanteGasto, nombre: string) {
  return descargar(`/gastos/${gastoId}/comprobantes/${tipo}`, nombre);
}
