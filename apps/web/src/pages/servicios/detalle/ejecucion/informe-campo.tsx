import { NOMBRE_ESTADO_DIA } from '@citec/shared';
import { useQueryClient } from '@tanstack/react-query';
import {
  CheckIcon,
  ChevronRightIcon,
  CircleCheckIcon,
  ClockIcon,
  LoaderCircleIcon,
  UndoIcon,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Seccion } from '@/components/seccion';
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
  type DiaInforme,
  type EnvioInforme,
  type FotoInforme,
  type PuntoInforme,
} from '@/lib/ejecucion';
import { formatearFecha, formatearFechaHora } from '@/lib/formato';
import { cn } from '@/lib/utils';
import { ErrorRaiz } from './comun';

const NOMBRE_MOMENTO = { ANTES: 'Antes', DESPUES: 'Después' } as const;

/** Foto abierta en grande, con el punto del informe al que pertenece. */
interface Ampliada {
  foto: FotoInforme;
  punto: string;
}

/** «Día 1 de 2 · 07/01/2027»; en un servicio de un solo día basta la fecha. */
function nombreDelDia(dia: DiaInforme, total: number): string {
  const fecha = formatearFecha(dia.fecha);
  if (!dia.vigente) return `Día reprogramado · ${fecha}`;
  return total > 1 ? `Día ${dia.numero} de ${total} · ${fecha}` : fecha;
}

/** En qué va cada día, para verlo de un vistazo aunque esté plegado. */
function situacionDelDia(dia: DiaInforme): { texto: string; color: string } {
  const envio = dia.envios[0];
  if (envio?.estado === 'APROBADO') {
    return { texto: 'Con el OK', color: 'bg-exito-fondo text-exito' };
  }
  if (envio?.estado === 'DEVUELTO') {
    return { texto: 'Devuelto', color: 'bg-info-fondo text-info' };
  }
  if (envio) {
    return {
      texto: envio.okInternoDe ? 'Falta confirmar el OK' : 'Espera el OK',
      color: 'bg-advertencia-fondo text-advertencia',
    };
  }
  const neutro = 'bg-muted text-muted-foreground';
  if (dia.estado === 'EN_CURSO') return { texto: 'En curso', color: neutro };
  if (dia.estado === 'EJECUTADO') return { texto: 'Cerrado sin informe', color: neutro };
  if (dia.estado === 'PROGRAMADO') return { texto: 'Por trabajar', color: neutro };
  return { texto: NOMBRE_ESTADO_DIA[dia.estado], color: neutro };
}

/** Los puntos con las fotos de un día. Con `null`, lo que no es de ninguno. */
function puntosDelDia(puntos: PuntoInforme[], diaId: number | null): PuntoInforme[] {
  return puntos
    .map((punto) => ({ ...punto, fotos: punto.fotos.filter((f) => f.diaId === diaId) }))
    .filter((punto) => punto.fotos.length > 0 || (diaId === null && punto.verificado));
}

const cuentaFotos = (puntos: PuntoInforme[]) => {
  const n = puntos.reduce((suma, punto) => suma + punto.fotos.length, 0);
  return n === 0 ? 'Sin fotos' : `${n} ${n === 1 ? 'foto' : 'fotos'}`;
};

/**
 * Informe que la cuadrilla llena desde la app: fotos con su descripción, punto por punto, y el OK
 * del analista que permite cerrar cada día (REQ-151, REQ-158). En un servicio de varios días va
 * separado por día, para revisar el avance. Sin nada recibido no se muestra.
 */
