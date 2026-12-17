import { zodResolver } from '@hookform/resolvers/zod';
import { LoaderCircleIcon } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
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
import { mensajeDeError } from '@/lib/api';
import { formatearFecha, redondearDecimal } from '@/lib/formato';

/**
 * Corrección de una vigencia ya registrada (tarifa de partida o precio de material, REQ-062):
 * monto, moneda, fecha de inicio y, en las tarifas, la referencia. Pide el motivo y envía solo
 * lo que cambió. Las reglas (vecinas, bitácora, roles) las vuelve a validar la API.
 */

type Moneda = 'USD' | 'PEN';

export interface VigenciaCorregible {
  id: number;
  monto: string;
  moneda: Moneda;
  vigenteDesde: string;
  vigenteHasta: string | null;
  referencia?: string | null;
}

/** Solo viajan los campos corregidos, con el motivo. */
export interface CorreccionVigencia {
  monto?: string;
  moneda?: Moneda;
  vigenteDesde?: string;
  referencia?: string | null;
  motivo: string;
}

/** Igual que `dinero()` de la API: hasta 10 enteros y 4 decimales. */
const DECIMAL_4 = /^\d{1,10}(\.\d{1,4})?$/;
const MAXIMO_MOTIVO = 300;

/** Suma días a un día calendario `AAAA-MM-DD` (en UTC, sin que la zona horaria lo corra). */
function sumarDias(dia: string, dias: number): string {
  const fecha = new Date(`${dia}T00:00:00.000Z`);
  fecha.setUTCDate(fecha.getUTCDate() + dias);
  return fecha.toISOString().slice(0, 10);
}

/** «12» y «12.0000» son el mismo monto: se comparan los dígitos, sin pasar por float. */
function mismoMonto(a: string, b: string): boolean {
  const x = redondearDecimal(a, 4);
  const y = redondearDecimal(b, 4);
  return x !== null && y !== null && x.entero === y.entero && x.fraccion === y.fraccion;
}

function crearEsquema(anterior: string | null, siguiente: string | null, etiquetaMonto: string) {
  return z.object({
    monto: z
      .string()
      .trim()
      .regex(
        DECIMAL_4,
        `Indica el ${etiquetaMonto.toLowerCase()}: un número con hasta 4 decimales`,
      ),
    moneda: z.enum(['USD', 'PEN']),
    vigenteDesde: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'Indica desde cuándo rige')
      .refine(
        (v) => anterior === null || v > anterior,
        `Debe ser posterior al ${formatearFecha(anterior)}, inicio de la vigencia anterior`,
      )
      .refine(
        (v) => siguiente === null || v < siguiente,
        `Debe ser anterior al ${formatearFecha(siguiente)}, inicio de la vigencia siguiente`,
      ),
    referencia: z.string().trim().max(160, 'Máximo 160 caracteres'),
    motivo: z
      .string()
      .trim()
      .min(3, 'Escribe el motivo (al menos 3 caracteres).')
      .max(MAXIMO_MOTIVO, `El motivo no puede pasar de ${MAXIMO_MOTIVO} caracteres.`),
  });
}
type Valores = z.infer<ReturnType<typeof crearEsquema>>;

interface CorregirVigenciaDialogProps {
  /** Vigencia a corregir; `null` cierra el diálogo. */
  vigencia: VigenciaCorregible | null;
  /**
   * Todas las vigencias de la partida o del material (en cualquier orden). De ahí salen la
   * anterior y la siguiente: el nuevo inicio debe quedar entre el inicio de ambas.
   */
  historial: readonly { id: number; vigenteDesde: string }[];
  titulo: string;
  /** Qué se corrige (código y descripción de la partida o del material). */
  descripcion: ReactNode;
  /** «Monto» en las tarifas, «Costo» en los precios. */
  etiquetaMonto?: string;
  /** Las tarifas tienen referencia (contrato o adenda); los precios no. */
  conReferencia?: boolean;
  onCerrar: () => void;
  /** Guarda la corrección. Si la promesa falla, el diálogo sigue abierto y avisa el error. */
  onGuardar: (correccion: CorreccionVigencia) => Promise<void>;
}

