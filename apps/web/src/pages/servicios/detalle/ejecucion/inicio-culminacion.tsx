import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import {
  CircleAlertIcon,
  CircleCheckIcon,
  FlagIcon,
  PlayIcon,
  TimerIcon,
  TriangleAlertIcon,
} from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { Datos, Seccion } from '@/components/seccion';
import { EstadoBadge } from '@/components/estado-badge';
import {
  BarraAcciones,
  FORMULARIO_PANTALLA,
  PantallaFormulario,
  SeccionFormulario,
} from '@/components/pantalla-formulario';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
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
import { Textarea } from '@/components/ui/textarea';
import { mensajeDeError } from '@/lib/api';
import { esPendiente, esVigente, useDiasServicio } from '@/lib/dias';
import {
  culminarServicio,
  esErrorR1,
  estadoPlazo,
  iniciarServicio,
  refrescarServicio,
  useEvidenciasPendientes,
  useHorasValorizacion,
  useVehiculoDelServicio,
  type CamposEjecucion,
} from '@/lib/ejecucion';
import { formatearFecha, formatearFechaHora } from '@/lib/formato';
import { textoCambioValorizacion } from '@/lib/registro-diario';
import { cn } from '@/lib/utils';
import type { ServicioDetalle } from '../../servicio-comun';
import { ErrorRaiz, PieDialogo } from './comun';

export type ServicioConEjecucion = ServicioDetalle & CamposEjecucion;

/** Estados desde los que se registra inicio o culminación (coincide con la API). */
const ESTADOS_EJECUTABLES = ['PROGRAMADO', 'REPROGRAMADO'];

/** Margen para relojes desfasados (la API admite 5 min). */
const TOLERANCIA_FUTURO_MS = 5 * 60 * 1000;

/** Fecha y hora local para `<input type="datetime-local">` (`AAAA-MM-DDTHH:mm`). */
function aFechaHoraLocal(fecha: Date): string {
  const dos = (n: number) => String(n).padStart(2, '0');
  return `${fecha.getFullYear()}-${dos(fecha.getMonth() + 1)}-${dos(fecha.getDate())}T${dos(
    fecha.getHours(),
  )}:${dos(fecha.getMinutes())}`;
}

/** Por qué no se puede registrar inicio o culminación, o `null` si se puede. */
function motivoNoEjecutable(servicio: ServicioConEjecucion): string | null {
  if (servicio.anuladoEn) return 'El servicio está anulado.';
  if (servicio.estado === 'EJECUTADO') return null;
  if (!ESTADOS_EJECUTABLES.includes(servicio.estado)) {
    return 'El inicio y la culminación se registran cuando el servicio está programado o reprogramado.';
  }
  if (servicio.cuadrillaId === null && !servicio.cuadrillaArmada) {
    return 'Asigna una cuadrilla antes de registrar el inicio o la culminación.';
  }
  return null;
}

/** Quién culminó: la entrada de culminación más reciente del historial. */
function culminadoPor(servicio: ServicioConEjecucion): string | null {
  const entrada = servicio.historial.find((h) => h.tipo === 'CULMINACION');
  return entrada?.usuario?.nombre ?? null;
}

function Dato({ etiqueta, children }: { etiqueta: string; children: ReactNode }) {
  const vacio = children === null || children === undefined || children === '';
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{etiqueta}</dt>
      <dd className="mt-0.5 text-sm break-words">
        {vacio ? <span className="text-muted-foreground">—</span> : children}
      </dd>
    </div>
  );
}

// ───────────── Plazo de valorización ─────────────

