import {
  ETIQUETAS_PRIORIDAD,
  horasEntre,
  MAX_DIAS_SERVICIO,
  PRIORIDADES,
  type Prioridad,
  textoRango,
  validarPlan,
} from '@citec/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { CircleAlertIcon, LoaderCircleIcon, XIcon } from 'lucide-react';
import { useCallback, useId, useState } from 'react';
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
import { formatearFecha, hoyISO } from '@/lib/formato';
import type { Integrante } from '@/lib/personal-dia';
import { cn } from '@/lib/utils';
import { CampoAccionTomada, esquemaAccionTomada, PlanDelMotivo } from './accion-reprogramacion';
import { CalendarioDias, nombreDia } from './calendario-dias';
import { SelectorPersonal } from './selector-personal';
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
  accionTomada: esquemaAccionTomada,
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
    defaultValues: { fechaProgramada: '', motivoId: '', accionTomada: '', comentario: '' },
  });
  const [error, setError] = useState<ErrorAccion | null>(null);
  const motivoId = form.watch('motivoId');
  const motivoElegido = motivos.data?.find((motivo) => String(motivo.id) === motivoId);

  async function enviar(valores: ValoresReprogramar) {
    setError(null);
    try {
      const respuesta = await api.post<{ advertencias?: string[] }>(
        `/servicios/${servicio.id}/reprogramar`,
        {
          fechaProgramada: valores.fechaProgramada,
          motivoId: Number(valores.motivoId),
          accionTomada: valores.accionTomada,
          comentario: valores.comentario || undefined,
        },
      );
      toast.success('Servicio reprogramado');
      // REQ-057: pasar la fecha límite se permite, con advertencia (queda en el historial).
      for (const aviso of respuesta?.advertencias ?? []) toast.warning(aviso);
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
            Acta {servicio.codigoActa}. Mueve el primer día por trabajar a la nueva fecha. Suma una
            reprogramación; la fecha anterior queda en el historial. Para mover otro día, usa «Días
            de trabajo» en la ficha.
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
            <PlanDelMotivo motivo={motivoElegido} />
            <CampoAccionTomada disabled={enviando} />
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
      const respuesta = await api.post<{ advertencias?: string[] }>(
        `/servicios/${servicio.id}/reasignar`,
        {
          cuadrillaId: Number(valores.cuadrillaId),
          motivoId: Number(valores.motivoId),
          comentario: valores.comentario || undefined,
        },
      );
      toast.success('Servicio reasignado');
      for (const aviso of respuesta?.advertencias ?? []) toast.warning(aviso);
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

// ───────────── Programar (REQ-057: por días) ─────────────

const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
const FECHA_HORA = /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/;
/** Horario por defecto de un día si el inicio y fin tentativos no dan uno válido. */
const HORARIO_POR_DEFECTO = { horaInicio: '08:00', horaFin: '17:00' } as const;

const esquemaDia = z.object({
  fecha: z.string(),
  horaInicio: z.string().regex(HORA, 'Hora de inicio HH:mm'),
  horaFin: z.string().regex(HORA, 'Hora de fin HH:mm'),
});

function esquemaProgramar(plazo: { desde: string; hasta: string | null }) {
  return z
    .object({
      cuadrillaId: z.string().min(1, 'Elige la cuadrilla'),
      inicioTentativo: z.string().regex(FECHA_HORA, 'Indica la fecha y hora de inicio'),
      finTentativo: z.string().regex(FECHA_HORA, 'Indica la fecha y hora de fin'),
      diasRequeridos: z
        .string()
        .trim()
        .regex(/^\d{1,2}$/, `Indica cuántos días (1 a ${MAX_DIAS_SERVICIO})`),
      dias: z.array(esquemaDia),
      /** REQ-055: solo Baja, Media o Alta; vacío si no se indica. */
      prioridad: z.union([z.enum(PRIORIDADES), z.literal('')], 'Elige Baja, Media o Alta'),
      coordinadoConCliente: z.boolean(),
      /** REQ-059: quiénes van (todos los días del plan) y quién es el líder. */
      personal: z.array(z.object({ personaId: z.number(), esLider: z.boolean() })),
    })
    .superRefine((valores, ctx) => {
      if (valores.personal.length === 0) {
        ctx.addIssue({ code: 'custom', message: 'Elige el personal', path: ['personal'] });
      } else if (valores.personal.filter((p) => p.esLider).length !== 1) {
        ctx.addIssue({ code: 'custom', message: 'Marca al líder', path: ['personal'] });
      }
      if (!FECHA_HORA.test(valores.inicioTentativo) || !FECHA_HORA.test(valores.finTentativo)) {
        return;
      }
      // Las mismas reglas que valida la API (`@citec/shared`), para avisar antes de enviar.
      const { errores } = validarPlan({
        fechaAsignacion: plazo.desde,
        fechaLimite: plazo.hasta,
        inicioTentativo: valores.inicioTentativo,
        finTentativo: valores.finTentativo,
        diasRequeridos: Number(valores.diasRequeridos),
        dias: valores.dias,
      });
      const tentativos = errores.filter((e) => /tentativo/.test(e));
      const deDias = errores.filter((e) => !/tentativo/.test(e));
      if (tentativos.length > 0) {
        ctx.addIssue({ code: 'custom', message: tentativos.join('. '), path: ['finTentativo'] });
      }
      if (deDias.length > 0) {
        ctx.addIssue({ code: 'custom', message: deDias.join('. '), path: ['dias'] });
      }
    });
}
type ValoresProgramar = z.infer<ReturnType<typeof esquemaProgramar>>;

interface RespuestaProgramar {
  advertencias?: string[];
}

/** Horario por defecto de cada día: la hora del inicio y del fin tentativos, si sirven. */
function horarioPorDefecto(inicioTentativo: string, finTentativo: string) {
  const horaInicio = inicioTentativo.slice(11, 16);
  const horaFin = finTentativo.slice(11, 16);
  return horasEntre(horaInicio, horaFin) ? { horaInicio, horaFin } : HORARIO_POR_DEFECTO;
}

/**
 * Plazo en que se eligen los días: de la asignación (o de hoy, si ya pasó) a la fecha límite.
 * Sin fecha límite (REQ-054) no hay tope.
 */
function plazoDelServicio(servicio: ServicioRef): { desde: string; hasta: string | null } {
  const hoy = hoyISO();
  const asignacion = servicio.fechaAsignacion?.slice(0, 10) ?? hoy;
  return {
    desde: asignacion > hoy ? asignacion : hoy,
    hasta: servicio.fechaLimite?.slice(0, 10) ?? null,
  };
}

const fmtDiaCorto = new Intl.DateTimeFormat('es-PE', {
  weekday: 'short',
  day: '2-digit',
  month: '2-digit',
  timeZone: 'UTC',
});

/**
 * Programa el servicio por días (`POST /servicios/:id/programar`, REQ-057): cuadrilla, inicio y
 * fin tentativos, cantidad de días y los días elegidos en el calendario (no tienen que ser
 * seguidos), cada uno con su horario. La API exige la prevalorización (regla R1) y la
 * homologación concluida, avisa si la cuadrilla supera su capacidad y marca como coordinado con
 * el cliente el horario fuera de contrato.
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
  const plazo = plazoDelServicio(servicio);
  const plazoVencido = plazo.hasta !== null && plazo.hasta < plazo.desde;
  const form = useForm<ValoresProgramar>({
    resolver: zodResolver(esquemaProgramar(plazo)),
    defaultValues: {
      cuadrillaId: servicio.cuadrillaId != null ? String(servicio.cuadrillaId) : '',
      inicioTentativo: '',
      finTentativo: '',
      diasRequeridos: '1',
      dias: [],
      prioridad: servicio.prioridad ?? '',
      coordinadoConCliente: servicio.coordinadoConCliente ?? false,
      personal: [],
    },
  });
  const [error, setError] = useState<ErrorAccion | null>(null);
  const [avisos, setAvisos] = useState<string[] | null>(null);
  const [mes, setMes] = useState(plazo.desde.slice(0, 7));
  const idCoordinado = useId();
  const idAyudaCoordinado = useId();
  const idAyudaDias = useId();
  const idAyudaPersonal = useId();
  const { setValue, formState } = form;
  // Estable: el selector la usa en sus efectos (precarga y quitar a quien deja de estar libre).
  const cambiarPersonal = useCallback(
    (personal: Integrante[]) =>
      setValue('personal', personal, { shouldValidate: formState.isSubmitted }),
    [setValue, formState],
  );

  const dias = form.watch('dias');
  const inicioTentativo = form.watch('inicioTentativo');
  const finTentativo = form.watch('finTentativo');
  const requeridos = Number(form.watch('diasRequeridos')) || 0;
  const tentativo =
    FECHA_HORA.test(inicioTentativo) && FECHA_HORA.test(finTentativo)
      ? { desde: inicioTentativo.slice(0, 10), hasta: finTentativo.slice(0, 10) }
      : null;
  const errorDias = form.formState.errors.dias?.message;
  const personal = form.watch('personal');
  const cuadrillaId = Number(form.watch('cuadrillaId')) || null;
  const errorPersonal = form.formState.errors.personal?.message;

  function alternarDia(fecha: string) {
    const actuales = form.getValues('dias');
    const siguientes = actuales.some((d) => d.fecha === fecha)
      ? actuales.filter((d) => d.fecha !== fecha)
      : [
          ...actuales,
          {
            fecha,
            ...horarioPorDefecto(form.getValues('inicioTentativo'), form.getValues('finTentativo')),
          },
        ].sort((a, b) => a.fecha.localeCompare(b.fecha));
    form.setValue('dias', siguientes, { shouldValidate: form.formState.isSubmitted });
  }

  function cambiarHora(fecha: string, campo: 'horaInicio' | 'horaFin', valor: string) {
    form.setValue(
      'dias',
      form.getValues('dias').map((d) => (d.fecha === fecha ? { ...d, [campo]: valor } : d)),
      { shouldValidate: form.formState.isSubmitted },
    );
  }

  /** Al indicar el inicio tentativo, el calendario salta a ese mes. */
  function alCambiarInicio(valor: string) {
    if (FECHA_HORA.test(valor)) setMes(valor.slice(0, 7));
  }

  async function enviar(valores: ValoresProgramar) {
    setError(null);
    try {
      const respuesta = await api.post<RespuestaProgramar>(`/servicios/${servicio.id}/programar`, {
        cuadrillaId: Number(valores.cuadrillaId),
        inicioTentativo: valores.inicioTentativo,
        finTentativo: valores.finTentativo,
        diasRequeridos: Number(valores.diasRequeridos),
        dias: valores.dias,
        prioridad: valores.prioridad || null,
        // Sin marcar, decide la API: si algún horario cae fuera de contrato, la marca sola.
        coordinadoConCliente: valores.coordinadoConCliente ? true : undefined,
        personal: valores.personal,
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
  const minimo = `${plazo.desde}T00:00`;
  const maximo = plazo.hasta ? `${plazo.hasta}T23:59` : undefined;

  return (
    <Dialog open onOpenChange={(abierto) => (abierto || enviando ? undefined : onCerrar())}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Programar servicio</DialogTitle>
          <DialogDescription>
            Acta {servicio.codigoActa}. Elige la cuadrilla, el inicio y fin tentativos, los días a
            trabajar {textoRango(plazo.desde, plazo.hasta)}
            {plazo.hasta === null ? ' (sin fecha límite)' : ''} y el personal. Los días no tienen
            que ser seguidos.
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
        ) : plazoVencido ? (
          <div className="flex flex-col gap-4">
            <p role="alert" className="rounded-md bg-error-fondo px-3 py-2 text-sm text-error">
              La fecha límite ({formatearFecha(plazo.hasta)}) ya pasó: no quedan días para
              programar. Actualiza la fecha límite en la ficha del servicio.
            </p>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={onCerrar}>
                Volver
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
              <div className="grid gap-4 sm:grid-cols-[1fr_1fr_8rem]">
                <FormField
                  control={form.control}
                  name="inicioTentativo"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Inicio tentativo</FormLabel>
                      <FormControl>
                        <Input
                          type="datetime-local"
                          min={minimo}
                          max={maximo}
                          required
                          disabled={enviando}
                          {...field}
                          onChange={(evento) => {
                            field.onChange(evento);
                            alCambiarInicio(evento.target.value);
                          }}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="finTentativo"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Fin tentativo</FormLabel>
                      <FormControl>
                        <Input
                          type="datetime-local"
                          min={inicioTentativo || minimo}
                          max={maximo}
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
                  name="diasRequeridos"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Cantidad de días</FormLabel>
                      <FormControl>
                        <Input
                          inputMode="numeric"
                          autoComplete="off"
                          maxLength={2}
                          required
                          disabled={enviando}
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              <fieldset className="flex min-w-0 flex-col gap-3">
                <legend className="mb-2 text-sm leading-none font-medium">Días a trabajar</legend>
                <div className="grid gap-4 sm:grid-cols-[17rem_1fr]">
                  <CalendarioDias
                    mes={mes}
                    onCambiarMes={setMes}
                    desde={plazo.desde}
                    hasta={plazo.hasta}
                    tentativo={tentativo}
                    seleccion={dias.map((d) => d.fecha)}
                    onAlternar={alternarDia}
                    disabled={enviando}
                    invalido={Boolean(errorDias)}
                    descripcionId={idAyudaDias}
                  />
                  <div className="flex min-w-0 flex-col gap-2">
                    <p
                      id={idAyudaDias}
                      className={cn('text-sm', errorDias ? 'text-error' : 'text-muted-foreground')}
                      aria-live="polite"
                    >
                      {errorDias ?? (
                        <>
                          <span className="cifras font-medium text-foreground">
                            {dias.length} de {requeridos || '—'}
                          </span>{' '}
                          día(s) elegido(s). El horario de cada día parte del inicio y fin
                          tentativos.
                        </>
                      )}
                    </p>
                    {dias.length > 0 ? (
                      <ul className="flex flex-col divide-y rounded-md border">
                        {dias.map((dia) => {
                          const horas = horasEntre(dia.horaInicio, dia.horaFin);
                          const etiqueta = fmtDiaCorto.format(new Date(`${dia.fecha}T00:00:00Z`));
                          return (
                            <li
                              key={dia.fecha}
                              className="flex flex-wrap items-center gap-x-2 gap-y-1 px-2 py-1.5"
                            >
                              <span className="cifras w-24 text-sm font-medium first-letter:uppercase">
                                {etiqueta}
                              </span>
                              <Input
                                type="time"
                                step={60}
                                className="h-8 w-28"
                                value={dia.horaInicio}
                                disabled={enviando}
                                aria-label={`Hora de inicio del ${nombreDia(dia.fecha)}`}
                                onChange={(e) =>
                                  cambiarHora(dia.fecha, 'horaInicio', e.target.value)
                                }
                              />
                              <span aria-hidden="true" className="text-muted-foreground">
                                –
                              </span>
                              <Input
                                type="time"
                                step={60}
                                className="h-8 w-28"
                                value={dia.horaFin}
                                disabled={enviando}
                                aria-label={`Hora de fin del ${nombreDia(dia.fecha)}`}
                                onChange={(e) => cambiarHora(dia.fecha, 'horaFin', e.target.value)}
                              />
                              <span
                                className={cn(
                                  'cifras text-xs',
                                  horas ? 'text-muted-foreground' : 'text-error',
                                )}
                              >
                                {horas ? `${Number(horas)} h` : 'Fin antes del inicio'}
                              </span>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="ml-auto size-8"
                                disabled={enviando}
                                onClick={() => alternarDia(dia.fecha)}
                                aria-label={`Quitar el ${nombreDia(dia.fecha)}`}
                              >
                                <XIcon aria-hidden="true" />
                              </Button>
                            </li>
                          );
                        })}
                      </ul>
                    ) : null}
                  </div>
                </div>
              </fieldset>

              <fieldset className="flex min-w-0 flex-col gap-1">
                <legend className="mb-1 text-sm leading-none font-medium">Personal</legend>
                <p
                  id={idAyudaPersonal}
                  className={cn('text-sm', errorPersonal ? 'text-error' : 'text-muted-foreground')}
                >
                  {errorPersonal ??
                    'La cuadrilla precarga a sus integrantes libres. Quien ya trabaja en otro servicio esos días no se puede elegir.'}
                </p>
                <SelectorPersonal
                  servicioId={servicio.id}
                  dias={dias}
                  valor={personal}
                  onCambiar={cambiarPersonal}
                  cuadrillaId={cuadrillaId}
                  disabled={enviando}
                  invalido={Boolean(errorPersonal)}
                  descripcionId={idAyudaPersonal}
                />
              </fieldset>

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
                      Si algún horario cae fuera del horario contractual, se marca solo.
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
