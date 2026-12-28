import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LoaderCircleIcon, PlusIcon, SearchIcon, UploadIcon } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { ActivoBadge } from '@/components/activo-badge';
import { crearColumnas, DataTable, type ColumnaTabla } from '@/components/data-table';
import { EliminarDialog, type ObjetivoEliminar } from '@/components/eliminar-dialog';
import { ImportarDialog } from '@/components/importar-dialog';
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { api, mensajeDeError } from '@/lib/api';
import type { ResultadoImportacion } from '@/lib/archivos';
import { useAuth } from '@/lib/auth';
import { useCatalogoItems, type RefCatalogo } from '@/lib/datos';
import { puedeAdministrar, puedeEliminar } from '@/lib/permisos';
import { DialogoImportarKit, SheetKitMateriales } from './kit-materiales';
import { SeccionPartidas } from './partidas/partidas';
import { SeccionPerfiles } from './partidas/perfiles';
import { SeccionReglasGrua } from './reglas-grua';

interface TarifaVigente {
  id: number;
  monto: string;
  moneda: 'USD' | 'PEN';
  vigenteDesde: string;
  vigenteHasta: string | null;
}

interface PartidaRef {
  id: number;
  codigo: string;
  descripcion: string;
  unidad: string;
  contractual: boolean;
  activo: boolean;
  tarifaVigente: TarifaVigente | null;
}

interface Vinculo {
  id: number;
  actividadId: number;
  partidaId: number;
  capacidadMinGal: string | null;
  capacidadMaxGal: string | null;
  cantidadSugerida: string;
  porTanque: boolean;
  obligatoria: boolean;
  activo: boolean;
  partida: PartidaRef;
}

interface Actividad {
  id: number;
  codigo: string;
  nombre: string;
  usaSerieTanque: boolean;
  orden: number;
  activo: boolean;
  codigoServicioId: number | null;
  activoActaId: number | null;
  codigoServicio: RefCatalogo | null;
  activoActa: RefCatalogo | null;
  partidasSugeridas: number;
  /** Filas activas del kit de materiales (REQ-063). */
  materialesKit: number;
}

interface ActividadDetalle {
  id: number;
  codigo: string;
  nombre: string;
  usaSerieTanque: boolean;
  activo: boolean;
  codigoServicio: RefCatalogo | null;
  activoActa: RefCatalogo | null;
  partidas: Vinculo[];
}

interface Partida {
  id: number;
  codigo: string;
  descripcion: string;
  unidad: string;
  activo: boolean;
}

/** `existentes` = `actualizadas` + `sinCambios` + `inactivadas`. */
interface ResultadoImportacionAyudaMemoria extends ResultadoImportacion {
  actualizadas: number;
  sinCambios: number;
  inactivadas: number;
}

type Estado = 'todos' | 'activos' | 'inactivos';
const PARAM_ACTIVO: Record<Estado, boolean | undefined> = {
  todos: undefined,
  activos: true,
  inactivos: false,
};
const SIN = '__sin__';

function rangoCapacidad(v: Vinculo): string {
  if (v.capacidadMinGal && v.capacidadMaxGal)
    return `${v.capacidadMinGal}–${v.capacidadMaxGal} gal`;
  if (v.capacidadMinGal) return `desde ${v.capacidadMinGal} gal`;
  if (v.capacidadMaxGal) return `hasta ${v.capacidadMaxGal} gal`;
  return 'Cualquier capacidad';
}

// ───────────── Alta / edición de actividad ─────────────

const esquemaActividad = z.object({
  codigo: z
    .string()
    .trim()
    .min(1, 'Indica el código')
    .max(30)
    .regex(/^[a-z0-9_-]+$/i, 'Solo letras sin tilde, números, guion y guion bajo'),
  nombre: z.string().trim().min(2, 'Indica el nombre').max(120),
  codigoServicioId: z.string(),
  activoActaId: z.string(),
  usaSerieTanque: z.enum(['true', 'false']),
  orden: z
    .string()
    .trim()
    .refine((v) => v === '' || /^\d{1,4}$/.test(v), 'El orden es un número de 0 a 9999'),
});
type ValoresActividad = z.infer<typeof esquemaActividad>;

