import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LoaderCircleIcon, PencilIcon, PlusIcon, TagIcon, UploadIcon } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { ActivoBadge } from '@/components/activo-badge';
import {
  CorregirVigenciaDialog,
  type CorreccionVigencia,
} from '@/components/corregir-vigencia-dialog';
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
import { useCatalogoItems, type RefCatalogo } from '@/lib/datos';
import { formatearFecha, formatearTarifa, hoyISO } from '@/lib/formato';
import { puedeAdministrar, puedeEliminar } from '@/lib/permisos';

/**
 * Materiales y sus precios con vigencia. Un cambio de precio se registra como una vigencia nueva
 * y la anterior queda cerrada. Una vigencia mal cargada se corrige con motivo (REQ-062): nada se
 * borra y queda en la bitácora.
 */

type Moneda = 'USD' | 'PEN';

interface Precio {
  id: number;
  materialId: number;
  costo: string;
  moneda: Moneda;
  vigenteDesde: string;
  vigenteHasta: string | null;
}

interface Material {
  id: number;
  codigo: string;
  descripcion: string;
  unidad: string;
  familiaId: number | null;
  facturable: boolean;
  activo: boolean;
  creadoEn: string;
  familia: RefCatalogo | null;
  precioVigente: Precio | null;
}

interface MaterialDetalle extends Material {
  precios: Precio[];
}

type Estado = 'todos' | 'activos' | 'inactivos';
const PARAM_ACTIVO: Record<Estado, boolean | undefined> = {
  todos: undefined,
  activos: true,
  inactivos: false,
};
const SIN_FAMILIA = '__sin__';
const TODAS_FAMILIAS = '__todas__';

// ───────────── Alta / edición de material ─────────────

const esquemaMaterial = z.object({
  codigo: z.string().trim().min(1, 'Indica el código').max(40, 'Máximo 40 caracteres'),
  descripcion: z.string().trim().min(3, 'Indica la descripción').max(300, 'Máximo 300 caracteres'),
  unidad: z.string().trim().min(1, 'Indica la unidad').max(20, 'Máximo 20 caracteres'),
  familiaId: z.string(),
  facturable: z.enum(['true', 'false']),
});
type ValoresMaterial = z.infer<typeof esquemaMaterial>;

