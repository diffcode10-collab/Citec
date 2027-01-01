import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import {
  BanIcon,
  CalendarClockIcon,
  CalendarPlusIcon,
  CalendarXIcon,
  CircleAlertIcon,
  EllipsisIcon,
  FileDiffIcon,
  FileSpreadsheetIcon,
  LoaderCircleIcon,
  MapPinIcon,
  PencilIcon,
  RotateCcwIcon,
  ShuffleIcon,
  Trash2Icon,
  XCircleIcon,
} from 'lucide-react';
import {
  enlaceGoogleMaps,
  ETIQUETAS_CAMPO_IMPORTACION,
  homologacionLista,
  MENSAJE_HOMOLOGACION_PENDIENTE,
  TEXTO_ESCALAMIENTO,
  TEXTO_SIN_FECHA_LIMITE,
  textoTurno,
  type CampoImportacion,
} from '@citec/shared';
import { useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import {
  BaseSinConfirmarBadge,
  EstadoBadge,
  GruaBadge,
  RevisarImportacionBadge,
  SinFechaLimiteBadge,
  VencidoBadge,
} from '@/components/estado-badge';
import { Datos, Seccion } from '@/components/seccion';
import { AvisoUbicacion } from '@/components/aviso-ubicacion';
import { PageHeader } from '@/components/page-header';
import { PrioridadBadge } from '@/components/prioridad-badge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { api, ApiError, mensajeDeError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useBases, useCuadrillas } from '@/lib/datos';
import { formatearFecha, formatearFechaHora } from '@/lib/formato';
import {
  puedeContratarGrua,
  puedeEliminar,
  puedeOperar,
  puedeVerMontos,
  ROLES_HOMOLOGACION,
} from '@/lib/permisos';
import { HomologacionListaBadge } from '@/components/homologacion-badge';
import { DialogosAccion, type AccionPendiente, type AccionTipo } from './acciones-servicio';
import { ContactoConCliente } from './contacto-cliente';
import { DiasDeTrabajo } from './dias-servicio';
import { PestanaEjecucion } from './detalle/ejecucion';
import { PestanaValorizacion } from './detalle/valorizacion';
import { DialogoServicio } from './formulario-servicio';
import { GruaDelServicioSeccion } from './grua';
import {
  bloqueadoPorHomologacion,
  diasHastaLimite,
  esActionable,
  ETIQUETA_ESTADO,
  ETIQUETA_HISTORIAL,
  ETIQUETA_HOMOLOGACION,
  HomologacionCelda,
  porcentajeLegible,
  puedeDesprogramar,
  puedeProgramar,
  useServicio,
  Dato,
  type HistorialEntrada,
  type ServicioDetalle,
  type ServicioRef,
} from './servicio-comun';

export type PestanaFicha = 'resumen' | 'ejecucion' | 'valorizacion';

export const PESTANAS_FICHA: readonly PestanaFicha[] = ['resumen', 'ejecucion', 'valorizacion'];

// ───────────── Piezas ─────────────

/** REQ-131: la ubicación registrada en la instalación o, si le falta, la de Solgas. */
function Ubicacion({
  instalacion: { latitud, longitud, solgas },
}: {
  instalacion: ServicioDetalle['instalacion'];
}) {
  return (
    <Dato etiqueta="Latitud y longitud" className={latitud && longitud ? 'col-span-2' : undefined}>
      {latitud && longitud ? (
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="cifras">
            {Number(latitud)}, {Number(longitud)}
          </span>
          <a
            href={enlaceGoogleMaps(Number(latitud), Number(longitud))}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-primary underline-offset-2 hover:underline focus-visible:underline"
          >
            <MapPinIcon aria-hidden="true" className="size-4 shrink-0" />
            Ver en Google Maps
            <span className="sr-only"> (se abre en otra pestaña)</span>
          </a>
          <AvisoUbicacion registrada={{ latitud, longitud }} solgas={solgas} />
        </span>
      ) : null}
    </Dato>
  );
}

/**
 * REQ-073: datos de referencia de Solgas de la instalación (base B2B), dentro del bloque
 * «Instalación». Sin datos cargados lo dice en una línea, sin campos vacíos.
 */
function DatosDeSolgas({ instalacion }: { instalacion: ServicioDetalle['instalacion'] }) {
  const { solgas } = instalacion;
  if (solgas === undefined) return null;
  if (solgas === null) {
    return (
      <>
        <Ubicacion instalacion={instalacion} />
        <Dato etiqueta="Datos de Solgas" className="col-span-2">
          <span className="text-muted-foreground">
            La base de Solgas no tiene datos de esta instalación.
          </span>
        </Dato>
      </>
    );
  }
  const zona = [
    solgas.distritoOsinergmin,
    solgas.provinciaOsinergmin,
    solgas.departamentoOsinergmin,
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <>
      <Dato etiqueta="Nombre de la instalación">{solgas.nombreInstalacion}</Dato>
      <Dato etiqueta="Canal">{solgas.canal}</Dato>
      <Dato etiqueta="Ficha según SAP">
        {solgas.fichaSap ? <span className="cifras">{solgas.fichaSap}</span> : null}
      </Dato>
      <Dato etiqueta="Serie del tanque en el SAP">
        {solgas.tanquesSap.length > 0 ? (
          <ul className="flex flex-col gap-0.5">
            {solgas.tanquesSap.map((tanque, indice) => (
              <li key={indice} className="cifras">
                {tanque.serie ?? 'Sin serie'}
                {tanque.capacidadGal ? ` · ${Number(tanque.capacidadGal)} gal` : ''}
              </li>
            ))}
          </ul>
        ) : null}
      </Dato>
      <Dato
        etiqueta="Dirección Osinergmin"
        className={solgas.direccionOsinergmin || zona ? 'col-span-2' : undefined}
      >
        {solgas.direccionOsinergmin || zona ? (
          <>
            {solgas.direccionOsinergmin}
            {zona ? <span className="block text-muted-foreground">{zona}</span> : null}
          </>
        ) : null}
      </Dato>
      <Ubicacion instalacion={instalacion} />
    </>
  );
}

function Bloque({
  titulo,
  columnas,
  children,
  pie,
}: {
  titulo: string;
  /** Otra rejilla, para datos más largos que una columna normal. */
  columnas?: string;
  children: ReactNode;
  /** Va debajo de los datos, en la misma sección. */
  pie?: ReactNode;
}) {
  return (
    <Seccion titulo={titulo}>
      <Datos className={columnas}>{children}</Datos>
      {pie}
    </Seccion>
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
    <span className="inline-flex items-center gap-1 rounded-sm bg-advertencia-fondo px-2 py-1 text-xs leading-none font-semibold text-advertencia">
      <CircleAlertIcon aria-hidden="true" className="size-3" />
      {dias === 0 ? 'Vence hoy' : `Vence en ${dias} ${dias === 1 ? 'día' : 'días'}`}
    </span>
  );
}

/**
 * Escalamiento por reprogramaciones (REQ-064). Lo calcula la API con los umbrales vigentes
 * (parámetros «Escalar al supervisor de Solgas desde» y «Escalar a Gerencia desde»).
 */
function textoEscalamiento(servicio: ServicioDetalle): string | null {
  return servicio.escalamiento ? TEXTO_ESCALAMIENTO[servicio.escalamiento] : null;
}

// ───────────── Historial ─────────────

type Cambio = { campo: string; antes: string | null; despues: string | null };

function leerObjeto(valor: unknown): Record<string, unknown> {
  return valor && typeof valor === 'object' && !Array.isArray(valor)
    ? (valor as Record<string, unknown>)
    : {};
}

type DiaMovido = { dia: number; fecha: string; horaInicio: string | null; horaFin: string | null };

/** REQ-161: de qué fecha a qué fecha pasó cada día; el horario, solo si también cambió. */
function diasMovidos(antes: DiaMovido[], despues: DiaMovido[]): Cambio[] {
  return antes.flatMap((previo, i) => {
    const nuevo = despues[i];
    if (!nuevo) return [];
    const conHorario =
      previo.horaInicio !== nuevo.horaInicio || previo.horaFin !== nuevo.horaFin
        ? (d: DiaMovido) =>
            d.horaInicio && d.horaFin
              ? ` ${textoTurno({ horaInicio: d.horaInicio, horaFin: d.horaFin })}`
              : ''
        : () => '';
    return {
      campo: `Día ${previo.dia}`,
      antes: formatearFecha(previo.fecha) + conHorario(previo),
      despues: formatearFecha(nuevo.fecha) + conHorario(nuevo),
    };
  });
}

/** Traduce `antes` / `despues` del historial a filas legibles. La fecha anterior se conserva. */
function cambiosDe(entrada: HistorialEntrada, cuadrilla: (id: number) => string): Cambio[] {
  // REQ-050: una actualización desde Solgas guarda la lista de cambios { campo, antes, despues }.
  if (Array.isArray(entrada.despues)) {
    const legible = (campo: string, valor: unknown) =>
      valor === null || valor === undefined
        ? null
        : campo === 'fechaAsignacion' || campo === 'fechaLimite'
          ? formatearFecha(String(valor))
          : String(valor);
    return (entrada.despues as { campo: string; antes: unknown; despues: unknown }[]).map(
      (cambio) => ({
        campo: ETIQUETAS_CAMPO_IMPORTACION[cambio.campo as CampoImportacion] ?? cambio.campo,
        antes: legible(cambio.campo, cambio.antes) ?? 'sin dato',
        despues: legible(cambio.campo, cambio.despues),
      }),
    );
  }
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
    if (clave === 'estadoHomologacion')
      return ETIQUETA_HOMOLOGACION[valor as keyof typeof ETIQUETA_HOMOLOGACION] ?? String(valor);
    return String(valor);
  };
  const porDia = Array.isArray(antes.dias) && Array.isArray(despues.dias);
  if (porDia) cambios.push(...diasMovidos(antes.dias as DiaMovido[], despues.dias as DiaMovido[]));
  const campos: [string, string][] = [
    // Con varios días movidos, la fecha programada repite la del primero.
    ...(porDia ? [] : ([['fechaProgramada', 'Fecha programada']] as [string, string][])),
    ['cuadrillaId', 'Cuadrilla'],
    ['estado', 'Estado'],
    ['codigoActa', 'Código de acta'],
    ['fechaLimite', 'Fecha límite'],
    ['ingenieroSolgas', 'Ingeniero del cliente'],
    ['indicaciones', 'Indicaciones'],
    ['observaciones', 'Observaciones'],
    ['requiereHomologacion', 'Requiere homologación'],
    ['estadoHomologacion', 'Estado de homologación'],
    ['base', 'Base'],
    ['baseConfirmada', 'Base confirmada'],
    ['revisarImportacion', 'Por revisar (importación)'],
    ['coordinadoConCliente', 'Coordinado con el cliente'],
  ];
  for (const [clave, etiqueta] of campos) {
    if (!(clave in antes) && !(clave in despues)) continue;
    const a = texto(clave, antes[clave]);
    const d = texto(clave, despues[clave]);
    if (clave in antes && a === d) continue;
    cambios.push({ campo: etiqueta, antes: clave in antes ? a : null, despues: d });
  }
  // Guardados como «AAAA-MM-DDTHH:mm» de Lima; la hora, solo si cambió. Al programar son parte del
  // plan, no un cambio.
  for (const [clave, campo] of [
    ['inicioTentativo', 'Inicio tentativo'],
    ['finTentativo', 'Fin tentativo'],
  ] as const) {
    const a = antes[clave];
    const d = despues[clave];
    if (typeof a !== 'string' || typeof d !== 'string' || a === d) continue;
    const conHora = a.slice(11) !== d.slice(11);
    const legible = (valor: string) =>
      formatearFecha(valor.slice(0, 10)) + (conHora ? ` ${valor.slice(11)}` : '');
    cambios.push({ campo, antes: legible(a), despues: legible(d) });
  }
  return cambios;
}

