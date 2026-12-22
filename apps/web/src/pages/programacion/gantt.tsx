import {
  AlarmClockIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CalendarDaysIcon,
  CircleAlertIcon,
  FileDownIcon,
  LoaderCircleIcon,
  ShieldCheckIcon,
  UsersIcon,
} from 'lucide-react';
import {
  compararPrioridad,
  ETIQUETA_HOMOLOGACION_LISTA,
  etiquetaPrioridad,
  homologacionLista,
  NOMBRE_ESTADO_HOMOLOGACION,
  textoNumeroDia,
} from '@citec/shared';
import { Link } from '@tanstack/react-router';
import { type ReactNode, useEffect, useId, useMemo, useState } from 'react';
import { EstadoBadge, ORDEN_ESTADOS, PRESENTACION_ESTADO } from '@/components/estado-badge';
import { PageHeader } from '@/components/page-header';
import { ICONO_PRIORIDAD } from '@/components/prioridad-badge';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { mensajeDeError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import {
  evaluarEjecucion,
  textoRetraso,
  useAgendaReal,
  useDescarga,
  type EjecucionServicio,
  type ServicioAgendaReal,
} from '@/lib/control';
import {
  CODIGO_CUADRILLA_ARMADA,
  useBases,
  useCapacidadSemanal,
  useCuadrillasDetalle,
  type Base,
  type CapacidadCuadrilla,
  type CapacidadSemanal,
  type CargaDiaCuadrilla,
  type CuadrillaDetalle,
  type PersonaCuadrilla,
} from '@/lib/datos';
import type { PersonalDia } from '@/lib/personal-dia';
import { textoHorarioDia } from '@/lib/dias';
import { textoPersonal } from '@/lib/personal-dia';
import { formatearFecha, formatearFechaHora, formatearPorcentaje, hoyISO } from '@/lib/formato';
import type { Rol } from '@/lib/sesion';
import { cn } from '@/lib/utils';

// ───────────── Bases que el usuario puede ver ─────────────

/** Roles que ven las tres bases (coincide con ROLES_GLOBALES de la API). */
const ROLES_TODAS_LAS_BASES: readonly Rol[] = ['GERENCIA', 'COORDINACION', 'ADMINISTRACION'];

/**
 * Bases que el usuario puede elegir en el Gantt y en la nota diaria, y la base con la que
 * arranca la pantalla: la primera de sus bases (los roles globales ven todas y arrancan en la
 * primera de la lista). `GET /bases` devuelve todas las bases activas, por eso se filtra aquí.
 */
export function useBasesVisibles(): {
  lista: Base[];
  inicial: Base | null;
  isLoading: boolean;
  isError: boolean;
  error: unknown;
} {
  const { usuario } = useAuth();
  const bases = useBases();
  const lista = useMemo(() => {
    const todas = bases.data ?? [];
    if (!usuario) return [];
    if (ROLES_TODAS_LAS_BASES.includes(usuario.rol)) return todas;
    const propias: readonly string[] = usuario.bases;
    return todas.filter((base) => propias.includes(base.codigo));
  }, [bases.data, usuario]);
  const inicial = useMemo(() => {
    const propia = usuario?.bases[0];
    return lista.find((base) => base.codigo === propia) ?? lista[0] ?? null;
  }, [lista, usuario]);
  return {
    lista,
    inicial,
    isLoading: bases.isLoading,
    isError: bases.isError,
    error: bases.error,
  };
}

// ───────────── Utilidades de fecha (trabajamos con AAAA-MM-DD en UTC) ─────────────

/** Suma (o resta) días a una fecha `AAAA-MM-DD` y devuelve otra `AAAA-MM-DD`. */
function sumarDias(iso: string, dias: number): string {
  const base = Date.parse(`${iso}T00:00:00Z`);
  return new Date(base + dias * 86_400_000).toISOString().slice(0, 10);
}

/** Lunes de la semana a la que pertenece la fecha `AAAA-MM-DD`. */
function inicioSemana(iso: string): string {
  const diaSemana = new Date(`${iso}T00:00:00Z`).getUTCDay(); // 0 = domingo
  return sumarDias(iso, -((diaSemana + 6) % 7));
}

/** `Date` a medianoche UTC, estable para dar formato sin saltos de zona horaria. */
function fechaUTC(iso: string): Date {
  return new Date(`${iso}T00:00:00Z`);
}

const fmtDiaSemana = new Intl.DateTimeFormat('es-PE', { weekday: 'short', timeZone: 'UTC' });
const fmtDiaNumero = new Intl.DateTimeFormat('es-PE', { day: '2-digit', timeZone: 'UTC' });
const fmtRango = new Intl.DateTimeFormat('es-PE', {
  day: '2-digit',
  month: 'short',
  timeZone: 'UTC',
});
const fmtLarga = new Intl.DateTimeFormat('es-PE', {
  weekday: 'long',
  day: '2-digit',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});

type Vista = 'dia' | 'semana';

/** Fila del Gantt: una cuadrilla. `detalle` es null si la cuadrilla no está en el maestro activo. */
interface FilaCuadrilla {
  id: number;
  codigo: string;
  nombre: string | null;
  detalle: CuadrillaDetalle | null;
  /** REQ-087: personal de una cuadrilla armada (no está en el maestro). */
  armada?: PersonalDia[];
}

function nombreCompleto(persona: PersonaCuadrilla): string {
  return `${persona.apellidos}, ${persona.nombres}`;
}

/**
 * Un servicio vence si su fecha límite ya pasó y todavía no está ejecutado ni cancelado. Sin
 * fecha límite (REQ-054) nunca se marca vencido.
 */
function esVencido(servicio: ServicioAgendaReal): boolean {
  if (estadoDeBarra(servicio) === 'EJECUTADO' || servicio.estado === 'CANCELADO') return false;
  if (!servicio.fechaLimite) return false;
  return servicio.fechaLimite.slice(0, 10) < hoyISO();
}

/**
 * Estado con que se dibuja la barra de un día (REQ-057): un día ya trabajado se ve ejecutado
 * aunque el servicio siga en ejecución por sus otros días.
 */
function estadoDeBarra(servicio: ServicioAgendaReal) {
  return servicio.dia?.estado === 'EJECUTADO' ? 'EJECUTADO' : servicio.estado;
}

/** Clave de la barra: el día (un servicio de varios días tiene una barra por día). */
const claveDeBarra = (servicio: ServicioAgendaReal) => servicio.dia?.id ?? servicio.id;

/** «Día 2/4» si el servicio dura varios días; `null` si es de un solo día. */
function textoDia(servicio: ServicioAgendaReal): string | null {
  const dia = servicio.dia;
  return dia && dia.total > 1 ? `Día ${textoNumeroDia(dia.numero, dia.total)}` : null;
}

// ───────────── Ubicación de cada servicio en la grilla (columnas y carriles) ─────────────

/** Tramo real dentro del rango visible (índices de columna) o fuera de él. */
type TramoReal =
  | { tipo: 'visible'; desde: number; hasta: number; cortaIzq: boolean; cortaDer: boolean }
  | { tipo: 'fuera'; lado: 'antes' | 'despues' };

interface ItemGantt {
  servicio: ServicioAgendaReal;
  ejecucion: EjecucionServicio;
  /** Columna del día programado. */
  columna: number;
  real: TramoReal | null;
  /** Columnas que ocupa el ítem completo (programado + real). */
  inicio: number;
  fin: number;
  carril: number;
}

function tramoReal(ejecucion: EjecucionServicio, dias: string[]): TramoReal | null {
  if (!ejecucion.inicioDia) return null;
  const primero = dias[0] ?? '';
  const ultimo = dias[dias.length - 1] ?? '';
  const finDia = ejecucion.finDia ?? ejecucion.inicioDia;
  if (finDia < primero) return { tipo: 'fuera', lado: 'antes' };
  if (ejecucion.inicioDia > ultimo) return { tipo: 'fuera', lado: 'despues' };
  const cortaIzq = ejecucion.inicioDia < primero;
  const cortaDer = finDia > ultimo;
  return {
    tipo: 'visible',
    desde: cortaIzq ? 0 : dias.indexOf(ejecucion.inicioDia),
    hasta: cortaDer ? dias.length - 1 : dias.indexOf(finDia),
    cortaIzq,
    cortaDer,
  };
}

/**
 * Coloca los servicios de una cuadrilla en carriles: cada ítem ocupa de su primera a su
 * última columna, y dos ítems comparten carril solo si no se pisan. Sin la capa real,
 * queda un carril por servicio del mismo día (igual que una pila por celda).
 */
function ubicarEnCarriles(
  servicios: ServicioAgendaReal[],
  dias: string[],
  mostrarReal: boolean,
  ahora: number,
): { items: ItemGantt[]; carriles: number } {
  const items: ItemGantt[] = [];
  for (const servicio of servicios) {
    const columna = dias.indexOf(servicio.fechaProgramada.slice(0, 10));
    if (columna < 0) continue;
    const ejecucion = evaluarEjecucion(servicio, ahora);
    const real = mostrarReal ? tramoReal(ejecucion, dias) : null;
    const inicio = real?.tipo === 'visible' ? Math.min(columna, real.desde) : columna;
    const fin = real?.tipo === 'visible' ? Math.max(columna, real.hasta) : columna;
    items.push({ servicio, ejecucion, columna, real, inicio, fin, carril: 0 });
  }
  items.sort(
    (a, b) =>
      a.inicio - b.inicio ||
      (a.servicio.horaProgramada ?? '99:99').localeCompare(b.servicio.horaProgramada ?? '99:99') ||
      compararPrioridad(a.servicio.prioridad, b.servicio.prioridad) ||
      a.fin - b.fin ||
      claveDeBarra(a.servicio) - claveDeBarra(b.servicio),
  );
  const finDeCarril: number[] = [];
  for (const item of items) {
    let carril = finDeCarril.findIndex((fin) => fin < item.inicio);
    if (carril < 0) carril = finDeCarril.length;
    finDeCarril[carril] = item.fin;
    item.carril = carril;
  }
  return { items, carriles: Math.max(finDeCarril.length, 1) };
}

// ───────────── Barra programada (un servicio) ─────────────

function BarraServicio({
  servicio,
  ejecucion,
}: {
  servicio: ServicioAgendaReal;
  ejecucion: EjecucionServicio;
}) {
  const { icono: Icono, clases, etiqueta } = PRESENTACION_ESTADO[estadoDeBarra(servicio)];
  const vencido = esVencido(servicio);
  const dia = textoDia(servicio);
  // REQ-080: con varios turnos, «08:00–12:00 y 14:00–18:00».
  const horario = textoHorarioDia({
    horaInicio: servicio.horaProgramada,
    horaFin: servicio.horaFin,
    turnos: servicio.turnos,
  });
  const retraso = ejecucion.retrasado ? textoRetraso(ejecucion.horasRetraso) : null;
  const duracion = servicio.duracionHoras ? `${Number(servicio.duracionHoras)} h` : null;
  const prioridad = etiquetaPrioridad(servicio.prioridad);
  // REQ-059: el personal asignado ese día (no la plantilla de la cuadrilla).
  const personal = textoPersonal(servicio.personal);
  // REQ-056: concluida, el servicio lleva la etiqueta «Homologación lista».
  const lista = homologacionLista(servicio);
  const homologacion = !servicio.requiereHomologacion
    ? null
    : lista
      ? ETIQUETA_HOMOLOGACION_LISTA
      : `Requiere homologación (${NOMBRE_ESTADO_HOMOLOGACION[servicio.estadoHomologacion ?? 'ELABORADO']})`;
  // Detalle completo en el `title` (al pasar el mouse) y en el texto para lectores de pantalla.
  const detalle = [
    `Acta ${servicio.codigoActa}`,
    dia,
    etiqueta,
    horario,
    duracion,
    prioridad ? `Prioridad ${prioridad.toLowerCase()}` : null,
    `Inst. ${servicio.instalacion.numero} · ${servicio.instalacion.razonSocial}`,
    servicio.actividad.nombre,
    personal ? `Personal: ${personal}` : null,
    servicio.coordinadoConCliente ? 'Coordinado con el cliente' : null,
    homologacion,
    vencido ? 'Vencido' : null,
    retraso ? `Retraso de ${retraso}` : null,
  ]
    .filter(Boolean)
    .join(' · ');
  const distintivos =
    dia || vencido || retraso || servicio.prioridad || servicio.requiereHomologacion;
  // Etiqueta en líneas cortas para que se lea completa aun en la vista semanal (REQ-049):
  // la hora (y la duración), el N.° y el nombre de la instalación y, debajo, los distintivos con texto
  // (vencido, retraso, prioridad y homologación), no solo con un ícono. El detalle completo va en el `title`.
  return (
    <div
      className={cn(
        'flex flex-col gap-0.5 rounded-sm px-1.5 py-1 text-xs leading-tight',
        clases,
        vencido && 'ring-2 ring-alerta-vencido ring-offset-1',
        retraso && 'outline-2 outline-offset-2 outline-advertencia outline-dashed',
      )}
      title={detalle}
    >
      <span aria-hidden="true" className="flex min-w-0 items-center gap-1">
        <Icono className="size-3.5 shrink-0" />
        <span className="cifras shrink-0 text-[0.8125rem] font-semibold">{horario}</span>
        {duracion ? <span className="cifras truncate">· {duracion}</span> : null}
      </span>
      <span aria-hidden="true" className="cifras block truncate font-semibold">
        {servicio.instalacion.numero}
      </span>
      <span aria-hidden="true" className="block truncate">
        {servicio.instalacion.razonSocial}
      </span>
      {distintivos ? (
        <span aria-hidden="true" className="mt-0.5 flex flex-wrap gap-1">
          {dia ? (
            <Distintivo icono={CalendarDaysIcon} className="cifras bg-background text-foreground">
              {dia}
            </Distintivo>
          ) : null}
          {vencido ? (
            <Distintivo icono={CircleAlertIcon} className="bg-alerta-vencido text-white">
              Vencido
            </Distintivo>
          ) : null}
          {retraso ? (
            <Distintivo
              icono={AlarmClockIcon}
              className="cifras bg-advertencia-fondo text-advertencia"
            >
              +{retraso}
            </Distintivo>
          ) : null}
          {servicio.prioridad ? (
            <Distintivo
              icono={ICONO_PRIORIDAD[servicio.prioridad]}
              className="bg-background text-foreground"
            >
              {prioridad}
            </Distintivo>
          ) : null}
          {servicio.requiereHomologacion ? (
            <Distintivo
              icono={ShieldCheckIcon}
              className={lista ? 'bg-exito-fondo text-exito' : 'bg-background text-foreground'}
            >
              {lista ? 'Homolog. lista' : 'Homolog.'}
            </Distintivo>
          ) : null}
        </span>
      ) : null}
      <span className="sr-only">{detalle}.</span>
    </div>
  );
}

/** Distintivo de la barra del Gantt: ícono y texto corto sobre un fondo que contrasta. */
function Distintivo({
  icono: Icono,
  className,
  children,
}: {
  icono: typeof AlarmClockIcon;
  className: string;
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center gap-0.5 rounded-sm px-1 py-px text-[0.6875rem] font-semibold',
        className,
      )}
    >
      <Icono className="size-3" />
      {children}
    </span>
  );
}

