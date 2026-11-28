import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { LoaderCircleIcon } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { MotivoDialog } from '@/components/motivo-dialog';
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { api, mensajeDeError } from '@/lib/api';
import { useCatalogoItems, useCuadrillas, type CatalogoItem } from '@/lib/datos';
import { hoyISO } from '@/lib/formato';
import type { ServicioRef } from './servicio-comun';

/**
 * Diálogos de las acciones sobre un servicio (reprogramar, cancelar, reasignar y anular).
 * Los usan la bolsa y la ficha. Cada acción lleva motivo y queda en el historial.
 */

export type AccionTipo = 'reprogramar' | 'cancelar' | 'reasignar' | 'anular';

export interface AccionPendiente {
  tipo: AccionTipo;
  servicio: ServicioRef;
}

/** Refresca la bolsa y la ficha del servicio tras un cambio. */
async function refrescar(queryClient: ReturnType<typeof useQueryClient>, id: number) {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: ['servicios'] }),
    queryClient.invalidateQueries({ queryKey: ['servicio', id] }),
    queryClient.invalidateQueries({ queryKey: ['programacion'] }),
    queryClient.invalidateQueries({ queryKey: ['alertas'] }),
  ]);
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
      <FormControl>
        <SelectTrigger className="w-full">
          <SelectValue placeholder={cargando ? 'Cargando motivos…' : 'Elige el motivo'} />
        </SelectTrigger>
      </FormControl>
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

function CampoComentario({ disabled }: { disabled: boolean }) {
  return (
    <FormField
      name="comentario"
      render={({ field }) => (
        <FormItem>
          <FormLabel>Comentario</FormLabel>
          <FormControl>
            <Textarea rows={3} maxLength={500} disabled={disabled} {...field} />
          </FormControl>
          <FormDescription>Opcional. Queda en el historial.</FormDescription>
          <FormMessage />
        </FormItem>
      )}
    />
  );
}

function PieDialogo({
  enviando,
  onCerrar,
  textoCerrar = 'Volver',
  textoConfirmar,
  destructivo = false,
}: {
  enviando: boolean;
  onCerrar: () => void;
  textoCerrar?: string;
  textoConfirmar: string;
  destructivo?: boolean;
}) {
  return (
    <DialogFooter className="mt-1">
      <Button type="button" variant="outline" disabled={enviando} onClick={onCerrar}>
        {textoCerrar}
      </Button>
      <Button type="submit" variant={destructivo ? 'destructive' : 'default'} disabled={enviando}>
        {enviando ? <LoaderCircleIcon className="animate-spin" aria-hidden="true" /> : null}
        {textoConfirmar}
      </Button>
    </DialogFooter>
  );
}

// ───────────── Reprogramar ─────────────

const esquemaReprogramar = z.object({
  fechaProgramada: z.string().min(1, 'Indica la nueva fecha'),
  motivoId: z.string().min(1, 'Elige el motivo'),
  comentario: z.string().trim().max(500, 'Máximo 500 caracteres'),
});
type ValoresReprogramar = z.infer<typeof esquemaReprogramar>;