export function InformeDeCampo({ servicioId }: { servicioId: number }) {
  const consulta = useInformeCampo(servicioId);
  const [ampliada, setAmpliada] = useState<Ampliada | null>(null);
  if (consulta.isError) {
    return (
      <Seccion titulo="Informe de campo">
        <ErrorRaiz>{mensajeDeError(consulta.error)}</ErrorRaiz>
      </Seccion>
    );
  }
  const informe = consulta.data;
  const recibidos = informe?.puntos.filter((p) => p.fotos.length > 0 || p.verificado) ?? [];
  if (!informe || (recibidos.length === 0 && informe.dias.every((d) => d.envios.length === 0))) {
    return null;
  }
  const faltan = informe.puntos.filter((p) => p.falta);
  const [unico] = informe.dias;
  const sinDia = puntosDelDia(informe.puntos, null);

  return (
    <Seccion
      titulo="Informe de campo"
      descripcion="Lo que la cuadrilla llena desde la app cada día. Pasa solo al Acta de liquidación."
    >
      {informe.dias.length === 1 && unico ? (
        <>
          <RespuestaDelDia servicioId={servicioId} dia={unico} total={informe.totalDias} />
          <Puntos servicioId={servicioId} puntos={recibidos} onAmpliar={setAmpliada} />
          <EnviosAnteriores envios={unico.envios.slice(1)} />
        </>
      ) : (
        <ul
          className="flex flex-col divide-y rounded-md border bg-card"
          aria-label="Días de trabajo"
        >
          {informe.dias.map((dia) => (
            <DiaDelInforme
              key={dia.id}
              servicioId={servicioId}
              dia={dia}
              total={informe.totalDias}
              puntos={puntosDelDia(informe.puntos, dia.id)}
              onAmpliar={setAmpliada}
            />
          ))}
          {sinDia.length > 0 ? (
            <li className="flex flex-col gap-3 px-3 py-3 text-sm">
              <p className="font-medium">De todo el servicio</p>
              <Puntos servicioId={servicioId} puntos={sinDia} onAmpliar={setAmpliada} />
            </li>
          ) : null}
        </ul>
      )}
      {faltan.length > 0 ? (
        <p className="text-sm text-advertencia">
          Falta para terminar el servicio: {faltan.map((p) => p.descripcion).join(', ')}.
        </p>
      ) : null}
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
 * Un día con sus fotos y su respuesta. Lo que espera al analista, lo devuelto y lo que está en curso
 * arranca desplegado; lo aprobado, plegado. Después manda quien lo abre o lo cierra.
 */
function DiaDelInforme({
  servicioId,
  dia,
  total,
  puntos,
  onAmpliar,
}: {
  servicioId: number;
  dia: DiaInforme;
  total: number;
  puntos: PuntoInforme[];
  onAmpliar: (ampliada: Ampliada) => void;
}) {
  const envio = dia.envios[0];
  const [abierto, setAbierto] = useState(
    envio ? envio.estado !== 'APROBADO' : puntos.length > 0 && dia.estado === 'EN_CURSO',
  );
  const { texto, color } = situacionDelDia(dia);
  const resumen = (
    <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
      <span className="cifras font-medium">{nombreDelDia(dia, total)}</span>
      <span className={cn('rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap', color)}>
        {texto}
      </span>
      <span className="cifras text-muted-foreground">{cuentaFotos(puntos)}</span>
    </span>
  );
  if (!envio && puntos.length === 0) {
    return <li className="flex px-3 py-2.5 pl-9 text-sm">{resumen}</li>;
  }
  return (
    <li>
      <details
        className="group"
        open={abierto}
        onToggle={(evento) => setAbierto(evento.currentTarget.open)}
      >
        <summary className="flex cursor-pointer list-none items-start gap-2 px-3 py-2.5 text-sm hover:bg-primary-50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset [&::-webkit-details-marker]:hidden">
          <ChevronRightIcon
            aria-hidden="true"
            className="mt-0.5 size-4 shrink-0 text-muted-foreground group-open:rotate-90"
          />
          {resumen}
        </summary>
        {/* Las fotos se piden recién al desplegar el día. */}
        {abierto ? (
          <div className="flex flex-col gap-3 border-t px-3 py-3">
            <RespuestaDelDia servicioId={servicioId} dia={dia} total={total} />
            <Puntos servicioId={servicioId} puntos={puntos} onAmpliar={onAmpliar} />
            <EnviosAnteriores envios={dia.envios.slice(1)} />
          </div>
        ) : null}
      </details>
    </li>
  );
}

/**
 * Las respuestas del informe para el Acta de liquidación: un bloque por cada día que espera algo y
 * una sola línea con los que ya tienen el OK. Sin envíos no se muestra.
 */
export function RespuestasDelInforme({
  servicioId,
  className,
}: {
  servicioId: number;
  className?: string;
}) {
  const informe = useInformeCampo(servicioId).data;
  const enviados = informe?.dias.filter((d) => d.envios.length > 0) ?? [];
  if (!informe || enviados.length === 0) return null;
  const aprobados = enviados.filter((d) => d.envios[0]!.estado === 'APROBADO');
  const abiertos = enviados.filter((d) => d.envios[0]!.estado !== 'APROBADO');
  const unico = informe.dias.length === 1;
  return (
    <div className={cn('flex flex-col gap-2', className)}>
      {(unico ? enviados : abiertos).map((dia) => (
        <RespuestaDelDia
          key={dia.id}
          servicioId={servicioId}
          dia={dia}
          total={informe.totalDias}
          conNombre={!unico}
        />
      ))}
      {!unico && aprobados.length > 0 ? (
        <p className="flex gap-2 rounded-md bg-exito-fondo px-4 py-2 text-sm text-exito">
          <CircleCheckIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span className="cifras">
            Con el OK del analista:{' '}
            {aprobados.map((dia) => nombreDelDia(dia, informe.totalDias)).join(', ')}.
          </span>
        </p>
      ) : null}
    </div>
  );
}

/** En qué va el informe del día y, para el analista y Coordinación, darle el OK o devolverlo. */
function RespuestaDelDia({
  servicioId,
  dia,
  total,
  conNombre = false,
}: {
  servicioId: number;
  dia: DiaInforme;
  total: number;
  /** Dice de qué día es, donde no hay otro título que lo diga. */
  conNombre?: boolean;
}) {
  const queryClient = useQueryClient();
  const [ocupado, setOcupado] = useState(false);
  const [devolviendo, setDevolviendo] = useState(false);
  const envio = dia.envios[0];
  if (!envio) return null;
  const varios = total > 1;
  const delDia = varios ? ` del día ${dia.numero}` : '';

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
      )}
    >
      <div className="flex min-w-0 flex-1 basis-72 gap-2">
        <Icono aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
        <div className="min-w-0">
          {conNombre ? <p className="cifras font-medium">{nombreDelDia(dia, total)}</p> : null}
          <p className="font-medium">{titulo}</p>
          {detalle.map((linea) => (
            <p key={linea}>{linea}</p>
          ))}
        </div>
      </div>
      {dia.puedeResolver ? (
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="text-foreground"
            disabled={ocupado}
            aria-label={varios ? `Devolver el informe${delDia}` : undefined}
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
              void resolver(() => aprobarInformeCampo(envio.id), `Informe${delDia} aprobado`).catch(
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
            {varios ? ` al día ${dia.numero}` : ''}
          </Button>
        </div>
      ) : null}
      <MotivoDialog
        abierto={devolviendo}
        onAbiertoChange={setDevolviendo}
        titulo={`Devolver el informe${delDia}`}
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
  const enviado = `Lo envió ${envio.enviadoPor.nombre} el ${formatearFechaHora(envio.enviadoEn)}`;
  const interno = envio.okInternoDe
    ? `Sin señal, ${envio.okInternoPor?.nombre ?? 'el técnico'} registró el OK de ${envio.okInternoDe} el ${formatearFechaHora(envio.okInternoEn)}`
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
    detalle: lineas(enviado, interno ?? 'La cuadrilla no puede cerrar el día sin el OK.'),
  };
}

