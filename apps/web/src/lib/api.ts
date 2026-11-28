import { establecerSesion, establecerToken, limpiarSesion, obtenerSesion } from './sesion';
import type { Usuario } from './sesion';

const BASE = '/api';

/** Error devuelto por la API (`{ statusCode, message }`) o por la red (`statusCode` 0). */
export class ApiError extends Error {
  readonly statusCode: number;

  constructor(statusCode: number, message: string) {
    super(message);
    this.name = 'ApiError';
    this.statusCode = statusCode;
  }
}

type ValorConsulta = string | number | boolean | null | undefined;

export interface OpcionesApi {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  /** Se envía como JSON. */
  body?: unknown;
  /** Parámetros de consulta; se omiten los vacíos. */
  query?: Record<string, ValorConsulta>;
  signal?: AbortSignal;
}

export interface RespuestaSesion {
  accessToken: string;
  usuario?: Usuario;
}

function armarUrl(ruta: string, query?: Record<string, ValorConsulta>): string {
  const url = `${BASE}${ruta.startsWith('/') ? ruta : `/${ruta}`}`;
  if (!query) return url;
  const parametros = new URLSearchParams();
  for (const [clave, valor] of Object.entries(query)) {
    if (valor !== undefined && valor !== null && valor !== '') parametros.set(clave, String(valor));
  }
  const consulta = parametros.toString();
  return consulta ? `${url}?${consulta}` : url;
}

async function enviar(ruta: string, opciones: OpcionesApi): Promise<Response> {
  const cabeceras = new Headers({ Accept: 'application/json' });
  const { token } = obtenerSesion();
  if (token) cabeceras.set('Authorization', `Bearer ${token}`);
  if (opciones.body !== undefined) cabeceras.set('Content-Type', 'application/json');

  try {
    return await fetch(armarUrl(ruta, opciones.query), {
      method: opciones.method ?? 'GET',
      headers: cabeceras,
      credentials: 'include',
      body: opciones.body !== undefined ? JSON.stringify(opciones.body) : undefined,
      signal: opciones.signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    throw new ApiError(
      0,
      'No se pudo conectar con el servidor. Revisa tu conexión e inténtalo de nuevo.',
    );
  }
}

async function leerError(respuesta: Response): Promise<ApiError> {
  // 502–504: el proxy responde, pero la API está caída o reiniciándose.
  let mensaje =
    respuesta.status >= 502 && respuesta.status <= 504
      ? 'El servidor no está disponible en este momento. Inténtalo de nuevo en unos minutos.'
      : `Ocurrió un error inesperado (${respuesta.status}).`;
  try {
    const cuerpo: unknown = await respuesta.json();
    if (cuerpo && typeof cuerpo === 'object' && 'message' in cuerpo) {
      const { message } = cuerpo as { message: unknown };
      // Nest devuelve un arreglo cuando falla la validación.
      if (Array.isArray(message)) mensaje = message.join('. ');
      else if (typeof message === 'string' && message) mensaje = message;
    }
  } catch {
    // Respuesta sin JSON: se conserva el mensaje genérico.
  }
  return new ApiError(respuesta.status, mensaje);
}

async function leerCuerpo<T>(respuesta: Response): Promise<T> {
  if (respuesta.status === 204) return undefined as T;
  const texto = await respuesta.text();
  // NestJS responde 200 sin cuerpo cuando el controlador devuelve `null` («no hay dato»).
  // Se entrega `null` y no `undefined`: React Query no admite `undefined` como dato.
  return (texto ? JSON.parse(texto) : null) as T;
}

let refrescoEnCurso: Promise<boolean> | null = null;

/**
 * Pide un token nuevo con la cookie de refresco. Las llamadas simultáneas comparten
 * una sola petición (el token de refresco puede rotar en cada uso).
 */
export function refrescarSesion(): Promise<boolean> {
  refrescoEnCurso ??= (async () => {
    try {
      const respuesta = await enviar('/auth/refresh', { method: 'POST' });
      if (!respuesta.ok) return false;
      const datos = await leerCuerpo<RespuestaSesion | undefined>(respuesta);
      if (!datos?.accessToken) return false;
      if (datos.usuario) establecerSesion(datos.accessToken, datos.usuario);
      else establecerToken(datos.accessToken);
      return true;
    } catch {
      return false;
    }
  })().finally(() => {
    refrescoEnCurso = null;
  });
  return refrescoEnCurso;
}

const RUTAS_SIN_REFRESCO = ['/auth/login', '/auth/refresh', '/auth/logout'];

/**
 * Cliente HTTP de la app. Ante un 401 intenta refrescar la sesión una vez y reintenta;
 * si no se puede, limpia la sesión (el router lleva entonces a `/login`).
 */
export async function api<T = unknown>(ruta: string, opciones: OpcionesApi = {}): Promise<T> {
  let respuesta = await enviar(ruta, opciones);

  if (respuesta.status === 401 && !RUTAS_SIN_REFRESCO.some((r) => ruta.startsWith(r))) {
    if (await refrescarSesion()) {
      respuesta = await enviar(ruta, opciones);
    }
    if (respuesta.status === 401) {
      limpiarSesion();
      throw new ApiError(401, 'Tu sesión venció. Vuelve a iniciar sesión.');
    }
  }

  if (!respuesta.ok) throw await leerError(respuesta);
  return leerCuerpo<T>(respuesta);
}

type SinMetodo = Omit<OpcionesApi, 'method' | 'body'>;

api.get = <T = unknown>(ruta: string, opciones?: SinMetodo) =>
  api<T>(ruta, { ...opciones, method: 'GET' });
api.post = <T = unknown>(ruta: string, body?: unknown, opciones?: SinMetodo) =>
  api<T>(ruta, { ...opciones, method: 'POST', body });
api.put = <T = unknown>(ruta: string, body?: unknown, opciones?: SinMetodo) =>
  api<T>(ruta, { ...opciones, method: 'PUT', body });
api.patch = <T = unknown>(ruta: string, body?: unknown, opciones?: SinMetodo) =>
  api<T>(ruta, { ...opciones, method: 'PATCH', body });
api.delete = <T = unknown>(ruta: string, opciones?: SinMetodo) =>
  api<T>(ruta, { ...opciones, method: 'DELETE' });

/** Mensaje apto para mostrar al usuario a partir de cualquier error. */
export function mensajeDeError(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  return 'Ocurrió un error inesperado. Inténtalo de nuevo.';
}
