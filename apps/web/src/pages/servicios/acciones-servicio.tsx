import {
  ETIQUETAS_PRIORIDAD,
  horasEntre,
  MAX_DIAS_SERVICIO,
  PRIORIDADES,
  erroresDelDia,
  type Prioridad,
  cruzaMedianoche,
  erroresDeTurnos,
  MAX_TURNOS_DIA,
  resumenTurnos,
  turnosDe,
  avisoFechaLimite,
  type EstadoServicio,
  validarPlan,
} from '@citec/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import {
  CircleAlertIcon,
  CircleCheckIcon,
  LoaderCircleIcon,
  MinusIcon,
  PlusIcon,
  XIcon,
} from 'lucide-react';
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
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
import { type Integrante, useDisponibilidad } from '@/lib/personal-dia';
import { cn } from '@/lib/utils';
import { AntesDeProgramar } from './contacto-cliente';
import { CampoAccionTomada, esquemaAccionTomada, PlanDelMotivo } from './accion-reprogramacion';
import { CalendarioDias, nombreDia } from './calendario-dias';
import { SelectorPersonal } from './selector-personal';
import { ETIQUETA_ESTADO, type ServicioRef } from './servicio-comun';

/**
 * Diálogos de las acciones sobre un servicio (programar, quitar la programación, reprogramar,
 * cancelar, reasignar, anular y reactivar). Los usan la bolsa y la ficha. Todo queda en el historial.
 */

export type AccionTipo =
  | 'programar'
  | 'desprogramar'
  | 'reprogramar'
  | 'cancelar'
  | 'reasignar'
  | 'anular'
  | 'reactivar'
  | 'eliminar';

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

/** Sin cuadrilla del maestro: el personal elegido forma la cuadrilla (REQ-087). */
const CUADRILLA_ARMADA = '';

const esquemaIntegrante = z.object({ personaId: z.number(), esLider: z.boolean() });

/**
 * Día del plan en el formulario (REQ-080): uno o más turnos. Con «cada día con su propio
 * personal» (REQ-087) lleva además su personal y, si se precargó, su cuadrilla del maestro.
 */
const esquemaDia = z.object({
  fecha: z.string(),
  turnos: z
    .array(
      z.object({
        horaInicio: z.string().regex(HORA, 'Hora de inicio HH:mm'),
        horaFin: z.string().regex(HORA, 'Hora de fin HH:mm'),
      }),
    )
    .min(1),
  cuadrillaId: z.string(),
  personal: z.array(esquemaIntegrante),
});
type DiaFormulario = z.infer<typeof esquemaDia>;

/** El día como lo esperan las reglas y la API: con el inicio del primer turno y el fin del último. */
function diaParaPlan(dia: DiaFormulario) {
  const turnos = turnosDe({ horaInicio: null, horaFin: null, turnos: dia.turnos });
  const resumen = resumenTurnos(turnos);
  return {
    fecha: dia.fecha,
    horaInicio: resumen.horaInicio ?? '',
    horaFin: resumen.horaFin ?? '',
    turnos,
  };
}

