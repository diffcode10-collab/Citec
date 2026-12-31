import { useQueryClient } from '@tanstack/react-query';
import { CheckIcon, CircleCheckIcon, ClockIcon, LoaderCircleIcon, UndoIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { MotivoDialog } from '@/components/motivo-dialog';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { mensajeDeError } from '@/lib/api';
import { obtenerArchivo } from '@/lib/archivos';
import {
  aprobarInformeCampo,
  devolverInformeCampo,
  refrescarServicio,
  useInformeCampo,
  type EnvioInforme,
  type FotoInforme,
  type PuntoInforme,
} from '@/lib/ejecucion';
import { formatearFechaHora } from '@/lib/formato';
import { cn } from '@/lib/utils';
import { ErrorRaiz, Seccion } from './comun';

const NOMBRE_MOMENTO = { ANTES: 'Antes', DESPUES: 'Después' } as const;

/**
 * Informe que la cuadrilla llena desde la app: fotos con su descripción, punto por punto, y el OK
 * del analista que permite cerrar el servicio (REQ-151). Sin nada recibido no se muestra.
 */
export function InformeDeCampo({ servicioId }: { servicioId: number }) {
  const consulta = useInformeCampo(servicioId);
  const [ampliada, setAmpliada] = useState<{ foto: FotoInforme; punto: string } | null>(null);
  if (consulta.isError) {
    return (
      <Seccion titulo="Informe de campo">
        <ErrorRaiz>{mensajeDeError(consulta.error)}</ErrorRaiz>
      </Seccion>
    );
  }
  const informe = consulta.data;
  const puntos = informe?.puntos.filter((p) => p.fotos.length > 0 || p.verificado) ?? [];
  if (!informe || (informe.envios.length === 0 && puntos.length === 0)) return null;
  const faltan = informe.puntos.filter((p) => p.falta);

  return (
    <Seccion
      titulo="Informe de campo"
      descripcion="Lo que la cuadrilla llena desde la app. Pasa solo al Acta de liquidación."
    >
      <RespuestaDelInforme servicioId={servicioId} />
      {faltan.length > 0 ? (
        <p className="text-sm text-advertencia">
          Falta por recibir: {faltan.map((p) => p.descripcion).join(', ')}.
        </p>
      ) : null}
      {puntos.length > 0 ? (
        <ol className="flex flex-col divide-y rounded-md border">
          {puntos.map((punto) => (
            <Punto
              key={punto.clave}
              servicioId={servicioId}
              punto={punto}
              onAmpliar={(foto) => setAmpliada({ foto, punto: punto.descripcion })}
            />
          ))}
        </ol>
      ) : null}
      {informe.envios.length > 1 ? <EnviosAnteriores envios={informe.envios.slice(1)} /> : null}
      <Dialog open={ampliada !== null} onOpenChange={(abierto) => !abierto && setAmpliada(null)}>
        <DialogContent className="sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>{ampliada?.punto}</DialogTitle>
            <DialogDescription>{ampliada ? pieDe(ampliada.foto) : null}</DialogDescription>
          </DialogHeader>
          {ampliada ? (
            <FotoDelInforme
              servicioId={servicioId}
              foto={ampliada.foto}
              className="max-h-[70dvh] min-h-64 w-full rounded-md object-contain"
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </Seccion>
  );
}

/**
 * En qué va el informe y, para el analista y Coordinación, darle el OK o devolverlo. Se usa en la
 * ficha del servicio y en el Acta de liquidación. Sin envíos no se muestra.
 */
export function RespuestaDelInforme({
  servicioId,
  className,
}: {
  servicioId: number;
  className?: string;
}) {
  const queryClient = useQueryClient();
  const informe = useInformeCampo(servicioId).data;
  const [ocupado, setOcupado] = useState(false);
  const [devolviendo, setDevolviendo] = useState(false);
  const envio = informe?.envios[0];
  if (!informe || !envio) return null;

  async function resolver(accion: () => Promise<unknown>, hecho: string) {
    setOcupado(true);
    try {
      await accion();
      toast.success(hecho);
    } catch (error) {
      toast.error(mensajeDeError(error));
      throw error;
    } finally {
      // También si falla: otra persona pudo responder primero.
      await Promise.all([
        refrescarServicio(queryClient, servicioId),
        queryClient.invalidateQueries({ queryKey: ['avisos'] }),
      ]);
      setOcupado(false);
    }
  }

  const { Icono, color, titulo, detalle } = estadoDelEnvio(envio);
  return (
    <div
      className={cn(
        'flex flex-wrap items-center justify-between gap-x-4 gap-y-3 rounded-md px-4 py-3 text-sm',
        color,
        className,
      )}
    >
      <div className="flex min-w-0 flex-1 basis-72 gap-2">
        <Icono aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
        <div className="min-w-0">
          <p className="font-medium">{titulo}</p>
          {detalle.map((linea) => (
            <p key={linea}>{linea}</p>
          ))}
        </div>
      </div>
      {informe.puedeResolver ? (
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="text-foreground"
            disabled={ocupado}
            onClick={() => setDevolviendo(true)}
          >
            <UndoIcon aria-hidden="true" />
            Devolver
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={ocupado}
            onClick={() =>
              void resolver(() => aprobarInformeCampo(envio.id), 'Informe aprobado').catch(
                () => undefined,
              )
            }
          >
            {ocupado ? (
              <LoaderCircleIcon className="animate-spin" aria-hidden="true" />
            ) : (
              <CheckIcon aria-hidden="true" />
            )}
            {envio.okInternoDe ? 'Confirmar el OK' : 'Dar el OK'}
          </Button>
        </div>
      ) : null}
      <MotivoDialog
        abierto={devolviendo}
        onAbiertoChange={setDevolviendo}
        titulo="Devolver el informe"
        descripcion="La cuadrilla lo verá en la app, lo corregirá y lo enviará de nuevo."
        etiqueta="Qué hay que corregir"
        textoConfirmar="Devolver"
        destructivo={false}
        onConfirmar={(motivo) =>
          resolver(() => devolverInformeCampo(envio.id, motivo), 'Informe devuelto a la cuadrilla')
        }
      />
    </div>
  );
}

function estadoDelEnvio(envio: EnvioInforme) {
  const enviado = `Lo envió ${envio.enviadoPor.nombre} el ${formatearFechaHora(envio.enviadoEn)}.`;
  const interno = envio.okInternoDe
    ? `Sin señal, ${envio.okInternoPor?.nombre ?? 'el técnico'} registró el OK de ${envio.okInternoDe} el ${formatearFechaHora(envio.okInternoEn)}.`
    : null;
  const lineas = (...textos: (string | null)[]) => textos.filter((t): t is string => t !== null);
  if (envio.estado === 'APROBADO') {
    return {
      Icono: CircleCheckIcon,
      color: 'bg-exito-fondo text-exito',
      titulo: `${envio.resueltoPor?.nombre ?? 'El analista'} dio el OK el ${formatearFechaHora(envio.resueltoEn)}`,
      detalle: lineas(enviado, interno),
    };
  }
  if (envio.estado === 'DEVUELTO') {
    return {
      Icono: UndoIcon,
      color: 'bg-info-fondo text-info',
      titulo: `Devuelto por ${envio.resueltoPor?.nombre ?? 'el analista'} el ${formatearFechaHora(envio.resueltoEn)}`,
      detalle: lineas(`Por corregir: ${envio.nota}`, 'La cuadrilla lo verá en la app.'),
    };
  }
  return {
    Icono: ClockIcon,
    color: 'bg-advertencia-fondo text-advertencia',
    titulo: interno ? 'Validado sin señal: falta confirmarlo' : 'Espera el OK del analista',
    detalle: lineas(enviado, interno ?? 'La cuadrilla no puede cerrar el servicio sin el OK.'),
  };
}

function EnviosAnteriores({ envios }: { envios: EnvioInforme[] }) {
  return (
    <details className="text-sm">
      <summary className="cursor-pointer text-muted-foreground hover:text-foreground">
        Envíos anteriores ({envios.length})
      </summary>
      <ul className="mt-2 flex flex-col gap-1 pl-4">
        {envios.map((envio) => (
          <li key={envio.id}>
            {envio.enviadoPor.nombre} lo envió el {formatearFechaHora(envio.enviadoEn)}.{' '}
            {envio.resueltoPor?.nombre} lo devolvió: {envio.nota}
          </li>
        ))}
      </ul>
    </details>
  );
}

/** «Válvula nueva · Marco Demo · 31/12/2026 10:20» */
function pieDe(foto: FotoInforme): string {
  return [foto.descripcion, foto.por, foto.tomadaEn ? formatearFechaHora(foto.tomadaEn) : null]
    .filter(Boolean)
    .join(' · ');
}

function Punto({
  servicioId,
  punto,
  onAmpliar,
}: {
  servicioId: number;
  punto: PuntoInforme;
  onAmpliar: (foto: FotoInforme) => void;
}) {
  return (
    <li className="flex flex-col gap-2 px-3 py-3 text-sm">
      <p className="flex flex-wrap items-baseline gap-x-2">
        <span className="font-medium">{punto.descripcion}</span>
        {punto.agregado ? (
          <span className="text-xs text-muted-foreground">Agregado por la cuadrilla</span>
        ) : null}
        {punto.verificado ? <span className="text-xs text-exito">Video verificado</span> : null}
      </p>
      {punto.fotos.length > 0 ? (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(9rem,45%),1fr))] gap-3">
          {punto.fotos.map((foto, i) => (
            <li key={foto.adjuntoId} className="min-w-0">
              <button
                type="button"
                className="relative block aspect-[4/3] w-full overflow-hidden rounded-md border bg-muted focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
                aria-label={`Ampliar la foto ${i + 1} de ${punto.descripcion}`}
                onClick={() => onAmpliar(foto)}
              >
                <FotoDelInforme
                  servicioId={servicioId}
                  foto={foto}
                  className="size-full object-cover"
                />
                {foto.momento ? (
                  <span className="absolute bottom-1 left-1 rounded-sm bg-background/90 px-1.5 py-0.5 text-xs font-medium text-foreground">
                    {NOMBRE_MOMENTO[foto.momento]}
                  </span>
                ) : null}
              </button>
              {foto.descripcion ? (
                <p className="mt-1 text-xs break-words">{foto.descripcion}</p>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}

/** Foto protegida (se trae con el token). Recién se descarga al acercarse a la pantalla. */
function FotoDelInforme({
  servicioId,
  foto,
  className,
}: {
  servicioId: number;
  foto: FotoInforme;
  className: string;
}) {
  const marco = useRef<HTMLSpanElement>(null);
  const [cerca, setCerca] = useState(() => !('IntersectionObserver' in window));
  const [url, setUrl] = useState<string | null>(null);
  const [fallo, setFallo] = useState(false);

  useEffect(() => {
    if (cerca || !marco.current) return undefined;
    const observador = new IntersectionObserver(
      ([entrada]) => entrada?.isIntersecting && setCerca(true),
      { rootMargin: '200px' },
    );
    observador.observe(marco.current);
    return () => observador.disconnect();
  }, [cerca]);

  useEffect(() => {
    if (!cerca) return undefined;
    let vigente = true;
    let creada: string | null = null;
    obtenerArchivo(`/servicios/${servicioId}/informe-campo/fotos/${foto.adjuntoId}`)
      .then((blob) => {
        if (!vigente) return;
        creada = URL.createObjectURL(blob);
        setUrl(creada);
      })
      .catch(() => (vigente ? setFallo(true) : undefined));
    return () => {
      vigente = false;
      if (creada) URL.revokeObjectURL(creada);
    };
  }, [cerca, servicioId, foto.adjuntoId]);

  if (url)
    return <img src={url} alt={foto.descripcion ?? 'Foto del informe'} className={className} />;
  return (
    <span ref={marco} className={cn('block', className)}>
      {fallo ? (
        <span className="flex size-full items-center justify-center p-2 text-center text-xs text-muted-foreground">
          No se pudo cargar la foto
        </span>
      ) : (
        <Skeleton className="size-full" />
      )}
    </span>
  );
}
