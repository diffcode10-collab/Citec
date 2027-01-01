import {
  type EstadoDia,
  type HorasPorActividad,
  NOMBRE_ESTADO_DIA,
  NOMBRE_NIVEL_OCUPACION,
  NOMBRE_ROL,
  type NivelOcupacion,
  type ResumenPersona,
  type Rol,
} from '@citec/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { ChevronLeftIcon, ChevronRightIcon } from 'lucide-react';
import { useId, useMemo, useState, type ReactNode } from 'react';
import { BotonDescarga } from '@/components/boton-descarga';
import { PageHeader } from '@/components/page-header';
import { SelectorBase } from '@/components/selector-base';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { api, mensajeDeError } from '@/lib/api';
import { useFiltroBase } from '@/lib/bases';
import { useDescarga } from '@/lib/control';
import { formatearCantidad, formatearFecha, formatearFechaHora, hoyISO } from '@/lib/formato';
import { moverPeriodo, type Periodo, PERIODOS, rangoDePeriodo } from '@/lib/periodo';
import { cn } from '@/lib/utils';

interface DiaDePersona {
  diaId: number;
  fecha: string;
  horario: string | null;
  estado: EstadoDia;
  esLider: boolean;
  servicioId: number;
  codigoActa: string;
  base: string;
  actividad: string;
  instalacion: string;
  cliente: string;
  distrito: string | null;
  realizado: string | null;
  horasEstimadas: string | null;
  /** Trabajadas por la persona ese día. */
  horas: string;
}

interface PersonaReporte {
  id: number;
  nombre: string;
  cargo: string | null;
  activo: boolean;
  base: { id: number; codigo: string; nombre: string };
  resumen: ResumenPersona;
  dias: DiaDePersona[];
}

interface UsuarioReporte {
  id: number;
  nombre: string;
  rol: Rol;
  total: number;
  diasConRegistros: number;
  ultimo: string | null;
  acciones: { nombre: string; veces: number }[];
}

/** `GET /reportes/personal`. */
interface ReportePersonal {
  periodo: {
    desde: string;
    hasta: string;
    corte: string;
    jornada: string;
    ocupacionMinima: string;
  };
  totales: {
    personas: number;
    conServicio: number;
    sinAsignacion: number;
    pocaAsignacion: number;
    horasProgramadas: string;
    horasEjecutadas: string;
  };
  personas: PersonaReporte[];
  actividades: HorasPorActividad[];
  usuarios: UsuarioReporte[];
}

const MOSTRAR = {
  todos: 'Todo el personal',
  faltos: 'Con poca o sin asignación',
  conServicio: 'Con servicios',
} as const;
const ORDENAR = {
  ocupacion: 'Menor ocupación primero',
  horas: 'Más horas primero',
  nombre: 'Por nombre',
} as const;

const NOMBRE_PERIODO: Record<Periodo, string> = { dia: 'Día', semana: 'Semana', mes: 'Mes' };
const fmtMes = new Intl.DateTimeFormat('es-PE', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});
const fmtDia = new Intl.DateTimeFormat('es-PE', {
  weekday: 'long',
  day: '2-digit',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});
const fmtDiaCorto = new Intl.DateTimeFormat('es-PE', {
  weekday: 'short',
  day: '2-digit',
  month: '2-digit',
  timeZone: 'UTC',
});
const enUTC = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const horas = (valor: string | null) => (valor === null ? '—' : `${formatearCantidad(valor)} h`);
const cuantos = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

/**
 * Reporte de personal (REQ-152), para Gerencia y Coordinación: qué hizo cada persona en el día, la
 * semana o el mes, dónde estuvo, sus horas-hombre y a quién le falta trabajo. Las cuentas llegan
 * hechas del servidor (`reporte-personal.ts` de `@citec/shared`).
 */
