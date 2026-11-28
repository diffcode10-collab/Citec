import { zodResolver } from '@hookform/resolvers/zod';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { ESTADOS_SERVICIO, type EstadoServicio } from '@citec/shared';
import {
  CircleAlertIcon,
  LoaderCircleIcon,
  MoreHorizontalIcon,
  PlusIcon,
  SearchIcon,
  ShieldCheckIcon,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { EstadoBadge, VencidoBadge } from '@/components/estado-badge';
import { MotivoDialog } from '@/components/motivo-dialog';
import { PageHeader } from '@/components/page-header';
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { api, mensajeDeError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import {
  useActividades,
  useBases,
  useCatalogoItems,
  useCondicionesHorarias,
  useCuadrillas,
  type CatalogoItem,
} from '@/lib/datos';
import { formatearFecha, formatearFechaHora, hoyISO } from '@/lib/formato';
import { puedeOperar } from '@/lib/permisos';
import { cn } from '@/lib/utils';

// ───────────── Tipos (reflejan el contrato de /api/servicios) ─────────────

type EstadoHomologacion = 'PENDIENTE' | 'EN_TRAMITE' | 'APROBADA';

interface RefCorta {
  id: number;
  codigo: string;
  nombre: string;
}

interface ServicioLista {
  id: number;
  ot: string;
  baseId: number;
  codigoActa: string;
  estado: EstadoServicio;
  fechaAsignacion: string;
  fechaLimite: string;
  requiereHomologacion: boolean;
  estadoHomologacion: EstadoHomologacion | null;
  reprogramaciones: number;
  cuadrillaId: number | null;
  fechaProgramada: string | null;
  anuladoEn: string | null;
  instalacion: { id: number; numero: string; razonSocial: string };
  base: RefCorta;
  actividad: RefCorta;
}

interface HistorialEntrada {
  id: number;
  tipo: string;
  comentario: string | null;
  antes: unknown;
  despues: unknown;
  fecha: string;
  motivo: RefCorta | null;
  usuario: { id: number; nombre: string } | null;
}

interface ServicioDetalle extends ServicioLista {
  tanqueId: number | null;
  codigoServicioId: number | null;
  activoActaId: number | null;
  condicionHorariaId: number | null;
  ingenieroSolgas: string | null;
  indicaciones: string | null;
  observaciones: string | null;
  motivoAnulacion: string | null;
  creadoEn: string;
  actualizadoEn: string;
  tanque: { id: number; serie: string; capacidadGal: string } | null;
  codigoServicio: RefCorta | null;
  activoActa: RefCorta | null;
  condicionHoraria: {
    id: number;
    codigo: string;
    nombre: string;
    recargoPorcentaje: string;
  } | null;
  cuadrilla: RefCorta | null;
  historial: HistorialEntrada[];
}

interface PaginaBolsa {
  total: number;
  pagina: number;
  porPagina: number;
  datos: ServicioLista[];
}

interface InstalacionPicker {
  id: number;
  numero: string;
  razonSocial: string;
  baseId: number;
}

interface TanquePicker {
  id: number;
  serie: string;
  capacidadGal: string;
  activo: boolean;
}

interface InstalacionDetallePicker {
  id: number;
  numero: string;
  razonSocial: string;
  tanques: TanquePicker[];
}

/** Referencia mínima del servicio que necesitan los diálogos de acción. */
interface ServicioRef {
  id: number;
  baseId: number;
  ot: string;
}

type AccionTipo = 'reprogramar' | 'cancelar' | 'reasignar' | 'anular';

const TODAS = '__todas__';
const TODOS = '__todos__';
const SIN = '__sin__';
const POR_PAGINA = 25;

const ETIQUETA_ESTADO: Record<EstadoServicio, string> = {
  PENDIENTE: 'Pendiente',
  PROGRAMADO: 'Programado',
  REPROGRAMADO: 'Reprogramado',
  EJECUTADO: 'Ejecutado',
  OBSERVADO: 'Observado',
  CANCELADO: 'Cancelado',
};

const ETIQUETA_HOMOLOGACION: Record<EstadoHomologacion, string> = {
  PENDIENTE: 'Pendiente',
  EN_TRAMITE: 'En trámite',
  APROBADA: 'Aprobada',
};

const ETIQUETA_HISTORIAL: Record<string, string> = {
  CREACION: 'Creación',
  REPROGRAMACION: 'Reprogramación',
  CANCELACION: 'Cancelación',
  REASIGNACION: 'Reasignación',
  ANULACION: 'Anulación',
};

/** Estados en los que ya no se puede reprogramar, cancelar ni reasignar (coincide con la API). */
const ESTADOS_CERRADOS: EstadoServicio[] = ['EJECUTADO', 'CANCELADO'];

function esActionable(servicio: { estado: EstadoServicio; anuladoEn: string | null }): boolean {
  return servicio.anuladoEn === null && !ESTADOS_CERRADOS.includes(servicio.estado);
}

/** Días calendario entre hoy (Lima) y la fecha límite. Negativo si ya venció. */
function diasHastaLimite(fechaLimite: string): number {
  const limite = Date.parse(`${fechaLimite.slice(0, 10)}T00:00:00.000Z`);
  const hoy = Date.parse(`${hoyISO()}T00:00:00.000Z`);
  if (Number.isNaN(limite) || Number.isNaN(hoy)) return Number.NaN;
  return Math.round((limite - hoy) / 86_400_000);
}

// ───────────── Semáforo de fecha límite ─────────────

function SemaforoLimite({ servicio }: { servicio: ServicioLista }) {
  const dias = diasHastaLimite(servicio.fechaLimite);
  const vigente = esActionable(servicio);
  return (
    <span className="flex items-center gap-2 whitespace-nowrap">
      <span className="cifras">{formatearFecha(servicio.fechaLimite)}</span>
      {vigente && !Number.isNaN(dias) && dias < 0 ? (
        <VencidoBadge dias={Math.abs(dias)} />
      ) : vigente && !Number.isNaN(dias) && dias <= 3 ? (
        <span
          className="inline-flex items-center gap-1 text-xs text-advertencia"
          title={dias === 0 ? 'Vence hoy' : `Vence en ${dias} ${dias === 1 ? 'día' : 'días'}`}
        >
          <CircleAlertIcon aria-hidden="true" className="size-3.5" />
          {dias === 0 ? 'Hoy' : `${dias}\u00A0d`}
        </span>
      ) : null}
    </span>
  );
}

function HomologacionCelda({ servicio }: { servicio: ServicioLista }) {
  if (!servicio.requiereHomologacion) {
    return <span className="text-muted-foreground">—</span>;
  }
  const estado = servicio.estadoHomologacion;
  return (
    <Badge variant="outline" className="gap-1">
      <ShieldCheckIcon aria-hidden="true" className="size-3" />
      {estado ? ETIQUETA_HOMOLOGACION[estado] : 'Requerida'}
    </Badge>
  );
}

// ───────────── Selector de instalación (búsqueda + lista) ─────────────

function SelectorInstalacion({
  seleccionada,
  onSeleccionar,
  disabled,
}: {
  seleccionada: InstalacionPicker | null;
  onSeleccionar: (instalacion: InstalacionPicker | null) => void;
  disabled?: boolean;
}) {
  const [texto, setTexto] = useState('');
  const [busqueda, setBusqueda] = useState('');

  useEffect(() => {
    const id = setTimeout(() => setBusqueda(texto.trim()), 250);
    return () => clearTimeout(id);
  }, [texto]);

  const consulta = useQuery({
    queryKey: ['instalaciones', 'picker', busqueda],
    queryFn: () =>
      api.get<{ total: number; datos: InstalacionPicker[] }>('/instalaciones', {
        query: { q: busqueda || undefined, activo: true, porPagina: 8 },
      }),
    enabled: !disabled,
    placeholderData: keepPreviousData,
  });

  const resultados = consulta.data?.datos ?? [];

  return (
    <div className="flex flex-col gap-2">
      {seleccionada ? (
        <div className="flex items-center justify-between gap-2 rounded-md border bg-muted px-3 py-2">
          <span className="min-w-0 text-sm">
            <span className="cifras font-medium">{seleccionada.numero}</span> ·{' '}
            {seleccionada.razonSocial}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={disabled}
            onClick={() => onSeleccionar(null)}
          >
            Cambiar
          </Button>
        </div>
      ) : (
        <>
          <div className="relative">
            <SearchIcon
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              type="search"
              value={texto}
              onChange={(evento) => setTexto(evento.target.value)}
              placeholder="Busca por número o razón social"
              autoComplete="off"
              disabled={disabled}
              className="pl-8"
            />
          </div>
          <div className="max-h-48 overflow-y-auto rounded-md border">
            {consulta.isLoading ? (
              <p className="px-3 py-2 text-sm text-muted-foreground">Cargando…</p>
            ) : consulta.isError ? (
              <p className="px-3 py-2 text-sm text-error">{mensajeDeError(consulta.error)}</p>
            ) : resultados.length === 0 ? (
              <p className="px-3 py-2 text-sm text-muted-foreground">
                No hay instalaciones que coincidan.
              </p>
            ) : (
              <ul>
                {resultados.map((instalacion) => (
                  <li key={instalacion.id}>
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => onSeleccionar(instalacion)}
                      className="flex w-full flex-col items-start gap-0.5 px-3 py-2 text-left text-sm hover:bg-accent/60 focus-visible:bg-accent/60 focus-visible:outline-none"
                    >
                      <span className="cifras font-medium">{instalacion.numero}</span>
                      <span className="text-xs text-muted-foreground">
                        {instalacion.razonSocial}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </div>
  );
}

// ───────────── Registro de servicio ─────────────

const esquemaRegistrar = z.object({
  ot: z
    .string()
    .trim()
    .regex(/^\d{8}$/, 'La OT debe tener exactamente 8 dígitos'),
  instalacionId: z.string().min(1, 'Elige la instalación'),
  actividadId: z.string().min(1, 'Elige la actividad'),
  tanqueId: z.string(),
  fechaLimite: z.string().min(1, 'Indica la fecha límite'),
  condicionHorariaId: z.string(),
  ingenieroSolgas: z.string().trim().max(120),
  requiereHomologacion: z.enum(['true', 'false']),
  estadoHomologacion: z.enum(['PENDIENTE', 'EN_TRAMITE', 'APROBADA']),
  indicaciones: z.string().trim().max(2000),
  observaciones: z.string().trim().max(2000),
});
type ValoresRegistrar = z.infer<typeof esquemaRegistrar>;

function DialogoRegistrar({ onCerrar }: { onCerrar: () => void }) {
  const queryClient = useQueryClient();
  const actividades = useActividades();
  const condiciones = useCondicionesHorarias();

  const [instalacion, setInstalacion] = useState<InstalacionPicker | null>(null);

  const form = useForm<ValoresRegistrar>({
    resolver: zodResolver(esquemaRegistrar),
    defaultValues: {
      ot: '',
      instalacionId: '',
      actividadId: '',
      tanqueId: SIN,
      fechaLimite: '',
      condicionHorariaId: SIN,
      ingenieroSolgas: '',
      requiereHomologacion: 'false',
      estadoHomologacion: 'PENDIENTE',
      indicaciones: '',
      observaciones: '',
    },
  });

  const requiereHomologacion = form.watch('requiereHomologacion');
  const actividadId = form.watch('actividadId');
  const actividadSel = (actividades.data ?? []).find((a) => String(a.id) === actividadId) ?? null;

  const detalle = useQuery({
    queryKey: ['instalacion', instalacion?.id, 'tanques'],
    queryFn: () => api.get<InstalacionDetallePicker>(`/instalaciones/${instalacion?.id}`),
    enabled: instalacion !== null,
  });
  const tanques = (detalle.data?.tanques ?? []).filter((t) => t.activo);

  function seleccionarInstalacion(valor: InstalacionPicker | null) {
    setInstalacion(valor);
    form.setValue('instalacionId', valor ? String(valor.id) : '', { shouldValidate: true });
    form.setValue('tanqueId', SIN);
  }

  async function enviar(valores: ValoresRegistrar) {
    const cuerpo = {
      ot: valores.ot,
      instalacionId: Number(valores.instalacionId),
      actividadId: Number(valores.actividadId),
      tanqueId: valores.tanqueId === SIN ? undefined : Number(valores.tanqueId),
      fechaLimite: valores.fechaLimite,
      condicionHorariaId:
        valores.condicionHorariaId === SIN ? undefined : Number(valores.condicionHorariaId),
      ingenieroSolgas: valores.ingenieroSolgas || undefined,
      requiereHomologacion: valores.requiereHomologacion === 'true',
      estadoHomologacion:
        valores.requiereHomologacion === 'true' ? valores.estadoHomologacion : undefined,
      indicaciones: valores.indicaciones || undefined,
      observaciones: valores.observaciones || undefined,
    };
    try {
      await api.post('/servicios', cuerpo);
      toast.success('Servicio registrado');
      await queryClient.invalidateQueries({ queryKey: ['servicios'] });
      onCerrar();
    } catch (error) {
      toast.error(mensajeDeError(error));
    }
  }

  const enviando = form.formState.isSubmitting;
  const serieObligatoria = actividadSel?.usaSerieTanque === true;

  return (
    <Dialog open onOpenChange={(abierto) => (abierto || enviando ? undefined : onCerrar())}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Registrar servicio</DialogTitle>
          <DialogDescription>
            La OT de Solgas tiene 8 dígitos. El código de acta se arma con los catálogos de la
            actividad.
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form
            onSubmit={(evento) => void form.handleSubmit(enviar)(evento)}
            noValidate
            className="flex flex-col gap-4"
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                control={form.control}
                name="ot"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>OT</FormLabel>
                    <FormControl>
                      <Input
                        inputMode="numeric"
                        autoComplete="off"
                        maxLength={8}
                        placeholder="12345678"
                        disabled={enviando}
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="fechaLimite"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Fecha límite</FormLabel>
                    <FormControl>
                      <Input type="date" disabled={enviando} {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>

            <FormField
              control={form.control}
              name="instalacionId"
              render={() => (
                <FormItem>
                  <FormLabel>Instalación</FormLabel>
                  <SelectorInstalacion
                    seleccionada={instalacion}
                    onSeleccionar={seleccionarInstalacion}
                    disabled={enviando}
                  />
                  <FormMessage />
                </FormItem>
              )}
            />

            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                control={form.control}
                name="actividadId"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Actividad</FormLabel>
                    <Select
                      value={field.value}
                      onValueChange={field.onChange}
                      disabled={enviando || actividades.isLoading}
                    >
                      <FormControl>
                        <SelectTrigger className="w-full">
                          <SelectValue placeholder="Elige la actividad" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {(actividades.data ?? []).map((actividad) => (
                          <SelectItem key={actividad.id} value={String(actividad.id)}>
                            {actividad.codigo} · {actividad.nombre}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="tanqueId"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Tanque</FormLabel>
                    <Select
                      value={field.value}
                      onValueChange={field.onChange}
                      disabled={enviando || instalacion === null}
                    >
                      <FormControl>
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value={SIN}>Sin tanque</SelectItem>
                        {tanques.map((tanque) => (
                          <SelectItem key={tanque.id} value={String(tanque.id)}>
                            {tanque.serie} · {tanque.capacidadGal} gal
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormDescription>
                      {instalacion === null
                        ? 'Elige primero la instalación.'
                        : serieObligatoria
                          ? 'Esta actividad usa la serie del tanque: indícalo.'
                          : 'Opcional.'}
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                control={form.control}
                name="condicionHorariaId"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Condición horaria</FormLabel>
                    <Select value={field.value} onValueChange={field.onChange} disabled={enviando}>
                      <FormControl>
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value={SIN}>Sin indicar</SelectItem>
                        {(condiciones.data ?? []).map((condicion) => (
                          <SelectItem key={condicion.id} value={String(condicion.id)}>
                            {condicion.nombre}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="ingenieroSolgas"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Ingeniero de Solgas</FormLabel>
                    <FormControl>
                      <Input autoComplete="off" disabled={enviando} {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                control={form.control}
                name="requiereHomologacion"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>¿Requiere homologación?</FormLabel>
                    <Select value={field.value} onValueChange={field.onChange} disabled={enviando}>
                      <FormControl>
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="false">No</SelectItem>
                        <SelectItem value="true">Sí</SelectItem>
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
              {requiereHomologacion === 'true' ? (
                <FormField
                  control={form.control}
                  name="estadoHomologacion"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Estado de homologación</FormLabel>
                      <Select
                        value={field.value}
                        onValueChange={field.onChange}
                        disabled={enviando}
                      >
                        <FormControl>
                          <SelectTrigger className="w-full">
                            <SelectValue />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          <SelectItem value="PENDIENTE">Pendiente</SelectItem>
                          <SelectItem value="EN_TRAMITE">En trámite</SelectItem>
                          <SelectItem value="APROBADA">Aprobada</SelectItem>
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              ) : null}
            </div>

            <FormField
              control={form.control}
              name="indicaciones"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Indicaciones</FormLabel>
                  <FormControl>
                    <Textarea rows={2} maxLength={2000} disabled={enviando} {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="observaciones"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Observaciones</FormLabel>
                  <FormControl>
                    <Textarea rows={2} maxLength={2000} disabled={enviando} {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <DialogFooter className="mt-1">
              <Button type="button" variant="outline" disabled={enviando} onClick={onCerrar}>
                Cancelar
              </Button>
              <Button type="submit" disabled={enviando}>
                {enviando ? <LoaderCircleIcon className="animate-spin" aria-hidden="true" /> : null}
                Registrar servicio
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

// ───────────── Selector de motivo (catálogo) ─────────────

function SelectMotivo({
  valor,
  onCambiar,
  motivos,
  cargando,
  disabled,
}: {
  valor: string;
  onCambiar: (valor: string) => void;
  motivos: CatalogoItem[];
  cargando: boolean;
  disabled?: boolean;
}) {
  return (
    <Select value={valor} onValueChange={onCambiar} disabled={disabled || cargando}>
      <SelectTrigger className="w-full">
        <SelectValue placeholder={cargando ? 'Cargando motivos…' : 'Elige el motivo'} />
      </SelectTrigger>
      <SelectContent>
        {motivos.map((motivo) => (
          <SelectItem key={motivo.id} value={String(motivo.id)}>
            {motivo.nombre}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

// ───────────── Diálogo: reprogramar ─────────────

const esquemaReprogramar = z.object({
  fechaProgramada: z.string().min(1, 'Indica la nueva fecha'),
  motivoId: z.string().min(1, 'Elige el motivo'),
  comentario: z.string().trim().max(500),
});
type ValoresReprogramar = z.infer<typeof esquemaReprogramar>;

function DialogoReprogramar({
  servicio,
  onCerrar,
}: {
  servicio: ServicioRef;
  onCerrar: () => void;
}) {
  const queryClient = useQueryClient();
  const motivos = useCatalogoItems('MOTIVO_REPROGRAMACION');
  const form = useForm<ValoresReprogramar>({
    resolver: zodResolver(esquemaReprogramar),
    defaultValues: { fechaProgramada: '', motivoId: '', comentario: '' },
  });

  async function enviar(valores: ValoresReprogramar) {
    try {
      await api.post(`/servicios/${servicio.id}/reprogramar`, {
        fechaProgramada: valores.fechaProgramada,
        motivoId: Number(valores.motivoId),
        comentario: valores.comentario || undefined,
      });
      toast.success('Servicio reprogramado');
      await queryClient.invalidateQueries({ queryKey: ['servicios'] });
      await queryClient.invalidateQueries({ queryKey: ['servicio', servicio.id] });
      onCerrar();
    } catch (error) {
      toast.error(mensajeDeError(error));
    }
  }

  const enviando = form.formState.isSubmitting;

  return (
    <Dialog open onOpenChange={(abierto) => (abierto || enviando ? undefined : onCerrar())}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Reprogramar servicio</DialogTitle>
          <DialogDescription>
            OT {servicio.ot}. Suma una reprogramación al servicio.
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form
            onSubmit={(evento) => void form.handleSubmit(enviar)(evento)}
            noValidate
            className="flex flex-col gap-4"
          >
            <FormField
              control={form.control}
              name="fechaProgramada"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Nueva fecha programada</FormLabel>
                  <FormControl>
                    <Input type="date" min={hoyISO()} disabled={enviando} {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="motivoId"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Motivo</FormLabel>
                  <SelectMotivo
                    valor={field.value}
                    onCambiar={field.onChange}
                    motivos={motivos.data ?? []}
                    cargando={motivos.isLoading}
                    disabled={enviando}
                  />
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="comentario"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Comentario</FormLabel>
                  <FormControl>
                    <Textarea rows={3} maxLength={500} disabled={enviando} {...field} />
                  </FormControl>
                  <FormDescription>Opcional. Queda en la bitácora.</FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <DialogFooter className="mt-1">
              <Button type="button" variant="outline" disabled={enviando} onClick={onCerrar}>
                Cancelar
              </Button>
              <Button type="submit" disabled={enviando}>
                {enviando ? <LoaderCircleIcon className="animate-spin" aria-hidden="true" /> : null}
                Reprogramar
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

// ───────────── Diálogo: cancelar ─────────────

const esquemaCancelar = z.object({
  motivoId: z.string().min(1, 'Elige el motivo'),
  comentario: z.string().trim().max(500),
});
type ValoresCancelar = z.infer<typeof esquemaCancelar>;

function DialogoCancelar({ servicio, onCerrar }: { servicio: ServicioRef; onCerrar: () => void }) {
  const queryClient = useQueryClient();
  const motivos = useCatalogoItems('MOTIVO_CANCELACION');
  const form = useForm<ValoresCancelar>({
    resolver: zodResolver(esquemaCancelar),
    defaultValues: { motivoId: '', comentario: '' },
  });

  async function enviar(valores: ValoresCancelar) {
    try {
      await api.post(`/servicios/${servicio.id}/cancelar`, {
        motivoId: Number(valores.motivoId),
        comentario: valores.comentario || undefined,
      });
      toast.success('Servicio cancelado');
      await queryClient.invalidateQueries({ queryKey: ['servicios'] });
      await queryClient.invalidateQueries({ queryKey: ['servicio', servicio.id] });
      onCerrar();
    } catch (error) {
      toast.error(mensajeDeError(error));
    }
  }

  const enviando = form.formState.isSubmitting;

  return (
    <Dialog open onOpenChange={(abierto) => (abierto || enviando ? undefined : onCerrar())}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Cancelar servicio</DialogTitle>
          <DialogDescription>
            OT {servicio.ot}. El servicio pasa a «Cancelado». No se borra: queda en la bitácora.
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form
            onSubmit={(evento) => void form.handleSubmit(enviar)(evento)}
            noValidate
            className="flex flex-col gap-4"
          >
            <FormField
              control={form.control}
              name="motivoId"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Motivo</FormLabel>
                  <SelectMotivo
                    valor={field.value}
                    onCambiar={field.onChange}
                    motivos={motivos.data ?? []}
                    cargando={motivos.isLoading}
                    disabled={enviando}
                  />
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="comentario"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Comentario</FormLabel>
                  <FormControl>
                    <Textarea rows={3} maxLength={500} disabled={enviando} {...field} />
                  </FormControl>
                  <FormDescription>Opcional. Queda en la bitácora.</FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <DialogFooter className="mt-1">
              <Button type="button" variant="outline" disabled={enviando} onClick={onCerrar}>
                Volver
              </Button>
              <Button type="submit" variant="destructive" disabled={enviando}>
                {enviando ? <LoaderCircleIcon className="animate-spin" aria-hidden="true" /> : null}
                Cancelar servicio
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

// ───────────── Diálogo: reasignar ─────────────

const esquemaReasignar = z.object({
  cuadrillaId: z.string().min(1, 'Elige la cuadrilla'),
  motivoId: z.string().min(1, 'Elige el motivo'),
  comentario: z.string().trim().max(500),
});
type ValoresReasignar = z.infer<typeof esquemaReasignar>;

function DialogoReasignar({ servicio, onCerrar }: { servicio: ServicioRef; onCerrar: () => void }) {
  const queryClient = useQueryClient();
  const motivos = useCatalogoItems('MOTIVO_REASIGNACION');
  const cuadrillas = useCuadrillas(servicio.baseId);
  const form = useForm<ValoresReasignar>({
    resolver: zodResolver(esquemaReasignar),
    defaultValues: { cuadrillaId: '', motivoId: '', comentario: '' },
  });

  async function enviar(valores: ValoresReasignar) {
    try {
      await api.post(`/servicios/${servicio.id}/reasignar`, {
        cuadrillaId: Number(valores.cuadrillaId),
        motivoId: Number(valores.motivoId),
        comentario: valores.comentario || undefined,
      });
      toast.success('Servicio reasignado');
      await queryClient.invalidateQueries({ queryKey: ['servicios'] });
      await queryClient.invalidateQueries({ queryKey: ['servicio', servicio.id] });
      onCerrar();
    } catch (error) {
      toast.error(mensajeDeError(error));
    }
  }

  const enviando = form.formState.isSubmitting;
  const listaCuadrillas = cuadrillas.data ?? [];

  return (
    <Dialog open onOpenChange={(abierto) => (abierto || enviando ? undefined : onCerrar())}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Reasignar cuadrilla</DialogTitle>
          <DialogDescription>
            OT {servicio.ot}. Solo cuadrillas activas de la base del servicio.
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form
            onSubmit={(evento) => void form.handleSubmit(enviar)(evento)}
            noValidate
            className="flex flex-col gap-4"
          >
            <FormField
              control={form.control}
              name="cuadrillaId"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Cuadrilla</FormLabel>
                  <Select
                    value={field.value}
                    onValueChange={field.onChange}
                    disabled={enviando || cuadrillas.isLoading}
                  >
                    <FormControl>
                      <SelectTrigger className="w-full">
                        <SelectValue
                          placeholder={
                            cuadrillas.isLoading ? 'Cargando cuadrillas…' : 'Elige la cuadrilla'
                          }
                        />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {listaCuadrillas.map((cuadrilla) => (
                        <SelectItem key={cuadrilla.id} value={String(cuadrilla.id)}>
                          {cuadrilla.codigo}
                          {cuadrilla.nombre ? ` · ${cuadrilla.nombre}` : ''}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {!cuadrillas.isLoading && listaCuadrillas.length === 0 ? (
                    <FormDescription className="text-error">
                      Esta base no tiene cuadrillas activas.
                    </FormDescription>
                  ) : null}
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="motivoId"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Motivo</FormLabel>
                  <SelectMotivo
                    valor={field.value}
                    onCambiar={field.onChange}
                    motivos={motivos.data ?? []}
                    cargando={motivos.isLoading}
                    disabled={enviando}
                  />
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="comentario"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Comentario</FormLabel>
                  <FormControl>
                    <Textarea rows={3} maxLength={500} disabled={enviando} {...field} />
                  </FormControl>
                  <FormDescription>Opcional. Queda en la bitácora.</FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <DialogFooter className="mt-1">
              <Button type="button" variant="outline" disabled={enviando} onClick={onCerrar}>
                Cancelar
              </Button>
              <Button type="submit" disabled={enviando}>
                {enviando ? <LoaderCircleIcon className="animate-spin" aria-hidden="true" /> : null}
                Reasignar
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

// ───────────── Detalle del servicio ─────────────

function Dato({ etiqueta, valor }: { etiqueta: string; valor: string | null }) {
  return (
    <div>
      <p className="text-xs text-muted-foreground">{etiqueta}</p>
      <p className="text-sm">{valor || '—'}</p>
    </div>
  );
}

function SheetDetalle({
  servicioId,
  operar,
  onAccion,
  onCerrar,
}: {
  servicioId: number | null;
  operar: boolean;
  onAccion: (tipo: AccionTipo, servicio: ServicioRef) => void;
  onCerrar: () => void;
}) {
  const navigate = useNavigate();
  const consulta = useQuery({
    queryKey: ['servicio', servicioId],
    queryFn: () => api.get<ServicioDetalle>(`/servicios/${servicioId}`),
    enabled: servicioId !== null,
  });

  const servicio = consulta.data;
  const ref: ServicioRef | null = servicio
    ? { id: servicio.id, baseId: servicio.baseId, ot: servicio.ot }
    : null;
  const actionable = servicio ? esActionable(servicio) : false;

  return (
    <Sheet
      open={servicioId !== null}
      onOpenChange={(abierto) => (abierto ? undefined : onCerrar())}
    >
      <SheetContent side="right" className="w-full gap-0 overflow-y-auto sm:max-w-xl">
        <SheetHeader>
          <SheetTitle>{servicio ? `OT ${servicio.ot}` : 'Servicio'}</SheetTitle>
          <SheetDescription>{servicio?.codigoActa ?? 'Cargando…'}</SheetDescription>
        </SheetHeader>

        <div className="flex flex-col gap-5 p-4">
          {consulta.isLoading ? (
            <Skeleton className="h-40 w-full" />
          ) : consulta.isError ? (
            <p className="text-sm text-error">{mensajeDeError(consulta.error)}</p>
          ) : servicio ? (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <EstadoBadge estado={servicio.estado} />
                <Badge variant="outline">{servicio.base.nombre}</Badge>
                {servicio.anuladoEn ? <Badge variant="destructive">Anulado</Badge> : null}
                <HomologacionCelda servicio={servicio} />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <Dato
                  etiqueta="Instalación"
                  valor={`${servicio.instalacion.numero} · ${servicio.instalacion.razonSocial}`}
                />
                <Dato
                  etiqueta="Actividad"
                  valor={`${servicio.actividad.codigo} · ${servicio.actividad.nombre}`}
                />
                <Dato
                  etiqueta="Tanque"
                  valor={
                    servicio.tanque
                      ? `${servicio.tanque.serie} · ${servicio.tanque.capacidadGal} gal`
                      : null
                  }
                />
                <Dato
                  etiqueta="Código de servicio"
                  valor={servicio.codigoServicio?.nombre ?? null}
                />
                <Dato etiqueta="Activo del acta" valor={servicio.activoActa?.nombre ?? null} />
                <Dato
                  etiqueta="Condición horaria"
                  valor={servicio.condicionHoraria ? servicio.condicionHoraria.nombre : null}
                />
                <Dato
                  etiqueta="Fecha de asignación"
                  valor={formatearFecha(servicio.fechaAsignacion)}
                />
                <Dato etiqueta="Fecha límite" valor={formatearFecha(servicio.fechaLimite)} />
                <Dato
                  etiqueta="Fecha programada"
                  valor={servicio.fechaProgramada ? formatearFecha(servicio.fechaProgramada) : null}
                />
                <Dato etiqueta="Reprogramaciones" valor={String(servicio.reprogramaciones)} />
                <Dato
                  etiqueta="Cuadrilla"
                  valor={servicio.cuadrilla ? `${servicio.cuadrilla.codigo}` : null}
                />
                <Dato etiqueta="Ingeniero de Solgas" valor={servicio.ingenieroSolgas} />
              </div>
              {servicio.indicaciones ? (
                <Dato etiqueta="Indicaciones" valor={servicio.indicaciones} />
              ) : null}
              {servicio.observaciones ? (
                <Dato etiqueta="Observaciones" valor={servicio.observaciones} />
              ) : null}
              {servicio.motivoAnulacion ? (
                <Dato etiqueta="Motivo de anulación" valor={servicio.motivoAnulacion} />
              ) : null}

              {operar && ref ? (
                <>
                  <Separator />
                  <div className="flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={servicio.anuladoEn !== null}
                      onClick={() =>
                        void navigate({
                          to: '/servicios/$servicioId/prevalorizacion',
                          params: { servicioId: String(ref.id) },
                        })
                      }
                    >
                      Prevalorizar
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={!actionable}
                      onClick={() => onAccion('reprogramar', ref)}
                    >
                      Reprogramar
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={!actionable}
                      onClick={() => onAccion('reasignar', ref)}
                    >
                      Reasignar
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={!actionable}
                      onClick={() => onAccion('cancelar', ref)}
                    >
                      Cancelar
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="text-destructive hover:text-destructive"
                      disabled={servicio.anuladoEn !== null}
                      onClick={() => onAccion('anular', ref)}
                    >
                      Anular
                    </Button>
                  </div>
                </>
              ) : null}

              <Separator />

              <div>
                <h3 className="mb-2 font-semibold">Historial</h3>
                {servicio.historial.length === 0 ? (
                  <p className="text-sm text-muted-foreground">Sin movimientos todavía.</p>
                ) : (
                  <ol className="flex flex-col gap-3">
                    {servicio.historial.map((entrada) => (
                      <li key={entrada.id} className="border-l-2 border-border pl-3">
                        <p className="flex flex-wrap items-center gap-x-2 text-sm font-medium">
                          {ETIQUETA_HISTORIAL[entrada.tipo] ?? entrada.tipo}
                          <span className="text-xs font-normal text-muted-foreground">
                            {formatearFechaHora(entrada.fecha)}
                          </span>
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {entrada.usuario?.nombre ?? 'Sistema'}
                          {entrada.motivo ? ` · ${entrada.motivo.nombre}` : ''}
                        </p>
                        {entrada.comentario ? (
                          <p className="mt-0.5 text-sm">{entrada.comentario}</p>
                        ) : null}
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            </>
          ) : null}
        </div>
      </SheetContent>
    </Sheet>
  );
}

// ───────────── Acciones por fila ─────────────

function AccionesFila({
  servicio,
  onAccion,
}: {
  servicio: ServicioLista;
  onAccion: (tipo: AccionTipo, servicio: ServicioRef) => void;
}) {
  const navigate = useNavigate();
  const ref: ServicioRef = { id: servicio.id, baseId: servicio.baseId, ot: servicio.ot };
  const actionable = esActionable(servicio);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" aria-label={`Acciones de la OT ${servicio.ot}`}>
          <MoreHorizontalIcon aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem
          disabled={servicio.anuladoEn !== null}
          onSelect={() =>
            void navigate({
              to: '/servicios/$servicioId/prevalorizacion',
              params: { servicioId: String(servicio.id) },
            })
          }
        >
          Prevalorizar
        </DropdownMenuItem>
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
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// ───────────── Página ─────────────

export function PaginaBolsa() {
  const { usuario } = useAuth();
  const operar = puedeOperar(usuario?.rol);
  const queryClient = useQueryClient();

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

  const [registrar, setRegistrar] = useState(false);
  const [detalle, setDetalle] = useState<number | null>(null);
  const [accion, setAccion] = useState<{ tipo: AccionTipo; servicio: ServicioRef } | null>(null);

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
    setDetalle(null);
    setAccion({ tipo, servicio });
  }

  async function anular(motivo: string) {
    if (!accion) return;
    const { id } = accion.servicio;
    await api.post(`/servicios/${id}/anular`, { motivo });
    toast.success('Servicio anulado');
    await queryClient.invalidateQueries({ queryKey: ['servicios'] });
    await queryClient.invalidateQueries({ queryKey: ['servicio', id] });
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
            <Button onClick={() => setRegistrar(true)}>
              <PlusIcon aria-hidden="true" />
              Registrar servicio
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
                      <TableCell className="cifras px-3 font-medium">{servicio.ot}</TableCell>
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
                        <Button variant="ghost" size="sm" onClick={() => setDetalle(servicio.id)}>
                          Detalle
                        </Button>
                        {operar ? (
                          <AccionesFila servicio={servicio} onAccion={abrirAccion} />
                        ) : null}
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

      {registrar ? <DialogoRegistrar onCerrar={() => setRegistrar(false)} /> : null}

      <SheetDetalle
        servicioId={detalle}
        operar={operar}
        onAccion={abrirAccion}
        onCerrar={() => setDetalle(null)}
      />

      {accion?.tipo === 'reprogramar' ? (
        <DialogoReprogramar servicio={accion.servicio} onCerrar={() => setAccion(null)} />
      ) : null}
      {accion?.tipo === 'cancelar' ? (
        <DialogoCancelar servicio={accion.servicio} onCerrar={() => setAccion(null)} />
      ) : null}
      {accion?.tipo === 'reasignar' ? (
        <DialogoReasignar servicio={accion.servicio} onCerrar={() => setAccion(null)} />
      ) : null}

      <MotivoDialog
        abierto={accion?.tipo === 'anular'}
        onAbiertoChange={(abierto) => (abierto ? undefined : setAccion(null))}
        titulo="Anular servicio"
        descripcion="El servicio no se borra: queda anulado y el motivo se guarda en la bitácora."
        etiqueta="Motivo de la anulación"
        textoConfirmar="Anular"
        onConfirmar={anular}
      />
    </>
  );
}
