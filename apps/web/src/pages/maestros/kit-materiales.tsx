/**
 * Kit de materiales por actividad principal y rango de capacidad (REQ-063). Cada fila dice qué
 * material lleva cada tanque, cuánto por tanque y si se factura a Solgas. Lo usa el asistente
 * de la ficha (A. Suministros) y el requerimiento de materiales. Nada se borra: una fila se
 * inactiva con motivo.
 */
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LoaderCircleIcon, PlusIcon, SearchIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { ImportarDialog } from '@/components/importar-dialog';
import { MotivoDialog } from '@/components/motivo-dialog';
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
import { api, mensajeDeError } from '@/lib/api';
import type { ResultadoImportacion } from '@/lib/archivos';
import { cn } from '@/lib/utils';

export interface FilaKit {
  id: number;
  actividadId: number;
  materialId: number;
  capacidadMinGal: string | null;
  capacidadMaxGal: string | null;
  cantidadPorTanque: string;
  facturable: boolean;
  activo: boolean;
  material: {
    id: number;
    codigo: string;
    descripcion: string;
    unidad: string;
    facturable: boolean;
    activo: boolean;
  };
}

interface MaterialOpcion {
  id: number;
  codigo: string;
  descripcion: string;
  unidad: string;
  facturable: boolean;
}

/** `existentes` = `actualizadas` + `sinCambios` + `inactivadas`. */
interface ResultadoImportacionKit extends ResultadoImportacion {
  actualizadas: number;
  sinCambios: number;
  inactivadas: number;
}

export function rangoKit(fila: Pick<FilaKit, 'capacidadMinGal' | 'capacidadMaxGal'>): string {
  const { capacidadMinGal: min, capacidadMaxGal: max } = fila;
  if (min !== null && max !== null) return `${min}–${max} gal`;
  if (min !== null) return `desde ${min} gal`;
  if (max !== null) return `hasta ${max} gal`;
  return 'Cualquier capacidad';
}

const claveKit = (actividadId: number | null) => ['actividad', actividadId, 'kit-materiales'];

async function refrescarKit(
  queryClient: ReturnType<typeof useQueryClient>,
  actividadId: number | null,
) {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: claveKit(actividadId) }),
    queryClient.invalidateQueries({ queryKey: ['actividades'] }),
  ]);
}

// ───────────── Alta / edición de una fila ─────────────

const CAPACIDAD = /^\d{1,8}(\.\d{1,2})?$/;
const esquemaFila = z
  .object({
    materialId: z.string().min(1, 'Elige el material'),
    capacidadMinGal: z
      .string()
      .trim()
      .refine((v) => v === '' || CAPACIDAD.test(v), 'Capacidad no válida (hasta 2 decimales)'),
    capacidadMaxGal: z
      .string()
      .trim()
      .refine((v) => v === '' || CAPACIDAD.test(v), 'Capacidad no válida (hasta 2 decimales)'),
    cantidadPorTanque: z
      .string()
      .trim()
      .min(1, 'Indica la cantidad por tanque')
      .refine((v) => /^\d{1,8}(\.\d{1,4})?$/.test(v), 'Cantidad no válida (hasta 4 decimales)')
      .refine((v) => Number(v) > 0, 'La cantidad por tanque debe ser mayor que cero'),
    facturable: z.enum(['true', 'false']),
  })
  .refine(
    (v) =>
      v.capacidadMinGal === '' ||
      v.capacidadMaxGal === '' ||
      Number(v.capacidadMinGal) <= Number(v.capacidadMaxGal),
    { path: ['capacidadMaxGal'], message: 'La mínima no puede ser mayor que la máxima' },
  );
type ValoresFila = z.infer<typeof esquemaFila>;

