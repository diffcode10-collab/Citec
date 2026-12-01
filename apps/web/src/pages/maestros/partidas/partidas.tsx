import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { DownloadIcon, LoaderCircleIcon, PlusIcon, TagIcon, UploadIcon } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useForm, useFormContext } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { ActivoBadge } from '@/components/activo-badge';
import { crearColumnas, DataTable, type ColumnaTabla } from '@/components/data-table';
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { api, mensajeDeError } from '@/lib/api';
import { descargarArchivo, importarArchivo, type ResultadoImportacion } from '@/lib/archivos';
import { formatearCantidad, formatearFecha, formatearTarifa, hoyISO } from '@/lib/formato';

/**
 * Partidas del tarifario (actividades secundarias del contrato) y sus tarifas con vigencia.
 * Una tarifa nunca se edita: se registra una vigencia nueva y la anterior queda cerrada.
 */

type Moneda = 'USD' | 'PEN';

export interface Tarifa {
  id: number;
  partidaId: number;
  monto: string;
  moneda: Moneda;
  vigenteDesde: string;
  vigenteHasta: string | null;
  referencia: string | null;
  creadoEn: string;
}

export interface Partida {
  id: number;
  codigo: string;
  descripcion: string;
  unidad: string;
  capacidadMinGal: string | null;
  capacidadMaxGal: string | null;
  contractual: boolean;
  activo: boolean;
  creadoEn: string;
  tarifaVigente: Tarifa | null;
}

interface PartidaDetalle extends Partida {
  tarifas: Tarifa[];
}

type Estado = 'todos' | 'activos' | 'inactivos';
const PARAM_ACTIVO: Record<Estado, boolean | undefined> = {
  todos: undefined,
  activos: true,
  inactivos: false,
};

type Contractual = 'todas' | 'si' | 'no';
const PARAM_CONTRACTUAL: Record<Contractual, boolean | undefined> = {
  todas: undefined,
  si: true,
  no: false,
};

/** Igual que `dinero()` de la API: hasta 10 enteros y 4 decimales. */
const DECIMAL_4 = /^\d{1,10}(\.\d{1,4})?$/;
/** Igual que `capacidad()` de la API: hasta 8 enteros y 2 decimales. */
const DECIMAL_CAPACIDAD = /^\d{1,8}(\.\d{1,2})?$/;

/** Comparación de decimales sin float: rellena enteros y decimales y compara como texto. */
function compararDecimal(a: string, b: string): number {
  const [ea = '', fa = ''] = a.split('.');
  const [eb = '', fb = ''] = b.split('.');
  const largo = Math.max(ea.length, eb.length);
  const decimales = Math.max(fa.length, fb.length);
  const na = ea.replace(/^0+/, '').padStart(largo, '0') + fa.padEnd(decimales, '0');
  const nb = eb.replace(/^0+/, '').padStart(largo, '0') + fb.padEnd(decimales, '0');
  return na < nb ? -1 : na > nb ? 1 : 0;
}

export function rangoCapacidadPartida(p: {
  capacidadMinGal: string | null;
  capacidadMaxGal: string | null;
}): string {
  const min = p.capacidadMinGal ? formatearCantidad(p.capacidadMinGal) : null;
  const max = p.capacidadMaxGal ? formatearCantidad(p.capacidadMaxGal) : null;
  if (min && max) return `${min}–${max} gal`;
  if (min) return `desde ${min} gal`;
  if (max) return `hasta ${max} gal`;
  return 'Cualquiera';
}

function estadoVigencia(tarifa: Tarifa, hoy: string): 'Vigente' | 'Cerrada' | 'Programada' {
  if (tarifa.vigenteDesde > hoy) return 'Programada';
  if (tarifa.vigenteHasta && tarifa.vigenteHasta < hoy) return 'Cerrada';
  return 'Vigente';
}

async function refrescarPartidas(queryClient: ReturnType<typeof useQueryClient>) {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: ['partidas'] }),
    queryClient.invalidateQueries({ queryKey: ['partida'] }),
    queryClient.invalidateQueries({ queryKey: ['actividad'] }),
  ]);
}

