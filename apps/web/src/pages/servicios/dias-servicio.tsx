import { zodResolver } from '@hookform/resolvers/zod';
import { type EstadoDia, horasEntre, NOMBRE_ESTADO_DIA, textoNumeroDia } from '@citec/shared';
import { useQueryClient } from '@tanstack/react-query';
import {
  BanIcon,
  CalendarCheckIcon,
  CalendarClockIcon,
  CalendarPlusIcon,
  CircleAlertIcon,
  CircleCheckIcon,
  LoaderCircleIcon,
  type LucideIcon,
  PlayIcon,
} from 'lucide-react';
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
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { mensajeDeError } from '@/lib/api';
import { useCatalogoItems } from '@/lib/datos';
import {
  agregarDia,
  anularDia,
  type DiaServicio,
  esVigente,
  reprogramarDia,
  textoHorarioDia,
  useDiasServicio,
} from '@/lib/dias';
import { formatearFecha, formatearFechaHora, hoyISO } from '@/lib/formato';
import { editarPersonalDia, type Integrante } from '@/lib/personal-dia';
import { cn } from '@/lib/utils';
import { CampoAccionTomada, esquemaAccionTomada, PlanDelMotivo } from './accion-reprogramacion';
import { nombreDia } from './calendario-dias';
import { SelectorPersonal } from './selector-personal';
import type { ServicioDetalle } from './servicio-comun';

/**
 * Días de trabajo del servicio en la ficha (REQ-057): el plan vigente con su estado y, aparte,
 * los días reprogramados o anulados (nada se borra). Acciones: reprogramar un día pendiente
 * (cuenta como reprogramación del servicio), agregar un día y anular un día, siempre con motivo.
 * REQ-059: cada día muestra su personal (la cuadrilla real del día) y se puede cambiar mientras
 * no se cierre.
 */

const PRESENTACION_DIA: Record<EstadoDia, { icono: LucideIcon; clases: string }> = {
  PROGRAMADO: { icono: CalendarCheckIcon, clases: 'bg-estado-programado text-white' },
  EN_CURSO: { icono: PlayIcon, clases: 'bg-advertencia-fondo text-advertencia' },
  EJECUTADO: { icono: CircleCheckIcon, clases: 'bg-estado-ejecutado text-estado-tinta' },
  REPROGRAMADO: { icono: CalendarClockIcon, clases: 'border bg-background text-muted-foreground' },
  ANULADO: { icono: BanIcon, clases: 'border bg-background text-muted-foreground' },
};

function EstadoDiaBadge({ estado }: { estado: EstadoDia }) {
  const { icono: Icono, clases } = PRESENTACION_DIA[estado];
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-sm px-1.5 py-0.5 text-xs font-medium whitespace-nowrap',
        clases,
      )}
    >
      <Icono aria-hidden="true" className="size-3" />
      {NOMBRE_ESTADO_DIA[estado]}
    </span>
  );
}

const fmtDia = new Intl.DateTimeFormat('es-PE', {
  weekday: 'short',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  timeZone: 'UTC',
});
const diaTexto = (fecha: string) => fecha.slice(0, 10);

const horario = (dia: DiaServicio) => textoHorarioDia(dia);

/** Lo que pasó con el día: ejecución real, reprogramación o anulación. */
function detalleDia(dia: DiaServicio): string | null {
  if (dia.estado === 'REPROGRAMADO') {
    const destino = dia.reprogramadoA ? ` al ${formatearFecha(dia.reprogramadoA.fecha)}` : '';
    return `Se movió${destino}${dia.motivo ? ` · ${dia.motivo.nombre}` : ''}`;
  }
  if (dia.estado === 'ANULADO')
    return dia.motivoAnulacion ? `Motivo: ${dia.motivoAnulacion}` : null;
  if (dia.inicioReal || dia.finReal) {
    const desde = formatearFechaHora(dia.inicioReal);
    return dia.finReal
      ? `Real: ${desde} → ${formatearFechaHora(dia.finReal)}`
      : `En curso desde ${desde}`;
  }
  if (dia.reprogramadoDeId) return `Reprogramado${dia.motivo ? ` · ${dia.motivo.nombre}` : ''}`;
  return null;
}

