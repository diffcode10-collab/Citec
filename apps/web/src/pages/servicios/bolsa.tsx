import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import type { CategoriaSemaforo, EstadoLiquidacion } from '@citec/shared';
import { CalendarPlusIcon, MoreHorizontalIcon, PlusIcon, RotateCcwIcon } from 'lucide-react';
import { useCallback, useState } from 'react';
import {
  BaseSinConfirmarBadge,
  EstadoBadge,
  RevisarImportacionBadge,
  GruaBadge,
  RiesgoBadge,
} from '@/components/estado-badge';
import { PageHeader } from '@/components/page-header';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { api, mensajeDeError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useBasesVisibles } from '@/lib/bases';
import { useActividades, useLotesImportacion } from '@/lib/datos';
import { esRolGlobal, puedeEliminar, puedeOperar, puedeVerMontos } from '@/lib/permisos';
import { formatearFecha } from '@/lib/formato';
import { cn } from '@/lib/utils';
import { DialogosAccion, type AccionPendiente, type AccionTipo } from './acciones-servicio';
import {
  BarraFiltros,
  consultaDeFiltros,
  type DatoPorCompletar,
  FILTRO_ANULADOS,
  type FiltrosBolsa,
  porFechaProgramada,
  SIN_FILTROS,
  verAnulados,
  verListos,
} from './filtros-bolsa';
import { DialogoServicio } from './formulario-servicio';
import { FiltroSemaforo } from './semaforo';
import {
  bloqueadoPorHomologacion,
  esActionable,
  HomologacionCelda,
  puedeDesprogramar,
  puedeProgramar,
  SemaforoLimite,
  type ServicioLista,
  type ServicioRef,
} from './servicio-comun';

interface PaginaBolsa {
  total: number;
  pagina: number;
  porPagina: number;
  /** Servicios abiertos por categoría, con los demás filtros aplicados (REQ-112). */
  semaforo?: Record<CategoriaSemaforo, number>;
  /** Datos por completar de los servicios filtrados (REQ-156). */
  porCompletar?: Record<DatoPorCompletar, number>;
  datos: ServicioLista[];
}

const POR_PAGINA = 25;
const COLUMNAS = 9;
/** Índices de las columnas que solo se muestran desde 1536 px (base y reprogramaciones). */
const COLUMNAS_SECUNDARIAS = new Set([3, 6]);

// ───────────── Acciones por fila ─────────────