function Historial({ servicio }: { servicio: ServicioDetalle }) {
  const cuadrillas = useCuadrillas(servicio.baseId, false);
  const codigoCuadrilla = (id: number) =>
    cuadrillas.data?.find((c) => c.id === id)?.codigo ?? `Cuadrilla ${id}`;

  return (
    <Seccion titulo="Historial" className="self-start">
      {servicio.historial.length === 0 ? (
        <p className="text-sm text-muted-foreground">Sin movimientos todavía.</p>
      ) : (
        <ol className="relative flex flex-col gap-4 before:absolute before:top-1.5 before:bottom-1.5 before:left-[3px] before:w-px before:bg-border">
          {servicio.historial.map((entrada) => {
            const cambios = cambiosDe(entrada, codigoCuadrilla);
            const accionTomada = leerObjeto(entrada.despues).accionTomada;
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
                {typeof accionTomada === 'string' && accionTomada ? (
                  <p className="mt-0.5 text-sm">
                    <span className="text-muted-foreground">Acción tomada: </span>
                    {accionTomada}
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
    </Seccion>
  );
}

// ───────────── Resumen ─────────────

function Resumen({
  servicio,
  verHomologacion,
  verMontos,
  operar,
  contratar,
}: {
  servicio: ServicioDetalle;
  /** El rol puede abrir el módulo de Homologación (REQ-056). */
  verHomologacion: boolean;
  /** El SOMA no ve cotizaciones. */
  verMontos: boolean;
  /** El rol puede cambiar la programación (días de trabajo, REQ-057). */
  operar: boolean;
  /** El rol marca la grúa como contratada (REQ-147). */
  contratar: boolean;
}) {
  const escalar = textoEscalamiento(servicio);
  // Por qué no se pueden cambiar los días: servicio cerrado o anulado, u homologación pendiente.
  const bloqueoDias = !esActionable(servicio)
    ? servicio.anuladoEn
      ? 'El servicio está anulado'
      : `No se puede cambiar un servicio ${ETIQUETA_ESTADO[servicio.estado].toLowerCase()}`
    : bloqueadoPorHomologacion(servicio)
      ? MENSAJE_HOMOLOGACION_PENDIENTE
      : null;
  return (
    <div className="@container">
      {/* El historial va al costado solo si al lado entra completa la tabla de los días. */}
      <div className="grid grid-cols-1 gap-4 @5xl:grid-cols-[minmax(0,1fr)_18rem] @7xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="flex min-w-0 flex-col gap-4">
          <Bloque
            titulo="Instalación"
            pie={<ContactoConCliente servicio={servicio} operar={operar} />}
          >
            <Dato etiqueta="N.° de instalación">
              <Link
                to="/instalaciones/$instalacionId"
                params={{ instalacionId: String(servicio.instalacion.id) }}
                className="cifras font-medium text-primary underline-offset-2 hover:underline"
              >
                {servicio.instalacion.numero}
              </Link>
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
            <DatosDeSolgas instalacion={servicio.instalacion} />
          </Bloque>

          <Bloque titulo="Actividad" columnas="@lg:grid-cols-2 @2xl:grid-cols-2 @5xl:grid-cols-4">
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
            <Dato etiqueta="Código de acta" className="col-span-full @lg:col-span-1">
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
                : servicio.cuadrillaArmada
                  ? 'Cuadrilla armada (el personal de cada día)'
                  : servicio.fechaProgramada
                    ? 'Por asignar'
                    : null}
            </Dato>
            <Dato etiqueta="Próximo día">
              {servicio.fechaProgramada ? (
                <span className="cifras">{formatearFecha(servicio.fechaProgramada)}</span>
              ) : null}
            </Dato>
            <Dato etiqueta="Días y último día">
              {servicio.diasRequeridos ? (
                <span className="cifras">
                  {servicio.diasRequeridos} día(s)
                  {servicio.fechaFinProgramada
                    ? ` · hasta el ${formatearFecha(servicio.fechaFinProgramada)}`
                    : ''}
                </span>
              ) : null}
            </Dato>
            <Dato etiqueta="Hora">
              {servicio.horaProgramada ? (
                <span className="cifras">{servicio.horaProgramada}</span>
              ) : null}
              {servicio.coordinadoConCliente ? (
                <span className="block text-xs text-muted-foreground">
                  Coordinado con el cliente
                </span>
              ) : null}
            </Dato>
            <Dato etiqueta="Horas estimadas y prioridad">
              {servicio.duracionHoras || servicio.prioridad ? (
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  {servicio.duracionHoras ? (
                    <span className="cifras">{porcentajeLegible(servicio.duracionHoras)} h</span>
                  ) : null}
                  {servicio.prioridad ? <PrioridadBadge prioridad={servicio.prioridad} /> : null}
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

          <DiasDeTrabajo servicio={servicio} operar={operar} bloqueo={bloqueoDias} />

          {verMontos ? (
            <GruaDelServicioSeccion servicio={servicio} operar={operar} contratar={contratar} />
          ) : null}

          {servicio.lote ||
          servicio.servicioSolgas ||
          servicio.clasificacion ||
          servicio.alcance ? (
            <Bloque titulo="Datos de Solgas">
              <Dato etiqueta="Servicio de Solgas">{servicio.servicioSolgas?.nombre}</Dato>
              <Dato etiqueta="Clasificación">{servicio.clasificacion?.nombre}</Dato>
              <Dato etiqueta="Lote de importación">
                {servicio.lote ? <span className="cifras">{servicio.lote.codigo}</span> : null}
              </Dato>
              <Dato etiqueta="Alcance" ancho>
                {servicio.alcance?.nombre}
              </Dato>
            </Bloque>
          ) : null}

          <Bloque titulo="Cliente y homologación">
            <Dato etiqueta="Ingeniero de Solgas">{servicio.ingenieroSolgas}</Dato>
            <Dato etiqueta="Homologación">
              {servicio.requiereHomologacion ? (
                <span className="flex flex-wrap items-center gap-2">
                  <HomologacionCelda servicio={servicio} />
                  {verHomologacion ? (
                    <Link
                      to="/homologacion/$servicioId"
                      params={{ servicioId: String(servicio.id) }}
                      className="text-sm text-primary underline-offset-2 hover:underline focus-visible:underline"
                    >
                      Ver requisitos
                    </Link>
                  ) : null}
                </span>
              ) : (
                'No requiere'
              )}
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
    </div>
  );
}

// ───────────── Marcas de la importación de Solgas (REQ-050) ─────────────

function DialogoConfirmarBase({
  servicio,
  onCerrar,
}: {
  servicio: ServicioDetalle;
  onCerrar: () => void;
}) {
  const queryClient = useQueryClient();
  const bases = useBases();
  const [baseId, setBaseId] = useState(String(servicio.baseId));
  // La cuadrilla es de una base: con cuadrilla asignada solo se confirma la base actual.
  const puedeCambiar = servicio.cuadrillaId === null && !servicio.cuadrillaArmada;
  const mutacion = useMutation({
    mutationFn: () =>
      api.post(`/servicios/${servicio.id}/confirmar-base`, {
        baseId: Number(baseId) === servicio.baseId ? undefined : Number(baseId),
      }),
    onSuccess: async () => {
      toast.success('Base confirmada');
      await queryClient.invalidateQueries({ queryKey: ['servicio', servicio.id] });
      await queryClient.invalidateQueries({ queryKey: ['servicios'] });
      onCerrar();
    },
    onError: (error) => toast.error(mensajeDeError(error)),
  });
  return (
    <Dialog
      open
      onOpenChange={(abierto) => (abierto || mutacion.isPending ? undefined : onCerrar())}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Confirmar base</DialogTitle>
          <DialogDescription>
            La base se sugirió desde el código de acta {servicio.codigoActa}. Confírmala o elige la
            correcta.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-1.5">
          <Label htmlFor="confirmar-base">Base</Label>
          <Select value={baseId} onValueChange={setBaseId} disabled={!puedeCambiar}>
            <SelectTrigger id="confirmar-base" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {(bases.data ?? [servicio.base]).map((b) => (
                <SelectItem key={b.id} value={String(b.id)}>
                  {b.nombre} ({b.codigo})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {!puedeCambiar ? (
            <p className="text-xs text-muted-foreground">
              Tiene cuadrilla asignada: para cambiar la base, quita antes la programación.
            </p>
          ) : null}
        </div>
        <DialogFooter className="mt-1">
          <Button variant="outline" disabled={mutacion.isPending} onClick={onCerrar}>
            Cancelar
          </Button>
          <Button disabled={mutacion.isPending} onClick={() => mutacion.mutate()}>
            {mutacion.isPending ? (
              <LoaderCircleIcon className="animate-spin" aria-hidden="true" />
            ) : null}
            Confirmar base
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Pendientes que dejó la importación de Solgas: cambios por revisar (el detalle está en el
 * historial) y la base sugerida por el acta que falta confirmar.
 */
function AvisosImportacion({ servicio, operar }: { servicio: ServicioDetalle; operar: boolean }) {
  const queryClient = useQueryClient();
  const [confirmar, setConfirmar] = useState(false);
  const revisado = useMutation({
    mutationFn: () => api.post(`/servicios/${servicio.id}/revision-importacion`),
    onSuccess: async () => {
      toast.success('Cambios marcados como revisados');
      await queryClient.invalidateQueries({ queryKey: ['servicio', servicio.id] });
      await queryClient.invalidateQueries({ queryKey: ['servicios'] });
    },
    onError: (error) => toast.error(mensajeDeError(error)),
  });
  const abierto = servicio.anuladoEn === null;
  const revisar = abierto && servicio.revisarImportacion === true;
  const base = abierto && servicio.baseConfirmada === false;
  if (!revisar && !base) return null;
  return (
    <div className="mb-5 flex flex-col gap-2">
      {revisar ? (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-md bg-advertencia-fondo px-4 py-2.5 text-sm text-advertencia"
        >
          <p className="flex items-start gap-2">
            <FileDiffIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            Solgas cambió datos de este servicio en una importación. Revisa el detalle en el
            historial.
          </p>
          {operar ? (
            <Button
              variant="outline"
              size="sm"
              disabled={revisado.isPending}
              onClick={() => revisado.mutate()}
            >
              {revisado.isPending ? (
                <LoaderCircleIcon className="animate-spin" aria-hidden="true" />
              ) : null}
              Marcar como revisado
            </Button>
          ) : null}
        </div>
      ) : null}
      {base ? (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-md bg-info-fondo px-4 py-2.5 text-sm text-info"
        >
          <p className="flex items-start gap-2">
            <MapPinIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            La base {servicio.base.nombre} se sugirió desde el código de acta y falta confirmarla.
          </p>
          {operar ? (
            <Button variant="outline" size="sm" onClick={() => setConfirmar(true)}>
              Confirmar base
            </Button>
          ) : null}
        </div>
      ) : null}
      {confirmar ? (
        <DialogoConfirmarBase servicio={servicio} onCerrar={() => setConfirmar(false)} />
      ) : null}
    </div>
  );
}

// ───────────── Acciones ─────────────

function BarraAcciones({
  servicio,
  operar,
  eliminable,
  onEditar,
  onAccion,
}: {
  servicio: ServicioDetalle;
  operar: boolean;
  /** REQ-129: eliminar del todo lo que se registró por error. */
  eliminable: boolean;
  onEditar: () => void;
  onAccion: (tipo: AccionTipo) => void;
}) {
  const anulado = servicio.anuladoEn !== null;
  const abierto = esActionable(servicio);
  const motivoCerrado = anulado
    ? 'El servicio está anulado'
    : `No se puede cambiar un servicio ${ETIQUETA_ESTADO[servicio.estado].toLowerCase()}`;
  // REQ-056: sin homologación concluida no se programa, reprograma ni reasigna.
  const homologacionPendiente = bloqueadoPorHomologacion(servicio);
  const motivoProgramacion = !abierto
    ? motivoCerrado
    : homologacionPendiente
      ? MENSAJE_HOMOLOGACION_PENDIENTE
      : undefined;

  return (
    <div role="toolbar" aria-label="Acciones del servicio" className="flex flex-wrap gap-2">
      {operar ? (
        <>
          <Button variant="outline" disabled={anulado} onClick={onEditar}>
            <PencilIcon aria-hidden="true" />
            Editar
          </Button>
          {anulado ? (
            <Button variant="outline" disabled>
              <FileSpreadsheetIcon aria-hidden="true" />
              Prevalorización
            </Button>
          ) : (
            <Button variant="outline" asChild>
              <Link
                to="/servicios/$servicioId/prevalorizacion"
                params={{ servicioId: String(servicio.id) }}
              >
                <FileSpreadsheetIcon aria-hidden="true" />
                Prevalorización
              </Link>
            </Button>
          )}
          {puedeDesprogramar(servicio) || !puedeProgramar(servicio) ? (
            <Button
              variant="outline"
              disabled={!abierto || homologacionPendiente}
              title={motivoProgramacion}
              onClick={() => onAccion('reprogramar')}
            >
              <CalendarClockIcon aria-hidden="true" />
              Reprogramar
            </Button>
          ) : null}
        </>
      ) : null}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline">
            <EllipsisIcon aria-hidden="true" />
            Más acciones
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-52">
          {operar ? (
            <>
              {puedeDesprogramar(servicio) ? (
                <DropdownMenuItem onSelect={() => onAccion('desprogramar')}>
                  <CalendarXIcon aria-hidden="true" />
                  Quitar programación
                </DropdownMenuItem>
              ) : null}
              <DropdownMenuItem
                disabled={!abierto || homologacionPendiente}
                onSelect={() => onAccion('reasignar')}
              >
                <ShuffleIcon aria-hidden="true" />
                Reasignar
              </DropdownMenuItem>
              <DropdownMenuItem disabled={!abierto} onSelect={() => onAccion('cancelar')}>
                <XCircleIcon aria-hidden="true" />
                Cancelar
              </DropdownMenuItem>
              {motivoProgramacion ? (
                <p className="max-w-60 px-2 py-1.5 text-xs text-muted-foreground">
                  {motivoProgramacion}
                </p>
              ) : null}
              <DropdownMenuSeparator />
              <DropdownMenuItem
                variant="destructive"
                disabled={anulado}
                onSelect={() => onAccion('anular')}
              >
                <BanIcon aria-hidden="true" />
                Anular
              </DropdownMenuItem>
            </>
          ) : null}
          {eliminable ? (
            <DropdownMenuItem variant="destructive" onSelect={() => onAccion('eliminar')}>
              <Trash2Icon aria-hidden="true" />
              Eliminar
            </DropdownMenuItem>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
      {operar && puedeProgramar(servicio) ? (
        <Button variant="principal" onClick={() => onAccion('programar')}>
          <CalendarPlusIcon aria-hidden="true" />
          Programar
        </Button>
      ) : operar &&
        abierto &&
        servicio.cuadrillaId === null &&
        !servicio.cuadrillaArmada &&
        homologacionPendiente ? (
        // Sin cuadrilla y con la homologación pendiente: se ve, deshabilitado y con el motivo.
        <Button variant="principal" disabled title={MENSAJE_HOMOLOGACION_PENDIENTE}>
          <CalendarPlusIcon aria-hidden="true" />
          Programar
        </Button>
      ) : null}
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
  const eliminable = puedeEliminar(usuario?.rol);
  const navigate = useNavigate();
  // REQ-056: el SOMA no ve ejecución (adicionales con montos) ni valorización.
  const verMontos = puedeVerMontos(usuario?.rol);
  const verHomologacion = usuario ? ROLES_HOMOLOGACION.includes(usuario.rol) : false;
  const pestanaVisible: PestanaFicha = verMontos ? pestana : 'resumen';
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
    fechaAsignacion: servicio.fechaAsignacion,
    fechaLimite: servicio.fechaLimite,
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
          operar || eliminable ? (
            <BarraAcciones
              servicio={servicio}
              operar={operar}
              eliminable={eliminable}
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
        {servicio.revisarImportacion ? <RevisarImportacionBadge /> : null}
        {homologacionLista(servicio) ? <HomologacionListaBadge /> : null}
        {servicio.necesitaGrua ? <GruaBadge /> : null}
        <Badge variant="outline">{servicio.base.nombre}</Badge>
        {servicio.baseConfirmada === false ? <BaseSinConfirmarBadge /> : null}
        <span className="text-sm text-muted-foreground">
          {servicio.instalacion.numero} · {servicio.instalacion.razonSocial}
        </span>
      </div>

      {servicio.riesgo ? (
        <p className="mb-5 flex items-start gap-2 rounded-md bg-advertencia-fondo px-4 py-3 text-sm text-advertencia">
          <CircleAlertIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span>
            <span className="font-medium">Riesgo de reprogramación.</span>{' '}
            {servicio.riesgo.causas.join('. ')}. Coordina con el cliente antes de programar.
          </span>
        </p>
      ) : null}

      <AvisosImportacion servicio={servicio} operar={operar} />

      {servicio.anuladoEn ? (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-md bg-error-fondo px-4 py-3 text-sm text-error">
          <div role="status">
            <p className="font-medium">
              Servicio anulado el {formatearFechaHora(servicio.anuladoEn)}
            </p>
            {servicio.motivoAnulacion ? <p>Motivo: {servicio.motivoAnulacion}</p> : null}
          </div>
          {operar ? (
            <Button
              variant="outline"
              size="sm"
              className="text-foreground"
              onClick={() => setAccion({ tipo: 'reactivar', servicio: ref })}
            >
              <RotateCcwIcon aria-hidden="true" />
              Reactivar
            </Button>
          ) : null}
        </div>
      ) : null}

      {verMontos ? (
        <Tabs value={pestanaVisible} onValueChange={(valor) => onPestana(valor as PestanaFicha)}>
          <TabsList variant="line" className="mb-4">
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
            <Resumen
              servicio={servicio}
              verHomologacion={verHomologacion}
              verMontos={verMontos}
              operar={operar}
              contratar={puedeContratarGrua(usuario?.rol)}
            />
          </TabsContent>
          <TabsContent value="ejecucion">
            <PestanaEjecucion servicioId={servicio.id} />
          </TabsContent>
          <TabsContent value="valorizacion">
            <PestanaValorizacion servicioId={servicio.id} />
          </TabsContent>
        </Tabs>
      ) : (
        <Resumen
          servicio={servicio}
          verHomologacion={verHomologacion}
          verMontos={verMontos}
          operar={operar}
          contratar={puedeContratarGrua(usuario?.rol)}
        />
      )}

      {editar ? (
        <DialogoServicio modo="editar" servicio={servicio} onCerrar={() => setEditar(false)} />
      ) : null}
      <DialogosAccion
        accion={accion}
        onCerrar={() => setAccion(null)}
        onEliminado={() => void navigate({ to: '/servicios' })}
      />
    </>
  );
}
