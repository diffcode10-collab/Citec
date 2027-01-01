import type { useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import {
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { mensajeDeError } from '@/lib/api';
import type { CatalogoItem } from '@/lib/datos';
import { esErrorR1 } from '@/lib/ejecucion';

/** Piezas que comparten los formularios de las acciones sobre un servicio. */

/** Error de la API para mostrar en el formulario; `r1` si falta la prevalorización (regla R1). */
export interface ErrorAccion {
  mensaje: string;
  r1: boolean;
}

export function errorDeAccion(error: unknown): ErrorAccion {
  return { mensaje: mensajeDeError(error), r1: esErrorR1(error) };
}

/** Refresca la bolsa y la ficha del servicio tras un cambio. */
export async function refrescar(queryClient: ReturnType<typeof useQueryClient>, id: number) {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: ['servicios'] }),
    queryClient.invalidateQueries({ queryKey: ['servicio', id] }),
    queryClient.invalidateQueries({ queryKey: ['programacion'] }),
    queryClient.invalidateQueries({ queryKey: ['alertas'] }),
  ]);
}

// ───────────── Selector de motivo (catálogo) ─────────────

export function SelectMotivo({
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

export function CampoComentario({ disabled }: { disabled: boolean }) {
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

/** Error de la API. Si falta la prevalorización (regla R1), enlaza a ella. */
export function ErrorRaiz({
  error,
  servicioId,
}: {
  error: ErrorAccion | null;
  servicioId: number;
}) {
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
