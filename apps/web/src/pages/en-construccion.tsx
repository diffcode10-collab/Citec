import { ConstructionIcon } from 'lucide-react';
import { PageHeader } from '@/components/page-header';

/** Página provisional: reserva la ruta y el título hasta que llegue su requerimiento. */
export function EnConstruccion({ titulo }: { titulo: string }) {
  return (
    <>
      <PageHeader titulo={titulo} />
      <div className="flex items-start gap-3 rounded-md border border-dashed bg-muted px-4 py-5">
        <ConstructionIcon
          aria-hidden="true"
          className="mt-0.5 size-5 shrink-0 text-muted-foreground"
        />
        <div>
          <p className="font-medium text-foreground">En construcción</p>
          <p className="mt-0.5 text-muted-foreground">
            Esta pantalla todavía no está disponible. Se habilitará en una próxima entrega.
          </p>
        </div>
      </div>
    </>
  );
}