export function DiasDeTrabajo({
  servicio,
  operar,
  bloqueo,
}: {
  servicio: ServicioDetalle;
  /** El rol puede cambiar la programación. */
  operar: boolean;
  /** Motivo por el que no se puede cambiar la programación (cerrado, homologación…), o null. */
  bloqueo: string | null;
}) {
  const consulta = useDiasServicio(servicio.id);
  const [reprogramar, setReprogramar] = useState<DiaServicio | null>(null);
  const [anular, setAnular] = useState<DiaServicio | null>(null);
  const [personal, setPersonal] = useState<DiaServicio | null>(null);
  const [agregar, setAgregar] = useState(false);
  const queryClient = useQueryClient();
  const tituloId = useId();

  const dias = consulta.data ?? [];
  const vigentes = dias.filter(esVigente);
  const historicos = dias.filter((d) => !esVigente(d));
  if (consulta.isSuccess && dias.length === 0) return null;

  const acciones = operar && bloqueo === null;
  const total = vigentes.length;
  const tentativos =
    servicio.inicioTentativo && servicio.finTentativo
      ? `${formatearFechaHora(servicio.inicioTentativo)} → ${formatearFechaHora(servicio.finTentativo)}`
      : null;

  async function confirmarAnulacion(motivo: string) {
    if (!anular) return;
    try {
      await anularDia(servicio.id, anular.id, motivo);
    } catch (error) {
      toast.error(mensajeDeError(error));
      throw error;
    }
    toast.success(`Día ${formatearFecha(anular.fecha)} anulado`);
    await refrescar(queryClient, servicio.id);
  }

  return (
    <section aria-labelledby={tituloId} className="border-t pt-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 id={tituloId} className="text-sm font-semibold">
            Días de trabajo
          </h2>
          <p className="text-xs text-muted-foreground">
            {total} día(s) en el plan
            {tentativos ? (
              <>
                {' '}
                · Tentativo: <span className="cifras">{tentativos}</span>
              </>
            ) : null}
          </p>
        </div>
        {acciones && total > 0 ? (
          <Button size="sm" variant="outline" onClick={() => setAgregar(true)}>
            <CalendarPlusIcon aria-hidden="true" />
            Agregar día
          </Button>
        ) : null}
      </div>

      {consulta.isLoading ? (
        <Skeleton className="h-24 w-full" />
      ) : consulta.isError ? (
        <p role="alert" className="text-sm text-error">
          {mensajeDeError(consulta.error)}
        </p>
      ) : (
        <>
          <ListaDias
            dias={vigentes}
            total={total}
            etiqueta="Días del plan"
            acciones={acciones}
            onReprogramar={setReprogramar}
            onAnular={setAnular}
            onPersonal={setPersonal}
          />
          {operar && bloqueo && vigentes.some((d) => d.estado === 'PROGRAMADO') ? (
            <p className="mt-2 text-xs text-muted-foreground">{bloqueo}</p>
          ) : null}
          {historicos.length > 0 ? (
            <details className="mt-3">
              <summary className="cursor-pointer text-sm text-muted-foreground hover:text-foreground">
                Días reprogramados o anulados ({historicos.length})
              </summary>
              <div className="mt-2">
                <ListaDias
                  dias={historicos}
                  total={null}
                  etiqueta="Días reprogramados o anulados"
                  acciones={false}
                  onReprogramar={setReprogramar}
                  onAnular={setAnular}
                  onPersonal={setPersonal}
                />
              </div>
            </details>
          ) : null}
        </>
      )}

      {reprogramar ? (
        <DialogoReprogramarDia
          key={reprogramar.id}
          servicio={servicio}
          dia={reprogramar}
          onCerrar={() => setReprogramar(null)}
        />
      ) : null}
      {personal ? (
        <DialogoPersonalDia
          key={personal.id}
          servicio={servicio}
          dia={personal}
          onCerrar={() => setPersonal(null)}
        />
      ) : null}
      {agregar ? (
        <DialogoAgregarDia servicio={servicio} onCerrar={() => setAgregar(false)} />
      ) : null}
      <MotivoDialog
        abierto={anular !== null}
        onAbiertoChange={(abierto) => (abierto ? undefined : setAnular(null))}
        titulo="Anular día"
        descripcion={
          anular
            ? `${nombreDia(diaTexto(anular.fecha))}. El día no se borra: queda anulado con el motivo. Si ya no quedan días por trabajar, el servicio se culmina con el cierre del último día.`
            : undefined
        }
        etiqueta="Motivo de la anulación"
        textoConfirmar="Anular día"
        onConfirmar={confirmarAnulacion}
      />
    </section>
  );
}

