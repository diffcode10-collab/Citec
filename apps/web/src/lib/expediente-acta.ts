import type {
  AccesoriosTanque,
  AvisoActa,
  ClaveElemento,
  Elemento,
  ElementosInstalacion,
  EstadoExpediente,
  FormatoInforme,
  GrupoCotizacion,
  ModoCasillero,
  ModoItemInforme,
  MotivoSinFoto,
  Observaciones,
  ObservacionesEquipos,
  ParteExpediente,
  PlazoCierre,
  RolTanque,
  SeccionFoto,
  TipoAnexo,
  UbicacionDeFoto,
} from '@citec/shared';
import { useQuery } from '@tanstack/react-query';
import { api, ApiError, refrescarSesion } from './api';
import { obtenerSesion } from './sesion';

/** `GET /expedientes-acta` (REQ-099). */
export interface FilaExpediente {
  servicioId: number;
  codigoActa: string;
  base: string;
  actividad: string;
  numeroInstalacion: string;
  cliente: string;
  culminadoEn: string | null;
  montoFinal: string | null;
  tieneFinal: boolean;
  ultimaVersion: number | null;
  estado: EstadoExpediente;
  /** REQ-119: plazo para completar el informe y el acta; `null` si ya no corre. */
  cierre: PlazoCierre | null;
  /** Informes de campo que esperan el OK del analista (REQ-158). */
  porAprobar: number;
  /** Solo mientras la cuadrilla trabaja: cuánto va y cuántas fotos llegaron. */
  avance: { diasCerrados: number; dias: number; fotos: number } | null;
}

export interface CampoExpedienteApi {
  clave: string;
  etiqueta: string;
  parte: ParteExpediente;
  maximo: number;
  opcional: boolean;
  ayuda: string | null;
  automatico: string;
  manual: string | null;
  valor: string;
  falta: boolean;
}

export const DATOS_TANQUE = [
  { clave: 'capacidad', nombre: 'Capacidad (gal)' },
  { clave: 'serie', nombre: 'N.° de serie' },
  { clave: 'anio', nombre: 'Año de fabricación' },
  { clave: 'tipo', nombre: 'Tipo de tanque' },
  { clave: 'fabricante', nombre: 'Fabricante' },
  { clave: 'porcentaje', nombre: '% actual' },
] as const;
export type DatoTanque = (typeof DATOS_TANQUE)[number]['clave'];

/** Id del tanque nuevo de una rotación mientras no esté en el maestro (REQ-149). */
export const TANQUE_POR_ESCRIBIR = 0;

export interface TanqueExpediente {
  id: number;
  /** En una rotación, si es el que se retira o el que se instala; `null` en lo demás. */
  rol: RolTanque | null;
  automatico: Record<DatoTanque, string>;
  valores: Record<DatoTanque, string>;
  faltan: DatoTanque[];
  accesoriosTanque: AccesoriosTanque;
  accesorios: AccesoriosTanque;
  difiereDelTanque: boolean;
}

export interface LineaCotizacion {
  id: number | null;
  codigo: string | null;
  descripcion: string;
  unidad: string | null;
  cantidad: string;
  precioUnitario: string;
  total: string;
  grupo: GrupoCotizacion;
  grupoAutomatico: GrupoCotizacion;
  /** Lleva la marca «( * )» de la nota al pie (REQ-149). */
  conNota: boolean;
}

export interface FirmanteElegido {
  id: number;
  nombre: string;
  cargo: string | null;
  tieneFirma: boolean;
}

export interface ArchivoExpediente {
  id: number;
  nombre: string;
  mime: string;
}

/** Grupo de fotos del informe; si viene de una plantilla es un casillero con su exigencia. */
export interface GrupoDeFotosApi {
  id: number;
  descripcion: string;
  modo: ModoCasillero;
  fotosMinimas: number;
  obligatorio: boolean;
  verificado: boolean;
  completo: boolean;
  /** Lo que falta si es obligatorio («faltan 2 fotos»); `null` si nada. */
  falta: string | null;
  /** Lo agregó un técnico desde la app de campo, aparte de la plantilla (REQ-148). */
  deCampo?: boolean;
  /** Sección del informe largo donde sale (REQ-153). */
  seccion: SeccionFoto;
  tanqueId: number | null;
  /** Por qué no lleva foto; `null` si la lleva o si falta. */
  sinFoto: MotivoSinFoto | null;
  fotos: {
    id: number;
    archivo: ArchivoExpediente;
    /** «Antes» o «Después»; `null` si no aplica. */
    momento?: string | null;
    /** Sale al pie de la foto; la escribe el técnico en la app o el analista aquí. */
    descripcion?: string | null;
    /** Quién, cuándo y a qué distancia la tomó en la app; `null` si se subió desde la web. */
    campo?: ({ tomadaEn: string | null; por?: string | null } & UbicacionDeFoto) | null;
  }[];
}

