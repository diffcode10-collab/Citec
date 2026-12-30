/**
 * Registro diario de ejecución (REQ-058): por cada día trabajado, lo realizado y lo gastado.
 * Al cerrar el día, lo gastado entra a la valorización (versión abierta o la siguiente). Las
 * reglas las valida la API; los montos llegan como texto (Decimal) y nunca pasan por `float`.
 */
import type { EstadoDia, TipoGastoDia } from '@citec/shared';
import { useQuery } from '@tanstack/react-query';
import { api } from './api';

export interface RefSimple {
  id: number;
  codigo: string;
  nombre: string;
}

/** Gasto del día, de `GET /servicios/:id/registro-diario`. */
export interface GastoDia {
  id: number;
  servicioDiaId: number;
  tipo: TipoGastoDia;
  seccion: string;
  descripcion: string;
  unidad: string | null;
  /** Decimal como texto. */
  cantidad: string;
  moneda: 'USD' | 'PEN';
  /** Decimal como texto (costo para CITEC, congelado al registrar). */
  costoUnitario: string;
  /** cantidad × costo unitario, con 2 decimales. */
  costoTotal: string;
  cobrable: boolean;
  creadoEn: string;
  anuladoEn: string | null;
  motivoAnulacion: string | null;
  persona: { id: number; nombres: string; apellidos: string } | null;
  perfil: RefSimple | null;
  material: { id: number; codigo: string; descripcion: string } | null;
  tipoOtro: RefSimple | null;
  archivo: { id: number; nombreOriginal: string; anuladoEn: string | null } | null;
  creadoPor: { id: number; nombre: string } | null;
  /** REQ-101: lo registró el líder desde la app de campo. */
  desdeCampo?: boolean;
  /** Versiones de la valorización que ya lo incluyen. */
  lineas: {
    realizada: boolean | null;
    version: { id: number; numero: number; estado: string };
  }[];
}

/** Día con lo realizado y lo gastado. */
export interface DiaRegistro {
  id: number;
  numero: number;
  /** ISO (día). */
  fecha: string;
  horaInicio: string | null;
  horaFin: string | null;
  horasEstimadas: string | null;
  /** REQ-080: turnos (nulo si es uno solo) y cuadrilla del día. */
  turnos?: { horaInicio: string; horaFin: string }[] | null;
  cuadrilla?: { id: number; codigo: string; nombre: string | null } | null;
  /** REQ-087: cuadrilla armada y vehículo elegido al programar. */
  armada?: boolean;
  vehiculo?: { id: number; placa: string; marca: string; modelo: string } | null;
  estado: EstadoDia;
  inicioReal: string | null;
  finReal: string | null;
  horasEjecutadas: string | null;
  realizado: string | null;
  anuladoEn: string | null;
  motivoAnulacion: string | null;
  cerradoPor: { id: number; nombre: string } | null;
  gastos: GastoDia[];
  /** Costo de los gastos vigentes, por moneda (texto con 2 decimales). */
  costoTotal: Partial<Record<'USD' | 'PEN', string>>;
}

/** Versión de la valorización que cambió al cerrar un día o registrar un gasto. */
export interface CambioValorizacion {
  versionId: number;
  numero: number;
  estado: string;
  agregadas: number;
  versionNueva: boolean;
}

/** Clave bajo la del servicio: refrescar el servicio refresca su registro diario. */
export const claveRegistroDiario = (servicioId: number) =>
  ['servicio', servicioId, 'registro-diario'] as const;

export function useRegistroDiario(servicioId: number, habilitado = true) {
  return useQuery({
    queryKey: claveRegistroDiario(servicioId),
    queryFn: () => api.get<DiaRegistro[]>(`/servicios/${servicioId}/registro-diario`),
    enabled: habilitado,
  });
}

export interface DatosGasto {
  tipo: TipoGastoDia;
  personaId?: number;
  perfilId?: number;
  materialId?: number;
  tipoOtroId?: number;
  descripcion?: string;
  unidad?: string;
  cantidad: string;
  costoUnitario?: string;
  moneda?: 'USD' | 'PEN';
  cobrable?: boolean;
  archivoId?: number;
  /** REQ-140: gasto previsto que este concreta. */
  previstoId?: number;
}

