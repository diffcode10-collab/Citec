import { ReceiptTextIcon } from 'lucide-react';
import { PestanaPendiente } from './pestana-pendiente';

/**
 * Pestaña «Valorización» de la ficha del servicio: versiones, montos y diferencias.
 * Por ahora es un estado vacío; la construye la siguiente entrega. La prevalorización
 * sigue en su propia ruta (`/servicios/$servicioId/prevalorizacion`).
 */
export function PestanaValorizacion({ servicioId }: { servicioId: number }) {
  return (
    <section aria-label="Valorización" data-servicio-id={servicioId}>
      <PestanaPendiente
        icono={ReceiptTextIcon}
        titulo="Valorización del servicio"
        descripcion="Aquí se verán las versiones (preliminar, final, presentada y aprobada) y sus diferencias."
      />
    </section>
  );
}