function esquemaProgramar(plazo: { desde: string; limite: string | null }) {
  return z
    .object({
      /** REQ-087: opcional; vacío es una cuadrilla armada con el personal elegido. */
      cuadrillaId: z.string(),
      /** REQ-087: vehículo en que se traslada la cuadrilla. */
      vehiculoId: z.string(),
      /** REQ-087: cada día con su propio personal (si no, el mismo todos los días). */
      personalPorDia: z.boolean(),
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
      personal: z.array(esquemaIntegrante),
    })
    .superRefine((valores, ctx) => {
      if (valores.personalPorDia) {
        // Cada día con su personal y un líder (la misma regla que valida la API).
        const errores = valores.dias.flatMap((d) => erroresDelDia(d.personal, d.fecha));
        if (errores.length > 0) {
          ctx.addIssue({ code: 'custom', message: errores.join('. '), path: ['personal'] });
        }
      } else if (valores.personal.length === 0) {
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
        fechaLimite: plazo.limite,
        inicioTentativo: valores.inicioTentativo,
        finTentativo: valores.finTentativo,
        diasRequeridos: Number(valores.diasRequeridos),
        dias: valores.dias.map(diaParaPlan),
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
 * Los días se eligen desde la asignación (o desde hoy, si ya pasó). La fecha límite es solo una
 * referencia (REQ-136); puede faltar (REQ-054).
 */
function plazoDelServicio(servicio: ServicioRef): { desde: string; limite: string | null } {
  const hoy = hoyISO();
  const asignacion = servicio.fechaAsignacion?.slice(0, 10) ?? hoy;
  return {
    desde: asignacion > hoy ? asignacion : hoy,
    limite: servicio.fechaLimite?.slice(0, 10) ?? null,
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
  const plazo = plazoDelServicio(servicio);
  const plazoVencido = plazo.limite !== null && plazo.limite < plazo.desde;
  const form = useForm<ValoresProgramar>({
    resolver: zodResolver(esquemaProgramar(plazo)),
    defaultValues: {
      cuadrillaId: servicio.cuadrillaId != null ? String(servicio.cuadrillaId) : CUADRILLA_ARMADA,
      vehiculoId: '',
      personalPorDia: false,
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
  const idPorDia = useId();
  const idVehiculo = useId();
  const idErrorVehiculo = useId();
  const [diaActivo, setDiaActivo] = useState<string | null>(null);
  /** El vehículo se propone con la cuadrilla hasta que el usuario elige uno. */
  const vehiculoElegidoAMano = useRef(false);
  const { setValue, getValues, formState } = form;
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
  // Si ya venció, lo dice el aviso de arriba: repetirlo por cada día no agrega nada.
  const avisoLimite = plazoVencido
    ? null
    : avisoFechaLimite(
        dias.map((d) => d.fecha),
        plazo.limite,
      );
  const personal = form.watch('personal');
  const cuadrillaId = Number(form.watch('cuadrillaId')) || null;
  const personalPorDia = form.watch('personalPorDia');
  const vehiculoId = form.watch('vehiculoId');
  const errorPersonal = form.formState.errors.personal?.message;
  const errorVehiculo = form.formState.errors.vehiculoId?.message;
  // Días con sus turnos, para consultar quién está libre (el descanso entre turnos no ocupa).
  const diasConsulta = useMemo(() => dias.map(diaParaPlan), [dias]);
  const diasCompletos = requeridos > 0 && dias.length === requeridos;
  // La misma consulta que usa el selector: de aquí salen los vehículos y las cuadrillas.
  const disponibilidad = useDisponibilidad(servicio.id, diasConsulta).data;
  const vehiculos = disponibilidad?.vehiculos ?? [];
  // Con «cada día con su propio personal», el día cuyo personal se está armando.
  const activo = dias.find((d) => d.fecha === diaActivo) ?? dias[0] ?? null;
  const diaActivoConsulta = useMemo(() => (activo ? [diaParaPlan(activo)] : []), [activo]);
  const fechaActiva = activo?.fecha ?? null;

  const cambiarCuadrilla = useCallback(
    (id: number | null) =>
      setValue('cuadrillaId', id === null ? CUADRILLA_ARMADA : String(id), { shouldDirty: true }),
    [setValue],
  );
  /** Cambia el personal o la cuadrilla del día activo. */
  const cambiarDiaActivo = useCallback(
    (cambio: Partial<Pick<DiaFormulario, 'personal' | 'cuadrillaId'>>) => {
      if (fechaActiva === null) return;
      setValue(
        'dias',
        getValues('dias').map((d) => (d.fecha === fechaActiva ? { ...d, ...cambio } : d)),
        { shouldValidate: formState.isSubmitted, shouldDirty: true },
      );
    },
    [fechaActiva, setValue, getValues, formState],
  );
  const cambiarPersonalDia = useCallback(
    (personal: Integrante[]) => cambiarDiaActivo({ personal }),
    [cambiarDiaActivo],
  );
  const cambiarCuadrillaDia = useCallback(
    (id: number | null) =>
      cambiarDiaActivo({ cuadrillaId: id === null ? CUADRILLA_ARMADA : String(id) }),
    [cambiarDiaActivo],
  );

  // El vehículo de la cuadrilla precargada se propone mientras el usuario no elija otro.
  const vehiculoDeCuadrilla =
    disponibilidad?.cuadrillas.find(
      (c) => c.id === (personalPorDia ? Number(dias[0]?.cuadrillaId) || null : cuadrillaId),
    )?.vehiculoId ?? null;
  const hayVehiculoDeCuadrilla =
    vehiculoDeCuadrilla !== null && vehiculos.some((v) => v.id === vehiculoDeCuadrilla);
  useEffect(() => {
    if (!hayVehiculoDeCuadrilla || vehiculoElegidoAMano.current) return;
    setValue('vehiculoId', String(vehiculoDeCuadrilla));
  }, [hayVehiculoDeCuadrilla, vehiculoDeCuadrilla, setValue]);

  /** Pasa de «el mismo personal todos los días» a «cada día el suyo» y al revés. */
  function alternarPersonalPorDia(porDia: boolean) {
    if (porDia) {
      // Cada día parte del personal ya elegido para todos.
      const general = form.getValues('personal');
      const cuadrillaGeneral = form.getValues('cuadrillaId');
      form.setValue(
        'dias',
        form.getValues('dias').map((d) => ({
          ...d,
          personal: general.map((i) => ({ ...i })),
          cuadrillaId: cuadrillaGeneral,
        })),
      );
    }
    form.setValue('personalPorDia', porDia, { shouldValidate: form.formState.isSubmitted });
  }

  function alternarDia(fecha: string) {
    const actuales = form.getValues('dias');
    const siguientes = actuales.some((d) => d.fecha === fecha)
      ? actuales.filter((d) => d.fecha !== fecha)
      : [
          ...actuales,
          {
            fecha,
            turnos: [
              horarioPorDefecto(form.getValues('inicioTentativo'), form.getValues('finTentativo')),
            ],
            cuadrillaId: CUADRILLA_ARMADA,
            personal: [],
          },
        ].sort((a, b) => a.fecha.localeCompare(b.fecha));
    form.setValue('dias', siguientes, { shouldValidate: form.formState.isSubmitted });
  }

  /** Cambia un día del plan (sus turnos). */
  function cambiarDia(fecha: string, cambio: (dia: DiaFormulario) => DiaFormulario) {
    form.setValue(
      'dias',
      form.getValues('dias').map((d) => (d.fecha === fecha ? cambio(d) : d)),
      { shouldValidate: form.formState.isSubmitted },
    );
  }

  function cambiarHora(
    fecha: string,
    indice: number,
    campo: 'horaInicio' | 'horaFin',
    valor: string,
  ) {
    cambiarDia(fecha, (dia) => ({
      ...dia,
      turnos: dia.turnos.map((t, i) => (i === indice ? { ...t, [campo]: valor } : t)),
    }));
  }

  /** Agrega un turno después del último: empieza una hora después y dura hasta cuatro horas. */
  function agregarTurno(fecha: string) {
    cambiarDia(fecha, (dia) => {
      const ultimo = dia.turnos.at(-1)!;
      const hora = (h: number) => `${String(Math.min(h, 23)).padStart(2, '0')}:00`;
      const inicio = Math.min(Number(ultimo.horaFin.slice(0, 2)) + 1, 22);
      return {
        ...dia,
        turnos: [...dia.turnos, { horaInicio: hora(inicio), horaFin: hora(inicio + 4) }],
      };
    });
  }

  function quitarTurno(fecha: string, indice: number) {
    cambiarDia(fecha, (dia) => ({ ...dia, turnos: dia.turnos.filter((_, i) => i !== indice) }));
  }

  /** Sube o baja la cantidad de días con las flechas, entre 1 y el tope. */
  function ajustarDias(paso: 1 | -1) {
    const actual = Number(form.getValues('diasRequeridos')) || 0;
    const siguiente = Math.min(Math.max(actual + paso, 1), MAX_DIAS_SERVICIO);
    form.setValue('diasRequeridos', String(siguiente), {
      shouldValidate: form.formState.isSubmitted,
      shouldDirty: true,
    });
  }

  /** Al indicar el inicio tentativo, el calendario salta a ese mes. */
  function alCambiarInicio(valor: string) {
    if (FECHA_HORA.test(valor)) setMes(valor.slice(0, 7));
  }

  async function enviar(valores: ValoresProgramar) {
    setError(null);
    // «Se tiene que escoger un vehículo»: obligatorio si hay vehículos activos en el maestro.
    if (vehiculos.length > 0 && valores.vehiculoId === '') {
      form.setError('vehiculoId', { message: 'Elige el vehículo de la cuadrilla' });
      return;
    }
    const porDia = valores.personalPorDia;
    try {
      const respuesta = await api.post<RespuestaProgramar>(`/servicios/${servicio.id}/programar`, {
        // REQ-087: sin cuadrilla del maestro, el personal elegido es la cuadrilla (armada).
        cuadrillaId: porDia ? null : Number(valores.cuadrillaId) || null,
        vehiculoId: Number(valores.vehiculoId) || null,
        inicioTentativo: valores.inicioTentativo,
        finTentativo: valores.finTentativo,
        diasRequeridos: Number(valores.diasRequeridos),
        dias: valores.dias.map((dia) => {
          const plan = diaParaPlan(dia);
          return {
            fecha: plan.fecha,
            horaInicio: plan.horaInicio,
            horaFin: plan.horaFin,
            // REQ-080: los turnos solo si son varios.
            ...(plan.turnos.length > 1 && { turnos: plan.turnos }),
            // REQ-087: con personal por día, cada día lleva el suyo y su cuadrilla (o armada).
            ...(porDia && {
              cuadrillaId: Number(dia.cuadrillaId) || null,
              personal: dia.personal,
            }),
          };
        }),
        prioridad: valores.prioridad || null,
        // Sin marcar, decide la API: vale lo que confirmó el cliente y, si algún horario cae fuera
        // de contrato, la marca sola. Si estaba marcada y se quitó, se dice.
        coordinadoConCliente: valores.coordinadoConCliente
          ? true
          : servicio.coordinadoConCliente
            ? false
            : undefined,
        personal: porDia ? undefined : valores.personal,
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

  return (
    <Dialog open onOpenChange={(abierto) => (abierto || enviando ? undefined : onCerrar())}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Programar servicio</DialogTitle>
          <DialogDescription>
            Acta {servicio.codigoActa}. Indica el inicio y fin tentativos, los días a trabajar desde
            el {formatearFecha(plazo.desde)}, el personal y el vehículo. Los días no tienen que ser
            seguidos.{' '}
            {plazo.limite === null
              ? 'No tiene fecha límite.'
              : plazoVencido
                ? null
                : `Fecha límite: ${formatearFecha(plazo.limite)}.`}
          </DialogDescription>
        </DialogHeader>
        <AntesDeProgramar servicioId={servicio.id} />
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
              {plazoVencido ? (
                <p className="flex items-start gap-1.5 rounded-md bg-advertencia-fondo px-3 py-2 text-sm text-advertencia">
                  <CircleAlertIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                  La fecha límite ({formatearFecha(plazo.limite)}) ya pasó. Puedes programarlo
                  igual.
                </p>
              ) : null}
              <div className="grid gap-4 sm:grid-cols-[1fr_1fr_9.5rem]">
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
                      {/* REQ-080: flechas para subir y bajar; el número también se escribe. */}
                      <div className="flex items-center gap-1">
                        <Button
                          type="button"
                          variant="outline"
                          size="icon"
                          className="size-9 shrink-0"
                          disabled={enviando || (Number(field.value) || 0) <= 1}
                          onClick={() => ajustarDias(-1)}
                          aria-label="Un día menos"
                        >
                          <MinusIcon aria-hidden="true" />
                        </Button>
                        <FormControl>
                          <Input
                            inputMode="numeric"
                            autoComplete="off"
                            maxLength={2}
                            required
                            disabled={enviando}
                            className="cifras min-w-0 text-center"
                            {...field}
                          />
                        </FormControl>
                        <Button
                          type="button"
                          variant="outline"
                          size="icon"
                          className="size-9 shrink-0"
                          disabled={enviando || (Number(field.value) || 0) >= MAX_DIAS_SERVICIO}
                          onClick={() => ajustarDias(1)}
                          aria-label="Un día más"
                        >
                          <PlusIcon aria-hidden="true" />
                        </Button>
                      </div>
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
                    limite={plazoVencido ? null : plazo.limite}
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
                          {/* Verde cuando están todos los días; ámbar mientras falten. */}
                          <span
                            className={cn(
                              'cifras inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium',
                              diasCompletos
                                ? 'bg-exito-fondo text-exito'
                                : 'bg-advertencia-fondo text-advertencia',
                            )}
                          >
                            {diasCompletos ? (
                              <CircleCheckIcon aria-hidden="true" className="size-3.5" />
                            ) : null}
                            {dias.length} de {requeridos || '—'}
                          </span>{' '}
                          día(s) elegido(s). Cada día puede tener varios turnos.
                        </>
                      )}
                    </p>
                    {avisoLimite ? (
                      <p role="status" className="text-sm text-advertencia">
                        {avisoLimite}
                      </p>
                    ) : null}
                    {dias.length > 0 ? (
                      <ul className="flex flex-col divide-y rounded-md border">
                        {dias.map((dia) => {
                          const turnos = turnosDe({
                            horaInicio: null,
                            horaFin: null,
                            turnos: dia.turnos,
                          });
                          const errores = erroresDeTurnos(turnos);
                          const horas = resumenTurnos(turnos).horas;
                          const etiqueta = fmtDiaCorto.format(new Date(`${dia.fecha}T00:00:00Z`));
                          const nombre = nombreDia(dia.fecha);
                          return (
                            <li
                              key={dia.fecha}
                              className={cn(
                                'flex flex-col gap-1.5 px-2 py-2',
                                errores.length > 0 && 'bg-error-fondo',
                              )}
                            >
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                                <span className="cifras text-sm font-medium first-letter:uppercase">
                                  {etiqueta}
                                </span>
                                <span
                                  className={cn(
                                    'cifras text-xs',
                                    errores.length > 0
                                      ? 'font-medium text-error'
                                      : 'text-muted-foreground',
                                  )}
                                >
                                  {errores.length > 0
                                    ? errores[0] === 'los turnos se cruzan'
                                      ? 'Los turnos se cruzan'
                                      : 'Fin antes del inicio'
                                    : horas
                                      ? `${Number(horas)} h`
                                      : ''}
                                </span>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  className="ml-auto size-8"
                                  disabled={enviando}
                                  onClick={() => alternarDia(dia.fecha)}
                                  aria-label={`Quitar el ${nombre}`}
                                >
                                  <XIcon aria-hidden="true" />
                                </Button>
                              </div>
                              {dia.turnos.map((turno, indice) => {
                                const sufijo =
                                  dia.turnos.length > 1 ? ` del turno ${indice + 1}` : '';
                                return (
                                  <div
                                    // Los turnos no tienen identidad propia: su posición los nombra.
                                    key={indice}
                                    className="flex flex-wrap items-center gap-x-2 gap-y-1"
                                  >
                                    {dia.turnos.length > 1 ? (
                                      <span className="basis-full text-xs text-muted-foreground sm:w-14 sm:basis-auto">
                                        Turno {indice + 1}
                                      </span>
                                    ) : null}
                                    <Input
                                      type="time"
                                      step={60}
                                      className="h-8 min-w-0 flex-1 sm:w-28 sm:flex-none"
                                      value={turno.horaInicio}
                                      disabled={enviando}
                                      aria-label={`Hora de inicio${sufijo} del ${nombre}`}
                                      onChange={(e) =>
                                        cambiarHora(dia.fecha, indice, 'horaInicio', e.target.value)
                                      }
                                    />
                                    <span aria-hidden="true" className="text-muted-foreground">
                                      –
                                    </span>
                                    <Input
                                      type="time"
                                      step={60}
                                      className="h-8 min-w-0 flex-1 sm:w-28 sm:flex-none"
                                      value={turno.horaFin}
                                      disabled={enviando}
                                      aria-label={`Hora de fin${sufijo} del ${nombre}`}
                                      onChange={(e) =>
                                        cambiarHora(dia.fecha, indice, 'horaFin', e.target.value)
                                      }
                                    />
                                    {dia.turnos.length > 1 ? (
                                      <Button
                                        type="button"
                                        variant="ghost"
                                        size="icon"
                                        className="size-8"
                                        disabled={enviando}
                                        onClick={() => quitarTurno(dia.fecha, indice)}
                                        aria-label={`Quitar el turno ${indice + 1} del ${nombre}`}
                                      >
                                        <MinusIcon aria-hidden="true" />
                                      </Button>
                                    ) : null}
                                  </div>
                                );
                              })}
                              <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                                {dia.turnos.length < MAX_TURNOS_DIA ? (
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    className="h-8"
                                    disabled={enviando}
                                    onClick={() => agregarTurno(dia.fecha)}
                                    aria-label={`Agregar un turno al ${nombre}`}
                                  >
                                    <PlusIcon aria-hidden="true" />
                                    Turno
                                  </Button>
                                ) : null}
                                {turnos.some((t) => cruzaMedianoche(t.horaInicio, t.horaFin)) &&
                                errores.length === 0 ? (
                                  <span className="text-xs text-muted-foreground">
                                    Termina al día siguiente
                                  </span>
                                ) : null}
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    ) : null}
                  </div>
                </div>
              </fieldset>

              <fieldset className="flex min-w-0 flex-col gap-2">
                <legend className="mb-1 text-sm leading-none font-medium">Personal</legend>
                <p
                  id={idAyudaPersonal}
                  className={cn('text-sm', errorPersonal ? 'text-error' : 'text-muted-foreground')}
                >
                  {errorPersonal ??
                    'Elige a quienes van, de cualquier base: forman la cuadrilla de este servicio. La base y la cuadrilla de cada persona son solo referencia. Quien ya trabaja en otro servicio a esas horas no se puede elegir.'}
                </p>
                {dias.length > 1 ? (
                  <div className="flex min-h-8 items-center gap-2">
                    <input
                      id={idPorDia}
                      type="checkbox"
                      checked={personalPorDia}
                      onChange={(evento) => alternarPersonalPorDia(evento.target.checked)}
                      disabled={enviando}
                      className="size-4 accent-primary"
                    />
                    <label htmlFor={idPorDia} className="text-sm">
                      Cada día con su propio personal
                    </label>
                  </div>
                ) : null}
                {personalPorDia && dias.length > 1 && activo ? (
                  <>
                    <div
                      role="group"
                      aria-label="Día del personal"
                      className="flex flex-wrap gap-1.5"
                    >
                      {dias.map((dia) => {
                        const listo = erroresDelDia(dia.personal, dia.fecha).length === 0;
                        return (
                          <Button
                            key={dia.fecha}
                            type="button"
                            size="sm"
                            variant={dia.fecha === activo.fecha ? 'default' : 'outline'}
                            aria-pressed={dia.fecha === activo.fecha}
                            disabled={enviando}
                            onClick={() => setDiaActivo(dia.fecha)}
                            className="h-8"
                          >
                            <span className="cifras first-letter:uppercase">
                              {fmtDiaCorto.format(new Date(`${dia.fecha}T00:00:00Z`))}
                            </span>
                            <span className="cifras text-xs opacity-80">
                              {listo ? `${dia.personal.length} pers.` : 'falta'}
                            </span>
                          </Button>
                        );
                      })}
                    </div>
                    <SelectorPersonal
                      // Cada día tiene su propia lista (quién está libre ese día) y su selección.
                      key={activo.fecha}
                      servicioId={servicio.id}
                      dias={diaActivoConsulta}
                      valor={activo.personal}
                      onCambiar={cambiarPersonalDia}
                      cuadrilla={{
                        valor: Number(activo.cuadrillaId) || null,
                        onCambiar: cambiarCuadrillaDia,
                      }}
                      disabled={enviando}
                      invalido={Boolean(errorPersonal)}
                      descripcionId={idAyudaPersonal}
                    />
                  </>
                ) : (
                  <SelectorPersonal
                    servicioId={servicio.id}
                    dias={diasConsulta}
                    valor={personal}
                    onCambiar={cambiarPersonal}
                    cuadrilla={{ valor: cuadrillaId, onCambiar: cambiarCuadrilla }}
                    disabled={enviando}
                    invalido={Boolean(errorPersonal)}
                    descripcionId={idAyudaPersonal}
                  />
                )}
              </fieldset>

              <div className="flex flex-col gap-1.5">
                <label htmlFor={idVehiculo} className="text-sm leading-none font-medium">
                  Vehículo de la cuadrilla
                </label>
                {dias.length === 0 ? (
                  <p className="rounded-md border border-dashed px-3 py-2 text-sm text-muted-foreground">
                    Se elige después de marcar los días a trabajar.
                  </p>
                ) : disponibilidad && vehiculos.length === 0 ? (
                  <p className="rounded-md border border-dashed px-3 py-2 text-sm text-muted-foreground">
                    No hay vehículos activos. Regístralos en Maestros › Vehículos; se puede
                    programar sin vehículo.
                  </p>
                ) : (
                  <select
                    id={idVehiculo}
                    value={vehiculoId}
                    onChange={(evento) => {
                      vehiculoElegidoAMano.current = true;
                      form.clearErrors('vehiculoId');
                      form.setValue('vehiculoId', evento.target.value, { shouldDirty: true });
                    }}
                    disabled={enviando || !disponibilidad}
                    required
                    aria-invalid={errorVehiculo ? true : undefined}
                    aria-describedby={idErrorVehiculo}
                    className={cn(
                      'h-9 rounded-md border border-input bg-background px-2 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 sm:max-w-sm',
                      errorVehiculo && 'border-error',
                    )}
                  >
                    <option value="">Elige el vehículo</option>
                    {vehiculos.map((v) => (
                      <option key={v.id} value={String(v.id)}>
                        {v.placa} · {v.marca} {v.modelo}
                        {v.otraBase && v.baseCodigo ? ` · ${v.baseCodigo}` : ''}
                      </option>
                    ))}
                  </select>
                )}
                <p
                  id={idErrorVehiculo}
                  className={cn('text-xs', errorVehiculo ? 'text-error' : 'text-muted-foreground')}
                >
                  {errorVehiculo ??
                    'El odómetro no se pide ahora: se registra al culminar el servicio.'}
                </p>
              </div>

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
    toast.success('Servicio anulado', {
      description: 'Lo encuentras en Servicios, con el filtro «Anulados».',
    });
    await refrescar(queryClient, servicio.id);
  }

  return (
    <MotivoDialog
      abierto
      onAbiertoChange={(abierto) => (abierto ? undefined : onCerrar())}
      titulo="Anular servicio"
      descripcion={`Acta ${servicio.codigoActa}. El servicio no se borra: queda en el filtro «Anulados» de Servicios, con su motivo, y se puede reactivar.`}
      etiqueta="Motivo de la anulación"
      textoConfirmar="Anular"
      onConfirmar={anular}
    />
  );
}

// ───────────── Reactivar (REQ-137) ─────────────

export function DialogoReactivar({
  servicio,
  onCerrar,
}: {
  servicio: ServicioRef;
  onCerrar: () => void;
}) {
  const queryClient = useQueryClient();

  async function reactivar(motivo: string) {
    let estado: EstadoServicio;
    try {
      ({ estado } = await api.post<{ estado: EstadoServicio }>(
        `/servicios/${servicio.id}/reactivar`,
        { motivo },
      ));
    } catch (error) {
      toast.error(mensajeDeError(error));
      throw error;
    }
    toast.success('Servicio reactivado', {
      description: `Vuelve a la bolsa como ${ETIQUETA_ESTADO[estado].toLowerCase()}.`,
    });
    await refrescar(queryClient, servicio.id);
  }

  return (
    <MotivoDialog
      abierto
      onAbiertoChange={(abierto) => (abierto ? undefined : onCerrar())}
      titulo="Reactivar servicio"
      descripcion={`Acta ${servicio.codigoActa}. Vuelve a la bolsa con sus datos y su valorización. Si estaba programado y no se inició, queda pendiente y hay que programarlo de nuevo.`}
      etiqueta="Motivo de la reactivación"
      textoConfirmar="Reactivar"
      destructivo={false}
      onConfirmar={reactivar}
    />
  );
}

// ───────────── Eliminar (REQ-094) ─────────────

/** Elimina un servicio que nunca se trabajó; el servidor rechaza el que ya tiene historia. */
export function DialogoEliminar({
  servicio,
  onCerrar,
  onEliminado,
}: {
  servicio: ServicioRef;
  onCerrar: () => void;
  onEliminado?: () => void;
}) {
  const queryClient = useQueryClient();

  async function eliminar(motivo: string) {
    try {
      await api.post(`/servicios/${servicio.id}/eliminar`, { motivo });
    } catch (error) {
      toast.error(mensajeDeError(error));
      throw error;
    }
    toast.success('Servicio eliminado');
    // La ficha ya no existe: se descarta en vez de volver a pedirla.
    queryClient.removeQueries({ queryKey: ['servicio', servicio.id] });
    onEliminado?.();
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['servicios'] }),
      queryClient.invalidateQueries({ queryKey: ['programacion'] }),
      queryClient.invalidateQueries({ queryKey: ['alertas'] }),
    ]);
  }

  return (
    <MotivoDialog
      abierto
      onAbiertoChange={(abierto) => (abierto ? undefined : onCerrar())}
      titulo="Eliminar servicio"
      descripcion={`Acta ${servicio.codigoActa}. Se eliminará de forma definitiva. Solo se puede si nunca se programó, ejecutó ni valorizó; si ya tiene historia, anúlalo. El motivo queda en la bitácora.`}
      etiqueta="Motivo de la eliminación"
      textoConfirmar="Eliminar"
      onConfirmar={eliminar}
    />
  );
}

// ───────────── Despachador ─────────────

/** Muestra el diálogo de la acción pendiente, si hay una. */
export function DialogosAccion({
  accion,
  onCerrar,
  onEliminado,
}: {
  accion: AccionPendiente | null;
  onCerrar: () => void;
  /** Tras eliminar el servicio (por ejemplo, para salir de su ficha). */
  onEliminado?: () => void;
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
    case 'reactivar':
      return <DialogoReactivar key={clave} servicio={servicio} onCerrar={onCerrar} />;
    case 'eliminar':
      return (
        <DialogoEliminar
          key={clave}
          servicio={servicio}
          onCerrar={onCerrar}
          onEliminado={onEliminado}
        />
      );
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
