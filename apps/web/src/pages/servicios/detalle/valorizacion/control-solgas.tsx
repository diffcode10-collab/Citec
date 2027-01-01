import {
  CAMPOS_CONTROL_SOLGAS,
  ETIQUETAS_CONTROL_SOLGAS,
  ETIQUETAS_LIQUIDACION,
  LARGO_CONTROL_SOLGAS,
  type CampoControlSolgas,
  type EstadoLiquidacion,
} from '@citec/shared';
import { useQueryClient } from '@tanstack/react-query';
import { FileCheck2Icon, FileTextIcon, LoaderCircleIcon, PencilIcon } from 'lucide-react';
import { useId, useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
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
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { mensajeDeError } from '@/lib/api';
import {
  accionesControlSolgas,
  descargarActaLiquidacion,
  refrescarControlSolgas,
  useControlSolgas,
  type CambiosControlSolgas,
  type ControlSolgas,
  type ResumenControlSolgas,
} from '@/lib/control-solgas';
import { formatearFecha, formatearFechaHora, hoyISO } from '@/lib/formato';
import { cn } from '@/lib/utils';
import { ErrorRaiz } from './piezas';

/**
 * Liquidación con Solgas (REQ-068), en la pestaña Valorización: estado de liquidación, datos de
 * cobro de Solgas (fecha de envío del acta, N.° de AFI o gasto, tipo de trabajo, Solped, orden
 * de compra y HES) y descarga del acta de liquidación. Las reglas (valorización FINAL, motivo
 * para corregir, bitácora) las aplica la API; aquí solo se adelantan los mensajes.
 */

const MAXIMO_MOTIVO = 300;

const CLASES_ESTADO: Record<EstadoLiquidacion, string> = {
  POR_ENVIAR: 'bg-advertencia-fondo text-advertencia',
  ENVIADO: 'bg-info-fondo text-info',
  CON_ORDEN_COMPRA: 'bg-info-fondo text-info',
  CON_HES: 'bg-exito-fondo text-exito',
};

export function EstadoLiquidacionBadge({ estado }: { estado: EstadoLiquidacion }) {
  return (
    <span
      className={cn(
        'inline-flex w-fit items-center rounded-sm px-2 py-0.5 text-xs font-medium',
        CLASES_ESTADO[estado],
      )}
    >
      {ETIQUETAS_LIQUIDACION[estado]}
    </span>
  );
}

function valorMostrado(campo: CampoControlSolgas, control: ControlSolgas | null): string | null {
  const valor = control?.[campo] ?? null;
  if (valor === null) return null;
  return campo === 'fechaEnvio' ? formatearFecha(valor) : valor;
}

export function LiquidacionSolgas({
  servicioId,
  operar,
}: {
  servicioId: number;
  /** El rol registra los datos de Solgas (los mismos que registran montos). */
  operar: boolean;
}) {
  const tituloId = useId();
  const consulta = useControlSolgas(servicioId);
  const [editando, setEditando] = useState(false);
  const [descargando, setDescargando] = useState(false);

  const datos = consulta.data;

  async function descargar(resumen: ResumenControlSolgas) {
    setDescargando(true);
    try {
      await descargarActaLiquidacion(servicioId, resumen.codigoActa);
    } catch (error) {
      toast.error(mensajeDeError(error));
    } finally {
      setDescargando(false);
    }
  }

  return (
    <section
      aria-labelledby={tituloId}
      className="flex flex-col gap-3 rounded-lg border bg-card p-4 text-card-foreground md:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3
            id={tituloId}
            className="flex flex-wrap items-center gap-2 text-base font-semibold text-titulo-seccion"
          >
            Liquidación con Solgas
            {datos?.estado ? <EstadoLiquidacionBadge estado={datos.estado} /> : null}
          </h3>
          <p className="text-xs text-muted-foreground">
            Acta de liquidación con la valorización FINAL y datos de cobro de Solgas.
          </p>
        </div>
      </div>

      {consulta.isLoading ? (
        <Skeleton className="h-24 w-full" />
      ) : consulta.isError || !datos ? (
        <p role="alert" className="rounded-md bg-error-fondo px-3 py-2 text-sm text-error">
          {mensajeDeError(consulta.error)}
        </p>
      ) : !datos.valorizado || !datos.versionFinal ? (
        <p className="rounded-md border bg-card border-dashed px-3 py-2 text-sm text-muted-foreground">
          El acta y los datos de Solgas se habilitan cuando Coordinación valida la valorización
          FINAL.
        </p>
      ) : (
        <>
          <dl className="grid grid-cols-1 gap-x-4 gap-y-2 rounded-md border bg-card px-3 py-2 text-sm sm:grid-cols-2">
            {CAMPOS_CONTROL_SOLGAS.map((campo) => {
              const valor = valorMostrado(campo, datos.control);
              return (
                <div key={campo} className="flex min-w-0 flex-col">
                  <dt className="text-xs text-muted-foreground">
                    {ETIQUETAS_CONTROL_SOLGAS[campo]}
                    {campo === 'numeroAfiGasto' && datos.clasificacion
                      ? ` (${datos.clasificacion.nombre})`
                      : ''}
                  </dt>
                  <dd className="break-words">
                    {valor ?? <span className="text-muted-foreground">Sin registrar</span>}
                  </dd>
                </div>
              );
            })}
          </dl>
          {datos.control ? (
            <p className="text-xs text-muted-foreground">
              Última actualización: {formatearFechaHora(datos.control.actualizadoEn)} Los cambios
              quedan en la bitácora.
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={descargando}
              onClick={() => void descargar(datos)}
            >
              {descargando ? (
                <LoaderCircleIcon className="animate-spin" aria-hidden="true" />
              ) : (
                <FileTextIcon aria-hidden="true" />
              )}
              Descargar acta de liquidación
            </Button>
            {operar && !datos.anulado ? (
              <Button type="button" variant="outline" size="sm" onClick={() => setEditando(true)}>
                {datos.control ? (
                  <PencilIcon aria-hidden="true" />
                ) : (
                  <FileCheck2Icon aria-hidden="true" />
                )}
                {datos.control ? 'Editar datos de Solgas' : 'Registrar datos de Solgas'}
              </Button>
            ) : null}
          </div>
          <p className="text-xs text-muted-foreground">
            El acta usa la versión FINAL {datos.versionFinal.numero}.
          </p>
        </>
      )}

      {editando && datos ? (
        <DialogoControlSolgas
          servicioId={servicioId}
          control={datos.control}
          onCerrar={() => setEditando(false)}
        />
      ) : null}
    </section>
  );
}

// ───────────── Diálogo de registro y corrección ─────────────

type Valores = Record<CampoControlSolgas, string> & { motivo: string };

const SIN_SALTOS = /^[^\r\n\t]*$/;

function valoresIniciales(control: ControlSolgas | null): Valores {
  return {
    fechaEnvio: control?.fechaEnvio ?? '',
    numeroAfiGasto: control?.numeroAfiGasto ?? '',
    tipoTrabajo: control?.tipoTrabajo ?? '',
    solped: control?.solped ?? '',
    ordenCompra: control?.ordenCompra ?? '',
    hes: control?.hes ?? '',
    motivo: '',
  };
}

/** Lo que cambió respecto de lo registrado (texto vacío = quitar el dato). */
function cambiosDe(valores: Valores, control: ControlSolgas | null) {
  const cambios: Partial<Record<CampoControlSolgas, string | null>> = {};
  const corregidos: CampoControlSolgas[] = [];
  for (const campo of CAMPOS_CONTROL_SOLGAS) {
    const nuevo = valores[campo].trim() || null;
    const anterior = control?.[campo] ?? null;
    if (nuevo === anterior) continue;
    cambios[campo] = nuevo;
    if (anterior !== null) corregidos.push(campo);
  }
  return { cambios, corregidos };
}

function DialogoControlSolgas({
  servicioId,
  control,
  onCerrar,
}: {
  servicioId: number;
  control: ControlSolgas | null;
  onCerrar: () => void;
}) {
  const queryClient = useQueryClient();
  const form = useForm<Valores>({ defaultValues: valoresIniciales(control) });
  const enviando = form.formState.isSubmitting;
  const hoy = hoyISO();

  const valores = form.watch();
  const { corregidos } = cambiosDe(valores, control);
  const pideMotivo = corregidos.length > 0;

  async function enviar(v: Valores) {
    form.clearErrors();
    let valido = true;
    for (const campo of CAMPOS_CONTROL_SOLGAS) {
      const texto = v[campo].trim();
      if (campo === 'fechaEnvio') {
        if (texto && texto > hoy) {
          form.setError(campo, { message: 'La fecha de envío no puede ser posterior a hoy' });
          valido = false;
        }
        continue;
      }
      if (texto.length > LARGO_CONTROL_SOLGAS[campo]) {
        form.setError(campo, { message: `Máximo ${LARGO_CONTROL_SOLGAS[campo]} caracteres` });
        valido = false;
      } else if (!SIN_SALTOS.test(texto)) {
        form.setError(campo, { message: 'Sin saltos de línea ni tabulaciones' });
        valido = false;
      }
    }
    const { cambios, corregidos: aCorregir } = cambiosDe(v, control);
    const motivo = v.motivo.trim();
    if (aCorregir.length > 0 && motivo.length < 3) {
      form.setError('motivo', {
        message: 'Escribe el motivo de la corrección (al menos 3 caracteres).',
      });
      valido = false;
    }
    if (!valido) return;
    if (Object.keys(cambios).length === 0) {
      form.setError('root', { message: 'No cambiaste ningún dato.' });
      return;
    }
    const cuerpo: CambiosControlSolgas = { ...cambios };
    if (motivo) cuerpo.motivo = motivo;
    try {
      await accionesControlSolgas.guardar(servicioId, cuerpo);
      toast.success('Datos de Solgas guardados');
      await refrescarControlSolgas(queryClient, servicioId);
      onCerrar();
    } catch (error) {
      form.setError('root', { message: mensajeDeError(error) });
    }
  }

  const textos: Exclude<CampoControlSolgas, 'fechaEnvio'>[] = [
    'numeroAfiGasto',
    'tipoTrabajo',
    'solped',
    'ordenCompra',
    'hes',
  ];

  return (
    <Dialog open onOpenChange={(abierto) => (abierto || enviando ? undefined : onCerrar())}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Datos de Solgas</DialogTitle>
          <DialogDescription>
            Registra el envío del acta o informe y los datos de cobro a medida que Solgas los emite.
            Todos son opcionales; cada cambio queda en la bitácora.
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form
            onSubmit={(evento) => void form.handleSubmit(enviar)(evento)}
            noValidate
            className="flex flex-col gap-4"
            aria-label="Datos de Solgas"
          >
            <FormField
              control={form.control}
              name="fechaEnvio"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{ETIQUETAS_CONTROL_SOLGAS.fechaEnvio}</FormLabel>
                  <FormControl>
                    <Input type="date" max={hoy} disabled={enviando} autoFocus {...field} />
                  </FormControl>
                  <FormDescription>Es también la fecha de emisión del acta.</FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <div className="grid gap-4 sm:grid-cols-2">
              {textos.map((campo) => (
                <FormField
                  key={campo}
                  control={form.control}
                  name={campo}
                  render={({ field }) => (
                    <FormItem className={campo === 'tipoTrabajo' ? 'sm:col-span-2' : undefined}>
                      <FormLabel>{ETIQUETAS_CONTROL_SOLGAS[campo]}</FormLabel>
                      <FormControl>
                        <Input
                          autoComplete="off"
                          autoCorrect="off"
                          autoCapitalize="none"
                          spellCheck={campo === 'tipoTrabajo'}
                          maxLength={LARGO_CONTROL_SOLGAS[campo]}
                          disabled={enviando}
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              ))}
            </div>
            {pideMotivo ? (
              <FormField
                control={form.control}
                name="motivo"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Motivo de la corrección</FormLabel>
                    <FormControl>
                      <Textarea
                        rows={2}
                        maxLength={MAXIMO_MOTIVO}
                        required
                        disabled={enviando}
                        {...field}
                      />
                    </FormControl>
                    <FormDescription>
                      Obligatorio: corriges o quitas un dato ya registrado (
                      {corregidos.map((c) => ETIQUETAS_CONTROL_SOLGAS[c]).join(', ')}).
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
            ) : null}
            <ErrorRaiz mensaje={form.formState.errors.root?.message} />
            <DialogFooter className="mt-1">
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
