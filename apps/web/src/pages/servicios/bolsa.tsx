import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import {
  type CategoriaSemaforo,
  ESTADOS_HOMOLOGACION,
  ESTADOS_LIQUIDACION,
  ESTADOS_SERVICIO,
  ETIQUETAS_LIQUIDACION,
  type EstadoLiquidacion,
} from '@citec/shared';
import {
  BanIcon,
  CalendarPlusIcon,
  FileDiffIcon,
  FilePlus2Icon,
  MapPinIcon,
  MoreHorizontalIcon,
  PlusIcon,
  RotateCcwIcon,
  SlidersHorizontalIcon,
} from 'lucide-react';
import { useState } from 'react';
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
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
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
import { useActividades, useBases, useLotesImportacion } from '@/lib/datos';
import { esRolGlobal, puedeEliminar, puedeOperar, puedeVerMontos } from '@/lib/permisos';
import { formatearFecha } from '@/lib/formato';
import { cn } from '@/lib/utils';
import { DialogosAccion, type AccionPendiente, type AccionTipo } from './acciones-servicio';
import { DialogoServicio } from './formulario-servicio';
import { FiltroSemaforo } from './semaforo';
import {
  bloqueadoPorHomologacion,
  esActionable,
  ETIQUETA_ESTADO,
  ETIQUETA_HOMOLOGACION,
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
  datos: ServicioLista[];
}

const TODAS = '__todas__';
const TODOS = '__todos__';
const REQUIERE = '__requiere__';
const NO_REQUIERE = '__no_requiere__';

