import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import {
  type EstadoHomologacion,
  errorCambioHomologacion,
  errorCambioRequisito,
  exigeComentarioHomologacion,
  homologacionLista,
  NOMBRE_ESTADO_HOMOLOGACION,
  transicionesHomologacion,
} from '@citec/shared';
import {
  ArrowRightLeftIcon,
  BotIcon,
  ChevronDownIcon,
  CircleCheckIcon,
  CircleDashedIcon,
  FileIcon,
  LoaderCircleIcon,
  PlusIcon,
  SendIcon,
} from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { EstadoBadge } from '@/components/estado-badge';
import { HomologacionBadge, HomologacionListaBadge } from '@/components/homologacion-badge';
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
  DropdownMenuLabel,
  DropdownMenuSeparator,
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
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { api, ApiError, mensajeDeError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { NOMBRE_ROL, type Rol } from '@/lib/sesion';
import { ACCEPT_ARCHIVOS, descargarArchivoServicio, subirSustentoRequisito } from '@/lib/ejecucion';
import { formatearFechaHora } from '@/lib/formato';
import {
  type DetalleHomologacion,
  type EntradaHomologacion,
  type RequisitoHomologacion,
  useHomologacion,
} from '@/lib/homologacion';
import {
  puedeGestionarHomologacion,
  puedeReabrirHomologacion,
  puedeRegistrarRequisitos,
} from '@/lib/permisos';
import { cn } from '@/lib/utils';

/** Texto del botón de cada transición: la acción, no el estado de destino. */
const ACCION_TRANSICION: Record<EstadoHomologacion, string> = {
  ELABORADO: 'Volver a elaborado',
  PENDIENTE_HOMOLOGACION: 'Enviar a homologación',
  OBSERVADO: 'Registrar observación',
  LEVANTAMIENTO_OBSERVACIONES: 'Iniciar levantamiento',
  CONCLUIDO: 'Concluir homologación',
};

/** Desde «Levantamiento», volver a «Pendiente» es reenviar; desde «Concluido», reabrir. */
function textoAccion(desde: EstadoHomologacion, hacia: EstadoHomologacion): string {
  if (desde === 'LEVANTAMIENTO_OBSERVACIONES' && hacia === 'PENDIENTE_HOMOLOGACION') {
    return 'Reenviar a homologación';
  }
  if (desde === 'CONCLUIDO') return 'Reabrir homologación';
  return ACCION_TRANSICION[hacia];
}

/** Texto de cada cambio de estado de un requisito (la acción, no el estado de destino). */
function textoAccionRequisito(desde: EstadoHomologacion, hacia: EstadoHomologacion): string {
  if (desde === 'CONCLUIDO') return 'Reabrir requisito';
  if (hacia === 'PENDIENTE_HOMOLOGACION') {
    return desde === 'ELABORADO' ? 'Enviar a homologación' : 'Reenviar a homologación';
  }
  if (hacia === 'OBSERVADO') return 'Marcar observado';
  if (hacia === 'LEVANTAMIENTO_OBSERVACIONES') return 'Iniciar levantamiento';
  return 'Marcar concluido';
}

function useRefrescar(servicioId: number) {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ['homologacion'] }),
      queryClient.invalidateQueries({ queryKey: ['servicio', servicioId] }),
      queryClient.invalidateQueries({ queryKey: ['servicios'] }),
    ]);
}

// ───────────── Cambio de estado ─────────────

