/**
 * Control operativo: Gantt proyectado vs. real (REQ-036), descargas autenticadas de
 * formatos y reportes (REQ-034, REQ-041) y registro de notificaciones por correo (REQ-033).
 */
import { AVISOS_CORREO } from '@citec/shared';
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
  type UseQueryResult,
} from '@tanstack/react-query';
import { useCallback, useState } from 'react';
import { api, ApiError, mensajeDeError, refrescarSesion } from './api';
import { useAgenda, type FiltroAgenda, type ServicioAgenda } from './datos';
import { obtenerSesion } from './sesion';

// ───────────────────────────── Gantt proyectado vs. real ─────────────────────────────

/** Servicio de la agenda con su ejecución real (ISO o null), tal como lo devuelve la API. */
export interface ServicioAgendaReal extends ServicioAgenda {
  inicioReal: string | null;
  culminadoEn: string | null;
}

/** La misma consulta (y caché) que `useAgenda`, con el tipo ampliado con la ejecución real. */
export function useAgendaReal(filtro: FiltroAgenda): UseQueryResult<ServicioAgendaReal[]> {
  return useAgenda(filtro) as UseQueryResult<ServicioAgendaReal[]>;
}

const HORA_MS = 3_600_000;
const DIA_MS = 86_400_000;
/** Lima no tiene horario de verano: UTC−5 todo el año. */
const DESFASE_LIMA = '-05:00';

const fmtDiaLima = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' });

/** Día de Lima (`AAAA-MM-DD`) de un instante. */
export function diaLima(instante: Date | number): string {
  return fmtDiaLima.format(instante);
}

/** Ejecución real y retraso de un servicio respecto de lo programado. */
export interface EjecucionServicio {
  /** Día de Lima en que empezó la ejecución real, o null si no empezó. */
  inicioDia: string | null;
  /** Día de Lima en que culminó, o hoy si sigue en ejecución; null si no empezó. */
  finDia: string | null;
  /** Empezó y todavía no culmina. */
  enCurso: boolean;
  /** Culminó después de lo programado, o lo programado ya pasó sin culminar. */
  retrasado: boolean;
  /** Horas de retraso (redondeadas hacia arriba); 0 si no hay retraso. */
  horasRetraso: number;
}

/**
 * Fin programado del día: su hora de fin (REQ-057); si no, hora + duración si se conocen ambas;
 * si no, el final del día programado (hora de Lima).
 */
export function finProgramado(servicio: ServicioAgenda): number {
  const dia = servicio.fechaProgramada.slice(0, 10);
  if (servicio.horaFin) {
    const fin = Date.parse(`${dia}T${servicio.horaFin}:00${DESFASE_LIMA}`);
    // REQ-091: un turno que cruza la medianoche termina al día siguiente.
    const nocturno =
      servicio.horaProgramada !== null &&
      servicio.horaProgramada !== undefined &&
      servicio.horaFin < servicio.horaProgramada;
    return nocturno ? fin + 24 * HORA_MS : fin;
  }
  const duracion = servicio.duracionHoras === null ? NaN : Number(servicio.duracionHoras);
  if (servicio.horaProgramada && Number.isFinite(duracion) && duracion > 0) {
    return Date.parse(`${dia}T${servicio.horaProgramada}:00${DESFASE_LIMA}`) + duracion * HORA_MS;
  }
  return Date.parse(`${dia}T00:00:00${DESFASE_LIMA}`) + DIA_MS;
}

/** Compara la ejecución real con lo programado. `ahora` se inyecta para las pruebas. */
export function evaluarEjecucion(
  servicio: ServicioAgendaReal,
  ahora: number = Date.now(),
): EjecucionServicio {
  const inicio = servicio.inicioReal ? Date.parse(servicio.inicioReal) : NaN;
  const culminado = servicio.culminadoEn ? Date.parse(servicio.culminadoEn) : NaN;
  const tieneInicio = Number.isFinite(inicio);
  const tieneFin = Number.isFinite(culminado);
  // La culminación sin inicio registrado se dibuja como un tramo de un solo punto.
  const desde = tieneInicio ? inicio : tieneFin ? culminado : NaN;
  const enCurso = tieneInicio && !tieneFin;

  const plan = finProgramado(servicio);
  let horasRetraso = 0;
  if (tieneFin) {
    if (culminado > plan) horasRetraso = Math.ceil((culminado - plan) / HORA_MS);
  } else if (
    servicio.dia?.estado !== 'EJECUTADO' &&
    servicio.estado !== 'EJECUTADO' &&
    servicio.estado !== 'CANCELADO' &&
    ahora > plan
  ) {
    horasRetraso = Math.ceil((ahora - plan) / HORA_MS);
  }

  return {
    inicioDia: Number.isFinite(desde) ? diaLima(desde) : null,
    finDia: tieneFin ? diaLima(culminado) : enCurso ? diaLima(ahora) : null,
    enCurso,
    retrasado: horasRetraso > 0,
    horasRetraso,
  };
}

