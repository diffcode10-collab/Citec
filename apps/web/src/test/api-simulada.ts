import { vi } from 'vitest';

type Respuesta = { status: number; cuerpo?: unknown };
type Manejador = (peticion: {
  cuerpo: unknown;
  cabeceras: Headers;
  /** Parámetros de consulta de la petición (la clave del manejador no los incluye). */
  consulta: URLSearchParams;
}) => Respuesta | Promise<Respuesta>;

/**
 * Sustituye `fetch` por una API de mentira. Las claves son «MÉTODO /ruta» (sin el prefijo /api).
 * Lo que no esté declarado responde 404, y `POST /auth/refresh` responde 401 (sin sesión previa).
 */
export function simularApi(manejadores: Record<string, Manejador | Respuesta>) {
  const simulacion = vi.fn(async (entrada: RequestInfo | URL, opciones: RequestInit = {}) => {
    const ruta = String(entrada)
      .replace(/^\/api/, '')
      .split('?')[0];
    const clave = `${opciones.method ?? 'GET'} ${ruta}`;
    const manejador =
      manejadores[clave] ??
      (clave === 'POST /auth/refresh'
        ? { status: 401, cuerpo: { statusCode: 401, message: 'Sin sesión' } }
        : { status: 404, cuerpo: { statusCode: 404, message: `Sin simular: ${clave}` } });
    const respuesta =
      typeof manejador === 'function'
        ? await manejador({
            cuerpo: typeof opciones.body === 'string' ? JSON.parse(opciones.body) : undefined,
            cabeceras: new Headers(opciones.headers),
            consulta: new URLSearchParams(String(entrada).split('?')[1] ?? ''),
          })
        : manejador;
    return new Response(respuesta.cuerpo === undefined ? null : JSON.stringify(respuesta.cuerpo), {
      status: respuesta.status,
      headers: { 'Content-Type': 'application/json' },
    });
  });
  vi.stubGlobal('fetch', simulacion);
  return simulacion;
}

export const USUARIO_DE_PRUEBA = {
  id: 'u-1',
  usuario: 'analista.demo',
  nombre: 'Ana Lista Demo',
  rol: 'ANALISTA',
  bases: ['CTL'],
} as const;
