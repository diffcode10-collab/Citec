import {
  AlarmClockIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CalendarDaysIcon,
  CircleAlertIcon,
  InfoIcon,
  SearchIcon,
  ShieldCheckIcon,
  UsersIcon,
} from 'lucide-react';
import {
  claveCuadrillaArmada,
  compararPrioridad,
  ETIQUETA_HOMOLOGACION_LISTA,
  etiquetaPrioridad,
  homologacionLista,
  NOMBRE_ESTADO_HOMOLOGACION,
  textoNumeroDia,
  type EstadoServicio,
  type TramoSeguimiento,
} from '@citec/shared';
import { Link } from '@tanstack/react-router';
import { Fragment, type ReactNode, useEffect, useId, useMemo, useRef, useState } from 'react';
import { EstadoBadge, ORDEN_ESTADOS, PRESENTACION_ESTADO } from '@/components/estado-badge';
import { PageHeader } from '@/components/page-header';
import { ICONO_PRIORIDAD } from '@/components/prioridad-badge';
import { DescargaPorBase, SelectorBase } from '@/components/selector-base';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Skeleton } from '@/components/ui/skeleton';
import { mensajeDeError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useFiltroBase } from '@/lib/bases';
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
  useCapacidades,
  useCuadrillasDetalle,
  useSeguimiento,
  type Base,
  type CapacidadCuadrilla,
  type CapacidadSemanal,
  type CargaDiaCuadrilla,
  type CuadrillaDetalle,
  type PersonaCuadrilla,
  type ServicioSeguimiento,
} from '@/lib/datos';
import type { PersonalDia } from '@/lib/personal-dia';
import { textoHorarioDia } from '@/lib/dias';
import { formatearFecha, formatearFechaHora, formatearPorcentaje, hoyISO } from '@/lib/formato';
import { cn } from '@/lib/utils';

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
const fmtMes = new Intl.DateTimeFormat('es-PE', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});
const fmtLarga = new Intl.DateTimeFormat('es-PE', {
  weekday: 'long',
  day: '2-digit',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});

type Vista = 'dia' | 'semana' | 'mes' | 'rango';

/** Las vistas con botón; «rango» se activa al editar «Desde» o «Hasta» (REQ-144). */
const VISTAS = [
  ['dia', 'Día'],
  ['semana', 'Semana'],
  ['mes', 'Mes'],
] as const;

const NOMBRE_VISTA: Record<Vista, string> = {
  dia: 'Día',
  semana: 'Semana',
  mes: 'Mes',
  rango: 'Rango',
};

interface Rango {
  desde: string;
  hasta: string;
}

/** Días que se pueden ver a la vez (unos 6 meses). */
const MAX_DIAS_RANGO = 186;

/** Primer día del mes que está a `meses` del de la fecha. */
function primerDiaDeMes(iso: string, meses = 0): string {
  const fecha = fechaUTC(iso);
  return new Date(Date.UTC(fecha.getUTCFullYear(), fecha.getUTCMonth() + meses, 1))
    .toISOString()
    .slice(0, 10);
}

/** Cantidad de días de un rango, contando los dos extremos. */
const largoDeRango = ({ desde, hasta }: Rango) =>
  Math.round((fechaUTC(hasta).getTime() - fechaUTC(desde).getTime()) / 86_400_000) + 1;

/** Primer y último día que muestra una vista. */
function rangoDeVista(vista: Vista, ancla: string, rango: Rango): Rango {
  if (vista === 'dia') return { desde: ancla, hasta: ancla };
  if (vista === 'rango') return rango;
  if (vista === 'mes') {
    return { desde: primerDiaDeMes(ancla), hasta: sumarDias(primerDiaDeMes(ancla, 1), -1) };
  }
  const lunes = inicioSemana(ancla);
  return { desde: lunes, hasta: sumarDias(lunes, 6) };
}

/** Fila del Gantt: una cuadrilla. `detalle` es null si la cuadrilla no está en el maestro activo. */
interface FilaCuadrilla {
  id: number;
  codigo: string;
  nombre: string | null;
  detalle: CuadrillaDetalle | null;
  /** REQ-087: personal de una cuadrilla armada (no está en el maestro). */
  armada?: PersonalDia[];
  /** Base de la fila (para agruparlas con «Todas las bases»). */
  baseId: number | null;
  /** REQ-089: fila de los servicios sin cuadrilla (pendientes en su fecha límite). */
  sinProgramar?: boolean;
}

function nombreCompleto(persona: PersonaCuadrilla): string {
  return `${persona.apellidos}, ${persona.nombres}`;
}

// ───────────── Servicio en la grilla: barra del día, resumen e información (REQ-089) ─────────────

/** Lo que comparten un día de la agenda y un servicio del seguimiento. */
type ServicioDeGantt = Pick<
  ServicioSeguimiento,
  | 'id'
  | 'codigoActa'
  | 'estado'
  | 'fechaLimite'
  | 'prioridad'
  | 'coordinadoConCliente'
  | 'requiereHomologacion'
  | 'estadoHomologacion'
  | 'instalacion'
  | 'actividad'
>;

/**
 * Vencido (REQ-089): abierto y con el plazo pasado, sea el fin de su rango o su fecha límite (el
 * tramo lo calcula el servidor). Sin tramo, la regla anterior: fecha límite pasada sin ejecutar;
 * sin fecha límite (REQ-054) no vence.
 */
