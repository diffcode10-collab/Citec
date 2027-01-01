import {
  admiteGastosPrevistos,
  CONCEPTOS_GASTO_SUGERIDOS,
  LARGO_RENDICION_GASTO,
  NOMBRE_TIPO_GASTO,
  TIPOS_GASTO_PREVISTO,
} from '@citec/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { PlusIcon, Trash2Icon } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { Seccion } from '@/components/seccion';
import { BuscadorOpciones } from '@/components/buscador-opciones';
import { MotivoDialog } from '@/components/motivo-dialog';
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
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { mensajeDeError } from '@/lib/api';
import { formatearDinero, formatearFecha, hoyISO } from '@/lib/formato';
import {
  eliminarGastoPrevisto,
  registrarGastoPrevisto,
  useGastosAsociados,
  usePersonalActivo,
  type GastoAsociado,
} from '@/lib/registro-diario';
import { ErrorRaiz } from './comun';
import type { ServicioConEjecucion } from './inicio-culminacion';

/**
 * Gastos previstos (REQ-140): lo que se anticipa antes de ejecutar el servicio. No entran a la
 * valorización; al registrar el gasto en su día se pueden traer, para no contarlos dos veces.
 */
export function GastosPrevistos({
  servicio,
  operar,
}: {
  servicio: ServicioConEjecucion;
  operar: boolean;
}) {
  const queryClient = useQueryClient();
  const consulta = useGastosAsociados(servicio.id);
  const [nuevo, setNuevo] = useState(false);
  const [eliminando, setEliminando] = useState<GastoAsociado | null>(null);
  const admite = admiteGastosPrevistos(servicio);
  const gastos = consulta.data ?? [];
  const previstos = gastos.filter((g) => g.previsto);
  const otros = gastos.filter((g) => !g.previsto);

  // Con el servicio ya iniciado y nada previsto no hay nada que mostrar.
  if (!admite && !consulta.isError && gastos.length === 0) return null;

  const refrescar = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ['servicio', servicio.id, 'gastos-asociados'] }),
      queryClient.invalidateQueries({ queryKey: ['gastos'] }),
    ]);

  return (
    <Seccion
      titulo="Gastos previstos"
      descripcion={
        admite
          ? 'Anticipa los gastos que podría tener el servicio. No entran a la valorización: los reales se registran en su día, durante la ejecución.'
          : 'Al registrar un gasto del día puedes traer uno de estos. Los que ya no hagan falta, elimínalos.'
      }
      acciones={
        operar && admite ? (
          <Button size="sm" variant="sobre-azul" onClick={() => setNuevo(true)}>
            <PlusIcon aria-hidden="true" />
            Registrar gasto previsto
          </Button>
        ) : null
      }
    >
      {consulta.isError ? (
        <ErrorRaiz>{mensajeDeError(consulta.error)}</ErrorRaiz>
      ) : consulta.isLoading ? (
        <Skeleton className="h-16 w-full" />
      ) : (
        <div className="flex flex-col gap-5">
          {previstos.length > 0 ? (
            <TablaAsociados
              titulo="Gastos previstos"
              gastos={previstos}
              onEliminar={operar ? setEliminando : null}
            />
          ) : (
            <p className="text-sm text-muted-foreground">Sin gastos previstos.</p>
          )}
          {otros.length > 0 ? (
            <div className="flex flex-col gap-2">
              <h3 className="text-sm font-medium">Registrados en el módulo Gastos</h3>
              <TablaAsociados titulo="Registrados en el módulo Gastos" gastos={otros} />
            </div>
          ) : null}
        </div>
      )}

      {nuevo ? (
        <FormularioPrevisto
          servicio={servicio}
          onCerrar={() => setNuevo(false)}
          onRegistrado={refrescar}
        />
      ) : null}
      <MotivoDialog
        abierto={eliminando !== null}
        onAbiertoChange={(abierto) => (abierto ? undefined : setEliminando(null))}
        titulo="Eliminar gasto previsto"
        descripcion={
          eliminando
            ? `«${eliminando.concepto}», por ${formatearDinero(eliminando.montoEstimado, eliminando.moneda)}.${
                eliminando.montoDepositado
                  ? ` Ojo: tiene un depósito registrado de ${formatearDinero(eliminando.montoDepositado, eliminando.moneda)}.`
                  : ''
              } Quién lo eliminó y el motivo quedan en la bitácora.`
            : undefined
        }
        etiqueta="Motivo de la eliminación"
        textoConfirmar="Eliminar gasto"
        onConfirmar={async (motivo) => {
          if (!eliminando) return;
          try {
            await eliminarGastoPrevisto(servicio.id, eliminando.id, motivo);
          } catch (error) {
            toast.error(mensajeDeError(error));
            throw error;
          }
          toast.success('Gasto previsto eliminado');
          setEliminando(null);
          await refrescar();
        }}
      />
    </Seccion>
  );
}

