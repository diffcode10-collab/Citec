import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { BanIcon, CheckIcon, PlusIcon, ReceiptTextIcon, XIcon } from 'lucide-react';
import { useId, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { Seccion } from '@/components/seccion';
import { MotivoDialog } from '@/components/motivo-dialog';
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { mensajeDeError } from '@/lib/api';
import { useCatalogoItems } from '@/lib/datos';
import {
  anularAdicional,
  autorizarAdicional,
  crearAdicional,
  descartarReporteCampo,
  esDecimalPositivo,
  formatearCantidad,
  formatearMonto,
  rechazarAdicional,
  refrescarServicio,
  useAdicionales,
  useArchivosServicio,
  usePartidasActivas,
  useReportesCampo,
  type Adicional,
  type ReporteCampo,
} from '@/lib/ejecucion';
import { formatearFechaHora } from '@/lib/formato';
import { cn } from '@/lib/utils';
import {
  ADJUNTO_VACIO,
  archivosDisponibles,
  BotonDescargar,
  CamposAdjunto,
  Casilla,
  ErrorRaiz,
  esquemaAdjunto,
  PieDialogo,
  useResolverAdjunto,
  validarAdjunto,
} from './comun';

/** Valor del selector cuando el adicional no tiene partida (monto manual). */
const SIN_PARTIDA = 'sin-partida';

const MENSAJE_R2 = 'Regla R2: adjunta el archivo de sustento del adicional.';

// ───────────── Estado ─────────────

type EstadoVisible = 'PENDIENTE' | 'AUTORIZADO' | 'RECHAZADO' | 'ANULADO';

const PRESENTACION: Record<EstadoVisible, { etiqueta: string; clases: string }> = {
  PENDIENTE: { etiqueta: 'Pendiente', clases: 'bg-advertencia-fondo text-advertencia' },
  AUTORIZADO: { etiqueta: 'Autorizado', clases: 'bg-exito-fondo text-exito' },
  RECHAZADO: { etiqueta: 'Rechazado', clases: 'bg-error-fondo text-error' },
  ANULADO: { etiqueta: 'Anulado', clases: 'bg-muted text-muted-foreground' },
};

function estadoVisible(adicional: Adicional): EstadoVisible {
  return adicional.anuladoEn ? 'ANULADO' : adicional.estado;
}

function EstadoAdicionalBadge({ adicional }: { adicional: Adicional }) {
  const { etiqueta, clases } = PRESENTACION[estadoVisible(adicional)];
  return (
    <span
      className={cn(
        'inline-flex w-fit items-center rounded-sm px-2 py-1 text-xs leading-none font-semibold whitespace-nowrap',
        clases,
      )}
    >
      {etiqueta}
    </span>
  );
}

// ───────────── Nuevo adicional ─────────────

const esquemaNuevo = z
  .object({
    partidaId: z.string(),
    descripcion: z
      .string()
      .trim()
      .min(1, 'Indica la descripción')
      .max(400, 'Máximo 400 caracteres'),
    cantidad: z
      .string()
      .trim()
      .refine(esDecimalPositivo, 'La cantidad debe ser mayor que cero (hasta 4 decimales)'),
    montoUsd: z.string().trim(),
    motivoId: z.string().min(1, 'Elige el motivo'),
    requiereAutorizacion: z.boolean(),
    sustento: esquemaAdjunto,
  })
  .superRefine((valores, ctx) => {
    if (valores.partidaId === SIN_PARTIDA && !esDecimalPositivo(valores.montoUsd)) {
      ctx.addIssue({
        code: 'custom',
        message: 'Sin partida, indica el monto en USD (mayor que cero, hasta 4 decimales)',
        path: ['montoUsd'],
      });
    }
    validarAdjunto(valores.sustento, ctx, {
      obligatorio: true,
      faltante: MENSAJE_R2,
      prefijo: 'sustento',
    });
  });
type ValoresNuevo = z.infer<typeof esquemaNuevo>;

function FormularioNuevoAdicional({
  servicioId,
  propuesta,
  onCerrar,
}: {
  servicioId: number;
  /** Lo que el líder informó desde campo: llena el formulario y queda atendido al guardar. */
  propuesta?: ReporteCampo;
  onCerrar: () => void;
}) {
  const queryClient = useQueryClient();
  const partidas = usePartidasActivas();
  const motivos = useCatalogoItems('MOTIVO_ADICIONAL');
  const archivos = useArchivosServicio(servicioId, false);
  const resolverAdjunto = useResolverAdjunto(servicioId);
  const form = useForm<ValoresNuevo>({
    resolver: zodResolver(esquemaNuevo),
    defaultValues: {
      partidaId: SIN_PARTIDA,
      descripcion: propuesta?.descripcion ?? '',
      cantidad: propuesta?.cantidad ?? '1',
      montoUsd: '',
      motivoId: '',
      // Lo que nace en campo aún no lo conoce el cliente: se propone pedir su autorización.
      requiereAutorizacion: propuesta !== undefined,
      sustento: propuesta?.archivo
        ? { ...ADJUNTO_VACIO, modo: 'existente', archivoId: String(propuesta.archivo.id) }
        : ADJUNTO_VACIO,
    },
  });
  const enviando = form.formState.isSubmitting;
  const partidaId = useWatch({ control: form.control, name: 'partidaId' });
  const partida = partidas.data?.find((p) => String(p.id) === partidaId) ?? null;

  function elegirPartida(valor: string) {
    form.setValue('partidaId', valor);
    const elegida = partidas.data?.find((p) => String(p.id) === valor);
    if (elegida && !form.getValues('descripcion').trim()) {
      form.setValue('descripcion', elegida.descripcion);
    }
    if (valor !== SIN_PARTIDA) form.clearErrors('montoUsd');
  }

  async function enviar(valores: ValoresNuevo) {
    // Regla R2: primero el archivo de sustento; luego el adicional con su id.
    let sustento: { id: number; subido: boolean } | null;
    try {
      sustento = await resolverAdjunto(valores.sustento);
    } catch (error) {
      form.setError('root', { message: `No se pudo subir el sustento: ${mensajeDeError(error)}` });
      return;
    }
    if (!sustento) {
      form.setError('sustento.archivo', { message: MENSAJE_R2 });
      return;
    }
    if (sustento.subido) {
      // Si el adicional falla, el reintento usa el archivo ya subido en vez de duplicarlo.
      form.setValue('sustento', {
        ...ADJUNTO_VACIO,
        modo: 'existente',
        archivoId: String(sustento.id),
      });
    }
    try {
      const sinPartida = valores.partidaId === SIN_PARTIDA;
      await crearAdicional(servicioId, {
        partidaId: sinPartida ? null : Number(valores.partidaId),
        descripcion: valores.descripcion,
        cantidad: valores.cantidad,
        montoUsd: sinPartida ? valores.montoUsd : null,
        motivoId: Number(valores.motivoId),
        requiereAutorizacion: valores.requiereAutorizacion,
        sustentoArchivoId: sustento.id,
        reporteCampoId: propuesta?.id,
      });
      toast.success(
        valores.requiereAutorizacion
          ? 'Adicional registrado. Queda pendiente de la autorización del cliente.'
          : 'Adicional registrado y autorizado',
      );
      await refrescarServicio(queryClient, servicioId);
      onCerrar();
    } catch (error) {
      form.setError('root', {
        message: sustento.subido
          ? `${mensajeDeError(error)} El sustento ya quedó subido: corrige y vuelve a guardar.`
          : mensajeDeError(error),
      });
    }
  }

  return (
    <PantallaFormulario
      titulo={propuesta ? 'Registrar adicional informado en campo' : 'Nuevo adicional'}
      descripcion="Trabajo fuera del alcance prevalorizado. Todo adicional lleva su sustento (regla R2)."
      datos={
        propuesta ? (
          <p className="text-sm">
            Informó <strong>{propuesta.creadoPor.nombre}</strong> ·{' '}
            <span className="cifras">{formatearFechaHora(propuesta.ocurridoEn)}</span>
          </p>
        ) : null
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
          <div className="grid w-full max-w-6xl items-start gap-5 xl:grid-cols-2">
            <SeccionFormulario titulo="Trabajo adicional">
              <FormField
                control={form.control}
                name="partidaId"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Partida del contrato</FormLabel>
                    <Select value={field.value} onValueChange={elegirPartida} disabled={enviando}>
                      <FormControl>
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value={SIN_PARTIDA}>Sin partida (monto manual)</SelectItem>
                        {(partidas.data ?? []).map((opcion) => (
                          <SelectItem key={opcion.id} value={String(opcion.id)}>
                            {opcion.codigo} · {opcion.descripcion}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormDescription>
                      {partida
                        ? `El monto lo calcula el sistema con la tarifa vigente${
                            partida.tarifaVigente
                              ? ` (${partida.tarifaVigente.moneda} ${formatearMonto(partida.tarifaVigente.monto)} por ${partida.unidad})`
                              : ''
                          } × la cantidad.`
                        : 'Opcional. Sin partida, indicas el monto en USD.'}
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="descripcion"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Descripción</FormLabel>
                    <FormControl>
                      <Textarea
                        className="min-h-28"
                        maxLength={400}
                        required
                        autoComplete="off"
                        disabled={enviando}
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <div className="grid gap-4 sm:grid-cols-2">
                <FormField
                  control={form.control}
                  name="cantidad"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Cantidad{partida ? ` (${partida.unidad})` : ''}</FormLabel>
                      <FormControl>
                        <Input
                          inputMode="decimal"
                          autoComplete="off"
                          required
                          disabled={enviando}
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                {partida ? null : (
                  <FormField
                    control={form.control}
                    name="montoUsd"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Monto total USD</FormLabel>
                        <FormControl>
                          <Input
                            inputMode="decimal"
                            autoComplete="off"
                            placeholder="0.00"
                            required
                            disabled={enviando}
                            {...field}
                          />
                        </FormControl>
                        <FormDescription>Sin IGV.</FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                )}
              </div>
            </SeccionFormulario>

            <div className="flex min-w-0 flex-col gap-5">
              <SeccionFormulario titulo="Motivo y autorización">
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
                          <SelectTrigger ref={field.ref} className="w-full">
                            <SelectValue
                              placeholder={
                                motivos.isLoading ? 'Cargando motivos…' : 'Elige el motivo'
                              }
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

                <FormField
                  control={form.control}
                  name="requiereAutorizacion"
                  render={({ field }) => (
                    <FormItem>
                      <Casilla
                        etiqueta="¿Requiere autorización del cliente?"
                        marcada={field.value}
                        onCambiar={field.onChange}
                        disabled={enviando}
                      />
                      <FormDescription>
                        {field.value
                          ? 'Queda pendiente hasta adjuntar la autorización del cliente.'
                          : 'Queda autorizado al guardarlo.'}
                      </FormDescription>
                    </FormItem>
                  )}
                />
              </SeccionFormulario>

              <CamposAdjunto
                enPantalla
                prefijo="sustento"
                leyenda="Sustento (obligatorio)"
                ayuda="Regla R2: el adicional no se guarda sin su archivo de sustento."
                disponibles={archivosDisponibles(archivos.data)}
                disabled={enviando}
              />
            </div>
          </div>

          <ErrorRaiz enPantalla>{form.formState.errors.root?.message}</ErrorRaiz>
          <BarraAcciones enviando={enviando} textoConfirmar="Guardar adicional" />
        </form>
      </Form>
    </PantallaFormulario>
  );
}

// ───────────── Autorizar ─────────────

function crearEsquemaAutorizar(obligatorio: boolean) {
  return z.object({ autorizacion: esquemaAdjunto }).superRefine((valores, ctx) =>
    validarAdjunto(valores.autorizacion, ctx, {
      obligatorio,
      faltante: 'Regla R2: adjunta el archivo con la autorización del cliente.',
      prefijo: 'autorizacion',
    }),
  );
}
type ValoresAutorizar = z.infer<ReturnType<typeof crearEsquemaAutorizar>>;

function DialogoAutorizar({ adicional, onCerrar }: { adicional: Adicional; onCerrar: () => void }) {
  const queryClient = useQueryClient();
  const servicioId = adicional.servicioId;
  const archivos = useArchivosServicio(servicioId, false);
  const resolverAdjunto = useResolverAdjunto(servicioId);
  const form = useForm<ValoresAutorizar>({
    resolver: zodResolver(crearEsquemaAutorizar(adicional.requiereAutorizacion)),
    defaultValues: { autorizacion: ADJUNTO_VACIO },
  });
  const enviando = form.formState.isSubmitting;

  async function enviar(valores: ValoresAutorizar) {
    let archivo: { id: number; subido: boolean } | null;
    try {
      archivo = await resolverAdjunto(valores.autorizacion);
    } catch (error) {
      form.setError('root', {
        message: `No se pudo subir la autorización: ${mensajeDeError(error)}`,
      });
      return;
    }
    if (archivo?.subido) {
      form.setValue('autorizacion', {
        ...ADJUNTO_VACIO,
        modo: 'existente',
        archivoId: String(archivo.id),
      });
    }
    try {
      await autorizarAdicional(adicional.id, archivo?.id ?? null);
      toast.success('Adicional autorizado');
      await refrescarServicio(queryClient, servicioId);
      onCerrar();
    } catch (error) {
      form.setError('root', { message: mensajeDeError(error) });
    }
  }

  return (
    <Dialog open onOpenChange={(abierto) => (abierto || enviando ? undefined : onCerrar())}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Autorizar adicional</DialogTitle>
          <DialogDescription>
            {adicional.descripcion} · USD {formatearMonto(adicional.montoUsd)}
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form
            onSubmit={(evento) => void form.handleSubmit(enviar)(evento)}
            noValidate
            className="flex flex-col gap-4"
          >
            <CamposAdjunto
              prefijo="autorizacion"
              leyenda={
                adicional.requiereAutorizacion
                  ? 'Autorización del cliente (obligatoria)'
                  : 'Autorización del cliente (opcional)'
              }
              ayuda="Correo, acta u otro documento donde el cliente aprueba el adicional."
              disponibles={archivosDisponibles(archivos.data)}
              disabled={enviando}
            />
            <ErrorRaiz>{form.formState.errors.root?.message}</ErrorRaiz>
            <PieDialogo enviando={enviando} onCerrar={onCerrar} textoConfirmar="Autorizar" />
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

// ───────────── Rechazar ─────────────

const esquemaRechazar = z.object({
  comentario: z
    .string()
    .trim()
    .min(3, 'Indica el motivo del rechazo (mínimo 3 caracteres)')
    .max(1000, 'Máximo 1000 caracteres'),
});
type ValoresRechazar = z.infer<typeof esquemaRechazar>;

function DialogoRechazar({ adicional, onCerrar }: { adicional: Adicional; onCerrar: () => void }) {
  const queryClient = useQueryClient();
  const form = useForm<ValoresRechazar>({
    resolver: zodResolver(esquemaRechazar),
    defaultValues: { comentario: '' },
  });
  const enviando = form.formState.isSubmitting;

  async function enviar(valores: ValoresRechazar) {
    try {
      await rechazarAdicional(adicional.id, valores.comentario);
      toast.success('Adicional rechazado');
      await refrescarServicio(queryClient, adicional.servicioId);
      onCerrar();
    } catch (error) {
      form.setError('root', { message: mensajeDeError(error) });
    }
  }

  return (
    <Dialog open onOpenChange={(abierto) => (abierto || enviando ? undefined : onCerrar())}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Rechazar adicional</DialogTitle>
          <DialogDescription>
            {adicional.descripcion}. El rechazo no se puede revertir; queda en la bitácora.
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
              name="comentario"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Motivo del rechazo</FormLabel>
                  <FormControl>
                    <Textarea rows={3} maxLength={1000} required disabled={enviando} {...field} />
                  </FormControl>
                  <FormDescription>Obligatorio.</FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <ErrorRaiz>{form.formState.errors.root?.message}</ErrorRaiz>
            <PieDialogo
              enviando={enviando}
              onCerrar={onCerrar}
              textoConfirmar="Rechazar"
              destructivo
            />
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

// ───────────── Informados desde campo (REQ-104) ─────────────

/** Lo que el líder propuso y la oficina aún no resuelve. */
function PropuestasDeCampo({
  propuestas,
  operar,
  onRegistrar,
  onDescartar,
}: {
  propuestas: ReporteCampo[];
  operar: boolean;
  onRegistrar: (propuesta: ReporteCampo) => void;
  onDescartar: (propuesta: ReporteCampo) => void;
}) {
  const tituloId = useId();
  return (
    <section
      aria-labelledby={tituloId}
      className="flex flex-col gap-2 rounded-md bg-advertencia-fondo px-3 py-3"
    >
      <h3 id={tituloId} className="text-sm font-semibold text-advertencia">
        Informados desde campo, por atender
      </h3>
      <ul className="flex flex-col divide-y divide-border">
        {propuestas.map((propuesta) => (
          <li key={propuesta.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-2">
            <div className="min-w-0 flex-1 basis-64 text-sm">
              <p id={`propuesta-${propuesta.id}`}>{propuesta.descripcion}</p>
              <p className="text-xs text-muted-foreground">
                Cantidad {formatearCantidad(propuesta.cantidad ?? '1')} ·{' '}
                {propuesta.creadoPor.nombre} · {formatearFechaHora(propuesta.ocurridoEn)}
              </p>
            </div>
            {propuesta.archivo ? (
              <BotonDescargar archivo={propuesta.archivo} texto="Ver foto" />
            ) : (
              <span className="text-xs text-muted-foreground">La foto aún no llega</span>
            )}
            {operar ? (
              <div className="flex gap-1">
                <Button
                  type="button"
                  size="xs"
                  aria-describedby={`propuesta-${propuesta.id}`}
                  onClick={() => onRegistrar(propuesta)}
                >
                  <PlusIcon aria-hidden="true" />
                  Registrar
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  aria-describedby={`propuesta-${propuesta.id}`}
                  onClick={() => onDescartar(propuesta)}
                >
                  <XIcon aria-hidden="true" />
                  Descartar
                </Button>
              </div>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

// ───────────── Bloque ─────────────

type Accion = { tipo: 'autorizar' | 'rechazar' | 'anular'; adicional: Adicional };

function CeldaAutorizacion({ adicional }: { adicional: Adicional }) {
  if (!adicional.requiereAutorizacion) {
    return <span className="text-muted-foreground">No requiere</span>;
  }
  if (adicional.autorizacion) {
    return <BotonDescargar archivo={adicional.autorizacion} className="max-w-48" />;
  }
  if (adicional.estado === 'PENDIENTE' && !adicional.anuladoEn) {
    return <span className="text-advertencia">Por adjuntar</span>;
  }
  return <span className="text-muted-foreground">—</span>;
}

export function Adicionales({
  servicioId,
  operar,
  anulado,
}: {
  servicioId: number;
  operar: boolean;
  anulado: boolean;
}) {
  const queryClient = useQueryClient();
  const [verAnulados, setVerAnulados] = useState(false);
  const [nuevo, setNuevo] = useState(false);
  const [aRegistrar, setARegistrar] = useState<ReporteCampo | null>(null);
  const [aDescartar, setADescartar] = useState<ReporteCampo | null>(null);
  const propuestas = (useReportesCampo(servicioId).data?.reportes ?? []).filter(
    (r) => r.tipo === 'ADICIONAL' && r.estado === 'PENDIENTE',
  );
  const [accion, setAccion] = useState<Accion | null>(null);
  const consulta = useAdicionales(servicioId, verAnulados);
  const adicionales = consulta.data ?? [];

  async function confirmarAnulacion(motivo: string) {
    if (accion?.tipo !== 'anular') return;
    try {
      await anularAdicional(accion.adicional.id, motivo);
    } catch (error) {
      toast.error(mensajeDeError(error));
      throw error;
    }
    toast.success('Adicional anulado');
    await refrescarServicio(queryClient, servicioId);
  }

  async function confirmarDescarte(motivo: string) {
    if (!aDescartar) return;
    try {
      await descartarReporteCampo(aDescartar.id, motivo);
    } catch (error) {
      toast.error(mensajeDeError(error));
      throw error;
    }
    toast.success('Descartado. La cuadrilla verá el motivo en su app.');
    await refrescarServicio(queryClient, servicioId);
  }

  return (
    <Seccion
      titulo="Adicionales"
      descripcion="Trabajos fuera del alcance. Con partida, el monto sale de la tarifa vigente; sin partida, se indica en USD."
      acciones={
        <>
          <Casilla etiqueta="Mostrar anulados" marcada={verAnulados} onCambiar={setVerAnulados} />
          {operar && !anulado ? (
            <Button size="sm" variant="sobre-azul" onClick={() => setNuevo(true)}>
              <PlusIcon aria-hidden="true" />
              Nuevo adicional
            </Button>
          ) : null}
        </>
      }
    >
      {propuestas.length > 0 ? (
        <PropuestasDeCampo
          propuestas={propuestas}
          operar={operar && !anulado}
          onRegistrar={setARegistrar}
          onDescartar={setADescartar}
        />
      ) : null}
      {consulta.isError ? (
        <ErrorRaiz>{mensajeDeError(consulta.error)}</ErrorRaiz>
      ) : consulta.isLoading ? (
        <Skeleton className="h-24 w-full" />
      ) : adicionales.length === 0 ? (
        <div className="flex flex-col items-center gap-1 rounded-md border bg-card border-dashed px-4 py-6 text-center text-sm text-muted-foreground">
          <ReceiptTextIcon aria-hidden="true" className="size-5" />
          {verAnulados ? 'El servicio no tiene adicionales.' : 'Sin adicionales registrados.'}
        </div>
      ) : (
        <Table>
          <caption className="sr-only">Adicionales del servicio</caption>
          <TableHeader>
            <TableRow>
              <TableHead>Descripción</TableHead>
              <TableHead>Partida</TableHead>
              <TableHead className="text-right">Cantidad</TableHead>
              <TableHead className="text-right">Monto USD</TableHead>
              <TableHead>Estado</TableHead>
              <TableHead>Sustento</TableHead>
              <TableHead>Autorización</TableHead>
              <TableHead>
                <span className="sr-only">Acciones</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {adicionales.map((adicional) => {
              const anuladoAdicional = adicional.anuladoEn !== null;
              const pendiente = adicional.estado === 'PENDIENTE' && !anuladoAdicional;
              const descripcionId = `adicional-${adicional.id}`;
              return (
                <TableRow
                  key={adicional.id}
                  className={cn(anuladoAdicional && 'text-muted-foreground')}
                >
                  <TableCell className="min-w-56 whitespace-normal">
                    <p id={descripcionId} className={cn(anuladoAdicional && 'line-through')}>
                      {adicional.descripcion}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {adicional.motivo.nombre} · {formatearFechaHora(adicional.creadoEn)}
                    </p>
                    {adicional.estado === 'RECHAZADO' && adicional.comentario ? (
                      <p className="mt-0.5 text-xs text-error">Rechazo: {adicional.comentario}</p>
                    ) : null}
                    {anuladoAdicional ? (
                      <p className="mt-0.5 text-xs">
                        Anulado el {formatearFechaHora(adicional.anuladoEn)}
                        {adicional.motivoAnulacion ? `: ${adicional.motivoAnulacion}` : ''}
                      </p>
                    ) : null}
                  </TableCell>
                  <TableCell>
                    {adicional.partida ? (
                      <span className="cifras" title={adicional.partida.descripcion}>
                        {adicional.partida.codigo}
                      </span>
                    ) : (
                      <span className="text-muted-foreground">Manual</span>
                    )}
                  </TableCell>
                  <TableCell className="cifras text-right">
                    {formatearCantidad(adicional.cantidad)}
                    {adicional.partida ? ` ${adicional.partida.unidad}` : ''}
                  </TableCell>
                  <TableCell className="cifras text-right">
                    {formatearMonto(adicional.montoUsd)}
                  </TableCell>
                  <TableCell>
                    <EstadoAdicionalBadge adicional={adicional} />
                  </TableCell>
                  <TableCell>
                    {adicional.sustento ? (
                      <BotonDescargar archivo={adicional.sustento} className="max-w-48" />
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </TableCell>
                  <TableCell>
                    <CeldaAutorizacion adicional={adicional} />
                  </TableCell>
                  <TableCell>
                    {operar && !anuladoAdicional ? (
                      <div className="flex justify-end gap-1">
                        {pendiente ? (
                          <>
                            <Button
                              type="button"
                              size="xs"
                              variant="outline"
                              aria-describedby={descripcionId}
                              onClick={() => setAccion({ tipo: 'autorizar', adicional })}
                            >
                              <CheckIcon aria-hidden="true" />
                              Autorizar
                            </Button>
                            <Button
                              type="button"
                              size="xs"
                              variant="outline"
                              aria-describedby={descripcionId}
                              onClick={() => setAccion({ tipo: 'rechazar', adicional })}
                            >
                              <XIcon aria-hidden="true" />
                              Rechazar
                            </Button>
                          </>
                        ) : null}
                        <Button
                          type="button"
                          size="xs"
                          variant="ghost"
                          className="text-destructive hover:text-destructive"
                          aria-describedby={descripcionId}
                          onClick={() => setAccion({ tipo: 'anular', adicional })}
                        >
                          <BanIcon aria-hidden="true" />
                          Anular
                        </Button>
                      </div>
                    ) : null}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}

      {nuevo ? (
        <FormularioNuevoAdicional servicioId={servicioId} onCerrar={() => setNuevo(false)} />
      ) : null}
      {aRegistrar ? (
        <FormularioNuevoAdicional
          key={aRegistrar.id}
          servicioId={servicioId}
          propuesta={aRegistrar}
          onCerrar={() => setARegistrar(null)}
        />
      ) : null}
      <MotivoDialog
        abierto={aDescartar !== null}
        onAbiertoChange={(abierto) => (abierto ? undefined : setADescartar(null))}
        titulo="Descartar adicional informado"
        descripcion={
          aDescartar
            ? `«${aDescartar.descripcion}». La cuadrilla verá el motivo en su app.`
            : undefined
        }
        etiqueta="Motivo"
        textoConfirmar="Descartar"
        onConfirmar={confirmarDescarte}
      />
      {accion?.tipo === 'autorizar' ? (
        <DialogoAutorizar
          key={accion.adicional.id}
          adicional={accion.adicional}
          onCerrar={() => setAccion(null)}
        />
      ) : null}
      {accion?.tipo === 'rechazar' ? (
        <DialogoRechazar
          key={accion.adicional.id}
          adicional={accion.adicional}
          onCerrar={() => setAccion(null)}
        />
      ) : null}
      <MotivoDialog
        abierto={accion?.tipo === 'anular'}
        onAbiertoChange={(abierto) => (abierto ? undefined : setAccion(null))}
        titulo="Anular adicional"
        descripcion={
          accion?.tipo === 'anular'
            ? `«${accion.adicional.descripcion}». No se borra: queda anulado y el motivo se guarda en la bitácora.`
            : undefined
        }
        etiqueta="Motivo de la anulación"
        onConfirmar={confirmarAnulacion}
      />
    </Seccion>
  );
}
