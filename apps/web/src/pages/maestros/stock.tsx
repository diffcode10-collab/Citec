/**
 * Stock de materiales por base (REQ-067). Cada conteo físico queda en el historial y el último
 * (por fecha de conteo) es el stock vigente; un conteo errado se corrige con otro o se anula con
 * motivo. Cada material puede tener un stock mínimo por base: los que están por debajo se marcan
 * aquí y llegan como aviso por correo. Los movimientos de almacén posteriores al conteo ya están
 * sumados en el stock (REQ-116); se registran en «Almacén».
 */
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  HistoryIcon,
  LoaderCircleIcon,
  PlusIcon,
  TriangleAlertIcon,
  UploadIcon,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { crearColumnas, DataTable, type ColumnaTabla } from '@/components/data-table';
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
import type { ResultadoImportacion } from '@/lib/archivos';
import { useAuth } from '@/lib/auth';
import { useBases, type Base } from '@/lib/datos';
import { formatearCantidad, formatearFecha, formatearFechaHora, hoyISO } from '@/lib/formato';
import { esRolGlobal, puedeOperar } from '@/lib/permisos';
import { cn } from '@/lib/utils';

interface Existencia {
  materialId: number;
  baseId: number;
  material: { id: number; codigo: string; descripcion: string; unidad: string; activo: boolean };
  base: Base;
  /** Decimal como texto; `null` si la base nunca contó el material. */
  stock: string | null;
  /** Ingresos y devoluciones menos salidas desde el último conteo (REQ-116). */
  movimientos?: string;
  fechaConteo: string | null;
  conteoId: number | null;
  minimo: string | null;
  bajoMinimo: boolean;
}

interface Conteo {
  id: number;
  cantidad: string;
  fechaConteo: string;
  creadoEn: string;
  anuladoEn: string | null;
  motivoAnulacion: string | null;
  registradoPor: { id: number; nombre: string } | null;
  vigente: boolean;
}

interface MaterialOpcion {
  id: number;
  codigo: string;
  descripcion: string;
  unidad: string;
}

interface ResultadoImportacionStock extends ResultadoImportacion {
  minimos: number;
  sinCambios: number;
}

const TODAS = 'todas';
const CLAVE = ['stock-materiales'] as const;

const EXISTENCIA = /^\d{1,10}(\.\d{1,4})?$/;
const textoExistencia = (requerido: boolean) =>
  z
    .string()
    .trim()
    .refine((v) => !requerido || v !== '', 'Dato obligatorio')
    .refine((v) => v === '' || EXISTENCIA.test(v), 'Número no negativo con hasta 4 decimales');

// ───────────── Registrar un conteo ─────────────

const esquemaConteo = z
  .object({
    materialId: z.string().min(1, 'Elige el material'),
    baseId: z.string().min(1, 'Elige la base'),
    cantidad: textoExistencia(true),
    fechaConteo: z.string().min(1, 'Indica la fecha de conteo'),
    stockMinimo: textoExistencia(false),
  })
  .refine((v) => v.fechaConteo <= hoyISO(), {
    path: ['fechaConteo'],
    message: 'La fecha de conteo no puede ser posterior a hoy',
  });
type ValoresConteo = z.infer<typeof esquemaConteo>;

