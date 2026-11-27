import { ChevronLeftIcon, ChevronRightIcon, ShieldCheckIcon, UsersIcon } from 'lucide-react';
import { useEffect, useId, useMemo, useState } from 'react';
import {
  EstadoBadge,
  ORDEN_ESTADOS,
  PRESENTACION_ESTADO,
} from '@/components/estado-badge';
import { PageHeader } from '@/components/page-header';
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
  useAgenda,
  useBases,
  useCuadrillasDetalle,
  type CuadrillaDetalle,
  type PersonaCuadrilla,
  type ServicioAgenda,
} from '@/lib/datos';
import { hoyISO } from '@/lib/formato';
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

/** `Date` a mediodía UTC, estable para dar formato sin saltos de zona horaria. */
function fechaUTC(iso: string): Date {
  return new Date(`${iso}T00:00:00Z`);
}

const fmtDiaSemana = new Intl.DateTimeFormat('es-PE', { weekday: 'short', timeZone: 'UTC' });
const fmtDiaNumero = new Intl.DateTimeFormat('es-PE', { day: '2-digit', timeZone: 'UTC' });
const fmtRango = new Intl.DateTimeFormat('es-PE', { day: '2-digit', month: 'short', timeZone: 'UTC' });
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
}

function nombreCompleto(persona: PersonaCuadrilla): string {
  return `${persona.apellidos}, ${persona.nombres}`;
}

/** Un servicio vence si su fecha límite ya pasó y todavía no está ejecutado ni cancelado. */
function esVencido(servicio: ServicioAgenda): boolean {
  if (servicio.estado === 'EJECUTADO' || servicio.estado === 'CANCELADO') return false;
  return servicio.fechaLimite.slice(0, 10) < hoyISO();
}

// ───────────── Barra del Gantt (un servicio) ─────────────

function BarraServicio({ servicio }: { servicio: ServicioAgenda }) {
  const { icono: Icono, clases, etiqueta } = PRESENTACION_ESTADO[servicio.estado];
  const vencido = esVencido(servicio);
  return (
    <div
      className={cn(
        'flex items-center gap-1 rounded-sm px-1.5 py-1 text-xs',
        clases,
        vencido && 'ring-2 ring-alerta-vencido ring-offset-1',
      )}
      title={`OT ${servicio.ot} · ${etiqueta}${
        servicio.horaProgramada ? ` · ${servicio.horaProgramada}` : ''
      }${servicio.requiereHomologacion ? ' · Requiere homologación' : ''}${
        vencido ? ' · Vencido' : ''
      }`}
    >
      <Icono aria-hidden="true" className="size-3 shrink-0" />
      {servicio.horaProgramada ? (
        <span className="cifras shrink-0 font-medium">{servicio.horaProgramada}</span>
      ) : null}
      <span className="min-w-0 flex-1 truncate">{servicio.instalacion.numero}</span>
      {servicio.requiereHomologacion ? (
        <span className="inline-flex shrink-0 items-center" title="Requiere homologación">
          <ShieldCheckIcon aria-hidden="true" className="size-3" />
          <span className="sr-only">Requiere homologación</span>
        </span>
      ) : null}
      <span className="sr-only">
        {etiqueta}. OT {servicio.ot}, {servicio.instalacion.razonSocial}.{vencido ? ' Vencido.' : ''}
      </span>
    </div>
  );
}

// ───────────── Encabezado de fila: cuadrilla con su personal en un popover ─────────────

function CeldaCuadrilla({ fila }: { fila: FilaCuadrilla }) {
  const detalle = fila.detalle;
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

// ───────────── Leyenda ─────────────

function Leyenda() {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground">
      <span className="flex flex-wrap items-center gap-1.5">
        {ORDEN_ESTADOS.map((estado) => (
          <EstadoBadge key={estado} estado={estado} />
        ))}
      </span>
      <span className="inline-flex items-center gap-1">
        <ShieldCheckIcon aria-hidden="true" className="size-3.5" />
        Requiere homologación
      </span>
      <span className="inline-flex items-center gap-1">
        <span
          aria-hidden="true"
          className="inline-block size-3 rounded-sm ring-2 ring-alerta-vencido ring-offset-1"
        />
        Vencido
      </span>
    </div>
  );
}

// ───────────── Página ─────────────