/** «3 h» o «2 d» (desde 24 h se cuenta en días, redondeando hacia arriba). */
export function textoRetraso(horas: number): string {
  return horas < 24 ? `${horas} h` : `${Math.ceil(horas / 24)} d`;
}

// ───────────────────────────── Descargas autenticadas ─────────────────────────────

type ValorConsulta = string | number | null | undefined;

function armarRuta(ruta: string, query: Record<string, ValorConsulta> = {}): string {
  const parametros = new URLSearchParams();
  for (const [clave, valor] of Object.entries(query)) {
    if (valor !== undefined && valor !== null && valor !== '') parametros.set(clave, String(valor));
  }
  const consulta = parametros.toString();
  return `/api${ruta}${consulta ? `?${consulta}` : ''}`;
}

/** Nombre del archivo en `Content-Disposition` (`filename*=` o `filename=`). */
function nombreDeCabecera(cabecera: string | null): string | null {
  if (!cabecera) return null;
  const extendido = /filename\*=(?:UTF-8'')?([^;]+)/i.exec(cabecera);
  if (extendido?.[1]) {
    try {
      return decodeURIComponent(extendido[1].trim().replace(/^"|"$/g, ''));
    } catch {
      // Codificación inválida: se intenta con `filename=`.
    }
  }
  const simple = /filename="?([^";]+)"?/i.exec(cabecera);
  return simple?.[1]?.trim() || null;
}

async function mensajeDeRespuesta(respuesta: Response): Promise<string> {
  try {
    const cuerpo: unknown = await respuesta.json();
    if (cuerpo && typeof cuerpo === 'object' && 'message' in cuerpo) {
      const { message } = cuerpo as { message: unknown };
      if (Array.isArray(message)) return message.join('. ');
      if (typeof message === 'string' && message) return message;
    }
  } catch {
    // Sin JSON: mensaje genérico.
  }
  return `No se pudo descargar el archivo (${respuesta.status}). Inténtalo de nuevo.`;
}

/**
 * Descarga un archivo protegido: `fetch` con el token de la sesión (un `<a href>` directo no
 * lleva `Authorization`), reintenta una vez tras refrescar la sesión y guarda el blob con el
 * nombre que manda el servidor (o `nombrePorDefecto`). Devuelve el nombre usado.
 */
export async function descargarConToken(
  ruta: string,
  query: Record<string, ValorConsulta>,
  nombrePorDefecto: string,
): Promise<string> {
  const url = armarRuta(ruta, query);
  const pedir = () => {
    const cabeceras = new Headers();
    const { token } = obtenerSesion();
    if (token) cabeceras.set('Authorization', `Bearer ${token}`);
    return fetch(url, { method: 'GET', headers: cabeceras, credentials: 'include' });
  };

  let respuesta: Response;
  try {
    respuesta = await pedir();
    if (respuesta.status === 401 && (await refrescarSesion())) respuesta = await pedir();
  } catch {
    throw new ApiError(0, 'No se pudo conectar con el servidor. Revisa tu conexión.');
  }
  if (!respuesta.ok) throw new ApiError(respuesta.status, await mensajeDeRespuesta(respuesta));

  const nombre = nombreDeCabecera(respuesta.headers.get('Content-Disposition')) ?? nombrePorDefecto;
  const blob = await respuesta.blob();
  const enlace = URL.createObjectURL(blob);
  const ancla = document.createElement('a');
  ancla.href = enlace;
  ancla.download = nombre;
  ancla.hidden = true;
  document.body.appendChild(ancla);
  ancla.click();
  ancla.remove();
  // Se libera después del clic para que el navegador alcance a leer el blob.
  setTimeout(() => URL.revokeObjectURL(enlace), 0);
  return nombre;
}

/**
 * Estado de una descarga por clave (un botón por reporte o formato): cuál está en curso y
 * el último error, para mostrarlo junto al botón.
 */
export function useDescarga() {
  const [enCurso, setEnCurso] = useState<string | null>(null);
  const [error, setError] = useState<{ clave: string; mensaje: string } | null>(null);

  const descargar = useCallback(
    async (
      clave: string,
      ruta: string,
      query: Record<string, ValorConsulta>,
      nombrePorDefecto: string,
    ) => {
      setEnCurso(clave);
      setError(null);
      try {
        await descargarConToken(ruta, query, nombrePorDefecto);
      } catch (e) {
        setError({ clave, mensaje: mensajeDeError(e) });
      } finally {
        setEnCurso(null);
      }
    },
    [],
  );

  return { descargar, enCurso, error };
}

// ───────────────────────────── Reportes (REQ-034) ─────────────────────────────

/** Reporte disponible, de `GET /api/reportes`. */
export interface ReporteDisponible {
  codigo: string;
  nombre: string;
  descripcion: string;
  /** Ruta del .xlsx (sin `/api`), p. ej. `/reportes/servicios.xlsx`. */
  ruta: string;
  /** Fecha sobre la que filtran `desde` y `hasta`. */
  fechaFiltro: string;
}

