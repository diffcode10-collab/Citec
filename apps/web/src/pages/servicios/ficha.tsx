import { Link } from '@tanstack/react-router';
import {
  BanIcon,
  CalendarClockIcon,
  CalendarPlusIcon,
  CalendarXIcon,
  CircleAlertIcon,
  FileSpreadsheetIcon,
  PencilIcon,
  ShuffleIcon,
  XCircleIcon,
} from 'lucide-react';
import { TEXTO_SIN_FECHA_LIMITE } from '@citec/shared';
import { useId, useState, type ReactNode } from 'react';
import { EstadoBadge, SinFechaLimiteBadge, VencidoBadge } from '@/components/estado-badge';
import { PageHeader } from '@/components/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ApiError, mensajeDeError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useCuadrillas } from '@/lib/datos';
import { formatearFecha, formatearFechaHora } from '@/lib/formato';
import { puedeOperar } from '@/lib/permisos';
import { DialogosAccion, type AccionPendiente, type AccionTipo } from './acciones-servicio';
import { PestanaEjecucion } from './detalle/ejecucion';
import { PestanaValorizacion } from './detalle/valorizacion';
import { DialogoServicio } from './formulario-servicio';
import {
  diasHastaLimite,
  esActionable,
  ETIQUETA_ESTADO,
  ETIQUETA_HISTORIAL,
  ETIQUETA_HOMOLOGACION,
  porcentajeLegible,
  puedeDesprogramar,
  puedeProgramar,
  useServicio,
  type HistorialEntrada,
  type ServicioDetalle,
  type ServicioRef,
} from './servicio-comun';

export type PestanaFicha = 'resumen' | 'ejecucion' | 'valorizacion';

export const PESTANAS_FICHA: readonly PestanaFicha[] = ['resumen', 'ejecucion', 'valorizacion'];

// ───────────── Piezas ─────────────

function Dato({
  etiqueta,
  children,
  ancho = false,
}: {
  etiqueta: string;
  children: ReactNode;
  ancho?: boolean;
}) {
  const vacio = children === null || children === undefined || children === '';
  return (
    <div className={ancho ? 'col-span-full min-w-0' : 'min-w-0'}>
      <dt className="text-xs text-muted-foreground">{etiqueta}</dt>
      <dd className="mt-0.5 text-sm break-words whitespace-pre-line">
        {vacio ? <span className="text-muted-foreground">—</span> : children}
      </dd>
    </div>
  );
}

function Bloque({ titulo, children }: { titulo: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="border-t pt-4 first:border-t-0">
      <h2 id={id} className="mb-3 text-sm font-semibold">
        {titulo}
      </h2>
      <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3">{children}</dl>
    </section>
  );
}

/**
 * Alerta de fecha límite: vencido, vence hoy o pronto. Solo en servicios abiertos. Sin fecha
 * límite muestra la marca para que el analista la complete (REQ-054).
 */
function AlertaLimite({ servicio }: { servicio: ServicioDetalle }) {
  if (!esActionable(servicio)) return null;
  if (!servicio.fechaLimite) return <SinFechaLimiteBadge />;
  const dias = diasHastaLimite(servicio.fechaLimite);
  if (Number.isNaN(dias)) return null;
  if (dias < 0) return <VencidoBadge dias={Math.abs(dias)} />;
  if (dias > 7) return null;
  return (
    <span className="inline-flex items-center gap-1 rounded-sm bg-advertencia-fondo px-1.5 py-0.5 text-xs font-medium text-advertencia">
      <CircleAlertIcon aria-hidden="true" className="size-3" />
      {dias === 0 ? 'Vence hoy' : `Vence en ${dias} ${dias === 1 ? 'día' : 'días'}`}
    </span>
  );
}

/** Con 2 reprogramaciones se escala al supervisor de Solgas; con 3, a gerencia. */
function textoEscalamiento(reprogramaciones: number): string | null {
  if (reprogramaciones >= 3) return 'Escalar a gerencia';
  if (reprogramaciones === 2) return 'Escalar al supervisor de Solgas';
  return null;
}

// ───────────── Historial ─────────────

type Cambio = { campo: string; antes: string | null; despues: string | null };