export function PaginaProgramacion() {
  const { usuario } = useAuth();
  const bases = useBases();
  const basesLista = bases.data ?? [];

  const [baseId, setBaseId] = useState<number | null>(null);
  const [vista, setVista] = useState<Vista>('semana');
  const [ancla, setAncla] = useState<string>(() => hoyISO());

  const tituloAgendaId = useId();

  // La primera base permitida queda seleccionada por defecto (el backend ya filtra por permisos).
  useEffect(() => {
    const primera = basesLista[0];
    if (baseId === null && primera) {
      setBaseId(primera.id);
    }
  }, [baseId, basesLista]);

  const dias = useMemo(() => {
    if (vista === 'dia') return [ancla];
    const inicio = inicioSemana(ancla);
    return Array.from({ length: 7 }, (_, i) => sumarDias(inicio, i));
  }, [vista, ancla]);

  const desde = dias[0] ?? ancla;
  const hasta = dias[dias.length - 1] ?? ancla;

  const agenda = useAgenda({ desde, hasta, baseId });
  const cuadrillas = useCuadrillasDetalle(baseId);

  const servicios = useMemo(() => agenda.data ?? [], [agenda.data]);
  const listaCuadrillas = useMemo(() => cuadrillas.data ?? [], [cuadrillas.data]);

  const agendaPorCelda = useMemo(() => {
    const mapa = new Map<string, ServicioAgenda[]>();
    for (const servicio of servicios) {
      const clave = `${servicio.cuadrillaId}|${servicio.fechaProgramada.slice(0, 10)}`;
      const lista = mapa.get(clave);
      if (lista) lista.push(servicio);
      else mapa.set(clave, [servicio]);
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
        });
      }
    }
    return [...porId.values()].sort((a, b) => a.codigo.localeCompare(b.codigo));
  }, [listaCuadrillas, servicios]);

  const paso = vista === 'semana' ? 7 : 1;
  const etiquetaRango =
    vista === 'dia'
      ? fmtLarga.format(fechaUTC(ancla))
      : `${fmtRango.format(fechaUTC(desde))} – ${fmtRango.format(fechaUTC(hasta))} ${fechaUTC(hasta).getUTCFullYear()}`;

  const baseNombre = basesLista.find((base) => base.id === baseId)?.nombre ?? '';
  const cargando = agenda.isLoading || cuadrillas.isLoading;
  const error = agenda.isError ? agenda.error : cuadrillas.isError ? cuadrillas.error : null;

  return (
    <>
      <PageHeader
        titulo="Programación"
        descripcion="Gantt de seguimiento por base: servicios programados por cuadrilla y día. Pulsa una cuadrilla para ver su personal."
      />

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
            <table className="w-full border-collapse text-left">
              <caption id={tituloAgendaId} className="sr-only">
                Agenda de {baseNombre}: cuadrillas por día, del {fmtRango.format(fechaUTC(desde))} al{' '}
                {fmtRango.format(fechaUTC(hasta))}.
              </caption>
              <thead>
                <tr>
                  <th
                    scope="col"
                    className="sticky top-0 left-0 z-20 min-w-40 border-r border-b border-border bg-muted p-2 text-xs font-semibold text-muted-foreground"
                  >
                    Cuadrilla
                  </th>
                  {dias.map((dia) => {
                    const esHoy = dia === hoyISO();
                    return (
                      <th
                        key={dia}
                        scope="col"
                        className={cn(
                          'sticky top-0 z-10 min-w-[8.5rem] border-b border-l border-border bg-muted p-2 text-center',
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
                  <tr key={fila.id}>
                    <th
                      scope="row"
                      className="sticky left-0 z-10 min-w-40 border-r border-b border-border bg-background p-1.5 align-top font-normal"
                    >
                      <CeldaCuadrilla fila={fila} />
                    </th>
                    {dias.map((dia) => {
                      const enCelda = agendaPorCelda.get(`${fila.id}|${dia}`) ?? [];
                      return (
                        <td
                          key={dia}
                          className="border-b border-l border-border p-1.5 align-top"
                        >
                          {enCelda.length === 0 ? (
                            <span className="sr-only">Sin servicios</span>
                          ) : (
                            <div className="flex flex-col gap-1">
                              {enCelda.map((servicio) => (
                                <BarraServicio key={servicio.id} servicio={servicio} />
                              ))}
                            </div>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-4">
            <Leyenda />
          </div>
        </>
      )}

      {usuario && basesLista.length === 0 && !bases.isLoading ? (
        <p className="mt-4 text-sm text-muted-foreground">
          Tu usuario no tiene bases asignadas para ver la programación.
        </p>
      ) : null}
    </>
  );
}
