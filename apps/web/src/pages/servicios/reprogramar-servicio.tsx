import { zodResolver } from '@hookform/resolvers/zod';
import { turnosDe, validarCambioDeDias } from '@citec/shared';
import { useQueryClient } from '@tanstack/react-query';
import { CircleAlertIcon } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import {
  BarraAcciones,
  FORMULARIO_PANTALLA,
  PantallaFormulario,
  SeccionFormulario,
} from '@/components/pantalla-formulario';
import { Button } from '@/components/ui/button';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { mensajeDeError } from '@/lib/api';
import { useCatalogoItems } from '@/lib/datos';
import {
  type DiaServicio,
  esPendiente,
  reprogramarServicio,
  textoHorarioDia,
  useDiasServicio,
} from '@/lib/dias';
import { formatearFecha, hoyISO } from '@/lib/formato';
import { cn } from '@/lib/utils';
import { CampoAccionTomada, esquemaAccionTomada, PlanDelMotivo } from './accion-reprogramacion';
import { nombreDia } from './calendario-dias';
import {
  CampoComentario,
  errorDeAccion,
  type ErrorAccion,
  ErrorRaiz,
  refrescar,
  SelectMotivo,
} from './piezas-acciones';
import type { ServicioRef } from './servicio-comun';

/**
 * Reprogramar el servicio (REQ-161): todos los días que aún no empiezan, con su fecha y horario
 * actuales, y la nueva fecha de cada uno. Se mueven los que cambian; los demás quedan igual. Es una
 * sola reprogramación, con un motivo y una acción tomada. La usan la bolsa, la ficha y cada día de
 * «Días de trabajo».
 */

const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
const soloDia = (fecha: string) => fecha.slice(0, 10);

const esquema = z.object({
  dias: z.array(
    z
      .object({
        diaId: z.number(),
        fecha: z.string().min(1, 'Indica la fecha'),
        horaInicio: z.string(),
        horaFin: z.string(),
        /** Con varios turnos (o sin horas) el horario no se cambia aquí. */
        conHorario: z.boolean(),
      })
      .refine((v) => !v.conHorario || (HORA.test(v.horaInicio) && HORA.test(v.horaFin)), {
        path: ['horaInicio'],
        message: 'Indica el inicio y el fin',
      })
      .refine((v) => !v.conHorario || v.horaInicio !== v.horaFin, {
        path: ['horaInicio'],
        message: 'El fin debe ser distinto del inicio',
      }),
  ),
  motivoId: z.string().min(1, 'Elige el motivo'),
  accionTomada: esquemaAccionTomada,
  comentario: z.string().trim().max(500, 'Máximo 500 caracteres'),
});
type Valores = z.infer<typeof esquema>;
type ValoresDia = Valores['dias'][number];

/** `AAAA-MM-DD` sumando días. */
function sumarDias(fecha: string, dias: number): string {
  const base = new Date(`${fecha}T00:00:00.000Z`);
  base.setUTCDate(base.getUTCDate() + dias);
  return base.toISOString().slice(0, 10);
}

function valoresDe(dia: DiaServicio): ValoresDia {
  const unTurno = turnosDe({ ...dia, turnos: dia.turnos }).length === 1;
  return {
    diaId: dia.id,
    fecha: soloDia(dia.fecha),
    horaInicio: dia.horaInicio ?? '',
    horaFin: dia.horaFin ?? '',
    conHorario: unTurno && Boolean(dia.horaInicio && dia.horaFin),
  };
}

const cambiaHorario = (dia: DiaServicio, valores: ValoresDia) =>
  valores.conHorario && (valores.horaInicio !== dia.horaInicio || valores.horaFin !== dia.horaFin);
const cambia = (dia: DiaServicio, valores: ValoresDia | undefined) =>
  valores !== undefined && (valores.fecha !== soloDia(dia.fecha) || cambiaHorario(dia, valores));

