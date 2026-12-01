import { ETIQUETAS_PRIORIDAD, PRIORIDADES, type Prioridad } from '@citec/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { CircleAlertIcon, LoaderCircleIcon } from 'lucide-react';
import { useId, useState } from 'react';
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
import { useCatalogoItems, useCuadrillas, type CatalogoItem, type CuadrillaRef } from '@/lib/datos';
import { esErrorR1 } from '@/lib/ejecucion';
import { hoyISO } from '@/lib/formato';
import { cn } from '@/lib/utils';
import type { ServicioRef } from './servicio-comun';

/**
 * Diálogos de las acciones sobre un servicio (programar, quitar la programación, reprogramar,
 * cancelar, reasignar y anular). Los usan la bolsa y la ficha. Todo queda en el historial.
 */

export type AccionTipo =
  'programar' | 'desprogramar' | 'reprogramar' | 'cancelar' | 'reasignar' | 'anular';

/** Error de la API para mostrar en el diálogo; `r1` si falta la prevalorización (regla R1). */
interface ErrorAccion {
  mensaje: string;
  r1: boolean;
}

function errorDeAccion(error: unknown): ErrorAccion {
  return { mensaje: mensajeDeError(error), r1: esErrorR1(error) };
}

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

function SelectCuadrilla({
  valor,
  onCambiar,
  cuadrillas,
  cargando,
  disabled,
}: {
  valor: string;
  onCambiar: (valor: string) => void;
  cuadrillas: CuadrillaRef[];
  cargando: boolean;
  disabled?: boolean;
}) {
  return (
    <>
      <Select value={valor} onValueChange={onCambiar} disabled={disabled || cargando}>
        <FormControl>
          <SelectTrigger className="w-full">
            <SelectValue placeholder={cargando ? 'Cargando cuadrillas…' : 'Elige la cuadrilla'} />
          </SelectTrigger>
        </FormControl>
        <SelectContent>
          {cuadrillas.map((cuadrilla) => (
            <SelectItem key={cuadrilla.id} value={String(cuadrilla.id)}>
              {cuadrilla.codigo}
              {cuadrilla.nombre ? ` · ${cuadrilla.nombre}` : ''}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {!cargando && cuadrillas.length === 0 ? (
        <FormDescription className="text-error">
          Esta base no tiene cuadrillas activas.
        </FormDescription>
      ) : null}
    </>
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
  const [error, setError] = useState<ErrorAccion | null>(null);

  async function enviar(valores: ValoresReprogramar) {
    setError(null);
    try {
      await api.post(`/servicios/${servicio.id}/reprogramar`, {
        fechaProgramada: valores.fechaProgramada,
        motivoId: Number(valores.motivoId),
        comentario: valores.comentario || undefined,
      });
      toast.success('Servicio reprogramado');
      await refrescar(queryClient, servicio.id);
      onCerrar();
    } catch (causa) {
      setError(errorDeAccion(causa));
    }
  }

  const enviando = form.formState.isSubmitting;

  return (
    <Dialog open onOpenChange={(abierto) => (abierto || enviando ? undefined : onCerrar())}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Reprogramar servicio</DialogTitle>
          <DialogDescription>
            Acta {servicio.codigoActa}. Suma una reprogramación; la fecha anterior queda en el
            historial.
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
            <ErrorRaiz error={error} servicioId={servicio.id} />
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
  const [error, setError] = useState<ErrorAccion | null>(null);

  async function enviar(valores: ValoresCancelar) {
    setError(null);
    try {
      await api.post(`/servicios/${servicio.id}/cancelar`, {
        motivoId: Number(valores.motivoId),
        comentario: valores.comentario || undefined,
      });
      toast.success('Servicio cancelado');
      await refrescar(queryClient, servicio.id);
      onCerrar();
    } catch (causa) {
      setError(errorDeAccion(causa));
    }
  }

  const enviando = form.formState.isSubmitting;

  return (
    <Dialog open onOpenChange={(abierto) => (abierto || enviando ? undefined : onCerrar())}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Cancelar servicio</DialogTitle>
          <DialogDescription>
            Acta {servicio.codigoActa}. El servicio pasa a «Cancelado». No se borra: queda en el
            historial.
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
            <ErrorRaiz error={error} servicioId={servicio.id} />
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
  const [error, setError] = useState<ErrorAccion | null>(null);

  async function enviar(valores: ValoresReasignar) {
    setError(null);
    try {
      await api.post(`/servicios/${servicio.id}/reasignar`, {
        cuadrillaId: Number(valores.cuadrillaId),
        motivoId: Number(valores.motivoId),
        comentario: valores.comentario || undefined,
      });
      toast.success('Servicio reasignado');
      await refrescar(queryClient, servicio.id);
      onCerrar();
    } catch (causa) {
      setError(errorDeAccion(causa));
    }
  }

  const enviando = form.formState.isSubmitting;

  return (
    <Dialog open onOpenChange={(abierto) => (abierto || enviando ? undefined : onCerrar())}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Reasignar cuadrilla</DialogTitle>
          <DialogDescription>
            Acta {servicio.codigoActa}. Solo cuadrillas activas de la base del servicio.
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
                  <SelectCuadrilla
                    valor={field.value}
                    onCambiar={field.onChange}
                    cuadrillas={cuadrillas.data ?? []}
                    cargando={cuadrillas.isLoading}
                    disabled={enviando}
                  />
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
            <ErrorRaiz error={error} servicioId={servicio.id} />
            <PieDialogo enviando={enviando} onCerrar={onCerrar} textoConfirmar="Reasignar" />
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

// ───────────── Programar ─────────────

const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
/** Horas con hasta 2 decimales; se acepta coma o punto («1,5» o «1.5»). */
const DURACION = /^\d{1,2}([.,]\d{1,2})?$/;

const esquemaProgramar = z.object({
  cuadrillaId: z.string().min(1, 'Elige la cuadrilla'),
  fechaProgramada: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Indica el día'),
  horaProgramada: z
    .string()
    .refine((v) => v === '' || HORA.test(v), 'La hora debe tener el formato HH:mm (24 h)'),
  duracionHoras: z
    .string()
    .trim()
    .refine(
      (v) => v === '' || (DURACION.test(v) && /[1-9]/.test(v)),
      'Indica las horas, por ejemplo 2 o 1.5',
    ),
  /** REQ-055: solo Baja, Media o Alta; vacío si no se indica. */
  prioridad: z.union([z.enum(PRIORIDADES), z.literal('')], 'Elige Baja, Media o Alta'),
  coordinadoConCliente: z.boolean(),
});
type ValoresProgramar = z.infer<typeof esquemaProgramar>;

interface RespuestaProgramar {
  advertencias?: string[];
}

/** Valores iniciales a partir de la programación que ya tenga el servicio (si se conoce). */
function valoresIniciales(servicio: ServicioRef): ValoresProgramar {
  return {
    cuadrillaId: servicio.cuadrillaId != null ? String(servicio.cuadrillaId) : '',
    fechaProgramada: servicio.fechaProgramada ? servicio.fechaProgramada.slice(0, 10) : '',
    horaProgramada: servicio.horaProgramada ?? '',
    duracionHoras: servicio.duracionHoras
      ? servicio.duracionHoras.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '')
      : '',
    prioridad: servicio.prioridad ?? '',
    coordinadoConCliente: servicio.coordinadoConCliente ?? false,
  };
}

/**
 * Asigna cuadrilla, día y hora (`POST /servicios/:id/programar`). La API exige la
 * prevalorización (regla R1), avisa si la cuadrilla supera su capacidad del día y marca como
 * coordinada con el cliente la hora fuera del horario contractual.
 */
export function DialogoProgramar({
  servicio,
  onCerrar,
}: {
  servicio: ServicioRef;
  onCerrar: () => void;
}) {
  const queryClient = useQueryClient();
  const cuadrillas = useCuadrillas(servicio.baseId);
  const form = useForm<ValoresProgramar>({
    resolver: zodResolver(esquemaProgramar),
    defaultValues: valoresIniciales(servicio),
  });
  const [error, setError] = useState<ErrorAccion | null>(null);
  const [avisos, setAvisos] = useState<string[] | null>(null);
  const idCoordinado = useId();
  const idAyudaCoordinado = useId();

  async function enviar(valores: ValoresProgramar) {
    setError(null);
    try {
      const respuesta = await api.post<RespuestaProgramar>(`/servicios/${servicio.id}/programar`, {
        cuadrillaId: Number(valores.cuadrillaId),
        fechaProgramada: valores.fechaProgramada,
        horaProgramada: valores.horaProgramada || null,
        duracionHoras: valores.duracionHoras ? valores.duracionHoras.replace(',', '.') : null,
        prioridad: valores.prioridad || null,
        // Sin marcar, decide la API: si la hora cae fuera de contrato, la marca sola.
        coordinadoConCliente: valores.coordinadoConCliente ? true : undefined,
      });
      toast.success('Servicio programado');
      await refrescar(queryClient, servicio.id);
      const advertencias = respuesta?.advertencias ?? [];
      if (advertencias.length > 0) setAvisos(advertencias);
      else onCerrar();
    } catch (causa) {
      setError(errorDeAccion(causa));
    }
  }

  const enviando = form.formState.isSubmitting;

  return (
    <Dialog open onOpenChange={(abierto) => (abierto || enviando ? undefined : onCerrar())}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Programar servicio</DialogTitle>
          <DialogDescription>
            Acta {servicio.codigoActa}. Asigna una cuadrilla de la base del servicio, el día y la
            hora.
          </DialogDescription>
        </DialogHeader>
        {avisos ? (
          <div className="flex flex-col gap-4">
            <div
              role="status"
              className="rounded-md bg-advertencia-fondo px-3 py-2 text-sm text-advertencia"
            >
              <p className="flex items-center gap-1.5 font-medium">
                <CircleAlertIcon aria-hidden="true" className="size-4 shrink-0" />
                Se programó con avisos:
              </p>
              <ul className="mt-1 list-disc pl-6">
                {avisos.map((aviso) => (
                  <li key={aviso}>{aviso}</li>
                ))}
              </ul>
            </div>
            <DialogFooter>
              <Button type="button" onClick={onCerrar}>
                Entendido
              </Button>
            </DialogFooter>
          </div>
        ) : (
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
                    <SelectCuadrilla
                      valor={field.value}
                      onCambiar={field.onChange}
                      cuadrillas={cuadrillas.data ?? []}
                      cargando={cuadrillas.isLoading}
                      disabled={enviando}
                    />
                    <FormMessage />
                  </FormItem>
                )}
              />
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField
                  control={form.control}
                  name="fechaProgramada"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Día</FormLabel>
                      <FormControl>
                        <Input type="date" min={hoyISO()} required disabled={enviando} {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="horaProgramada"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Hora</FormLabel>
                      <FormControl>
                        <Input type="time" step={60} disabled={enviando} {...field} />
                      </FormControl>
                      <FormDescription>Opcional. Formato de 24 h.</FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="duracionHoras"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Duración (horas)</FormLabel>
                      <FormControl>
                        <Input
                          inputMode="decimal"
                          autoComplete="off"
                          disabled={enviando}
                          {...field}
                        />
                      </FormControl>
                      <FormDescription>Opcional. Por ejemplo, 2 o 1.5.</FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="prioridad"
                  render={({ field }) => (
                    <CampoPrioridad
                      valor={field.value}
                      onCambiar={field.onChange}
                      disabled={enviando}
                    />
                  )}
                />
              </div>
              <FormField
                control={form.control}
                name="coordinadoConCliente"
                render={({ field }) => (
                  <div className="flex flex-col gap-1">
                    <div className="flex items-center gap-2">
                      <input
                        id={idCoordinado}
                        type="checkbox"
                        checked={field.value}
                        onChange={(evento) => field.onChange(evento.target.checked)}
                        onBlur={field.onBlur}
                        disabled={enviando}
                        aria-describedby={idAyudaCoordinado}
                        className="size-4 accent-primary"
                      />
                      <label htmlFor={idCoordinado} className="text-sm">
                        Coordinado con el cliente
                      </label>
                    </div>
                    <p id={idAyudaCoordinado} className="text-xs text-muted-foreground">
                      Si la hora cae fuera del horario contractual, se marca sola.
                    </p>
                  </div>
                )}
              />
              <ErrorRaiz error={error} servicioId={servicio.id} />
              <PieDialogo enviando={enviando} onCerrar={onCerrar} textoConfirmar="Programar" />
            </form>
          </Form>
        )}
      </DialogContent>
    </Dialog>
  );
}

/**
 * Prioridad como tres radios nativos (REQ-055): con tan pocas opciones se ven todas sin abrir
 * nada. Es opcional; como un radio marcado no se puede desmarcar, «Quitar» la deja vacía.
 */
function CampoPrioridad({
  valor,
  onCambiar,
  disabled,
}: {
  valor: Prioridad | '';
  onCambiar: (valor: Prioridad | '') => void;
  disabled: boolean;
}) {
  const nombre = useId();
  const ayudaId = useId();
  return (
    <fieldset className="flex min-w-0 flex-col gap-2" aria-describedby={ayudaId}>
      <legend className="mb-2 text-sm leading-none font-medium">Prioridad</legend>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        {PRIORIDADES.map((prioridad) => (
          <label
            key={prioridad}
            className={cn(
              'inline-flex items-center gap-2 py-1 text-sm',
              disabled && 'cursor-not-allowed opacity-60',
            )}
          >
            <input
              type="radio"
              name={nombre}
              value={prioridad}
              checked={valor === prioridad}
              onChange={() => onCambiar(prioridad)}
              disabled={disabled}
              className="size-4 accent-primary"
            />
            {ETIQUETAS_PRIORIDAD[prioridad]}
          </label>
        ))}
      </div>
      <div className="flex items-center gap-2">
        <p id={ayudaId} className="text-xs text-muted-foreground">
          Opcional.
        </p>
        {valor ? (
          <Button
            type="button"
            variant="link"
            size="sm"
            className="h-auto px-0 py-1 text-xs"
            onClick={() => onCambiar('')}
            disabled={disabled}
          >
            Quitar prioridad
          </Button>
        ) : null}
      </div>
    </fieldset>
  );
}

// ───────────── Quitar programación ─────────────

const esquemaDesprogramar = z.object({
  motivo: z.string().trim().max(300, 'Máximo 300 caracteres'),
});
type ValoresDesprogramar = z.infer<typeof esquemaDesprogramar>;

/** Quita cuadrilla, día y hora (`POST /servicios/:id/desprogramar`): vuelve a «Pendiente». */
export function DialogoDesprogramar({
  servicio,
  onCerrar,
}: {
  servicio: ServicioRef;
  onCerrar: () => void;
}) {
  const queryClient = useQueryClient();
  const form = useForm<ValoresDesprogramar>({
    resolver: zodResolver(esquemaDesprogramar),
    defaultValues: { motivo: '' },
  });
  const [error, setError] = useState<ErrorAccion | null>(null);

  async function enviar(valores: ValoresDesprogramar) {
    setError(null);
    try {
      await api.post(`/servicios/${servicio.id}/desprogramar`, {
        motivo: valores.motivo || undefined,
      });
      toast.success('Se quitó la programación');
      await refrescar(queryClient, servicio.id);
      onCerrar();
    } catch (causa) {
      setError(errorDeAccion(causa));
    }
  }

  const enviando = form.formState.isSubmitting;

  return (
    <Dialog open onOpenChange={(abierto) => (abierto || enviando ? undefined : onCerrar())}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Quitar programación</DialogTitle>
          <DialogDescription>
            Acta {servicio.codigoActa}. Se quitan la cuadrilla, el día y la hora, y el servicio
            vuelve a «Pendiente». El cambio queda en el historial.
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
              name="motivo"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Motivo</FormLabel>
                  <FormControl>
                    <Textarea rows={3} maxLength={300} disabled={enviando} {...field} />
                  </FormControl>
                  <FormDescription>Opcional. Queda en el historial.</FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <ErrorRaiz error={error} servicioId={servicio.id} />
            <PieDialogo
              enviando={enviando}
              onCerrar={onCerrar}
              textoConfirmar="Quitar programación"
            />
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
      descripcion={`Acta ${servicio.codigoActa}. El servicio no se borra: queda anulado y el motivo se guarda en la bitácora.`}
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
    case 'programar':
      return <DialogoProgramar key={clave} servicio={servicio} onCerrar={onCerrar} />;
    case 'desprogramar':
      return <DialogoDesprogramar key={clave} servicio={servicio} onCerrar={onCerrar} />;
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

/** Error de la API. Si falta la prevalorización (regla R1), enlaza a ella. */
function ErrorRaiz({ error, servicioId }: { error: ErrorAccion | null; servicioId: number }) {
  if (!error) return null;
  return (
    <div role="alert" className="rounded-md bg-error-fondo px-3 py-2 text-sm text-error">
      <p>{error.mensaje}</p>
      {error.r1 ? (
        <p className="mt-1">
          <Link
            to="/servicios/$servicioId/prevalorizacion"
            params={{ servicioId: String(servicioId) }}
            className="font-medium underline underline-offset-2"
          >
            Ir a la prevalorización
          </Link>
        </p>
      ) : null}
    </div>
  );
}
