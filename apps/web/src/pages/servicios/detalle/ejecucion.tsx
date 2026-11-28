import { HardHatIcon } from 'lucide-react';
import { PestanaPendiente } from './pestana-pendiente';

/**
 * Pestaña «Ejecución» de la ficha del servicio: inicio, culminación y responsable.
 * Por ahora es un estado vacío; la construye la siguiente entrega.
 */
export function PestanaEjecucion({ servicioId }: { servicioId: number }) {
  return (
    <section aria-label="Ejecución" data-servicio-id={servicioId}>
      <PestanaPendiente
        icono={HardHatIcon}
        titulo="Ejecución del servicio"
        descripcion="Aquí se registrarán el inicio, la culminación y quién responde por la valorización."
      />
    </section>
  );
}
