import { zodResolver } from '@hookform/resolvers/zod';
import { LoaderCircleIcon } from 'lucide-react';
import { useEffect, type ReactNode } from 'react';
import { useForm } from 'react-hook-form';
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
import { Textarea } from '@/components/ui/textarea';

const MAXIMO = 500;

const esquema = z.object({
  motivo: z
    .string()
    .trim()
    .min(3, 'Escribe el motivo (al menos 3 caracteres).')
    .max(MAXIMO, `El motivo no puede pasar de ${MAXIMO} caracteres.`),
});

type Valores = z.infer<typeof esquema>;

interface MotivoDialogProps {
  abierto: boolean;
  onAbiertoChange: (abierto: boolean) => void;
  titulo?: string;
  /** Qué se va a anular y qué consecuencia tiene. */
  descripcion?: ReactNode;
  etiqueta?: string;
  textoConfirmar?: string;
  /** Botón rojo. Por defecto `true` (anular). Ponlo en `false` para acciones no destructivas. */
  destructivo?: boolean;
  /** Recibe el motivo ya recortado. Si la promesa falla, el diálogo sigue abierto. */
  onConfirmar: (motivo: string) => void | Promise<void>;
}

/**
 * Pide un motivo obligatorio antes de anular. En CITEC nada se borra:
 * se anula con motivo y queda en la bitácora.
 */
export function MotivoDialog({
  abierto,
  onAbiertoChange,
  titulo = 'Anular registro',
  descripcion = 'El registro no se borra: queda anulado y el motivo se guarda en la bitácora.',
  etiqueta = 'Motivo',
  textoConfirmar = 'Anular',
  destructivo = true,
  onConfirmar,
}: MotivoDialogProps) {
  const form = useForm<Valores>({
    resolver: zodResolver(esquema),
    defaultValues: { motivo: '' },
  });
  const enviando = form.formState.isSubmitting;

  useEffect(() => {
    if (!abierto) form.reset({ motivo: '' });
  }, [abierto, form]);

  async function enviar({ motivo }: Valores) {
    try {
      await onConfirmar(motivo);
      onAbiertoChange(false);
    } catch {
      // El error lo informa quien llama; el diálogo conserva lo escrito.
    }
  }

  return (
    <Dialog
      open={abierto}
      onOpenChange={(valor) => (enviando ? undefined : onAbiertoChange(valor))}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{titulo}</DialogTitle>
          {descripcion ? <DialogDescription>{descripcion}</DialogDescription> : null}
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={(evento) => void form.handleSubmit(enviar)(evento)} noValidate>
            <FormField
              control={form.control}
              name="motivo"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{etiqueta}</FormLabel>
                  <FormControl>
                    <Textarea rows={3} maxLength={MAXIMO} required disabled={enviando} {...field} />
                  </FormControl>
                  <FormDescription>Obligatorio. Lo verá quien revise la bitácora.</FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <DialogFooter className="mt-5">
              <Button
                type="button"
                variant="outline"
                disabled={enviando}
                onClick={() => onAbiertoChange(false)}
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                variant={destructivo ? 'destructive' : 'default'}
                disabled={enviando}
              >
                {enviando ? <LoaderCircleIcon className="animate-spin" aria-hidden="true" /> : null}
                {textoConfirmar}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