// ───────────── Barra real (ejecución de inicio a culminación, o hasta hoy) ─────────────

function descripcionReal(servicio: ServicioAgendaReal, ejecucion: EjecucionServicio): string {
  const inicio = formatearFechaHora(servicio.inicioReal ?? servicio.culminadoEn);
  if (ejecucion.enCurso) return `Ejecución real: en curso desde ${inicio}`;
  return `Ejecución real: del ${inicio} al ${formatearFechaHora(servicio.culminadoEn)}`;
}

function BarraReal({
  item,
  tramo,
}: {
  item: ItemGantt;
  tramo: Extract<TramoReal, { tipo: 'visible' }>;
}) {
  const descripcion = `${descripcionReal(item.servicio, item.ejecucion)}${
    tramo.cortaIzq ? ' (empezó antes del rango visible)' : ''
  }${tramo.cortaDer ? ' (continúa después del rango visible)' : ''}`;
  return (
    <div
      role="img"
      aria-label={descripcion}
      title={descripcion}
      className="flex h-3 items-center gap-0.5 text-muted-foreground"
    >
      {tramo.cortaIzq ? <ChevronLeftIcon aria-hidden="true" className="size-3 shrink-0" /> : null}
      <span
        aria-hidden="true"
        className={cn(
          'h-1.5 min-w-1.5 flex-1',
          item.ejecucion.enCurso
            ? 'rounded-l-full bg-[repeating-linear-gradient(90deg,var(--foreground)_0_6px,transparent_6px_9px)]'
            : 'rounded-full bg-foreground',
        )}
      />
      {tramo.cortaDer ? <ChevronRightIcon aria-hidden="true" className="size-3 shrink-0" /> : null}
    </div>
  );
}