function ListaDias({
  dias,
  total,
  etiqueta,
  acciones,
  onReprogramar,
  onAnular,
  onPersonal,
}: {
  dias: DiaServicio[];
  /** Total del plan para «2/4»; null en el historial. */
  total: number | null;
  etiqueta: string;
  acciones: boolean;
  onReprogramar: (dia: DiaServicio) => void;
  onAnular: (dia: DiaServicio) => void;
  onPersonal: (dia: DiaServicio) => void;
}) {
  return (
    <div className="overflow-x-auto rounded-md border">
      <table className="w-full text-sm">
        <caption className="sr-only">{etiqueta}</caption>
        <thead className="bg-muted/50 text-xs text-muted-foreground">
          <tr>
            {total !== null ? (
              <th scope="col" className="px-2 py-1.5 text-left font-medium">
                Día
              </th>
            ) : null}
            <th scope="col" className="px-2 py-1.5 text-left font-medium">
              Fecha
            </th>
            <th scope="col" className="px-2 py-1.5 text-left font-medium">
              Horario
            </th>
            <th scope="col" className="px-2 py-1.5 text-left font-medium">
              Estado
            </th>
            <th scope="col" className="px-2 py-1.5 text-left font-medium">
              Personal
            </th>
            <th scope="col" className="px-2 py-1.5 text-left font-medium">
              Detalle
            </th>
            {acciones ? (
              <th scope="col" className="px-2 py-1.5 text-right font-medium">
                <span className="sr-only">Acciones</span>
              </th>
            ) : null}
          </tr>
        </thead>
        <tbody>
          {dias.map((dia) => {
            const fecha = diaTexto(dia.fecha);
            const pendiente = dia.estado === 'PROGRAMADO';
            const editable = pendiente || dia.estado === 'EN_CURSO';
            return (
              <tr key={dia.id} className="border-t align-top">
                {total !== null ? (
                  <td className="cifras px-2 py-1.5 whitespace-nowrap">
                    {textoNumeroDia(dia.numero, total)}
                  </td>
                ) : null}
                <td className="cifras px-2 py-1.5 whitespace-nowrap first-letter:uppercase">
                  {fmtDia.format(new Date(`${fecha}T00:00:00Z`))}
                </td>
                <td className="cifras px-2 py-1.5 whitespace-nowrap">
                  {horario(dia)}
                  {dia.horasEstimadas ? (
                    <span className="text-muted-foreground"> · {Number(dia.horasEstimadas)} h</span>
                  ) : null}
                  {/* REQ-080: la cuadrilla de ese día (puede cambiar de un día a otro). */}
                  {dia.cuadrilla ? (
                    <span className="block font-sans text-xs text-muted-foreground">
                      Cuadrilla {dia.cuadrilla.nombre ?? dia.cuadrilla.codigo}
                    </span>
                  ) : dia.armada ? (
                    <span className="block font-sans text-xs text-muted-foreground">
                      Cuadrilla armada
                    </span>
                  ) : null}
                  {dia.vehiculo ? (
                    <span className="block font-sans text-xs text-muted-foreground">
                      Vehículo {dia.vehiculo.placa}
                    </span>
                  ) : null}
                </td>
                <td className="px-2 py-1.5">
                  <EstadoDiaBadge estado={dia.estado} />
                </td>
                <td className="px-2 py-1.5">
                  <ListaPersonal personal={dia.personal} />
                </td>
                <td className="px-2 py-1.5 text-muted-foreground">{detalleDia(dia) ?? '—'}</td>
                {acciones ? (
                  <td className="px-2 py-1 text-right whitespace-nowrap">
                    {editable ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => onPersonal(dia)}
                        aria-label={`Cambiar el personal del ${nombreDia(fecha)}`}
                      >
                        Personal
                      </Button>
                    ) : null}
                    {pendiente ? (
                      <>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => onReprogramar(dia)}
                          aria-label={`Reprogramar el ${nombreDia(fecha)}`}
                        >
                          Reprogramar
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-destructive hover:text-destructive"
                          onClick={() => onAnular(dia)}
                          aria-label={`Anular el ${nombreDia(fecha)}`}
                        >
                          Anular
                        </Button>
                      </>
                    ) : null}
                  </td>
                ) : null}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Personal del día: el líder primero y marcado. */
function ListaPersonal({ personal }: { personal: DiaServicio['personal'] }) {
  if (!personal || personal.length === 0) {
    return <span className="text-muted-foreground">Sin personal</span>;
  }
  return (
    <ul className="flex flex-col">
      {personal.map((p) => (
        <li key={p.asignacionId} className="min-w-36">
          {p.nombre}
          {p.esLider ? <span className="text-xs text-muted-foreground"> · líder</span> : null}
        </li>
      ))}
    </ul>
  );
}

async function refrescar(queryClient: ReturnType<typeof useQueryClient>, servicioId: number) {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: ['servicio', servicioId] }),
    queryClient.invalidateQueries({ queryKey: ['servicios'] }),
    queryClient.invalidateQueries({ queryKey: ['programacion'] }),
    queryClient.invalidateQueries({ queryKey: ['alertas'] }),
    queryClient.invalidateQueries({ queryKey: ['tablero'] }),
  ]);
}