function DialogoActividad({
  actividad,
  codigosServicio,
  activosActa,
  abierto,
  onAbiertoChange,
}: {
  actividad: Actividad | null;
  codigosServicio: RefCatalogo[];
  activosActa: RefCatalogo[];
  abierto: boolean;
  onAbiertoChange: (abierto: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const editando = actividad !== null;
  const form = useForm<ValoresActividad>({
    resolver: zodResolver(esquemaActividad),
    defaultValues: {
      codigo: '',
      nombre: '',
      codigoServicioId: SIN,
      activoActaId: SIN,
      usaSerieTanque: 'false',
      orden: '',
    },
  });

  useEffect(() => {
    if (abierto) {
      form.reset({
        codigo: actividad?.codigo ?? '',
        nombre: actividad?.nombre ?? '',
        codigoServicioId: actividad?.codigoServicioId ? String(actividad.codigoServicioId) : SIN,
        activoActaId: actividad?.activoActaId ? String(actividad.activoActaId) : SIN,
        usaSerieTanque: actividad ? (actividad.usaSerieTanque ? 'true' : 'false') : 'false',
        orden: actividad ? String(actividad.orden) : '',
      });
    }
  }, [abierto, actividad, form]);

  async function enviar(valores: ValoresActividad) {
    const cuerpo = {
      codigo: valores.codigo.toUpperCase(),
      nombre: valores.nombre,
      codigoServicioId: valores.codigoServicioId === SIN ? null : Number(valores.codigoServicioId),
      activoActaId: valores.activoActaId === SIN ? null : Number(valores.activoActaId),
      usaSerieTanque: valores.usaSerieTanque === 'true',
      orden: valores.orden === '' ? undefined : Number(valores.orden),
    };
    try {
      if (editando) {
        await api.patch(`/actividades/${actividad.id}`, cuerpo);
        toast.success('Actividad actualizada');
      } else {
        await api.post('/actividades', cuerpo);
        toast.success('Actividad creada');
      }
      await queryClient.invalidateQueries({ queryKey: ['actividades'] });
      onAbiertoChange(false);
    } catch (error) {
      toast.error(mensajeDeError(error));
    }
  }

  const enviando = form.formState.isSubmitting;

  return (
    <Dialog
      open={abierto}
      onOpenChange={(valor) => (enviando ? undefined : onAbiertoChange(valor))}
    >
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{editando ? 'Editar actividad' : 'Nueva actividad'}</DialogTitle>
          <DialogDescription>
            Las actividades principales alimentan la prevalorización del servicio.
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
                name="codigo"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Código</FormLabel>
                    <FormControl>
                      <Input
                        autoComplete="off"
                        autoCapitalize="characters"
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
                name="orden"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Orden</FormLabel>
                    <FormControl>
                      <Input
                        inputMode="numeric"
                        autoComplete="off"
                        placeholder="Al final"
                        disabled={enviando}
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>
            <FormField
              control={form.control}
              name="nombre"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Nombre</FormLabel>
                  <FormControl>
                    <Input autoComplete="off" disabled={enviando} {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                control={form.control}
                name="codigoServicioId"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Código de servicio</FormLabel>
                    <Select value={field.value} onValueChange={field.onChange} disabled={enviando}>
                      <FormControl>
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value={SIN}>Sin asignar</SelectItem>
                        {codigosServicio.map((item) => (
                          <SelectItem key={item.id} value={String(item.id)}>
                            {item.codigo} · {item.nombre}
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
                name="activoActaId"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Activo del acta</FormLabel>
                    <Select value={field.value} onValueChange={field.onChange} disabled={enviando}>
                      <FormControl>
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value={SIN}>Sin asignar</SelectItem>
                        {activosActa.map((item) => (
                          <SelectItem key={item.id} value={String(item.id)}>
                            {item.codigo} · {item.nombre}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>
            <FormField
              control={form.control}
              name="usaSerieTanque"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>¿Usa la serie del tanque en el código de acta?</FormLabel>
                  <Select value={field.value} onValueChange={field.onChange} disabled={enviando}>
                    <FormControl>
                      <SelectTrigger className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value="false">No</SelectItem>
                      <SelectItem value="true">
                        Sí (rotación, cambio de válvulas, recertificación)
                      </SelectItem>
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
            <DialogFooter className="mt-1">
              <Button
                type="button"
                variant="outline"
                disabled={enviando}
                onClick={() => onAbiertoChange(false)}
              >
                Cancelar
              </Button>
              <Button type="submit" disabled={enviando}>
                {enviando ? <LoaderCircleIcon className="animate-spin" aria-hidden="true" /> : null}
                {editando ? 'Guardar cambios' : 'Crear actividad'}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

// ───────────── Vínculo actividad ↔ partida (ayuda memoria) ─────────────

const esquemaVinculo = z
  .object({
    partidaId: z.string().min(1, 'Elige la partida'),
    capacidadMinGal: z
      .string()
      .trim()
      .refine((v) => v === '' || /^\d{1,8}(\.\d{1,2})?$/.test(v), 'Capacidad no válida'),
    capacidadMaxGal: z
      .string()
      .trim()
      .refine((v) => v === '' || /^\d{1,8}(\.\d{1,2})?$/.test(v), 'Capacidad no válida'),
    cantidadSugerida: z
      .string()
      .trim()
      .refine((v) => v === '' || /^\d{1,8}(\.\d{1,4})?$/.test(v), 'Cantidad no válida'),
    porTanque: z.enum(['true', 'false']),
    obligatoria: z.enum(['true', 'false']),
  })
  .refine(
    (v) =>
      v.capacidadMinGal === '' ||
      v.capacidadMaxGal === '' ||
      Number(v.capacidadMinGal) <= Number(v.capacidadMaxGal),
    { path: ['capacidadMaxGal'], message: 'La mínima no puede ser mayor que la máxima' },
  );
type ValoresVinculo = z.infer<typeof esquemaVinculo>;

function DialogoVinculo({
  actividadId,
  vinculo,
  partidas,
  onCerrar,
}: {
  actividadId: number;
  vinculo: Vinculo | null;
  partidas: Partida[];
  onCerrar: () => void;
}) {
  const queryClient = useQueryClient();
  const editando = vinculo !== null;
  const form = useForm<ValoresVinculo>({
    resolver: zodResolver(esquemaVinculo),
    defaultValues: {
      partidaId: '',
      capacidadMinGal: '',
      capacidadMaxGal: '',
      cantidadSugerida: '',
      porTanque: 'true',
      obligatoria: 'false',
    },
  });

  useEffect(() => {
    form.reset({
      partidaId: vinculo ? String(vinculo.partidaId) : '',
      capacidadMinGal: vinculo?.capacidadMinGal ?? '',
      capacidadMaxGal: vinculo?.capacidadMaxGal ?? '',
      cantidadSugerida: vinculo?.cantidadSugerida ?? '',
      porTanque: vinculo ? (vinculo.porTanque ? 'true' : 'false') : 'true',
      obligatoria: vinculo ? (vinculo.obligatoria ? 'true' : 'false') : 'false',
    });
  }, [vinculo, form]);

  async function enviar(valores: ValoresVinculo) {
    const comun = {
      capacidadMinGal: valores.capacidadMinGal || null,
      capacidadMaxGal: valores.capacidadMaxGal || null,
      cantidadSugerida: valores.cantidadSugerida || undefined,
      porTanque: valores.porTanque === 'true',
      obligatoria: valores.obligatoria === 'true',
    };
    try {
      if (editando) {
        await api.patch(`/actividades/partidas/${vinculo.id}`, comun);
        toast.success('Partida sugerida actualizada');
      } else {
        await api.post(`/actividades/${actividadId}/partidas`, {
          partidaId: Number(valores.partidaId),
          ...comun,
        });
        toast.success('Partida agregada a la ayuda memoria');
      }
      await queryClient.invalidateQueries({ queryKey: ['actividad', actividadId] });
      await queryClient.invalidateQueries({ queryKey: ['actividades'] });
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
          <DialogTitle>
            {editando ? 'Editar partida sugerida' : 'Agregar partida sugerida'}
          </DialogTitle>
          <DialogDescription>
            {editando
              ? `${vinculo.partida.codigo} · ${vinculo.partida.descripcion}`
              : 'Se sugerirá según la capacidad del tanque.'}
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form
            onSubmit={(evento) => void form.handleSubmit(enviar)(evento)}
            noValidate
            className="flex flex-col gap-4"
          >
            {editando ? null : (
              <FormField
                control={form.control}
                name="partidaId"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Partida</FormLabel>
                    <Select value={field.value} onValueChange={field.onChange} disabled={enviando}>
                      <FormControl>
                        <SelectTrigger className="w-full">
                          <SelectValue placeholder="Elige la partida" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {partidas.map((partida) => (
                          <SelectItem key={partida.id} value={String(partida.id)}>
                            {partida.codigo} · {partida.descripcion}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
            )}
            <div className="grid grid-cols-2 gap-3">
              <FormField
                control={form.control}
                name="capacidadMinGal"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Capacidad mín (gal)</FormLabel>
                    <FormControl>
                      <Input
                        inputMode="decimal"
                        autoComplete="off"
                        placeholder="Sin mínimo"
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
                name="capacidadMaxGal"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Capacidad máx (gal)</FormLabel>
                    <FormControl>
                      <Input
                        inputMode="decimal"
                        autoComplete="off"
                        placeholder="Sin máximo"
                        disabled={enviando}
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>
            <FormField
              control={form.control}
              name="cantidadSugerida"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Cantidad sugerida</FormLabel>
                  <FormControl>
                    <Input
                      inputMode="decimal"
                      autoComplete="off"
                      placeholder="1"
                      disabled={enviando}
                      {...field}
                    />
                  </FormControl>
                  <FormDescription>Si lo dejas vacío, se usa 1.</FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <div className="grid grid-cols-2 gap-3">
              <FormField
                control={form.control}
                name="porTanque"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Se cuenta</FormLabel>
                    <Select value={field.value} onValueChange={field.onChange} disabled={enviando}>
                      <FormControl>
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="true">Por tanque</SelectItem>
                        <SelectItem value="false">Por servicio</SelectItem>
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="obligatoria"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>¿Obligatoria?</FormLabel>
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
            </div>
            <DialogFooter className="mt-1">
              <Button type="button" variant="outline" disabled={enviando} onClick={onCerrar}>
                Cancelar
              </Button>
              <Button type="submit" disabled={enviando}>
                {enviando ? <LoaderCircleIcon className="animate-spin" aria-hidden="true" /> : null}
                {editando ? 'Guardar' : 'Agregar'}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

function FilaVinculo({
  vinculo,
  admin,
  onEditar,
  onQuitar,
}: {
  vinculo: Vinculo;
  admin: boolean;
  onEditar: () => void;
  onQuitar: () => void;
}) {
  return (
    <li className="flex items-start justify-between gap-3 rounded-md border p-3">
      <div className="min-w-0">
        <p className="font-medium">
          <span className="cifras">{vinculo.partida.codigo}</span> · {vinculo.partida.descripcion}
        </p>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
          <span>{rangoCapacidad(vinculo)}</span>
          <span>·</span>
          <span>Cantidad {vinculo.cantidadSugerida}</span>
          <span>·</span>
          <span>{vinculo.porTanque ? 'por tanque' : 'por servicio'}</span>
          {vinculo.obligatoria ? <Badge variant="secondary">Obligatoria</Badge> : null}
          {vinculo.partida.tarifaVigente ? (
            <span className="cifras">
              {vinculo.partida.tarifaVigente.moneda} {vinculo.partida.tarifaVigente.monto}
            </span>
          ) : (
            <span className="text-error">Sin tarifa vigente</span>
          )}
        </p>
      </div>
      {admin ? (
        <div className="flex shrink-0 gap-1">
          <Button variant="ghost" size="sm" onClick={onEditar}>
            Editar
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="text-destructive hover:text-destructive"
            onClick={onQuitar}
          >
            Quitar
          </Button>
        </div>
      ) : null}
    </li>
  );
}

function SheetAyudaMemoria({
  actividadId,
  admin,
  onCerrar,
}: {
  actividadId: number | null;
  admin: boolean;
  onCerrar: () => void;
}) {
  const queryClient = useQueryClient();
  const detalle = useQuery({
    queryKey: ['actividad', actividadId],
    queryFn: () => api.get<ActividadDetalle>(`/actividades/${actividadId}`),
    enabled: actividadId !== null,
  });

  const partidas = useQuery({
    queryKey: ['partidas', { activo: true }],
    queryFn: () => api.get<Partida[]>('/partidas', { query: { activo: true } }),
    enabled: actividadId !== null && admin,
  });

  const [capacidad, setCapacidad] = useState('');
  const [capacidadAplicada, setCapacidadAplicada] = useState<string | null>(null);
  const [vinculo, setVinculo] = useState<{ abierto: boolean; vinculo: Vinculo | null }>({
    abierto: false,
    vinculo: null,
  });
  const [quitar, setQuitar] = useState<Vinculo | null>(null);

  useEffect(() => {
    setCapacidad('');
    setCapacidadAplicada(null);
  }, [actividadId]);

  const sugerencias = useQuery({
    queryKey: ['actividad', actividadId, 'sugerencias', capacidadAplicada],
    queryFn: () =>
      api.get<Vinculo[]>(`/actividades/${actividadId}/sugerencias`, {
        query: { capacidadGal: capacidadAplicada ?? undefined },
      }),
    enabled: actividadId !== null && capacidadAplicada !== null,
  });

  const mutacionQuitar = useMutation({
    mutationFn: (datos: { vinculo: Vinculo; motivo: string }) =>
      api.post(`/actividades/partidas/${datos.vinculo.id}/quitar`, { motivo: datos.motivo }),
    onSuccess: async () => {
      toast.success('Partida quitada de la ayuda memoria');
      await queryClient.invalidateQueries({ queryKey: ['actividad', actividadId] });
      await queryClient.invalidateQueries({ queryKey: ['actividades'] });
      setQuitar(null);
    },
    onError: (error) => toast.error(mensajeDeError(error)),
  });

  const actividad = detalle.data;
  const listaBase = actividad?.partidas ?? [];
  const lista = capacidadAplicada !== null ? (sugerencias.data ?? []) : listaBase;

  return (
    <Sheet
      open={actividadId !== null}
      onOpenChange={(abierto) => (abierto ? undefined : onCerrar())}
    >
      <SheetContent side="right" className="w-full gap-0 overflow-y-auto sm:max-w-xl">
        <SheetHeader>
          <SheetTitle>
            {actividad ? `${actividad.codigo} · ${actividad.nombre}` : 'Actividad'}
          </SheetTitle>
          <SheetDescription>Ayuda memoria: partidas sugeridas por capacidad.</SheetDescription>
        </SheetHeader>

        <div className="flex flex-col gap-4 p-4">
          {detalle.isLoading ? (
            <Skeleton className="h-40 w-full" />
          ) : detalle.isError ? (
            <p className="text-sm text-error">{mensajeDeError(detalle.error)}</p>
          ) : actividad ? (
            <>
              <div className="flex flex-wrap items-center gap-2">
                {actividad.codigoServicio ? (
                  <Badge variant="outline">Servicio: {actividad.codigoServicio.codigo}</Badge>
                ) : null}
                {actividad.activoActa ? (
                  <Badge variant="outline">Activo: {actividad.activoActa.codigo}</Badge>
                ) : null}
                {actividad.usaSerieTanque ? (
                  <Badge variant="secondary">Usa serie de tanque</Badge>
                ) : null}
              </div>

              <div className="rounded-md border p-3">
                <Label htmlFor="sugerencia-capacidad" className="text-sm font-medium">
                  Probar por capacidad de tanque
                </Label>
                <form
                  className="mt-2 flex items-end gap-2"
                  onSubmit={(evento) => {
                    evento.preventDefault();
                    setCapacidadAplicada(capacidad.trim() === '' ? null : capacidad.trim());
                  }}
                >
                  <Input
                    id="sugerencia-capacidad"
                    inputMode="decimal"
                    value={capacidad}
                    onChange={(evento) => setCapacidad(evento.target.value)}
                    placeholder="Ej. 500"
                    className="w-40"
                  />
                  <Button type="submit" variant="outline">
                    <SearchIcon aria-hidden="true" />
                    Filtrar
                  </Button>
                  {capacidadAplicada !== null ? (
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() => {
                        setCapacidad('');
                        setCapacidadAplicada(null);
                      }}
                    >
                      Ver todas
                    </Button>
                  ) : null}
                </form>
                {capacidadAplicada !== null ? (
                  <p className="mt-2 text-xs text-muted-foreground">
                    Partidas que aplican a {capacidadAplicada} gal.
                  </p>
                ) : null}
              </div>

              <Separator />

              <div className="flex items-center justify-between">
                <h3 className="font-semibold">
                  Partidas sugeridas {capacidadAplicada === null ? `(${listaBase.length})` : ''}
                </h3>
                {admin ? (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setVinculo({ abierto: true, vinculo: null })}
                  >
                    <PlusIcon aria-hidden="true" />
                    Agregar partida
                  </Button>
                ) : null}
              </div>

              {capacidadAplicada !== null && sugerencias.isLoading ? (
                <Skeleton className="h-24 w-full" />
              ) : lista.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  {capacidadAplicada !== null
                    ? 'Ninguna partida aplica a esa capacidad.'
                    : 'Esta actividad todavía no tiene partidas sugeridas.'}
                </p>
              ) : (
                <ul className="flex flex-col gap-2">
                  {lista.map((v) => (
                    <FilaVinculo
                      key={v.id}
                      vinculo={v}
                      admin={admin && capacidadAplicada === null}
                      onEditar={() => setVinculo({ abierto: true, vinculo: v })}
                      onQuitar={() => setQuitar(v)}
                    />
                  ))}
                </ul>
              )}
            </>
          ) : null}
        </div>

        {vinculo.abierto && actividadId !== null ? (
          <DialogoVinculo
            actividadId={actividadId}
            vinculo={vinculo.vinculo}
            partidas={partidas.data ?? []}
            onCerrar={() => setVinculo({ abierto: false, vinculo: null })}
          />
        ) : null}

        <MotivoDialog
          abierto={quitar !== null}
          onAbiertoChange={(abierto) => (abierto ? undefined : setQuitar(null))}
          titulo="Quitar partida sugerida"
          descripcion="La partida se retira de la ayuda memoria. No se borra: queda en la bitácora."
          textoConfirmar="Quitar"
          onConfirmar={async (motivo) => {
            if (quitar) await mutacionQuitar.mutateAsync({ vinculo: quitar, motivo });
          }}
        />
      </SheetContent>
    </Sheet>
  );
}

// ───────────── Importación de la ayuda memoria desde Excel ─────────────

function DialogoImportarAyudaMemoria({ onCerrar }: { onCerrar: () => void }) {
  const queryClient = useQueryClient();
  return (
    <ImportarDialog<ResultadoImportacionAyudaMemoria>
      titulo="Importar ayuda memoria"
      descripcion="Una fila por actividad y partida. Si la actividad aún no tiene la partida, se agrega; si ya la tiene, se actualizan su capacidad, cantidad, «por tanque» y «obligatoria». Para quitarla, pon Activo = No y el motivo: se inactiva, no se borra. Primero se valida (simulación) y luego se carga."
      rutaImportar="/actividades/ayuda-memoria/importar"
      rutaPlantilla="/actividades/ayuda-memoria/plantilla"
      nombrePlantilla="plantilla-ayuda-memoria.xlsx"
      resumen={(res) =>
        res.cargado
          ? [
              ['Partidas agregadas', res.nuevas],
              ['Partidas actualizadas', res.actualizadas],
              ['Partidas quitadas (inactivadas)', res.inactivadas],
              ['Sin cambios', res.sinCambios],
            ]
          : [
              ['Partidas por agregar', res.nuevas],
              ['Partidas que cambian', res.actualizadas],
              ['Partidas por quitar (se inactivan)', res.inactivadas],
              ['Sin cambios', res.sinCambios],
            ]
      }
      onCargado={async (res) => {
        toast.success(
          `Ayuda memoria importada: ${res.nuevas} agregadas, ${res.actualizadas} actualizadas ` +
            `y ${res.inactivadas} quitadas.`,
        );
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ['actividades'] }),
          queryClient.invalidateQueries({ queryKey: ['actividad'] }),
        ]);
      }}
      onCerrar={onCerrar}
    />
  );
}

export function PaginaActividades() {
  const { usuario } = useAuth();
  const admin = puedeAdministrar(usuario?.rol);
  const eliminable = puedeEliminar(usuario?.rol);
  const queryClient = useQueryClient();

  const codigosServicio = useCatalogoItems('CODIGO_SERVICIO');
  const activosActa = useCatalogoItems('ACTIVO_ACTA');

  const [estado, setEstado] = useState<Estado>('activos');
  const [dialogo, setDialogo] = useState<{ abierto: boolean; actividad: Actividad | null }>({
    abierto: false,
    actividad: null,
  });
  const [ayudaMemoria, setAyudaMemoria] = useState<number | null>(null);
  const [importar, setImportar] = useState(false);
  const [cargaMasiva, setCargaMasiva] = useState(false);
  const [eliminar, setEliminar] = useState<ObjetivoEliminar | null>(null);
  const [kit, setKit] = useState<Actividad | null>(null);
  const [importarKit, setImportarKit] = useState(false);
  const [cambioEstado, setCambioEstado] = useState<{
    actividad: Actividad;
    activar: boolean;
  } | null>(null);

  const consulta = useQuery({
    queryKey: ['actividades', { estado }],
    queryFn: () =>
      api.get<Actividad[]>('/actividades', { query: { activo: PARAM_ACTIVO[estado] } }),
  });

  const mutacionEstado = useMutation({
    mutationFn: (datos: { actividad: Actividad; activar: boolean; motivo: string }) =>
      api.post(`/actividades/${datos.actividad.id}/${datos.activar ? 'activar' : 'inactivar'}`, {
        motivo: datos.motivo,
      }),
    onSuccess: async (_resultado, variables) => {
      toast.success(variables.activar ? 'Actividad activada' : 'Actividad inactivada');
      await queryClient.invalidateQueries({ queryKey: ['actividades'] });
      setCambioEstado(null);
    },
    onError: (error) => toast.error(mensajeDeError(error)),
  });

  const columnas = useMemo<ColumnaTabla<Actividad>[]>(() => {
    const col = crearColumnas<Actividad>();
    const base: ColumnaTabla<Actividad>[] = [
      col.accessor('codigo', {
        header: 'Código',
        cell: (ctx) => <span className="cifras font-medium">{ctx.row.original.codigo}</span>,
        meta: { className: 'w-32' },
      }),
      col.accessor('nombre', { header: 'Nombre' }),
      col.display({
        id: 'codigoServicio',
        header: 'Cód. servicio',
        cell: (ctx) => ctx.row.original.codigoServicio?.codigo ?? '—',
        meta: { className: 'w-28' },
      }),
      col.display({
        id: 'serieTanque',
        header: 'Serie tanque',
        cell: (ctx) =>
          ctx.row.original.usaSerieTanque ? (
            <Badge variant="secondary">Sí</Badge>
          ) : (
            <span className="text-muted-foreground">No</span>
          ),
        meta: { className: 'w-28' },
      }),
      col.accessor('partidasSugeridas', {
        header: 'Partidas',
        meta: { alineacion: 'derecha', className: 'w-24' },
      }),
      col.accessor('materialesKit', {
        header: 'Kit',
        meta: { alineacion: 'derecha', className: 'w-20' },
      }),
      col.accessor('activo', {
        header: 'Estado',
        cell: (ctx) => <ActivoBadge activo={ctx.row.original.activo} />,
        meta: { className: 'w-28' },
      }),
      col.display({
        id: 'ayuda',
        header: '',
        meta: { alineacion: 'derecha', className: 'w-60' },
        cell: (ctx) => (
          <div className="flex justify-end gap-1">
            <Button variant="ghost" size="sm" onClick={() => setAyudaMemoria(ctx.row.original.id)}>
              Ayuda memoria
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setKit(ctx.row.original)}>
              Kit de materiales
            </Button>
          </div>
        ),
      }),
    ];
    if (!admin && !eliminable) return base;
    return [
      ...base,
      col.display({
        id: 'acciones',
        header: '',
        meta: { alineacion: 'derecha', className: admin ? 'w-64' : 'w-24' },
        cell: (ctx) => {
          const actividad = ctx.row.original;
          return (
            <div className="flex justify-end gap-1">
              {admin ? (
                <>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setDialogo({ abierto: true, actividad })}
                  >
                    Editar
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className={
                      actividad.activo ? 'text-destructive hover:text-destructive' : undefined
                    }
                    onClick={() => setCambioEstado({ actividad, activar: !actividad.activo })}
                  >
                    {actividad.activo ? 'Inactivar' : 'Activar'}
                  </Button>
                </>
              ) : null}
              {eliminable ? (
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-destructive hover:text-destructive"
                  aria-label={`Eliminar la actividad ${actividad.codigo}`}
                  onClick={() =>
                    setEliminar({
                      ruta: `/actividades/${actividad.id}/eliminar`,
                      nombre: `la actividad ${actividad.codigo}`,
                    })
                  }
                >
                  Eliminar
                </Button>
              ) : null}
            </div>
          );
        },
      }),
    ];
  }, [admin, eliminable]);

  return (
    <>
      <PageHeader
        titulo="Actividades y partidas"
        descripcion="Actividades principales con su ayuda memoria, el tarifario de partidas y los perfiles de mano de obra para la prevalorización."
      />

      <Tabs defaultValue="actividades">
        <TabsList
          aria-label="Secciones de actividades y partidas"
          className="max-w-full overflow-x-auto overflow-y-hidden"
        >
          <TabsTrigger value="actividades">Actividades</TabsTrigger>
          <TabsTrigger value="partidas">Partidas y tarifas</TabsTrigger>
          <TabsTrigger value="perfiles">Perfiles de mano de obra</TabsTrigger>
          <TabsTrigger value="grua">Grúa</TabsTrigger>
        </TabsList>

        <TabsContent value="actividades" className="mt-4 flex flex-col gap-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <p className="max-w-[70ch] text-sm text-muted-foreground">
              Actividades principales con la ayuda memoria de partidas y el kit de materiales que se
              sugieren en la prevalorización.
            </p>
            {admin ? (
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" onClick={() => setCargaMasiva(true)}>
                  <UploadIcon aria-hidden="true" />
                  Carga masiva
                </Button>
                <Button variant="outline" onClick={() => setImportar(true)}>
                  <UploadIcon aria-hidden="true" />
                  Importar ayuda memoria
                </Button>
                <Button variant="outline" onClick={() => setImportarKit(true)}>
                  <UploadIcon aria-hidden="true" />
                  Importar kit
                </Button>
                <Button onClick={() => setDialogo({ abierto: true, actividad: null })}>
                  <PlusIcon aria-hidden="true" />
                  Nueva actividad
                </Button>
              </div>
            ) : null}
          </div>

          {consulta.isError ? (
            <div role="alert" className="rounded-md bg-error-fondo px-4 py-3 text-sm text-error">
              {mensajeDeError(consulta.error)}
            </div>
          ) : (
            <DataTable
              titulo="Actividades"
              columnas={columnas}
              datos={consulta.data ?? []}
              cargando={consulta.isLoading}
              textoBusqueda="Buscar por código o nombre"
              obtenerIdFila={(fila) => String(fila.id)}
              barra={
                <Select value={estado} onValueChange={(valor) => setEstado(valor as Estado)}>
                  <SelectTrigger size="sm" className="w-36" aria-label="Estado">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="activos">Solo activas</SelectItem>
                    <SelectItem value="todos">Todas</SelectItem>
                    <SelectItem value="inactivos">Solo inactivas</SelectItem>
                  </SelectContent>
                </Select>
              }
              vacio={{ titulo: 'No hay actividades registradas' }}
            />
          )}
        </TabsContent>

        <TabsContent value="partidas" className="mt-4">
          <SeccionPartidas admin={admin} eliminable={eliminable} />
        </TabsContent>

        <TabsContent value="perfiles" className="mt-4">
          <SeccionPerfiles admin={admin} />
        </TabsContent>

        <TabsContent value="grua" className="mt-4">
          <SeccionReglasGrua admin={admin} />
        </TabsContent>
      </Tabs>

      <DialogoActividad
        actividad={dialogo.actividad}
        codigosServicio={codigosServicio.data ?? []}
        activosActa={activosActa.data ?? []}
        abierto={dialogo.abierto}
        onAbiertoChange={(abierto) => setDialogo((actual) => ({ ...actual, abierto }))}
      />

      <SheetAyudaMemoria
        actividadId={ayudaMemoria}
        admin={admin}
        onCerrar={() => setAyudaMemoria(null)}
      />

      {importar ? <DialogoImportarAyudaMemoria onCerrar={() => setImportar(false)} /> : null}

      {cargaMasiva ? (
        <ImportarDialog
          titulo="Carga masiva de actividades"
          descripcion="Una fila por actividad principal: código, nombre y si usa la serie del tanque. Se crean las que no existen (por código); las que ya existen no se modifican. Primero se valida (simulación) y luego se carga."
          rutaImportar="/actividades/importar"
          rutaPlantilla="/actividades/plantilla"
          nombrePlantilla="plantilla-actividades.xlsx"
          resumen={(res) => [
            [res.cargado ? 'Actividades creadas' : 'Actividades por crear', res.nuevas],
            ['Ya existían (no se tocan)', res.existentes],
          ]}
          onCargado={async (res) => {
            toast.success(`Carga masiva lista: ${res.nuevas} actividades creadas.`);
            await queryClient.invalidateQueries({ queryKey: ['actividades'] });
          }}
          onCerrar={() => setCargaMasiva(false)}
        />
      ) : null}

      <EliminarDialog
        objetivo={eliminar}
        titulo="Eliminar actividad"
        alternativa="inactívala"
        mensajeExito="Actividad eliminada"
        consultas={[['actividades']]}
        onCerrar={() => setEliminar(null)}
      />

      <SheetKitMateriales actividad={kit} admin={admin} onCerrar={() => setKit(null)} />

      {importarKit ? <DialogoImportarKit onCerrar={() => setImportarKit(false)} /> : null}

      <MotivoDialog
        abierto={cambioEstado !== null}
        onAbiertoChange={(abierto) => (abierto ? undefined : setCambioEstado(null))}
        titulo={cambioEstado?.activar ? 'Activar actividad' : 'Inactivar actividad'}
        descripcion={
          cambioEstado?.activar
            ? 'La actividad volverá a ofrecerse en la prevalorización.'
            : 'La actividad dejará de ofrecerse. No se borra: queda en la bitácora.'
        }
        textoConfirmar={cambioEstado?.activar ? 'Activar' : 'Inactivar'}
        destructivo={!cambioEstado?.activar}
        onConfirmar={async (motivo) => {
          if (cambioEstado) await mutacionEstado.mutateAsync({ ...cambioEstado, motivo });
        }}
      />
    </>
  );
}