export function PaginaReportePersonal() {
  const { bases, elegida, setBaseId } = useFiltroBase();
  const [periodo, setPeriodo] = useState<Periodo>('semana');
  const [ancla, setAncla] = useState(hoyISO);
  const { desde, hasta } = rangoDePeriodo(periodo, ancla);
  const filtro = { desde, hasta, baseId: elegida?.id };
  const consulta = useQuery({
    queryKey: ['reporte-personal', filtro],
    queryFn: () => api.get<ReportePersonal>('/reportes/personal', { query: filtro }),
    placeholderData: keepPreviousData,
  });
  const { descargar, enCurso, error: errorDescarga } = useDescarga();
  const reporte = consulta.data;
  const titulo =
    periodo === 'dia'
      ? fmtDia.format(enUTC(desde))
      : periodo === 'mes'
        ? fmtMes.format(enUTC(desde))
        : `Del ${formatearFecha(desde)} al ${formatearFecha(hasta)}`;

  return (
    <>
      <PageHeader
        titulo="Reporte de personal"
        descripcion="Qué hizo cada persona, dónde estuvo, sus horas-hombre y a quién le falta trabajo."
        acciones={
          <BotonDescarga
            descargando={enCurso !== null}
            onClick={() =>
              void descargar(
                'personal',
                '/reportes/personal.xlsx',
                filtro,
                `reporte-personal-${desde}_${hasta}.xlsx`,
              )
            }
          >
            Descargar Excel
          </BotonDescarga>
        }
      />
      {errorDescarga ? <Error>{errorDescarga.mensaje}</Error> : null}

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <SelectorBase bases={bases.lista} elegida={elegida} onElegir={setBaseId} />
          <div
            className="inline-flex rounded-md border bg-card p-0.5"
            role="group"
            aria-label="Período"
          >
            {PERIODOS.map(([valor, etiqueta]) => (
              <Button
                key={valor}
                size="sm"
                variant={periodo === valor ? 'default' : 'ghost'}
                aria-pressed={periodo === valor}
                onClick={() => setPeriodo(valor)}
              >
                {etiqueta}
              </Button>
            ))}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <p aria-live="polite" className="text-sm font-medium first-letter:uppercase">
            {titulo}
          </p>
          <div className="flex items-center gap-1">
            <Button
              variant="outline"
              size="sm"
              aria-label={`${NOMBRE_PERIODO[periodo]} anterior`}
              onClick={() => setAncla(moverPeriodo(periodo, ancla, -1))}
            >
              <ChevronLeftIcon aria-hidden="true" />
            </Button>
            <Button variant="outline" size="sm" onClick={() => setAncla(hoyISO())}>
              Hoy
            </Button>
            <Button
              variant="outline"
              size="sm"
              aria-label={`${NOMBRE_PERIODO[periodo]} siguiente`}
              onClick={() => setAncla(moverPeriodo(periodo, ancla, 1))}
            >
              <ChevronRightIcon aria-hidden="true" />
            </Button>
          </div>
        </div>
      </div>

      {consulta.isError ? (
        <Error>{mensajeDeError(consulta.error)}</Error>
      ) : !reporte ? (
        <div className="grid gap-3" aria-busy="true">
          <Skeleton className="h-20 w-full" />
          <Skeleton className="h-96 w-full" />
        </div>
      ) : (
        <div
          className={cn('flex flex-col gap-5', consulta.isPlaceholderData && 'opacity-60')}
          aria-busy={consulta.isPlaceholderData}
        >
          <Cifras totales={reporte.totales} />
          <Tabs defaultValue="personal" className="min-w-0 gap-4">
            <div className="overflow-x-auto overflow-y-hidden">
              <TabsList>
                <TabsTrigger value="personal">Personal</TabsTrigger>
                <TabsTrigger value="actividades">Horas por actividad</TabsTrigger>
                <TabsTrigger value="usuarios">Usuarios del sistema</TabsTrigger>
              </TabsList>
            </div>
            <TabsContent value="personal">
              <Personal reporte={reporte} />
            </TabsContent>
            <TabsContent value="actividades">
              <Actividades actividades={reporte.actividades} />
            </TabsContent>
            <TabsContent value="usuarios">
              <Usuarios usuarios={reporte.usuarios} />
            </TabsContent>
          </Tabs>
        </div>
      )}
    </>
  );
}

