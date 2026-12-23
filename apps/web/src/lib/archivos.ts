import { ApiError, refrescarSesion } from './api';
import { obtenerSesion } from './sesion';

const BASE = '/api';

/** Igual que el cliente `api`, pero para archivos: reintenta una vez tras refrescar la sesión. */
async function enviarArchivo(ruta: string, init: RequestInit): Promise<Response> {
  const armar = () => {
    const cabeceras = new Headers(init.headers);
    const { token } = obtenerSesion();
    if (token) cabeceras.set('Authorization', `Bearer ${token}`);
    return cabeceras;
  };

  let respuesta: Response;
  try {
    respuesta = await fetch(`${BASE}${ruta}`, {
      ...init,
      headers: armar(),
      credentials: 'include',
    });
  } catch {
    throw new ApiError(0, 'No se pudo conectar con el servidor. Revisa tu conexión.');
  }

  if (respuesta.status === 401 && (await refrescarSesion())) {
    respuesta = await fetch(`${BASE}${ruta}`, {
      ...init,
      headers: armar(),
      credentials: 'include',
    });
  }
  return respuesta;
}

/** Trae un archivo protegido sin descargarlo, para mostrarlo en la página (vista previa). */
export async function obtenerArchivo(ruta: string): Promise<Blob> {
  const respuesta = await enviarArchivo(ruta, { method: 'GET' });
  if (!respuesta.ok) {
    throw new ApiError(respuesta.status, 'No se pudo generar el documento. Inténtalo de nuevo.');
  }
  return respuesta.blob();
}

/** Descarga un archivo (por ejemplo, una plantilla .xlsx) y dispara la descarga en el navegador. */
export async function descargarArchivo(ruta: string, nombre: string): Promise<void> {
  const respuesta = await enviarArchivo(ruta, { method: 'GET' });
  if (!respuesta.ok) {
    throw new ApiError(respuesta.status, 'No se pudo descargar el archivo. Inténtalo de nuevo.');
  }
  const blob = await respuesta.blob();
  const url = URL.createObjectURL(blob);
  const enlace = document.createElement('a');
  enlace.href = url;
  enlace.download = nombre;
  document.body.appendChild(enlace);
  enlace.click();
  enlace.remove();
  URL.revokeObjectURL(url);
}

/** Sube un archivo en el campo «archivo». `simular=true` solo valida sin escribir en la base. */
export async function importarArchivo<T>(
  ruta: string,
  archivo: File,
  simular: boolean,
): Promise<T> {
  const cuerpo = new FormData();
  cuerpo.append('archivo', archivo);
  const respuesta = await enviarArchivo(`${ruta}?simular=${simular ? 'true' : 'false'}`, {
    method: 'POST',
    body: cuerpo,
  });

  const texto = await respuesta.text();
  let datos: unknown;
  try {
    datos = texto ? JSON.parse(texto) : undefined;
  } catch {
    datos = undefined;
  }

  if (!respuesta.ok) {
    let mensaje = `Ocurrió un error inesperado (${respuesta.status}).`;
    if (datos && typeof datos === 'object' && 'message' in datos) {
      const { message } = datos as { message: unknown };
      if (Array.isArray(message)) mensaje = message.join('. ');
      else if (typeof message === 'string' && message) mensaje = message;
    }
    throw new ApiError(respuesta.status, mensaje);
  }
  return datos as T;
}

/** Resultado de una importación desde Excel (igual en instalaciones, materiales y partidas). */
export interface ResultadoImportacion {
  filas: number;
  nuevas: number;
  existentes: number;
  errores: { fila: number; columna: string; mensaje: string }[];
  simulado: boolean;
  cargado: boolean;
}
