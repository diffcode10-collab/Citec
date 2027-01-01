import type { AvisoActa } from '@citec/shared';
import { TriangleAlertIcon } from 'lucide-react';

/** Lo que conviene revisar antes de enviar el acta (REQ-154): se ve siempre y no detiene nada. */
export function AvisosDelActa({ avisos }: { avisos: AvisoActa[] }) {
  if (avisos.length === 0) return null;
  return (
    <section
      aria-label="Avisos del acta"
      className="mb-4 flex items-start gap-3 rounded-md border bg-card border-advertencia px-4 py-3 text-sm"
    >
      <TriangleAlertIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-advertencia" />
      <div className="grid min-w-0 gap-2">
        <h2 className="font-medium">Revisa antes de enviar el acta a Solgas</h2>
        <ul className="grid gap-2">
          {avisos.map((aviso) => (
            <li key={aviso.tipo}>
              {aviso.texto}
              <ul className="mt-0.5 list-disc pl-5 text-muted-foreground">
                {aviso.detalle.map((linea, i) => (
                  <li key={i} className="break-words">
                    {linea}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
        <p className="text-xs text-muted-foreground">
          Según lo último guardado. No impide generar el PDF.
        </p>
      </div>
    </section>
  );
}