/** Reloj de las 12 h para valorizar (regla R3). Se actualiza cada 30 s mientras corre. */
export function PlazoValorizacion({ servicio }: { servicio: CamposEjecucion }) {
  const horas = useHorasValorizacion();
  const [ahora, setAhora] = useState(() => new Date());
  const estado = estadoPlazo(servicio, horas.data, ahora);
  const corriendo = estado.tipo === 'pendiente';

  useEffect(() => {
    if (!corriendo) return;
    const reloj = setInterval(() => setAhora(new Date()), 30_000);
    return () => clearInterval(reloj);
  }, [corriendo]);

  if (estado.tipo === 'sin-culminar') return null;
  const plazo = `${horas.data ?? 12} h desde la culminación`;

  const presentacion = {
    pendiente: {
      icono: TimerIcon,
      clases: 'bg-advertencia-fondo text-advertencia',
      titulo: estado.tipo === 'pendiente' ? estado.texto : '',
      detalle:
        estado.tipo === 'pendiente'
          ? `${estado.restante} para cerrar la valorización final (${plazo}).`
          : '',
    },
    vencido: {
      icono: TriangleAlertIcon,
      clases: 'bg-error-fondo text-error',
      titulo: 'Fuera de plazo',
      detalle: `El plazo venció el ${formatearFechaHora(estado.vence)} y aún no se valoriza.`,
    },
    'a-tiempo': {
      icono: CircleCheckIcon,
      clases: 'bg-exito-fondo text-exito',
      titulo: 'Valorizado a tiempo',
      detalle: `Valorizado el ${formatearFechaHora(servicio.valorizadoEn)}, dentro del plazo.`,
    },
    'valorizado-fuera': {
      icono: CircleAlertIcon,
      clases: 'bg-error-fondo text-error',
      titulo: 'Valorizado fuera de plazo',
      detalle: `Valorizado el ${formatearFechaHora(servicio.valorizadoEn)}; el plazo venció el ${formatearFechaHora(estado.vence)}`,
    },
  }[estado.tipo];
  const Icono = presentacion.icono;

  return (
    <div
      role="status"
      aria-label="Plazo de valorización"
      className={cn('flex items-start gap-2 rounded-md px-3 py-2 text-sm', presentacion.clases)}
    >
      <Icono aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <div>
        <p className="font-medium">
          <span className="sr-only">Plazo de valorización: </span>
          {presentacion.titulo}
        </p>
        <p className="text-foreground/80">{presentacion.detalle}</p>
      </div>
    </div>
  );
}

// ───────────── Inicio o culminación ─────────────

type Modo = 'inicio' | 'culminacion';

/** Horas con hasta 2 decimales, mayores que cero y hasta 24 (sin pasar por float). */
const HORAS = /^(\d{1,2})(\.\d{1,2})?$/;
function horasValidas(texto: string): boolean {
  if (!HORAS.test(texto) || !/[1-9]/.test(texto)) return false;
  const [entero = '0', fraccion = ''] = texto.split('.');
  return Number(entero) < 24 || (Number(entero) === 24 && /^0*$/.test(fraccion));
}

/**
 * `conDia`: se cierra un día del plan (REQ-058) y se piden lo realizado (obligatorio) y las
 * horas ejecutadas (opcional: si faltan, la API toma las que hay entre inicio y cierre).
 */
