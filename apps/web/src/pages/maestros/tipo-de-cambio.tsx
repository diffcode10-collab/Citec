import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LoaderCircleIcon, RefreshCwIcon, SearchIcon } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { crearColumnas, DataTable, type ColumnaTabla } from '@/components/data-table';
import { PageHeader } from '@/components/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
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
import { api, mensajeDeError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatearFecha, formatearFechaHora, hoyISO } from '@/lib/formato';
import { puedeAdministrar } from '@/lib/permisos';

type Fuente = 'BCRP' | 'SUNAT' | 'MANUAL';

interface TipoCambio {
  fecha: string;
  compra: string;
  venta: string;
  fuente: Fuente;
  actualizadoEn: string;
  usuario: { id: number; nombre: string } | null;
}

interface TipoCambioVigente {
  fecha: string;
  fechaUsada: string;
  exacto: boolean;
  compra: string;
  venta: string;
  fuente: Fuente;
}

interface ResultadoSincronizacion {
  desde: string;
  hasta: string;
  guardados: number;
  omitidosManuales: number;
  sinCambios: number;
}

const NOMBRE_FUENTE: Record<Fuente, string> = {
  BCRP: 'BCRP',
  SUNAT: 'SUNAT',
  MANUAL: 'Manual',
};

function FuenteBadge({ fuente }: { fuente: Fuente }) {
  return (
    <Badge variant={fuente === 'MANUAL' ? 'secondary' : 'outline'}>{NOMBRE_FUENTE[fuente]}</Badge>
  );
}

// ───────────── Registrar / corregir un día ─────────────

const esquemaRegistro = z
  .object({
    fecha: z.string().min(1, 'Indica la fecha'),
    compra: z
      .string()
      .trim()
      .refine(
        (v) => /^\d{1,6}(\.\d{1,4})?$/.test(v),
        'La compra es un número con hasta 4 decimales',
      ),
    venta: z
      .string()
      .trim()
      .refine(
        (v) => /^\d{1,6}(\.\d{1,4})?$/.test(v),
        'La venta es un número con hasta 4 decimales',
      ),
  })
  .refine((v) => Number(v.venta) >= Number(v.compra), {
    path: ['venta'],
    message: 'La venta no puede ser menor que la compra',
  });
type ValoresRegistro = z.infer<typeof esquemaRegistro>;