export function ReprogramarServicio({
  servicio,
  diaId,
  onCerrar,
}: {
  servicio: ServicioRef;
  /** Día desde el que se abrió: es el primero que se edita. */
  diaId?: number;
  onCerrar: () => void;
}) {
  const consulta = useDiasServicio(servicio.id);
  const [enviando, setEnviando] = useState(false);
  const pendientes = (consulta.data ?? []).filter(esPendiente);
  const movibles = pendientes.filter((dia) => dia.estado === 'PROGRAMADO');
  const enCurso = pendientes.filter((dia) => dia.estado !== 'PROGRAMADO');

  return (
    <PantallaFormulario
      titulo="Reprogramar servicio"
      descripcion={`Acta ${servicio.codigoActa}. Cambia la fecha de los días que se mueven; los demás quedan igual.`}
      datos={
        servicio.fechaLimite ? (
          <p className="text-sm">
            Fecha límite <strong className="cifras">{formatearFecha(servicio.fechaLimite)}</strong>
          </p>
        ) : null
      }
      onCerrar={onCerrar}
      bloqueado={enviando}
    >
      {consulta.isLoading ? (
        <Skeleton className="h-64 w-full" />
      ) : consulta.isError ? (
        <div role="alert" className="flex flex-wrap items-center gap-3 text-sm text-error">
          {mensajeDeError(consulta.error)}
          <Button type="button" variant="outline" onClick={() => void consulta.refetch()}>
            Reintentar
          </Button>
        </div>
      ) : movibles.length === 0 ? (
        <p className="text-sm">
          Este servicio no tiene días por empezar. Un día que ya empezó no se reprograma.
        </p>
      ) : (
        <Formulario
          servicio={servicio}
          dias={movibles}
          enCurso={enCurso}
          diaId={diaId}
          enviando={enviando}
          onEnviando={setEnviando}
          onCerrar={onCerrar}
        />
      )}
    </PantallaFormulario>
  );
}