function Error({ children }: { children: ReactNode }) {
  return (
    <div role="alert" className="mb-4 rounded-md bg-error-fondo px-4 py-3 text-sm text-error">
      {children}
    </div>
  );
}

function Vacio({ children }: { children: ReactNode }) {
  return (
    <p className="sombra-tarjeta rounded-lg border bg-card px-4 py-10 text-center text-sm text-muted-foreground">
      {children}
    </p>
  );
}

function Cifras({ totales }: { totales: ReportePersonal['totales'] }) {
  const cifras = [
    ['Con servicios', `${totales.conServicio} de ${totales.personas}`, ''],
    [
      'Con poca asignación',
      String(totales.pocaAsignacion),
      totales.pocaAsignacion > 0 ? 'text-advertencia' : '',
    ],
    [
      'Sin asignación',
      String(totales.sinAsignacion),
      totales.sinAsignacion > 0 ? 'text-error' : '',
    ],
    ['Horas-hombre ejecutadas', horas(totales.horasEjecutadas), ''],
    ['Horas-hombre programadas', horas(totales.horasProgramadas), ''],
  ] as const;
  return (
    <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sombra-tarjeta rounded-lg border bg-card p-4 sm:grid-cols-3 lg:grid-cols-5">
      {cifras.map(([titulo, valor, color]) => (
        <div key={titulo} className="flex flex-col gap-0.5">
          <dt className="text-xs text-muted-foreground">{titulo}</dt>
          <dd className={cn('cifras text-xl font-semibold', color)}>{valor}</dd>
        </div>
      ))}
    </dl>
  );
}

const REJILLA =
  'grid grid-cols-2 gap-x-4 gap-y-2 md:grid-cols-[minmax(12rem,2fr)_minmax(6rem,1fr)_minmax(6rem,1fr)_minmax(8rem,1fr)_minmax(12rem,1.5fr)]';

function Personal({ reporte }: { reporte: ReportePersonal }) {
  const [mostrar, setMostrar] = useState<keyof typeof MOSTRAR>('todos');
  const [orden, setOrden] = useState<keyof typeof ORDENAR>('ocupacion');
  const { periodo, personas } = reporte;
  const lista = useMemo(() => {
    const elegidas = personas.filter((p) =>
      mostrar === 'todos'
        ? true
        : mostrar === 'conServicio'
          ? p.dias.length > 0
          : p.resumen.nivel === 'POCA' || p.resumen.nivel === 'SIN_ASIGNACION',
    );
    // Llegan por nombre. Solo para ordenar: las cifras que se leen salen del texto decimal.
    if (orden === 'nombre') return elegidas;
    return [...elegidas].sort((a, b) =>
      orden === 'horas'
        ? Number(b.resumen.horasEjecutadas) - Number(a.resumen.horasEjecutadas)
        : Number(a.resumen.ocupacion ?? 0) - Number(b.resumen.ocupacion ?? 0),
    );
  }, [personas, mostrar, orden]);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        <Opciones etiqueta="Mostrar" opciones={MOSTRAR} valor={mostrar} onElegir={setMostrar} />
        <Opciones etiqueta="Ordenar" opciones={ORDENAR} valor={orden} onElegir={setOrden} />
      </div>
      {lista.length === 0 ? (
        <Vacio>
          {mostrar === 'faltos'
            ? 'Nadie está con poca asignación en este período.'
            : 'No hay personal para mostrar en este período.'}
        </Vacio>
      ) : (
        <div className="overflow-hidden sombra-tarjeta rounded-lg border bg-card">
          <div
            aria-hidden="true"
            className={cn(
              REJILLA,
              'hidden bg-tabla-cabecera py-2.5 pr-3 pl-9 text-[0.8125rem] font-semibold text-tabla-cabecera-foreground md:grid',
            )}
          >
            <span>Persona</span>
            <span>Servicios</span>
            <span>Días</span>
            <span>Horas-hombre</span>
            <span>Ocupación</span>
          </div>
          <ul className="divide-y">
            {lista.map((persona) => (
              <FilaPersona key={persona.id} persona={persona} minima={periodo.ocupacionMinima} />
            ))}
          </ul>
        </div>
      )}
      <p className="max-w-[75ch] text-xs text-muted-foreground">
        Ocupación: horas ejecutadas más las programadas que faltan, entre los días laborables por{' '}
        {formatearCantidad(periodo.jornada)} h. Menos de{' '}
        {formatearCantidad(periodo.ocupacionMinima)} % es poca asignación.{' '}
        {periodo.corte < periodo.hasta
          ? `Se mide hasta el ${formatearFecha(periodo.corte)}, el domingo de esta semana. `
          : ''}
        Los dos valores se cambian en Parámetros.
      </p>
    </div>
  );
}