/** Valor del selector «Homologación» → parámetros de `GET /servicios` (REQ-056). */
function filtroHomologacion(valor: string): {
  requiereHomologacion?: boolean;
  estadoHomologacion?: string;
} {
  if (valor === TODOS) return {};
  if (valor === REQUIERE) return { requiereHomologacion: true };
  if (valor === NO_REQUIERE) return { requiereHomologacion: false };
  return { estadoHomologacion: valor };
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

  const bases = useBases();
  const actividades = useActividades();
  // Los lotes de importación solo los leen los roles globales (REQ-050).
  const verLotes = esRolGlobal(usuario?.rol);
  const lotes = useLotesImportacion(verLotes);

  const [q, setQ] = useState('');
  const [busqueda, setBusqueda] = useState('');
  const [base, setBase] = useState<string>(TODAS);
  const [actividad, setActividad] = useState<string>(TODAS);
  const [estado, setEstado] = useState<string>(TODOS);
  const [desde, setDesde] = useState('');
  const [hasta, setHasta] = useState('');
  const [listos, setListos] = useState(false);
  // REQ-112: categoría del semáforo. «Sin fecha límite» son los que el analista debe completar.
  const [semaforo, setSemaforo] = useState<CategoriaSemaforo | null>(null);
  const sinFechaLimite = semaforo === 'SIN_FECHA_LIMITE';
  // REQ-050: marcas de la importación de Solgas.
  const [lote, setLote] = useState<string>(TODOS);
  const [porRevisar, setPorRevisar] = useState(false);
  const [baseSinConfirmar, setBaseSinConfirmar] = useState(false);
  const [sinFicha, setSinFicha] = useState(false);
  // REQ-137: los anulados no salen en la bolsa; se listan aparte para poder reactivarlos.
  const [anulados, setAnulados] = useState(false);
  // REQ-056: «requiere homologación» (o no) y, si la requiere, en qué estado va.
  const [homologacion, setHomologacion] = useState<string>(TODOS);
  // REQ-068: por enviar, enviado, con orden de compra o con HES.
  const [liquidacion, setLiquidacion] = useState<string>(
    verLiquidacion && liquidacionInicial ? liquidacionInicial : TODOS,
  );
  const [pagina, setPagina] = useState(1);

  const [nuevo, setNuevo] = useState(false);
  const [accion, setAccion] = useState<AccionPendiente | null>(null);

  const consulta = useQuery({
    queryKey: [
      'servicios',
      {
        base,
        actividad,
        estado,
        desde,
        hasta,
        q: busqueda,
        listos,
        semaforo,
        lote,
        porRevisar,
        baseSinConfirmar,
        sinFicha,
        anulados,
        homologacion,
        liquidacion,
        pagina,
      },
    ],
    queryFn: () =>
      api.get<PaginaBolsa>('/servicios', {
        query: {
          baseId: base === TODAS ? undefined : Number(base),
          actividadId: actividad === TODAS ? undefined : Number(actividad),
          estado: listos || estado === TODOS ? undefined : estado,
          desde: desde || undefined,
          hasta: hasta || undefined,
          q: busqueda || undefined,
          listos: listos ? true : undefined,
          semaforo: semaforo ?? undefined,
          loteId: lote === TODOS ? undefined : Number(lote),
          revisarImportacion: porRevisar ? true : undefined,
          baseSinConfirmar: baseSinConfirmar ? true : undefined,
          sinFicha: sinFicha ? true : undefined,
          soloAnulados: anulados ? true : undefined,
          ...filtroHomologacion(homologacion),
          liquidacion: liquidacion === TODOS ? undefined : liquidacion,
          pagina,
          porPagina: POR_PAGINA,
        },
      }),
    placeholderData: keepPreviousData,
  });

  const total = consulta.data?.total ?? 0;
  const paginas = Math.max(Math.ceil(total / POR_PAGINA), 1);
  const datos = consulta.data?.datos ?? [];

  function aplicarFiltro(cambio: () => void) {
    cambio();
    setPagina(1);
  }

  /** «Listos para programar» y el semáforo son de servicios abiertos: no se combinan con anulados. */
  function verAnulados(ver: boolean) {
    aplicarFiltro(() => {
      setAnulados(ver);
      if (ver) {
        setListos(false);
        setSemaforo(null);
      }
    });
  }

  /** El filtro que trajo el enlace ya se aplicó: al cambiarlo, la URL deja de fijarlo. */
  function soltarEnlace() {
    if (liquidacionInicial) void navigate({ to: '/servicios', search: {}, replace: true });
  }

  function abrirAccion(tipo: AccionTipo, servicio: ServicioRef) {
    setAccion({ tipo, servicio });
  }

  // En móvil los filtros se pliegan; en escritorio siempre están a la vista.
  const [filtrosAbiertos, setFiltrosAbiertos] = useState(false);

  const filtrosActivos =
    base !== TODAS ||
    actividad !== TODAS ||
    estado !== TODOS ||
    desde !== '' ||
    hasta !== '' ||
    busqueda !== '' ||
    listos ||
    semaforo !== null ||
    lote !== TODOS ||
    porRevisar ||
    baseSinConfirmar ||
    sinFicha ||
    anulados ||
    homologacion !== TODOS ||
    liquidacion !== TODOS;

  return (
    <>
      <PageHeader
        titulo="Servicios"
        descripcion="Bolsa de servicios: cada código de acta con su instalación, estado, fecha límite y acciones."
        acciones={
          operar ? (
            <Button onClick={() => setNuevo(true)}>
              <PlusIcon aria-hidden="true" />
              Nuevo servicio
            </Button>
          ) : null
        }
      />

      <form
        className="mb-4 flex flex-col gap-3 rounded-lg border bg-card p-3"
        onSubmit={(evento) => {
          evento.preventDefault();
          aplicarFiltro(() => setBusqueda(q));
        }}
      >
        <div className="flex flex-wrap items-end gap-2">
          <div className="grid min-w-0 flex-1 basis-64 gap-1.5">
            <Label htmlFor="serv-q">Buscar</Label>
            <Input
              id="serv-q"
              type="search"
              value={q}
              onChange={(evento) => setQ(evento.target.value)}
              placeholder="Acta, N.° o nombre de la instalación"
              autoComplete="off"
              className="w-full"
            />
          </div>
          <Button type="submit">Buscar</Button>
          <Button
            type="button"
            variant="outline"
            className="md:hidden"
            aria-expanded={filtrosAbiertos}
            aria-controls="serv-filtros"
            onClick={() => setFiltrosAbiertos(!filtrosAbiertos)}
          >
            <SlidersHorizontalIcon aria-hidden="true" />
            Filtros
          </Button>
          {filtrosActivos ? (
            <Button
              type="button"
              variant="ghost"
              onClick={() =>
                aplicarFiltro(() => {
                  setQ('');
                  setBusqueda('');
                  setBase(TODAS);
                  setActividad(TODAS);
                  setEstado(TODOS);
                  setDesde('');
                  setHasta('');
                  setListos(false);
                  setSemaforo(null);
                  setLote(TODOS);
                  setPorRevisar(false);
                  setBaseSinConfirmar(false);
                  setSinFicha(false);
                  setAnulados(false);
                  setHomologacion(TODOS);
                  setLiquidacion(TODOS);
                  soltarEnlace();
                })
              }
            >
              Limpiar
            </Button>
          ) : null}
        </div>
        <div
          id="serv-filtros"
          className={cn('flex-col gap-3 md:flex', filtrosAbiertos ? 'flex' : 'hidden')}
        >
          <div className="grid grid-cols-2 gap-3 *:grid-cols-[minmax(0,1fr)] sm:grid-cols-3 xl:grid-cols-6">
            <div className="grid min-w-0 gap-1.5">
              <Label htmlFor="serv-base">Base</Label>
              <Select value={base} onValueChange={(valor) => aplicarFiltro(() => setBase(valor))}>
                <SelectTrigger id="serv-base" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={TODAS}>Todas las bases</SelectItem>
                  {(bases.data ?? []).map((b) => (
                    <SelectItem key={b.id} value={String(b.id)}>
                      {b.nombre}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid min-w-0 gap-1.5">
              <Label htmlFor="serv-actividad">Actividad</Label>
              <Select
                value={actividad}
                onValueChange={(valor) => aplicarFiltro(() => setActividad(valor))}
              >
                <SelectTrigger id="serv-actividad" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={TODAS}>Todas las actividades</SelectItem>
                  {(actividades.data ?? []).map((a) => (
                    <SelectItem key={a.id} value={String(a.id)}>
                      {a.codigo} · {a.nombre}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid min-w-0 gap-1.5">
              <Label htmlFor="serv-estado">Estado</Label>
              <Select
                value={estado}
                onValueChange={(valor) => aplicarFiltro(() => setEstado(valor))}
                disabled={listos}
              >
                <SelectTrigger id="serv-estado" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={TODOS}>Todos los estados</SelectItem>
                  {ESTADOS_SERVICIO.map((e) => (
                    <SelectItem key={e} value={e}>
                      {ETIQUETA_ESTADO[e]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid min-w-0 gap-1.5">
              <Label htmlFor="serv-homologacion">Homologación</Label>
              <Select
                value={homologacion}
                onValueChange={(valor) => aplicarFiltro(() => setHomologacion(valor))}
              >
                <SelectTrigger id="serv-homologacion" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={TODOS}>Con o sin homologación</SelectItem>
                  <SelectItem value={REQUIERE}>Requiere homologación</SelectItem>
                  <SelectItem value={NO_REQUIERE}>No requiere homologación</SelectItem>
                  {ESTADOS_HOMOLOGACION.map((e) => (
                    <SelectItem key={e} value={e}>
                      {ETIQUETA_HOMOLOGACION[e]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {verLiquidacion ? (
              <div className="grid min-w-0 gap-1.5">
                <Label htmlFor="serv-liquidacion">Liquidación</Label>
                <Select
                  value={liquidacion}
                  onValueChange={(valor) => {
                    aplicarFiltro(() => setLiquidacion(valor));
                    soltarEnlace();
                  }}
                >
                  <SelectTrigger id="serv-liquidacion" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={TODOS}>Cualquier liquidación</SelectItem>
                    {ESTADOS_LIQUIDACION.map((e) => (
                      <SelectItem key={e} value={e}>
                        {ETIQUETAS_LIQUIDACION[e]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : null}
            <div className="grid min-w-0 gap-1.5">
              <Label htmlFor="serv-desde">Límite desde</Label>
              <Input
                id="serv-desde"
                type="date"
                value={desde}
                max={hasta || undefined}
                disabled={sinFechaLimite}
                onChange={(evento) => aplicarFiltro(() => setDesde(evento.target.value))}
                className="w-full"
              />
            </div>
            <div className="grid min-w-0 gap-1.5">
              <Label htmlFor="serv-hasta">Límite hasta</Label>
              <Input
                id="serv-hasta"
                type="date"
                value={hasta}
                min={desde || undefined}
                disabled={sinFechaLimite}
                onChange={(evento) => aplicarFiltro(() => setHasta(evento.target.value))}
                className="w-full"
              />
            </div>
            {verLotes ? (
              <div className="grid min-w-0 gap-1.5">
                <Label htmlFor="serv-lote">Lote de Solgas</Label>
                <Select value={lote} onValueChange={(valor) => aplicarFiltro(() => setLote(valor))}>
                  <SelectTrigger id="serv-lote" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={TODOS}>Todos los lotes</SelectItem>
                    {(lotes.data?.datos ?? []).map((l) => (
                      <SelectItem key={l.id} value={String(l.id)}>
                        {l.codigo}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : null}
          </div>
          <div
            role="group"
            aria-label="Filtros rápidos"
            className="flex flex-wrap items-center gap-2 border-t pt-3"
          >
            <span className="text-sm text-muted-foreground">Filtros rápidos:</span>
            <Button
              type="button"
              size="sm"
              variant={listos ? 'default' : 'outline'}
              aria-pressed={listos}
              onClick={() =>
                aplicarFiltro(() => {
                  const nuevo = !listos;
                  setListos(nuevo);
                  if (nuevo) {
                    setEstado(TODOS);
                    setAnulados(false);
                  }
                })
              }
            >
              Listos para programar
            </Button>
            <Button
              type="button"
              size="sm"
              variant={porRevisar ? 'default' : 'outline'}
              aria-pressed={porRevisar}
              onClick={() => aplicarFiltro(() => setPorRevisar(!porRevisar))}
            >
              <FileDiffIcon aria-hidden="true" />
              Por revisar (importación)
            </Button>
            <Button
              type="button"
              size="sm"
              variant={baseSinConfirmar ? 'default' : 'outline'}
              aria-pressed={baseSinConfirmar}
              onClick={() => aplicarFiltro(() => setBaseSinConfirmar(!baseSinConfirmar))}
            >
              <MapPinIcon aria-hidden="true" />
              Base por confirmar
            </Button>
            <Button
              type="button"
              size="sm"
              variant={sinFicha ? 'default' : 'outline'}
              aria-pressed={sinFicha}
              onClick={() => aplicarFiltro(() => setSinFicha(!sinFicha))}
            >
              <FilePlus2Icon aria-hidden="true" />
              Sin ficha
            </Button>
            <Button
              type="button"
              size="sm"
              variant={anulados ? 'default' : 'outline'}
              aria-pressed={anulados}
              onClick={() => verAnulados(!anulados)}
            >
              <BanIcon aria-hidden="true" />
              Anulados
            </Button>
          </div>
        </div>
      </form>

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
              onElegir={(categoria) =>
                aplicarFiltro(() => {
                  setSemaforo(categoria);
                  // El rango de fechas límite no aplica a quien no la tiene.
                  if (categoria === 'SIN_FECHA_LIMITE') {
                    setDesde('');
                    setHasta('');
                  }
                })
              }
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
                      className="px-3 py-10 text-center text-muted-foreground"
                    >
                      {anulados
                        ? 'No hay servicios anulados con estos filtros.'
                        : 'No hay servicios con estos filtros.'}
                      {busqueda !== '' && !anulados ? (
                        <Button
                          type="button"
                          variant="link"
                          size="sm"
                          onClick={() => verAnulados(true)}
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