export function useReportes() {
  return useQuery({
    queryKey: ['reportes'],
    queryFn: () => api.get<ReporteDisponible[]>('/reportes'),
    staleTime: 5 * 60_000,
  });
}

// ───────────────────────────── Notificaciones (REQ-033) ─────────────────────────────

export const ESTADOS_NOTIFICACION = ['ENVIADA', 'PENDIENTE', 'ERROR', 'OMITIDA'] as const;
export type EstadoNotificacion = (typeof ESTADOS_NOTIFICACION)[number];

/** Tipos conocidos (la API acepta cualquier texto; estos son los que genera hoy). */
export const TIPOS_NOTIFICACION: Record<string, string> = {
  ...Object.fromEntries(AVISOS_CORREO.map((aviso) => [aviso.tipo, aviso.nombre])),
  PRUEBA: 'Correo de prueba',
};

/** Notificación registrada, de `GET /api/notificaciones`. */
export interface Notificacion {
  id: number;
  clave: string;
  tipo: string;
  /** Correos separados por coma. */
  destinatarios: string;
  asunto: string;
  cuerpo: string;
  entidad: string | null;
  entidadId: string | null;
  estado: EstadoNotificacion;
  intentos: number;
  error: string | null;
  creadoEn: string;
  enviadoEn: string | null;
}

export interface ListaNotificaciones {
  total: number;
  pagina: number;
  porPagina: number;
  datos: Notificacion[];
}

export interface FiltroNotificaciones {
  estado?: EstadoNotificacion;
  tipo?: string;
  desde?: string;
  hasta?: string;
  pagina: number;
  porPagina: number;
}

/** `habilitado = false` deja la consulta en pausa (por ejemplo, para un rol sin acceso). */
export function useNotificaciones(filtro: FiltroNotificaciones, habilitado = true) {
  return useQuery({
    enabled: habilitado,
    queryKey: ['notificaciones', filtro],
    queryFn: () =>
      api.get<ListaNotificaciones>('/notificaciones', {
        query: {
          estado: filtro.estado,
          tipo: filtro.tipo,
          desde: filtro.desde,
          hasta: filtro.hasta,
          pagina: filtro.pagina,
          porPagina: filtro.porPagina,
        },
      }),
    placeholderData: keepPreviousData,
  });
}

/** Procesos programados que se pueden ejecutar a pedido. */
export const PROCESOS_NOTIFICACION = [
  {
    codigo: 'plazos-12h',
    nombre: 'Plazos de 12 h',
    descripcion: 'Marca fuera de plazo lo culminado sin valorizar y avisa.',
  },
  {
    codigo: 'adicionales-pendientes',
    nombre: 'Adicionales pendientes',
    descripcion: 'Avisa a cada base de sus adicionales por aprobar.',
  },
  {
    codigo: 'fechas-limite',
    nombre: 'Fechas límite',
    descripcion: 'Avisa de los servicios por vencer o vencidos.',
  },
  {
    codigo: 'documentos-personal',
    nombre: 'Documentos del personal',
    descripcion: 'Avisa del SCTR, examen médico e inducción por vencer.',
  },
  {
    codigo: 'sin-inicio',
    nombre: 'Servicios sin inicio',
    descripcion: 'Avisa de los trabajos de hoy que pasaron su hora sin inicio registrado.',
  },
  {
    codigo: 'sin-evidencias',
    nombre: 'Servicios sin evidencias',
    descripcion: 'Avisa de los ejecutados sin las fotos obligatorias.',
  },
  {
    codigo: 'cierre-documentario',
    nombre: 'Cierre documentario',
    descripcion: 'Avisa de los ejecutados con el informe y el acta por vencer.',
  },
  {
    codigo: 'vencimientos-instalacion',
    nombre: 'Vencimientos de instalaciones',
    descripcion: 'Avisa del preventivo, la recertificación y la inspección por vencer.',
  },
  {
    codigo: 'stock-bajo-minimo',
    nombre: 'Stock bajo el mínimo',
    descripcion: 'Avisa a cada base de sus materiales bajo el stock mínimo.',
  },
  {
    codigo: 'reintentos',
    nombre: 'Reintentos',
    descripcion: 'Vuelve a enviar los correos que fallaron.',
  },
] as const;
export type ProcesoNotificacion = (typeof PROCESOS_NOTIFICACION)[number]['codigo'];

/** Resumen que devuelve cada proceso: números sueltos y, a veces, `notificaciones` anidado. */
export type ResumenProceso = Record<string, unknown>;

export function useEjecutarProceso() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (proceso: ProcesoNotificacion) =>
      api.post<ResumenProceso>(`/notificaciones/ejecutar/${proceso}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['notificaciones'] }),
  });
}

export function useCorreoPrueba() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (correo: string) =>
      api.post<Notificacion | null>('/notificaciones/prueba', { correo }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['notificaciones'] }),
  });
}
