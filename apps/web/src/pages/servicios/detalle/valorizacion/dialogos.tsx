import { useQueryClient } from '@tanstack/react-query';
import { LoaderCircleIcon, Trash2Icon } from 'lucide-react';
import { useState } from 'react';
import { useForm, type UseFormReturn } from 'react-hook-form';
import { toast } from 'sonner';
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
import { api, ApiError, mensajeDeError } from '@/lib/api';
import { useCatalogoItems } from '@/lib/datos';
import { formatearDinero } from '@/lib/formato';
import {
  accionesValorizacion,
  conSigno,
  DECIMAL_4,
  diferenciaEntre,
  ETIQUETA_DIFERENCIA,
  refrescarValorizacion,
  type ResumenVersion,
  type TipoDiferencia,
} from '@/lib/valorizacion';
import { ErrorRaiz, FilaMonto } from './piezas';

/**
 * Diálogos de la valorización: enviar a validación, validar (R4), observar, registrar los
 * montos presentado y aprobado (R5) y abrir una versión nueva. Tras cada acción se refrescan
 * la valorización y el servicio.
 */

const MAX_COMENTARIO = 1000;

// ───────────── Sustento de una diferencia (motivo + comentario) ─────────────

interface ValoresSustento {
  motivoId: string;
  comentario: string;
}

/** Validar usa el mismo formulario que los montos (sin el campo «monto»). */
type ValoresMonto = ValoresSustento & { monto: string };
type FormSustento = UseFormReturn<ValoresMonto>;

/**
 * Regla R5: si la diferencia no es cero, el motivo (catálogo MOTIVO_DIFERENCIA) y el
 * comentario son obligatorios. Devuelve `false` si falta alguno (y marca los campos).
 */
function validarSustento(form: FormSustento, valores: ValoresSustento, exigir: boolean): boolean {
  let valido = true;
  if (valores.comentario.trim().length > MAX_COMENTARIO) {
    form.setError('comentario', { message: `Máximo ${MAX_COMENTARIO} caracteres` });
    valido = false;
  }
  if (!exigir) return valido;
  if (!valores.motivoId) {
    form.setError('motivoId', { message: 'Elige el motivo de la diferencia' });
    valido = false;
  }
  if (!valores.comentario.trim()) {
    form.setError('comentario', { message: 'Explica la diferencia en el comentario' });
    valido = false;
  }
  return valido;
}