export function CorregirVigenciaDialog({
  vigencia,
  historial,
  titulo,
  descripcion,
  etiquetaMonto = 'Monto',
  conReferencia = false,
  onCerrar,
  onGuardar,
}: CorregirVigenciaDialogProps) {
  // Conserva la última vigencia para que el contenido no desaparezca mientras el diálogo se cierra.
  // Cada apertura monta un formulario nuevo: no arrastra lo escrito en la anterior.
  const [mostrada, setMostrada] = useState(vigencia);
  const [apertura, setApertura] = useState(0);
  if (vigencia && vigencia !== mostrada) {
    setMostrada(vigencia);
    setApertura((n) => n + 1);
  }
  const [enviando, setEnviando] = useState(false);

  // Por id y no por fecha: mientras se cierra tras guardar, el historial ya trae la fecha nueva.
  const vecinas = useMemo(() => {
    const ordenadas = [...historial].sort((a, b) => a.vigenteDesde.localeCompare(b.vigenteDesde));
    const i = mostrada ? ordenadas.findIndex((v) => v.id === mostrada.id) : -1;
    return {
      anterior: i > 0 ? (ordenadas[i - 1]?.vigenteDesde ?? null) : null,
      siguiente: i >= 0 ? (ordenadas[i + 1]?.vigenteDesde ?? null) : null,
    };
  }, [historial, mostrada]);

  return (
    <Dialog
      open={vigencia !== null}
      onOpenChange={(abierto) => (abierto || enviando ? undefined : onCerrar())}
    >
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{titulo}</DialogTitle>
          <DialogDescription>{descripcion}</DialogDescription>
        </DialogHeader>
        {mostrada ? (
          <FormularioCorreccion
            key={apertura}
            vigencia={mostrada}
            vecinas={vecinas}
            etiquetaMonto={etiquetaMonto}
            conReferencia={conReferencia}
            onEnviando={setEnviando}
            onCerrar={onCerrar}
            onGuardar={onGuardar}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function FormularioCorreccion({
  vigencia,
  vecinas,
  etiquetaMonto,
  conReferencia,
  onEnviando,
  onCerrar,
  onGuardar,
}: {
  vigencia: VigenciaCorregible;
  vecinas: { anterior: string | null; siguiente: string | null };
  etiquetaMonto: string;
  conReferencia: boolean;
  onEnviando: (enviando: boolean) => void;
  onCerrar: () => void;
  onGuardar: (correccion: CorreccionVigencia) => Promise<void>;
}) {
  const { anterior, siguiente } = vecinas;
  const esquema = useMemo(
    () => crearEsquema(anterior, siguiente, etiquetaMonto),
    [anterior, siguiente, etiquetaMonto],
  );
  const form = useForm<Valores>({
    resolver: zodResolver(esquema),
    defaultValues: {
      monto: vigencia.monto,
      moneda: vigencia.moneda,
      vigenteDesde: vigencia.vigenteDesde,
      referencia: vigencia.referencia ?? '',
      motivo: '',
    },
  });
  const enviando = form.formState.isSubmitting;
  const errorGeneral = form.formState.errors.root?.message;

  async function enviar(v: Valores) {
    const correccion: CorreccionVigencia = { motivo: v.motivo };
    if (!mismoMonto(v.monto, vigencia.monto)) correccion.monto = v.monto;
    if (v.moneda !== vigencia.moneda) correccion.moneda = v.moneda;
    if (v.vigenteDesde !== vigencia.vigenteDesde) correccion.vigenteDesde = v.vigenteDesde;
    if (conReferencia && (v.referencia || null) !== (vigencia.referencia ?? null)) {
      correccion.referencia = v.referencia || null;
    }
    if (Object.keys(correccion).length === 1) {
      form.setError('root', {
        message: `No cambiaste ningún dato: corrige el ${etiquetaMonto.toLowerCase()}, la moneda o la fecha de inicio.`,
      });
      return;
    }
    onEnviando(true);
    try {
      await onGuardar(correccion);
      onCerrar();
    } catch (error) {
      toast.error(mensajeDeError(error));
    } finally {
      onEnviando(false);
    }
  }

  const rango =
    anterior && siguiente
      ? `Entre el ${formatearFecha(sumarDias(anterior, 1))} y el ${formatearFecha(sumarDias(siguiente, -1))}.`
      : anterior
        ? `Desde el ${formatearFecha(sumarDias(anterior, 1))}.`
        : siguiente
          ? `Hasta el ${formatearFecha(sumarDias(siguiente, -1))}.`
          : null;

  return (
    <Form {...form}>
      <form
        onSubmit={(evento) => void form.handleSubmit(enviar)(evento)}
        noValidate
        className="flex flex-col gap-4"
        aria-label="Corregir vigencia"
      >
        <p className="rounded-md bg-muted px-3 py-2 text-sm text-muted-foreground">
          Corrige un dato mal cargado. Lo ya valorizado conserva el precio con que se calculó y la
          corrección queda en la bitácora con el motivo.
        </p>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField
            control={form.control}
            name="monto"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{etiquetaMonto}</FormLabel>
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
          <FormField
            control={form.control}
            name="moneda"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Moneda</FormLabel>
                <Select value={field.value} onValueChange={field.onChange} disabled={enviando}>
                  <FormControl>
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                  </FormControl>
                  <SelectContent>
                    <SelectItem value="USD">USD</SelectItem>
                    <SelectItem value="PEN">PEN</SelectItem>
                  </SelectContent>
                </Select>
                <FormMessage />
              </FormItem>
            )}
          />
        </div>
        <div className={conReferencia ? 'grid gap-4 sm:grid-cols-2' : 'grid gap-4'}>
          <FormField
            control={form.control}
            name="vigenteDesde"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Vigente desde</FormLabel>
                <FormControl>
                  <Input
                    type="date"
                    required
                    min={anterior ? sumarDias(anterior, 1) : undefined}
                    max={siguiente ? sumarDias(siguiente, -1) : undefined}
                    disabled={enviando}
                    {...field}
                  />
                </FormControl>
                <FormDescription>
                  {rango ? `${rango} ` : ''}
                  {anterior ? 'La vigencia anterior se cierra el día previo.' : null}
                </FormDescription>
                <FormMessage />
              </FormItem>
            )}
          />
          {conReferencia ? (
            <FormField
              control={form.control}
              name="referencia"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Referencia (opcional)</FormLabel>
                  <FormControl>
                    <Input
                      autoComplete="off"
                      placeholder="Contrato o adenda"
                      maxLength={160}
                      disabled={enviando}
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          ) : null}
        </div>
        <FormField
          control={form.control}
          name="motivo"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Motivo de la corrección</FormLabel>
              <FormControl>
                <Textarea
                  rows={3}
                  maxLength={MAXIMO_MOTIVO}
                  required
                  disabled={enviando}
                  {...field}
                />
              </FormControl>
              <FormDescription>Obligatorio. Lo verá quien revise la bitácora.</FormDescription>
              <FormMessage />
            </FormItem>
          )}
        />
        {errorGeneral ? (
          <p role="alert" className="rounded-md bg-error-fondo px-3 py-2 text-sm text-error">
            {errorGeneral}
          </p>
        ) : null}
        <DialogFooter className="mt-1">
          <Button type="button" variant="outline" disabled={enviando} onClick={onCerrar}>
            Cancelar
          </Button>
          <Button type="submit" disabled={enviando}>
            {enviando ? <LoaderCircleIcon className="animate-spin" aria-hidden="true" /> : null}
            Guardar corrección
          </Button>
        </DialogFooter>
      </form>
    </Form>
  );
}
