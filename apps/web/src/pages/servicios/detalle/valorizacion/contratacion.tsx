import {
  calcularValorizacion,
  margenLinea,
  mencionaGrua,
  NOMBRE_TIPO_CONTRATACION,
  precioDesdeCosto,
  TIPOS_CONTRATACION,
  type TipoContratacion,
} from '@citec/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import { useForm, type UseFormReturn } from 'react-hook-form';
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
import { formatearDinero } from '@/lib/formato';
import { cn } from '@/lib/utils';
import {
  guardarVersionEnCache,
  refrescarValorizacion,
  type LineaValorizacion,
  type VersionValorizacion,
} from '@/lib/valorizacion';
import { claveGrua, type GruaDelServicio } from '../../grua';

/** Servicio que CITEC contrata a un tercero en B.3: su costo, lo que paga Solgas y el margen. */

export interface PartidaContratable {
  id: number;
  codigo: string;
  descripcion: string;
  unidad: string;
  tarifaVigente?: { monto: string; moneda: 'USD' | 'PEN' } | null;
}

const SIN = '__sin__';
const DECIMAL = /^\d{1,10}(\.\d{1,4})?$/;

const AYUDA_TIPO: Record<TipoContratacion, string> = {
  CUARTA: 'Una persona, con recibo por honorarios',
  EMPRESA: 'Otra empresa, con factura',
  GRUA: 'Con operador; se avisa a Gerencia',
};

const opcional = z
  .string()
  .trim()
  .refine((v) => v === '' || DECIMAL.test(v), 'Número no válido (hasta 4 decimales)');

const esquema = z
  .object({
    tipoContratacion: z.enum(TIPOS_CONTRATACION),
    partidaId: z.string(),
    descripcion: z.string().trim().min(1, 'Indica la descripción').max(400),
    detalle: z.string().trim().max(600),
    proveedor: z.string().trim().max(160),
    cantidad: z
      .string()
      .trim()
      .refine((v) => DECIMAL.test(v) && Number(v) > 0, 'Una cantidad mayor que cero'),
    unidad: z.string().trim().max(20, 'Máximo 20 caracteres'),
    costoUnitario: opcional,
    monedaCosto: z.enum(['PEN', 'USD']),
    precioUnitario: opcional,
    moneda: z.enum(['PEN', 'USD']),
    montoPropuesto: opcional,
    cobrable: z.enum(['true', 'false']),
  })
  .superRefine((v, ctx) => {
    if (Number(v.costoUnitario) > 0) return;
    if (v.tipoContratacion !== 'GRUA') {
      ctx.addIssue({
        path: ['costoUnitario'],
        code: 'custom',
        message: 'Indica cuánto le cuesta a CITEC',
      });
    } else if (v.precioUnitario === '' && v.partidaId === SIN) {
      ctx.addIssue({
        path: ['precioUnitario'],
        code: 'custom',
        message: 'Indica el precio, el costo o la partida del contrato',
      });
    }
  });
type Valores = z.infer<typeof esquema>;

/** Costo, cobro y margen con lo escrito hasta ahora. Los guardados los calcula el servidor. */
function resumenDe(
  v: Valores,
  partida: PartidaContratable | undefined,
  version: Pick<VersionValorizacion, 'tipoCambio' | 'factorRentabilidad'>,
) {
  if (![v.cantidad, v.costoUnitario || '0', v.precioUnitario || '0'].every((n) => DECIMAL.test(n)))
    return null;
  const costo = v.costoUnitario || '0';
  const tarifa = partida?.tarifaVigente;
  const precio =
    v.precioUnitario !== ''
      ? { monto: v.precioUnitario, moneda: v.moneda }
      : tarifa
        ? { monto: tarifa.monto, moneda: tarifa.moneda }
        : {
            monto: precioDesdeCosto(costo, version.factorRentabilidad).toString(),
            moneda: v.monedaCosto,
          };
  const { lineas } = calcularValorizacion(
    [
      {
        seccion: v.tipoContratacion === 'GRUA' ? 'GRUA' : 'OTRO',
        cantidad: v.cantidad,
        costoUnitario: costo,
        monedaCosto: v.monedaCosto,
        precioUnitario: precio.monto,
        moneda: precio.moneda,
        cobrable: v.cobrable === 'true',
      },
    ],
    { tipoCambio: version.tipoCambio },
  );
  const { costoUsd, ingresoUsd } = lineas[0]!;
  return {
    costoUsd: costoUsd.toString(),
    ingresoUsd: ingresoUsd.toString(),
    margen: margenLinea(ingresoUsd, costoUsd),
    sinCosto: Number(costo) === 0,
  };
}

