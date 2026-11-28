import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { ESTADOS_SERVICIO } from '@citec/shared';
import { MoreHorizontalIcon, PlusIcon } from 'lucide-react';
import { useState } from 'react';
import { EstadoBadge } from '@/components/estado-badge';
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
import { useActividades, useBases } from '@/lib/datos';
import { puedeOperar } from '@/lib/permisos';
import { cn } from '@/lib/utils';
import { DialogosAccion, type AccionPendiente, type AccionTipo } from './acciones-servicio';
import { DialogoServicio } from './formulario-servicio';
import {
  esActionable,
  ETIQUETA_ESTADO,
  HomologacionCelda,
  SemaforoLimite,
  type ServicioLista,
  type ServicioRef,
} from './servicio-comun';

interface PaginaBolsa {
  total: number;
  pagina: number;
  porPagina: number;
  datos: ServicioLista[];
}

const TODAS = '__todas__';
const TODOS = '__todos__';
const POR_PAGINA = 25;

// ───────────── Acciones por fila ─────────────

function AccionesFila({
  servicio,
  operar,
  onAccion,
}: {
  servicio: ServicioLista;
  operar: boolean;
  onAccion: (tipo: AccionTipo, servicio: ServicioRef) => void;
}) {
  const navigate = useNavigate();
  const ref: ServicioRef = { id: servicio.id, baseId: servicio.baseId, ot: servicio.ot };
  const actionable = esActionable(servicio);
  const params = { servicioId: String(servicio.id) };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" aria-label={`Acciones de la OT ${servicio.ot}`}>
          <MoreHorizontalIcon aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={() => void navigate({ to: '/servicios/$servicioId', params })}>
          Ver ficha
        </DropdownMenuItem>
        {operar ? (
          <>
            <DropdownMenuItem
              disabled={servicio.anuladoEn !== null}
              onSelect={() =>
                void navigate({ to: '/servicios/$servicioId/prevalorizacion', params })
              }
            >
              Prevalorizar
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem disabled={!actionable} onSelect={() => onAccion('reprogramar', ref)}>
              Reprogramar
            </DropdownMenuItem>
            <DropdownMenuItem disabled={!actionable} onSelect={() => onAccion('reasignar', ref)}>
              Reasignar
            </DropdownMenuItem>
            <DropdownMenuItem disabled={!actionable} onSelect={() => onAccion('cancelar', ref)}>
              Cancelar
            </DropdownMenuItem>
            <DropdownMenuItem
              variant="destructive"
              disabled={servicio.anuladoEn !== null}
              onSelect={() => onAccion('anular', ref)}
            >
              Anular
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// ───────────── Página ─────────────

export function PaginaBolsa() {
  const { usuario } = useAuth();
  const operar = puedeOperar(usuario?.rol);

  const bases = useBases();
  const actividades = useActividades();

  const [q, setQ] = useState('');
  const [busqueda, setBusqueda] = useState('');
  const [base, setBase] = useState<string>(TODAS);
  const [actividad, setActividad] = useState<string>(TODAS);
  const [estado, setEstado] = useState<string>(TODOS);
  const [desde, setDesde] = useState('');
  const [hasta, setHasta] = useState('');
  const [listos, setListos] = useState(false);
  const [pagina, setPagina] = useState(1);

  const [nuevo, setNuevo] = useState(false);
  const [accion, setAccion] = useState<AccionPendiente | null>(null);

  const consulta = useQuery({
    queryKey: ['servicios', { base, actividad, estado, desde, hasta, q: busqueda, listos, pagina }],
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

  function abrirAccion(tipo: AccionTipo, servicio: ServicioRef) {
    setAccion({ tipo, servicio });
  }

  const filtrosActivos =
    base !== TODAS ||
    actividad !== TODAS ||
    estado !== TODOS ||
    desde !== '' ||
    hasta !== '' ||
    busqueda !== '' ||
    listos;

  return (
    <>
      <PageHeader
        titulo="Servicios"
        descripcion="Bolsa de servicios: OT por instalación con su estado, fecha límite y acciones."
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
        className="mb-4 flex flex-wrap items-end gap-3"
        onSubmit={(evento) => {
          evento.preventDefault();
          aplicarFiltro(() => setBusqueda(q));
        }}
      >
        <div className="grid gap-1.5">
          <Label htmlFor="serv-q">Buscar</Label>
          <Input
            id="serv-q"
            type="search"
            value={q}
            onChange={(evento) => setQ(evento.target.value)}
            placeholder="OT o N° de instalación"
            autoComplete="off"
            className="w-56"
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="serv-base">Base</Label>
          <Select value={base} onValueChange={(valor) => aplicarFiltro(() => setBase(valor))}>
            <SelectTrigger id="serv-base" className="w-40">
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
        <div className="grid gap-1.5">
          <Label htmlFor="serv-actividad">Actividad</Label>
          <Select
            value={actividad}
            onValueChange={(valor) => aplicarFiltro(() => setActividad(valor))}
          >
            <SelectTrigger id="serv-actividad" className="w-48">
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
        <div className="grid gap-1.5">
          <Label htmlFor="serv-estado">Estado</Label>
          <Select
            value={estado}
            onValueChange={(valor) => aplicarFiltro(() => setEstado(valor))}
            disabled={listos}
          >
            <SelectTrigger id="serv-estado" className="w-40">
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
        <div className="grid gap-1.5">
          <Label htmlFor="serv-desde">Límite desde</Label>
          <Input
            id="serv-desde"
            type="date"
            value={desde}
            max={hasta || undefined}
            onChange={(evento) => aplicarFiltro(() => setDesde(evento.target.value))}
            className="w-40"
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="serv-hasta">Límite hasta</Label>
          <Input
            id="serv-hasta"
            type="date"
            value={hasta}
            min={desde || undefined}
            onChange={(evento) => aplicarFiltro(() => setHasta(evento.target.value))}
            className="w-40"
          />
        </div>
        <Button
          type="button"
          variant={listos ? 'default' : 'outline'}
          aria-pressed={listos}
          onClick={() =>
            aplicarFiltro(() => {
              const nuevo = !listos;
              setListos(nuevo);
              if (nuevo) setEstado(TODOS);
            })
          }
        >
          Listos para programar
        </Button>
        <Button type="submit" variant="outline">
          Buscar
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
              })
            }
          >
            Limpiar
          </Button>
        ) : null}
      </form>

      {consulta.isError ? (
        <div role="alert" className="rounded-md bg-error-fondo px-4 py-3 text-sm text-error">
          {mensajeDeError(consulta.error)}
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <div
            role="region"
            aria-label="Bolsa de servicios"
            tabIndex={0}
            className="rounded-md border outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            <Table aria-busy={consulta.isFetching}>
              <caption className="sr-only">Bolsa de servicios</caption>
              <TableHeader className="bg-muted">
                <TableRow className="hover:bg-transparent">
                  <TableHead className="h-9 px-3 text-xs font-semibold">OT</TableHead>
                  <TableHead className="h-9 px-3 text-xs font-semibold">Código de acta</TableHead>
                  <TableHead className="h-9 px-3 text-xs font-semibold">Instalación</TableHead>
                  <TableHead className="h-9 px-3 text-xs font-semibold">Actividad</TableHead>
                  <TableHead className="h-9 px-3 text-xs font-semibold">Base</TableHead>
                  <TableHead className="h-9 px-3 text-xs font-semibold">Estado</TableHead>
                  <TableHead className="h-9 px-3 text-xs font-semibold">Fecha límite</TableHead>
                  <TableHead className="h-9 px-3 text-right text-xs font-semibold">
                    Reprog.
                  </TableHead>
                  <TableHead className="h-9 px-3 text-xs font-semibold">Homologación</TableHead>
                  <TableHead className="h-9 px-3 text-xs font-semibold" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {consulta.isLoading ? (
                  Array.from({ length: 8 }, (_, fila) => (
                    <TableRow key={fila} className="hover:bg-transparent">
                      {Array.from({ length: 10 }, (_, celda) => (
                        <TableCell key={celda} className="px-3">
                          <Skeleton className="h-4 w-full max-w-28" />
                        </TableCell>
                      ))}
                    </TableRow>
                  ))
                ) : datos.length === 0 ? (
                  <TableRow className="hover:bg-transparent">
                    <TableCell
                      colSpan={10}
                      className="px-3 py-10 text-center text-muted-foreground"
                    >
                      No hay servicios con estos filtros.
                    </TableCell>
                  </TableRow>
                ) : (
                  datos.map((servicio) => (
                    <TableRow
                      key={servicio.id}
                      className={cn('hover:bg-accent/60', servicio.anuladoEn && 'opacity-60')}
                    >
                      <TableCell className="cifras px-3 font-medium">
                        <Link
                          to="/servicios/$servicioId"
                          params={{ servicioId: String(servicio.id) }}
                          className="text-primary underline-offset-2 hover:underline focus-visible:underline"
                          aria-label={`Ver ficha de la OT ${servicio.ot}`}
                        >
                          {servicio.ot}
                        </Link>
                      </TableCell>
                      <TableCell className="cifras px-3 text-xs">{servicio.codigoActa}</TableCell>
                      <TableCell className="px-3">
                        <span className="cifras font-medium">{servicio.instalacion.numero}</span>
                        <span className="block text-xs text-muted-foreground">
                          {servicio.instalacion.razonSocial}
                        </span>
                      </TableCell>
                      <TableCell className="px-3">{servicio.actividad.codigo}</TableCell>
                      <TableCell className="px-3">{servicio.base.nombre}</TableCell>
                      <TableCell className="px-3">
                        <EstadoBadge estado={servicio.estado} />
                      </TableCell>
                      <TableCell className="px-3">
                        <SemaforoLimite servicio={servicio} />
                      </TableCell>
                      <TableCell className="cifras px-3 text-right">
                        {servicio.reprogramaciones}
                      </TableCell>
                      <TableCell className="px-3">
                        <HomologacionCelda servicio={servicio} />
                      </TableCell>
                      <TableCell className="px-3 text-right whitespace-nowrap">
                        <AccionesFila servicio={servicio} operar={operar} onAccion={abrirAccion} />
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
