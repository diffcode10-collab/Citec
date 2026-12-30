import { avisoDeUbicacion, type UbicacionRegistrada } from '@citec/shared';
import { TriangleAlertIcon } from 'lucide-react';

/** REQ-132: la ubicación cae fuera del Perú o lejos de la que tiene Solgas. */
export function AvisoUbicacion({
  registrada,
  solgas,
}: {
  registrada: UbicacionRegistrada | null | undefined;
  solgas: UbicacionRegistrada | null | undefined;
}) {
  const aviso = avisoDeUbicacion(registrada, solgas);
  if (!aviso) return null;
  return (
    <p className="flex items-start gap-2 text-sm text-advertencia">
      <TriangleAlertIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      {aviso}
    </p>
  );
}