const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Fecha y horario de un día, con la regla de que el fin sea posterior al inicio. */
const camposDia = {
  fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Indica la fecha'),
  horaInicio: z.string().regex(HORA, 'Indica la hora de inicio'),
  horaFin: z.string().regex(HORA, 'Indica la hora de fin'),
};
const finPosterior = (v: { horaInicio: string; horaFin: string }) =>
  !HORA.test(v.horaInicio) || !HORA.test(v.horaFin) || horasEntre(v.horaInicio, v.horaFin) !== null;
const MENSAJE_FIN = {
  message: 'La hora de fin debe ser posterior a la de inicio',
  path: ['horaFin'],
};

/** Aviso (no bloquea) si la fecha elegida pasa la fecha límite del servicio. */
function AvisoFechaLimite({ fecha, servicio }: { fecha: string; servicio: ServicioDetalle }) {
  const limite = servicio.fechaLimite?.slice(0, 10);
  if (!limite || !fecha || fecha <= limite) return null;
  return (
    <p
      role="status"
      className="flex items-start gap-1.5 rounded-md bg-advertencia-fondo px-3 py-2 text-sm text-advertencia"
    >
      <CircleAlertIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      Pasa la fecha límite ({formatearFecha(limite)}). Se permite, y la advertencia queda en el
      historial.
    </p>
  );
}

function PieFormulario({
  enviando,
  onCerrar,
  texto,
}: {
  enviando: boolean;
  onCerrar: () => void;
  texto: string;
}) {
  return (
    <DialogFooter className="mt-1">
      <Button type="button" variant="outline" disabled={enviando} onClick={onCerrar}>
        Volver
      </Button>
      <Button type="submit" disabled={enviando}>
        {enviando ? <LoaderCircleIcon className="animate-spin" aria-hidden="true" /> : null}
        {texto}
      </Button>
    </DialogFooter>
  );
}

