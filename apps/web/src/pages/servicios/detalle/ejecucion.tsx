import { Skeleton } from '@/components/ui/skeleton';
import { mensajeDeError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { puedeOperar, puedeVerMontos } from '@/lib/permisos';
import { useServicio } from '../servicio-comun';
import { Adicionales } from './ejecucion/adicionales';
import { Documentos } from './ejecucion/documentos';
import { GastosPrevistos } from './ejecucion/gastos-previstos';
import { InformeDeCampo } from './ejecucion/informe-campo';
import { InicioCulminacion, type ServicioConEjecucion } from './ejecucion/inicio-culminacion';
import { RegistroDiario } from './ejecucion/registro-diario';
import { NovedadesDeCampo } from './ejecucion/novedades-campo';
import { TrabajosDeCampo } from './ejecucion/trabajos-campo';

/**
 * Pestaña «Ejecución» de la ficha del servicio: inicio y culminación con el plazo de
 * valorización (REQ-027, regla R3), el informe de campo con el OK del analista (REQ-151), lo que el líder informó desde la app (REQ-104, REQ-105), registro diario de lo realizado y gastado (REQ-058),
 * los gastos que se anticipan antes de ejecutar (REQ-140), documentos de sustento (REQ-029) y adicionales con su sustento obligatorio (REQ-028, regla R2).
 * Comparte la consulta `['servicio', id]` con la ficha.
 */
export function PestanaEjecucion({ servicioId }: { servicioId: number }) {
  const { usuario } = useAuth();
  const operar = puedeOperar(usuario?.rol);
  // El registro diario lleva costos: el SOMA no ve montos (REQ-056).
  const verMontos = puedeVerMontos(usuario?.rol);
  const consulta = useServicio(servicioId);
  const servicio = consulta.data as ServicioConEjecucion | undefined;

  if (consulta.isError) {
    return (
      <div role="alert" className="rounded-md bg-error-fondo px-4 py-3 text-sm text-error">
        {mensajeDeError(consulta.error)}
      </div>
    );
  }

  if (!servicio) {
    return (
      <div className="flex flex-col gap-3" aria-busy="true">
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-32 w-full" />
      </div>
    );
  }

  const anulado = servicio.anuladoEn !== null;

  return (
    <div className="flex flex-col gap-6">
      <InicioCulminacion servicio={servicio} operar={operar} />
      <InformeDeCampo servicioId={servicio.id} />
      <NovedadesDeCampo servicioId={servicio.id} puedeAtender={operar && !anulado} />
      <TrabajosDeCampo servicioId={servicio.id} />
      {verMontos ? <GastosPrevistos servicio={servicio} operar={operar} /> : null}
      {verMontos ? <RegistroDiario servicio={servicio} operar={operar} /> : null}
      <Documentos servicioId={servicio.id} operar={operar} anulado={anulado} />
      <Adicionales servicioId={servicio.id} operar={operar} anulado={anulado} />
    </div>
  );
}