// ───────────── Campos de tarifa (alta de partida y nueva vigencia) ─────────────

const camposTarifa = {
  monto: z.string().trim(),
  moneda: z.enum(['USD', 'PEN']),
  vigenteDesde: z.string(),
  referencia: z.string().trim().max(160, 'Máximo 160 caracteres'),
};

function validarTarifa(
  v: { monto: string; vigenteDesde: string },
  ctx: z.RefinementCtx,
  obligatoria: boolean,
) {
  if (!obligatoria && v.monto === '' && v.vigenteDesde === '') return;
  if (!DECIMAL_4.test(v.monto)) {
    ctx.addIssue({
      path: ['monto'],
      code: 'custom',
      message: 'Indica el monto: un número con hasta 4 decimales',
    });
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v.vigenteDesde)) {
    ctx.addIssue({ path: ['vigenteDesde'], code: 'custom', message: 'Indica desde cuándo rige' });
  }
}

/** Campos de una tarifa. Va dentro de un `<Form>` cuyos valores incluyen `camposTarifa`. */
function CamposTarifa({
  enviando,
  descripcionVigencia,
}: {
  enviando: boolean;
  descripcionVigencia: string;
}) {
  const { control } = useFormContext<ValoresTarifa>();
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField
          control={control}
          name="monto"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Monto</FormLabel>
              <FormControl>
                <Input
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="0.00"
                  disabled={enviando}
                  {...field}
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={control}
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
                  <SelectItem value="USD">USD</SelectItem>
                  <SelectItem value="PEN">PEN</SelectItem>
                </SelectContent>
              </Select>
              <FormMessage />
            </FormItem>
          )}
        />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField
          control={control}
          name="vigenteDesde"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Vigente desde</FormLabel>
              <FormControl>
                <Input type="date" disabled={enviando} {...field} />
              </FormControl>
              <FormDescription>{descripcionVigencia}</FormDescription>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={control}
          name="referencia"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Referencia (opcional)</FormLabel>
              <FormControl>
                <Input
                  autoComplete="off"
                  placeholder="Contrato o adenda"
                  maxLength={160}
                  disabled={enviando}
                  {...field}
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
      </div>
    </>
  );
}

const esquemaTarifa = z.object(camposTarifa).superRefine((v, ctx) => validarTarifa(v, ctx, true));
type ValoresTarifa = z.infer<typeof esquemaTarifa>;

// ───────────── Alta / edición de partida ─────────────

const esquemaPartida = z
  .object({
    codigo: z.string().trim().min(1, 'Indica el código').max(30, 'Máximo 30 caracteres'),
    descripcion: z
      .string()
      .trim()
      .min(3, 'Indica la descripción (al menos 3 caracteres)')
      .max(400, 'Máximo 400 caracteres'),
    unidad: z.string().trim().min(1, 'Indica la unidad').max(20, 'Máximo 20 caracteres'),
    capacidadMinGal: z.string().trim(),
    capacidadMaxGal: z.string().trim(),
    contractual: z.enum(['true', 'false']),
    ...camposTarifa,
  })
  .superRefine((v, ctx) => {
    for (const campo of ['capacidadMinGal', 'capacidadMaxGal'] as const) {
      if (v[campo] !== '' && !DECIMAL_CAPACIDAD.test(v[campo])) {
        ctx.addIssue({
          path: [campo],
          code: 'custom',
          message: 'Número no negativo con hasta 2 decimales',
        });
      }
    }
    if (
      DECIMAL_CAPACIDAD.test(v.capacidadMinGal) &&
      DECIMAL_CAPACIDAD.test(v.capacidadMaxGal) &&
      compararDecimal(v.capacidadMinGal, v.capacidadMaxGal) > 0
    ) {
      ctx.addIssue({
        path: ['capacidadMaxGal'],
        code: 'custom',
        message: 'La capacidad máxima no puede ser menor que la mínima',
      });
    }
    validarTarifa(v, ctx, false);
  });
type ValoresPartida = z.infer<typeof esquemaPartida>;

