import { NOMBRE_CATEGORIA_MOTIVO } from '@citec/shared';
import { z } from 'zod';
import {
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Textarea } from '@/components/ui/textarea';
import type { CatalogoItem } from '@/lib/datos';

/**
 * Plan de acción al reprogramar (REQ-064): la acción tomada o el compromiso es obligatoria y el
 * motivo elegido muestra su plan (categoría, responsable, acción sugerida y plazo). Lo usan
 * «Reprogramar servicio» y «Reprogramar día». La API valida lo mismo.
 */

export const MAX_ACCION_TOMADA = 500;

/** Mismas reglas que la API: de 3 a 500 caracteres, sin contar espacios a los lados. */
export const esquemaAccionTomada = z
  .string()
  .trim()
  .min(3, 'Indica la acción tomada o el compromiso')
  .max(MAX_ACCION_TOMADA, `Máximo ${MAX_ACCION_TOMADA} caracteres`);

/** Campo «Acción tomada o compromiso» del formulario (nombre `accionTomada`). */
export function CampoAccionTomada({ disabled }: { disabled: boolean }) {
  return (
    <FormField
      name="accionTomada"
      render={({ field }) => (
        <FormItem>
          <FormLabel>Acción tomada o compromiso</FormLabel>
          <FormControl>
            <Textarea
              rows={2}
              maxLength={MAX_ACCION_TOMADA}
              required
              disabled={disabled}
              placeholder="Por ejemplo: el cliente confirmó la nueva fecha por teléfono"
              {...field}
            />
          </FormControl>
          <FormDescription>
            Obligatoria. Qué se hizo o qué se acordó para cumplir la nueva fecha; queda en el
            historial y en el plan de acción.
          </FormDescription>
          <FormMessage />
        </FormItem>
      )}
    />
  );
}

const textoDias = (dias: number) => `${dias} ${dias === 1 ? 'día' : 'días'}`;

/**
 * Plan del motivo elegido, como guía para quien reprograma. Se anuncia al cambiar el motivo.
 * Sin motivo elegido no muestra nada.
 */
export function PlanDelMotivo({ motivo }: { motivo: CatalogoItem | undefined }) {
  return (
    <div aria-live="polite" className="empty:hidden">
      {motivo ? (
        motivo.accion ? (
          <div className="rounded-md bg-muted px-3 py-2 text-sm">
            <p className="font-medium">
              {NOMBRE_CATEGORIA_MOTIVO[motivo.accion.categoria]} · {motivo.accion.responsable}
            </p>
            <p className="mt-0.5">{motivo.accion.accionSugerida}</p>
            <p className="mt-0.5 text-muted-foreground">
              Plazo para reprogramar: {textoDias(motivo.accion.plazoDias)} desde la fecha que se
              mueve.
            </p>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">
            Este motivo aún no tiene plan de acción. Se configura en Maestros → Catálogos.
          </p>
        )
      ) : null}
    </div>
  );
}