function Resumen({ resumen }: { resumen: ReturnType<typeof resumenDe> }) {
  const dato = (etiqueta: string, valor: string, tono?: string) => (
    <div>
      <dt className="text-xs text-muted-foreground">{etiqueta}</dt>
      <dd className={cn('cifras text-sm font-semibold', tono)}>{valor}</dd>
    </div>
  );
  return (
    <output className="block rounded-md bg-primary-50 px-3 py-2.5">
      <dl className="grid grid-cols-3 gap-3">
        {dato(
          'Costo para CITEC',
          !resumen
            ? '—'
            : resumen.sinCosto
              ? 'Por negociar'
              : formatearDinero(resumen.costoUsd, 'USD'),
        )}
        {dato('Se cobra a Solgas', resumen ? formatearDinero(resumen.ingresoUsd, 'USD') : '—')}
        {dato(
          'Margen',
          !resumen || resumen.sinCosto
            ? '—'
            : `${formatearDinero(resumen.margen.usd.toString(), 'USD')}${
                resumen.margen.porcentaje ? ` (${resumen.margen.porcentaje} %)` : ''
              }`,
          resumen && !resumen.sinCosto && resumen.margen.usd.isNegative()
            ? 'text-error'
            : undefined,
        )}
      </dl>
      <p className="mt-1.5 text-xs text-muted-foreground">
        El costo, el proveedor y el margen no salen en la prevalorización que recibe Solgas.
      </p>
    </output>
  );
}