function EnviosAnteriores({ envios }: { envios: EnvioInforme[] }) {
  if (envios.length === 0) return null;
  return (
    <details className="text-sm">
      <summary className="cursor-pointer text-muted-foreground hover:text-foreground">
        Envíos anteriores ({envios.length})
      </summary>
      <ul className="mt-2 flex flex-col gap-1 pl-4">
        {envios.map((envio) => (
          <li key={envio.id}>
            {envio.enviadoPor.nombre} lo envió el {formatearFechaHora(envio.enviadoEn)}{' '}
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

function Puntos({
  servicioId,
  puntos,
  onAmpliar,
}: {
  servicioId: number;
  puntos: PuntoInforme[];
  onAmpliar: (ampliada: Ampliada) => void;
}) {
  if (puntos.length === 0) return null;
  return (
    <ol className="flex flex-col divide-y rounded-md border bg-card">
      {puntos.map((punto) => (
        <Punto
          key={punto.clave}
          servicioId={servicioId}
          punto={punto}
          onAmpliar={(foto) => onAmpliar({ foto, punto: punto.descripcion })}
        />
      ))}
    </ol>
  );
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
                  <span className="absolute bottom-1 left-1 rounded-sm bg-background/90 px-2 py-1 text-xs leading-none font-semibold text-foreground">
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