function DialogoEstado({
  servicio,
  hacia,
  onCerrar,
}: {
  servicio: DetalleHomologacion;
  hacia: EstadoHomologacion | null;
  onCerrar: () => void;
}) {
  const refrescar = useRefrescar(servicio.id);
  const reabre = servicio.estadoHomologacion === 'CONCLUIDO';
  const obligatorio = hacia !== null && (exigeComentarioHomologacion(hacia) || reabre);
  const esquema = z.object({
    comentario: obligatorio
      ? z
          .string()
          .trim()
          .min(
            3,
            reabre
              ? 'Indica el motivo (al menos 3 caracteres).'
              : 'Indica qué observó la homologación (al menos 3 caracteres).',
          )
          .max(1000, 'Máximo 1000 caracteres.')
      : z.string().trim().max(1000, 'Máximo 1000 caracteres.'),
  });
  const form = useForm<{ comentario: string }>({
    resolver: zodResolver(esquema),
    defaultValues: { comentario: '' },
  });
  const enviando = form.formState.isSubmitting;

  useEffect(() => {
    if (hacia === null) form.reset({ comentario: '' });
  }, [hacia, form]);

  if (hacia === null) return null;
  const desde = servicio.estadoHomologacion ?? 'ELABORADO';

  async function enviar({ comentario }: { comentario: string }) {
    try {
      await api.post(`/homologacion/${servicio.id}/estado`, {
        estado: hacia,
        comentario: comentario || null,
      });
      toast.success(`Homologación: ${NOMBRE_ESTADO_HOMOLOGACION[hacia!]}`);
      await refrescar();
      onCerrar();
    } catch (error) {
      form.setError('root', { message: mensajeDeError(error) });
    }
  }

  return (
    <Dialog open onOpenChange={(abierto) => (!abierto && !enviando ? onCerrar() : undefined)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{textoAccion(desde, hacia)}</DialogTitle>
          <DialogDescription>
            «{NOMBRE_ESTADO_HOMOLOGACION[desde]}» pasa a «{NOMBRE_ESTADO_HOMOLOGACION[hacia]}».
            {reabre
              ? ' El servicio deja de estar listo y no se puede programar hasta concluir de nuevo.'
              : ' Se aplica a los requisitos que corresponden y el estado se recalcula con ellos.'}
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={(evento) => void form.handleSubmit(enviar)(evento)} noValidate>
            <FormField
              control={form.control}
              name="comentario"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>
                    {obligatorio
                      ? reabre
                        ? 'Motivo de la reapertura'
                        : 'Observación de la homologación'
                      : 'Comentario (opcional)'}
                  </FormLabel>
                  <FormControl>
                    <Textarea
                      rows={3}
                      maxLength={1000}
                      required={obligatorio}
                      disabled={enviando}
                      {...field}
                    />
                  </FormControl>
                  {obligatorio ? (
                    <FormDescription>
                      {reabre
                        ? 'Obligatorio: por qué se reabre. Queda en el historial.'
                        : 'Obligatorio: qué falta o qué se debe corregir.'}
                    </FormDescription>
                  ) : null}
                  <FormMessage />
                </FormItem>
              )}
            />
            {form.formState.errors.root ? (
              <p role="alert" className="mt-3 text-sm text-error">
                {form.formState.errors.root.message}
              </p>
            ) : null}
            <DialogFooter className="mt-5">
              <Button type="button" variant="outline" disabled={enviando} onClick={onCerrar}>
                Cancelar
              </Button>
              <Button type="submit" disabled={enviando}>
                {enviando ? <LoaderCircleIcon className="animate-spin" aria-hidden="true" /> : null}
                {textoAccion(desde, hacia)}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

function BloqueEstado({
  servicio,
  gestionar,
  reabrir,
}: {
  servicio: DetalleHomologacion;
  gestionar: boolean;
  reabrir: boolean;
}) {
  const [hacia, setHacia] = useState<EstadoHomologacion | null>(null);
  const desde = servicio.estadoHomologacion ?? 'ELABORADO';
  const vigentes = servicio.requisitos.filter((r) => !r.anuladoEn);
  const requisitos = {
    total: vigentes.length,
    subsanados: vigentes.filter((r) => r.estado === 'CONCLUIDO').length,
  };
  // «Concluido» no se aplica a mano: la homologación concluye sola con sus requisitos.
  const siguientes = transicionesHomologacion(desde).filter((e) => e !== 'CONCLUIDO');
  const acciones = desde === 'CONCLUIDO' ? (reabrir ? siguientes : []) : siguientes;

  return (
    <section
      aria-labelledby="titulo-estado"
      className="sombra-tarjeta rounded-lg border bg-card p-4"
    >
      <h2 id="titulo-estado" className="text-base font-semibold">
        Estado de la homologación
      </h2>
      <p className="mt-2 flex flex-wrap items-center gap-2">
        {homologacionLista(servicio) ? <HomologacionListaBadge /> : null}
        <HomologacionBadge estado={desde} />
      </p>
      <p className="mt-3 text-sm text-muted-foreground">
        {desde === 'CONCLUIDO'
          ? 'La homologación está concluida: el servicio ya se puede programar.'
          : 'Se calcula con el estado de los requisitos y concluye sola cuando todos están concluidos.'}
      </p>
      {gestionar && acciones.length > 0 ? (
        <ul className="mt-4 flex flex-col gap-2">
          {acciones.map((estado) => {
            // El comentario se pide en el diálogo; aquí solo lo que dependen de los requisitos.
            const error = errorCambioHomologacion({
              desde,
              hacia: estado,
              comentario: 'ok',
              requisitos,
              puedeReabrir: reabrir,
            });
            return (
              <li key={estado} className="flex flex-col items-start gap-1">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={error !== null}
                  aria-describedby={error ? `motivo-${estado}` : undefined}
                  onClick={() => setHacia(estado)}
                >
                  {textoAccion(desde, estado)}
                </Button>
                {error ? (
                  <span id={`motivo-${estado}`} className="text-xs text-muted-foreground">
                    {error}
                  </span>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : desde === 'CONCLUIDO' ? (
        <p className="mt-2 text-xs text-muted-foreground">
          Solo Gerencia o Coordinación la reabren, con un motivo.
        </p>
      ) : !gestionar ? (
        <p className="mt-2 text-xs text-muted-foreground">
          El SOMA mueve el estado. Mientras no esté concluida, el servicio no se programa.
        </p>
      ) : null}
      <DialogoEstado servicio={servicio} hacia={hacia} onCerrar={() => setHacia(null)} />
    </section>
  );
}

// ───────────── Requisitos ─────────────

const esquemaRequisito = z.object({
  descripcion: z
    .string()
    .trim()
    .min(3, 'Describe el requisito (al menos 3 caracteres).')
    .max(300, 'Máximo 300 caracteres.'),
  observacion: z.string().trim().max(1000, 'Máximo 1000 caracteres.'),
});
type ValoresRequisito = z.infer<typeof esquemaRequisito>;

function NuevoRequisito({ servicioId }: { servicioId: number }) {
  const refrescar = useRefrescar(servicioId);
  const form = useForm<ValoresRequisito>({
    resolver: zodResolver(esquemaRequisito),
    defaultValues: { descripcion: '', observacion: '' },
  });
  const enviando = form.formState.isSubmitting;

  async function enviar(valores: ValoresRequisito) {
    try {
      await api.post(`/homologacion/${servicioId}/requisitos`, {
        descripcion: valores.descripcion,
        observacion: valores.observacion || null,
      });
      toast.success('Requisito registrado');
      form.reset({ descripcion: '', observacion: '' });
      await refrescar();
    } catch (error) {
      form.setError('root', { message: mensajeDeError(error) });
    }
  }

  return (
    <Form {...form}>
      <form
        onSubmit={(evento) => void form.handleSubmit(enviar)(evento)}
        noValidate
        className="mt-4 grid gap-3 rounded-md bg-muted p-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-start"
        aria-label="Registrar requisito"
      >
        <FormField
          control={form.control}
          name="descripcion"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Requisito</FormLabel>
              <FormControl>
                <Input
                  placeholder="Ej.: SCTR vigente del personal"
                  maxLength={300}
                  required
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
          name="observacion"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Observación (opcional)</FormLabel>
              <FormControl>
                <Input maxLength={1000} disabled={enviando} {...field} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <Button type="submit" disabled={enviando} className="sm:mt-[1.375rem]">
          {enviando ? (
            <LoaderCircleIcon className="animate-spin" aria-hidden="true" />
          ) : (
            <PlusIcon aria-hidden="true" />
          )}
          Agregar requisito
        </Button>
        {form.formState.errors.root ? (
          <p role="alert" className="text-sm text-error sm:col-span-3">
            {form.formState.errors.root.message}
          </p>
        ) : null}
      </form>
    </Form>
  );
}

type AccionRequisito =
  | {
      tipo: 'editar' | 'sustento' | 'anular';
      requisito: RequisitoHomologacion;
    }
  | { tipo: 'estado'; requisito: RequisitoHomologacion; hacia: EstadoHomologacion }
  | null;

/** Editar la descripción y la observación del requisito. */
function DialogoRequisito({
  accion,
  servicioId,
  editarDescripcion,
  onCerrar,
}: {
  accion: AccionRequisito;
  servicioId: number;
  editarDescripcion: boolean;
  onCerrar: () => void;
}) {
  const refrescar = useRefrescar(servicioId);
  const form = useForm<ValoresRequisito>({
    resolver: zodResolver(esquemaRequisito),
    defaultValues: { descripcion: '', observacion: '' },
  });
  const enviando = form.formState.isSubmitting;
  const requisito = accion?.requisito;

  useEffect(() => {
    form.reset({
      descripcion: requisito?.descripcion ?? '',
      observacion: requisito?.observacion ?? '',
    });
  }, [requisito, form]);

  if (accion?.tipo !== 'editar') return null;

  async function enviar(valores: ValoresRequisito) {
    try {
      await api.patch(`/homologacion/requisitos/${requisito!.id}`, {
        ...(editarDescripcion ? { descripcion: valores.descripcion } : {}),
        observacion: valores.observacion || null,
      });
      toast.success('Requisito actualizado');
      await refrescar();
      onCerrar();
    } catch (error) {
      form.setError('root', { message: mensajeDeError(error) });
    }
  }

  return (
    <Dialog open onOpenChange={(abierto) => (!abierto && !enviando ? onCerrar() : undefined)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Editar requisito</DialogTitle>
          <DialogDescription>El cambio queda en el historial del servicio.</DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form
            onSubmit={(evento) => void form.handleSubmit(enviar)(evento)}
            noValidate
            className="grid gap-4"
          >
            <FormField
              control={form.control}
              name="descripcion"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Requisito</FormLabel>
                  <FormControl>
                    <Input
                      maxLength={300}
                      required
                      disabled={enviando || !editarDescripcion}
                      {...field}
                    />
                  </FormControl>
                  {!editarDescripcion ? (
                    <FormDescription>La descripción la corrige el analista.</FormDescription>
                  ) : null}
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="observacion"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Observación</FormLabel>
                  <FormControl>
                    <Textarea rows={3} maxLength={1000} disabled={enviando} {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            {form.formState.errors.root ? (
              <p role="alert" className="text-sm text-error">
                {form.formState.errors.root.message}
              </p>
            ) : null}
            <DialogFooter>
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

/** Cambia el estado de un requisito. La observación queda como comentario del requisito. */
function DialogoEstadoRequisito({
  accion,
  servicioId,
  reabrir,
  onCerrar,
}: {
  accion: AccionRequisito;
  servicioId: number;
  reabrir: boolean;
  onCerrar: () => void;
}) {
  const refrescar = useRefrescar(servicioId);
  const hacia = accion?.tipo === 'estado' ? accion.hacia : null;
  const requisito = accion?.tipo === 'estado' ? accion.requisito : null;
  const reabre = requisito?.estado === 'CONCLUIDO';
  const obligatorio = hacia !== null && (exigeComentarioHomologacion(hacia) || reabre);
  const esquema = z.object({
    comentario: obligatorio
      ? z
          .string()
          .trim()
          .min(
            3,
            reabre
              ? 'Indica el motivo (al menos 3 caracteres).'
              : 'Indica qué se observó (al menos 3 caracteres).',
          )
          .max(1000, 'Máximo 1000 caracteres.')
      : z.string().trim().max(1000, 'Máximo 1000 caracteres.'),
  });
  const form = useForm<{ comentario: string }>({
    resolver: zodResolver(esquema),
    defaultValues: { comentario: '' },
  });
  const enviando = form.formState.isSubmitting;

  useEffect(() => {
    form.reset({ comentario: reabre ? '' : (requisito?.observacion ?? '') });
  }, [requisito, reabre, form]);

  if (!requisito || !hacia) return null;
  const desde = requisito.estado;
  const titulo = textoAccionRequisito(desde, hacia);

  async function enviar({ comentario }: { comentario: string }) {
    const error = errorCambioRequisito({ desde, hacia: hacia!, comentario, puedeReabrir: reabrir });
    if (error) {
      form.setError('root', { message: error });
      return;
    }
    try {
      await api.post(`/homologacion/requisitos/${requisito!.id}/estado`, {
        estado: hacia,
        comentario: comentario || null,
      });
      toast.success(`Requisito: ${NOMBRE_ESTADO_HOMOLOGACION[hacia!]}`);
      await refrescar();
      onCerrar();
    } catch (e) {
      form.setError('root', { message: mensajeDeError(e) });
    }
  }

  return (
    <Dialog open onOpenChange={(abierto) => (!abierto && !enviando ? onCerrar() : undefined)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{titulo}</DialogTitle>
          <DialogDescription>
            «{requisito.descripcion}»: «{NOMBRE_ESTADO_HOMOLOGACION[desde]}» pasa a «
            {NOMBRE_ESTADO_HOMOLOGACION[hacia]}».
            {hacia === 'CONCLUIDO'
              ? ' Si todos los requisitos quedan concluidos, la homologación concluye sola.'
              : ''}
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={(evento) => void form.handleSubmit(enviar)(evento)} noValidate>
            <FormField
              control={form.control}
              name="comentario"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>
                    {reabre
                      ? 'Motivo de la reapertura'
                      : obligatorio
                        ? 'Observación'
                        : 'Observación (opcional)'}
                  </FormLabel>
                  <FormControl>
                    <Textarea
                      rows={3}
                      maxLength={1000}
                      required={obligatorio}
                      disabled={enviando}
                      {...field}
                    />
                  </FormControl>
                  {obligatorio ? (
                    <FormDescription>
                      {reabre
                        ? 'Obligatorio: por qué se reabre. Queda en el historial.'
                        : 'Obligatorio: qué falta o qué se debe corregir.'}
                    </FormDescription>
                  ) : null}
                  <FormMessage />
                </FormItem>
              )}
            />
            {form.formState.errors.root ? (
              <p role="alert" className="mt-3 text-sm text-error">
                {form.formState.errors.root.message}
              </p>
            ) : null}
            <DialogFooter className="mt-5">
              <Button type="button" variant="outline" disabled={enviando} onClick={onCerrar}>
                Cancelar
              </Button>
              <Button type="submit" disabled={enviando}>
                {enviando ? <LoaderCircleIcon className="animate-spin" aria-hidden="true" /> : null}
                {titulo}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

function DialogoSustento({
  requisito,
  servicioId,
  onCerrar,
}: {
  requisito: RequisitoHomologacion | null;
  servicioId: number;
  onCerrar: () => void;
}) {
  const refrescar = useRefrescar(servicioId);
  const idArchivo = useId();
  const [archivo, setArchivo] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    setArchivo(null);
    setError(null);
  }, [requisito]);

  if (!requisito) return null;

  async function enviar(evento: React.FormEvent) {
    evento.preventDefault();
    if (!archivo) {
      setError('Elige el archivo de sustento.');
      return;
    }
    setEnviando(true);
    try {
      await subirSustentoRequisito(requisito!.id, archivo);
      toast.success('Sustento adjunto');
      await refrescar();
      onCerrar();
    } catch (e) {
      setError(mensajeDeError(e));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Dialog open onOpenChange={(abierto) => (!abierto && !enviando ? onCerrar() : undefined)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Adjuntar sustento</DialogTitle>
          <DialogDescription>
            «{requisito.descripcion}». El archivo queda también en los documentos del servicio.
            {requisito.sustento ? ' Reemplaza al sustento actual (que no se borra).' : ''}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={(evento) => void enviar(evento)} noValidate className="grid gap-2">
          <label htmlFor={idArchivo} className="text-sm font-medium">
            Archivo
          </label>
          <Input
            id={idArchivo}
            type="file"
            accept={ACCEPT_ARCHIVOS}
            required
            disabled={enviando}
            aria-invalid={error ? true : undefined}
            aria-describedby={`${idArchivo}-ayuda`}
            onChange={(evento) => {
              setArchivo(evento.target.files?.[0] ?? null);
              setError(null);
            }}
          />
          <p id={`${idArchivo}-ayuda`} className="text-xs text-muted-foreground">
            PDF, imagen, Word o Excel; máximo 20 MB.
          </p>
          {error ? (
            <p role="alert" className="text-sm text-error">
              {error}
            </p>
          ) : null}
          <DialogFooter className="mt-3">
            <Button type="button" variant="outline" disabled={enviando} onClick={onCerrar}>
              Cancelar
            </Button>
            <Button type="submit" disabled={enviando}>
              {enviando ? <LoaderCircleIcon className="animate-spin" aria-hidden="true" /> : null}
              Adjuntar
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function FilaRequisito({
  requisito,
  abierta,
  gestionar,
  registrar,
  reabrir,
  onAccion,
}: {
  requisito: RequisitoHomologacion;
  /** La homologación aún admite cambios (no está concluida). */
  abierta: boolean;
  gestionar: boolean;
  registrar: boolean;
  /** Gerencia o Coordinación: pueden reabrir lo concluido. */
  reabrir: boolean;
  onAccion: (accion: NonNullable<AccionRequisito>) => void;
}) {
  const anulado = requisito.anuladoEn !== null;
  // Concluida la homologación, solo queda reabrir un requisito (Gerencia o Coordinación).
  const concluido = requisito.estado === 'CONCLUIDO';
  const puedeCambiar = gestionar && (concluido ? reabrir : abierta);
  const siguientes = puedeCambiar ? transicionesHomologacion(requisito.estado) : [];
  const operable = !anulado && (abierta || siguientes.length > 0);
  return (
    <li className={cn('flex flex-wrap items-start gap-3 py-3', anulado && 'opacity-60')}>
      <span className="mt-0.5" aria-hidden="true">
        {requisito.estado === 'CONCLUIDO' ? (
          <CircleCheckIcon className="size-4 text-exito" />
        ) : (
          <CircleDashedIcon className="size-4 text-muted-foreground" />
        )}
      </span>
      <div className="min-w-0 flex-1">
        <p className={cn('text-sm font-medium', anulado && 'line-through')}>
          {requisito.descripcion}
        </p>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
          {anulado ? (
            <Badge variant="outline">Anulado</Badge>
          ) : siguientes.length === 0 ? (
            // Si el estado se puede cambiar, lo muestra el selector de la derecha.
            <HomologacionBadge estado={requisito.estado} />
          ) : null}
          {requisito.estado === 'CONCLUIDO' && requisito.subsanadoPor ? (
            <span>
              por {requisito.subsanadoPor.nombre} · {formatearFechaHora(requisito.subsanadoEn)}
            </span>
          ) : requisito.creadoPor ? (
            <span>· Registrado por {requisito.creadoPor.nombre}</span>
          ) : null}
        </p>
        {requisito.observacion ? (
          <p className="mt-1 text-sm whitespace-pre-line">
            <span className="text-muted-foreground">Observación: </span>
            {requisito.observacion}
          </p>
        ) : null}
        {anulado && requisito.motivoAnulacion ? (
          <p className="mt-1 text-sm">
            <span className="text-muted-foreground">Motivo de anulación: </span>
            {requisito.motivoAnulacion}
          </p>
        ) : null}
        {requisito.sustento ? (
          <Button
            variant="link"
            size="sm"
            className="mt-1 h-auto px-0"
            disabled={requisito.sustento.anuladoEn !== null}
            onClick={() =>
              void descargarArchivoServicio(requisito.sustento!).catch((e: unknown) =>
                toast.error(mensajeDeError(e)),
              )
            }
          >
            <FileIcon aria-hidden="true" />
            {requisito.sustento.nombreOriginal}
            <span className="sr-only"> (descargar sustento)</span>
          </Button>
        ) : (
          <p className="mt-1 text-xs text-muted-foreground">Sin sustento adjunto</p>
        )}
      </div>
      {operable ? (
        <div className="flex flex-wrap items-center justify-end gap-2">
          {siguientes.length > 0 ? (
            // REQ-079: el estado se cambia con un selector a la vista, no con un menú de tres puntos.
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="outline"
                  size="sm"
                  aria-label={`Cambiar estado del requisito ${requisito.descripcion}`}
                >
                  <span className="text-muted-foreground">Estado:</span>
                  {NOMBRE_ESTADO_HOMOLOGACION[requisito.estado]}
                  <ChevronDownIcon aria-hidden="true" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuLabel>Cambiar estado</DropdownMenuLabel>
                {siguientes.map((hacia) => (
                  <DropdownMenuItem
                    key={hacia}
                    onSelect={() => onAccion({ tipo: 'estado', requisito, hacia })}
                  >
                    {textoAccionRequisito(requisito.estado, hacia)}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
          {abierta ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="outline"
                  size="sm"
                  aria-label={`Acciones del requisito ${requisito.descripcion}`}
                >
                  Opciones
                  <ChevronDownIcon aria-hidden="true" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => onAccion({ tipo: 'sustento', requisito })}>
                  {requisito.sustento ? 'Reemplazar sustento' : 'Adjuntar sustento'}
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => onAccion({ tipo: 'editar', requisito })}>
                  Editar
                </DropdownMenuItem>
                {registrar ? (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      variant="destructive"
                      onSelect={() => onAccion({ tipo: 'anular', requisito })}
                    >
                      Anular
                    </DropdownMenuItem>
                  </>
                ) : null}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

function BloqueRequisitos({
  servicio,
  gestionar,
  registrar,
  reabrir,
}: {
  servicio: DetalleHomologacion;
  gestionar: boolean;
  registrar: boolean;
  reabrir: boolean;
}) {
  const refrescar = useRefrescar(servicio.id);
  const [verAnulados, setVerAnulados] = useState(false);
  const [accion, setAccion] = useState<AccionRequisito>(null);
  const abierta = servicio.requiereHomologacion && servicio.estadoHomologacion !== 'CONCLUIDO';
  const vigentes = servicio.requisitos.filter((r) => !r.anuladoEn);
  const anulados = servicio.requisitos.length - vigentes.length;
  const concluidos = vigentes.filter((r) => r.estado === 'CONCLUIDO').length;
  const visibles = verAnulados ? servicio.requisitos : vigentes;

  return (
    <section
      aria-labelledby="titulo-requisitos"
      className="sombra-tarjeta rounded-lg border bg-card p-4 text-card-foreground md:p-5"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="titulo-requisitos" className="text-base font-semibold">
          Requisitos
          <span className="cifras ml-2 font-normal text-muted-foreground">
            {vigentes.length === 0
              ? 'ninguno todavía'
              : `${concluidos} de ${vigentes.length} concluidos`}
          </span>
        </h2>
        {anulados > 0 ? (
          <Button
            variant="ghost"
            size="sm"
            aria-pressed={verAnulados}
            onClick={() => setVerAnulados(!verAnulados)}
          >
            {verAnulados ? 'Ocultar anulados' : `Ver anulados (${anulados})`}
          </Button>
        ) : null}
      </div>

      {visibles.length === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">
          {registrar && abierta
            ? 'Registra lo que pide la homologación (SCTR, inducción, pólizas…). Sin requisitos no se puede enviar a homologación.'
            : 'El analista aún no registra los requisitos de esta homologación.'}
        </p>
      ) : (
        <ul className="mt-1 divide-y">
          {visibles.map((requisito) => (
            <FilaRequisito
              key={requisito.id}
              requisito={requisito}
              abierta={abierta}
              gestionar={gestionar}
              registrar={registrar}
              reabrir={reabrir}
              onAccion={setAccion}
            />
          ))}
        </ul>
      )}

      {registrar && abierta ? <NuevoRequisito servicioId={servicio.id} /> : null}

      <DialogoRequisito
        accion={accion}
        servicioId={servicio.id}
        editarDescripcion={registrar}
        onCerrar={() => setAccion(null)}
      />
      <DialogoEstadoRequisito
        accion={accion}
        servicioId={servicio.id}
        reabrir={reabrir}
        onCerrar={() => setAccion(null)}
      />
      <DialogoSustento
        requisito={accion?.tipo === 'sustento' ? accion.requisito : null}
        servicioId={servicio.id}
        onCerrar={() => setAccion(null)}
      />
      <MotivoDialog
        abierto={accion?.tipo === 'anular'}
        onAbiertoChange={(abierto) => (abierto ? undefined : setAccion(null))}
        titulo="Anular requisito"
        descripcion="El requisito no se borra: queda anulado, deja de contar para concluir y el motivo queda en el historial."
        onConfirmar={async (motivo) => {
          if (accion?.tipo !== 'anular') return;
          try {
            await api.post(`/homologacion/requisitos/${accion.requisito.id}/anular`, { motivo });
            toast.success('Requisito anulado');
            await refrescar();
          } catch (error) {
            toast.error(mensajeDeError(error));
            throw error;
          }
        }}
      />
    </section>
  );
}

// ───────────── Historial y comentarios ─────────────

/** Qué hizo la entrada: un cambio de estado de la homologación, un comentario o una acción. */
function accionDeEntrada(entrada: EntradaHomologacion): string | null {
  const antes = (entrada.antes as { estadoHomologacion?: EstadoHomologacion } | null)
    ?.estadoHomologacion;
  const despues = (entrada.despues as { estadoHomologacion?: EstadoHomologacion } | null)
    ?.estadoHomologacion;
  if (despues) {
    return antes
      ? `Homologación: ${NOMBRE_ESTADO_HOMOLOGACION[antes]} → ${NOMBRE_ESTADO_HOMOLOGACION[despues]}`
      : `Homologación: ${NOMBRE_ESTADO_HOMOLOGACION[despues]}`;
  }
  // Un comentario suelto no tiene «después»; lo demás son acciones sobre los requisitos.
  return entrada.despues ? 'Requisitos' : null;
}

function iniciales(nombre: string): string {
  return nombre
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((parte) => parte[0]!.toUpperCase())
    .join('');
}

const esquemaComentario = z.object({
  comentario: z
    .string()
    .trim()
    .min(3, 'Escribe el comentario (al menos 3 caracteres).')
    .max(1000, 'Máximo 1000 caracteres.'),
});

function BloqueHistorial({ servicio }: { servicio: DetalleHomologacion }) {
  const refrescar = useRefrescar(servicio.id);
  const form = useForm<{ comentario: string }>({
    resolver: zodResolver(esquemaComentario),
    defaultValues: { comentario: '' },
  });
  const enviando = form.formState.isSubmitting;
  const { usuario } = useAuth();
  // La API entrega lo más reciente primero; una conversación se lee de arriba hacia abajo.
  const mensajes = [...servicio.historial].reverse();
  const lista = useRef<HTMLOListElement>(null);
  const ultimo = mensajes.at(-1)?.id;
  useEffect(() => {
    // Como en un chat, la vista queda en el último mensaje.
    const nodo = lista.current;
    if (nodo) nodo.scrollTop = nodo.scrollHeight;
  }, [ultimo]);

  async function enviar({ comentario }: { comentario: string }) {
    try {
      await api.post(`/homologacion/${servicio.id}/comentarios`, { comentario });
      form.reset({ comentario: '' });
      await refrescar();
    } catch (error) {
      form.setError('root', { message: mensajeDeError(error) });
    }
  }

  return (
    <section
      aria-labelledby="titulo-historial-homologacion"
      className="sombra-tarjeta rounded-lg border bg-card p-4 text-card-foreground md:p-5"
    >
      <h2 id="titulo-historial-homologacion" className="mb-3 text-base font-semibold">
        Comentarios e historial
      </h2>
      {mensajes.length === 0 ? (
        <p className="text-sm text-muted-foreground">Sin movimientos todavía.</p>
      ) : (
        // REQ-079: el historial se lee como una conversación; lo propio va a la derecha.
        <ol
          ref={lista}
          aria-label="Historial de la homologación"
          className="flex max-h-[32rem] flex-col gap-3 overflow-y-auto rounded-lg border bg-muted/40 p-3"
        >
          {mensajes.map((entrada) => {
            const accion = accionDeEntrada(entrada);
            const autor = entrada.usuario?.nombre ?? 'Sistema';
            const rol = entrada.usuario?.rol ? NOMBRE_ROL[entrada.usuario.rol as Rol] : null;
            const propio =
              entrada.usuario !== null && String(entrada.usuario.id) === String(usuario?.id);
            return (
              <li
                key={entrada.id}
                className={cn(
                  'flex max-w-[85%] items-end gap-2',
                  propio && 'flex-row-reverse self-end',
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    'flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold',
                    propio
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-background text-foreground ring-1 ring-border',
                  )}
                >
                  {entrada.usuario ? iniciales(autor) : <BotIcon className="size-4" />}
                </span>
                <div
                  className={cn(
                    'min-w-0 rounded-2xl px-3 py-2 text-sm shadow-xs',
                    propio ? 'rounded-br-sm bg-primary/10' : 'rounded-bl-sm bg-background',
                  )}
                >
                  <p className="text-xs font-semibold">
                    {propio ? 'Tú' : autor}
                    {rol ? (
                      <span className="font-normal text-muted-foreground"> · {rol}</span>
                    ) : null}
                  </p>
                  {accion ? (
                    <p className="mt-1 flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                      <ArrowRightLeftIcon aria-hidden="true" className="size-3.5 shrink-0" />
                      {accion}
                    </p>
                  ) : null}
                  {entrada.comentario ? (
                    <p className="mt-1 break-words whitespace-pre-line">{entrada.comentario}</p>
                  ) : null}
                  <time
                    dateTime={entrada.fecha}
                    className="cifras mt-1 block text-right text-[0.6875rem] text-muted-foreground"
                  >
                    {formatearFechaHora(entrada.fecha)}
                  </time>
                </div>
              </li>
            );
          })}
        </ol>
      )}
      {servicio.requiereHomologacion ? (
        <Form {...form}>
          <form
            onSubmit={(evento) => void form.handleSubmit(enviar)(evento)}
            noValidate
            className="mt-4 grid gap-2 border-t pt-4"
          >
            <FormField
              control={form.control}
              name="comentario"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="sr-only">Comentario</FormLabel>
                  <FormControl>
                    <Textarea
                      rows={2}
                      maxLength={1000}
                      placeholder="Escribe un mensaje para el equipo"
                      disabled={enviando}
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            {form.formState.errors.root ? (
              <p role="alert" className="text-sm text-error">
                {form.formState.errors.root.message}
              </p>
            ) : null}
            <Button type="submit" size="sm" disabled={enviando} className="w-fit justify-self-end">
              {enviando ? <LoaderCircleIcon className="animate-spin" aria-hidden="true" /> : null}
              <SendIcon aria-hidden="true" />
              Enviar
            </Button>
          </form>
        </Form>
      ) : null}
    </section>
  );
}

// ───────────── Página ─────────────

export function PaginaDetalleHomologacion({ servicioId }: { servicioId: number }) {
  const { usuario } = useAuth();
  const gestionar = puedeGestionarHomologacion(usuario?.rol);
  const registrar = puedeRegistrarRequisitos(usuario?.rol);
  const reabrir = puedeReabrirHomologacion(usuario?.rol);
  const idValido = Number.isInteger(servicioId) && servicioId > 0;
  const consulta = useHomologacion(idValido ? servicioId : null);
  const servicio = consulta.data;

  const volver = (
    <Link to="/homologacion" className="underline underline-offset-2 hover:text-foreground">
      Homologación
    </Link>
  );

  if (!idValido || consulta.isError) {
    const noExiste =
      !idValido || (consulta.error instanceof ApiError && consulta.error.statusCode === 404);
    return (
      <>
        <PageHeader titulo="Homologación" descripcion={volver} />
        <div role="alert" className="rounded-md bg-error-fondo px-4 py-3 text-sm text-error">
          {noExiste
            ? 'No se encontró el servicio. Puede que no exista o que sea de una base que no tienes asignada.'
            : mensajeDeError(consulta.error)}
        </div>
      </>
    );
  }

  if (!servicio) {
    return (
      <>
        <PageHeader titulo="Homologación" descripcion={volver} />
        <div className="flex flex-col gap-3" aria-busy="true">
          <Skeleton className="h-6 w-64" />
          <Skeleton className="h-48 w-full" />
        </div>
      </>
    );
  }

  return (
    <>
      <PageHeader
        titulo={`Homologación · Acta ${servicio.codigoActa}`}
        descripcion={
          <>
            {volver} · {servicio.actividad.nombre} ·{' '}
            <Link
              to="/servicios/$servicioId"
              params={{ servicioId: String(servicio.id) }}
              className="underline underline-offset-2 hover:text-foreground"
            >
              Ver ficha del servicio
            </Link>
          </>
        }
        className="mb-3"
      />

      <div className="mb-5 flex flex-wrap items-center gap-2">
        <EstadoBadge estado={servicio.estado} />
        <Badge variant="outline">{servicio.base.nombre}</Badge>
        <span className="text-sm text-muted-foreground">
          <span className="cifras">{servicio.instalacion.numero}</span> ·{' '}
          {servicio.instalacion.razonSocial}
        </span>
      </div>

      {!servicio.requiereHomologacion ? (
        <div role="status" className="mb-5 rounded-md bg-muted px-4 py-3 text-sm">
          Este servicio ya no requiere homologación. Sus requisitos y su historial se conservan.
        </div>
      ) : null}
      {servicio.anuladoEn ? (
        <div role="status" className="mb-5 rounded-md bg-error-fondo px-4 py-3 text-sm text-error">
          Servicio anulado el {formatearFechaHora(servicio.anuladoEn)}: no admite cambios.
        </div>
      ) : null}

      {/* En pantallas angostas el estado va primero; desde lg, a la derecha. */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(16rem,22rem)]">
        {servicio.requiereHomologacion ? (
          <div className="lg:col-start-2 lg:row-start-1">
            <BloqueEstado
              servicio={servicio}
              gestionar={gestionar && !servicio.anuladoEn}
              reabrir={reabrir}
            />
          </div>
        ) : null}
        <div className="flex min-w-0 flex-col gap-4 lg:col-start-1 lg:row-start-1">
          <BloqueRequisitos
            servicio={servicio}
            gestionar={gestionar && !servicio.anuladoEn}
            registrar={registrar && !servicio.anuladoEn}
            reabrir={reabrir && !servicio.anuladoEn}
          />
          <BloqueHistorial servicio={servicio} />
        </div>
      </div>
    </>
  );
}