function DialogoPartida({
  partida,
  abierto,
  onAbiertoChange,
}: {
  partida: Partida | null;
  abierto: boolean;
  onAbiertoChange: (abierto: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const editando = partida !== null;
  const form = useForm<ValoresPartida>({
    resolver: zodResolver(esquemaPartida),
    defaultValues: {
      codigo: '',
      descripcion: '',
      unidad: '',
      capacidadMinGal: '',
      capacidadMaxGal: '',
      contractual: 'true',
      monto: '',
      moneda: 'USD',
      vigenteDesde: '',
      referencia: '',
    },
  });

  useEffect(() => {
    if (abierto) {
      form.reset({
        codigo: partida?.codigo ?? '',
        descripcion: partida?.descripcion ?? '',
        unidad: partida?.unidad ?? '',
        capacidadMinGal: partida?.capacidadMinGal ?? '',
        capacidadMaxGal: partida?.capacidadMaxGal ?? '',
        contractual: partida ? (partida.contractual ? 'true' : 'false') : 'true',
        monto: '',
        moneda: 'USD',
        vigenteDesde: '',
        referencia: '',
      });
    }
  }, [abierto, partida, form]);

  async function enviar(v: ValoresPartida) {
    const cuerpo: Record<string, unknown> = {
      codigo: v.codigo.toUpperCase(),
      descripcion: v.descripcion,
      unidad: v.unidad,
      capacidadMinGal: v.capacidadMinGal || null,
      capacidadMaxGal: v.capacidadMaxGal || null,
      contractual: v.contractual === 'true',
    };
    try {
      if (editando) {
        // El monto no viaja: la API rechaza cambiar la tarifa por aquí.
        await api.patch(`/partidas/${partida.id}`, cuerpo);
        toast.success('Partida actualizada');
      } else {
        if (v.monto !== '') {
          cuerpo.tarifa = {
            monto: v.monto,
            moneda: v.moneda,
            vigenteDesde: v.vigenteDesde,
            referencia: v.referencia || null,
          };
        }
        await api.post('/partidas', cuerpo);
        toast.success('Partida creada');
      }
      await refrescarPartidas(queryClient);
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
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{editando ? 'Editar partida' : 'Nueva partida'}</DialogTitle>
          <DialogDescription>
            {editando
              ? 'La tarifa no se cambia aquí: usa «Tarifas» para registrar una vigencia nueva.'
              : 'Puedes registrar la tarifa inicial ahora o después, desde «Tarifas».'}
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
                        maxLength={30}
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
                        placeholder="UND, GLB, M…"
                        maxLength={20}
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
                    <Input autoComplete="off" maxLength={400} disabled={enviando} {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <div className="grid gap-4 sm:grid-cols-3">
              <FormField
                control={form.control}
                name="capacidadMinGal"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Capacidad mín. (gal)</FormLabel>
                    <FormControl>
                      <Input
                        inputMode="decimal"
                        autoComplete="off"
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
                    <FormLabel>Capacidad máx. (gal)</FormLabel>
                    <FormControl>
                      <Input
                        inputMode="decimal"
                        autoComplete="off"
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
                name="contractual"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>¿Contractual?</FormLabel>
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
            <p className="-mt-2 text-xs text-muted-foreground">
              Deja las capacidades vacías si la partida aplica a cualquier tanque.
            </p>

            {!editando ? (
              <fieldset className="flex flex-col gap-4 rounded-md border p-3">
                <legend className="px-1 text-sm font-medium">Tarifa inicial (opcional)</legend>
                <CamposTarifa
                  enviando={enviando}
                  descripcionVigencia="Día desde el que se cobra esta tarifa."
                />
              </fieldset>
            ) : null}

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
                {editando ? 'Guardar cambios' : 'Crear partida'}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

// ───────────── Tarifas: historial de vigencias y nueva tarifa ─────────────

function FormularioNuevaTarifa({
  partida,
  onRegistrada,
}: {
  partida: PartidaDetalle;
  onRegistrada: () => void;
}) {
  const queryClient = useQueryClient();
  const form = useForm<ValoresTarifa>({
    resolver: zodResolver(esquemaTarifa),
    defaultValues: {
      monto: '',
      moneda: partida.tarifaVigente?.moneda ?? 'USD',
      vigenteDesde: hoyISO(),
      referencia: '',
    },
  });

  async function enviar(v: ValoresTarifa) {
    try {
      const actualizada = await api.post<PartidaDetalle>(`/partidas/${partida.id}/tarifas`, {
        monto: v.monto,
        moneda: v.moneda,
        vigenteDesde: v.vigenteDesde,
        referencia: v.referencia || null,
      });
      queryClient.setQueryData(['partida', partida.id], actualizada);
      await refrescarPartidas(queryClient);
      toast.success('Tarifa registrada');
      onRegistrada();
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
        aria-label="Nueva tarifa"
      >
        <p className="text-sm font-medium">Nueva tarifa</p>
        <CamposTarifa
          enviando={enviando}
          descripcionVigencia="La tarifa anterior se cierra el día previo. Las vigencias pasadas no se tocan."
        />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" disabled={enviando} onClick={onRegistrada}>
            Cancelar
          </Button>
          <Button type="submit" disabled={enviando}>
            {enviando ? <LoaderCircleIcon className="animate-spin" aria-hidden="true" /> : null}
            Registrar tarifa
          </Button>
        </div>
      </form>
    </Form>
  );
}

function SheetTarifas({
  partidaId,
  admin,
  onCerrar,
}: {
  partidaId: number | null;
  admin: boolean;
  onCerrar: () => void;
}) {
  const [nueva, setNueva] = useState(false);
  const consulta = useQuery({
    queryKey: ['partida', partidaId],
    queryFn: () => api.get<PartidaDetalle>(`/partidas/${partidaId}`),
    enabled: partidaId !== null,
  });
  const partida = consulta.data;
  const hoy = hoyISO();

  return (
    <Sheet
      open={partidaId !== null}
      onOpenChange={(abierto) => {
        if (!abierto) {
          setNueva(false);
          onCerrar();
        }
      }}
    >
      <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
        <SheetHeader>
          <SheetTitle>Tarifas de la partida</SheetTitle>
          <SheetDescription>
            {partida ? `${partida.codigo} · ${partida.descripcion}` : 'Cargando…'}
          </SheetDescription>
        </SheetHeader>

        <div className="flex flex-col gap-4 px-4 pb-6">
          {consulta.isLoading ? (
            <Skeleton className="h-32 w-full" />
          ) : consulta.isError ? (
            <div role="alert" className="rounded-md bg-error-fondo px-4 py-3 text-sm text-error">
              {mensajeDeError(consulta.error)}
            </div>
          ) : partida ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm">
                  <span className="text-muted-foreground">Vigente hoy: </span>
                  {partida.tarifaVigente ? (
                    <span className="cifras font-medium">
                      {formatearTarifa(partida.tarifaVigente.monto, partida.tarifaVigente.moneda)}
                    </span>
                  ) : (
                    <span className="text-muted-foreground">sin tarifa</span>
                  )}
                </p>
                {admin && !nueva ? (
                  <Button size="sm" onClick={() => setNueva(true)}>
                    <PlusIcon aria-hidden="true" />
                    Nueva tarifa
                  </Button>
                ) : null}
              </div>

              {admin && nueva ? (
                <FormularioNuevaTarifa partida={partida} onRegistrada={() => setNueva(false)} />
              ) : null}

              <Separator />
              <p className="text-sm font-medium">Historial de vigencias</p>
              {partida.tarifas.length === 0 ? (
                <p className="rounded-md border border-dashed px-3 py-6 text-center text-sm text-muted-foreground">
                  La partida aún no tiene tarifas.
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
                      Historial de tarifas. Las vigencias cerradas no se editan.
                    </caption>
                    <TableHeader className="bg-muted">
                      <TableRow className="hover:bg-transparent">
                        <TableHead className="h-9 px-3 text-xs font-semibold">Desde</TableHead>
                        <TableHead className="h-9 px-3 text-xs font-semibold">Hasta</TableHead>
                        <TableHead className="h-9 px-3 text-right text-xs font-semibold">
                          Monto
                        </TableHead>
                        <TableHead className="h-9 px-3 text-xs font-semibold">Referencia</TableHead>
                        <TableHead className="h-9 px-3 text-xs font-semibold">Estado</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {partida.tarifas.map((tarifa) => {
                        const estado = estadoVigencia(tarifa, hoy);
                        return (
                          <TableRow key={tarifa.id}>
                            <TableCell className="cifras px-3">
                              {formatearFecha(tarifa.vigenteDesde)}
                            </TableCell>
                            <TableCell className="cifras px-3">
                              {tarifa.vigenteHasta ? formatearFecha(tarifa.vigenteHasta) : '—'}
                            </TableCell>
                            <TableCell className="cifras px-3 text-right whitespace-nowrap">
                              {formatearTarifa(tarifa.monto, tarifa.moneda)}
                            </TableCell>
                            <TableCell className="px-3 text-muted-foreground">
                              {tarifa.referencia || '—'}
                            </TableCell>
                            <TableCell className="px-3">
                              <Badge variant={estado === 'Vigente' ? 'default' : 'outline'}>
                                {estado}
                              </Badge>
                            </TableCell>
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
      </SheetContent>
    </Sheet>
  );
}

// ───────────── Importación desde Excel ─────────────

function DialogoImportarPartidas({ onCerrar }: { onCerrar: () => void }) {
  const queryClient = useQueryClient();
  const [archivo, setArchivo] = useState<File | null>(null);
  const [resultado, setResultado] = useState<ResultadoImportacion | null>(null);
  const [descargando, setDescargando] = useState(false);

  const mutacion = useMutation({
    mutationFn: (datos: { archivo: File; simular: boolean }) =>
      importarArchivo<ResultadoImportacion>('/partidas/importar', datos.archivo, datos.simular),
    onSuccess: async (res) => {
      setResultado(res);
      if (res.cargado) {
        toast.success(
          res.nuevas === 1
            ? 'Se cargó 1 partida nueva.'
            : `Se cargaron ${res.nuevas} partidas nuevas.`,
        );
        await refrescarPartidas(queryClient);
      }
    },
    onError: (error) => toast.error(mensajeDeError(error)),
  });

  async function descargarPlantilla() {
    setDescargando(true);
    try {
      await descargarArchivo('/partidas/plantilla', 'plantilla-partidas.xlsx');
    } catch (error) {
      toast.error(mensajeDeError(error));
    } finally {
      setDescargando(false);
    }
  }

  const sinErrores = resultado !== null && resultado.errores.length === 0;

  return (
    <Dialog
      open
      onOpenChange={(abierto) => (abierto || mutacion.isPending ? undefined : onCerrar())}
    >
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Importar partidas</DialogTitle>
          <DialogDescription>
            Descarga la plantilla, complétala y súbela. Primero se valida (simulación) y luego se
            carga. Las partidas que ya existen no se tocan.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4">
          <Button
            variant="outline"
            disabled={descargando}
            onClick={() => void descargarPlantilla()}
          >
            {descargando ? (
              <LoaderCircleIcon className="animate-spin" aria-hidden="true" />
            ) : (
              <DownloadIcon aria-hidden="true" />
            )}
            Descargar plantilla
          </Button>

          <div className="grid gap-1.5">
            <Label htmlFor="importar-partidas-archivo">Archivo Excel (.xlsx)</Label>
            <Input
              id="importar-partidas-archivo"
              type="file"
              accept=".xlsx"
              disabled={mutacion.isPending}
              onChange={(evento) => {
                setArchivo(evento.target.files?.[0] ?? null);
                setResultado(null);
              }}
            />
          </div>

          {resultado ? (
            <div role="status" className="rounded-md border p-3 text-sm">
              <p className="font-medium">
                {resultado.cargado ? 'Importación realizada' : 'Resultado de la validación'}
              </p>
              <ul className="mt-1 text-muted-foreground">
                <li>Filas con datos: {resultado.filas}</li>
                <li>Nuevas: {resultado.nuevas}</li>
                <li>Ya existentes (sin tocar): {resultado.existentes}</li>
                <li>Errores: {resultado.errores.length}</li>
              </ul>
              {resultado.errores.length > 0 ? (
                <div
                  role="region"
                  aria-label="Errores por fila"
                  tabIndex={0}
                  className="mt-3 max-h-48 overflow-y-auto rounded-md bg-error-fondo p-2 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
                >
                  <table className="w-full text-xs">
                    <caption className="sr-only">Errores por fila</caption>
                    <thead>
                      <tr className="text-left text-error">
                        <th scope="col" className="pr-2">
                          Fila
                        </th>
                        <th scope="col" className="pr-2">
                          Columna
                        </th>
                        <th scope="col">Problema</th>
                      </tr>
                    </thead>
                    <tbody>
                      {resultado.errores.map((e, indice) => (
                        <tr key={indice} className="align-top text-error">
                          <td className="cifras pr-2">{e.fila}</td>
                          <td className="pr-2">{e.columna}</td>
                          <td>{e.mensaje}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>

        <DialogFooter className="mt-1">
          <Button variant="outline" disabled={mutacion.isPending} onClick={onCerrar}>
            Cerrar
          </Button>
          <Button
            variant="outline"
            disabled={!archivo || mutacion.isPending}
            onClick={() => archivo && mutacion.mutate({ archivo, simular: true })}
          >
            {mutacion.isPending ? (
              <LoaderCircleIcon className="animate-spin" aria-hidden="true" />
            ) : null}
            Validar
          </Button>
          <Button
            disabled={!archivo || !sinErrores || mutacion.isPending || resultado?.cargado}
            onClick={() => archivo && mutacion.mutate({ archivo, simular: false })}
          >
            {mutacion.isPending ? (
              <LoaderCircleIcon className="animate-spin" aria-hidden="true" />
            ) : null}
            Cargar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ───────────── Sección «Partidas y tarifas» ─────────────

export function SeccionPartidas({ admin }: { admin: boolean }) {
  const queryClient = useQueryClient();
  const [estado, setEstado] = useState<Estado>('activos');
  const [contractual, setContractual] = useState<Contractual>('todas');
  const [dialogo, setDialogo] = useState<{ abierto: boolean; partida: Partida | null }>({
    abierto: false,
    partida: null,
  });
  const [tarifas, setTarifas] = useState<number | null>(null);
  const [importar, setImportar] = useState(false);
  const [cambioEstado, setCambioEstado] = useState<{ partida: Partida; activar: boolean } | null>(
    null,
  );

  const consulta = useQuery({
    queryKey: ['partidas', { estado, contractual }],
    queryFn: () =>
      api.get<Partida[]>('/partidas', {
        query: { activo: PARAM_ACTIVO[estado], contractual: PARAM_CONTRACTUAL[contractual] },
      }),
  });

  const mutacionEstado = useMutation({
    mutationFn: (datos: { partida: Partida; activar: boolean; motivo: string }) =>
      api.post(`/partidas/${datos.partida.id}/${datos.activar ? 'activar' : 'inactivar'}`, {
        motivo: datos.motivo,
      }),
    onSuccess: async (_resultado, variables) => {
      toast.success(variables.activar ? 'Partida activada' : 'Partida inactivada');
      await refrescarPartidas(queryClient);
      setCambioEstado(null);
    },
    onError: (error) => toast.error(mensajeDeError(error)),
  });

  const columnas = useMemo<ColumnaTabla<Partida>[]>(() => {
    const col = crearColumnas<Partida>();
    const base: ColumnaTabla<Partida>[] = [
      col.accessor('codigo', {
        header: 'Código',
        cell: (ctx) => <span className="cifras font-medium">{ctx.row.original.codigo}</span>,
        meta: { className: 'w-32' },
      }),
      col.accessor('descripcion', { header: 'Descripción' }),
      col.accessor('unidad', { header: 'Unidad', meta: { className: 'w-20' } }),
      col.display({
        id: 'capacidad',
        header: 'Capacidad',
        cell: (ctx) => (
          <span className="cifras whitespace-nowrap">
            {rangoCapacidadPartida(ctx.row.original)}
          </span>
        ),
        meta: { className: 'w-36' },
      }),
      col.accessor('contractual', {
        header: 'Contractual',
        cell: (ctx) =>
          ctx.row.original.contractual ? (
            <Badge variant="outline">Sí</Badge>
          ) : (
            <Badge variant="secondary">No</Badge>
          ),
        meta: { className: 'w-28' },
      }),
      col.display({
        id: 'tarifa',
        header: 'Tarifa vigente',
        meta: { alineacion: 'derecha', className: 'w-36' },
        cell: (ctx) => {
          const t = ctx.row.original.tarifaVigente;
          return t ? (
            <span className="cifras whitespace-nowrap">{formatearTarifa(t.monto, t.moneda)}</span>
          ) : (
            <span className="text-muted-foreground">Sin tarifa</span>
          );
        },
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
        meta: { alineacion: 'derecha', className: admin ? 'w-64' : 'w-28' },
        cell: (ctx) => {
          const partida = ctx.row.original;
          return (
            <div className="flex justify-end gap-1">
              {admin ? (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setDialogo({ abierto: true, partida })}
                >
                  Editar
                </Button>
              ) : null}
              <Button variant="ghost" size="sm" onClick={() => setTarifas(partida.id)}>
                <TagIcon aria-hidden="true" />
                Tarifas
              </Button>
              {admin ? (
                <Button
                  variant="ghost"
                  size="sm"
                  className={partida.activo ? 'text-destructive hover:text-destructive' : undefined}
                  onClick={() => setCambioEstado({ partida, activar: !partida.activo })}
                >
                  {partida.activo ? 'Inactivar' : 'Activar'}
                </Button>
              ) : null}
            </div>
          );
        },
      }),
    ];
  }, [admin]);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-[70ch] text-sm text-muted-foreground">
          Actividades secundarias del contrato. La tarifa tiene vigencia: lo ya valorizado conserva
          la tarifa con la que se valorizó.
        </p>
        {admin ? (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => setImportar(true)}>
              <UploadIcon aria-hidden="true" />
              Importar
            </Button>
            <Button onClick={() => setDialogo({ abierto: true, partida: null })}>
              <PlusIcon aria-hidden="true" />
              Nueva partida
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
          titulo="Partidas y tarifas"
          columnas={columnas}
          datos={consulta.data ?? []}
          cargando={consulta.isLoading}
          textoBusqueda="Buscar por código o descripción"
          obtenerIdFila={(fila) => String(fila.id)}
          barra={
            <div className="flex flex-wrap items-center gap-2">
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
              <Select
                value={contractual}
                onValueChange={(valor) => setContractual(valor as Contractual)}
              >
                <SelectTrigger size="sm" className="w-44" aria-label="Contractual">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="todas">Contractuales y no</SelectItem>
                  <SelectItem value="si">Solo contractuales</SelectItem>
                  <SelectItem value="no">Solo no contractuales</SelectItem>
                </SelectContent>
              </Select>
            </div>
          }
          vacio={{
            titulo: 'No hay partidas',
            descripcion: admin
              ? 'Usa «Nueva partida» o «Importar» para cargar el tarifario.'
              : 'Pide a Coordinación o Gerencia que registre el tarifario.',
          }}
        />
      )}

      <DialogoPartida
        partida={dialogo.partida}
        abierto={dialogo.abierto}
        onAbiertoChange={(abierto) => setDialogo((actual) => ({ ...actual, abierto }))}
      />

      <SheetTarifas partidaId={tarifas} admin={admin} onCerrar={() => setTarifas(null)} />

      {importar ? <DialogoImportarPartidas onCerrar={() => setImportar(false)} /> : null}

      <MotivoDialog
        abierto={cambioEstado !== null}
        onAbiertoChange={(abierto) => (abierto ? undefined : setCambioEstado(null))}
        titulo={cambioEstado?.activar ? 'Activar partida' : 'Inactivar partida'}
        descripcion={
          cambioEstado?.activar
            ? 'La partida volverá a ofrecerse en la prevalorización.'
            : 'La partida dejará de ofrecerse. No se borra: queda en la bitácora con sus tarifas.'
        }
        textoConfirmar={cambioEstado?.activar ? 'Activar' : 'Inactivar'}
        destructivo={!cambioEstado?.activar}
        onConfirmar={async (motivo) => {
          if (cambioEstado) await mutacionEstado.mutateAsync({ ...cambioEstado, motivo });
        }}
      />
    </div>
  );
}