function crearEsquema(
  modo: Modo,
  inicioReal: string | null,
  conDia: boolean,
  /** REQ-083: último odómetro del vehículo; la lectura nueva no puede ser menor. */
  odometroAnterior: number | null,
  /** REQ-125: faltan fotos obligatorias; culminar así exige decir por qué. */
  sinFotos: boolean,
) {
  return z
    .object({
      odometroKm: z.string().trim(),
      fechaHora: z.string().min(1, 'Indica la fecha y hora'),
      comentario: z.string().trim().max(1000, 'Máximo 1000 caracteres'),
      realizado: z.string().trim().max(2000, 'Máximo 2000 caracteres'),
      horasEjecutadas: z.string().trim(),
      motivoSinFotos: z.string().trim().max(300, 'Máximo 300 caracteres'),
    })
    .superRefine((valores, ctx) => {
      if (modo === 'culminacion' && valores.odometroKm !== '') {
        const km = Number(valores.odometroKm);
        if (!/^\d{1,7}$/.test(valores.odometroKm)) {
          ctx.addIssue({
            code: 'custom',
            message: 'Indica los kilómetros en números enteros, sin puntos ni comas',
            path: ['odometroKm'],
          });
        } else if (odometroAnterior !== null && km < odometroAnterior) {
          ctx.addIssue({
            code: 'custom',
            message: `No puede ser menor que el anterior (${odometroAnterior.toLocaleString('es-PE')} km)`,
            path: ['odometroKm'],
          });
        }
      }
      if (modo === 'culminacion' && sinFotos && valores.motivoSinFotos.length < 3) {
        ctx.addIssue({
          code: 'custom',
          message: 'Indica por qué se culmina sin esas fotos',
          path: ['motivoSinFotos'],
        });
      }
      if (modo === 'culminacion' && conDia) {
        if (valores.realizado.length < 3) {
          ctx.addIssue({
            code: 'custom',
            message: 'Describe lo realizado en el día (al menos 3 caracteres)',
            path: ['realizado'],
          });
        }
        if (valores.horasEjecutadas && !horasValidas(valores.horasEjecutadas)) {
          ctx.addIssue({
            code: 'custom',
            message: 'Indica horas mayores que cero y hasta 24 (hasta 2 decimales, con punto)',
            path: ['horasEjecutadas'],
          });
        }
      }
      const fecha = new Date(valores.fechaHora);
      if (Number.isNaN(fecha.getTime())) {
        ctx.addIssue({ code: 'custom', message: 'Fecha y hora no válida', path: ['fechaHora'] });
        return;
      }
      if (fecha.getTime() > Date.now() + TOLERANCIA_FUTURO_MS) {
        ctx.addIssue({
          code: 'custom',
          message: 'La fecha y hora no puede ser futura',
          path: ['fechaHora'],
        });
      }
      if (modo === 'culminacion' && inicioReal && fecha < new Date(inicioReal)) {
        ctx.addIssue({
          code: 'custom',
          message: `No puede ser anterior al inicio (${formatearFechaHora(inicioReal)})`,
          path: ['fechaHora'],
        });
      }
    });
}
type ValoresRegistro = z.infer<ReturnType<typeof crearEsquema>>;

/**
 * El inicio pide solo la fecha y hora: es una ventana. La culminación (o el cierre del día) lleva
 * lo realizado, las horas, el odómetro y las fotos que faltan: es una pantalla (REQ-163).
 */