export interface Expediente {
  servicioId: number;
  codigoActa: string;
  base: string;
  actividad: string;
  anulado: boolean;
  tieneFinal: boolean;
  /** Falso mientras la cuadrilla todavía trabaja: las fotos siguen llegando (REQ-158). */
  culminado: boolean;
  estado: EstadoExpediente;
  campos: CampoExpedienteApi[];
  cotizacion: {
    versionId: number | null;
    numeroVersion: number | null;
    grupos: { grupo: GrupoCotizacion; titulo: string; lineas: LineaCotizacion[] }[];
    total: string;
  };
  tanques: TanqueExpediente[];
  /** Solo en una rotación: el tanque nuevo elegido y los que se pueden elegir (REQ-149). */
  rotacion: { tanqueNuevoId: number | null; candidatos: TanqueExpediente[] } | null;
  documentos: { numero: number; nombre: string; automatico: boolean; marcado: boolean }[];
  /** Informe corto o largo (REQ-153); el automático es el de la plantilla de la actividad. */
  formato: FormatoInforme;
  formatoAutomatico: FormatoInforme;
  /** Accesorios en redes y equipos del acta, y los guardados en la instalación. */
  elementos: Record<ClaveElemento, Elemento[]>;
  elementosInstalacion: Record<ClaveElemento, Elemento[]>;
  recomendaciones: string[];
  observaciones: Observaciones;
  observacionesEquipos: ObservacionesEquipos;
  conclusiones: string[] | null;
  grupos: GrupoDeFotosApi[];
  /** Plantilla de informe de la actividad (REQ-100); `null` si no tiene una activa. */
  plantilla: { id: number; nombre: string; porAplicar: number } | null;
  anexos: { id: number; tipo: TipoAnexo; titulo: string; archivo: ArchivoExpediente }[];
  responsable: FirmanteElegido | null;
  cotizador: FirmanteElegido | null;
  ingeniero: FirmanteElegido | null;
  incluirLegajo: boolean;
  legajo: { id: number; titulo: string; vence: string | null; vencido: boolean }[];
  versiones: {
    id: number;
    numero: number;
    paginas: number;
    creadoEn: string;
    generadoPor: string | null;
  }[];
  faltantes: string[];
  /** Lo que Solgas suele observar: no impide generar el PDF (REQ-154). */
  avisos: AvisoActa[];
}

export interface DocumentoLegajo {
  id: number;
  titulo: string;
  vence: string | null;
  venceTexto: string | null;
  vencido: boolean;
  nombre: string;
  mime: string;
  tamanoBytes: number;
}

/** `GET /firmantes`. */
export interface Firmante {
  id: number;
  nombre: string;
  cargo: string | null;
  documento: string | null;
  colegiatura: string | null;
  telefono: string | null;
  correo: string | null;
  activo: boolean;
  tieneFirma: boolean;
  documentos: DocumentoLegajo[];
}

export interface ConclusionPropuesta {
  texto: string;
  pendiente: boolean;
}

/** Cuerpo de `PUT /expedientes-acta/:servicioId`: solo lo corregido o llenado a mano. */
export interface GuardarExpediente {
  datos: {
    campos: Record<string, string>;
    documentos: Record<string, boolean>;
    conclusiones: string[] | null;
    tanques: Record<
      string,
      Partial<Record<DatoTanque, string>> & { accesorios?: AccesoriosTanque }
    >;
    gruposLinea: Record<string, GrupoCotizacion>;
    lineasConNota: string[];
    tanqueNuevoId: number | null;
    /** `null`: el de la plantilla. */
    formatoInforme: FormatoInforme | null;
    /** Solo los tipos que difieren de los de la instalación. */
    elementos: ElementosInstalacion;
    recomendaciones: string[];
    observaciones: Observaciones;
    observacionesEquipos: ObservacionesEquipos;
  };
  responsableId: number | null;
  cotizadorId: number | null;
  ingenieroId: number | null;
  incluirLegajo: boolean;
}

export const CLAVE_EXPEDIENTES = ['expedientes-acta'] as const;
export const claveExpediente = (servicioId: number) =>
  [...CLAVE_EXPEDIENTES, 'detalle', servicioId] as const;
export const CLAVE_FIRMANTES = ['firmantes'] as const;
export const CLAVE_PLANTILLAS_INFORME = ['plantillas-informe'] as const;

export interface ItemPlantillaInforme {
  id: number;
  descripcion: string;
  modo: ModoItemInforme;
  fotosMinimas: number;
  porTanque: boolean;
  obligatorio: boolean;
  /** Sección del informe largo donde sale su foto (REQ-153). */
  seccion: SeccionFoto;
}

