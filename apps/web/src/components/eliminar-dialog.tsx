import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { MotivoDialog } from '@/components/motivo-dialog';
import { api, mensajeDeError } from '@/lib/api';

/** Lo que se va a eliminar: la ruta de la API y cómo se nombra en el diálogo. */
export interface ObjetivoEliminar {
  /** Ruta `POST` que elimina (por ejemplo, `/materiales/12/eliminar`). */
  ruta: string;
  /** Cómo se identifica en el texto: «el material MAT-001». */
  nombre: string;
}

interface EliminarDialogProps {
  objetivo: ObjetivoEliminar | null;
  /** Título del diálogo: «Eliminar material». */
  titulo: string;
  /** Qué hacer con lo que sí tiene historia: «inactívalo» / «anúlalo». */
  alternativa: string;
  /** Mensaje de confirmación: «Material eliminado». */
  mensajeExito: string;
  /** Claves de consulta que se refrescan al eliminar. */
  consultas: readonly (readonly unknown[])[];
  onCerrar: () => void;
  onEliminado?: () => void;
}

/**
 * Elimina un registro que nunca se usó (REQ-094), con motivo. El servidor decide si se puede:
 * si el registro tiene historia responde con el detalle y el diálogo sigue abierto.
 */
export function EliminarDialog({
  objetivo,
  titulo,
  alternativa,
  mensajeExito,
  consultas,
  onCerrar,
  onEliminado,
}: EliminarDialogProps) {
  const queryClient = useQueryClient();

  async function eliminar(motivo: string) {
    if (!objetivo) return;
    try {
      await api.post(objetivo.ruta, { motivo });
    } catch (error) {
      toast.error(mensajeDeError(error));
      throw error;
    }
    toast.success(mensajeExito);
    await Promise.all(
      consultas.map((queryKey) => queryClient.invalidateQueries({ queryKey: [...queryKey] })),
    );
    onEliminado?.();
    onCerrar();
  }

  return (
    <MotivoDialog
      abierto={objetivo !== null}
      onAbiertoChange={(abierto) => (abierto ? undefined : onCerrar())}
      titulo={titulo}
      descripcion={
        objetivo
          ? `Se eliminará ${objetivo.nombre} de forma definitiva. Solo se puede si nunca se usó; si ya tiene historia, ${alternativa}. El motivo queda en la bitácora.`
          : undefined
      }
      etiqueta="Motivo de la eliminación"
      textoConfirmar="Eliminar"
      onConfirmar={eliminar}
    />
  );
}