function Opciones<T extends string>({
  etiqueta,
  opciones,
  valor,
  onElegir,
}: {
  etiqueta: string;
  opciones: Record<T, string>;
  valor: T;
  onElegir: (valor: T) => void;
}) {
  return (
    <Select value={valor} onValueChange={(nuevo) => onElegir(nuevo as T)}>
      <SelectTrigger className="w-56" aria-label={etiqueta}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {(Object.entries(opciones) as [T, string][]).map(([clave, texto]) => (
          <SelectItem key={clave} value={clave}>
            {texto}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** Fila que se abre con el detalle. En pantallas angostas cada dato lleva su nombre. */
function FilaDesplegable({ resumen, children }: { resumen: ReactNode; children: ReactNode }) {
  return (
    <li>
      <details className="group">
        <summary className="flex cursor-pointer list-none items-start gap-2 px-3 py-2.5 text-sm hover:bg-primary-50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset [&::-webkit-details-marker]:hidden">
          <ChevronRightIcon
            aria-hidden="true"
            className="mt-0.5 size-4 shrink-0 text-muted-foreground group-open:rotate-90"
          />
          <div className="min-w-0 flex-1">{resumen}</div>
        </summary>
        <div className="border-t bg-muted/30 px-3 py-3 md:pl-9">{children}</div>
      </details>
    </li>
  );
}

function Dato({ etiqueta, children }: { etiqueta: string; children: ReactNode }) {
  return (
    <div className="cifras min-w-0">
      <span className="block text-xs text-muted-foreground md:sr-only">{etiqueta}</span>
      {children}
    </div>
  );
}

function FilaPersona({ persona, minima }: { persona: PersonaReporte; minima: string }) {
  const { resumen, dias } = persona;
  return (
    <FilaDesplegable
      resumen={
        <div className={REJILLA}>
          <div className="col-span-2 min-w-0 md:col-span-1">
            <span className="block font-medium">{persona.nombre}</span>
            <span className="block text-xs text-muted-foreground">
              {[persona.cargo, persona.base.nombre, persona.activo ? null : 'Inactivo']
                .filter(Boolean)
                .join(' · ')}
            </span>
          </div>
          <Dato etiqueta="Servicios">
            {resumen.serviciosEjecutados} de {resumen.servicios}{' '}
            <span className="text-xs text-muted-foreground">hechos</span>
          </Dato>
          <Dato etiqueta="Días">
            {resumen.diasEjecutados} de {resumen.diasAsignados}{' '}
            <span className="text-xs text-muted-foreground">hechos</span>
          </Dato>
          <Dato etiqueta="Horas-hombre">
            {horas(resumen.horasEjecutadas)}{' '}
            <span className="block text-xs text-muted-foreground">
              de {horas(resumen.horasProgramadas)} programadas
            </span>
          </Dato>
          <Dato etiqueta="Ocupación">
            <Ocupacion resumen={resumen} minima={minima} />
          </Dato>
        </div>
      }
    >
      {dias.length === 0 ? (
        <p className="text-sm text-muted-foreground">No tuvo servicios en este período.</p>
      ) : (
        <ul className="flex flex-col divide-y">
          {dias.map((dia) => (
            <FilaDia key={dia.diaId} dia={dia} />
          ))}
        </ul>
      )}
    </FilaDesplegable>
  );
}

const COLOR_NIVEL: Record<NivelOcupacion, string> = {
  SIN_ASIGNACION: 'text-error',
  POCA: 'text-advertencia',
  NORMAL: 'text-muted-foreground',
  EXCEDIDA: 'text-info',
};

function Ocupacion({ resumen, minima }: { resumen: ResumenPersona; minima: string }) {
  if (resumen.ocupacion === null || resumen.nivel === null) {
    return <span className="text-xs text-muted-foreground">Sin días laborables</span>;
  }
  // Solo para dibujar: la cifra que se lee sale del texto decimal.
  const ancho = Math.min(100, Number(resumen.ocupacion));
  return (
    <div className="flex flex-col gap-1">
      <span className="flex flex-wrap items-baseline gap-x-2">
        {formatearCantidad(resumen.ocupacion)} %
        {resumen.nivel === 'NORMAL' ? null : (
          <span className={cn('text-xs font-medium', COLOR_NIVEL[resumen.nivel])}>
            {NOMBRE_NIVEL_OCUPACION[resumen.nivel]}
          </span>
        )}
      </span>
      <span
        aria-hidden="true"
        className="relative block h-1.5 max-w-40 overflow-hidden rounded-full bg-primary/10"
      >
        <span
          className="absolute inset-y-0 left-0 bg-primary"
          style={{ inlineSize: `${ancho}%` }}
        />
        <span
          className="absolute inset-y-0 w-px bg-foreground"
          style={{ insetInlineStart: `${Math.min(100, Number(minima))}%` }}
        />
      </span>
    </div>
  );
}

function FilaDia({ dia }: { dia: DiaDePersona }) {
  return (
    <li className="grid gap-x-4 gap-y-1 py-2 text-sm first:pt-0 last:pb-0 sm:grid-cols-[9rem_minmax(0,1fr)_auto]">
      <p className="cifras">
        <span className="font-medium first-letter:uppercase">
          {fmtDiaCorto.format(enUTC(dia.fecha))}
        </span>
        <span className="block text-xs text-muted-foreground">{dia.horario ?? 'Sin hora'}</span>
      </p>
      <div className="min-w-0">
        <Link
          to="/servicios/$servicioId"
          params={{ servicioId: String(dia.servicioId) }}
          className="font-medium text-primary underline-offset-4 hover:underline"
        >
          {dia.instalacion} · {dia.cliente}
        </Link>
        <p className="text-muted-foreground">
          {[dia.actividad, dia.distrito, dia.base, dia.esLider ? 'Líder' : null]
            .filter(Boolean)
            .join(' · ')}
        </p>
        {dia.realizado ? <p>{dia.realizado}</p> : null}
      </div>
      <p className="cifras sm:text-right">
        <span className={dia.estado === 'EJECUTADO' ? 'font-medium text-exito' : ''}>
          {NOMBRE_ESTADO_DIA[dia.estado]}
        </span>
        <span className="text-muted-foreground sm:block">
          <span className="sm:hidden"> · </span>
          {dia.estado === 'EJECUTADO'
            ? horas(dia.horas)
            : dia.horasEstimadas === null
              ? 'Sin horas'
              : `${horas(dia.horasEstimadas)} programadas`}
        </span>
      </p>
    </li>
  );
}

function Actividades({ actividades }: { actividades: HorasPorActividad[] }) {
  const tituloId = useId();
  if (actividades.length === 0) return <Vacio>No hay servicios en este período.</Vacio>;
  const celda = 'cifras border-b px-3 py-2 text-right whitespace-nowrap';
  const cabecera = 'px-3 py-2 text-right text-xs font-semibold whitespace-nowrap';
  return (
    <div
      tabIndex={0}
      role="region"
      aria-labelledby={tituloId}
      className="overflow-x-auto sombra-tarjeta rounded-lg border bg-card focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
    >
      <table className="w-full border-separate border-spacing-0 text-sm [&_tbody_tr:last-child>*]:border-b-0">
        <caption id={tituloId} className="sr-only">
          Horas-hombre por actividad: suma las horas de cada persona.
        </caption>
        <thead>
          <tr>
            <th scope="col" className={cn(cabecera, 'sticky left-0 bg-tabla-cabecera text-left')}>
              Actividad
            </th>
            <th scope="col" className={cabecera}>
              Horas-hombre ejecutadas
            </th>
            <th scope="col" className={cabecera}>
              Programadas
            </th>
            <th scope="col" className={cabecera}>
              Personas
            </th>
            <th scope="col" className={cabecera}>
              Servicios
            </th>
          </tr>
        </thead>
        <tbody>
          {actividades.map((fila) => (
            <tr key={fila.actividad}>
              <th
                scope="row"
                className="sticky left-0 min-w-44 border-b bg-card px-3 py-2 text-left font-medium"
              >
                {fila.actividad}
              </th>
              <td className={celda}>{horas(fila.horasEjecutadas)}</td>
              <td className={celda}>{horas(fila.horasProgramadas)}</td>
              <td className={celda}>{fila.personas}</td>
              <td className={celda}>{fila.servicios}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Lo que cada usuario registró en el sistema, según la bitácora. No mide horas. */
function Usuarios({ usuarios }: { usuarios: UsuarioReporte[] }) {
  if (usuarios.length === 0) return <Vacio>No hay usuarios de esta base.</Vacio>;
  return (
    <div className="flex flex-col gap-3">
      <ul className="divide-y overflow-hidden sombra-tarjeta rounded-lg border bg-card">
        {usuarios.map((usuario) => (
          <FilaDesplegable
            key={usuario.id}
            resumen={
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <span>
                  <span className="font-medium">{usuario.nombre}</span>{' '}
                  <span className="text-xs text-muted-foreground">{NOMBRE_ROL[usuario.rol]}</span>
                </span>
                <span className="cifras text-muted-foreground">
                  {usuario.total === 0
                    ? 'Sin registros'
                    : `${cuantos(usuario.total, 'registro', 'registros')} en ${cuantos(usuario.diasConRegistros, 'día', 'días')}`}
                </span>
              </div>
            }
          >
            {usuario.total === 0 ? (
              <p className="text-sm text-muted-foreground">
                No registró nada en el sistema en este período.
              </p>
            ) : (
              <>
                <ul className="grid gap-x-8 gap-y-1 text-sm sm:grid-cols-2">
                  {usuario.acciones.map((accion) => (
                    <li key={accion.nombre} className="flex justify-between gap-4">
                      <span className="min-w-0">{accion.nombre}</span>
                      <span className="cifras font-medium">{accion.veces}</span>
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-xs text-muted-foreground">
                  Último registro: {formatearFechaHora(usuario.ultimo)}
                </p>
              </>
            )}
          </FilaDesplegable>
        ))}
      </ul>
      <p className="max-w-[75ch] text-xs text-muted-foreground">
        Cuenta lo que cada usuario registró en el sistema, según la bitácora. No mide horas de
        trabajo.
      </p>
    </div>
  );
}
