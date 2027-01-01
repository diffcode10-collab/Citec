import type { LucideIcon } from 'lucide-react';

/** Estado vacío de una pestaña de la ficha que llega en la siguiente entrega. */
export function PestanaPendiente({
  icono: Icono,
  titulo,
  descripcion,
}: {
  icono: LucideIcon;
  titulo: string;
  descripcion: string;
}) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-md border bg-card border-dashed px-6 py-12 text-center">
      <Icono aria-hidden="true" className="size-6 text-muted-foreground" />
      <p className="font-medium">{titulo}</p>
      <p className="max-w-[55ch] text-sm text-muted-foreground">{descripcion}</p>
      <p className="text-sm text-muted-foreground">Disponible en la siguiente entrega.</p>
    </div>
  );
}
