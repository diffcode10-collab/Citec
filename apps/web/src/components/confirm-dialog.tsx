import { LoaderCircleIcon } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

interface ConfirmDialogProps {
  abierto: boolean;
  onAbiertoChange: (abierto: boolean) => void;
  titulo: string;
  descripcion?: ReactNode;
  /** El botón nombra la acción («Guardar cambios», «Cerrar servicio»), no «Aceptar». */
  textoConfirmar?: string;
  textoCancelar?: string;
  /** Botón rojo para acciones que no se pueden deshacer. */
  destructivo?: boolean;
  /** Si devuelve una promesa, el diálogo espera y se cierra solo cuando termina bien. */
  onConfirmar: () => void | Promise<void>;
}

export function ConfirmDialog({
  abierto,
  onAbiertoChange,
  titulo,
  descripcion,
  textoConfirmar = 'Confirmar',
  textoCancelar = 'Cancelar',
  destructivo = false,
  onConfirmar,
}: ConfirmDialogProps) {
  const [enviando, setEnviando] = useState(false);

  async function confirmar() {
    setEnviando(true);
    try {
      await onConfirmar();
      onAbiertoChange(false);
    } catch {
      // El error lo informa quien llama (por ejemplo, con un toast); el diálogo sigue abierto.
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Dialog
      open={abierto}
      onOpenChange={(valor) => (enviando ? undefined : onAbiertoChange(valor))}
    >
      <DialogContent role="alertdialog" showCloseButton={false} className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{titulo}</DialogTitle>
          {descripcion ? <DialogDescription>{descripcion}</DialogDescription> : null}
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" disabled={enviando} onClick={() => onAbiertoChange(false)}>
            {textoCancelar}
          </Button>
          <Button
            variant={destructivo ? 'destructive' : 'default'}
            disabled={enviando}
            onClick={() => void confirmar()}
          >
            {enviando ? <LoaderCircleIcon className="animate-spin" aria-hidden="true" /> : null}
            {textoConfirmar}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