function leerObjeto(valor: unknown): Record<string, unknown> {
  return valor && typeof valor === 'object' && !Array.isArray(valor)
    ? (valor as Record<string, unknown>)
    : {};
}

/** Traduce `antes` / `despues` del historial a filas legibles. La fecha anterior se conserva. */
function cambiosDe(entrada: HistorialEntrada, cuadrilla: (id: number) => string): Cambio[] {
  const antes = leerObjeto(entrada.antes);
  const despues = leerObjeto(entrada.despues);
  const cambios: Cambio[] = [];
  const texto = (clave: string, valor: unknown): string | null => {
    if (valor === null || valor === undefined || valor === '') {
      // Una fecha límite completada después (REQ-054) se lee «Sin fecha límite → dd/mm/aaaa».
      return clave === 'fechaLimite' ? TEXTO_SIN_FECHA_LIMITE : null;
    }
    if (clave === 'fechaProgramada' || clave === 'fechaLimite')
      return formatearFecha(String(valor));
    if (typeof valor === 'boolean') return valor ? 'Sí' : 'No';
    if (clave === 'cuadrillaId') return typeof valor === 'number' ? cuadrilla(valor) : null;
    if (clave === 'estado')
      return ETIQUETA_ESTADO[valor as keyof typeof ETIQUETA_ESTADO] ?? String(valor);
    return String(valor);
  };
  const campos: [string, string][] = [
    ['fechaProgramada', 'Fecha programada'],
    ['cuadrillaId', 'Cuadrilla'],
    ['estado', 'Estado'],
    ['codigoActa', 'Código de acta'],
    ['fechaLimite', 'Fecha límite'],
    ['ingenieroSolgas', 'Ingeniero del cliente'],
    ['indicaciones', 'Indicaciones'],
    ['observaciones', 'Observaciones'],
    ['requiereHomologacion', 'Requiere homologación'],
    ['estadoHomologacion', 'Estado de homologación'],
  ];
  for (const [clave, etiqueta] of campos) {
    if (!(clave in antes) && !(clave in despues)) continue;
    const a = texto(clave, antes[clave]);
    const d = texto(clave, despues[clave]);
    if (clave in antes && a === d) continue;
    cambios.push({ campo: etiqueta, antes: clave in antes ? a : null, despues: d });
  }
  return cambios;
}