function esVencido(servicio: ServicioAgendaReal, seguimiento: ServicioSeguimiento | null): boolean {
  if (seguimiento) return seguimiento.tramo.vencidoDesde !== null;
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

/** «3 d» de vencido. */
const textoVencido = (dias: number) => `${dias} d`;

function textoVehiculo(vehiculo: ServicioSeguimiento['vehiculo'] | undefined): string {
  return vehiculo
    ? `${vehiculo.placa} · ${vehiculo.marca} ${vehiculo.modelo}`
    : 'Sin vehículo asignado';
}

/** «Requiere homologación (…)» o «Homologación lista»; `null` si no la requiere. */
function textoHomologacion(servicio: ServicioDeGantt): string | null {
  if (!servicio.requiereHomologacion) return null;
  return homologacionLista(servicio)
    ? ETIQUETA_HOMOLOGACION_LISTA
    : `Requiere homologación (${NOMBRE_ESTADO_HOMOLOGACION[servicio.estadoHomologacion ?? 'ELABORADO']})`;
}

/** Avisos del tramo: desde cuándo está vencido y contra qué plazo. */
function avisoVencido(tramo: TramoSeguimiento): string | null {
  if (tramo.vencidoDesde === null) return null;
  const plazo =
    tramo.motivoPlazo === 'FECHA_LIMITE'
      ? `su fecha límite fue el ${formatearFecha(tramo.plazo)}`
      : `debía culminar el ${formatearFecha(tramo.plazo)}`;
  const dias = tramo.diasVencido === 1 ? '1 día' : `${tramo.diasVencido} días`;
  return `Vencido hace ${dias}: ${plazo}`;
}

/** Filas del panel de información: rango, días de trabajo, fecha límite y vehículo. */
function filasDelSeguimiento(
  servicio: ServicioDeGantt,
  seguimiento: ServicioSeguimiento | null,
  vehiculo: ServicioSeguimiento['vehiculo'] | undefined,
): [string, ReactNode][] {
  const tramo = seguimiento?.tramo;
  return [
    ...(tramo?.conPlan
      ? ([
          [
            'Rango',
            tramo.desde === tramo.hasta
              ? formatearFecha(tramo.desde)
              : `Del ${formatearFecha(tramo.desde)} al ${formatearFecha(tramo.hasta)}`,
          ],
        ] as [string, ReactNode][])
      : []),
    ...(seguimiento && seguimiento.diasProgramados.length > 0
      ? ([
          [
            'Días de trabajo',
            seguimiento.diasProgramados.map((d) => formatearFecha(d).slice(0, 5)).join(', '),
          ],
        ] as [string, ReactNode][])
      : []),
    [
      'Fecha límite',
      servicio.fechaLimite ? formatearFecha(servicio.fechaLimite) : 'Sin fecha límite',
    ],
    ['Vehículo', textoVehiculo(vehiculo ?? seguimiento?.vehiculo)],
  ];
}

/** Panel ordenado con los datos del servicio; se abre con el ícono de la barra. */
function InfoServicio({
  servicio,
  filas,
  avisos,
}: {
  servicio: ServicioDeGantt;
  filas: [string, ReactNode][];
  avisos: string[];
}) {
  const prioridad = etiquetaPrioridad(servicio.prioridad);
  const todas: [string, ReactNode][] = [
    [
      'Instalación',
      <>
        <span className="cifras font-medium">{servicio.instalacion.numero}</span>
        <span className="block">{servicio.instalacion.razonSocial}</span>
      </>,
    ],
    ['Actividad', servicio.actividad.nombre],
    ...filas,
    ...(prioridad ? ([['Prioridad', prioridad]] as [string, ReactNode][]) : []),
  ];
  return (
    <div className="flex flex-col gap-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="cifras font-semibold break-all">{servicio.codigoActa}</p>
        <EstadoBadge estado={servicio.estado} />
      </div>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1.5">
        {todas.map(([etiqueta, valor]) => (
          <div key={etiqueta} className="col-span-2 grid grid-cols-subgrid">
            <dt className="text-xs text-muted-foreground">{etiqueta}</dt>
            <dd className="min-w-0">{valor}</dd>
          </div>
        ))}
      </dl>
      {avisos.length > 0 ? (
        <div>
          <p className="text-xs text-muted-foreground">Avisos</p>
          <ul className="mt-1 flex list-disc flex-col gap-0.5 pl-4">
            {avisos.map((aviso) => (
              <li key={aviso}>{aviso}</li>
            ))}
          </ul>
        </div>
      ) : null}
      <Link
        to="/servicios/$servicioId"
        params={{ servicioId: String(servicio.id) }}
        className="inline-flex items-center gap-1 self-start font-medium text-primary underline-offset-2 hover:underline"
      >
        Abrir el servicio
        <ChevronRightIcon aria-hidden="true" className="size-4" />
      </Link>
    </div>
  );
}

/**
 * Barra de un servicio: toda ella es el enlace a su ficha (para hacerle seguimiento) y, en la
 * esquina superior derecha, el ícono abre el panel con su información.
 */
function TarjetaServicio({
  servicio,
  estado,
  vencido,
  retraso,
  detalle,
  info,
  children,
}: {
  servicio: ServicioDeGantt;
  /** Estado con que se pinta (el del día puede ser distinto del servicio). */
  estado: EstadoServicio;
  vencido: boolean;
  retraso: boolean;
  /** Descripción completa para el lector de pantalla. */
  detalle: string;
  info: ReactNode;
  children: ReactNode;
}) {
  return (
    <div
      data-servicio={servicio.id}
      className={cn(
        'relative z-[1] rounded-sm text-xs leading-tight',
        PRESENTACION_ESTADO[estado].clases,
        vencido && 'ring-2 ring-alerta-vencido ring-offset-1',
        retraso && 'outline-2 outline-offset-2 outline-advertencia outline-dashed',
      )}
    >
      <Link
        to="/servicios/$servicioId"
        params={{ servicioId: String(servicio.id) }}
        className="flex flex-col gap-0.5 rounded-sm py-1 pr-6 pl-1.5 outline-none hover:brightness-95 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1"
      >
        {children}
        <span className="sr-only">{detalle}. Abrir el servicio.</span>
      </Link>
      <Popover>
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label={`Información del servicio ${servicio.codigoActa}`}
            className="absolute top-0 right-0 inline-flex size-6 items-center justify-center rounded-sm outline-none hover:bg-black/15 focus-visible:ring-2 focus-visible:ring-ring"
          >
            <InfoIcon aria-hidden="true" className="size-3.5" />
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-80 max-w-[calc(100vw-2rem)]">
          {info}
        </PopoverContent>
      </Popover>
    </div>
  );
}

/** Distintivos comunes: vencido, prioridad y homologación. */
function DistintivosDeServicio({
  servicio,
  diasVencido,
}: {
  servicio: ServicioDeGantt;
  /** `null` si no está vencido; 0 si no se sabe cuántos días. */
  diasVencido: number | null;
}) {
  const lista = homologacionLista(servicio);
  return (
    <>
      {diasVencido !== null ? (
        <Distintivo icono={CircleAlertIcon} className="cifras bg-alerta-vencido text-white">
          Vencido{diasVencido > 0 ? ` · ${textoVencido(diasVencido)}` : ''}
        </Distintivo>
      ) : null}
      {servicio.prioridad ? (
        <Distintivo
          icono={ICONO_PRIORIDAD[servicio.prioridad]}
          className="bg-background text-foreground"
        >
          {etiquetaPrioridad(servicio.prioridad)}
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
    </>
  );
}

// ───────────── Barra programada (un día de un servicio) ─────────────

function BarraServicio({
  servicio,
  ejecucion,
  seguimiento,
}: {
  servicio: ServicioAgendaReal;
  ejecucion: EjecucionServicio;
  seguimiento: ServicioSeguimiento | null;
}) {
  const estado = estadoDeBarra(servicio);
  const { icono: Icono, etiqueta } = PRESENTACION_ESTADO[estado];
  const vencido = esVencido(servicio, seguimiento);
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
  const homologacion = textoHomologacion(servicio);
  const avisos = [
    seguimiento ? avisoVencido(seguimiento.tramo) : vencido ? 'Vencido' : null,
    retraso ? `Retraso de ${retraso}` : null,
    homologacion,
    servicio.coordinadoConCliente ? 'Coordinado con el cliente' : null,
  ].filter((aviso): aviso is string => aviso !== null);
  // Descripción completa para lectores de pantalla (a la vista está en el panel de información).
  const detalle = [
    `Acta ${servicio.codigoActa}`,
    dia,
    etiqueta,
    horario,
    duracion,
    prioridad ? `Prioridad ${prioridad.toLowerCase()}` : null,
    `Inst. ${servicio.instalacion.numero} · ${servicio.instalacion.razonSocial}`,
    servicio.actividad.nombre,
    ...avisos,
  ]
    .filter(Boolean)
    .join(' · ');
  const distintivos =
    dia || vencido || retraso || servicio.prioridad || servicio.requiereHomologacion;
  const tieneReal = servicio.inicioReal !== null || servicio.culminadoEn !== null;
  // Etiqueta en líneas cortas para que se lea completa aun en la vista semanal (REQ-049):
  // la hora (y la duración), el N.° y el nombre de la instalación y, debajo, los distintivos con
  // texto (vencido, retraso, prioridad y homologación), no solo con un ícono.
  return (
    <TarjetaServicio
      servicio={servicio}
      estado={estado}
      vencido={vencido}
      retraso={retraso !== null}
      detalle={detalle}
      info={
        <InfoServicio
          servicio={servicio}
          filas={[
            ['Día', [dia, horario, duracion].filter(Boolean).join(' · ') || 'Sin horario'],
            ...filasDelSeguimiento(servicio, seguimiento, servicio.vehiculo),
            ...(tieneReal
              ? ([
                  [
                    'Ejecución real',
                    descripcionReal(servicio, ejecucion).replace(/^Ejecución real: /, ''),
                  ],
                ] as [string, ReactNode][])
              : []),
          ]}
          avisos={avisos}
        />
      }
    >
      <span aria-hidden="true" className="flex min-w-0 flex-wrap items-center gap-x-1">
        <Icono className="size-3.5 shrink-0" />
        <span className="cifras min-w-0 text-[0.8125rem] font-semibold">{horario}</span>
        {duracion ? <span className="cifras shrink-0">· {duracion}</span> : null}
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
          {retraso ? (
            <Distintivo
              icono={AlarmClockIcon}
              className="cifras bg-advertencia-fondo text-advertencia"
            >
              +{retraso}
            </Distintivo>
          ) : null}
          <DistintivosDeServicio
            servicio={servicio}
            diasVencido={vencido ? (seguimiento?.tramo.diasVencido ?? 0) : null}
          />
        </span>
      ) : null}
    </TarjetaServicio>
  );
}

// ───────────── Resumen del servicio (sin día de trabajo a la vista) ─────────────

/**
 * Un servicio que se ve en el rango sin un día de trabajo en él: un pendiente en su fecha límite,
 * el resto de su rango o los días que lleva vencido.
 */
function BarraResumen({ seguimiento }: { seguimiento: ServicioSeguimiento }) {
  const { tramo } = seguimiento;
  const { icono: Icono, etiqueta } = PRESENTACION_ESTADO[seguimiento.estado];
  const fechas = !tramo.conPlan
    ? `Límite ${formatearFecha(tramo.desde).slice(0, 5)}`
    : tramo.desde === tramo.hasta
      ? formatearFecha(tramo.desde).slice(0, 5)
      : `${formatearFecha(tramo.desde).slice(0, 5)} al ${formatearFecha(tramo.hasta).slice(0, 5)}`;
  const homologacion = textoHomologacion(seguimiento);
  const avisos = [
    avisoVencido(tramo),
    !tramo.conPlan ? 'Sin programar' : null,
    homologacion,
    seguimiento.coordinadoConCliente ? 'Coordinado con el cliente' : null,
  ].filter((aviso): aviso is string => aviso !== null);
  const detalle = [
    `Acta ${seguimiento.codigoActa}`,
    etiqueta,
    tramo.conPlan
      ? `Rango del ${formatearFecha(tramo.desde)} al ${formatearFecha(tramo.hasta)}`
      : null,
    `Inst. ${seguimiento.instalacion.numero} · ${seguimiento.instalacion.razonSocial}`,
    seguimiento.actividad.nombre,
    ...avisos,
  ]
    .filter(Boolean)
    .join(' · ');
  const vencido = tramo.vencidoDesde !== null;
  return (
    <TarjetaServicio
      servicio={seguimiento}
      estado={seguimiento.estado}
      vencido={vencido}
      retraso={false}
      detalle={detalle}
      info={
        <InfoServicio
          servicio={seguimiento}
          filas={filasDelSeguimiento(seguimiento, seguimiento, undefined)}
          avisos={avisos}
        />
      }
    >
      <span aria-hidden="true" className="flex min-w-0 items-center gap-1">
        <Icono className="size-3.5 shrink-0" />
        <span className="truncate text-[0.8125rem] font-semibold">{etiqueta}</span>
      </span>
      <span aria-hidden="true" className="cifras block truncate">
        {fechas}
      </span>
      <span aria-hidden="true" className="cifras block truncate font-semibold">
        {seguimiento.instalacion.numero}
      </span>
      <span aria-hidden="true" className="block truncate">
        {seguimiento.instalacion.razonSocial}
      </span>
      {vencido || seguimiento.prioridad || seguimiento.requiereHomologacion ? (
        <span aria-hidden="true" className="mt-0.5 flex flex-wrap gap-1">
          <DistintivosDeServicio
            servicio={seguimiento}
            diasVencido={vencido ? tramo.diasVencido : null}
          />
        </span>
      ) : null}
    </TarjetaServicio>
  );
}

// ───────────── Ubicación de cada servicio en la grilla (columnas y carriles) ─────────────

/** Tramo real dentro del rango visible (índices de columna) o fuera de él. */
type TramoReal =
  | { tipo: 'visible'; desde: number; hasta: number; cortaIzq: boolean; cortaDer: boolean }
  | { tipo: 'fuera'; lado: 'antes' | 'despues' };

/** Un día de trabajo del servicio dentro del rango visible. */
interface BarraDia {
  servicio: ServicioAgendaReal;
  ejecucion: EjecucionServicio;
  /** Columna del día programado. */
  columna: number;
  real: TramoReal | null;
  /** Fila (desde 0) de su barra real dentro del ítem: dos que se pisan van en filas distintas. */
  filaReal: number;
}

/** Franja de columnas visibles; `corta` dice si sigue fuera del rango visible. */
interface Franja {
  desde: number;
  hasta: number;
  cortaIzq: boolean;
  cortaDer: boolean;
}

/** Un servicio en la fila de una cuadrilla, con todo lo suyo que se ve en el rango. */
interface ItemGantt {
  clave: number;
  seguimiento: ServicioSeguimiento | null;
  barras: BarraDia[];
  /** Columna del resumen, cuando no hay un día de trabajo a la vista. */
  resumen: number | null;
  /** Rango del servicio (del inicio al fin tentativos). */
  banda: Franja | null;
  /** Días que lleva vencido, hasta hoy. */
  vencido: Franja | null;
  /** Columnas que ocupa el ítem completo. */
  inicio: number;
  fin: number;
  carril: number;
}

/** Lo que una fila sabe de un servicio: sus días en esa fila y su seguimiento. */
interface EntradaFila {
  servicioId: number;
  barras: ServicioAgendaReal[];
  seguimiento: ServicioSeguimiento | null;
}

function franja(desde: string, hasta: string, dias: string[]): Franja | null {
  const primero = dias[0] ?? '';
  const ultimo = dias[dias.length - 1] ?? '';
  if (desde > hasta || hasta < primero || desde > ultimo) return null;
  const cortaIzq = desde < primero;
  const cortaDer = hasta > ultimo;
  return {
    desde: cortaIzq ? 0 : dias.indexOf(desde),
    hasta: cortaDer ? dias.length - 1 : dias.indexOf(hasta),
    cortaIzq,
    cortaDer,
  };
}

function tramoReal(ejecucion: EjecucionServicio, dias: string[]): TramoReal | null {
  if (!ejecucion.inicioDia) return null;
  const primero = dias[0] ?? '';
  const visible = franja(ejecucion.inicioDia, ejecucion.finDia ?? ejecucion.inicioDia, dias);
  if (visible) return { tipo: 'visible', ...visible };
  return {
    tipo: 'fuera',
    lado: (ejecucion.finDia ?? ejecucion.inicioDia) < primero ? 'antes' : 'despues',
  };
}

/**
 * Coloca los servicios de una fila en carriles: cada ítem ocupa de su primera a su última
 * columna (rango, días de trabajo, ejecución real y días vencido), y dos ítems comparten carril
 * solo si no se pisan.
 */
function ubicarEnCarriles(
  entradas: EntradaFila[],
  dias: string[],
  mostrarReal: boolean,
  ahora: number,
  hoy: string,
): { items: ItemGantt[]; carriles: number } {
  const items: ItemGantt[] = [];
  for (const entrada of entradas) {
    const barras: BarraDia[] = [];
    for (const servicio of entrada.barras) {
      const columna = dias.indexOf(servicio.fechaProgramada.slice(0, 10));
      if (columna < 0) continue;
      const ejecucion = evaluarEjecucion(servicio, ahora);
      barras.push({
        servicio,
        ejecucion,
        columna,
        real: mostrarReal ? tramoReal(ejecucion, dias) : null,
        filaReal: 0,
      });
    }
    barras.sort(
      (a, b) => a.columna - b.columna || claveDeBarra(a.servicio) - claveDeBarra(b.servicio),
    );
    // Barras reales que se pisan (un día que terminó después de empezar el siguiente): una fila cada una.
    const finDeFilaReal: number[] = [];
    for (const barra of barras) {
      if (barra.real?.tipo !== 'visible') continue;
      const desde = barra.real.desde;
      let fila = finDeFilaReal.findIndex((fin) => fin < desde);
      if (fila < 0) fila = finDeFilaReal.length;
      finDeFilaReal[fila] = barra.real.hasta;
      barra.filaReal = fila;
    }
    const tramo = entrada.seguimiento?.tramo ?? null;
    let banda = tramo?.conPlan ? franja(tramo.desde, tramo.hasta, dias) : null;
    // Un rango de un solo día, cubierto por su día de trabajo, no añade nada: no se dibuja.
    if (
      banda &&
      !banda.cortaIzq &&
      !banda.cortaDer &&
      banda.desde === banda.hasta &&
      barras.some((b) => b.columna === banda?.desde)
    ) {
      banda = null;
    }
    const vencido = tramo?.vencidoDesde ? franja(tramo.vencidoDesde, hoy, dias) : null;
    let resumen: number | null = null;
    if (barras.length === 0) {
      if (!tramo) continue;
      const marca = tramo.conPlan ? -1 : dias.indexOf(tramo.desde);
      resumen = marca >= 0 ? marca : (banda?.desde ?? vencido?.desde ?? null);
      if (resumen === null) continue;
    }
    const columnas = [
      ...barras.flatMap((b) =>
        b.real?.tipo === 'visible' ? [b.columna, b.real.desde, b.real.hasta] : [b.columna],
      ),
      ...(banda ? [banda.desde, banda.hasta] : []),
      ...(vencido ? [vencido.desde, vencido.hasta] : []),
      ...(resumen === null ? [] : [resumen]),
    ];
    items.push({
      clave: entrada.servicioId,
      seguimiento: entrada.seguimiento,
      barras,
      resumen,
      banda,
      vencido,
      inicio: Math.min(...columnas),
      fin: Math.max(...columnas),
      carril: 0,
    });
  }
  const hora = (item: ItemGantt) => item.barras[0]?.servicio.horaProgramada ?? '99:99';
  const prioridad = (item: ItemGantt) =>
    item.barras[0]?.servicio.prioridad ?? item.seguimiento?.prioridad ?? null;
  items.sort(
    (a, b) =>
      a.inicio - b.inicio ||
      hora(a).localeCompare(hora(b)) ||
      compararPrioridad(prioridad(a), prioridad(b)) ||
      a.fin - b.fin ||
      a.clave - b.clave,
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
  item: BarraDia;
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
function RealFuera({ item, lado }: { item: BarraDia; lado: 'antes' | 'despues' }) {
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
  if (fila.sinProgramar) {
    return (
      <div className="px-1 py-1">
        <span className="text-sm font-medium">{fila.codigo}</span>
        <span className="block text-xs text-muted-foreground">{fila.nombre}</span>
      </div>
    );
  }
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

/** Rótulos «Inicio» y «Fin» del rango (REQ-091): arriba, sobre la franja y fuera de las barras. */
const ROTULO_RANGO =
  'absolute top-0.5 text-[0.625rem] leading-none font-semibold tracking-wide text-foreground/70 uppercase';

/** Rayado rojo de los días que un servicio lleva vencido. */
const RAYADO_VENCIDO =
  'bg-[repeating-linear-gradient(135deg,color-mix(in_srgb,var(--alerta-vencido)_50%,transparent)_0_4px,transparent_4px_9px)]';

function FilaGantt({
  fila,
  entradas,
  dias,
  hoy,
  mostrarReal,
  ahora,
  carga,
}: {
  fila: FilaCuadrilla;
  entradas: EntradaFila[];
  dias: string[];
  hoy: string;
  mostrarReal: boolean;
  ahora: number;
  /** REQ-065: servicios por día frente a la capacidad (sin ella, no se muestra). */
  carga: CapacidadCuadrilla | undefined;
}) {
  const { items, carriles } = useMemo(
    () => ubicarEnCarriles(entradas, dias, mostrarReal, ahora, hoy),
    [entradas, dias, mostrarReal, ahora, hoy],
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
            items.map((item) => {
              const tramo = item.seguimiento?.tramo;
              const columnas = (f: Franja) =>
                `${f.desde - item.inicio + 1} / ${f.hasta - item.inicio + 2}`;
              return (
                <div
                  key={item.clave}
                  className="grid grid-cols-subgrid content-start gap-y-1 py-1"
                  style={{
                    gridColumn: `${item.inicio + 1} / ${item.fin + 2}`,
                    gridRow: item.carril + 1 + desfase,
                  }}
                >
                  {/* Rango del servicio: del inicio al fin tentativos, aunque no se trabaje. */}
                  {item.banda && tramo ? (
                    <div
                      data-rango=""
                      className={cn(
                        'relative mx-0.5 min-h-8 border border-dashed border-foreground/40 bg-foreground/[0.07]',
                        item.banda.cortaIzq ? 'border-l-0' : 'rounded-l-sm',
                        item.banda.cortaDer ? 'border-r-0' : 'rounded-r-sm',
                      )}
                      style={{ gridColumn: columnas(item.banda), gridRow: 1 }}
                    >
                      <span className="sr-only">
                        Rango del servicio: del {formatearFecha(tramo.desde)} al{' '}
                        {formatearFecha(tramo.hasta)}.
                      </span>
                      {/* REQ-091: el primer y el último día del rango, rotulados. */}
                      {item.banda.cortaIzq ? null : (
                        <span
                          aria-hidden="true"
                          data-rotulo="inicio"
                          className={cn(ROTULO_RANGO, 'left-1')}
                        >
                          Inicio
                        </span>
                      )}
                      {item.banda.cortaDer ? null : (
                        <span
                          aria-hidden="true"
                          data-rotulo="fin"
                          className={cn(ROTULO_RANGO, 'right-1')}
                        >
                          Fin
                        </span>
                      )}
                    </div>
                  ) : null}
                  {/* Días que lleva vencido: del siguiente a su plazo hasta hoy. */}
                  {item.vencido && tramo ? (
                    <div
                      data-vencido=""
                      className={cn(
                        'mx-0.5 min-h-8 border border-alerta-vencido',
                        RAYADO_VENCIDO,
                        item.vencido.cortaIzq ? 'border-l-0' : 'rounded-l-sm',
                        'rounded-r-sm',
                      )}
                      style={{ gridColumn: columnas(item.vencido), gridRow: 1 }}
                    >
                      <span className="sr-only">{avisoVencido(tramo)}.</span>
                    </div>
                  ) : null}
                  {item.barras.map((barra) => (
                    <div
                      key={claveDeBarra(barra.servicio)}
                      className={cn('min-w-0 px-1.5', item.banda && 'pt-4 pb-1')}
                      style={{ gridColumn: barra.columna - item.inicio + 1, gridRow: 1 }}
                    >
                      <BarraServicio
                        servicio={barra.servicio}
                        ejecucion={barra.ejecucion}
                        seguimiento={item.seguimiento}
                      />
                      {barra.real?.tipo === 'fuera' ? (
                        <RealFuera item={barra} lado={barra.real.lado} />
                      ) : null}
                    </div>
                  ))}
                  {item.resumen !== null && item.seguimiento ? (
                    <div
                      className={cn(
                        'min-w-0 px-1.5',
                        item.banda ? 'pt-4 pb-1' : item.vencido && 'py-1',
                      )}
                      style={{ gridColumn: item.resumen - item.inicio + 1, gridRow: 1 }}
                    >
                      <BarraResumen seguimiento={item.seguimiento} />
                    </div>
                  ) : null}
                  {item.barras.map((barra) =>
                    barra.real?.tipo === 'visible' ? (
                      <div
                        key={`real-${claveDeBarra(barra.servicio)}`}
                        className="min-w-0 px-1.5"
                        style={{ gridColumn: columnas(barra.real), gridRow: 2 + barra.filaReal }}
                      >
                        <BarraReal item={barra} tramo={barra.real} />
                      </div>
                    ) : null,
                  )}
                </div>
              );
            })
          )}
        </div>
      </td>
    </tr>
  );
}

// ───────────── Filtros: estados e instalación (REQ-089) ─────────────

/** Lo que se ve al abrir: los servicios programados (y los reprogramados, que tienen fecha nueva). */
const ESTADOS_POR_DEFECTO: readonly EstadoServicio[] = ['PROGRAMADO', 'REPROGRAMADO'];

/** Texto sin tildes ni mayúsculas, para buscar. */
const normalizar = (texto: string) =>
  texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

function FiltroEstados({
  elegidos,
  cantidades,
  onCambiar,
}: {
  elegidos: ReadonlySet<EstadoServicio>;
  /** Servicios de cada estado en el rango visible. */
  cantidades: ReadonlyMap<EstadoServicio, number>;
  onCambiar: (estados: Set<EstadoServicio>) => void;
}) {
  const todos = elegidos.size === ORDEN_ESTADOS.length;
  const porDefecto =
    elegidos.size === ESTADOS_POR_DEFECTO.length &&
    ESTADOS_POR_DEFECTO.every((estado) => elegidos.has(estado));
  const alternar = (estado: EstadoServicio) => {
    const nuevos = new Set(elegidos);
    if (nuevos.has(estado)) nuevos.delete(estado);
    else nuevos.add(estado);
    onCambiar(nuevos);
  };
  const boton =
    'inline-flex min-h-8 items-center gap-1.5 rounded-md border px-2 text-xs font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring';
  return (
    <div
      role="group"
      aria-label="Estados que se muestran"
      className="flex flex-wrap items-center gap-1.5"
    >
      <span className="text-xs text-muted-foreground">Estados:</span>
      <button
        type="button"
        aria-pressed={porDefecto}
        onClick={() => onCambiar(new Set(ESTADOS_POR_DEFECTO))}
        className={cn(
          boton,
          porDefecto ? 'border-primary bg-primary text-primary-foreground' : 'hover:bg-accent',
        )}
      >
        Programados
      </button>
      <button
        type="button"
        aria-pressed={todos}
        onClick={() => onCambiar(new Set(ORDEN_ESTADOS))}
        className={cn(
          boton,
          todos ? 'border-primary bg-primary text-primary-foreground' : 'hover:bg-accent',
        )}
      >
        Todos
      </button>
      <span aria-hidden="true" className="mx-0.5 h-5 w-px bg-border" />
      {ORDEN_ESTADOS.map((estado) => {
        const { etiqueta, icono: Icono, clases } = PRESENTACION_ESTADO[estado];
        const activo = elegidos.has(estado);
        return (
          <button
            key={estado}
            type="button"
            aria-pressed={activo}
            onClick={() => alternar(estado)}
            className={cn(
              boton,
              activo ? cn(clases, 'border-transparent') : 'text-muted-foreground hover:bg-accent',
            )}
          >
            <Icono aria-hidden="true" className="size-3.5" />
            {etiqueta} <span className="cifras tabular-nums">{cantidades.get(estado) ?? 0}</span>
          </button>
        );
      })}
    </div>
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
function ResumenCapacidad({ datos, base }: { datos: CapacidadSemanal; base?: string }) {
  const { totales } = datos;
  return (
    <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
      <span>
        {base ? <span className="font-medium text-foreground">{base}. </span> : null}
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
      {base ? null : (
        <span>
          Capacidad general: <span className="cifras">{datos.capacidadPorDefecto}</span> servicios
          por cuadrilla por día, <span className="cifras">{datos.diasLaborables}</span> días
          laborables
        </span>
      )}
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
      <span className="inline-flex items-center gap-1">
        <span
          aria-hidden="true"
          className="inline-block h-3 w-6 rounded-sm border border-dashed border-foreground/40 bg-foreground/[0.07]"
        />
        Rango del servicio (inicio a fin tentativos)
      </span>
      <span className="inline-flex items-center gap-1">
        <ShieldCheckIcon aria-hidden="true" className="size-3.5" />
        Requiere homologación («lista» si está concluida)
      </span>
      <span className="inline-flex items-center gap-1">
        <span
          aria-hidden="true"
          className={cn(
            'inline-block h-3 w-6 rounded-sm border border-alerta-vencido',
            RAYADO_VENCIDO,
          )}
        />
        Días vencido (del día siguiente a su plazo hasta hoy)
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

// ───────────── Rango de fechas (REQ-144) ─────────────

/** Por qué un rango no se puede mostrar; `null` si se puede y '' si aún se está escribiendo. */
function errorDeRango({ desde, hasta }: Rango): string | null {
  // Al escribir el año, el navegador entrega valores como «0002-12-01».
  if (desde < '2000' || hasta < '2000') return '';
  if (desde > hasta) return '«Desde» no puede ser posterior a «Hasta».';
  if (largoDeRango({ desde, hasta }) > MAX_DIAS_RANGO) {
    return `Elige como máximo ${MAX_DIAS_RANGO} días (unos 6 meses).`;
  }
  return null;
}

/** «Desde» y «Hasta» del Gantt: muestran lo que se ve y, al editarlos, cambian el rango. */
function RangoDeFechas({ rango, onCambiar }: { rango: Rango; onCambiar: (rango: Rango) => void }) {
  const id = useId();
  const [borrador, setBorrador] = useState(rango);
  const [visto, setVisto] = useState(rango);
  // Las flechas y las vistas también cambian el rango: el borrador las sigue.
  if (visto.desde !== rango.desde || visto.hasta !== rango.hasta) {
    setVisto(rango);
    setBorrador(rango);
  }
  const error = errorDeRango(borrador);

  function editar(cambio: Partial<Rango>) {
    const nuevo = { ...borrador, ...cambio };
    setBorrador(nuevo);
    if (errorDeRango(nuevo) === null) onCambiar(nuevo);
  }

  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Rango de fechas">
      {(
        [
          ['desde', 'Desde'],
          ['hasta', 'Hasta'],
        ] as const
      ).map(([campo, etiqueta]) => (
        <div key={campo} className="flex items-center gap-1.5">
          <Label htmlFor={`${id}-${campo}`} className="text-muted-foreground">
            {etiqueta}
          </Label>
          <Input
            id={`${id}-${campo}`}
            type="date"
            value={borrador[campo]}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `${id}-error` : undefined}
            onChange={(evento) => editar({ [campo]: evento.target.value })}
            // Un campo a medias vuelve a lo que se está viendo.
            onBlur={() => error === '' && setBorrador(rango)}
            className="h-8 w-36"
          />
        </div>
      ))}
      {error ? (
        <p id={`${id}-error`} role="alert" className="w-full text-sm text-error">
          {error}
        </p>
      ) : null}
    </div>
  );
}

// ───────────── Página ─────────────

/** Fila sin servicios: la misma lista siempre, para no recalcular sus carriles. */
const SIN_ENTRADAS: EntradaFila[] = [];

/** Fuera de Día y Semana no se pide la capacidad, que es por semana. */
const SIN_BASES: Base[] = [];

/**
 * Filtros del Gantt mientras dure la sesión de la página: al abrir la ficha de un servicio y
 * volver, la base, la semana, los estados y la búsqueda siguen como estaban.
 */
interface FiltrosDelGantt {
  /** `null` = todas las bases. */
  base: number | null;
  vista: Vista;
  ancla: string;
  rango: Rango;
  mostrarReal: boolean;
  estados: EstadoServicio[];
  buscar: string;
}
let filtrosRecordados: FiltrosDelGantt | null = null;

/** Vuelve a los filtros iniciales (para las pruebas). */
export function olvidarFiltrosDelGantt(): void {
  filtrosRecordados = null;
}

/** Id de la fila «Sin programar» de una base (los de cuadrillas armadas también son negativos). */
const filaSinProgramar = (baseId: number) => -(1_000_000 + baseId);

export function PaginaProgramacion() {
  const { usuario } = useAuth();
  // REQ-089 y REQ-143: arranca en todas las bases del usuario; se puede elegir una.
  const { bases, elegida, mostradas, setBaseId } = useFiltroBase(filtrosRecordados?.base);
  const basesLista = bases.lista;
  const baseId = elegida?.id ?? null;
  const todasLasBases = baseId === null && basesLista.length > 0;
  const [vista, setVista] = useState<Vista>(filtrosRecordados?.vista ?? 'semana');
  const [ancla, setAncla] = useState<string>(() => filtrosRecordados?.ancla ?? hoyISO());
  const [rango, setRango] = useState<Rango>(
    () => filtrosRecordados?.rango ?? { desde: hoyISO(), hasta: hoyISO() },
  );
  const [mostrarReal, setMostrarReal] = useState(filtrosRecordados?.mostrarReal ?? true);
  const [estados, setEstados] = useState<Set<EstadoServicio>>(
    () => new Set(filtrosRecordados?.estados ?? ESTADOS_POR_DEFECTO),
  );
  const [buscar, setBuscar] = useState(filtrosRecordados?.buscar ?? '');
  useEffect(() => {
    // Mientras cargan las bases no se olvida la recordada.
    if (basesLista.length === 0) return;
    filtrosRecordados = {
      base: baseId,
      vista,
      ancla,
      rango,
      mostrarReal,
      estados: [...estados],
      buscar,
    };
  }, [baseId, basesLista, vista, ancla, rango, mostrarReal, estados, buscar]);

  const tituloAgendaId = useId();
  const interruptorId = useId();
  const buscarId = useId();
  const { descargar, enCurso, error: errorDescarga } = useDescarga();

  const dias = useMemo(() => {
    const visible = rangoDeVista(vista, ancla, rango);
    return Array.from({ length: largoDeRango(visible) }, (_, i) => sumarDias(visible.desde, i));
  }, [vista, ancla, rango]);

  const desde = dias[0] ?? ancla;
  const hasta = dias[dias.length - 1] ?? ancla;
  const hoy = hoyISO();

  const agenda = useAgendaReal({ desde, hasta, baseId, todasLasBases });
  const seguimiento = useSeguimiento({ desde, hasta, baseId, todasLasBases });
  const cuadrillas = useCuadrillasDetalle(baseId, true, todasLasBases);
  // REQ-065: capacidad de la semana (de lunes a domingo) que contiene el día visible, por base.
  const porSemana = vista === 'dia' || vista === 'semana';
  const capacidad = useCapacidades(porSemana ? mostradas : SIN_BASES, inicioSemana(ancla));
  const capacidades = useMemo(
    () => capacidad.datos.filter(({ datos }) => datos.semana.dias.includes(desde)),
    [capacidad.datos, desde],
  );
  const conCapacidad = capacidades.length > 0;
  const cargaPorCuadrilla = useMemo(
    () => new Map(capacidades.flatMap(({ datos }) => datos.cuadrillas.map((c) => [c.id, c]))),
    [capacidades],
  );
  const porAsignar = useMemo(
    () => capacidades.flatMap(({ datos }) => datos.porAsignar),
    [capacidades],
  );

  const servicios = useMemo(() => agenda.data ?? [], [agenda.data]);
  const tramos = useMemo(() => seguimiento.data ?? [], [seguimiento.data]);
  const listaCuadrillas = useMemo(() => cuadrillas.data ?? [], [cuadrillas.data]);
  // «Ahora» es el momento en que se cargó la agenda: el retraso es el mismo en todas las filas
  // y se actualiza con cada recarga (sin leer el reloj durante el render).
  const ahora = agenda.dataUpdatedAt;

  // Filtro por instalación (N.° o nombre), sin tildes ni mayúsculas.
  const texto = normalizar(buscar.trim());
  const coincide = useMemo(() => {
    if (texto === '') return () => true;
    return (instalacion: { numero: string; razonSocial: string }) =>
      normalizar(`${instalacion.numero} ${instalacion.razonSocial}`).includes(texto);
  }, [texto]);

  // Servicios de cada estado en el rango (ya con el filtro de instalación), para los botones.
  const cantidades = useMemo(() => {
    const estadoPorServicio = new Map<number, EstadoServicio>();
    for (const servicio of servicios) {
      if (coincide(servicio.instalacion)) estadoPorServicio.set(servicio.id, servicio.estado);
    }
    for (const tramo of tramos) {
      if (coincide(tramo.instalacion)) estadoPorServicio.set(tramo.id, tramo.estado);
    }
    const cuenta = new Map<EstadoServicio, number>();
    for (const estado of estadoPorServicio.values()) {
      cuenta.set(estado, (cuenta.get(estado) ?? 0) + 1);
    }
    return cuenta;
  }, [servicios, tramos, coincide]);

  const { filas, entradasPorFila } = useMemo(() => {
    const visible = (s: { estado: EstadoServicio; instalacion: ServicioDeGantt['instalacion'] }) =>
      estados.has(s.estado) && coincide(s.instalacion);
    const porId = new Map<number, FilaCuadrilla>();
    for (const cuadrilla of listaCuadrillas) {
      porId.set(cuadrilla.id, {
        id: cuadrilla.id,
        codigo: cuadrilla.codigo,
        nombre: cuadrilla.nombre,
        detalle: cuadrilla,
        baseId: cuadrilla.baseId,
      });
    }
    const seguimientoPorId = new Map(tramos.map((tramo) => [tramo.id, tramo]));
    const entradas = new Map<number, Map<number, EntradaFila>>();
    const entradaDe = (filaId: number, servicioId: number): EntradaFila => {
      let deFila = entradas.get(filaId);
      if (!deFila) entradas.set(filaId, (deFila = new Map()));
      let entrada = deFila.get(servicioId);
      if (!entrada) {
        entrada = { servicioId, barras: [], seguimiento: seguimientoPorId.get(servicioId) ?? null };
        deFila.set(servicioId, entrada);
      }
      return entrada;
    };

    // Fila de cada cuadrilla armada de la agenda: el mismo personal es la misma fila.
    const filaDeArmada = new Map<string, number>();
    const conBarras = new Set<number>();
    for (const servicio of servicios) {
      if (servicio.armada) {
        filaDeArmada.set(
          claveCuadrillaArmada((servicio.personal ?? []).map((p) => p.personaId)),
          servicio.cuadrillaId,
        );
      }
      if (!visible(servicio)) continue;
      conBarras.add(servicio.id);
      // Una cuadrilla inactiva puede tener servicios en el rango: también se muestra.
      if (!porId.has(servicio.cuadrillaId)) {
        porId.set(servicio.cuadrillaId, {
          id: servicio.cuadrillaId,
          codigo: servicio.cuadrilla.codigo,
          nombre: servicio.cuadrilla.nombre,
          detalle: null,
          baseId: servicio.baseId ?? baseId,
          ...(servicio.armada && { armada: servicio.personal ?? [] }),
        });
      }
      entradaDe(servicio.cuadrillaId, servicio.id).barras.push(servicio);
    }

    // Servicios sin un día de trabajo a la vista (con los filtros): van en la fila de su
    // cuadrilla o, si no tienen, en «Sin programar».
    for (const tramo of tramos) {
      if (!visible(tramo) || conBarras.has(tramo.id)) continue;
      let filaId: number;
      if (tramo.armada) {
        const clave = claveCuadrillaArmada(tramo.personal.map((p) => p.personaId));
        filaId = filaDeArmada.get(clave) ?? -(10_000 + filaDeArmada.size);
        filaDeArmada.set(clave, filaId);
        if (!porId.has(filaId)) {
          const lider = tramo.personal.find((p) => p.esLider) ?? tramo.personal[0];
          const tamano = `${tramo.personal.length} ${tramo.personal.length === 1 ? 'persona' : 'personas'}`;
          porId.set(filaId, {
            id: filaId,
            codigo: CODIGO_CUADRILLA_ARMADA,
            nombre: lider ? `${lider.nombre} · ${tamano}` : tamano,
            detalle: null,
            baseId: tramo.baseId,
            armada: tramo.personal,
          });
        }
      } else if (tramo.cuadrilla) {
        filaId = tramo.cuadrilla.id;
        if (!porId.has(filaId)) {
          porId.set(filaId, {
            id: filaId,
            codigo: tramo.cuadrilla.codigo,
            nombre: tramo.cuadrilla.nombre,
            detalle: null,
            baseId: tramo.baseId,
          });
        }
      } else {
        filaId = filaSinProgramar(tramo.baseId);
        if (!porId.has(filaId)) {
          porId.set(filaId, {
            id: filaId,
            codigo: 'Sin programar',
            nombre: 'Pendientes, en su fecha límite',
            detalle: null,
            baseId: tramo.baseId,
            sinProgramar: true,
          });
        }
      }
      entradaDe(filaId, tramo.id);
    }

    const ordenDeBase = new Map(basesLista.map((b, indice) => [b.id, indice]));
    const tipo = (fila: FilaCuadrilla) => (fila.sinProgramar ? 2 : fila.armada ? 1 : 0);
    // Por base; dentro, las cuadrillas del maestro por código, las armadas (REQ-087) y al final
    // «Sin programar». Con un filtro de instalación, solo las filas que tienen algo.
    const ordenadas = [...porId.values()]
      .filter((fila) => texto === '' || entradas.has(fila.id))
      .sort(
        (a, b) =>
          (ordenDeBase.get(a.baseId ?? -1) ?? 99) - (ordenDeBase.get(b.baseId ?? -1) ?? 99) ||
          tipo(a) - tipo(b) ||
          a.codigo.localeCompare(b.codigo) ||
          b.id - a.id,
      );
    return {
      filas: ordenadas,
      entradasPorFila: new Map<number, EntradaFila[]>(
        [...entradas].map(([filaId, deFila]) => [filaId, [...deFila.values()]]),
      ),
    };
  }, [listaCuadrillas, servicios, tramos, estados, coincide, texto, basesLista, baseId]);

  const cargando = agenda.isLoading || cuadrillas.isLoading;

  function mover(sentido: 1 | -1) {
    if (vista === 'mes') setAncla((actual) => primerDiaDeMes(actual, sentido));
    else if (vista === 'rango') {
      const salto = sentido * largoDeRango(rango);
      setRango({ desde: sumarDias(rango.desde, salto), hasta: sumarDias(rango.hasta, salto) });
    } else setAncla((actual) => sumarDias(actual, sentido * (vista === 'semana' ? 7 : 1)));
  }

  function irAHoy() {
    // Un rango propio conserva su largo y empieza hoy.
    if (vista === 'rango') setRango({ desde: hoy, hasta: sumarDias(hoy, largoDeRango(rango) - 1) });
    else setAncla(hoy);
  }

  /** Al salir de un rango propio, la vista se abre en hoy si estaba dentro o en su inicio. */
  function elegirVista(nueva: Vista) {
    if (vista === 'rango') setAncla(desde <= hoy && hoy <= hasta ? hoy : desde);
    setVista(nueva);
  }

  // En un mes o un rango largo, «hoy» puede quedar fuera de la pantalla: se lleva a la vista.
  const regionRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const region = regionRef.current;
    if (!region || porSemana) return;
    const columna = region.querySelector<HTMLElement>('th[data-hoy]');
    const cuadrilla = region.querySelector<HTMLElement>('thead th');
    region.scrollLeft = columna ? columna.offsetLeft - (cuadrilla?.offsetWidth ?? 0) : 0;
  }, [porSemana, desde, hasta, cargando]);

  const titulo =
    vista === 'dia'
      ? fmtLarga.format(fechaUTC(ancla))
      : vista === 'mes'
        ? fmtMes.format(fechaUTC(ancla))
        : null;

  const baseNombre = todasLasBases ? 'todas las bases' : (elegida?.nombre ?? '');
  const nombreDeBase = new Map(basesLista.map((b) => [b.id, b.nombre]));
  const error = agenda.isError ? agenda.error : cuadrillas.isError ? cuadrillas.error : null;

  // FO-OP-07: la API arma la semana (lunes a sábado) que contiene el día indicado.
  const semanaPdf = inicioSemana(vista === 'rango' ? desde : ancla);

  return (
    <>
      <PageHeader
        titulo="Programación"
        descripcion="Gantt de seguimiento: el rango de cada servicio, sus días de trabajo y la ejecución real, por cuadrilla. Pulsa un servicio para abrir su ficha o su ícono para ver su información."
        acciones={
          <>
            {(['pdf', 'xlsx'] as const).map((formato) => (
              <DescargaPorBase
                key={formato}
                bases={mostradas}
                descargando={enCurso === `semanal-${formato}`}
                onDescargar={(base) =>
                  void descargar(
                    `semanal-${formato}`,
                    `/programacion/formatos/semanal.${formato}`,
                    { baseId: base.id, semana: semanaPdf },
                    `FO-OP-07-programacion-semanal-${base.codigo}-${semanaPdf}.${formato}`,
                  )
                }
              >
                Programación semanal
                {porSemana ? '' : ` del ${formatearFecha(semanaPdf)}`} (
                {formato === 'pdf' ? 'PDF' : 'Excel'})
              </DescargaPorBase>
            ))}
          </>
        }
      />

      {errorDescarga ? (
        <div role="alert" className="mb-4 rounded-md bg-error-fondo px-4 py-3 text-sm text-error">
          No se pudo descargar la programación semanal: {errorDescarga.mensaje}
        </div>
      ) : null}

      <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <SelectorBase bases={basesLista} elegida={elegida} onElegir={setBaseId} />

          <div className="inline-flex rounded-md border p-0.5" role="group" aria-label="Vista">
            {VISTAS.map(([valor, etiqueta]) => (
              <Button
                key={valor}
                size="sm"
                variant={vista === valor ? 'default' : 'ghost'}
                aria-pressed={vista === valor}
                onClick={() => elegirVista(valor)}
              >
                {etiqueta}
              </Button>
            ))}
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

          <div className="relative">
            <label htmlFor={buscarId} className="sr-only">
              Filtrar por instalación
            </label>
            <SearchIcon
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-2 size-4 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              id={buscarId}
              type="search"
              value={buscar}
              onChange={(evento) => setBuscar(evento.target.value)}
              placeholder="N.° o nombre de la instalación"
              autoComplete="off"
              className="h-8 w-64 max-w-full pl-8 text-sm"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {titulo ? <p className="text-sm font-medium first-letter:uppercase">{titulo}</p> : null}
          <RangoDeFechas
            rango={{ desde, hasta }}
            onCambiar={(nuevo) => {
              setRango(nuevo);
              setVista('rango');
            }}
          />
          <div className="flex items-center gap-1">
            <Button
              variant="outline"
              size="sm"
              aria-label={`${NOMBRE_VISTA[vista]} anterior`}
              onClick={() => mover(-1)}
            >
              <ChevronLeftIcon aria-hidden="true" />
            </Button>
            <Button variant="outline" size="sm" onClick={irAHoy}>
              Hoy
            </Button>
            <Button
              variant="outline"
              size="sm"
              aria-label={`${NOMBRE_VISTA[vista]} siguiente`}
              onClick={() => mover(1)}
            >
              <ChevronRightIcon aria-hidden="true" />
            </Button>
          </div>
        </div>
      </div>

      <div className="mb-4">
        <FiltroEstados elegidos={estados} cantidades={cantidades} onCambiar={setEstados} />
      </div>

      {conCapacidad && !error && !cargando && filas.length > 0 ? (
        <div className="mb-3 flex flex-col gap-1">
          {capacidades
            // Con todas las bases, las que no tienen cuadrillas no suman una línea.
            .filter(({ datos }) => !todasLasBases || datos.cuadrillas.length > 0)
            .map(({ base, datos }) => (
              <ResumenCapacidad
                key={base.id}
                datos={datos}
                base={todasLasBases ? base.nombre : undefined}
              />
            ))}
        </div>
      ) : null}
      {capacidad.error && !error ? (
        <p role="status" className="mb-3 text-sm text-muted-foreground">
          No se pudo cargar la capacidad de las cuadrillas: {mensajeDeError(capacidad.error)}
        </p>
      ) : null}
      {!porSemana && !error && !cargando ? (
        <p className="mb-3 text-sm text-muted-foreground">
          La capacidad de las cuadrillas y los servicios por asignar se ven por semana: elige Día o
          Semana.
        </p>
      ) : null}
      {seguimiento.isError && !error ? (
        <p role="status" className="mb-3 text-sm text-muted-foreground">
          No se pudo cargar el seguimiento (rangos, vencidos y servicios sin día en el rango):{' '}
          {mensajeDeError(seguimiento.error)}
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
          {texto !== ''
            ? 'Ninguna instalación coincide con el filtro en estas fechas y estados.'
            : todasLasBases
              ? 'No hay cuadrillas activas.'
              : elegida
                ? `No hay cuadrillas activas en ${elegida.nombre}.`
                : 'Elige una base para ver su programación.'}
        </div>
      ) : (
        <>
          <div
            ref={regionRef}
            role="region"
            aria-labelledby={tituloAgendaId}
            tabIndex={0}
            className="overflow-auto rounded-lg border"
          >
            <table
              className="w-full table-fixed border-collapse text-left"
              style={{ minWidth: `${10 + dias.length * (dias.length > 7 ? 7.5 : 8.5)}rem` }}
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
                        data-hoy={esHoy || undefined}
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
                {filas.map((fila, indice) => (
                  <Fragment key={fila.id}>
                    {todasLasBases && fila.baseId !== filas[indice - 1]?.baseId ? (
                      <tr>
                        <th
                          scope="colgroup"
                          colSpan={dias.length + 1}
                          className="border-b border-border bg-muted/70 p-0 text-left text-xs font-semibold"
                        >
                          <span className="sticky left-0 inline-block px-2 py-1.5">
                            Base {nombreDeBase.get(fila.baseId ?? -1) ?? 'sin identificar'}
                          </span>
                        </th>
                      </tr>
                    ) : null}
                    <FilaGantt
                      fila={fila}
                      entradas={entradasPorFila.get(fila.id) ?? SIN_ENTRADAS}
                      dias={dias}
                      hoy={hoy}
                      mostrarReal={mostrarReal}
                      ahora={ahora}
                      carga={cargaPorCuadrilla.get(fila.id)}
                    />
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-4">
            <Leyenda mostrarReal={mostrarReal} capacidad={conCapacidad} />
          </div>
        </>
      )}

      {conCapacidad && !error && !cargando ? (
        <SeccionPorAsignar servicios={porAsignar} dias={dias} />
      ) : null}

      {usuario && basesLista.length === 0 && !bases.isLoading ? (
        <p className="mt-4 text-sm text-muted-foreground">
          Tu usuario no tiene bases asignadas para ver la programación.
        </p>
      ) : null}
    </>
  );
}