function Dinero({
  form,
  monto,
  moneda,
  etiqueta,
  ayuda,
  placeholder,
  disabled,
}: {
  form: UseFormReturn<Valores>;
  monto: 'costoUnitario' | 'precioUnitario';
  moneda: 'monedaCosto' | 'moneda';
  etiqueta: string;
  ayuda: string;
  placeholder?: string;
  disabled: boolean;
}) {
  return (
    <FormField
      control={form.control}
      name={monto}
      render={({ field }) => (
        <FormItem className="content-start">
          <FormLabel>{etiqueta}</FormLabel>
          <div className="flex gap-2">
            <Select
              value={form.watch(moneda)}
              onValueChange={(v) => form.setValue(moneda, v as Valores['moneda'])}
              disabled={disabled}
            >
              <SelectTrigger className="w-20 shrink-0" aria-label={`Moneda: ${etiqueta}`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="PEN">PEN</SelectItem>
                <SelectItem value="USD">USD</SelectItem>
              </SelectContent>
            </Select>
            <FormControl>
              <Input
                inputMode="decimal"
                autoComplete="off"
                placeholder={placeholder}
                disabled={disabled}
                className="cifras min-w-0"
                {...field}
              />
            </FormControl>
          </div>
          <FormDescription>{ayuda}</FormDescription>
          <FormMessage />
        </FormItem>
      )}
    />
  );
}

export function DialogoContratacion({
  version,
  linea,
  partidas,
  onCerrar,
}: {
  version: Pick<VersionValorizacion, 'id' | 'servicioId' | 'tipoCambio' | 'factorRentabilidad'>;
  /** Línea existente para editar, o `null` para agregar. */
  linea: LineaValorizacion | null;
  partidas: PartidaContratable[];
  onCerrar: () => void;
}) {
  const queryClient = useQueryClient();
  const { servicioId } = version;
  const editando = linea !== null;
  const form = useForm<Valores>({
    resolver: zodResolver(esquema),
    defaultValues: {
      tipoContratacion:
        linea?.tipoContratacion ??
        (linea && (linea.seccion === 'GRUA' || mencionaGrua(linea.descripcion))
          ? 'GRUA'
          : linea
            ? 'EMPRESA'
            : 'GRUA'),
      partidaId: linea?.partidaId ? String(linea.partidaId) : SIN,
      descripcion: linea?.descripcion ?? '',
      detalle: linea?.detalle ?? '',
      proveedor: linea?.proveedor ?? '',
      cantidad: linea?.cantidad ?? '1',
      unidad: linea?.unidad ?? '',
      costoUnitario: linea && Number(linea.costoUnitario) > 0 ? linea.costoUnitario : '',
      monedaCosto: linea ? (linea.monedaCosto ?? linea.moneda) : 'PEN',
      precioUnitario: linea?.precioUnitario ?? '',
      moneda: linea?.moneda ?? 'USD',
      montoPropuesto: linea?.montoPropuesto ?? '',
      cobrable: linea?.cobrable === false ? 'false' : 'true',
    },
  });
  const valores = form.watch();
  const esGrua = valores.tipoContratacion === 'GRUA';
  const enviando = form.formState.isSubmitting;
  const deGrua = useMemo(() => partidas.filter((p) => mencionaGrua(p.descripcion)), [partidas]);
  const partida = esGrua ? deGrua.find((p) => String(p.id) === valores.partidaId) : undefined;

  const grua = useQuery({
    queryKey: claveGrua(servicioId),
    queryFn: () => api.get<GruaDelServicio>(`/servicios/${servicioId}/grua`),
    enabled: esGrua,
    staleTime: 60_000,
  });
  const elegida = grua.data?.cotizaciones.find((c) => c.elegidaEn && !c.anuladoEn);

  function elegirPartida(valor: string) {
    form.setValue('partidaId', valor);
    const nueva = deGrua.find((p) => String(p.id) === valor);
    if (!nueva) return;
    const validar = { shouldValidate: form.formState.isSubmitted };
    form.setValue('descripcion', `${nueva.codigo} · ${nueva.descripcion}`, validar);
    form.setValue('unidad', nueva.unidad);
    if (nueva.tarifaVigente) {
      form.setValue('precioUnitario', nueva.tarifaVigente.monto, validar);
      form.setValue('moneda', nueva.tarifaVigente.moneda);
    }
  }

  /** El total de la cotización se reparte en la cantidad de la línea. */
  function usarCotizacion() {
    if (!elegida?.comparacion) return;
    const cantidad = Number(form.getValues('cantidad')) || 1;
    form.setValue('proveedor', elegida.proveedor);
    form.setValue('monedaCosto', elegida.moneda);
    form.setValue(
      'costoUnitario',
      String(Math.round((Number(elegida.comparacion.total) / cantidad) * 10_000) / 10_000),
      { shouldValidate: form.formState.isSubmitted },
    );
  }

  async function enviar(v: Valores) {
    const comunes = {
      tipoContratacion: v.tipoContratacion,
      descripcion: v.descripcion,
      detalle: v.detalle || null,
      proveedor: v.proveedor || null,
      cantidad: v.cantidad,
      unidad: v.unidad || null,
      cobrable: v.cobrable === 'true',
      monedaCosto: v.monedaCosto,
      montoPropuesto: esGrua ? v.montoPropuesto || null : null,
    };
    try {
      const resultado = editando
        ? await api.post<VersionValorizacion>(
            `/valorizaciones/${version.id}/lineas/${linea.id}/editar`,
            {
              ...comunes,
              costoUnitario: v.costoUnitario || '0',
              // Vacío: conserva el precio que tenía, con su moneda.
              ...(v.precioUnitario !== '' && {
                precioUnitario: v.precioUnitario,
                moneda: v.moneda,
              }),
            },
          )
        : await api.post<VersionValorizacion>(`/valorizaciones/${version.id}/lineas`, {
            ...comunes,
            seccion: esGrua ? 'GRUA' : 'OTRO',
            partidaId: partida?.id,
            costoUnitario: v.costoUnitario || undefined,
            ...(v.precioUnitario !== '' && { precioUnitario: v.precioUnitario, moneda: v.moneda }),
          });
      guardarVersionEnCache(queryClient, servicioId, resultado);
      void refrescarValorizacion(queryClient, servicioId);
      void queryClient.invalidateQueries({ queryKey: claveGrua(servicioId) });
      void queryClient.invalidateQueries({ queryKey: ['avisos'] });
      toast.success(editando ? 'Línea actualizada' : 'Servicio contratado agregado', {
        description: esGrua && !editando ? 'Gerencia recibe el aviso para contratarla.' : undefined,
      });
      onCerrar();
    } catch (error) {
      toast.error(mensajeDeError(error));
    }
  }

  const factor = Number(version.factorRentabilidad);
  return (
    <PantallaFormulario
      titulo={editando ? 'Editar servicio contratado' : 'Contratar servicio'}
      descripcion="Lo que CITEC contrata a un tercero para este trabajo. Montos unitarios, sin IGV."
      onCerrar={onCerrar}
      bloqueado={enviando}
    >
      <Form {...form}>
        <form
          onSubmit={(evento) => void form.handleSubmit(enviar)(evento)}
          noValidate
          className={FORMULARIO_PANTALLA}
        >
          <div className="grid items-start gap-5 xl:grid-cols-2">
            <SeccionFormulario titulo="Qué se contrata">
              <fieldset disabled={enviando}>
                <legend className="mb-2 text-sm font-medium">Tipo de contratación</legend>
                <div className="grid gap-2 sm:grid-cols-3">
                  {TIPOS_CONTRATACION.map((tipo) => (
                    <label
                      key={tipo}
                      className="flex cursor-pointer items-start gap-2 rounded-md border p-2.5 text-sm has-checked:border-primary has-checked:bg-primary-50 has-focus-visible:ring-[3px] has-focus-visible:ring-ring/50"
                    >
                      <input
                        type="radio"
                        value={tipo}
                        className="mt-0.5 size-4 shrink-0 accent-primary outline-none"
                        {...form.register('tipoContratacion')}
                      />
                      <span>
                        <span className="block leading-tight font-medium">
                          {NOMBRE_TIPO_CONTRATACION[tipo]}
                        </span>
                        <span className="mt-0.5 block text-xs text-muted-foreground">
                          {AYUDA_TIPO[tipo]}
                        </span>
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>

              {esGrua && !editando && deGrua.length > 0 ? (
                <FormField
                  control={form.control}
                  name="partidaId"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Partida del tarifario</FormLabel>
                      <Select value={field.value} onValueChange={elegirPartida} disabled={enviando}>
                        <FormControl>
                          <SelectTrigger className="w-full min-w-0 [&>span]:truncate">
                            <SelectValue />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent className="max-w-[calc(100vw-2rem)]">
                          <SelectItem value={SIN}>Sin partida</SelectItem>
                          {deGrua.map((p) => (
                            <SelectItem key={p.id} value={String(p.id)}>
                              {p.codigo} · {p.descripcion}
                              {p.tarifaVigente
                                ? ` · ${formatearDinero(p.tarifaVigente.monto, p.tarifaVigente.moneda)}`
                                : ''}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormDescription>
                        Pone la descripción y el precio a Solgas; puedes corregirlos.
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              ) : null}

              <FormField
                control={form.control}
                name="descripcion"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Descripción</FormLabel>
                    <FormControl>
                      <Textarea rows={2} maxLength={400} disabled={enviando} {...field} />
                    </FormControl>
                    <FormDescription>Así la lee Solgas en la prevalorización.</FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="detalle"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Descripción adicional (opcional)</FormLabel>
                    <FormControl>
                      <Textarea
                        rows={2}
                        maxLength={600}
                        placeholder={
                          esGrua
                            ? 'Capacidad, altura, horario, accesos…'
                            : 'Alcance, horario, plazo…'
                        }
                        disabled={enviando}
                        {...field}
                      />
                    </FormControl>
                    <FormDescription>
                      Solo para CITEC. Pasa al requerimiento de materiales.
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <div className="grid grid-cols-2 items-start gap-3 sm:grid-cols-[minmax(0,1fr)_6rem_6rem]">
                <FormField
                  control={form.control}
                  name="proveedor"
                  render={({ field }) => (
                    <FormItem className="col-span-2 content-start sm:col-span-1">
                      <FormLabel>
                        {valores.tipoContratacion === 'CUARTA' ? 'Persona' : 'Proveedor'} (opcional)
                      </FormLabel>
                      <FormControl>
                        <Input autoComplete="off" maxLength={160} disabled={enviando} {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="cantidad"
                  render={({ field }) => (
                    <FormItem className="content-start">
                      <FormLabel>Cantidad</FormLabel>
                      <FormControl>
                        <Input
                          inputMode="decimal"
                          autoComplete="off"
                          className="cifras"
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
                  name="unidad"
                  render={({ field }) => (
                    <FormItem className="content-start">
                      <FormLabel>Unidad</FormLabel>
                      <FormControl>
                        <Input
                          autoComplete="off"
                          placeholder="Día, GLB…"
                          disabled={enviando}
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
            </SeccionFormulario>
            <SeccionFormulario titulo="Montos">
              {esGrua && elegida?.comparacion ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-card border-dashed px-3 py-2 text-sm">
                  <p>
                    Cotización elegida: <span className="font-medium">{elegida.proveedor}</span>,{' '}
                    <span className="cifras">
                      {formatearDinero(elegida.comparacion.total, elegida.moneda)}
                    </span>
                  </p>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={enviando}
                    onClick={usarCotizacion}
                  >
                    Usar su costo
                  </Button>
                </div>
              ) : null}

              <div className="grid items-start gap-4 sm:grid-cols-2">
                <Dinero
                  form={form}
                  monto="costoUnitario"
                  moneda="monedaCosto"
                  etiqueta="Costo del proveedor"
                  ayuda={
                    esGrua
                      ? 'Interno. Vacío si Gerencia aún lo negocia.'
                      : 'Interno: lo que CITEC le paga.'
                  }
                  placeholder={esGrua ? 'Por negociar' : undefined}
                  disabled={enviando}
                />
                <Dinero
                  form={form}
                  monto="precioUnitario"
                  moneda="moneda"
                  etiqueta="Precio a Solgas"
                  ayuda={
                    editando
                      ? 'Vacío: conserva el que tenía.'
                      : partida
                        ? 'Tarifa del contrato; puedes cambiarla.'
                        : `Vacío: costo × ${factor}.`
                  }
                  disabled={enviando}
                />
              </div>

              <Resumen resumen={resumenDe(valores, partida, version)} />

              <div className="grid items-start gap-4 sm:grid-cols-2">
                <FormField
                  control={form.control}
                  name="cobrable"
                  render={({ field }) => (
                    <FormItem className="content-start">
                      <FormLabel>¿Cobrable al cliente?</FormLabel>
                      <Select
                        value={field.value}
                        onValueChange={field.onChange}
                        disabled={enviando}
                      >
                        <FormControl>
                          <SelectTrigger className="w-full">
                            <SelectValue />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          <SelectItem value="true">Sí</SelectItem>
                          <SelectItem value="false">No, lo asume CITEC</SelectItem>
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                {esGrua ? (
                  <FormField
                    control={form.control}
                    name="montoPropuesto"
                    render={({ field }) => (
                      <FormItem className="content-start">
                        <FormLabel>Monto propuesto (opcional)</FormLabel>
                        <FormControl>
                          <Input
                            inputMode="decimal"
                            autoComplete="off"
                            className="cifras"
                            disabled={enviando}
                            {...field}
                          />
                        </FormControl>
                        <FormDescription>El que propone el supervisor de Solgas.</FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                ) : null}
              </div>
            </SeccionFormulario>
          </div>

          <BarraAcciones
            textoConfirmar={editando ? 'Guardar cambios' : 'Agregar'}
            enviando={enviando}
          />
        </form>
      </Form>
    </PantallaFormulario>
  );
}