function DialogoRegistro({
  inicial,
  abierto,
  onAbiertoChange,
}: {
  inicial: TipoCambio | null;
  abierto: boolean;
  onAbiertoChange: (abierto: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const form = useForm<ValoresRegistro>({
    resolver: zodResolver(esquemaRegistro),
    defaultValues: { fecha: hoyISO(), compra: '', venta: '' },
  });

  useEffect(() => {
    if (abierto) {
      form.reset({
        fecha: inicial?.fecha ?? hoyISO(),
        compra: inicial?.compra ?? '',
        venta: inicial?.venta ?? '',
      });
    }
  }, [abierto, inicial, form]);

  async function enviar(valores: ValoresRegistro) {
    try {
      await api.put(`/tipo-cambio/${valores.fecha}`, {
        compra: valores.compra,
        venta: valores.venta,
      });
      toast.success('Tipo de cambio registrado');
      await queryClient.invalidateQueries({ queryKey: ['tipo-cambio'] });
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
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Registrar o corregir tipo de cambio</DialogTitle>
          <DialogDescription>
            El valor queda con fuente «Manual» y no se sobrescribe al sincronizar con el BCRP.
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
              name="fecha"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Fecha</FormLabel>
                  <FormControl>
                    <Input type="date" max={hoyISO()} disabled={enviando} {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <div className="grid grid-cols-2 gap-3">
              <FormField
                control={form.control}
                name="compra"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Compra</FormLabel>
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
                name="venta"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Venta</FormLabel>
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
            </div>
            <FormDescription>
              Soles por dólar. La venta no puede ser menor que la compra.
            </FormDescription>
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
                Guardar
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

// ───────────── Consulta del tipo de cambio vigente ─────────────

function ConsultaVigente() {
  const [fechaInput, setFechaInput] = useState(hoyISO());
  const [fechaConsulta, setFechaConsulta] = useState(hoyISO());

  const consulta = useQuery({
    queryKey: ['tipo-cambio', 'vigente', fechaConsulta],
    queryFn: () =>
      api.get<TipoCambioVigente>('/tipo-cambio/vigente', { query: { fecha: fechaConsulta } }),
  });

  return (
    <Card>
      <CardHeader className="border-b pb-4">
        <CardTitle className="text-base">Tipo de cambio vigente</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <form
          className="flex items-end gap-2"
          onSubmit={(evento) => {
            evento.preventDefault();
            setFechaConsulta(fechaInput);
          }}
        >
          <div className="grid gap-1.5">
            <Label htmlFor="tc-vigente-fecha">Fecha</Label>
            <Input
              id="tc-vigente-fecha"
              type="date"
              value={fechaInput}
              max={hoyISO()}
              onChange={(evento) => setFechaInput(evento.target.value)}
              className="w-44"
            />
          </div>
          <Button type="submit" variant="outline">
            <SearchIcon aria-hidden="true" />
            Consultar
          </Button>
        </form>

        {consulta.isLoading ? (
          <p className="text-sm text-muted-foreground">Consultando…</p>
        ) : consulta.isError ? (
          <p className="text-sm text-error">{mensajeDeError(consulta.error)}</p>
        ) : consulta.data ? (
          <div className="grid grid-cols-2 gap-4">
            <div>
              <p className="text-xs text-muted-foreground">Compra</p>
              <p className="cifras text-lg font-semibold">{consulta.data.compra}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Venta</p>
              <p className="cifras text-lg font-semibold">{consulta.data.venta}</p>
            </div>
            <div className="col-span-2 text-sm text-muted-foreground">
              {consulta.data.exacto ? (
                <span>
                  Registro del {formatearFecha(consulta.data.fechaUsada)} ·{' '}
                  {NOMBRE_FUENTE[consulta.data.fuente]}
                </span>
              ) : (
                <span>
                  No hay registro para esa fecha. Se usa el del{' '}
                  {formatearFecha(consulta.data.fechaUsada)} ({NOMBRE_FUENTE[consulta.data.fuente]}
                  ).
                </span>
              )}
            </div>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

export function PaginaTipoCambio() {
  const { usuario } = useAuth();
  const admin = puedeAdministrar(usuario?.rol);
  const queryClient = useQueryClient();

  const [dialogo, setDialogo] = useState<{ abierto: boolean; inicial: TipoCambio | null }>({
    abierto: false,
    inicial: null,
  });

  const consulta = useQuery({
    queryKey: ['tipo-cambio', 'lista'],
    queryFn: () => api.get<TipoCambio[]>('/tipo-cambio'),
  });

  const sincronizar = useMutation({
    mutationFn: () => api.post<ResultadoSincronizacion>('/tipo-cambio/sincronizar', {}),
    onSuccess: async (resultado) => {
      toast.success(
        `Sincronización ${formatearFecha(resultado.desde)}–${formatearFecha(resultado.hasta)}: ` +
          `${resultado.guardados} guardados, ${resultado.sinCambios} sin cambios, ` +
          `${resultado.omitidosManuales} manuales sin tocar`,
      );
      await queryClient.invalidateQueries({ queryKey: ['tipo-cambio'] });
    },
    onError: (error) => toast.error(mensajeDeError(error)),
  });

  const columnas = useMemo<ColumnaTabla<TipoCambio>[]>(() => {
    const col = crearColumnas<TipoCambio>();
    const base: ColumnaTabla<TipoCambio>[] = [
      col.accessor('fecha', {
        header: 'Fecha',
        cell: (ctx) => <span className="cifras">{formatearFecha(ctx.row.original.fecha)}</span>,
        meta: { className: 'w-32' },
      }),
      col.accessor('compra', {
        header: 'Compra',
        meta: { alineacion: 'derecha', className: 'w-28' },
      }),
      col.accessor('venta', {
        header: 'Venta',
        meta: { alineacion: 'derecha', className: 'w-28' },
      }),
      col.accessor('fuente', {
        header: 'Fuente',
        cell: (ctx) => <FuenteBadge fuente={ctx.row.original.fuente} />,
        meta: { className: 'w-28' },
      }),
      col.display({
        id: 'actualizado',
        header: 'Actualizado',
        cell: (ctx) => (
          <span className="text-muted-foreground">
            {formatearFechaHora(ctx.row.original.actualizadoEn)}
            {ctx.row.original.usuario ? ` · ${ctx.row.original.usuario.nombre}` : ''}
          </span>
        ),
      }),
    ];
    if (!admin) return base;
    return [
      ...base,
      col.display({
        id: 'acciones',
        header: '',
        meta: { alineacion: 'derecha', className: 'w-28' },
        cell: (ctx) => (
          <div className="flex justify-end">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setDialogo({ abierto: true, inicial: ctx.row.original })}
            >
              Corregir
            </Button>
          </div>
        ),
      }),
    ];
  }, [admin]);

  return (
    <>
      <PageHeader
        titulo="Tipo de cambio"
        descripcion="Cotización del dólar (soles por dólar) para valorizar los servicios."
        acciones={
          admin ? (
            <>
              <Button
                variant="outline"
                disabled={sincronizar.isPending}
                onClick={() => sincronizar.mutate()}
              >
                {sincronizar.isPending ? (
                  <LoaderCircleIcon className="animate-spin" aria-hidden="true" />
                ) : (
                  <RefreshCwIcon aria-hidden="true" />
                )}
                Sincronizar con el BCRP
              </Button>
              <Button
                variant="principal"
                onClick={() => setDialogo({ abierto: true, inicial: null })}
              >
                Registrar día
              </Button>
            </>
          ) : null
        }
      />

      <div className="mb-5 max-w-md">
        <ConsultaVigente />
      </div>

      {consulta.isError ? (
        <div role="alert" className="rounded-md bg-error-fondo px-4 py-3 text-sm text-error">
          {mensajeDeError(consulta.error)}
        </div>
      ) : (
        <DataTable
          titulo="Tipo de cambio reciente"
          columnas={columnas}
          datos={consulta.data ?? []}
          cargando={consulta.isLoading}
          buscable={false}
          obtenerIdFila={(fila) => fila.fecha}
          vacio={{
            titulo: 'No hay tipos de cambio registrados',
            descripcion: admin
              ? 'Sincroniza con el BCRP o registra un día a mano.'
              : 'Pide a Coordinación o Gerencia que sincronice el tipo de cambio.',
          }}
        />
      )}

      <DialogoRegistro
        inicial={dialogo.inicial}
        abierto={dialogo.abierto}
        onAbiertoChange={(abierto) => setDialogo((actual) => ({ ...actual, abierto }))}
      />
    </>
  );
}