export function DialogoReprogramar({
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
      await refrescar(queryClient, servicio.id);
      onCerrar();
    } catch (error) {
      form.setError('root', { message: mensajeDeError(error) });
    }
  }

  const enviando = form.formState.isSubmitting;

  return (
    <Dialog open onOpenChange={(abierto) => (abierto || enviando ? undefined : onCerrar())}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Reprogramar servicio</DialogTitle>
          <DialogDescription>
            OT {servicio.ot}. Suma una reprogramación; la fecha anterior queda en el historial.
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
                    <Input type="date" min={hoyISO()} required disabled={enviando} {...field} />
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
            <CampoComentario disabled={enviando} />
            <ErrorRaiz mensaje={form.formState.errors.root?.message} />
            <PieDialogo enviando={enviando} onCerrar={onCerrar} textoConfirmar="Reprogramar" />
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

// ───────────── Cancelar ─────────────

const esquemaCancelar = z.object({
  motivoId: z.string().min(1, 'Elige el motivo'),
  comentario: z.string().trim().max(500, 'Máximo 500 caracteres'),
});
type ValoresCancelar = z.infer<typeof esquemaCancelar>;

export function DialogoCancelar({
  servicio,
  onCerrar,
}: {
  servicio: ServicioRef;
  onCerrar: () => void;
}) {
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
      await refrescar(queryClient, servicio.id);
      onCerrar();
    } catch (error) {
      form.setError('root', { message: mensajeDeError(error) });
    }
  }

  const enviando = form.formState.isSubmitting;

  return (
    <Dialog open onOpenChange={(abierto) => (abierto || enviando ? undefined : onCerrar())}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Cancelar servicio</DialogTitle>
          <DialogDescription>
            OT {servicio.ot}. El servicio pasa a «Cancelado». No se borra: queda en el historial.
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
            <CampoComentario disabled={enviando} />
            <ErrorRaiz mensaje={form.formState.errors.root?.message} />
            <PieDialogo
              enviando={enviando}
              onCerrar={onCerrar}
              textoConfirmar="Cancelar servicio"
              destructivo
            />
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

// ───────────── Reasignar ─────────────

const esquemaReasignar = z.object({
  cuadrillaId: z.string().min(1, 'Elige la cuadrilla'),
  motivoId: z.string().min(1, 'Elige el motivo'),
  comentario: z.string().trim().max(500, 'Máximo 500 caracteres'),
});
type ValoresReasignar = z.infer<typeof esquemaReasignar>;

export function DialogoReasignar({
  servicio,
  onCerrar,
}: {
  servicio: ServicioRef;
  onCerrar: () => void;
}) {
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
      await refrescar(queryClient, servicio.id);
      onCerrar();
    } catch (error) {
      form.setError('root', { message: mensajeDeError(error) });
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
            <CampoComentario disabled={enviando} />
            <ErrorRaiz mensaje={form.formState.errors.root?.message} />
            <PieDialogo enviando={enviando} onCerrar={onCerrar} textoConfirmar="Reasignar" />
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

// ───────────── Anular ─────────────

export function DialogoAnular({
  servicio,
  onCerrar,
}: {
  servicio: ServicioRef;
  onCerrar: () => void;
}) {
  const queryClient = useQueryClient();

  async function anular(motivo: string) {
    try {
      await api.post(`/servicios/${servicio.id}/anular`, { motivo });
    } catch (error) {
      toast.error(mensajeDeError(error));
      throw error;
    }
    toast.success('Servicio anulado');
    await refrescar(queryClient, servicio.id);
  }

  return (
    <MotivoDialog
      abierto
      onAbiertoChange={(abierto) => (abierto ? undefined : onCerrar())}
      titulo="Anular servicio"
      descripcion={`OT ${servicio.ot}. El servicio no se borra: queda anulado y el motivo se guarda en la bitácora.`}
      etiqueta="Motivo de la anulación"
      textoConfirmar="Anular"
      onConfirmar={anular}
    />
  );
}

// ───────────── Despachador ─────────────

/** Muestra el diálogo de la acción pendiente, si hay una. */
export function DialogosAccion({
  accion,
  onCerrar,
}: {
  accion: AccionPendiente | null;
  onCerrar: () => void;
}) {
  if (!accion) return null;
  const { tipo, servicio } = accion;
  // `key` reinicia el formulario si se abre otra acción u otro servicio.
  const clave = `${tipo}-${servicio.id}`;
  switch (tipo) {
    case 'reprogramar':
      return <DialogoReprogramar key={clave} servicio={servicio} onCerrar={onCerrar} />;
    case 'cancelar':
      return <DialogoCancelar key={clave} servicio={servicio} onCerrar={onCerrar} />;
    case 'reasignar':
      return <DialogoReasignar key={clave} servicio={servicio} onCerrar={onCerrar} />;
    case 'anular':
      return <DialogoAnular key={clave} servicio={servicio} onCerrar={onCerrar} />;
  }
}

function ErrorRaiz({ mensaje }: { mensaje: string | undefined }) {
  if (!mensaje) return null;
  return (
    <p role="alert" className="rounded-md bg-error-fondo px-3 py-2 text-sm text-error">
      {mensaje}
    </p>
  );
}