function TablaAsociados({
  titulo,
  gastos,
  onEliminar = null,
}: {
  titulo: string;
  gastos: GastoAsociado[];
  onEliminar?: ((gasto: GastoAsociado) => void) | null;
}) {
  return (
    <Table>
      <caption className="sr-only">{titulo}</caption>
      <TableHeader>
        <TableRow>
          <TableHead>Fecha</TableHead>
          <TableHead>Concepto</TableHead>
          <TableHead>Responsable</TableHead>
          <TableHead className="text-right">Monto</TableHead>
          <TableHead className="text-right">Depositado</TableHead>
          {onEliminar ? (
            <TableHead>
              <span className="sr-only">Acciones</span>
            </TableHead>
          ) : null}
        </TableRow>
      </TableHeader>
      <TableBody>
        {gastos.map((gasto) => (
          <TableRow key={gasto.id}>
            <TableCell className="cifras whitespace-nowrap">
              {formatearFecha(gasto.fecha)}
            </TableCell>
            <TableCell className="min-w-48 whitespace-normal">
              {gasto.concepto}
              <span className="block text-xs text-muted-foreground">
                {[gasto.tipo, gasto.detalle].filter(Boolean).join(' · ')}
              </span>
            </TableCell>
            <TableCell className="min-w-32 whitespace-normal">
              {gasto.responsable?.nombre ?? (
                <span className="text-muted-foreground">Sin responsable</span>
              )}
            </TableCell>
            <TableCell className="cifras text-right whitespace-nowrap">
              {formatearDinero(gasto.montoEstimado, gasto.moneda)}
            </TableCell>
            <TableCell className="cifras text-right whitespace-nowrap">
              {gasto.montoDepositado ? formatearDinero(gasto.montoDepositado, gasto.moneda) : '—'}
            </TableCell>
            {onEliminar ? (
              <TableCell className="text-right">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  className="text-muted-foreground hover:text-error"
                  aria-label={`Eliminar el gasto previsto «${gasto.concepto}»`}
                  onClick={() => onEliminar(gasto)}
                >
                  <Trash2Icon aria-hidden="true" />
                </Button>
              </TableCell>
            ) : null}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

const esquema = z.object({
  tipo: z.enum(TIPOS_GASTO_PREVISTO),
  concepto: z
    .string()
    .trim()
    .min(2, 'Indica el concepto')
    .max(LARGO_RENDICION_GASTO.concepto, `Máximo ${LARGO_RENDICION_GASTO.concepto} caracteres`),
  detalle: z
    .string()
    .trim()
    .max(LARGO_RENDICION_GASTO.detalle, `Máximo ${LARGO_RENDICION_GASTO.detalle} caracteres`),
  fecha: z.string().min(1, 'Indica la fecha prevista'),
  montoEstimado: z
    .string()
    .trim()
    .regex(/^\d{1,12}(\.\d{1,2})?$/, 'Un número con hasta 2 decimales, por ejemplo 125.50'),
  moneda: z.enum(['PEN', 'USD']),
  responsableId: z.string().nullable(),
});
type Valores = z.infer<typeof esquema>;

function FormularioPrevisto({
  servicio,
  onCerrar,
  onRegistrado,
}: {
  servicio: ServicioConEjecucion;
  onCerrar: () => void;
  onRegistrado: () => Promise<unknown>;
}) {
  const personal = usePersonalActivo();
  const [error, setError] = useState<string | null>(null);
  const form = useForm<Valores>({
    resolver: zodResolver(esquema),
    defaultValues: {
      tipo: 'OTRO',
      concepto: '',
      detalle: '',
      fecha: servicio.fechaProgramada?.slice(0, 10) ?? hoyISO(),
      montoEstimado: '',
      moneda: 'PEN',
      responsableId: null,
    },
  });
  const enviando = form.formState.isSubmitting;

  async function enviar(v: Valores) {
    setError(null);
    try {
      await registrarGastoPrevisto(servicio.id, {
        ...v,
        detalle: v.detalle || null,
        responsableId: v.responsableId ? Number(v.responsableId) : null,
      });
      toast.success('Gasto previsto registrado');
      onCerrar();
      await onRegistrado();
    } catch (causa) {
      setError(mensajeDeError(causa));
    }
  }

  return (
    <PantallaFormulario
      titulo="Registrar gasto previsto"
      descripcion="Es una previsión: no entra a la valorización. También aparece en el módulo Gastos, donde se le puede registrar el depósito."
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
          <div className="grid w-full max-w-6xl items-start gap-5 xl:grid-cols-2">
            <SeccionFormulario titulo="Qué se gastará">
              <FormField
                control={form.control}
                name="tipo"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Tipo de gasto</FormLabel>
                    <Select value={field.value} onValueChange={field.onChange} disabled={enviando}>
                      <FormControl>
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {TIPOS_GASTO_PREVISTO.map((tipo) => (
                          <SelectItem key={tipo} value={tipo}>
                            {NOMBRE_TIPO_GASTO[tipo]}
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
                name="concepto"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Concepto</FormLabel>
                    <FormControl>
                      <Input
                        required
                        list="gasto-previsto-conceptos"
                        maxLength={LARGO_RENDICION_GASTO.concepto}
                        disabled={enviando}
                        {...field}
                      />
                    </FormControl>
                    <datalist id="gasto-previsto-conceptos">
                      {CONCEPTOS_GASTO_SUGERIDOS.map((concepto) => (
                        <option key={concepto} value={concepto} />
                      ))}
                    </datalist>
                    <FormDescription>Elige uno de la lista o escribe otro.</FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="detalle"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Detalle (opcional)</FormLabel>
                    <FormControl>
                      <Input
                        maxLength={LARGO_RENDICION_GASTO.detalle}
                        disabled={enviando}
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </SeccionFormulario>

            <SeccionFormulario titulo="Monto y responsable">
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField
                  control={form.control}
                  name="montoEstimado"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Monto previsto</FormLabel>
                      <FormControl>
                        <Input
                          required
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
                  name="moneda"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Moneda</FormLabel>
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
                          <SelectItem value="PEN">Soles (S/)</SelectItem>
                          <SelectItem value="USD">Dólares (USD)</SelectItem>
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="fecha"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Fecha prevista</FormLabel>
                      <FormControl>
                        <Input type="date" required disabled={enviando} {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
              <FormField
                control={form.control}
                name="responsableId"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Responsable (opcional)</FormLabel>
                    <FormControl>
                      <BuscadorOpciones
                        opciones={(personal.data ?? []).map((p) => ({
                          valor: String(p.id),
                          etiqueta: `${p.nombres} ${p.apellidos}`.trim(),
                        }))}
                        valor={field.value}
                        onCambiar={field.onChange}
                        onBlur={field.onBlur}
                        disabled={enviando}
                        placeholder="Escribe un nombre"
                      />
                    </FormControl>
                    <FormDescription>Quien recibirá el dinero, si ya se sabe.</FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </SeccionFormulario>
          </div>

          <ErrorRaiz enPantalla>{error}</ErrorRaiz>
          <BarraAcciones enviando={enviando} textoConfirmar="Registrar gasto previsto" />
        </form>
      </Form>
    </PantallaFormulario>
  );
}