function AccionesFila({
  servicio,
  operar,
  eliminable,
  programarVisible,
  onAccion,
}: {
  servicio: ServicioLista;
  operar: boolean;
  eliminable: boolean;
  /** En «Listos para programar», «Programar» es la acción principal de la fila. */
  programarVisible: boolean;
  onAccion: (tipo: AccionTipo, servicio: ServicioRef) => void;
}) {
  const navigate = useNavigate();
  const ref: ServicioRef = {
    id: servicio.id,
    baseId: servicio.baseId,
    codigoActa: servicio.codigoActa,
    fechaAsignacion: servicio.fechaAsignacion,
    fechaLimite: servicio.fechaLimite,
    cuadrillaId: servicio.cuadrillaId,
    fechaProgramada: servicio.fechaProgramada,
  };
  const actionable = esActionable(servicio);
  const programable = puedeProgramar(servicio);
  // REQ-056: sin homologación concluida tampoco se reprograma ni reasigna.
  const homologacionPendiente = bloqueadoPorHomologacion(servicio);
  const params = { servicioId: String(servicio.id) };
  return (
    <div className="flex items-center justify-end gap-1">
      {operar && programarVisible && programable ? (
        <Button
          variant="outline"
          size="sm"
          aria-label={`Programar el servicio ${servicio.codigoActa}`}
          onClick={() => onAccion('programar', ref)}
        >
          <CalendarPlusIcon aria-hidden="true" />
          Programar
        </Button>
      ) : null}
      {operar && servicio.anuladoEn ? (
        <Button
          variant="outline"
          size="sm"
          aria-label={`Reactivar el servicio ${servicio.codigoActa}`}
          onClick={() => onAccion('reactivar', ref)}
        >
          <RotateCcwIcon aria-hidden="true" />
          Reactivar
        </Button>
      ) : null}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="sm"
            aria-label={`Acciones del servicio ${servicio.codigoActa}`}
          >
            <MoreHorizontalIcon aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem
            onSelect={() => void navigate({ to: '/servicios/$servicioId', params })}
          >
            Ver ficha
          </DropdownMenuItem>
          {operar && servicio.anuladoEn === null ? (
            <>
              <DropdownMenuItem
                onSelect={() =>
                  void navigate({ to: '/servicios/$servicioId/prevalorizacion', params })
                }
              >
                Prevalorizar
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem disabled={!programable} onSelect={() => onAccion('programar', ref)}>
                Programar
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={!puedeDesprogramar(servicio)}
                onSelect={() => onAccion('desprogramar', ref)}
              >
                Quitar programación
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={!actionable || homologacionPendiente}
                onSelect={() => onAccion('reprogramar', ref)}
              >
                Reprogramar
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={!actionable || homologacionPendiente}
                onSelect={() => onAccion('reasignar', ref)}
              >
                Reasignar
              </DropdownMenuItem>
              {homologacionPendiente && actionable ? (
                <p className="max-w-56 px-2 py-1.5 text-xs text-muted-foreground">
                  Requiere homologación: se programa cuando esté concluida.
                </p>
              ) : null}
              <DropdownMenuItem disabled={!actionable} onSelect={() => onAccion('cancelar', ref)}>
                Cancelar
              </DropdownMenuItem>
              <DropdownMenuItem variant="destructive" onSelect={() => onAccion('anular', ref)}>
                Anular
              </DropdownMenuItem>
            </>
          ) : null}
          {eliminable ? (
            <DropdownMenuItem variant="destructive" onSelect={() => onAccion('eliminar', ref)}>
              Eliminar
            </DropdownMenuItem>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

// ───────────── Página ─────────────

export function PaginaBolsa({
  liquidacionInicial,
}: {
  /** Estado de liquidación con que se abre (enlace del panel de inicio, REQ-068). */
  liquidacionInicial?: EstadoLiquidacion;
} = {}) {
  const { usuario } = useAuth();
  const operar = puedeOperar(usuario?.rol);
  const eliminable = puedeEliminar(usuario?.rol);
  // REQ-068: el estado de liquidación depende de la valorización FINAL; el SOMA no ve montos.
  const verLiquidacion = puedeVerMontos(usuario?.rol);
  const navigate = useNavigate();

  const bases = useBasesVisibles();
  const actividades = useActividades();
  // Los lotes de importación solo los leen los roles globales (REQ-050).
  const verLotes = esRolGlobal(usuario?.rol);
  const lotes = useLotesImportacion(verLotes);

  const [busqueda, setBusqueda] = useState('');
  const [filtros, setFiltros] = useState<FiltrosBolsa>({
    ...SIN_FILTROS,
    // REQ-068: por enviar, enviado, con orden de compra o con HES.
    ...(verLiquidacion && liquidacionInicial ? { liquidacion: liquidacionInicial } : {}),
  });
  // REQ-112: categoría del semáforo. «Sin fecha límite» son los que el analista debe completar.
  const [semaforo, setSemaforo] = useState<CategoriaSemaforo | null>(null);
  const listos = verListos(filtros);
  const anulados = verAnulados(filtros);
  const [pagina, setPagina] = useState(1);

  const [nuevo, setNuevo] = useState(false);
  const [accion, setAccion] = useState<AccionPendiente | null>(null);

  const consulta = useQuery({
    queryKey: ['servicios', { ...filtros, q: busqueda, semaforo, pagina }],
    queryFn: () =>
      api.get<PaginaBolsa>('/servicios', {
        query: {
          ...consultaDeFiltros(filtros),
          q: busqueda || undefined,
          semaforo: semaforo ?? undefined,
          pagina,
          porPagina: POR_PAGINA,
        },
      }),
    placeholderData: keepPreviousData,
  });

  const total = consulta.data?.total ?? 0;
  const paginas = Math.max(Math.ceil(total / POR_PAGINA), 1);
  const datos = consulta.data?.datos ?? [];

  /** El filtro que trajo el enlace ya se aplicó: al cambiarlo, la URL deja de fijarlo. */
  function soltarEnlace() {
    if (liquidacionInicial) void navigate({ to: '/servicios', search: {}, replace: true });
  }

  /** Cambia los filtros y vuelve a la primera página, sin dejar combinaciones que no existen. */
  function cambiarFiltros(cambio: Partial<FiltrosBolsa>) {
    const nuevos = { ...filtros, ...cambio };
    // El semáforo es de servicios abiertos: no se combina con los anulados.
    if (verAnulados(nuevos)) setSemaforo(null);
    // Quien no tiene fecha límite no entra en un rango de fechas límite.
    else if (semaforo === 'SIN_FECHA_LIMITE' && nuevos.tipoFecha === 'LIMITE') {
      nuevos.desde = '';
      nuevos.hasta = '';
    }
    setFiltros(nuevos);
    setPagina(1);
    if ('liquidacion' in cambio) soltarEnlace();
  }

  function elegirSemaforo(categoria: CategoriaSemaforo | null) {
    setSemaforo(categoria);
    if (categoria === 'SIN_FECHA_LIMITE' && filtros.tipoFecha === 'LIMITE') {
      setFiltros({ ...filtros, desde: '', hasta: '' });
    }
    setPagina(1);
  }

  const buscar = useCallback((texto: string) => {
    setBusqueda(texto);
    setPagina(1);
  }, []);

  function abrirAccion(tipo: AccionTipo, servicio: ServicioRef) {
    setAccion({ tipo, servicio });
  }

  /** Por qué la lista salió vacía, cuando el filtro lo explica. */
  const avisoVacio = anulados
    ? 'No hay servicios anulados con estos filtros.'
    : listos
      ? 'Ningún servicio está listo para programar con estos filtros. Para estarlo necesita la prevalorización cerrada y, si la requiere, la homologación concluida.'
      : porFechaProgramada(filtros)
        ? 'No hay servicios programados en esas fechas. Los que aún no se programan se buscan por fecha límite.'
        : 'No hay servicios con estos filtros.';

  return (
    <>
      <PageHeader
        titulo="Bolsa de servicios"
        descripcion="Cada código de acta con su instalación, estado, fecha límite y acciones."
        acciones={
          operar ? (
            <Button onClick={() => setNuevo(true)}>
              <PlusIcon aria-hidden="true" />
              Nuevo servicio
            </Button>
          ) : null
        }
      />

      <BarraFiltros
        filtros={filtros}
        onCambiar={cambiarFiltros}
        busqueda={busqueda}
        onBuscar={buscar}
        catalogos={{
          bases: bases.lista,
          actividades: actividades.data ?? [],
          lotes: lotes.data?.datos ?? [],
        }}
        conteoPorCompletar={consulta.data?.porCompletar}
        verLiquidacion={verLiquidacion}
        verLotes={verLotes}
        fechasBloqueadas={semaforo === 'SIN_FECHA_LIMITE' && filtros.tipoFecha === 'LIMITE'}
        hayOtros={semaforo !== null}
        onLimpiar={() => {
          setFiltros(SIN_FILTROS);
          setBusqueda('');
          setSemaforo(null);
          setPagina(1);
          soltarEnlace();
        }}
      />

      {consulta.isError ? (
        <div role="alert" className="rounded-md bg-error-fondo px-4 py-3 text-sm text-error">
          {mensajeDeError(consulta.error)}
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {anulados ? null : (
            <FiltroSemaforo
              conteo={consulta.data?.semaforo}
              elegida={semaforo}
              onElegir={elegirSemaforo}
            />
          )}
          <div
            role="region"
            aria-label="Bolsa de servicios"
            tabIndex={0}
            className="rounded-md border outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            <Table aria-busy={consulta.isFetching}>
              <caption className="sr-only">Bolsa de servicios</caption>
              <TableHeader className="bg-primary-50">
                <TableRow className="hover:bg-transparent">
                  {/* Bajo 1536 px, la base y las reprogramaciones se muestran dentro de otra
                      celda (instalación y estado) para que la tabla quepa. */}
                  <TableHead className="h-9 px-3 text-xs font-semibold">Código de acta</TableHead>
                  <TableHead className="h-9 px-3 text-xs font-semibold">Instalación</TableHead>
                  <TableHead className="h-9 px-3 text-xs font-semibold">Actividad</TableHead>
                  <TableHead className="hidden h-9 px-3 text-xs font-semibold 2xl:table-cell">
                    Base
                  </TableHead>
                  <TableHead className="h-9 px-3 text-xs font-semibold">Estado</TableHead>
                  <TableHead className="h-9 px-3 text-xs font-semibold">Fecha límite</TableHead>
                  <TableHead className="hidden h-9 px-3 text-right text-xs font-semibold 2xl:table-cell">
                    <abbr title="Reprogramaciones" className="no-underline">
                      Reprog.
                    </abbr>
                  </TableHead>
                  <TableHead className="h-9 px-3 text-xs font-semibold">Homologación</TableHead>
                  <TableHead className="h-9 px-3 text-xs font-semibold">
                    <span className="sr-only">Acciones</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {consulta.isLoading ? (
                  Array.from({ length: 8 }, (_, fila) => (
                    <TableRow key={fila} className="hover:bg-transparent">
                      {Array.from({ length: COLUMNAS }, (_, celda) => (
                        <TableCell
                          key={celda}
                          className={cn(
                            'px-3',
                            COLUMNAS_SECUNDARIAS.has(celda) && 'hidden 2xl:table-cell',
                          )}
                        >
                          <Skeleton className="h-4 w-full max-w-28" />
                        </TableCell>
                      ))}
                    </TableRow>
                  ))
                ) : datos.length === 0 ? (
                  <TableRow className="hover:bg-transparent">
                    <TableCell
                      colSpan={COLUMNAS}
                      className="px-3 py-10 text-center text-pretty whitespace-normal text-muted-foreground"
                    >
                      {avisoVacio}{' '}
                      {busqueda !== '' && !anulados ? (
                        <Button
                          type="button"
                          variant="link"
                          size="sm"
                          onClick={() => cambiarFiltros(FILTRO_ANULADOS)}
                        >
                          Buscar en los anulados
                        </Button>
                      ) : null}
                    </TableCell>
                  </TableRow>
                ) : (
                  datos.map((servicio) => (
                    <TableRow key={servicio.id} className="hover:bg-accent/60">
                      <TableCell className="max-w-44 min-w-36 px-3 align-top whitespace-normal">
                        <Link
                          to="/servicios/$servicioId"
                          params={{ servicioId: String(servicio.id) }}
                          className="cifras font-medium break-all text-primary underline-offset-2 hover:underline focus-visible:underline"
                          aria-label={`Ver ficha del servicio ${servicio.codigoActa}`}
                        >
                          {servicio.codigoActa}
                        </Link>
                        {servicio.revisarImportacion || servicio.baseConfirmada === false ? (
                          <span className="mt-1 flex flex-wrap gap-1">
                            {servicio.revisarImportacion ? <RevisarImportacionBadge /> : null}
                            {servicio.baseConfirmada === false ? <BaseSinConfirmarBadge /> : null}
                          </span>
                        ) : null}
                      </TableCell>
                      <TableCell className="min-w-36 px-3 align-top whitespace-normal">
                        <span className="cifras font-medium">{servicio.instalacion.numero}</span>
                        <span className="text-xs text-muted-foreground 2xl:hidden">
                          {' · '}
                          {servicio.base.nombre}
                        </span>
                        <span className="block max-w-52 text-xs text-muted-foreground">
                          {servicio.instalacion.razonSocial}
                        </span>
                        {servicio.riesgo ? (
                          <RiesgoBadge riesgo={servicio.riesgo} className="mt-1" />
                        ) : null}
                        {servicio.necesitaGrua ? <GruaBadge className="mt-1" /> : null}
                      </TableCell>
                      <TableCell
                        className="max-w-40 min-w-28 px-3 align-top whitespace-normal"
                        title={servicio.actividad.codigo}
                      >
                        {servicio.actividad.nombre}
                      </TableCell>
                      <TableCell className="hidden px-3 align-top 2xl:table-cell">
                        {servicio.base.nombre}
                      </TableCell>
                      <TableCell className="px-3 align-top">
                        <EstadoBadge estado={servicio.estado} />
                        {servicio.fechaProgramada &&
                        (esActionable(servicio) || porFechaProgramada(filtros)) ? (
                          <span className="cifras mt-1 block text-xs text-muted-foreground">
                            Para el {formatearFecha(servicio.fechaProgramada)}
                          </span>
                        ) : null}
                        {servicio.anuladoEn ? (
                          <span className="mt-1 block max-w-52 text-xs whitespace-normal">
                            <span className="font-medium text-error">
                              Anulado el {formatearFecha(servicio.anuladoEn)}
                            </span>
                            {servicio.motivoAnulacion ? (
                              <span className="block break-words text-muted-foreground">
                                {servicio.motivoAnulacion}
                              </span>
                            ) : null}
                          </span>
                        ) : null}
                        {servicio.reprogramaciones > 0 ? (
                          <span className="cifras mt-1 block text-xs text-muted-foreground 2xl:hidden">
                            {servicio.reprogramaciones}{' '}
                            {servicio.reprogramaciones === 1
                              ? 'reprogramación'
                              : 'reprogramaciones'}
                          </span>
                        ) : null}
                      </TableCell>
                      <TableCell className="px-3 align-top">
                        <SemaforoLimite servicio={servicio} />
                      </TableCell>
                      <TableCell className="cifras hidden px-3 text-right align-top 2xl:table-cell">
                        {servicio.reprogramaciones}
                      </TableCell>
                      <TableCell className="px-3 align-top">
                        <HomologacionCelda servicio={servicio} />
                      </TableCell>
                      <TableCell className="px-3 text-right align-top">
                        <AccionesFila
                          servicio={servicio}
                          operar={operar}
                          eliminable={eliminable}
                          programarVisible={listos}
                          onAccion={abrirAccion}
                        />
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <p role="status" className="cifras text-sm text-muted-foreground">
              {consulta.isLoading
                ? 'Cargando…'
                : `${total.toLocaleString('es-PE')} servicio${total === 1 ? '' : 's'}`}
            </p>
            <nav
              aria-label="Paginación de la bolsa de servicios"
              className="flex items-center gap-2"
            >
              <span className="cifras text-sm text-muted-foreground">
                Página {pagina} de {paginas}
              </span>
              <Button
                variant="outline"
                size="sm"
                disabled={pagina <= 1 || consulta.isFetching}
                onClick={() => setPagina((p) => Math.max(1, p - 1))}
              >
                Anterior
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={pagina >= paginas || consulta.isFetching}
                onClick={() => setPagina((p) => p + 1)}
              >
                Siguiente
              </Button>
            </nav>
          </div>
        </div>
      )}

      {nuevo ? <DialogoServicio modo="crear" onCerrar={() => setNuevo(false)} /> : null}
      <DialogosAccion accion={accion} onCerrar={() => setAccion(null)} />
    </>
  );
}