function DialogoConteo({
  fijo,
  bases,
  onCerrar,
}: {
  /** Material y base ya elegidos (desde una fila de la tabla). */
  fijo: Existencia | null;
  bases: Base[];
  onCerrar: () => void;
}) {
  const queryClient = useQueryClient();
  const materiales = useQuery({
    queryKey: ['materiales', { activo: true }],
    queryFn: () => api.get<MaterialOpcion[]>('/materiales', { query: { activo: true } }),
    enabled: fijo === null,
  });
  const form = useForm<ValoresConteo>({
    resolver: zodResolver(esquemaConteo),
    defaultValues: {
      materialId: fijo ? String(fijo.materialId) : '',
      baseId: fijo ? String(fijo.baseId) : bases.length === 1 ? String(bases[0]!.id) : '',
      cantidad: '',
      fechaConteo: hoyISO(),
      stockMinimo: '',
    },
  });
  const materialId = form.watch('materialId');
  const unidad = fijo
    ? fijo.material.unidad
    : materiales.data?.find((m) => String(m.id) === materialId)?.unidad;

  async function enviar(valores: ValoresConteo) {
    try {
      await api.post('/stock-materiales/conteos', {
        materialId: Number(valores.materialId),
        baseId: Number(valores.baseId),
        cantidad: valores.cantidad,
        fechaConteo: valores.fechaConteo,
        ...(valores.stockMinimo !== '' && { stockMinimo: valores.stockMinimo }),
      });
      toast.success('Conteo registrado');
      await queryClient.invalidateQueries({ queryKey: CLAVE });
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
          <DialogTitle>Registrar conteo</DialogTitle>
          <DialogDescription>
            {fijo
              ? `${fijo.material.codigo} · ${fijo.material.descripcion} · base ${fijo.base.nombre}`
              : 'El conteo más reciente pasa a ser el stock vigente; los anteriores quedan en el historial.'}
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form
            onSubmit={(evento) => void form.handleSubmit(enviar)(evento)}
            noValidate
            className="flex flex-col gap-4"
          >
            {fijo ? null : (
              <>
                <FormField
                  control={form.control}
                  name="materialId"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Material</FormLabel>
                      <Select
                        value={field.value}
                        onValueChange={field.onChange}
                        disabled={enviando}
                      >
                        <FormControl>
                          <SelectTrigger className="w-full">
                            <SelectValue
                              placeholder={materiales.isLoading ? 'Cargando…' : 'Elige el material'}
                            />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {(materiales.data ?? []).map((material) => (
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
                <FormField
                  control={form.control}
                  name="baseId"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Base</FormLabel>
                      <Select
                        value={field.value}
                        onValueChange={field.onChange}
                        disabled={enviando}
                      >
                        <FormControl>
                          <SelectTrigger className="w-full">
                            <SelectValue placeholder="Elige la base" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {bases.map((base) => (
                            <SelectItem key={base.id} value={String(base.id)}>
                              {base.nombre} ({base.codigo})
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </>
            )}
            <div className="grid grid-cols-2 gap-3">
              <FormField
                control={form.control}
                name="cantidad"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Stock contado</FormLabel>
                    <FormControl>
                      <Input
                        inputMode="decimal"
                        autoComplete="off"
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
                name="fechaConteo"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Fecha de conteo</FormLabel>
                    <FormControl>
                      <Input type="date" max={hoyISO()} disabled={enviando} {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>
            <FormField
              control={form.control}
              name="stockMinimo"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Stock mínimo (opcional)</FormLabel>
                  <FormControl>
                    <Input
                      inputMode="decimal"
                      autoComplete="off"
                      placeholder={fijo?.minimo ?? 'Sin cambio'}
                      disabled={enviando}
                      {...field}
                    />
                  </FormControl>
                  <FormDescription>Déjalo vacío para no cambiar el mínimo.</FormDescription>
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
                Registrar
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

// ───────────── Stock mínimo ─────────────

const esquemaMinimo = z.object({ minimo: textoExistencia(false) });
type ValoresMinimo = z.infer<typeof esquemaMinimo>;

function DialogoMinimo({ existencia, onCerrar }: { existencia: Existencia; onCerrar: () => void }) {
  const queryClient = useQueryClient();
  const form = useForm<ValoresMinimo>({
    resolver: zodResolver(esquemaMinimo),
    defaultValues: { minimo: existencia.minimo ?? '' },
  });

  async function enviar(valores: ValoresMinimo) {
    try {
      await api.put('/stock-materiales/minimo', {
        materialId: existencia.materialId,
        baseId: existencia.baseId,
        minimo: valores.minimo === '' ? null : valores.minimo,
      });
      toast.success(valores.minimo === '' ? 'Stock mínimo quitado' : 'Stock mínimo guardado');
      await queryClient.invalidateQueries({ queryKey: CLAVE });
      onCerrar();
    } catch (error) {
      toast.error(mensajeDeError(error));
    }
  }

  const enviando = form.formState.isSubmitting;
  return (
    <Dialog open onOpenChange={(abierto) => (abierto || enviando ? undefined : onCerrar())}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Stock mínimo</DialogTitle>
          <DialogDescription>
            {existencia.material.codigo} · {existencia.material.descripcion} · base{' '}
            {existencia.base.nombre}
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
              name="minimo"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Stock mínimo ({existencia.material.unidad})</FormLabel>
                  <FormControl>
                    <Input inputMode="decimal" autoComplete="off" disabled={enviando} {...field} />
                  </FormControl>
                  <FormDescription>
                    Por debajo de este stock el material se marca y se avisa por correo. Déjalo
                    vacío para quitar el mínimo.
                  </FormDescription>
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
                Guardar
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

// ───────────── Historial de conteos ─────────────

function SheetHistorial({
  existencia,
  operar,
  onCerrar,
}: {
  existencia: Existencia | null;
  operar: boolean;
  onCerrar: () => void;
}) {
  const queryClient = useQueryClient();
  const [anular, setAnular] = useState<Conteo | null>(null);
  const consulta = useQuery({
    queryKey: [...CLAVE, 'conteos', existencia?.materialId, existencia?.baseId],
    queryFn: () =>
      api.get<Conteo[]>('/stock-materiales/conteos', {
        query: { materialId: existencia!.materialId, baseId: existencia!.baseId },
      }),
    enabled: existencia !== null,
  });
  const mutacionAnular = useMutation({
    mutationFn: (datos: { conteo: Conteo; motivo: string }) =>
      api.post(`/stock-materiales/conteos/${datos.conteo.id}/anular`, { motivo: datos.motivo }),
    onSuccess: async () => {
      toast.success('Conteo anulado');
      await queryClient.invalidateQueries({ queryKey: CLAVE });
      setAnular(null);
    },
    onError: (error) => toast.error(mensajeDeError(error)),
  });
  const conteos = consulta.data ?? [];

  return (
    <Sheet
      open={existencia !== null}
      onOpenChange={(abierto) => (abierto ? undefined : onCerrar())}
    >
      <SheetContent side="right" className="w-full gap-0 overflow-y-auto sm:max-w-xl">
        <SheetHeader>
          <SheetTitle>
            {existencia
              ? `${existencia.material.codigo} · ${existencia.material.descripcion}`
              : 'Historial'}
          </SheetTitle>
          <SheetDescription>
            {existencia ? `Conteos de la base ${existencia.base.nombre}. ` : ''}El vigente es el de
            fecha más reciente; un conteo errado se corrige con otro o se anula con motivo.
          </SheetDescription>
        </SheetHeader>
        <div className="p-4">
          {consulta.isLoading ? (
            <Skeleton className="h-32 w-full" />
          ) : consulta.isError ? (
            <p role="alert" className="text-sm text-error">
              {mensajeDeError(consulta.error)}
            </p>
          ) : conteos.length === 0 ? (
            <p className="text-sm text-muted-foreground">Esta base todavía no contó el material.</p>
          ) : (
            <div
              role="region"
              aria-label="Conteos"
              tabIndex={0}
              className="overflow-x-auto rounded-md border outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
            >
              <Table>
                <caption className="sr-only">Historial de conteos</caption>
                <TableHeader className="bg-primary-50">
                  <TableRow className="hover:bg-transparent">
                    <TableHead className="h-9 px-3 text-xs font-semibold">
                      Fecha de conteo
                    </TableHead>
                    <TableHead className="h-9 px-3 text-right text-xs font-semibold">
                      Stock
                    </TableHead>
                    <TableHead className="h-9 px-3 text-xs font-semibold">Registrado</TableHead>
                    <TableHead className="h-9 px-3 text-xs font-semibold">Estado</TableHead>
                    {operar ? <TableHead className="h-9 px-3" /> : null}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {conteos.map((conteo) => {
                    const anulado = conteo.anuladoEn !== null;
                    return (
                      <TableRow key={conteo.id}>
                        <TableCell
                          className={cn(
                            'cifras px-3',
                            anulado && 'text-muted-foreground line-through',
                          )}
                        >
                          {formatearFecha(conteo.fechaConteo)}
                        </TableCell>
                        <TableCell
                          className={cn(
                            'cifras px-3 text-right',
                            anulado && 'text-muted-foreground line-through',
                          )}
                        >
                          {formatearCantidad(conteo.cantidad)}
                        </TableCell>
                        <TableCell className="px-3 text-xs text-muted-foreground">
                          <span className="block">{conteo.registradoPor?.nombre ?? '—'}</span>
                          <span className="cifras block">
                            {formatearFechaHora(conteo.creadoEn)}
                          </span>
                        </TableCell>
                        <TableCell className="px-3">
                          {anulado ? (
                            <span className="text-xs">
                              <Badge variant="outline">Anulado</Badge>{' '}
                              <span className="text-muted-foreground">
                                {conteo.motivoAnulacion}
                              </span>
                            </span>
                          ) : conteo.vigente ? (
                            <Badge>Vigente</Badge>
                          ) : (
                            <span className="text-xs text-muted-foreground">Anterior</span>
                          )}
                        </TableCell>
                        {operar ? (
                          <TableCell className="px-3 text-right">
                            {anulado ? null : (
                              <Button
                                variant="ghost"
                                size="sm"
                                className="text-destructive hover:text-destructive"
                                aria-label={`Anular el conteo del ${formatearFecha(conteo.fechaConteo)}`}
                                onClick={() => setAnular(conteo)}
                              >
                                Anular
                              </Button>
                            )}
                          </TableCell>
                        ) : null}
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </div>
        <MotivoDialog
          abierto={anular !== null}
          onAbiertoChange={(abierto) => (abierto ? undefined : setAnular(null))}
          titulo="Anular conteo"
          descripcion="El conteo deja de contar para el stock vigente. No se borra: queda en el historial y en la bitácora."
          textoConfirmar="Anular"
          destructivo
          onConfirmar={async (motivo) => {
            if (anular) await mutacionAnular.mutateAsync({ conteo: anular, motivo });
          }}
        />
      </SheetContent>
    </Sheet>
  );
}

// ───────────── Importación ─────────────

function DialogoImportarStock({ onCerrar }: { onCerrar: () => void }) {
  const queryClient = useQueryClient();
  return (
    <ImportarDialog<ResultadoImportacionStock>
      titulo="Importar stock"
      descripcion="Una fila por material, base y fecha de conteo. «Stock» registra el conteo de esa fecha; «Stock mínimo», si viene, fija el mínimo de la base. Un conteo ya registrado con la misma fecha y cantidad no se repite. Primero se valida (simulación) y luego se carga."
      rutaImportar="/stock-materiales/importar"
      rutaPlantilla="/stock-materiales/plantilla"
      nombrePlantilla="plantilla-stock-materiales.xlsx"
      resumen={(res) =>
        res.cargado
          ? [
              ['Conteos registrados', res.nuevas],
              ['Mínimos actualizados', res.minimos],
              ['Sin cambios', res.sinCambios],
            ]
          : [
              ['Conteos por registrar', res.nuevas],
              ['Mínimos que cambian', res.minimos],
              ['Sin cambios', res.sinCambios],
            ]
      }
      onCargado={async (res) => {
        toast.success(
          `Stock importado: ${res.nuevas} conteos y ${res.minimos} mínimos actualizados.`,
        );
        await queryClient.invalidateQueries({ queryKey: CLAVE });
      }}
      onCerrar={onCerrar}
    />
  );
}

// ───────────── Página ─────────────

export function PaginaStock() {
  const { usuario } = useAuth();
  const operar = puedeOperar(usuario?.rol);
  const bases = useBases();
  const basesUsuario = useMemo(
    () =>
      (bases.data ?? []).filter(
        (b) =>
          esRolGlobal(usuario?.rol) ||
          (usuario?.bases as readonly string[] | undefined)?.includes(b.codigo),
      ),
    [bases.data, usuario],
  );
  const [base, setBase] = useState<string>(TODAS);
  const [soloBajo, setSoloBajo] = useState(false);
  const [conteo, setConteo] = useState<{ abierto: boolean; fijo: Existencia | null }>({
    abierto: false,
    fijo: null,
  });
  const [minimo, setMinimo] = useState<Existencia | null>(null);
  const [historial, setHistorial] = useState<Existencia | null>(null);
  const [importar, setImportar] = useState(false);

  const consulta = useQuery({
    queryKey: [...CLAVE, { base }],
    queryFn: () =>
      api.get<Existencia[]>('/stock-materiales', {
        query: { baseId: base === TODAS ? undefined : Number(base) },
      }),
  });
  const existencias = useMemo(() => consulta.data ?? [], [consulta.data]);
  const bajoMinimo = existencias.filter((e) => e.bajoMinimo).length;
  const datos = soloBajo ? existencias.filter((e) => e.bajoMinimo) : existencias;

  const columnas = useMemo<ColumnaTabla<Existencia>[]>(() => {
    const col = crearColumnas<Existencia>();
    return [
      col.accessor((e) => e.material.codigo, {
        id: 'codigo',
        header: 'Código',
        cell: (ctx) => <span className="cifras font-medium">{ctx.getValue()}</span>,
        meta: { className: 'w-32' },
      }),
      col.accessor((e) => e.material.descripcion, { id: 'material', header: 'Material' }),
      col.accessor((e) => e.base.codigo, {
        id: 'base',
        header: 'Base',
        meta: { className: 'w-20' },
      }),
      col.display({
        id: 'stock',
        header: 'Stock',
        meta: { alineacion: 'derecha', className: 'w-32' },
        cell: (ctx) => {
          const e = ctx.row.original;
          return e.stock === null ? (
            <span className="text-muted-foreground">Sin conteo</span>
          ) : (
            <span className="cifras">
              {formatearCantidad(e.stock)}{' '}
              <span className="text-xs text-muted-foreground">{e.material.unidad}</span>
              {Number(e.movimientos ?? 0) !== 0 ? (
                <span className="block text-xs text-muted-foreground">
                  {Number(e.movimientos) > 0 ? '+' : '−'}
                  {formatearCantidad(Math.abs(Number(e.movimientos)))} desde el conteo
                </span>
              ) : null}
            </span>
          );
        },
      }),
      col.display({
        id: 'fecha',
        header: 'Fecha de conteo',
        meta: { className: 'w-32' },
        cell: (ctx) => (
          <span className="cifras">{formatearFecha(ctx.row.original.fechaConteo)}</span>
        ),
      }),
      col.display({
        id: 'minimo',
        header: 'Mínimo',
        meta: { alineacion: 'derecha', className: 'w-28' },
        cell: (ctx) => {
          const e = ctx.row.original;
          return e.minimo === null ? (
            <span className="text-muted-foreground">—</span>
          ) : (
            <span className="cifras">{formatearCantidad(e.minimo)}</span>
          );
        },
      }),
      col.display({
        id: 'estado',
        header: 'Estado',
        meta: { className: 'w-32' },
        cell: (ctx) =>
          ctx.row.original.bajoMinimo ? (
            <Badge variant="destructive">Bajo el mínimo</Badge>
          ) : (
            <span className="text-xs text-muted-foreground">En orden</span>
          ),
      }),
      col.display({
        id: 'acciones',
        header: '',
        meta: { alineacion: 'derecha', className: operar ? 'w-72' : 'w-28' },
        cell: (ctx) => {
          const e = ctx.row.original;
          const de = `de ${e.material.codigo} (${e.base.codigo})`;
          return (
            <div className="flex justify-end gap-1">
              <Button
                variant="ghost"
                size="sm"
                aria-label={`Historial ${de}`}
                onClick={() => setHistorial(e)}
              >
                <HistoryIcon aria-hidden="true" />
                Historial
              </Button>
              {operar ? (
                <>
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`Registrar conteo ${de}`}
                    onClick={() => setConteo({ abierto: true, fijo: e })}
                  >
                    Conteo
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`Stock mínimo ${de}`}
                    onClick={() => setMinimo(e)}
                  >
                    Mínimo
                  </Button>
                </>
              ) : null}
            </div>
          );
        },
      }),
    ];
  }, [operar]);

  return (
    <>
      <PageHeader
        titulo="Stock por base"
        descripcion="Stock contado de cada material en cada base y su mínimo. El stock vigente es el último conteo más los movimientos de almacén posteriores."
        acciones={
          operar ? (
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={() => setImportar(true)}>
                <UploadIcon aria-hidden="true" />
                Importar stock
              </Button>
              <Button onClick={() => setConteo({ abierto: true, fijo: null })}>
                <PlusIcon aria-hidden="true" />
                Registrar conteo
              </Button>
            </div>
          ) : null
        }
      />

      {bajoMinimo > 0 ? (
        <div
          role="status"
          className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-md bg-advertencia-fondo px-3 py-2 text-sm text-advertencia"
        >
          <p className="flex items-start gap-2">
            <TriangleAlertIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            <span>
              <span className="font-medium">
                {bajoMinimo === 1
                  ? '1 material bajo el stock mínimo'
                  : `${bajoMinimo} materiales bajo el stock mínimo`}
              </span>
              <span className="text-foreground/80">: pídelos o registra el nuevo conteo.</span>
            </span>
          </p>
          <Button size="sm" variant="outline" onClick={() => setSoloBajo((v) => !v)}>
            {soloBajo ? 'Ver todos' : 'Ver solo esos'}
          </Button>
        </div>
      ) : null}

      {consulta.isError ? (
        <div role="alert" className="rounded-md bg-error-fondo px-4 py-3 text-sm text-error">
          {mensajeDeError(consulta.error)}
        </div>
      ) : (
        <DataTable
          titulo="Stock por base"
          columnas={columnas}
          datos={datos}
          cargando={consulta.isLoading}
          textoBusqueda="Buscar por código o material"
          obtenerIdFila={(fila) => `${fila.materialId}-${fila.baseId}`}
          barra={
            <div className="flex flex-wrap items-center gap-2">
              <Label htmlFor="stock-base" className="sr-only">
                Base
              </Label>
              <Select value={base} onValueChange={setBase}>
                <SelectTrigger id="stock-base" size="sm" className="w-44">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={TODAS}>
                    {esRolGlobal(usuario?.rol) ? 'Todas las bases' : 'Mis bases'}
                  </SelectItem>
                  {basesUsuario.map((b) => (
                    <SelectItem key={b.id} value={String(b.id)}>
                      {b.nombre} ({b.codigo})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select
                value={soloBajo ? 'bajo' : 'todos'}
                onValueChange={(valor) => setSoloBajo(valor === 'bajo')}
              >
                <SelectTrigger size="sm" className="w-48" aria-label="Estado del stock">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="todos">Todo el stock</SelectItem>
                  <SelectItem value="bajo">Solo bajo el mínimo</SelectItem>
                </SelectContent>
              </Select>
            </div>
          }
          vacio={
            soloBajo
              ? { titulo: 'Ningún material está bajo el mínimo' }
              : {
                  titulo: 'Aún no hay stock registrado',
                  descripcion: operar
                    ? 'Registra un conteo o importa el Excel con el stock de cada base.'
                    : 'Pide al analista de la base que registre los conteos.',
                }
          }
        />
      )}

      {conteo.abierto ? (
        <DialogoConteo
          fijo={conteo.fijo}
          bases={basesUsuario}
          onCerrar={() => setConteo({ abierto: false, fijo: null })}
        />
      ) : null}
      {minimo ? <DialogoMinimo existencia={minimo} onCerrar={() => setMinimo(null)} /> : null}
      <SheetHistorial existencia={historial} operar={operar} onCerrar={() => setHistorial(null)} />
      {importar ? <DialogoImportarStock onCerrar={() => setImportar(false)} /> : null}
    </>
  );
}