function Formulario({
  servicio,
  dias,
  enCurso,
  diaId,
  enviando,
  onEnviando,
  onCerrar,
}: {
  servicio: ServicioRef;
  dias: DiaServicio[];
  enCurso: DiaServicio[];
  diaId: number | undefined;
  enviando: boolean;
  onEnviando: (enviando: boolean) => void;
  onCerrar: () => void;
}) {
  const queryClient = useQueryClient();
  const motivos = useCatalogoItems('MOTIVO_REPROGRAMACION');
  const form = useForm<Valores>({
    resolver: zodResolver(esquema),
    defaultValues: {
      dias: dias.map(valoresDe),
      motivoId: '',
      accionTomada: '',
      comentario: '',
    },
  });
  const [error, setError] = useState<ErrorAccion | null>(null);
  const [errorDias, setErrorDias] = useState<string | null>(null);
  const errorDiasId = useId();
  const valores = form.watch('dias');
  const motivoId = form.watch('motivoId');
  const motivoElegido = motivos.data?.find((motivo) => String(motivo.id) === motivoId);
  const cambiados = dias.filter((dia, i) => cambia(dia, valores[i]));

  // Abierta desde un día: el foco va a su fecha.
  const { setFocus } = form;
  const indiceInicial = dias.findIndex((dia) => dia.id === diaId);
  useEffect(() => {
    if (indiceInicial >= 0) setFocus(`dias.${indiceInicial}.fecha`);
  }, [setFocus, indiceInicial]);

  const numero = new Map(dias.map((dia) => [dia.id, dia.numero]));
  const fechas = valores.map((v) => v.fecha).filter(Boolean);
  const repetidas = new Set(fechas.filter((fecha, i) => fechas.indexOf(fecha) !== i));
  const { errores: erroresPlan, advertencias } = validarCambioDeDias({
    fechas: cambiados.map((dia) => valores[dias.indexOf(dia)]!.fecha).filter(Boolean),
    fechaAsignacion: servicio.fechaAsignacion ? soloDia(servicio.fechaAsignacion) : '0000-00-00',
    fechaLimite: servicio.fechaLimite ? soloDia(servicio.fechaLimite) : null,
    ocupadas: [
      ...enCurso.map((dia) => soloDia(dia.fecha)),
      ...dias.filter((dia) => !cambiados.includes(dia)).map((dia) => soloDia(dia.fecha)),
    ],
  });

  function correrTodos(cantidad: number) {
    dias.forEach((dia, i) => {
      form.setValue(`dias.${i}.fecha`, sumarDias(soloDia(dia.fecha), cantidad), {
        shouldDirty: true,
        shouldValidate: form.formState.isSubmitted,
      });
    });
    setErrorDias(null);
  }

  async function enviar(datos: Valores) {
    setError(null);
    if (cambiados.length === 0) {
      setErrorDias('Cambia la fecha o el horario de al menos un día.');
      setFocus('dias.0.fecha');
      return;
    }
    if (erroresPlan.length > 0) {
      setErrorDias(`${erroresPlan.join('. ')}.`);
      return;
    }
    setErrorDias(null);
    onEnviando(true);
    try {
      const respuesta = await reprogramarServicio(servicio.id, {
        dias: cambiados.map((dia) => {
          const nuevo = datos.dias[dias.indexOf(dia)]!;
          return {
            diaId: dia.id,
            fecha: nuevo.fecha,
            ...(cambiaHorario(dia, nuevo) && {
              horaInicio: nuevo.horaInicio,
              horaFin: nuevo.horaFin,
            }),
          };
        }),
        motivoId: Number(datos.motivoId),
        accionTomada: datos.accionTomada,
        comentario: datos.comentario || undefined,
      });
      toast.success(
        cambiados.length === 1
          ? 'Servicio reprogramado: se movió 1 día'
          : `Servicio reprogramado: se movieron ${cambiados.length} días`,
      );
      // REQ-057: pasar la fecha límite se permite, con advertencia (queda en el historial).
      for (const aviso of respuesta?.advertencias ?? []) toast.warning(aviso);
      await refrescar(queryClient, servicio.id);
      onCerrar();
    } catch (causa) {
      setError(errorDeAccion(causa));
    } finally {
      onEnviando(false);
    }
  }

  const minimo = [servicio.fechaAsignacion ? soloDia(servicio.fechaAsignacion) : '', hoyISO()]
    .sort()
    .at(-1);

  return (
    <Form {...form}>
      <form
        onSubmit={(evento) => void form.handleSubmit(enviar)(evento)}
        noValidate
        className={FORMULARIO_PANTALLA}
      >
        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
          <SeccionFormulario
            titulo={dias.length === 1 ? 'Día por trabajar' : `${dias.length} días por trabajar`}
            descripcion="El personal, la cuadrilla y el vehículo de cada día pasan a la nueva fecha. Quien ya esté ocupado se omite con un aviso."
          >
            {dias.length > 1 ? <CorrerTodos onCorrer={correrTodos} disabled={enviando} /> : null}
            <ol
              aria-label="Días que se pueden mover"
              aria-describedby={errorDias ? errorDiasId : undefined}
              className="flex flex-col"
            >
              {dias.map((dia, i) => (
                <FilaDia
                  key={dia.id}
                  indice={i}
                  dia={dia}
                  numero={numero.get(dia.id) ?? i + 1}
                  minimo={minimo}
                  seMueve={cambiados.includes(dia)}
                  repetida={repetidas.has(valores[i]?.fecha ?? '')}
                  disabled={enviando}
                />
              ))}
            </ol>
            {enCurso.length > 0 ? (
              <p className="text-sm text-muted-foreground">
                {enCurso.map((dia) => formatearFecha(dia.fecha)).join(', ')}: en curso, no se puede
                reprogramar.
              </p>
            ) : null}
            {advertencias.length > 0 && !errorDias ? (
              <p
                role="status"
                className="flex items-start gap-2 rounded-md bg-advertencia-fondo px-3 py-2 text-sm text-advertencia"
              >
                <CircleAlertIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                {advertencias.join('. ')}. Se permite y queda en el historial.
              </p>
            ) : null}
            {errorDias ? (
              <p
                id={errorDiasId}
                role="alert"
                className="rounded-md bg-error-fondo px-3 py-2 text-sm text-error"
              >
                {errorDias}
              </p>
            ) : null}
          </SeccionFormulario>

          <SeccionFormulario
            titulo="Motivo y acuerdo"
            descripcion="Cuenta como una sola reprogramación, aunque se muevan varios días."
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
            <PlanDelMotivo motivo={motivoElegido} />
            <CampoAccionTomada disabled={enviando} />
            <CampoComentario disabled={enviando} />
          </SeccionFormulario>
        </div>
        <ErrorRaiz error={error} servicioId={servicio.id} />
        <BarraAcciones
          enviando={enviando}
          textoConfirmar="Reprogramar"
          resumen={
            <span aria-live="polite">
              {cambiados.length === 0 ? (
                'Aún no cambia ningún día'
              ) : (
                <>
                  <strong>
                    {cambiados.length} de {dias.length}
                  </strong>{' '}
                  {dias.length === 1 ? 'día se mueve' : 'días se mueven'}
                  {cambiados.length === dias.length ? ', junto con el rango tentativo' : null}
                </>
              )}
            </span>
          }
        />
      </form>
    </Form>
  );
}