function CamposSustento({
  form,
  exigir,
  deshabilitado,
}: {
  form: FormSustento;
  exigir: boolean;
  deshabilitado: boolean;
}) {
  const motivos = useCatalogoItems('MOTIVO_DIFERENCIA');
  const lista = motivos.data ?? [];
  return (
    <>
      {exigir ? (
        <FormField
          control={form.control}
          name="motivoId"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Motivo de la diferencia</FormLabel>
              <Select
                value={field.value}
                onValueChange={field.onChange}
                disabled={deshabilitado || motivos.isLoading}
              >
                <FormControl>
                  <SelectTrigger className="w-full">
                    <SelectValue
                      placeholder={motivos.isLoading ? 'Cargando motivos…' : 'Elige el motivo'}
                    />
                  </SelectTrigger>
                </FormControl>
                <SelectContent>
                  {lista.map((motivo) => (
                    <SelectItem key={motivo.id} value={String(motivo.id)}>
                      {motivo.nombre}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {!motivos.isLoading && lista.length === 0 ? (
                <FormDescription className="text-error">
                  No hay motivos de diferencia activos. Pide a Gerencia o Coordinación que los
                  registre en Catálogos.
                </FormDescription>
              ) : null}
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
                rows={3}
                maxLength={MAX_COMENTARIO}
                disabled={deshabilitado}
                aria-required={exigir}
                {...field}
              />
            </FormControl>
            <FormDescription>
              {exigir
                ? 'Obligatorio: la diferencia no es cero (regla R5).'
                : 'Opcional. Queda en la bitácora.'}
            </FormDescription>
            <FormMessage />
          </FormItem>
        )}
      />
    </>
  );
}

function PieDialogo({
  enviando,
  onCerrar,
  textoConfirmar,
}: {
  enviando: boolean;
  onCerrar: () => void;
  textoConfirmar: string;
}) {
  return (
    <DialogFooter className="mt-1">
      <Button type="button" variant="outline" disabled={enviando} onClick={onCerrar}>
        Volver
      </Button>
      <Button type="submit" disabled={enviando}>
        {enviando ? <LoaderCircleIcon className="animate-spin" aria-hidden="true" /> : null}
        {textoConfirmar}
      </Button>
    </DialogFooter>
  );
}

function cuerpoSustento(valores: ValoresSustento) {
  return {
    motivoId: valores.motivoId ? Number(valores.motivoId) : undefined,
    comentario: valores.comentario.trim() || undefined,
  };
}

/** Un 400 de la API en estas rutas es, casi siempre, la regla R5 (falta motivo o comentario). */
function esFaltaDeSustento(error: unknown): boolean {
  return error instanceof ApiError && error.statusCode === 400;
}

// ───────────── Validar (R4) ─────────────

export function DialogoValidar({
  servicioId,
  version,
  montoPreliminar,
  onCerrar,
}: {
  servicioId: number;
  version: { id: number; numero: number; ingresoUsd: string };
  montoPreliminar: string | null;
  onCerrar: () => void;
}) {
  const queryClient = useQueryClient();
  const delta = diferenciaEntre('D1', { preliminar: montoPreliminar, final: version.ingresoUsd });
  const [exigidoPorApi, setExigidoPorApi] = useState(false);
  const exigir = exigidoPorApi || (delta !== null && !delta.esCero);
  const form = useForm<ValoresMonto>({
    defaultValues: { monto: '', motivoId: '', comentario: '' },
  });

  async function enviar(valores: ValoresMonto) {
    form.clearErrors();
    if (!validarSustento(form, valores, exigir)) return;
    try {
      await accionesValorizacion.validar(version.id, cuerpoSustento(valores));
      toast.success(`Versión ${version.numero} validada como FINAL`);
      await refrescarValorizacion(queryClient, servicioId);
      onCerrar();
    } catch (error) {
      if (esFaltaDeSustento(error)) setExigidoPorApi(true);
      form.setError('root', { message: mensajeDeError(error) });
    }
  }

  const enviando = form.formState.isSubmitting;

  return (
    <Dialog open onOpenChange={(abierto) => (abierto || enviando ? undefined : onCerrar())}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Validar valorización</DialogTitle>
          <DialogDescription>
            La versión {version.numero} pasa a FINAL y fija el monto final del servicio. Solo
            Coordinación puede validarla (regla R4).
          </DialogDescription>
        </DialogHeader>
        <dl className="grid gap-1.5 rounded-md border bg-muted px-3 py-2 text-sm">
          <FilaMonto etiqueta="Monto preliminar" valor={formatearDinero(montoPreliminar, 'USD')} />
          <FilaMonto etiqueta="Monto final" valor={formatearDinero(version.ingresoUsd, 'USD')} />
          <FilaMonto
            etiqueta={`${ETIQUETA_DIFERENCIA.D1.titulo} (${ETIQUETA_DIFERENCIA.D1.formula})`}
            valor={delta ? `USD ${conSigno(delta.texto)}` : '—'}
            fuerte
          />
        </dl>
        <Form {...form}>
          <form
            onSubmit={(evento) => void form.handleSubmit(enviar)(evento)}
            noValidate
            className="flex flex-col gap-4"
          >
            <CamposSustento form={form} exigir={exigir} deshabilitado={enviando} />
            <ErrorRaiz mensaje={form.formState.errors.root?.message} />
            <PieDialogo
              enviando={enviando}
              onCerrar={onCerrar}
              textoConfirmar="Validar como FINAL"
            />
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

// ───────────── Observar ─────────────

export function DialogoObservar({
  servicioId,
  version,
  onCerrar,
}: {
  servicioId: number;
  version: { id: number; numero: number };
  onCerrar: () => void;
}) {
  const queryClient = useQueryClient();

  async function observar(comentario: string) {
    try {
      await accionesValorizacion.observar(version.id, comentario);
    } catch (error) {
      toast.error(mensajeDeError(error));
      throw error;
    }
    toast.success(`Versión ${version.numero} observada`);
    await refrescarValorizacion(queryClient, servicioId);
  }

  return (
    <MotivoDialog
      abierto
      onAbiertoChange={(abierto) => (abierto ? undefined : onCerrar())}
      titulo="Observar valorización"
      descripcion={`La versión ${version.numero} vuelve al equipo como OBSERVADA para corregirla y reenviarla. El comentario es obligatorio.`}
      etiqueta="Comentario de la observación"
      textoConfirmar="Observar"
      destructivo={false}
      onConfirmar={observar}
    />
  );
}

// ───────────── Montos presentado y aprobado (R5) ─────────────

const CONFIG_MONTO: Record<
  'presentado' | 'aprobado',
  { titulo: string; tipo: TipoDiferencia; etiquetaBase: string; descripcion: string }
> = {
  presentado: {
    titulo: 'Registrar monto presentado',
    tipo: 'D2',
    etiquetaBase: 'Monto final',
    descripcion: 'Monto presentado al cliente, en USD sin IGV. Se compara con el monto final.',
  },
  aprobado: {
    titulo: 'Registrar monto aprobado',
    tipo: 'D3',
    etiquetaBase: 'Monto presentado',
    descripcion: 'Monto que aprobó el cliente, en USD sin IGV. Se compara con el presentado.',
  },
};

export function DialogoMonto({
  servicioId,
  tipo,
  montoBase,
  onCerrar,
}: {
  servicioId: number;
  tipo: 'presentado' | 'aprobado';
  /** Monto final (para el presentado) o presentado (para el aprobado). */
  montoBase: string;
  onCerrar: () => void;
}) {
  const queryClient = useQueryClient();
  const config = CONFIG_MONTO[tipo];
  const [exigidoPorApi, setExigidoPorApi] = useState(false);
  const form = useForm<ValoresMonto>({
    defaultValues: { monto: '', motivoId: '', comentario: '' },
  });

  const monto = form.watch('monto').trim();
  const montoValido = DECIMAL_4.test(monto);
  const delta = montoValido
    ? diferenciaEntre(
        config.tipo,
        tipo === 'presentado'
          ? { final: montoBase, presentado: monto }
          : { presentado: montoBase, aprobado: monto },
      )
    : null;
  const exigir = exigidoPorApi || (delta !== null && !delta.esCero);

  async function enviar(valores: ValoresMonto) {
    form.clearErrors();
    const montoTexto = valores.monto.trim();
    let valido = true;
    if (!DECIMAL_4.test(montoTexto)) {
      form.setError('monto', {
        message: 'Indica un monto válido (número no negativo, hasta 4 decimales)',
      });
      valido = false;
    }
    if (!validarSustento(form, valores, exigir) || !valido) return;
    try {
      await accionesValorizacion.registrarMonto(servicioId, tipo, {
        monto: montoTexto,
        ...cuerpoSustento(valores),
      });
      toast.success(
        tipo === 'presentado' ? 'Monto presentado registrado' : 'Monto aprobado registrado',
      );
      await refrescarValorizacion(queryClient, servicioId);
      onCerrar();
    } catch (error) {
      if (esFaltaDeSustento(error)) setExigidoPorApi(true);
      form.setError('root', { message: mensajeDeError(error) });
    }
  }

  const enviando = form.formState.isSubmitting;
  const etiquetaDelta = `${ETIQUETA_DIFERENCIA[config.tipo].titulo} (${ETIQUETA_DIFERENCIA[config.tipo].formula})`;

  return (
    <Dialog open onOpenChange={(abierto) => (abierto || enviando ? undefined : onCerrar())}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{config.titulo}</DialogTitle>
          <DialogDescription>{config.descripcion}</DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form
            onSubmit={(evento) => void form.handleSubmit(enviar)(evento)}
            noValidate
            className="flex flex-col gap-4"
          >
            <FormField
              control={form.control}
              name="monto"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Monto (USD sin IGV)</FormLabel>
                  <FormControl>
                    <Input
                      inputMode="decimal"
                      autoComplete="off"
                      autoFocus
                      required
                      disabled={enviando}
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <dl
              className="grid gap-1.5 rounded-md border bg-muted px-3 py-2 text-sm"
              aria-live="polite"
            >
              <FilaMonto etiqueta={config.etiquetaBase} valor={formatearDinero(montoBase, 'USD')} />
              <FilaMonto
                etiqueta={etiquetaDelta}
                valor={delta ? `USD ${conSigno(delta.texto)}` : '—'}
                fuerte
              />
            </dl>
            <CamposSustento form={form} exigir={exigir} deshabilitado={enviando} />
            <ErrorRaiz mensaje={form.formState.errors.root?.message} />
            <PieDialogo enviando={enviando} onCerrar={onCerrar} textoConfirmar="Registrar" />
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

// ───────────── Confirmaciones simples ─────────────

function DialogoConfirmar({
  titulo,
  descripcion,
  textoConfirmar,
  onConfirmar,
  onCerrar,
}: {
  titulo: string;
  descripcion: string;
  textoConfirmar: string;
  onConfirmar: () => Promise<void>;
  onCerrar: () => void;
}) {
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | undefined>();

  async function confirmar() {
    setEnviando(true);
    setError(undefined);
    try {
      await onConfirmar();
      onCerrar();
    } catch (fallo) {
      setError(mensajeDeError(fallo));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Dialog open onOpenChange={(abierto) => (abierto || enviando ? undefined : onCerrar())}>
      <DialogContent role="alertdialog" showCloseButton={false} className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{titulo}</DialogTitle>
          <DialogDescription>{descripcion}</DialogDescription>
        </DialogHeader>
        <ErrorRaiz mensaje={error} />
        <DialogFooter>
          <Button variant="outline" disabled={enviando} onClick={onCerrar} autoFocus>
            Volver
          </Button>
          <Button disabled={enviando} onClick={() => void confirmar()}>
            {enviando ? <LoaderCircleIcon className="animate-spin" aria-hidden="true" /> : null}
            {textoConfirmar}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function DialogoEnviarValidacion({
  servicioId,
  version,
  onCerrar,
}: {
  servicioId: number;
  version: { id: number; numero: number };
  onCerrar: () => void;
}) {
  const queryClient = useQueryClient();
  return (
    <DialogoConfirmar
      titulo="Enviar a validación"
      descripcion={`La versión ${version.numero} queda POR VALIDAR y ya no se edita hasta que Coordinación la valide u observe. Si el servicio está culminado, aquí se mide el plazo de valorización.`}
      textoConfirmar="Enviar a validación"
      onCerrar={onCerrar}
      onConfirmar={async () => {
        await accionesValorizacion.enviarValidacion(version.id);
        toast.success(`Versión ${version.numero} enviada a validación`);
        await refrescarValorizacion(queryClient, servicioId);
      }}
    />
  );
}

export function DialogoNuevaVersion({
  servicioId,
  onCreada,
  onCerrar,
}: {
  servicioId: number;
  onCreada: () => void;
  onCerrar: () => void;
}) {
  const queryClient = useQueryClient();
  return (
    <DialogoConfirmar
      titulo="Abrir una versión nueva"
      descripcion="Se copia la última versión cerrada con sus precios congelados y se agregan los adicionales autorizados. La versión preliminar no se modifica."
      textoConfirmar="Abrir versión nueva"
      onCerrar={onCerrar}
      onConfirmar={async () => {
        const version = await accionesValorizacion.nuevaVersion(servicioId);
        toast.success(`Versión ${version.numero} abierta`);
        await refrescarValorizacion(queryClient, servicioId);
        onCreada();
      }}
    />
  );
}

// ───────────── Eliminar una versión que sobra (REQ-142) ─────────────

/**
 * Botón y confirmación con motivo para eliminar una versión. Si no se puede, el botón sigue
 * visible y al pulsarlo dice por qué.
 */
export function BotonEliminarVersion({
  servicioId,
  version,
  tamano = 'xs',
  onEliminada,
}: {
  servicioId: number;
  version: ResumenVersion;
  tamano?: 'xs' | 'sm';
  onEliminada?: () => void;
}) {
  const queryClient = useQueryClient();
  const [abierto, setAbierto] = useState(false);
  const esPreliminar = version.estado === 'PRELIMINAR';
  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size={tamano}
        className="text-muted-foreground hover:text-error"
        aria-label={`Eliminar la versión ${version.numero}`}
        onClick={() => {
          if (version.noEliminable) {
            toast.warning(`La versión ${version.numero} no se puede eliminar`, {
              description: `${version.noEliminable}.`,
            });
          } else {
            setAbierto(true);
          }
        }}
      >
        <Trash2Icon aria-hidden="true" />
        Eliminar
      </Button>
      <MotivoDialog
        abierto={abierto}
        onAbiertoChange={setAbierto}
        titulo={`Eliminar la versión ${version.numero}`}
        descripcion={`Se elimina con todas sus líneas (${formatearDinero(version.ingresoUsd, 'USD')} sin IGV) y no se puede deshacer.${
          esPreliminar ? ' El servicio vuelve a quedar sin prevalorización.' : ''
        } Quién la eliminó, el motivo y una copia completa quedan en la bitácora.`}
        etiqueta="Motivo de la eliminación"
        textoConfirmar="Eliminar versión"
        onConfirmar={async (motivo) => {
          try {
            await api.post(`/valorizaciones/${version.id}/eliminar`, { motivo });
          } catch (error) {
            toast.error(mensajeDeError(error));
            throw error;
          }
          toast.success(`Versión ${version.numero} eliminada`);
          onEliminada?.();
          await refrescarValorizacion(queryClient, servicioId);
        }}
      />
    </>
  );
}