function DialogoMaterial({
  material,
  familias,
  abierto,
  onAbiertoChange,
}: {
  material: Material | null;
  familias: RefCatalogo[];
  abierto: boolean;
  onAbiertoChange: (abierto: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const editando = material !== null;
  const form = useForm<ValoresMaterial>({
    resolver: zodResolver(esquemaMaterial),
    defaultValues: {
      codigo: '',
      descripcion: '',
      unidad: '',
      familiaId: SIN_FAMILIA,
      facturable: 'true',
    },
  });

  useEffect(() => {
    if (abierto) {
      form.reset({
        codigo: material?.codigo ?? '',
        descripcion: material?.descripcion ?? '',
        unidad: material?.unidad ?? '',
        familiaId: material?.familiaId ? String(material.familiaId) : SIN_FAMILIA,
        facturable: material ? (material.facturable ? 'true' : 'false') : 'true',
      });
    }
  }, [abierto, material, form]);

  async function enviar(valores: ValoresMaterial) {
    const cuerpo = {
      codigo: valores.codigo.toUpperCase(),
      descripcion: valores.descripcion,
      unidad: valores.unidad,
      familiaId: valores.familiaId === SIN_FAMILIA ? null : Number(valores.familiaId),
      facturable: valores.facturable === 'true',
    };
    try {
      if (editando) {
        await api.patch(`/materiales/${material.id}`, cuerpo);
        toast.success('Material actualizado');
      } else {
        await api.post('/materiales', cuerpo);
        toast.success('Material creado');
      }
      await queryClient.invalidateQueries({ queryKey: ['materiales'] });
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
          <DialogTitle>{editando ? 'Editar material' : 'Nuevo material'}</DialogTitle>
          <DialogDescription>
            El precio se registra aparte, con vigencia, en «Precios».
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
                name="unidad"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Unidad</FormLabel>
                    <FormControl>
                      <Input
                        autoComplete="off"
                        placeholder="UND, KG, M…"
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
              name="descripcion"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Descripción</FormLabel>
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
                name="familiaId"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Familia</FormLabel>
                    <Select value={field.value} onValueChange={field.onChange} disabled={enviando}>
                      <FormControl>
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value={SIN_FAMILIA}>Sin familia</SelectItem>
                        {familias.map((familia) => (
                          <SelectItem key={familia.id} value={String(familia.id)}>
                            {familia.nombre}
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
                name="facturable"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>¿Facturable?</FormLabel>
                    <Select value={field.value} onValueChange={field.onChange} disabled={enviando}>
                      <FormControl>
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="true">Sí</SelectItem>
                        <SelectItem value="false">No</SelectItem>
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>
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
                {editando ? 'Guardar cambios' : 'Crear material'}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

// ───────────── Precios: historial de vigencias, nuevo precio y corrección ─────────────

function estadoVigencia(precio: Precio, hoy: string): 'Vigente' | 'Cerrada' | 'Programada' {
  if (precio.vigenteDesde > hoy) return 'Programada';
  if (precio.vigenteHasta && precio.vigenteHasta < hoy) return 'Cerrada';
  return 'Vigente';
}

async function refrescarMateriales(queryClient: ReturnType<typeof useQueryClient>) {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: ['materiales'] }),
    queryClient.invalidateQueries({ queryKey: ['material'] }),
  ]);
}

const esquemaPrecio = z.object({
  costo: z
    .string()
    .trim()
    .refine((v) => /^\d{1,10}(\.\d{1,4})?$/.test(v), 'El costo es un número con hasta 4 decimales'),
  moneda: z.enum(['PEN', 'USD']),
  vigenteDesde: z.string().min(1, 'Indica desde cuándo rige'),
});
type ValoresPrecio = z.infer<typeof esquemaPrecio>;

function FormularioNuevoPrecio({
  material,
  onRegistrado,
}: {
  material: MaterialDetalle;
  onRegistrado: () => void;
}) {
  const queryClient = useQueryClient();
  const form = useForm<ValoresPrecio>({
    resolver: zodResolver(esquemaPrecio),
    defaultValues: {
      costo: '',
      moneda: material.precioVigente?.moneda ?? 'PEN',
      vigenteDesde: hoyISO(),
    },
  });

  async function enviar(valores: ValoresPrecio) {
    try {
      const actualizado = await api.post<MaterialDetalle>(`/materiales/${material.id}/precios`, {
        costo: valores.costo,
        moneda: valores.moneda,
        vigenteDesde: valores.vigenteDesde,
      });
      queryClient.setQueryData(['material', material.id], actualizado);
      await refrescarMateriales(queryClient);
      toast.success('Precio registrado');
      onRegistrado();
    } catch (error) {
      toast.error(mensajeDeError(error));
    }
  }

  const enviando = form.formState.isSubmitting;

  return (
    <Form {...form}>
      <form
        onSubmit={(evento) => void form.handleSubmit(enviar)(evento)}
        noValidate
        className="flex flex-col gap-4 rounded-md border p-3"
        aria-label="Nuevo precio"
      >
        <p className="text-sm font-medium">Nuevo precio</p>
        <div className="grid grid-cols-2 gap-3">
          <FormField
            control={form.control}
            name="costo"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Costo</FormLabel>
                <FormControl>
                  <Input inputMode="decimal" autoComplete="off" disabled={enviando} {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="moneda"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Moneda</FormLabel>
                <Select value={field.value} onValueChange={field.onChange} disabled={enviando}>
                  <FormControl>
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                  </FormControl>
                  <SelectContent>
                    <SelectItem value="PEN">PEN</SelectItem>
                    <SelectItem value="USD">USD</SelectItem>
                  </SelectContent>
                </Select>
                <FormMessage />
              </FormItem>
            )}
          />
        </div>
        <FormField
          control={form.control}
          name="vigenteDesde"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Vigente desde</FormLabel>
              <FormControl>
                <Input type="date" disabled={enviando} {...field} />
              </FormControl>
              <FormDescription>
                El precio anterior se cierra el día previo. Las vigencias pasadas no se tocan.
              </FormDescription>
              <FormMessage />
            </FormItem>
          )}
        />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" disabled={enviando} onClick={onRegistrado}>
            Cancelar
          </Button>
          <Button type="submit" disabled={enviando}>
            {enviando ? <LoaderCircleIcon className="animate-spin" aria-hidden="true" /> : null}
            Registrar precio
          </Button>
        </div>
      </form>
    </Form>
  );
}

function SheetPrecios({
  materialId,
  admin,
  onCerrar,
}: {
  materialId: number | null;
  admin: boolean;
  onCerrar: () => void;
}) {
  const queryClient = useQueryClient();
  const [nuevo, setNuevo] = useState(false);
  const [corrigiendo, setCorrigiendo] = useState<Precio | null>(null);
  const consulta = useQuery({
    queryKey: ['material', materialId],
    queryFn: () => api.get<MaterialDetalle>(`/materiales/${materialId}`),
    enabled: materialId !== null,
  });
  const material = consulta.data;
  const hoy = hoyISO();
  // El diálogo de corrección es común a tarifas y precios: el costo viaja como «monto».
  const vigenciaCorregida = useMemo(
    () => (corrigiendo ? { ...corrigiendo, monto: corrigiendo.costo } : null),
    [corrigiendo],
  );

  async function guardarCorreccion({ monto, ...resto }: CorreccionVigencia) {
    if (!material || !corrigiendo) return;
    const actualizado = await api.patch<MaterialDetalle>(
      `/materiales/${material.id}/precios/${corrigiendo.id}`,
      { ...resto, ...(monto !== undefined && { costo: monto }) },
    );
    queryClient.setQueryData(['material', material.id], actualizado);
    await refrescarMateriales(queryClient);
    toast.success('Precio corregido');
  }

  return (
    <Sheet
      open={materialId !== null}
      onOpenChange={(abierto) => {
        if (!abierto) {
          setNuevo(false);
          setCorrigiendo(null);
          onCerrar();
        }
      }}
    >
      <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
        <SheetHeader>
          <SheetTitle>Precios del material</SheetTitle>
          <SheetDescription>
            {material ? `${material.codigo} · ${material.descripcion}` : 'Cargando…'}
          </SheetDescription>
        </SheetHeader>

        <div className="flex flex-col gap-4 px-4 pb-6">
          {consulta.isLoading ? (
            <Skeleton className="h-32 w-full" />
          ) : consulta.isError ? (
            <div role="alert" className="rounded-md bg-error-fondo px-4 py-3 text-sm text-error">
              {mensajeDeError(consulta.error)}
            </div>
          ) : material ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm">
                  <span className="text-muted-foreground">Vigente hoy: </span>
                  {material.precioVigente ? (
                    <span className="cifras font-medium">
                      {formatearTarifa(material.precioVigente.costo, material.precioVigente.moneda)}
                    </span>
                  ) : (
                    <span className="text-muted-foreground">sin precio</span>
                  )}
                </p>
                {admin && !nuevo ? (
                  <Button size="sm" onClick={() => setNuevo(true)}>
                    <PlusIcon aria-hidden="true" />
                    Nuevo precio
                  </Button>
                ) : null}
              </div>

              {admin && nuevo ? (
                <FormularioNuevoPrecio material={material} onRegistrado={() => setNuevo(false)} />
              ) : null}

              <Separator />
              <p className="text-sm font-medium">Historial de vigencias</p>
              {material.precios.length === 0 ? (
                <p className="rounded-md border border-dashed px-3 py-6 text-center text-sm text-muted-foreground">
                  El material aún no tiene precios.
                </p>
              ) : (
                <div
                  role="region"
                  aria-label="Historial de vigencias"
                  tabIndex={0}
                  className="overflow-x-auto rounded-md border outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
                >
                  <Table>
                    <caption className="sr-only">
                      Historial de precios, del más reciente al más antiguo.
                    </caption>
                    <TableHeader className="bg-primary-50">
                      <TableRow className="hover:bg-transparent">
                        <TableHead className="h-9 px-3 text-xs font-semibold">Desde</TableHead>
                        <TableHead className="h-9 px-3 text-xs font-semibold">Hasta</TableHead>
                        <TableHead className="h-9 px-3 text-right text-xs font-semibold">
                          Costo
                        </TableHead>
                        <TableHead className="h-9 px-3 text-xs font-semibold">Estado</TableHead>
                        {admin ? (
                          <TableHead className="h-9 px-3">
                            <span className="sr-only">Acciones</span>
                          </TableHead>
                        ) : null}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {material.precios.map((precio) => {
                        const estado = estadoVigencia(precio, hoy);
                        return (
                          <TableRow key={precio.id}>
                            <TableCell className="cifras px-3">
                              {formatearFecha(precio.vigenteDesde)}
                            </TableCell>
                            <TableCell className="cifras px-3">
                              {precio.vigenteHasta ? formatearFecha(precio.vigenteHasta) : '—'}
                            </TableCell>
                            <TableCell className="cifras px-3 text-right whitespace-nowrap">
                              {formatearTarifa(precio.costo, precio.moneda)}
                            </TableCell>
                            <TableCell className="px-3">
                              <Badge variant={estado === 'Vigente' ? 'default' : 'outline'}>
                                {estado}
                              </Badge>
                            </TableCell>
                            {admin ? (
                              <TableCell className="px-3 text-right">
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  aria-label={`Corregir el precio desde el ${formatearFecha(precio.vigenteDesde)}`}
                                  onClick={() => setCorrigiendo(precio)}
                                >
                                  <PencilIcon aria-hidden="true" />
                                  Corregir
                                </Button>
                              </TableCell>
                            ) : null}
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
              )}
            </>
          ) : null}
        </div>

        {admin ? (
          <CorregirVigenciaDialog
            vigencia={vigenciaCorregida}
            historial={material?.precios ?? []}
            titulo="Corregir precio"
            descripcion={material ? `${material.codigo} · ${material.descripcion}` : ''}
            etiquetaMonto="Costo"
            onCerrar={() => setCorrigiendo(null)}
            onGuardar={guardarCorreccion}
          />
        ) : null}
      </SheetContent>
    </Sheet>
  );
}

export function PaginaMateriales() {
  const { usuario } = useAuth();
  const admin = puedeAdministrar(usuario?.rol);
  const eliminable = puedeEliminar(usuario?.rol);
  const queryClient = useQueryClient();
  const [importar, setImportar] = useState(false);
  const [eliminar, setEliminar] = useState<ObjetivoEliminar | null>(null);

  const [familia, setFamilia] = useState<string>(TODAS_FAMILIAS);
  const [estado, setEstado] = useState<Estado>('activos');
  const [dialogo, setDialogo] = useState<{ abierto: boolean; material: Material | null }>({
    abierto: false,
    material: null,
  });
  const [precios, setPrecios] = useState<number | null>(null);
  const [cambioEstado, setCambioEstado] = useState<{ material: Material; activar: boolean } | null>(
    null,
  );

  const familias = useCatalogoItems('FAMILIA_MATERIAL');
  const familiasLista = familias.data ?? [];

  const consulta = useQuery({
    queryKey: ['materiales', { familia, estado }],
    queryFn: () =>
      api.get<Material[]>('/materiales', {
        query: {
          familiaId: familia === TODAS_FAMILIAS ? undefined : Number(familia),
          activo: PARAM_ACTIVO[estado],
        },
      }),
  });

  const mutacionEstado = useMutation({
    mutationFn: (datos: { material: Material; activar: boolean; motivo: string }) =>
      api.post(`/materiales/${datos.material.id}/${datos.activar ? 'activar' : 'inactivar'}`, {
        motivo: datos.motivo,
      }),
    onSuccess: async (_resultado, variables) => {
      toast.success(variables.activar ? 'Material activado' : 'Material inactivado');
      await queryClient.invalidateQueries({ queryKey: ['materiales'] });
      setCambioEstado(null);
    },
    onError: (error) => toast.error(mensajeDeError(error)),
  });

  const columnas = useMemo<ColumnaTabla<Material>[]>(() => {
    const col = crearColumnas<Material>();
    const base: ColumnaTabla<Material>[] = [
      col.accessor('codigo', {
        header: 'Código',
        cell: (ctx) => <span className="cifras font-medium">{ctx.row.original.codigo}</span>,
        meta: { className: 'w-36' },
      }),
      col.accessor('descripcion', { header: 'Descripción' }),
      col.accessor('unidad', { header: 'Unidad', meta: { className: 'w-24' } }),
      col.display({
        id: 'familia',
        header: 'Familia',
        cell: (ctx) => ctx.row.original.familia?.nombre ?? '—',
      }),
      col.display({
        id: 'precio',
        header: 'Precio vigente',
        meta: { alineacion: 'derecha', className: 'w-36' },
        cell: (ctx) => {
          const p = ctx.row.original.precioVigente;
          return p ? (
            <span className="cifras">
              {p.moneda} {p.costo}
            </span>
          ) : (
            <span className="text-muted-foreground">Sin precio</span>
          );
        },
      }),
      col.accessor('facturable', {
        header: 'Facturable',
        cell: (ctx) =>
          ctx.row.original.facturable ? (
            <Badge variant="outline">Sí</Badge>
          ) : (
            <Badge variant="secondary">No</Badge>
          ),
        meta: { className: 'w-28' },
      }),
      col.accessor('activo', {
        header: 'Estado',
        cell: (ctx) => <ActivoBadge activo={ctx.row.original.activo} />,
        meta: { className: 'w-28' },
      }),
    ];
    return [
      ...base,
      col.display({
        id: 'acciones',
        header: '',
        meta: { alineacion: 'derecha', className: admin ? 'w-80' : eliminable ? 'w-48' : 'w-28' },
        cell: (ctx) => {
          const material = ctx.row.original;
          return (
            <div className="flex justify-end gap-1">
              {admin ? (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setDialogo({ abierto: true, material })}
                >
                  Editar
                </Button>
              ) : null}
              <Button variant="ghost" size="sm" onClick={() => setPrecios(material.id)}>
                <TagIcon aria-hidden="true" />
                Precios
              </Button>
              {admin ? (
                <Button
                  variant="ghost"
                  size="sm"
                  className={
                    material.activo ? 'text-destructive hover:text-destructive' : undefined
                  }
                  onClick={() => setCambioEstado({ material, activar: !material.activo })}
                >
                  {material.activo ? 'Inactivar' : 'Activar'}
                </Button>
              ) : null}
              {eliminable ? (
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-destructive hover:text-destructive"
                  aria-label={`Eliminar el material ${material.codigo}`}
                  onClick={() =>
                    setEliminar({
                      ruta: `/materiales/${material.id}/eliminar`,
                      nombre: `el material ${material.codigo}`,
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
        titulo="Materiales"
        descripcion="Catálogo de materiales con su precio vigente para la valorización."
        acciones={
          admin ? (
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={() => setImportar(true)}>
                <UploadIcon aria-hidden="true" />
                Carga masiva
              </Button>
              <Button onClick={() => setDialogo({ abierto: true, material: null })}>
                <PlusIcon aria-hidden="true" />
                Nuevo material
              </Button>
            </div>
          ) : null
        }
      />

      <DataTable
        titulo="Materiales"
        columnas={columnas}
        datos={consulta.data ?? []}
        cargando={consulta.isLoading}
        textoBusqueda="Buscar por código o descripción"
        obtenerIdFila={(fila) => String(fila.id)}
        barra={
          <div className="flex flex-wrap items-center gap-2">
            <div className="grid gap-1.5">
              <Label htmlFor="materiales-familia" className="sr-only">
                Familia
              </Label>
              <Select value={familia} onValueChange={setFamilia}>
                <SelectTrigger id="materiales-familia" size="sm" className="w-48">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={TODAS_FAMILIAS}>Todas las familias</SelectItem>
                  {familiasLista.map((familiaItem) => (
                    <SelectItem key={familiaItem.id} value={String(familiaItem.id)}>
                      {familiaItem.nombre}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <Select value={estado} onValueChange={(valor) => setEstado(valor as Estado)}>
              <SelectTrigger size="sm" className="w-36" aria-label="Estado">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="activos">Solo activos</SelectItem>
                <SelectItem value="todos">Todos</SelectItem>
                <SelectItem value="inactivos">Solo inactivos</SelectItem>
              </SelectContent>
            </Select>
          </div>
        }
        vacio={{
          titulo: 'No hay materiales',
          descripcion: admin
            ? 'Usa «Nuevo material» para agregar el primero.'
            : 'Pide a Coordinación o Gerencia que registre los materiales.',
        }}
      />

      {consulta.isError ? (
        <div role="alert" className="mt-3 rounded-md bg-error-fondo px-4 py-3 text-sm text-error">
          {mensajeDeError(consulta.error)}
        </div>
      ) : null}

      <DialogoMaterial
        material={dialogo.material}
        familias={familiasLista}
        abierto={dialogo.abierto}
        onAbiertoChange={(abierto) => setDialogo((actual) => ({ ...actual, abierto }))}
      />

      <SheetPrecios materialId={precios} admin={admin} onCerrar={() => setPrecios(null)} />

      {importar ? (
        <ImportarDialog
          titulo="Carga masiva de materiales"
          descripcion="Una fila por material, con su precio inicial. Se crean los que no existen (por código); los que ya existen no se modifican. Primero se valida (simulación) y luego se carga."
          rutaImportar="/materiales/importar"
          rutaPlantilla="/materiales/plantilla"
          nombrePlantilla="plantilla-materiales.xlsx"
          resumen={(res) => [
            [res.cargado ? 'Materiales creados' : 'Materiales por crear', res.nuevas],
            ['Ya existían (no se tocan)', res.existentes],
          ]}
          onCargado={async (res) => {
            toast.success(`Carga masiva lista: ${res.nuevas} materiales creados.`);
            await queryClient.invalidateQueries({ queryKey: ['materiales'] });
          }}
          onCerrar={() => setImportar(false)}
        />
      ) : null}

      <EliminarDialog
        objetivo={eliminar}
        titulo="Eliminar material"
        alternativa="inactívalo"
        mensajeExito="Material eliminado"
        consultas={[['materiales']]}
        onCerrar={() => setEliminar(null)}
      />

      <MotivoDialog
        abierto={cambioEstado !== null}
        onAbiertoChange={(abierto) => (abierto ? undefined : setCambioEstado(null))}
        titulo={cambioEstado?.activar ? 'Activar material' : 'Inactivar material'}
        descripcion={
          cambioEstado?.activar
            ? 'El material volverá a ofrecerse en las valorizaciones.'
            : 'El material dejará de ofrecerse. No se borra: queda en la bitácora.'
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