/** Mueve todos los días la misma cantidad; luego cada fecha se puede ajustar. */
function CorrerTodos({
  onCorrer,
  disabled,
}: {
  onCorrer: (dias: number) => void;
  disabled: boolean;
}) {
  const id = useId();
  const [cantidad, setCantidad] = useState('1');
  const numero = Number(cantidad);
  const valido = cantidad.trim() !== '' && Number.isInteger(numero) && Math.abs(numero) <= 365;
  const aplicar = () => (valido ? onCorrer(numero) : undefined);
  return (
    <div className="flex flex-wrap items-end gap-2.5 rounded-md bg-accent px-3 py-2.5">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={id}>Mover todos los días</Label>
        <div className="flex items-center gap-2">
          <Input
            id={id}
            type="number"
            inputMode="numeric"
            step={1}
            min={-365}
            max={365}
            value={cantidad}
            disabled={disabled}
            aria-describedby={`${id}-ayuda`}
            className="w-20 bg-background"
            onChange={(evento) => setCantidad(evento.target.value)}
            onKeyDown={(evento) => {
              // Enter aplica el cambio; no envía el formulario.
              if (evento.key !== 'Enter') return;
              evento.preventDefault();
              aplicar();
            }}
          />
          <span className="text-sm">días</span>
          <Button type="button" variant="outline" disabled={disabled || !valido} onClick={aplicar}>
            Aplicar a todos
          </Button>
        </div>
      </div>
      <p id={`${id}-ayuda`} className="pb-2 text-sm text-muted-foreground">
        Desde su fecha actual. Con un número negativo se adelantan.
      </p>
    </div>
  );
}

function FilaDia({
  indice,
  dia,
  numero,
  minimo,
  seMueve,
  repetida,
  disabled,
}: {
  indice: number;
  dia: DiaServicio;
  numero: number;
  minimo: string | undefined;
  seMueve: boolean;
  repetida: boolean;
  disabled: boolean;
}) {
  const actual = soloDia(dia.fecha);
  const { conHorario } = valoresDe(dia);
  const nombre = nombreDia(actual);
  return (
    <li className="@container border-t py-3.5 first:border-t-0 first:pt-0 last:pb-0">
      <div className="grid items-start gap-x-4 gap-y-3 @xl:grid-cols-[minmax(0,1fr)_auto]">
        <div className="min-w-0 @xl:pt-6">
          <p className="text-sm font-semibold first-letter:uppercase">{nombre}</p>
          <p className="cifras text-sm text-muted-foreground">
            Día {numero} · {textoHorarioDia(dia)}
          </p>
          <p
            className={cn(
              'text-sm',
              seMueve ? 'font-medium text-primary' : 'text-muted-foreground',
            )}
          >
            {seMueve ? 'Se mueve' : 'Queda igual'}
          </p>
        </div>
        <div
          role="group"
          aria-label={`Nueva fecha del día ${numero} (${nombre})`}
          className="grid grid-cols-2 items-start gap-3 @md:flex"
        >
          <FormField
            name={`dias.${indice}.fecha`}
            render={({ field }) => (
              <FormItem className="col-span-2">
                <FormLabel>Nueva fecha</FormLabel>
                <FormControl>
                  <Input
                    type="date"
                    min={minimo}
                    required
                    disabled={disabled}
                    className="w-full @md:w-40"
                    {...field}
                  />
                </FormControl>
                {repetida ? (
                  <p className="text-sm text-error">Otro día tiene esta fecha</p>
                ) : (
                  <FormMessage />
                )}
              </FormItem>
            )}
          />
          {conHorario ? (
            <>
              <FormField
                name={`dias.${indice}.horaInicio`}
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Inicio</FormLabel>
                    <FormControl>
                      <Input
                        type="time"
                        required
                        disabled={disabled}
                        className="w-full @md:w-32"
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                name={`dias.${indice}.horaFin`}
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Fin</FormLabel>
                    <FormControl>
                      <Input
                        type="time"
                        required
                        disabled={disabled}
                        className="w-full @md:w-32"
                        {...field}
                      />
                    </FormControl>
                  </FormItem>
                )}
              />
            </>
          ) : null}
        </div>
      </div>
    </li>
  );
}