function DialogoFilaKit({
  actividadId,
  fila,
  materiales,
  onCerrar,
}: {
  actividadId: number;
  fila: FilaKit | null;
  materiales: MaterialOpcion[];
  onCerrar: () => void;
}) {
  const queryClient = useQueryClient();
  const editando = fila !== null;
  const form = useForm<ValoresFila>({
    resolver: zodResolver(esquemaFila),
    defaultValues: {
      materialId: fila ? String(fila.materialId) : '',
      capacidadMinGal: fila?.capacidadMinGal ?? '',
      capacidadMaxGal: fila?.capacidadMaxGal ?? '',
      cantidadPorTanque: fila?.cantidadPorTanque ?? '',
      facturable: fila ? (fila.facturable ? 'true' : 'false') : 'true',
    },
  });
  const materialId = form.watch('materialId');
  const unidad = editando
    ? fila.material.unidad
    : materiales.find((m) => String(m.id) === materialId)?.unidad;

  /** Al elegir el material se propone su «facturable» del maestro; se puede cambiar. */
  function elegirMaterial(valor: string) {
    form.setValue('materialId', valor, { shouldValidate: true });
    const material = materiales.find((m) => String(m.id) === valor);
    if (material) form.setValue('facturable', material.facturable ? 'true' : 'false');
  }

  async function enviar(valores: ValoresFila) {
    const comun = {
      capacidadMinGal: valores.capacidadMinGal || null,
      capacidadMaxGal: valores.capacidadMaxGal || null,
      cantidadPorTanque: valores.cantidadPorTanque,
      facturable: valores.facturable === 'true',
    };
    try {
      if (editando) {
        await api.patch(`/actividades/kit-materiales/${fila.id}`, comun);
        toast.success('Material del kit actualizado');
      } else {
        await api.post(`/actividades/${actividadId}/kit-materiales`, {
          materialId: Number(valores.materialId),
          ...comun,
        });
        toast.success('Material agregado al kit');
      }
      await refrescarKit(queryClient, actividadId);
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
            {editando ? 'Editar material del kit' : 'Agregar material al kit'}
          </DialogTitle>
          <DialogDescription>
            {editando
              ? `${fila.material.codigo} · ${fila.material.descripcion}`
              : 'Se propone en la ficha por cada tanque cuya capacidad esté en el rango.'}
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
                name="materialId"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Material</FormLabel>
                    <Select value={field.value} onValueChange={elegirMaterial} disabled={enviando}>
                      <FormControl>
                        <SelectTrigger className="w-full">
                          <SelectValue placeholder="Elige el material" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {materiales.map((material) => (
                          <SelectItem key={material.id} value={String(material.id)}>
                            {material.codigo} · {material.descripcion}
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
            <p className="-mt-2 text-xs text-muted-foreground">
              Rangos inclusivos; vacío = sin límite. Los rangos de un mismo material no pueden
              cruzarse (p. ej. 0–120, 121–250, 251–500, 501–1000 y desde 1001).
            </p>
            <div className="grid grid-cols-2 gap-3">
              <FormField
                control={form.control}
                name="cantidadPorTanque"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Cantidad por tanque</FormLabel>
                    <FormControl>
                      <Input
                        inputMode="decimal"
                        autoComplete="off"
                        placeholder="Ej. 0.25"
                        disabled={enviando}
                        {...field}
                      />
                    </FormControl>
                    {unidad ? <FormDescription>En {unidad}.</FormDescription> : null}
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="facturable"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Facturable a Solgas</FormLabel>
                    <Select value={field.value} onValueChange={field.onChange} disabled={enviando}>
                      <FormControl>
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="true">Sí</SelectItem>
                        <SelectItem value="false">No (costo CITEC)</SelectItem>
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

function ElementoKit({
  fila,
  admin,
  onEditar,
  onCambiarEstado,
}: {
  fila: FilaKit;
  admin: boolean;
  onEditar: () => void;
  onCambiarEstado: () => void;
}) {
  return (
    <li
      className={cn(
        'flex items-start justify-between gap-3 rounded-md border bg-card p-3',
        !fila.activo && 'bg-muted/40',
      )}
    >
      <div className="min-w-0">
        <p className={cn('font-medium', !fila.activo && 'text-muted-foreground')}>
          <span className="cifras">{fila.material.codigo}</span> · {fila.material.descripcion}
        </p>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
          <span>{rangoKit(fila)}</span>
          <span aria-hidden="true">·</span>
          <span className="cifras">
            {fila.cantidadPorTanque} {fila.material.unidad} por tanque
          </span>
          {fila.facturable ? (
            <Badge variant="outline">Facturable</Badge>
          ) : (
            <Badge variant="secondary">No facturable</Badge>
          )}
          {fila.activo ? null : <Badge variant="outline">Inactivo</Badge>}
          {fila.activo && !fila.material.activo ? (
            <span className="text-error">Material inactivo: no se propone</span>
          ) : null}
        </p>
      </div>
      {admin ? (
        <div className="flex shrink-0 gap-1">
          {fila.activo ? (
            <Button variant="ghost" size="sm" onClick={onEditar}>
              Editar
            </Button>
          ) : null}
          <Button
            variant="ghost"
            size="sm"
            className={fila.activo ? 'text-destructive hover:text-destructive' : undefined}
            onClick={onCambiarEstado}
          >
            {fila.activo ? 'Inactivar' : 'Activar'}
          </Button>
        </div>
      ) : null}
    </li>
  );
}

// ───────────── Panel lateral del kit de una actividad ─────────────

export function SheetKitMateriales({
  actividad,
  admin,
  onCerrar,
}: {
  actividad: { id: number; codigo: string; nombre: string } | null;
  admin: boolean;
  onCerrar: () => void;
}) {
  const queryClient = useQueryClient();
  const actividadId = actividad?.id ?? null;
  const [capacidad, setCapacidad] = useState('');
  const [capacidadAplicada, setCapacidadAplicada] = useState<string | null>(null);
  const [dialogo, setDialogo] = useState<{ abierto: boolean; fila: FilaKit | null }>({
    abierto: false,
    fila: null,
  });
  const [cambioEstado, setCambioEstado] = useState<FilaKit | null>(null);

  useEffect(() => {
    setCapacidad('');
    setCapacidadAplicada(null);
  }, [actividadId]);

  const kit = useQuery({
    queryKey: [...claveKit(actividadId), { capacidad: capacidadAplicada }],
    queryFn: () =>
      api.get<FilaKit[]>(`/actividades/${actividadId}/kit-materiales`, {
        query: { capacidadGal: capacidadAplicada ?? undefined },
      }),
    enabled: actividadId !== null,
  });

  const materiales = useQuery({
    queryKey: ['materiales', { activo: true }],
    queryFn: () => api.get<MaterialOpcion[]>('/materiales', { query: { activo: true } }),
    enabled: actividadId !== null && admin,
  });

  const mutacionEstado = useMutation({
    mutationFn: (datos: { fila: FilaKit; motivo: string }) =>
      api.post(
        `/actividades/kit-materiales/${datos.fila.id}/${datos.fila.activo ? 'inactivar' : 'activar'}`,
        { motivo: datos.motivo },
      ),
    onSuccess: async (_resultado, variables) => {
      toast.success(
        variables.fila.activo ? 'Material inactivado en el kit' : 'Material activado en el kit',
      );
      await refrescarKit(queryClient, actividadId);
      setCambioEstado(null);
    },
    onError: (error) => toast.error(mensajeDeError(error)),
  });

  const filas = kit.data ?? [];
  const activas = filas.filter((f) => f.activo);
  const inactivas = filas.filter((f) => !f.activo);
  const filtrando = capacidadAplicada !== null;

  return (
    <Sheet open={actividad !== null} onOpenChange={(abierto) => (abierto ? undefined : onCerrar())}>
      <SheetContent side="right" className="w-full gap-0 overflow-y-auto sm:max-w-xl">
        <SheetHeader>
          <SheetTitle>
            {actividad ? `${actividad.codigo} · ${actividad.nombre}` : 'Actividad'}
          </SheetTitle>
          <SheetDescription>
            Kit de materiales: qué lleva cada tanque según su capacidad.
          </SheetDescription>
        </SheetHeader>

        <div className="flex flex-col gap-4 p-4">
          <div className="rounded-md border bg-card p-3">
            <Label htmlFor="kit-capacidad" className="text-sm font-medium">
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
                id="kit-capacidad"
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
              {filtrando ? (
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    setCapacidad('');
                    setCapacidadAplicada(null);
                  }}
                >
                  Ver todo
                </Button>
              ) : null}
            </form>
            {filtrando ? (
              <p className="mt-2 text-xs text-muted-foreground">
                Materiales activos que lleva un tanque de {capacidadAplicada} gal.
              </p>
            ) : null}
          </div>

          <Separator />

          <div className="flex items-center justify-between">
            <h3 className="font-semibold">
              Materiales del kit {filtrando || kit.isLoading ? '' : `(${activas.length})`}
            </h3>
            {admin ? (
              <Button
                size="sm"
                variant="outline"
                onClick={() => setDialogo({ abierto: true, fila: null })}
              >
                <PlusIcon aria-hidden="true" />
                Agregar material
              </Button>
            ) : null}
          </div>

          {kit.isLoading ? (
            <Skeleton className="h-32 w-full" />
          ) : kit.isError ? (
            <p role="alert" className="text-sm text-error">
              {mensajeDeError(kit.error)}
            </p>
          ) : activas.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {filtrando
                ? 'Ningún material del kit aplica a esa capacidad.'
                : 'Esta actividad todavía no tiene kit de materiales.'}
            </p>
          ) : (
            <ul aria-label="Materiales del kit" className="flex flex-col gap-2">
              {activas.map((fila) => (
                <ElementoKit
                  key={fila.id}
                  fila={fila}
                  admin={admin && !filtrando}
                  onEditar={() => setDialogo({ abierto: true, fila })}
                  onCambiarEstado={() => setCambioEstado(fila)}
                />
              ))}
            </ul>
          )}

          {!filtrando && inactivas.length > 0 ? (
            <details className="rounded-md border bg-card p-3">
              <summary className="cursor-pointer text-sm font-medium">
                Inactivos ({inactivas.length})
              </summary>
              <ul aria-label="Materiales inactivos del kit" className="mt-3 flex flex-col gap-2">
                {inactivas.map((fila) => (
                  <ElementoKit
                    key={fila.id}
                    fila={fila}
                    admin={admin}
                    onEditar={() => undefined}
                    onCambiarEstado={() => setCambioEstado(fila)}
                  />
                ))}
              </ul>
            </details>
          ) : null}
        </div>

        {dialogo.abierto && actividadId !== null ? (
          <DialogoFilaKit
            actividadId={actividadId}
            fila={dialogo.fila}
            materiales={materiales.data ?? []}
            onCerrar={() => setDialogo({ abierto: false, fila: null })}
          />
        ) : null}

        <MotivoDialog
          abierto={cambioEstado !== null}
          onAbiertoChange={(abierto) => (abierto ? undefined : setCambioEstado(null))}
          titulo={cambioEstado?.activo ? 'Inactivar material del kit' : 'Activar material del kit'}
          descripcion={
            cambioEstado?.activo
              ? 'El material deja de proponerse en la ficha y de sumarse en el requerimiento. No se borra: queda en la bitácora.'
              : 'El material vuelve a proponerse en la ficha y a sumarse en el requerimiento.'
          }
          textoConfirmar={cambioEstado?.activo ? 'Inactivar' : 'Activar'}
          destructivo={cambioEstado?.activo}
          onConfirmar={async (motivo) => {
            if (cambioEstado) await mutacionEstado.mutateAsync({ fila: cambioEstado, motivo });
          }}
        />
      </SheetContent>
    </Sheet>
  );
}

// ───────────── Importación del kit desde Excel ─────────────

export function DialogoImportarKit({ onCerrar }: { onCerrar: () => void }) {
  const queryClient = useQueryClient();
  return (
    <ImportarDialog<ResultadoImportacionKit>
      titulo="Importar kit de materiales"
      descripcion="Una fila por actividad, material y rango de capacidad. Si la actividad aún no tiene el material en ese rango, se agrega; si ya lo tiene, se actualizan la cantidad por tanque y «Facturable». Para quitarlo, pon Activo = No y el motivo: se inactiva, no se borra. Primero se valida (simulación) y luego se carga."
      rutaImportar="/actividades/kit-materiales/importar"
      rutaPlantilla="/actividades/kit-materiales/plantilla"
      nombrePlantilla="plantilla-kit-materiales.xlsx"
      resumen={(res) =>
        res.cargado
          ? [
              ['Materiales agregados', res.nuevas],
              ['Materiales actualizados', res.actualizadas],
              ['Materiales quitados (inactivados)', res.inactivadas],
              ['Sin cambios', res.sinCambios],
            ]
          : [
              ['Materiales por agregar', res.nuevas],
              ['Materiales que cambian', res.actualizadas],
              ['Materiales por quitar (se inactivan)', res.inactivadas],
              ['Sin cambios', res.sinCambios],
            ]
      }
      onCargado={async (res) => {
        toast.success(
          `Kit importado: ${res.nuevas} agregados, ${res.actualizadas} actualizados ` +
            `y ${res.inactivadas} quitados.`,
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