/** Ejecución real fuera del rango visible: una nota breve bajo la barra programada. */
function RealFuera({ item, lado }: { item: ItemGantt; lado: 'antes' | 'despues' }) {
  const descripcion = descripcionReal(item.servicio, item.ejecucion);
  return (
    <p
      title={descripcion}
      className="flex items-center gap-0.5 text-[0.65rem] leading-tight text-muted-foreground"
    >
      {lado === 'antes' ? <ChevronLeftIcon aria-hidden="true" className="size-3" /> : null}
      <span>Real {lado === 'antes' ? 'antes del rango' : 'después del rango'}</span>
      {lado === 'despues' ? <ChevronRightIcon aria-hidden="true" className="size-3" /> : null}
      <span className="sr-only">. {descripcion}</span>
    </p>
  );
}

// ───────────── Encabezado de fila: cuadrilla con su personal en un popover ─────────────

function CeldaCuadrilla({ fila }: { fila: FilaCuadrilla }) {
  const detalle = fila.detalle;
  if (fila.armada) return <CeldaCuadrillaArmada personal={fila.armada} />;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="flex w-full items-center justify-between gap-2 rounded-sm px-1 py-1 text-left hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <span className="min-w-0">
            <span className="cifras text-sm font-medium">{fila.codigo}</span>
            {fila.nombre ? (
              <span className="block truncate text-xs font-normal text-muted-foreground">
                {fila.nombre}
              </span>
            ) : null}
          </span>
          <UsersIcon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64">
        <h3 className="text-sm font-semibold">
          Personal · <span className="cifras">{fila.codigo}</span>
        </h3>
        <p className="mt-0.5 text-xs text-muted-foreground">
          Equipo base de la cuadrilla. Quién va cada día se ve en el detalle de cada barra.
        </p>
        {detalle === null ? (
          <p className="mt-2 text-sm text-muted-foreground">
            No hay detalle del personal de esta cuadrilla.
          </p>
        ) : (
          <div className="mt-2 flex flex-col gap-3 text-sm">
            <div>
              <p className="text-xs text-muted-foreground">Líder</p>
              <p>{detalle.lider ? nombreCompleto(detalle.lider) : 'Sin líder asignado'}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">
                Integrantes ({detalle.integrantes.length})
              </p>
              {detalle.integrantes.length === 0 ? (
                <p className="text-muted-foreground">Sin integrantes.</p>
              ) : (
                <ul className="mt-1 flex flex-col gap-1">
                  {detalle.integrantes.map((persona) => (
                    <li key={persona.id} className="flex items-center justify-between gap-2">
                      <span>{nombreCompleto(persona)}</span>
                      {persona.cargo ? (
                        <span className="shrink-0 text-xs text-muted-foreground">
                          {persona.cargo.nombre}
                        </span>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}

/**
 * REQ-087: cuadrilla armada al programar. Muestra a sus integrantes (el líder primero) y su
 * capacidad, que es la cantidad de personas asignadas.
 */
function CeldaCuadrillaArmada({ personal }: { personal: PersonalDia[] }) {
  const ordenado = [...personal].sort((a, b) => Number(b.esLider) - Number(a.esLider));
  const capacidad = `${personal.length} ${personal.length === 1 ? 'persona' : 'personas'}`;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="flex w-full items-center justify-between gap-2 rounded-sm px-1 py-1 text-left hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <span className="min-w-0">
            <span className="text-sm font-medium">{CODIGO_CUADRILLA_ARMADA}</span>
            <span className="block truncate text-xs font-normal text-muted-foreground">
              {ordenado.map((p) => p.nombre).join(', ') || 'Sin personal'}
            </span>
            <span className="cifras block text-xs font-normal text-muted-foreground">
              Capacidad: {capacidad}
            </span>
          </span>
          <UsersIcon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64">
        <h3 className="text-sm font-semibold">Personal · {CODIGO_CUADRILLA_ARMADA}</h3>
        <p className="mt-0.5 text-xs text-muted-foreground">
          Se armó al programar el servicio; no está en el maestro de cuadrillas. Su capacidad es la
          cantidad de personas asignadas: <span className="cifras">{capacidad}</span>.
        </p>
        <ul className="mt-2 flex flex-col gap-1 text-sm">
          {ordenado.map((persona) => (
            <li key={persona.personaId} className="flex items-center justify-between gap-2">
              <span>{persona.nombre}</span>
              <span className="shrink-0 text-xs text-muted-foreground">
                {[persona.esLider ? 'Líder' : null, persona.base.codigo]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  );
}

// ───────────── Fila de una cuadrilla: grilla de días con carriles ─────────────

function FilaGantt({
  fila,
  servicios,
  dias,
  hoy,
  mostrarReal,
  ahora,
  carga,
}: {
  fila: FilaCuadrilla;
  servicios: ServicioAgendaReal[];
  dias: string[];
  hoy: string;
  mostrarReal: boolean;
  ahora: number;
  /** REQ-065: servicios por día frente a la capacidad (sin ella, no se muestra). */
  carga: CapacidadCuadrilla | undefined;
}) {
  const { items, carriles } = useMemo(
    () => ubicarEnCarriles(servicios, dias, mostrarReal, ahora),
    [servicios, dias, mostrarReal, ahora],
  );
  // Con la capacidad, la primera fila de la grilla lleva la carga de cada día.
  const desfase = carga ? 1 : 0;
  return (
    <tr>
      <th
        scope="row"
        className="sticky left-0 z-10 border-r border-b border-border bg-background p-1.5 align-top font-normal"
      >
        <CeldaCuadrilla fila={fila} />
        {carga ? <ResumenCargaSemana carga={carga} /> : null}
      </th>
      <td colSpan={dias.length} className="border-b border-border p-0 align-top">
        <div
          className="grid min-h-12"
          style={{
            gridTemplateColumns: `repeat(${dias.length}, minmax(0, 1fr))`,
            gridTemplateRows: `${carga ? 'auto ' : ''}repeat(${carriles}, auto)`,
          }}
        >
          {/* Fondo: separadores de día y la columna de hoy. */}
          {dias.map((dia, indice) => (
            <div
              key={dia}
              aria-hidden="true"
              className={cn(indice > 0 && 'border-l border-border', dia === hoy && 'bg-accent/50')}
              style={{ gridColumn: indice + 1, gridRow: '1 / -1' }}
            />
          ))}
          {carga
            ? dias.map((dia, indice) => (
                <div
                  key={`carga-${dia}`}
                  className="min-w-0 px-1.5 pt-1"
                  style={{ gridColumn: indice + 1, gridRow: 1 }}
                >
                  <ChipCarga dia={carga.porDia.find((d) => d.fecha === dia)} />
                </div>
              ))
            : null}
          {items.length === 0 ? (
            <span className="sr-only" style={{ gridColumn: '1 / -1', gridRow: 1 + desfase }}>
              Sin servicios
            </span>
          ) : (
            items.map((item) => (
              <div
                key={claveDeBarra(item.servicio)}
                className="grid grid-cols-subgrid content-start gap-y-1 py-1"
                style={{
                  gridColumn: `${item.inicio + 1} / ${item.fin + 2}`,
                  gridRow: item.carril + 1 + desfase,
                }}
              >
                <div
                  className="min-w-0 px-1.5"
                  style={{ gridColumn: item.columna - item.inicio + 1 }}
                >
                  <BarraServicio servicio={item.servicio} ejecucion={item.ejecucion} />
                  {item.real?.tipo === 'fuera' ? (
                    <RealFuera item={item} lado={item.real.lado} />
                  ) : null}
                </div>
                {item.real?.tipo === 'visible' ? (
                  <div
                    className="min-w-0 px-1.5"
                    style={{
                      gridColumn: `${item.real.desde - item.inicio + 1} / ${item.real.hasta - item.inicio + 2}`,
                      gridRow: 2,
                    }}
                  >
                    <BarraReal item={item} tramo={item.real} />
                  </div>
                ) : null}
              </div>
            ))
          )}
        </div>
      </td>
    </tr>
  );
}

// ───────────── Capacidad de las cuadrillas (REQ-065) ─────────────

const fmtDiaCompleto = new Intl.DateTimeFormat('es-PE', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  timeZone: 'UTC',
});

/** Servicios del día frente a la capacidad de la cuadrilla («2/2»). */
function ChipCarga({ dia }: { dia: CargaDiaCuadrilla | undefined }) {
  if (!dia) return null;
  const fecha = fmtDiaCompleto.format(fechaUTC(dia.fecha));
  if (dia.nivel === 'NO_LABORABLE') {
    if (dia.servicios === 0) return null;
    const texto = `${fecha}, día no laborable: ${dia.servicios} servicio(s)`;
    return (
      <span title={texto} className="cifras text-[0.7rem] text-muted-foreground">
        <span aria-hidden="true">{dia.servicios} · no laborable</span>
        <span className="sr-only">{texto}</span>
      </span>
    );
  }
  const sobrecarga = dia.nivel === 'SOBRECARGA';
  const texto = `${fecha}: ${dia.servicios} servicio(s) de una capacidad de ${dia.capacidad}${
    sobrecarga ? ', sobrecarga' : dia.nivel === 'LLENO' ? ', al límite' : ''
  }`;
  return (
    <span
      title={texto}
      className={cn(
        'inline-flex items-center gap-0.5 rounded-sm px-1 text-[0.7rem] leading-4',
        sobrecarga
          ? 'bg-advertencia-fondo font-semibold text-advertencia'
          : dia.nivel === 'LLENO'
            ? 'font-semibold text-foreground'
            : 'text-muted-foreground',
      )}
    >
      {sobrecarga ? <CircleAlertIcon aria-hidden="true" className="size-3" /> : null}
      <span aria-hidden="true" className="cifras">
        {dia.servicios}/{dia.capacidad}
      </span>
      <span className="sr-only">{texto}</span>
    </span>
  );
}

/** Total de la semana y % de uso de la capacidad, bajo el nombre de la cuadrilla. */
function ResumenCargaSemana({ carga }: { carga: CapacidadCuadrilla }) {
  const capacidad =
    carga.capacidadDia === null
      ? `${carga.capacidad} por día (general)`
      : `${carga.capacidad} por día`;
  return (
    <p
      className={cn(
        'mt-1 flex flex-wrap items-center gap-x-1 px-1 text-xs',
        carga.sobrecarga ? 'font-medium text-advertencia' : 'text-muted-foreground',
      )}
      title={`Capacidad: ${capacidad}`}
    >
      {carga.sobrecarga ? <CircleAlertIcon aria-hidden="true" className="size-3.5" /> : null}
      <span>
        Semana{' '}
        <span className="cifras">
          {carga.total}/{carga.capacidadSemana}
        </span>
      </span>
      <span aria-hidden="true">·</span>
      <span className="cifras">{formatearPorcentaje(carga.utilizacion)}</span>
      <span className="sr-only">
        {` de uso; capacidad de ${capacidad}${carga.sobrecarga ? '; con sobrecarga' : ''}`}
      </span>
    </p>
  );
}

/** Uso de la capacidad de la base en la semana. */
function ResumenCapacidad({ datos }: { datos: CapacidadSemanal }) {
  const { totales } = datos;
  return (
    <p className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
      <span>
        Uso de la capacidad en la semana:{' '}
        <span className="cifras font-medium text-foreground">
          {totales.total} de {totales.capacidadSemana}
        </span>{' '}
        servicios-día (
        <span className="cifras font-medium text-foreground">
          {formatearPorcentaje(totales.utilizacion)}
        </span>
        )
      </span>
      {totales.cuadrillasConSobrecarga > 0 ? (
        <span className="inline-flex items-center gap-1 font-medium text-advertencia">
          <CircleAlertIcon aria-hidden="true" className="size-4" />
          {totales.cuadrillasConSobrecarga === 1
            ? '1 cuadrilla con sobrecarga'
            : `${totales.cuadrillasConSobrecarga} cuadrillas con sobrecarga`}
        </span>
      ) : null}
      <span>
        Capacidad general: <span className="cifras">{datos.capacidadPorDefecto}</span> servicios por
        cuadrilla por día, <span className="cifras">{datos.diasLaborables}</span> días laborables
      </span>
    </p>
  );
}

/** Servicios programados sin cuadrilla: no cuentan en la capacidad de ninguna. */
function SeccionPorAsignar({
  servicios,
  dias,
}: {
  servicios: CapacidadSemanal['porAsignar'];
  dias: string[];
}) {
  const tituloId = useId();
  const tablaId = useId();
  const visibles = servicios.filter((s) => s.fechas.some((f) => dias.includes(f)));
  const rango = dias.length === 1 ? 'el día' : 'la semana';
  return (
    <section aria-labelledby={tituloId} className="mt-6">
      <h2 id={tituloId} className="text-base font-semibold">
        Por asignar <span className="cifras text-muted-foreground">({visibles.length})</span>
      </h2>
      <p className="mt-0.5 text-sm text-muted-foreground">
        Servicios con fecha programada en {rango} y sin cuadrilla. No cuentan en la capacidad de
        ninguna cuadrilla.
      </p>
      {visibles.length === 0 ? (
        <p className="mt-3 rounded-lg border px-4 py-6 text-center text-sm text-muted-foreground">
          No hay servicios por asignar en {rango}.
        </p>
      ) : (
        <div
          role="region"
          aria-labelledby={tablaId}
          tabIndex={0}
          className="mt-3 overflow-auto rounded-lg border"
        >
          <table className="w-full min-w-[40rem] border-collapse text-left text-sm">
            <caption id={tablaId} className="sr-only">
              Servicios por asignar: programados en {rango} y sin cuadrilla
            </caption>
            <thead className="bg-muted text-xs text-muted-foreground">
              <tr>
                <th scope="col" className="p-2 font-semibold">
                  Servicio
                </th>
                <th scope="col" className="p-2 font-semibold">
                  Instalación
                </th>
                <th scope="col" className="p-2 font-semibold">
                  Actividad
                </th>
                <th scope="col" className="p-2 font-semibold">
                  Programado
                </th>
                <th scope="col" className="p-2 font-semibold">
                  Fecha límite
                </th>
                <th scope="col" className="p-2 font-semibold">
                  Estado
                </th>
              </tr>
            </thead>
            <tbody>
              {visibles.map((servicio) => (
                <tr key={servicio.id} className="border-t border-border align-top">
                  <th scope="row" className="p-2 font-normal">
                    <Link
                      to="/servicios/$servicioId"
                      params={{ servicioId: String(servicio.id) }}
                      className="cifras font-medium break-all text-primary underline-offset-2 hover:underline"
                    >
                      {servicio.codigoActa}
                    </Link>
                  </th>
                  <td className="p-2">
                    <span className="cifras">{servicio.instalacion.numero}</span>
                    <span className="block text-xs text-muted-foreground">
                      {servicio.instalacion.razonSocial}
                    </span>
                  </td>
                  <td className="p-2">{servicio.actividad.nombre}</td>
                  <td className="cifras p-2">
                    {servicio.fechas.map((f) => formatearFecha(f)).join(', ')}
                  </td>
                  <td className="cifras p-2">{formatearFecha(servicio.fechaLimite)}</td>
                  <td className="p-2">
                    <EstadoBadge estado={servicio.estado} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

// ───────────── Leyenda ─────────────

function Leyenda({ mostrarReal, capacidad }: { mostrarReal: boolean; capacidad: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground">
      {capacidad ? (
        <span className="inline-flex items-center gap-1">
          <span aria-hidden="true" className="cifras">
            2/2
          </span>
          Servicios del día / capacidad
          <span
            aria-hidden="true"
            className="ml-1 inline-flex items-center gap-0.5 rounded-sm bg-advertencia-fondo px-1 font-semibold text-advertencia"
          >
            <CircleAlertIcon className="size-3" />
            <span className="cifras">3/2</span>
          </span>
          Sobrecarga (se avisa, no se bloquea)
        </span>
      ) : null}
      <span className="flex flex-wrap items-center gap-1.5">
        {ORDEN_ESTADOS.map((estado) => (
          <EstadoBadge key={estado} estado={estado} />
        ))}
      </span>
      <span className="inline-flex items-center gap-1">
        <ShieldCheckIcon aria-hidden="true" className="size-3.5" />
        Requiere homologación («lista» si está concluida)
      </span>
      <span className="inline-flex items-center gap-1">
        <span
          aria-hidden="true"
          className="inline-block size-3 rounded-sm ring-2 ring-alerta-vencido ring-offset-1"
        />
        Vencido
      </span>
      <span className="inline-flex items-center gap-1">
        <span
          aria-hidden="true"
          className="inline-flex items-center gap-0.5 rounded-sm bg-advertencia-fondo px-1 text-advertencia outline-2 outline-offset-1 outline-advertencia outline-dashed"
        >
          <AlarmClockIcon className="size-3" />
        </span>
        Retraso (culminó después de lo programado, o pasó la hora sin culminar)
      </span>
      {mostrarReal ? (
        <>
          <span className="inline-flex items-center gap-1">
            <span
              aria-hidden="true"
              className="inline-block h-1.5 w-6 rounded-full bg-foreground"
            />
            Ejecución real (inicio a culminación)
          </span>
          <span className="inline-flex items-center gap-1">
            <span
              aria-hidden="true"
              className="inline-block h-1.5 w-6 rounded-l-full bg-[repeating-linear-gradient(90deg,var(--foreground)_0_6px,transparent_6px_9px)]"
            />
            En ejecución (hasta hoy)
          </span>
        </>
      ) : null}
    </div>
  );
}

// ───────────── Página ─────────────

export function PaginaProgramacion() {
  const { usuario } = useAuth();
  const bases = useBasesVisibles();
  const basesLista = bases.lista;

  const [baseId, setBaseId] = useState<number | null>(null);
  const [vista, setVista] = useState<Vista>('semana');
  const [ancla, setAncla] = useState<string>(() => hoyISO());
  const [mostrarReal, setMostrarReal] = useState(true);

  const tituloAgendaId = useId();
  const interruptorId = useId();
  const { descargar, enCurso, error: errorDescarga } = useDescarga();

  // Arranca en la base del usuario (la primera de las suyas).
  useEffect(() => {
    if (baseId === null && bases.inicial) setBaseId(bases.inicial.id);
  }, [baseId, bases.inicial]);

  const dias = useMemo(() => {
    if (vista === 'dia') return [ancla];
    const inicio = inicioSemana(ancla);
    return Array.from({ length: 7 }, (_, i) => sumarDias(inicio, i));
  }, [vista, ancla]);

  const desde = dias[0] ?? ancla;
  const hasta = dias[dias.length - 1] ?? ancla;
  const hoy = hoyISO();

  const agenda = useAgendaReal({ desde, hasta, baseId });
  const cuadrillas = useCuadrillasDetalle(baseId);
  // REQ-065: capacidad de la semana (de lunes a domingo) que contiene el día visible.
  const capacidad = useCapacidadSemanal(baseId, inicioSemana(ancla));
  const datosCapacidad =
    capacidad.data && capacidad.data.semana.dias.includes(desde) ? capacidad.data : undefined;
  const cargaPorCuadrilla = useMemo(
    () => new Map((datosCapacidad?.cuadrillas ?? []).map((c) => [c.id, c])),
    [datosCapacidad],
  );

  const servicios = useMemo(() => agenda.data ?? [], [agenda.data]);
  const listaCuadrillas = useMemo(() => cuadrillas.data ?? [], [cuadrillas.data]);
  // «Ahora» es el momento en que se cargó la agenda: el retraso es el mismo en todas las filas
  // y se actualiza con cada recarga (sin leer el reloj durante el render).
  const ahora = agenda.dataUpdatedAt;

  const porCuadrilla = useMemo(() => {
    const mapa = new Map<number, ServicioAgendaReal[]>();
    for (const servicio of servicios) {
      const lista = mapa.get(servicio.cuadrillaId);
      if (lista) lista.push(servicio);
      else mapa.set(servicio.cuadrillaId, [servicio]);
    }
    return mapa;
  }, [servicios]);

  const filas = useMemo<FilaCuadrilla[]>(() => {
    const porId = new Map<number, FilaCuadrilla>();
    for (const cuadrilla of listaCuadrillas) {
      porId.set(cuadrilla.id, {
        id: cuadrilla.id,
        codigo: cuadrilla.codigo,
        nombre: cuadrilla.nombre,
        detalle: cuadrilla,
      });
    }
    // Una cuadrilla inactiva puede tener servicios en el rango: también se muestra.
    for (const servicio of servicios) {
      if (!porId.has(servicio.cuadrillaId)) {
        porId.set(servicio.cuadrillaId, {
          id: servicio.cuadrillaId,
          codigo: servicio.cuadrilla.codigo,
          nombre: servicio.cuadrilla.nombre,
          detalle: null,
          ...(servicio.armada && { armada: servicio.personal ?? [] }),
        });
      }
    }
    // Las cuadrillas del maestro por código; las armadas (REQ-087) al final.
    return [...porId.values()].sort(
      (a, b) =>
        Number(Boolean(a.armada)) - Number(Boolean(b.armada)) ||
        a.codigo.localeCompare(b.codigo) ||
        b.id - a.id,
    );
  }, [listaCuadrillas, servicios]);

  const paso = vista === 'semana' ? 7 : 1;
  const etiquetaRango =
    vista === 'dia'
      ? fmtLarga.format(fechaUTC(ancla))
      : `${fmtRango.format(fechaUTC(desde))} – ${fmtRango.format(fechaUTC(hasta))} ${fechaUTC(hasta).getUTCFullYear()}`;

  const baseActual = basesLista.find((base) => base.id === baseId);
  const baseNombre = baseActual?.nombre ?? '';
  const cargando = agenda.isLoading || cuadrillas.isLoading;
  const error = agenda.isError ? agenda.error : cuadrillas.isError ? cuadrillas.error : null;

  // FO-OP-07: la API arma la semana (lunes a sábado) que contiene el día indicado.
  const semanaPdf = inicioSemana(ancla);
  const descargandoSemanal = enCurso === 'semanal';

  return (
    <>
      <PageHeader
        titulo="Programación"
        descripcion="Gantt de seguimiento por base: lo programado por cuadrilla y día frente a la ejecución real. Pulsa una cuadrilla para ver su personal."
        acciones={
          <Button
            variant="outline"
            size="sm"
            disabled={baseId === null || descargandoSemanal}
            onClick={() =>
              void descargar(
                'semanal',
                '/programacion/formatos/semanal.pdf',
                { baseId, semana: semanaPdf },
                `FO-OP-07-programacion-semanal-${baseActual?.codigo ?? 'base'}-${semanaPdf}.pdf`,
              )
            }
          >
            {descargandoSemanal ? (
              <LoaderCircleIcon aria-hidden="true" className="animate-spin" />
            ) : (
              <FileDownIcon aria-hidden="true" />
            )}
            Programación semanal (PDF)
          </Button>
        }
      />

      {errorDescarga ? (
        <div role="alert" className="mb-4 rounded-md bg-error-fondo px-4 py-3 text-sm text-error">
          No se pudo descargar la programación semanal: {errorDescarga.mensaje}
        </div>
      ) : null}

      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Select
            value={baseId === null ? '' : String(baseId)}
            onValueChange={(valor) => setBaseId(Number(valor))}
            disabled={basesLista.length === 0}
          >
            <SelectTrigger size="sm" className="w-44" aria-label="Base">
              <SelectValue placeholder="Elige la base" />
            </SelectTrigger>
            <SelectContent>
              {basesLista.map((base) => (
                <SelectItem key={base.id} value={String(base.id)}>
                  {base.nombre}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <div className="inline-flex rounded-md border p-0.5" role="group" aria-label="Vista">
            <Button
              size="sm"
              variant={vista === 'dia' ? 'default' : 'ghost'}
              aria-pressed={vista === 'dia'}
              onClick={() => setVista('dia')}
            >
              Día
            </Button>
            <Button
              size="sm"
              variant={vista === 'semana' ? 'default' : 'ghost'}
              aria-pressed={vista === 'semana'}
              onClick={() => setVista('semana')}
            >
              Semana
            </Button>
          </div>

          <label
            htmlFor={interruptorId}
            className="inline-flex h-8 cursor-pointer items-center gap-2 rounded-md border px-2.5 text-sm select-none has-focus-visible:ring-2 has-focus-visible:ring-ring"
          >
            <input
              id={interruptorId}
              type="checkbox"
              role="switch"
              checked={mostrarReal}
              onChange={(evento) => setMostrarReal(evento.target.checked)}
              className="peer sr-only"
            />
            <span
              aria-hidden="true"
              className="relative h-4 w-7 shrink-0 rounded-full bg-neutral-300 transition-colors peer-checked:bg-primary after:absolute after:top-0.5 after:left-0.5 after:size-3 after:rounded-full after:bg-white after:transition-transform peer-checked:after:translate-x-3"
            />
            Mostrar real
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <p className="min-w-40 text-sm font-medium first-letter:uppercase">{etiquetaRango}</p>
          <div className="flex items-center gap-1">
            <Button
              variant="outline"
              size="sm"
              aria-label={vista === 'semana' ? 'Semana anterior' : 'Día anterior'}
              onClick={() => setAncla((actual) => sumarDias(actual, -paso))}
            >
              <ChevronLeftIcon aria-hidden="true" />
            </Button>
            <Button variant="outline" size="sm" onClick={() => setAncla(hoyISO())}>
              Hoy
            </Button>
            <Button
              variant="outline"
              size="sm"
              aria-label={vista === 'semana' ? 'Semana siguiente' : 'Día siguiente'}
              onClick={() => setAncla((actual) => sumarDias(actual, paso))}
            >
              <ChevronRightIcon aria-hidden="true" />
            </Button>
          </div>
        </div>
      </div>

      {datosCapacidad && !error && !cargando && filas.length > 0 ? (
        <ResumenCapacidad datos={datosCapacidad} />
      ) : null}
      {capacidad.isError && !error ? (
        <p role="status" className="mb-3 text-sm text-muted-foreground">
          No se pudo cargar la capacidad de las cuadrillas: {mensajeDeError(capacidad.error)}
        </p>
      ) : null}

      {error ? (
        <div role="alert" className="rounded-md bg-error-fondo px-4 py-3 text-sm text-error">
          {mensajeDeError(error)}
        </div>
      ) : cargando ? (
        <Skeleton className="h-72 w-full" />
      ) : filas.length === 0 ? (
        <div className="rounded-lg border px-4 py-10 text-center text-sm text-muted-foreground">
          {baseNombre
            ? `No hay cuadrillas activas en ${baseNombre}.`
            : 'Elige una base para ver su programación.'}
        </div>
      ) : (
        <>
          <div
            role="region"
            aria-labelledby={tituloAgendaId}
            tabIndex={0}
            className="overflow-auto rounded-lg border"
          >
            <table
              className="w-full table-fixed border-collapse text-left"
              style={{ minWidth: `${10 + dias.length * 8.5}rem` }}
            >
              <caption id={tituloAgendaId} className="sr-only">
                Agenda de {baseNombre}: cuadrillas por día, del {fmtRango.format(fechaUTC(desde))}{' '}
                al {fmtRango.format(fechaUTC(hasta))}.
                {mostrarReal ? ' Bajo cada servicio, la barra de su ejecución real.' : ''}
              </caption>
              <colgroup>
                <col style={{ width: '10rem' }} />
                {dias.map((dia) => (
                  <col key={dia} />
                ))}
              </colgroup>
              <thead>
                <tr>
                  <th
                    scope="col"
                    className="sticky top-0 left-0 z-20 border-r border-b border-border bg-muted p-2 text-xs font-semibold text-muted-foreground"
                  >
                    Cuadrilla
                  </th>
                  {dias.map((dia) => {
                    const esHoy = dia === hoy;
                    return (
                      <th
                        key={dia}
                        scope="col"
                        className={cn(
                          'sticky top-0 z-10 border-b border-l border-border bg-muted p-2 text-center',
                          esHoy && 'bg-accent',
                        )}
                      >
                        <span className="block text-xs text-muted-foreground capitalize">
                          {fmtDiaSemana.format(fechaUTC(dia))}
                        </span>
                        <span
                          className={cn(
                            'cifras text-sm font-semibold',
                            esHoy && 'text-accent-foreground',
                          )}
                        >
                          {fmtDiaNumero.format(fechaUTC(dia))}
                        </span>
                        {esHoy ? (
                          <span className="block text-[0.65rem] font-medium text-accent-foreground">
                            Hoy
                          </span>
                        ) : null}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {filas.map((fila) => (
                  <FilaGantt
                    key={fila.id}
                    fila={fila}
                    servicios={porCuadrilla.get(fila.id) ?? []}
                    dias={dias}
                    hoy={hoy}
                    mostrarReal={mostrarReal}
                    ahora={ahora}
                    carga={cargaPorCuadrilla.get(fila.id)}
                  />
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-4">
            <Leyenda mostrarReal={mostrarReal} capacidad={datosCapacidad !== undefined} />
          </div>
        </>
      )}

      {datosCapacidad && !error && !cargando ? (
        <SeccionPorAsignar servicios={datosCapacidad.porAsignar} dias={dias} />
      ) : null}

      {usuario && basesLista.length === 0 && !bases.isLoading ? (
        <p className="mt-4 text-sm text-muted-foreground">
          Tu usuario no tiene bases asignadas para ver la programación.
        </p>
      ) : null}
    </>
  );
}