export interface PlantillaInforme {
  id: number;
  nombre: string;
  titulo: string;
  formato: FormatoInforme;
  conclusiones: string[];
  activo: boolean;
  actividades: { id: number; nombre: string }[];
  items: ItemPlantillaInforme[];
}

export interface PlantillasInforme {
  plantillas: PlantillaInforme[];
  actividades: { id: number; nombre: string; plantillaInformeId: number | null }[];
}

export function usePlantillasInforme() {
  return useQuery({
    queryKey: CLAVE_PLANTILLAS_INFORME,
    queryFn: () => api.get<PlantillasInforme>('/plantillas-informe'),
  });
}

export interface FiltroExpedientes {
  baseId: number | null;
  desde: string;
  hasta: string;
  q: string;
}

export function useExpedientes(filtro: FiltroExpedientes) {
  return useQuery({
    queryKey: [...CLAVE_EXPEDIENTES, 'lista', filtro],
    queryFn: () =>
      api.get<FilaExpediente[]>('/expedientes-acta', {
        query: { baseId: filtro.baseId, desde: filtro.desde, hasta: filtro.hasta, q: filtro.q },
      }),
  });
}

export function useExpediente(servicioId: number) {
  return useQuery({
    queryKey: claveExpediente(servicioId),
    queryFn: () => api.get<Expediente>(`/expedientes-acta/${servicioId}`),
    enabled: Number.isInteger(servicioId) && servicioId > 0,
  });
}

export function useFirmantes() {
  return useQuery({
    queryKey: CLAVE_FIRMANTES,
    queryFn: () => api.get<Firmante[]>('/firmantes'),
  });
}

/** Sube un archivo (campo «archivo») con campos de texto adicionales; devuelve el JSON. */
export async function subirConCampos<T>(
  ruta: string,
  archivo: File | Blob,
  nombre: string,
  campos: Record<string, string> = {},
): Promise<T> {
  const enviar = () => {
    const cuerpo = new FormData();
    for (const [clave, valor] of Object.entries(campos)) cuerpo.append(clave, valor);
    cuerpo.append('archivo', archivo, nombre);
    const cabeceras = new Headers({ Accept: 'application/json' });
    const { token } = obtenerSesion();
    if (token) cabeceras.set('Authorization', `Bearer ${token}`);
    return fetch(`/api${ruta}`, {
      method: 'POST',
      body: cuerpo,
      headers: cabeceras,
      credentials: 'include',
    });
  };
  let respuesta: Response;
  try {
    respuesta = await enviar();
    if (respuesta.status === 401 && (await refrescarSesion())) respuesta = await enviar();
  } catch {
    throw new ApiError(0, 'No se pudo conectar con el servidor. Revisa tu conexión.');
  }
  const texto = await respuesta.text();
  let datos: unknown;
  try {
    datos = texto ? JSON.parse(texto) : undefined;
  } catch {
    datos = undefined;
  }
  if (!respuesta.ok) {
    let mensaje = `No se pudo subir el archivo (${respuesta.status}).`;
    if (datos && typeof datos === 'object' && 'message' in datos) {
      const { message } = datos as { message: unknown };
      if (Array.isArray(message)) mensaje = message.join('. ');
      else if (typeof message === 'string' && message) mensaje = message;
    }
    throw new ApiError(respuesta.status, mensaje);
  }
  return datos as T;
}

/** Lado mayor de una foto del informe: suficiente para media hoja A4 impresa. */
const LADO_MAXIMO_FOTO = 1600;

/**
 * Reduce una foto antes de subirla (JPEG, lado mayor de 1600 px): las del celular pesan varios MB
 * y el expediente lleva decenas. Si el navegador no puede leerla, se sube tal cual.
 */
export async function reducirFoto(archivo: File): Promise<{ blob: Blob; nombre: string }> {
  try {
    const mapa = await createImageBitmap(archivo, { imageOrientation: 'from-image' });
    const escala = Math.min(1, LADO_MAXIMO_FOTO / Math.max(mapa.width, mapa.height));
    if (escala === 1 && archivo.size <= 1_500_000) {
      mapa.close();
      return { blob: archivo, nombre: archivo.name };
    }
    const lienzo = document.createElement('canvas');
    lienzo.width = Math.round(mapa.width * escala);
    lienzo.height = Math.round(mapa.height * escala);
    const contexto = lienzo.getContext('2d');
    if (!contexto) throw new Error('sin lienzo');
    contexto.drawImage(mapa, 0, 0, lienzo.width, lienzo.height);
    mapa.close();
    const blob = await new Promise<Blob | null>((listo) =>
      lienzo.toBlob(listo, 'image/jpeg', 0.85),
    );
    if (!blob) throw new Error('sin imagen');
    return { blob, nombre: archivo.name.replace(/\.[^.]+$/, '') + '.jpg' };
  } catch {
    return { blob: archivo, nombre: archivo.name };
  }
}