/** Gasto previsto o asociado desde el módulo Gastos, de `GET /servicios/:id/gastos-asociados`. */
export interface GastoAsociado {
  id: number;
  previsto: boolean;
  codigoTipo: TipoGastoDia | null;
  tipo: string;
  /** ISO (día): la prevista si aún no se ejecuta. */
  fecha: string;
  concepto: string;
  detalle: string | null;
  moneda: 'USD' | 'PEN';
  montoEstimado: string | null;
  montoDepositado: string | null;
  responsable: { id: number; nombre: string } | null;
}

/** Bajo la clave del servicio: refrescar el servicio los refresca. */
export function useGastosAsociados(servicioId: number) {
  return useQuery({
    queryKey: ['servicio', servicioId, 'gastos-asociados'],
    queryFn: () => api.get<GastoAsociado[]>(`/servicios/${servicioId}/gastos-asociados`),
  });
}

export interface DatosGastoPrevisto {
  tipo: TipoGastoDia;
  fecha: string;
  concepto: string;
  detalle: string | null;
  montoEstimado: string;
  moneda: 'USD' | 'PEN';
  responsableId: number | null;
}

export function registrarGastoPrevisto(servicioId: number, datos: DatosGastoPrevisto) {
  return api.post<GastoAsociado>(`/servicios/${servicioId}/gastos-previstos`, datos);
}

export function eliminarGastoPrevisto(servicioId: number, gastoId: number, motivo: string) {
  return api.post(`/servicios/${servicioId}/gastos-previstos/${gastoId}/eliminar`, { motivo });
}

export interface ResultadoGasto {
  gasto: GastoDia;
  valorizacion: CambioValorizacion | null;
}

export function registrarGasto(servicioId: number, diaId: number, datos: DatosGasto) {
  return api.post<ResultadoGasto>(`/servicios/${servicioId}/dias/${diaId}/gastos`, datos);
}

export function anularGasto(servicioId: number, gastoId: number, motivo: string) {
  return api.post<ResultadoGasto>(`/servicios/${servicioId}/gastos/${gastoId}/anular`, {
    motivo,
  });
}

/** «Se agregó a la versión 2 (nueva)» o `null` si la valorización no cambió. */
export function textoCambioValorizacion(cambio: CambioValorizacion | null | undefined) {
  if (!cambio) return null;
  if (cambio.versionNueva) {
    return `Se abrió la versión ${cambio.numero} de la valorización con lo registrado.`;
  }
  return `La versión ${cambio.numero} de la valorización se actualizó con lo registrado.`;
}

// ───────────── Opciones del formulario ─────────────

export interface PerfilOpcion {
  id: number;
  codigo: string;
  nombre: string;
  unidad: string;
  costo: string;
  moneda: 'USD' | 'PEN';
  activo: boolean;
}

export interface PersonaOpcion {
  id: number;
  nombres: string;
  apellidos: string;
  perfilManoObraId?: number | null;
  base?: { codigo: string } | null;
}

export interface MaterialOpcion {
  id: number;
  codigo: string;
  descripcion: string;
  unidad: string;
  facturable: boolean;
}

/** Perfiles de mano de obra activos. Comparte caché con el maestro. */
export function usePerfilesActivos(habilitado = true) {
  return useQuery({
    queryKey: ['perfiles-mano-obra', { estado: 'activos' }],
    queryFn: () => api.get<PerfilOpcion[]>('/perfiles-mano-obra', { query: { activo: true } }),
    enabled: habilitado,
    staleTime: 60_000,
  });
}

/** Personal activo (todas las bases del usuario). */
export function usePersonalActivo(habilitado = true) {
  return useQuery({
    queryKey: ['personas', { activo: true }],
    queryFn: () => api.get<PersonaOpcion[]>('/personas', { query: { activo: true } }),
    enabled: habilitado,
    staleTime: 60_000,
  });
}

/** Materiales activos. */
export function useMaterialesActivos(habilitado = true) {
  return useQuery({
    queryKey: ['materiales', { activo: true }],
    queryFn: () => api.get<MaterialOpcion[]>('/materiales', { query: { activo: true } }),
    enabled: habilitado,
    staleTime: 60_000,
  });
}