export function DialogoRegistro({
  modo,
  servicio,
  dia,
  onCerrar,
}: {
  modo: Modo;
  servicio: ServicioConEjecucion;
  /** Día que se inicia o se cierra (REQ-057), si el servicio tiene días. */
  dia: { numero: number; total: number; inicioReal: string | null } | null;
  onCerrar: () => void;
}) {
  const queryClient = useQueryClient();
  const [error, setError] = useState<{ mensaje: string; r1: boolean } | null>(null);
  const inicioReal = dia ? dia.inicioReal : (servicio.inicioReal ?? null);
  // Con varios días, culminar cierra el día; el servicio se culmina al cerrar el último.
  const cierraDia = dia !== null && dia.total > 1;
  const culminar = modo === 'culminacion';
  // REQ-058: al cerrar un día se registra lo realizado y las horas ejecutadas.
  const registraDia = culminar && dia !== null;
  // REQ-083: si la cuadrilla tiene vehículo, se puede registrar su odómetro al cerrar.
  const vehiculo = useVehiculoDelServicio(servicio.id, culminar).data ?? null;
  // REQ-125: sin las fotos obligatorias se puede culminar, pero diciendo por qué.
  const faltan = useEvidenciasPendientes(servicio.id, culminar).data ?? [];
  const form = useForm<ValoresRegistro>({
    resolver: zodResolver(
      crearEsquema(modo, inicioReal, registraDia, vehiculo?.odometroKm ?? null, faltan.length > 0),
    ),
    defaultValues: {
      odometroKm: '',
      fechaHora: aFechaHoraLocal(new Date()),
      comentario: '',
      realizado: '',
      horasEjecutadas: '',
      motivoSinFotos: '',
    },
  });
  const enviando = form.formState.isSubmitting;

  async function enviar(valores: ValoresRegistro) {
    setError(null);
    const fechaHora = new Date(valores.fechaHora).toISOString();
    try {
      if (culminar) {
        const resultado = await culminarServicio(
          servicio.id,
          fechaHora,
          valores.comentario,
          registraDia
            ? { realizado: valores.realizado, horasEjecutadas: valores.horasEjecutadas }
            : undefined,
          vehiculo && valores.odometroKm !== '' ? Number(valores.odometroKm) : undefined,
          faltan.length > 0 ? valores.motivoSinFotos : undefined,
        );
        if (vehiculo && valores.odometroKm !== '') {
          await queryClient.invalidateQueries({ queryKey: ['vehiculos'] });
          await queryClient.invalidateQueries({ queryKey: ['servicio', servicio.id, 'vehiculo'] });
        }
        toast.success(
          resultado.plazoValorizacion
            ? 'Culminación registrada. Corre el plazo de valorización.'
            : `Día cerrado. Quedan ${resultado.diasPorTrabajar ?? 0} día(s) por trabajar.`,
          { description: textoCambioValorizacion(resultado.valorizacion) ?? undefined },
        );
      } else {
        await iniciarServicio(servicio.id, fechaHora);
        toast.success('Inicio registrado');
      }
      await refrescarServicio(queryClient, servicio.id);
      onCerrar();
    } catch (causa) {
      setError({ mensaje: mensajeDeError(causa), r1: esErrorR1(causa) });
      // Si el rechazo fue por fotos que faltan, con esto aparece dónde escribir el motivo.
      if (culminar) {
        await queryClient.invalidateQueries({ queryKey: ['servicio', servicio.id, 'evidencias'] });
      }
    }
  }

  const titulo = tituloRegistro(culminar, dia);
  const campoFechaHora = (
    <FormField
      control={form.control}
      name="fechaHora"
      render={({ field }) => (
        <FormItem>
          <FormLabel>
            {culminar ? 'Fecha y hora de culminación' : 'Fecha y hora de inicio'}
          </FormLabel>
          <FormControl>
            <Input
              type="datetime-local"
              required
              max={aFechaHoraLocal(new Date())}
              min={culminar && inicioReal ? aFechaHoraLocal(new Date(inicioReal)) : undefined}
              disabled={enviando}
              {...field}
            />
          </FormControl>
          <FormDescription>Por defecto, ahora. No puede ser futura.</FormDescription>
          <FormMessage />
        </FormItem>
      )}
    />
  );
  const aviso = error ? (
    <ErrorRaiz enPantalla={culminar}>
      <p>{error.mensaje}</p>
      {error.r1 ? (
        <p className="mt-1">
          <Link
            to="/servicios/$servicioId/prevalorizacion"
            params={{ servicioId: String(servicio.id) }}
            className="font-medium underline underline-offset-2"
          >
            Ir a la prevalorización
          </Link>
        </p>
      ) : null}
    </ErrorRaiz>
  ) : null;

  if (!culminar) {
    return (
      <Dialog open onOpenChange={(abierto) => (abierto || enviando ? undefined : onCerrar())}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{titulo}</DialogTitle>
            <DialogDescription>
              Acta {servicio.codigoActa}. Registra cuándo empezó la ejecución en campo.
            </DialogDescription>
          </DialogHeader>
          <Form {...form}>
            <form
              onSubmit={(evento) => void form.handleSubmit(enviar)(evento)}
              noValidate
              className="flex flex-col gap-4"
            >
              {campoFechaHora}
              {aviso}
              <PieDialogo
                enviando={enviando}
                onCerrar={onCerrar}
                textoConfirmar="Registrar inicio"
              />
            </form>
          </Form>
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <PantallaFormulario
      titulo={titulo}
      descripcion={
        dia && dia.numero < dia.total
          ? 'Se cierra el día; el servicio sigue en ejecución hasta cerrar el último día.'
          : 'El servicio pasa a «Ejecutado» y empieza el plazo para cerrar la valorización final.'
      }
      datos={
        <p className="text-sm">
          Acta <strong className="cifras break-all">{servicio.codigoActa}</strong>
        </p>
      }
      onCerrar={onCerrar}
      bloqueado={enviando}
    >
      <Form {...form}>
        <form
          onSubmit={(evento) => void form.handleSubmit(enviar)(evento)}
          noValidate
          className={FORMULARIO_PANTALLA}
        >
          <div className="grid w-full max-w-6xl gap-5 xl:grid-cols-2">
            <SeccionFormulario titulo={registraDia ? 'Cierre del día' : 'Culminación'}>
              {campoFechaHora}
              {registraDia ? (
                <FormField
                  control={form.control}
                  name="horasEjecutadas"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Horas ejecutadas</FormLabel>
                      <FormControl>
                        <Input
                          inputMode="decimal"
                          autoComplete="off"
                          className="cifras w-28"
                          disabled={enviando}
                          {...field}
                        />
                      </FormControl>
                      <FormDescription>
                        Opcional. Si la dejas vacía, se toman las horas entre el inicio y el cierre.
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              ) : null}
              {vehiculo ? (
                <FormField
                  control={form.control}
                  name="odometroKm"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Odómetro del vehículo {vehiculo.placa} (km)</FormLabel>
                      <FormControl>
                        <Input
                          inputMode="numeric"
                          autoComplete="off"
                          className="cifras w-36"
                          disabled={enviando}
                          {...field}
                        />
                      </FormControl>
                      <FormDescription>
                        Opcional. Última lectura:{' '}
                        <span className="cifras">
                          {vehiculo.odometroKm.toLocaleString('es-PE')} km
                        </span>
                        .
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              ) : null}
            </SeccionFormulario>
            <SeccionFormulario titulo={registraDia ? 'Trabajo del día' : 'Observaciones'}>
              {registraDia ? (
                <FormField
                  control={form.control}
                  name="realizado"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Lo realizado en el día</FormLabel>
                      <FormControl>
                        <Textarea
                          className="min-h-36"
                          maxLength={2000}
                          required
                          disabled={enviando}
                          {...field}
                        />
                      </FormControl>
                      <FormDescription>
                        Queda en el registro diario. Lo gastado se carga en cada día.
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              ) : null}
              <FormField
                control={form.control}
                name="comentario"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Comentario</FormLabel>
                    <FormControl>
                      <Textarea
                        className="min-h-20"
                        maxLength={1000}
                        disabled={enviando}
                        {...field}
                      />
                    </FormControl>
                    <FormDescription>Opcional. Queda en el historial.</FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </SeccionFormulario>
            {faltan.length > 0 ? (
              <SeccionFormulario titulo="Fotos que faltan" className="xl:col-span-2">
                <div className="grid items-start gap-x-15 gap-y-4 xl:grid-cols-2">
                  <div className="text-sm">
                    <p className="flex items-start gap-2 rounded-md bg-advertencia-fondo px-3 py-2 font-medium text-advertencia">
                      <TriangleAlertIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                      {faltan.length === 1
                        ? 'Falta 1 evidencia obligatoria'
                        : `Faltan ${faltan.length} evidencias obligatorias`}
                    </p>
                    <details open className="mt-2">
                      <summary className="cursor-pointer text-muted-foreground">Ver cuáles</summary>
                      <ul className="mt-1 max-h-40 list-disc overflow-y-auto pl-5">
                        {faltan.map(({ descripcion, falta }) => (
                          <li key={descripcion}>
                            {descripcion}: {falta}
                          </li>
                        ))}
                      </ul>
                    </details>
                  </div>
                  <FormField
                    control={form.control}
                    name="motivoSinFotos"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Motivo para culminar sin esas fotos</FormLabel>
                        <FormControl>
                          <Textarea maxLength={300} required disabled={enviando} {...field} />
                        </FormControl>
                        <FormDescription>
                          Queda en el historial. La cuadrilla todavía puede enviarlas desde la app.
                        </FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
              </SeccionFormulario>
            ) : null}
          </div>

          {aviso}
          <BarraAcciones
            enviando={enviando}
            textoConfirmar={
              cierraDia
                ? dia.numero < dia.total
                  ? 'Cerrar día'
                  : 'Cerrar último día'
                : 'Registrar culminación'
            }
          />
        </form>
      </Form>
    </PantallaFormulario>
  );
}

/** «Registrar inicio del día 2 de 4», «Cerrar día 2 de 4» o los textos de un solo día. */
function tituloRegistro(culminar: boolean, dia: { numero: number; total: number } | null) {
  if (!dia || dia.total <= 1) return culminar ? 'Registrar culminación' : 'Registrar inicio';
  const cual = `${dia.numero} de ${dia.total}`;
  if (!culminar) return `Registrar inicio del día ${cual}`;
  return dia.numero < dia.total ? `Cerrar día ${cual}` : `Cerrar último día (${cual})`;
}

// ───────────── Bloque ─────────────

export function InicioCulminacion({
  servicio,
  operar,
}: {
  servicio: ServicioConEjecucion;
  operar: boolean;
}) {
  const [dialogo, setDialogo] = useState<Modo | null>(null);
  const motivo = motivoNoEjecutable(servicio);
  const ejecutable = motivo === null && servicio.estado !== 'EJECUTADO';
  const responsable = culminadoPor(servicio);
  // REQ-057: se inicia y se cierra día por día; sin días (datos anteriores), el servicio entero.
  const dias = useDiasServicio(servicio.id).data;
  const conDias = (dias ?? []).filter(esVigente);
  const pendientes = conDias.filter(esPendiente);
  const enCurso = pendientes.find((d) => d.estado === 'EN_CURSO') ?? null;
  const diaActual = enCurso ?? pendientes[0] ?? null;
  const puedeIniciar =
    conDias.length > 0 ? !enCurso && pendientes.length > 0 : !servicio.inicioReal;
  const datosDia = diaActual
    ? { numero: diaActual.numero, total: conDias.length, inicioReal: diaActual.inicioReal }
    : null;
  const cierraDia = pendientes.length > 1;
  // REQ-058: con días, se inicia y se cierra cada día en el registro diario.
  const porDias = conDias.length > 0;

  const acciones =
    operar && ejecutable && !porDias ? (
      <>
        {puedeIniciar ? (
          <Button size="sm" variant="sobre-azul" onClick={() => setDialogo('inicio')}>
            <PlayIcon aria-hidden="true" />
            Registrar inicio
          </Button>
        ) : null}
        <Button size="sm" variant="principal" onClick={() => setDialogo('culminacion')}>
          <FlagIcon aria-hidden="true" />
          {cierraDia && diaActual ? `Cerrar día ${diaActual.numero}` : 'Registrar culminación'}
        </Button>
      </>
    ) : null;

  return (
    <Seccion
      titulo="Inicio y culminación"
      descripcion="Al culminar, el servicio pasa a «Ejecutado» y corre el plazo para cerrar la valorización final."
      acciones={acciones}
    >
      <Datos>
        <Dato etiqueta="Estado">
          <EstadoBadge estado={servicio.estado} />
        </Dato>
        <Dato etiqueta="Cuadrilla">
          {servicio.cuadrilla
            ? `${servicio.cuadrilla.codigo}${servicio.cuadrilla.nombre ? ` · ${servicio.cuadrilla.nombre}` : ''}`
            : servicio.cuadrillaArmada
              ? 'Cuadrilla armada'
              : null}
        </Dato>
        <Dato etiqueta="Fecha programada">
          {servicio.fechaProgramada ? (
            <span className="cifras">{formatearFecha(servicio.fechaProgramada)}</span>
          ) : null}
        </Dato>
        <Dato etiqueta="Inicio real">
          {servicio.inicioReal ? (
            <span className="cifras">{formatearFechaHora(servicio.inicioReal)}</span>
          ) : null}
        </Dato>
        <Dato etiqueta="Culminación">
          {servicio.culminadoEn ? (
            <span className="cifras">{formatearFechaHora(servicio.culminadoEn)}</span>
          ) : null}
        </Dato>
        <Dato etiqueta="Culminado por">{servicio.culminadoEn ? responsable : null}</Dato>
      </Datos>

      {servicio.culminadoEn ? <PlazoValorizacion servicio={servicio} /> : null}

      {operar && ejecutable && porDias ? (
        <p className="text-sm text-muted-foreground">
          Cada día se inicia y se cierra en el registro diario, con lo realizado y lo gastado. El
          servicio se culmina al cerrar el último día.
        </p>
      ) : null}

      {operar && motivo && servicio.estado !== 'EJECUTADO' ? (
        <p className="text-sm text-muted-foreground">{motivo}</p>
      ) : null}

      {dialogo ? (
        <DialogoRegistro
          key={dialogo}
          modo={dialogo}
          servicio={servicio}
          dia={datosDia}
          onCerrar={() => setDialogo(null)}
        />
      ) : null}
    </Seccion>
  );
}