function CamposHorario({ disabled }: { disabled: boolean }) {
  return (
    <div className="grid grid-cols-2 gap-4">
      <FormField
        name="horaInicio"
        render={({ field }) => (
          <FormItem>
            <FormLabel>Hora de inicio</FormLabel>
            <FormControl>
              <Input type="time" step={60} required disabled={disabled} {...field} />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />
      <FormField
        name="horaFin"
        render={({ field }) => (
          <FormItem>
            <FormLabel>Hora de fin</FormLabel>
            <FormControl>
              <Input type="time" step={60} required disabled={disabled} {...field} />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />
    </div>
  );
}

function avisar(advertencias: string[]) {
  for (const aviso of advertencias) toast.warning(aviso);
}

// ───────────── Reprogramar un día ─────────────

const esquemaReprogramarDia = z
  .object({
    ...camposDia,
    motivoId: z.string().min(1, 'Elige el motivo'),
    accionTomada: esquemaAccionTomada,
    comentario: z.string().trim().max(500, 'Máximo 500 caracteres'),
  })
  .refine(finPosterior, MENSAJE_FIN);
type ValoresReprogramarDia = z.infer<typeof esquemaReprogramarDia>;

function DialogoReprogramarDia({
  servicio,
  dia,
  onCerrar,
}: {
  servicio: ServicioDetalle;
  dia: DiaServicio;
  onCerrar: () => void;
}) {
  const queryClient = useQueryClient();
  const motivos = useCatalogoItems('MOTIVO_REPROGRAMACION');
  const form = useForm<ValoresReprogramarDia>({
    resolver: zodResolver(esquemaReprogramarDia),
    defaultValues: {
      fecha: '',
      horaInicio: dia.horaInicio ?? '08:00',
      horaFin: dia.horaFin ?? '17:00',
      motivoId: '',
      accionTomada: '',
      comentario: '',
    },
  });
  const [error, setError] = useState<string | null>(null);
  const enviando = form.formState.isSubmitting;
  const fecha = form.watch('fecha');
  const motivoId = form.watch('motivoId');
  const motivoElegido = motivos.data?.find((motivo) => String(motivo.id) === motivoId);

  async function enviar(valores: ValoresReprogramarDia) {
    setError(null);
    try {
      const respuesta = await reprogramarDia(servicio.id, dia.id, {
        fecha: valores.fecha,
        horaInicio: valores.horaInicio,
        horaFin: valores.horaFin,
        motivoId: Number(valores.motivoId),
        accionTomada: valores.accionTomada,
        comentario: valores.comentario || undefined,
      });
      toast.success(`Día reprogramado al ${formatearFecha(valores.fecha)}`);
      avisar(respuesta.advertencias);
      await refrescar(queryClient, servicio.id);
      onCerrar();
    } catch (causa) {
      setError(mensajeDeError(causa));
    }
  }

  const minimo = [servicio.fechaAsignacion.slice(0, 10), hoyISO()].sort()[1];

  return (
    <Dialog open onOpenChange={(abierto) => (abierto || enviando ? undefined : onCerrar())}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Reprogramar día</DialogTitle>
          <DialogDescription>
            {nombreDia(diaTexto(dia.fecha))}. Cuenta como reprogramación del servicio (suma 1 y
            queda en el historial con su motivo). El personal del día pasa a la nueva fecha; quien
            ya esté ocupado esa fecha se omite con un aviso.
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
                  <FormLabel>Nueva fecha</FormLabel>
                  <FormControl>
                    <Input type="date" min={minimo} required disabled={enviando} {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <AvisoFechaLimite fecha={fecha} servicio={servicio} />
            <CamposHorario disabled={enviando} />
            <FormField
              control={form.control}
              name="motivoId"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Motivo</FormLabel>
                  <Select
                    value={field.value}
                    onValueChange={field.onChange}
                    disabled={enviando || motivos.isLoading}
                  >
                    <FormControl>
                      <SelectTrigger className="w-full">
                        <SelectValue
                          placeholder={motivos.isLoading ? 'Cargando motivos…' : 'Elige el motivo'}
                        />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {(motivos.data ?? []).map((motivo) => (
                        <SelectItem key={motivo.id} value={String(motivo.id)}>
                          {motivo.nombre}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
            <PlanDelMotivo motivo={motivoElegido} />
            <CampoAccionTomada disabled={enviando} />
            <FormField
              control={form.control}
              name="comentario"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Comentario</FormLabel>
                  <FormControl>
                    <Textarea rows={2} maxLength={500} disabled={enviando} {...field} />
                  </FormControl>
                  <FormDescription>Opcional. Por ejemplo, qué repuesto falta.</FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            {error ? (
              <p role="alert" className="rounded-md bg-error-fondo px-3 py-2 text-sm text-error">
                {error}
              </p>
            ) : null}
            <PieFormulario enviando={enviando} onCerrar={onCerrar} texto="Reprogramar día" />
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

// ───────────── Agregar un día ─────────────

const esquemaAgregarDia = z
  .object({
    ...camposDia,
    motivo: z
      .string()
      .trim()
      .min(3, 'Escribe el motivo (al menos 3 caracteres)')
      .max(300, 'Máximo 300 caracteres'),
  })
  .refine(finPosterior, MENSAJE_FIN);
type ValoresAgregarDia = z.infer<typeof esquemaAgregarDia>;

function DialogoAgregarDia({
  servicio,
  onCerrar,
}: {
  servicio: ServicioDetalle;
  onCerrar: () => void;
}) {
  const queryClient = useQueryClient();
  const form = useForm<ValoresAgregarDia>({
    resolver: zodResolver(esquemaAgregarDia),
    defaultValues: {
      fecha: '',
      horaInicio: servicio.inicioTentativo ? horaLima(servicio.inicioTentativo) : '08:00',
      horaFin: servicio.finTentativo ? horaLima(servicio.finTentativo) : '17:00',
      motivo: '',
    },
  });
  const [error, setError] = useState<string | null>(null);
  const enviando = form.formState.isSubmitting;
  const fecha = form.watch('fecha');

  async function enviar(valores: ValoresAgregarDia) {
    setError(null);
    try {
      const respuesta = await agregarDia(servicio.id, valores);
      toast.success(`Se agregó el ${formatearFecha(valores.fecha)}`);
      avisar(respuesta.advertencias);
      await refrescar(queryClient, servicio.id);
      onCerrar();
    } catch (causa) {
      setError(mensajeDeError(causa));
    }
  }

  const minimo = [servicio.fechaAsignacion.slice(0, 10), hoyISO()].sort()[1];

  return (
    <Dialog open onOpenChange={(abierto) => (abierto || enviando ? undefined : onCerrar())}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Agregar día</DialogTitle>
          <DialogDescription>
            Acta {servicio.codigoActa}. Suma un día de trabajo al plan; no cuenta como
            reprogramación. Lleva el personal del último día (cámbialo luego con «Personal»).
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
                    <Input type="date" min={minimo} required disabled={enviando} {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <AvisoFechaLimite fecha={fecha} servicio={servicio} />
            <CamposHorario disabled={enviando} />
            <FormField
              control={form.control}
              name="motivo"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Motivo</FormLabel>
                  <FormControl>
                    <Textarea rows={2} maxLength={300} required disabled={enviando} {...field} />
                  </FormControl>
                  <FormDescription>Obligatorio. Queda en el historial.</FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            {error ? (
              <p role="alert" className="rounded-md bg-error-fondo px-3 py-2 text-sm text-error">
                {error}
              </p>
            ) : null}
            <PieFormulario enviando={enviando} onCerrar={onCerrar} texto="Agregar día" />
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

// ───────────── Personal de un día (REQ-059) ─────────────

const esquemaPersonalDia = z
  .object({
    personal: z.array(z.object({ personaId: z.number(), esLider: z.boolean() })),
    motivo: z.string().trim().max(300, 'Máximo 300 caracteres'),
  })
  .superRefine((valores, ctx) => {
    if (valores.personal.length === 0) {
      ctx.addIssue({ code: 'custom', message: 'Elige el personal', path: ['personal'] });
    } else if (valores.personal.filter((p) => p.esLider).length !== 1) {
      ctx.addIssue({ code: 'custom', message: 'Marca al líder', path: ['personal'] });
    }
  });
type ValoresPersonalDia = z.infer<typeof esquemaPersonalDia>;

/**
 * Cambia quiénes van un día y quién es el líder (`PUT /servicios/:id/dias/:diaId/personal`).
 * Quien sale queda con su asignación anulada; quien entra debe estar libre y habilitado.
 */
function DialogoPersonalDia({
  servicio,
  dia,
  onCerrar,
}: {
  servicio: ServicioDetalle;
  dia: DiaServicio;
  onCerrar: () => void;
}) {
  const queryClient = useQueryClient();
  const form = useForm<ValoresPersonalDia>({
    resolver: zodResolver(esquemaPersonalDia),
    defaultValues: {
      personal: (dia.personal ?? []).map((p) => ({ personaId: p.personaId, esLider: p.esLider })),
      motivo: '',
    },
  });
  const [error, setError] = useState<string | null>(null);
  const enviando = form.formState.isSubmitting;
  const personal = form.watch('personal');
  const errorPersonal = form.formState.errors.personal?.message;
  const idAyuda = useId();
  const fecha = diaTexto(dia.fecha);
  const { setValue, formState } = form;
  const cambiar = useCallback(
    (valor: Integrante[]) => setValue('personal', valor, { shouldValidate: formState.isSubmitted }),
    [setValue, formState],
  );

  async function enviar(valores: ValoresPersonalDia) {
    setError(null);
    try {
      const respuesta = await editarPersonalDia(servicio.id, dia.id, {
        personal: valores.personal,
        motivo: valores.motivo || undefined,
      });
      toast.success(`Personal del ${formatearFecha(fecha)} actualizado`);
      avisar(respuesta.advertencias);
      await refrescar(queryClient, servicio.id);
      onCerrar();
    } catch (causa) {
      setError(mensajeDeError(causa));
    }
  }

  return (
    <Dialog open onOpenChange={(abierto) => (abierto || enviando ? undefined : onCerrar())}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Personal del día</DialogTitle>
          <DialogDescription>
            {nombreDia(fecha)} · {horario(dia)}. Quien ya trabaja en otro servicio a esa hora no se
            puede elegir. Quien sale no se borra: queda en el historial.
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form
            onSubmit={(evento) => void form.handleSubmit(enviar)(evento)}
            noValidate
            className="flex flex-col gap-4"
          >
            <fieldset className="flex min-w-0 flex-col gap-1">
              <legend className="mb-2 text-sm leading-none font-medium">Personal</legend>
              {errorPersonal ? (
                <p id={idAyuda} className="text-sm text-error">
                  {errorPersonal}
                </p>
              ) : null}
              <SelectorPersonal
                servicioId={servicio.id}
                dias={[
                  { fecha, horaInicio: dia.horaInicio, horaFin: dia.horaFin, turnos: dia.turnos },
                ]}
                valor={personal}
                onCambiar={cambiar}
                disabled={enviando}
                invalido={Boolean(errorPersonal)}
                descripcionId={errorPersonal ? idAyuda : undefined}
              />
            </fieldset>
            <FormField
              control={form.control}
              name="motivo"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Motivo del cambio</FormLabel>
                  <FormControl>
                    <Textarea rows={2} maxLength={300} disabled={enviando} {...field} />
                  </FormControl>
                  <FormDescription>Opcional. Queda en el historial.</FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            {error ? (
              <p role="alert" className="rounded-md bg-error-fondo px-3 py-2 text-sm text-error">
                {error}
              </p>
            ) : null}
            <PieFormulario enviando={enviando} onCerrar={onCerrar} texto="Guardar personal" />
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

/** `HH:mm` de Lima de un instante ISO. */
function horaLima(iso: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: 'America/Lima',
  }).format(new Date(iso));
}