function Historial({ servicio }: { servicio: ServicioDetalle }) {
  const cuadrillas = useCuadrillas(servicio.baseId, false);
  const codigoCuadrilla = (id: number) =>
    cuadrillas.data?.find((c) => c.id === id)?.codigo ?? `Cuadrilla ${id}`;

  return (
    <section aria-labelledby="titulo-historial">
      <h2 id="titulo-historial" className="mb-3 text-sm font-semibold">
        Historial
      </h2>
      {servicio.historial.length === 0 ? (
        <p className="text-sm text-muted-foreground">Sin movimientos todavía.</p>
      ) : (
        <ol className="relative flex flex-col gap-4 before:absolute before:top-1.5 before:bottom-1.5 before:left-[3px] before:w-px before:bg-border">
          {servicio.historial.map((entrada) => {
            const cambios = cambiosDe(entrada, codigoCuadrilla);
            return (
              <li key={entrada.id} className="relative pl-5">
                <span
                  aria-hidden="true"
                  className="absolute top-1.5 left-0 size-[7px] rounded-full bg-muted-foreground"
                />
                <p className="flex flex-wrap items-baseline gap-x-2 text-sm font-medium">
                  {ETIQUETA_HISTORIAL[entrada.tipo] ?? entrada.tipo}
                  <time
                    dateTime={entrada.fecha}
                    className="cifras text-xs font-normal text-muted-foreground"
                  >
                    {formatearFechaHora(entrada.fecha)}
                  </time>
                </p>
                <p className="text-xs text-muted-foreground">
                  {entrada.usuario?.nombre ?? 'Sistema'}
                </p>
                {entrada.motivo ? (
                  <p className="mt-1 text-sm">
                    <span className="text-muted-foreground">Motivo: </span>
                    {entrada.motivo.nombre}
                  </p>
                ) : null}
                {cambios.map((cambio) => (
                  <p key={cambio.campo} className="mt-0.5 text-sm">
                    <span className="text-muted-foreground">{cambio.campo}: </span>
                    {cambio.antes !== null ? (
                      <>
                        <span className="cifras">{cambio.antes}</span>
                        <span aria-label="pasa a"> → </span>
                      </>
                    ) : null}
                    <span className="cifras">{cambio.despues ?? 'sin dato'}</span>
                  </p>
                ))}
                {entrada.comentario ? (
                  <p className="mt-1 text-sm whitespace-pre-line">
                    {entrada.tipo === 'ANULACION' && !entrada.motivo ? (
                      <span className="text-muted-foreground">Motivo: </span>
                    ) : null}
                    {entrada.comentario}
                  </p>
                ) : null}
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

// ───────────── Resumen ─────────────

function Resumen({ servicio }: { servicio: ServicioDetalle }) {
  const escalar = textoEscalamiento(servicio.reprogramaciones);
  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(16rem,22rem)]">
      <div className="flex flex-col gap-4">
        <Bloque titulo="Instalación">
          <Dato etiqueta="N.° de instalación">
            <span className="cifras">{servicio.instalacion.numero}</span>
          </Dato>
          <Dato etiqueta="Razón social">{servicio.instalacion.razonSocial}</Dato>
          <Dato etiqueta="Base">{servicio.base.nombre}</Dato>
          <Dato etiqueta="Tanque">
            {servicio.tanque ? (
              <span className="cifras">
                {servicio.tanque.serie} · {servicio.tanque.capacidadGal} gal
              </span>
            ) : null}
          </Dato>
        </Bloque>

        <Bloque titulo="Actividad">
          <Dato etiqueta="Actividad principal">
            {servicio.actividad.codigo} · {servicio.actividad.nombre}
          </Dato>
          <Dato etiqueta="Código de servicio">
            {servicio.codigoServicio
              ? `${servicio.codigoServicio.codigo} · ${servicio.codigoServicio.nombre}`
              : null}
          </Dato>
          <Dato etiqueta="Activo del acta">
            {servicio.activoActa
              ? `${servicio.activoActa.codigo} · ${servicio.activoActa.nombre}`
              : null}
          </Dato>
          <Dato etiqueta="Código de acta" ancho>
            <span className="cifras">{servicio.codigoActa}</span>
          </Dato>
        </Bloque>

        <Bloque titulo="Fechas">
          <Dato etiqueta="Asignación">
            <span className="cifras">{formatearFecha(servicio.fechaAsignacion)}</span>
          </Dato>
          <Dato etiqueta="Fecha límite">
            {servicio.fechaLimite ? (
              <span className="cifras">{formatearFecha(servicio.fechaLimite)}</span>
            ) : (
              <SinFechaLimiteBadge />
            )}
          </Dato>
          <Dato etiqueta="Registrado">
            <span className="cifras">{formatearFechaHora(servicio.creadoEn)}</span>
          </Dato>
        </Bloque>

        <Bloque titulo="Programación">
          <Dato etiqueta="Cuadrilla">
            {servicio.cuadrilla
              ? `${servicio.cuadrilla.codigo}${servicio.cuadrilla.nombre ? ` · ${servicio.cuadrilla.nombre}` : ''}`
              : servicio.fechaProgramada
                ? 'Por asignar'
                : null}
          </Dato>
          <Dato etiqueta="Día">
            {servicio.fechaProgramada ? (
              <span className="cifras">{formatearFecha(servicio.fechaProgramada)}</span>
            ) : null}
          </Dato>
          <Dato etiqueta="Hora">
            {servicio.horaProgramada ? (
              <span className="cifras">{servicio.horaProgramada}</span>
            ) : null}
            {servicio.coordinadoConCliente ? (
              <span className="block text-xs text-muted-foreground">Coordinado con el cliente</span>
            ) : null}
          </Dato>
          <Dato etiqueta="Duración y prioridad">
            {servicio.duracionHoras || servicio.prioridad ? (
              <span className="cifras">
                {[
                  servicio.duracionHoras ? `${porcentajeLegible(servicio.duracionHoras)} h` : null,
                  servicio.prioridad ? `Prioridad ${servicio.prioridad}` : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            ) : null}
          </Dato>
          <Dato etiqueta="Condición horaria">
            {servicio.condicionHoraria
              ? `${servicio.condicionHoraria.nombre} · +${porcentajeLegible(servicio.condicionHoraria.recargoPorcentaje)} %`
              : null}
          </Dato>
          <Dato etiqueta="Reprogramaciones">
            <span className="cifras">{servicio.reprogramaciones}</span>
            {escalar ? (
              <span className="ml-2 text-xs font-medium text-advertencia">{escalar}</span>
            ) : null}
          </Dato>
        </Bloque>

        <Bloque titulo="Cliente y homologación">
          <Dato etiqueta="Ingeniero de Solgas">{servicio.ingenieroSolgas}</Dato>
          <Dato etiqueta="Homologación">
            {servicio.requiereHomologacion
              ? `Requerida · ${servicio.estadoHomologacion ? ETIQUETA_HOMOLOGACION[servicio.estadoHomologacion] : 'Pendiente'}`
              : 'No requiere'}
          </Dato>
          <Dato etiqueta="Indicaciones" ancho>
            {servicio.indicaciones}
          </Dato>
          <Dato etiqueta="Observaciones" ancho>
            {servicio.observaciones}
          </Dato>
        </Bloque>
      </div>

      <Historial servicio={servicio} />
    </div>
  );
}

// ───────────── Acciones ─────────────

function BarraAcciones({
  servicio,
  onEditar,
  onAccion,
}: {
  servicio: ServicioDetalle;
  onEditar: () => void;
  onAccion: (tipo: AccionTipo) => void;
}) {
  const anulado = servicio.anuladoEn !== null;
  const abierto = esActionable(servicio);
  const motivoCerrado = anulado
    ? 'El servicio está anulado'
    : `No se puede cambiar un servicio ${ETIQUETA_ESTADO[servicio.estado].toLowerCase()}`;

  return (
    <div role="toolbar" aria-label="Acciones del servicio" className="flex flex-wrap gap-2">
      <Button variant="outline" size="sm" disabled={anulado} onClick={onEditar}>
        <PencilIcon aria-hidden="true" />
        Editar
      </Button>
      {anulado ? (
        <Button variant="outline" size="sm" disabled>
          <FileSpreadsheetIcon aria-hidden="true" />
          Prevalorización
        </Button>
      ) : (
        <Button variant="outline" size="sm" asChild>
          <Link
            to="/servicios/$servicioId/prevalorizacion"
            params={{ servicioId: String(servicio.id) }}
          >
            <FileSpreadsheetIcon aria-hidden="true" />
            Prevalorización
          </Link>
        </Button>
      )}
      {puedeProgramar(servicio) ? (
        <Button variant="outline" size="sm" onClick={() => onAccion('programar')}>
          <CalendarPlusIcon aria-hidden="true" />
          Programar
        </Button>
      ) : null}
      {puedeDesprogramar(servicio) ? (
        <Button variant="outline" size="sm" onClick={() => onAccion('desprogramar')}>
          <CalendarXIcon aria-hidden="true" />
          Quitar programación
        </Button>
      ) : null}
      <Button
        variant="outline"
        size="sm"
        disabled={!abierto}
        title={abierto ? undefined : motivoCerrado}
        onClick={() => onAccion('reprogramar')}
      >
        <CalendarClockIcon aria-hidden="true" />
        Reprogramar
      </Button>
      <Button
        variant="outline"
        size="sm"
        disabled={!abierto}
        title={abierto ? undefined : motivoCerrado}
        onClick={() => onAccion('reasignar')}
      >
        <ShuffleIcon aria-hidden="true" />
        Reasignar
      </Button>
      <Button
        variant="outline"
        size="sm"
        disabled={!abierto}
        title={abierto ? undefined : motivoCerrado}
        onClick={() => onAccion('cancelar')}
      >
        <XCircleIcon aria-hidden="true" />
        Cancelar
      </Button>
      <Button
        variant="outline"
        size="sm"
        className="text-destructive hover:text-destructive"
        disabled={anulado}
        onClick={() => onAccion('anular')}
      >
        <BanIcon aria-hidden="true" />
        Anular
      </Button>
    </div>
  );
}

// ───────────── Página ─────────────

export function PaginaFichaServicio({
  servicioId,
  pestana,
  onPestana,
}: {
  servicioId: number;
  pestana: PestanaFicha;
  onPestana: (pestana: PestanaFicha) => void;
}) {
  const { usuario } = useAuth();
  const operar = puedeOperar(usuario?.rol);
  const idValido = Number.isInteger(servicioId) && servicioId > 0;
  const consulta = useServicio(idValido ? servicioId : null);
  const servicio = consulta.data;

  const [editar, setEditar] = useState(false);
  const [accion, setAccion] = useState<AccionPendiente | null>(null);

  const volver = (
    <Link to="/servicios" className="underline underline-offset-2 hover:text-foreground">
      Bolsa de servicios
    </Link>
  );

  if (!idValido || consulta.isError) {
    const noExiste =
      !idValido || (consulta.error instanceof ApiError && consulta.error.statusCode === 404);
    return (
      <>
        <PageHeader titulo="Servicio" descripcion={volver} />
        <div role="alert" className="rounded-md bg-error-fondo px-4 py-3 text-sm text-error">
          {noExiste
            ? 'No se encontró el servicio. Puede que no exista o que sea de una base que no tienes asignada.'
            : mensajeDeError(consulta.error)}
        </div>
      </>
    );
  }

  if (!servicio) {
    return (
      <>
        <PageHeader titulo="Servicio" descripcion={volver} />
        <div className="flex flex-col gap-3" aria-busy="true">
          <Skeleton className="h-6 w-64" />
          <Skeleton className="h-48 w-full" />
        </div>
      </>
    );
  }

  const ref: ServicioRef = {
    id: servicio.id,
    baseId: servicio.baseId,
    codigoActa: servicio.codigoActa,
    cuadrillaId: servicio.cuadrillaId,
    fechaProgramada: servicio.fechaProgramada,
    horaProgramada: servicio.horaProgramada ?? null,
    duracionHoras: servicio.duracionHoras ?? null,
    prioridad: servicio.prioridad ?? null,
    coordinadoConCliente: servicio.coordinadoConCliente ?? false,
  };

  return (
    <>
      <PageHeader
        titulo={`Acta ${servicio.codigoActa}`}
        descripcion={
          <>
            {volver} · {servicio.actividad.nombre}
          </>
        }
        acciones={
          operar ? (
            <BarraAcciones
              servicio={servicio}
              onEditar={() => setEditar(true)}
              onAccion={(tipo) => setAccion({ tipo, servicio: ref })}
            />
          ) : null
        }
        className="mb-3"
      />

      <div className="mb-5 flex flex-wrap items-center gap-2">
        <EstadoBadge estado={servicio.estado} />
        <AlertaLimite servicio={servicio} />
        <Badge variant="outline">{servicio.base.nombre}</Badge>
        <span className="text-sm text-muted-foreground">
          {servicio.instalacion.numero} · {servicio.instalacion.razonSocial}
        </span>
      </div>

      {servicio.anuladoEn ? (
        <div role="status" className="mb-5 rounded-md bg-error-fondo px-4 py-3 text-sm text-error">
          <p className="font-medium">
            Servicio anulado el {formatearFechaHora(servicio.anuladoEn)}.
          </p>
          {servicio.motivoAnulacion ? <p>Motivo: {servicio.motivoAnulacion}</p> : null}
        </div>
      ) : null}

      <Tabs value={pestana} onValueChange={(valor) => onPestana(valor as PestanaFicha)}>
        <TabsList variant="line" className="mb-4 w-full justify-start border-b">
          <TabsTrigger value="resumen" className="flex-none">
            Resumen
          </TabsTrigger>
          <TabsTrigger value="ejecucion" className="flex-none">
            Ejecución
          </TabsTrigger>
          <TabsTrigger value="valorizacion" className="flex-none">
            Valorización
          </TabsTrigger>
        </TabsList>
        <TabsContent value="resumen">
          <Resumen servicio={servicio} />
        </TabsContent>
        <TabsContent value="ejecucion">
          <PestanaEjecucion servicioId={servicio.id} />
        </TabsContent>
        <TabsContent value="valorizacion">
          <PestanaValorizacion servicioId={servicio.id} />
        </TabsContent>
      </Tabs>

      {editar ? (
        <DialogoServicio modo="editar" servicio={servicio} onCerrar={() => setEditar(false)} />
      ) : null}
      <DialogosAccion accion={accion} onCerrar={() => setAccion(null)} />
    </>
  );
}
