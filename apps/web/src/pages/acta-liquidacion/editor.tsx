import { vaTrasLaCotizacion, type TipoAnexo } from '@citec/shared';
import { useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import {
  ArrowLeftIcon,
  DownloadIcon,
  FileCheck2Icon,
  FileTextIcon,
  LoaderCircleIcon,
  RefreshCwIcon,
  SaveIcon,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { useAnunciarTitulo } from '@/components/ruta-actual';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { api, mensajeDeError } from '@/lib/api';
import { descargarArchivo, obtenerDocumento } from '@/lib/archivos';
import {
  CLAVE_EXPEDIENTES,
  claveExpediente,
  useExpediente,
  useFirmantes,
  type Expediente,
} from '@/lib/expediente-acta';
import { formatearFechaHora } from '@/lib/formato';
import { cn } from '@/lib/utils';
import { RespuestasDelInforme } from '../servicios/detalle/ejecucion/informe-campo';
import { aBorrador, aCuerpo, hayCambios, type Borrador } from './borrador';
import { AvisosDelActa } from './avisos-acta';
import { EstadoExpedienteBadge } from './comun';
import {
  ElementosDeLaInstalacion,
  FormatoDelInforme,
  ObservacionesGenerales,
  Recomendaciones,
} from './informe-largo';
import {
  Anexos,
  CamposDeParte,
  Conclusiones,
  Cotizacion,
  DocumentosDeSustento,
  Firmas,
  Fotos,
  ID_INGENIERO,
  Seccion,
  Tanques,
} from './secciones';

const CAMPOS_INFORME_GENERAL = ['tituloInforme', 'fechaEjecucion'] as const;
const CAMPOS_INFORME_CLIENTE = [
  'direccion',
  'distrito',
  'departamento',
  'ruc',
  'coordenadas',
  'tipoInstalacionInforme',
] as const;

/** Por qué el expediente va a salir sin legajo, o `null` si lo lleva (REQ-160). */
export function faltaDeLegajo(
  expediente: Pick<Expediente, 'legajo' | 'ingeniero' | 'incluirLegajo'>,
): { texto: string; accion: string } | null {
  const { legajo, ingeniero, incluirLegajo } = expediente;
  if (!incluirLegajo) {
    return {
      texto: 'está desmarcado en «Anexos y firmas»',
      accion: 'Ver anexos y firmas',
    };
  }
  if (!ingeniero) {
    return { texto: 'falta elegir al ingeniero que firma el informe', accion: 'Elegir ingeniero' };
  }
  if (legajo.length === 0) {
    return {
      texto: `${ingeniero.nombre} no tiene documentos; se suben en Firmantes`,
      accion: 'Ver anexos y firmas',
    };
  }
  return null;
}

/**
 * Qué se suma al final del expediente (REQ-146). Si no lleva legajo, lo dice el aviso de la vista
 * previa.
 */
export function resumenAdjuntos(
  expediente: Pick<Expediente, 'anexos' | 'legajo' | 'ingeniero' | 'incluirLegajo'>,
): string[] {
  const { anexos, legajo, ingeniero } = expediente;
  const sustentos = anexos.filter((a) => vaTrasLaCotizacion(a.tipo));
  const otros = anexos.filter((a) => !vaTrasLaCotizacion(a.tipo));
  const deAnexos = [
    ...(sustentos.length ? ['Sustento económico: va después de la cotización.'] : []),
    otros.length === 0
      ? sustentos.length
        ? 'Anexos: no hay otros.'
        : 'Anexos: todavía no se subió ninguno.'
      : `Anexos (${otros.length}): ${otros.map((a) => a.titulo).join(', ')}.`,
  ];
  if (faltaDeLegajo(expediente)) return deAnexos;
  return [
    ...deAnexos,
    `Legajo de ${ingeniero!.nombre} (${legajo.length}): ${legajo.map((d) => d.titulo).join(', ')}.`,
  ];
}

/** Parte del documento que se abre al ver los adjuntos. */
type Destino = 'SUSTENTO' | 'ADJUNTOS';

/** Vista previa del PDF: siempre de lo guardado, con marca de borrador y faltantes sombreados. */
function VistaPrevia({
  expediente,
  version,
  pendiente,
  conAdjuntos,
  onConAdjuntos,
  destino,
  onDestino,
  onVerFirmas,
  className,
}: {
  expediente: Expediente;
  /** Cambia cada vez que se guarda algo: vuelve a generar el documento. */
  version: number;
  /** Hay cambios en pantalla que todavía no están en el documento. */
  pendiente: boolean;
  /** Suma los anexos y el legajo, y abre el documento donde empiezan. */
  conAdjuntos: boolean;
  onConAdjuntos: (valor: boolean) => void;
  destino: Destino;
  onDestino: (destino: Destino) => void;
  /** Lleva a «Anexos y firmas», donde se corrige que el acta vaya sin legajo. */
  onVerFirmas: () => void;
  className?: string;
}) {
  const { servicioId } = expediente;
  const [documento, setDocumento] = useState<{
    url: string;
    paginas: Record<Destino, number | null>;
  } | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [vuelta, setVuelta] = useState(0);

  useEffect(() => {
    let vigente = true;
    let creada: string | null = null;
    // Con muchas fotos tarda: si se pide otra versión, el servidor deja de armar esta.
    const cancelar = new AbortController();
    setCargando(true);
    setError(null);
    obtenerDocumento(
      `/expedientes-acta/${servicioId}/vista-previa.pdf?legajo=${conAdjuntos}`,
      cancelar.signal,
    )
      .then(({ blob, cabeceras }) => {
        if (!vigente) return;
        creada = URL.createObjectURL(blob);
        const pagina = (cabecera: string) => Number(cabeceras.get(cabecera)) || null;
        setDocumento({
          url: creada,
          paginas: {
            SUSTENTO: pagina('X-Pagina-Sustento'),
            ADJUNTOS: pagina('X-Pagina-Adjuntos'),
          },
        });
      })
      .catch((fallo: unknown) => (vigente ? setError(mensajeDeError(fallo)) : undefined))
      .finally(() => (vigente ? setCargando(false) : undefined));
    return () => {
      vigente = false;
      cancelar.abort();
      if (creada) URL.revokeObjectURL(creada);
    };
  }, [servicioId, version, conAdjuntos, vuelta]);

  const paginas = documento?.paginas;
  const pagina = conAdjuntos
    ? (paginas?.[destino] ?? paginas?.ADJUNTOS ?? paginas?.SUSTENTO ?? null)
    : null;
  const inicios = (
    [
      ['SUSTENTO', 'El sustento económico empieza en la página'],
      ['ADJUNTOS', 'Los anexos y el legajo empiezan en la página'],
    ] as const
  ).flatMap(([clave, texto]) => {
    const numero = paginas?.[clave];
    return numero ? [{ clave, texto, numero }] : [];
  });

  const sinLegajo = faltaDeLegajo(expediente);

  return (
    <div className={cn('flex min-h-0 flex-col gap-2', className)}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-4 accent-primary"
            checked={conAdjuntos}
            onChange={(e) => onConAdjuntos(e.target.checked)}
          />
          Ver también anexos y legajo
        </label>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={cargando}
          onClick={() => setVuelta((v) => v + 1)}
        >
          <RefreshCwIcon aria-hidden="true" />
          Actualizar
        </Button>
      </div>
      {sinLegajo ? (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-md bg-advertencia-fondo px-3 py-1.5 text-sm text-advertencia"
        >
          <p className="min-w-0 flex-1 basis-56">
            <span className="font-medium">El acta sale sin legajo:</span> {sinLegajo.texto}.
          </p>
          <Button type="button" variant="outline" size="sm" onClick={onVerFirmas}>
            {sinLegajo.accion}
          </Button>
        </div>
      ) : null}
      {conAdjuntos ? (
        <div
          role="status"
          className="rounded-md bg-info-fondo px-3 py-1.5 text-xs text-info"
          data-testid="resumen-adjuntos"
        >
          {cargando
            ? null
            : inicios.map(({ clave, texto, numero }) => (
                <p key={clave} className="font-medium">
                  {texto} {numero}.{' '}
                  {inicios.length > 1 && numero !== pagina ? (
                    <button
                      type="button"
                      className="font-medium underline underline-offset-2"
                      aria-label={`Ir a la página ${numero}`}
                      onClick={() => onDestino(clave)}
                    >
                      Ir
                    </button>
                  ) : null}
                </p>
              ))}
          {resumenAdjuntos(expediente).map((linea) => (
            <p key={linea}>{linea}</p>
          ))}
        </div>
      ) : null}
      {pendiente ? (
        <p
          role="status"
          className="rounded-md bg-advertencia-fondo px-3 py-1.5 text-xs text-advertencia"
        >
          Tienes cambios sin guardar: la vista previa muestra lo último guardado.
        </p>
      ) : null}
      <div className="relative min-h-[24rem] flex-1 overflow-hidden rounded-md border bg-muted/40">
        {documento ? (
          <iframe
            // El visor solo respeta la página al abrirse: al saltar a otra se vuelve a abrir.
            key={`${documento.url}#${pagina ?? ''}`}
            src={`${documento.url}#${pagina ? `page=${pagina}&` : ''}navpanes=0&view=FitH`}
            title="Vista previa del expediente"
            className="size-full"
          />
        ) : null}
        {cargando ? (
          <p
            role="status"
            className="absolute inset-0 flex items-center justify-center gap-2 bg-background/70 text-sm text-muted-foreground"
          >
            <LoaderCircleIcon className="size-4 animate-spin" aria-hidden="true" />
            Generando el documento…
          </p>
        ) : null}
        {error && !cargando ? (
          <p role="alert" className="p-4 text-sm text-error">
            {error}
          </p>
        ) : null}
      </div>
    </div>
  );
}

function Versiones({ expediente }: { expediente: Expediente }) {
  if (expediente.versiones.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        Todavía no se generó el PDF definitivo. Cada vez que lo generes queda guardado aquí con su
        número de versión.
      </p>
    );
  }
  return (
    <ul className="divide-y rounded-md border bg-card">
      {expediente.versiones.map((version) => (
        <li
          key={version.id}
          className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm"
        >
          <span className="cifras font-medium">Versión {version.numero}</span>
          <span className="cifras min-w-0 flex-1 text-xs text-muted-foreground">
            {version.paginas} página{version.paginas === 1 ? '' : 's'} ·{' '}
            {formatearFechaHora(version.creadoEn)}
            {version.generadoPor ? ` · ${version.generadoPor}` : ''}
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() =>
              void descargarArchivo(
                `/expedientes-acta/versiones/${version.id}/archivo`,
                `${expediente.codigoActa}-v${version.numero}.pdf`,
              ).catch((e) => toast.error(mensajeDeError(e)))
            }
          >
            <DownloadIcon aria-hidden="true" />
            Descargar
          </Button>
        </li>
      ))}
    </ul>
  );
}

function Formulario({
  expediente,
  borrador,
  cambiar,
  alCambiar,
  alTerminarLote,
  onAnexoSubido,
  pestana,
  onPestana,
}: {
  expediente: Expediente;
  borrador: Borrador;
  cambiar: (cambio: (anterior: Borrador) => Borrador) => void;
  alCambiar: (expediente: Expediente, opciones?: { enLote?: boolean }) => void;
  alTerminarLote: () => void;
  onAnexoSubido: (tipo: TipoAnexo) => void;
  pestana: string;
  onPestana: (pestana: string) => void;
}) {
  const firmantes = useFirmantes();
  const comunes = { expediente, borrador, cambiar };
  const formato = borrador.formatoInforme ?? expediente.formatoAutomatico;
  const largo = formato === 'LARGO';
  return (
    <Tabs value={pestana} onValueChange={onPestana} className="min-w-0 gap-4">
      <div className="overflow-x-auto overflow-y-hidden">
        <TabsList>
          <TabsTrigger value="caratula">Carátula</TabsTrigger>
          <TabsTrigger value="cotizacion">Cotización</TabsTrigger>
          <TabsTrigger value="informe">Informe</TabsTrigger>
          <TabsTrigger value="fotos">Fotos</TabsTrigger>
          <TabsTrigger value="anexos">Anexos y firmas</TabsTrigger>
        </TabsList>
      </div>
      <TabsContent value="caratula" className="grid gap-4">
        <Seccion titulo="Datos del acta">
          <CamposDeParte {...comunes} parte="CARATULA" />
        </Seccion>
        <Seccion titulo="Documentos de sustento adjuntos">
          <p className="text-sm text-muted-foreground">
            El sistema marca los que encuentra en el expediente. Cambia lo que no corresponda.
          </p>
          <DocumentosDeSustento {...comunes} />
        </Seccion>
      </TabsContent>
      <TabsContent value="cotizacion" className="grid gap-4">
        <Seccion titulo="Datos de la cotización">
          <CamposDeParte
            {...comunes}
            parte="COTIZACION"
            claves={expediente.campos
              .filter((c) => c.parte === 'COTIZACION' && c.clave !== 'notaCotizacion')
              .map((c) => c.clave)}
          />
        </Seccion>
        <Seccion titulo="Líneas">
          <Cotizacion {...comunes} />
          <CamposDeParte {...comunes} parte="COTIZACION" claves={['notaCotizacion']} />
        </Seccion>
      </TabsContent>
      <TabsContent value="informe" className="grid gap-4">
        <Seccion titulo="Informe técnico">
          <FormatoDelInforme {...comunes} />
          <CamposDeParte {...comunes} parte="INFORME" claves={CAMPOS_INFORME_GENERAL} />
        </Seccion>
        <Seccion titulo="1. Información del cliente y 2. Tipo de instalación">
          <CamposDeParte {...comunes} parte="INFORME" claves={CAMPOS_INFORME_CLIENTE} />
        </Seccion>
        <Seccion
          titulo={
            expediente.rotacion
              ? '3. Tanque retirado y nuevo, y 4. Accesorios'
              : '3. Tanques y 4. Accesorios'
          }
        >
          <Tanques {...comunes} />
        </Seccion>
        {largo ? (
          <Seccion titulo="5. Accesorios en redes y 6. Equipos de la instalación">
            <ElementosDeLaInstalacion {...comunes} alCambiar={alCambiar} />
          </Seccion>
        ) : null}
        <Seccion titulo={largo ? '11. Conclusiones' : '6. Conclusiones'}>
          <Conclusiones {...comunes} />
        </Seccion>
        {largo ? (
          <>
            <Seccion titulo="12. Recomendaciones">
              <Recomendaciones {...comunes} />
            </Seccion>
            <Seccion titulo="13. Observaciones generales">
              <ObservacionesGenerales {...comunes} />
            </Seccion>
          </>
        ) : null}
      </TabsContent>
      <TabsContent value="fotos" className="grid gap-4">
        <Seccion
          titulo={largo ? '7 a 10. Evidencia fotográfica' : '5. Trabajos realizados (fotos)'}
        >
          <Fotos
            expediente={expediente}
            formato={formato}
            alCambiar={alCambiar}
            alTerminarLote={alTerminarLote}
          />
        </Seccion>
      </TabsContent>
      <TabsContent value="anexos" className="grid gap-4">
        <Seccion titulo="Quién firma">
          <Firmas firmantes={firmantes.data ?? []} borrador={borrador} cambiar={cambiar} />
        </Seccion>
        <Seccion titulo="Anexos escaneados">
          <Anexos expediente={expediente} alCambiar={alCambiar} onSubido={onAnexoSubido} />
        </Seccion>
        <Seccion titulo="PDF generados">
          <Versiones expediente={expediente} />
        </Seccion>
      </TabsContent>
    </Tabs>
  );
}

/**
 * Armado del expediente de un servicio (REQ-099): formulario por partes a la izquierda y vista
 * previa del PDF a la derecha; en pantallas angostas, dos pestañas.
 */
export function PaginaEditorActa({ servicioId }: { servicioId: number }) {
  const cliente = useQueryClient();
  const consulta = useExpediente(servicioId);
  const expediente = consulta.data;
  useAnunciarTitulo(expediente?.codigoActa ?? 'Acta');
  const [borrador, setBorrador] = useState<Borrador | null>(null);
  const [versionVista, setVersionVista] = useState(0);
  const [guardando, setGuardando] = useState(false);
  const [generando, setGenerando] = useState(false);
  const [confirmarGenerar, setConfirmarGenerar] = useState(false);
  const [vista, setVista] = useState<'formulario' | 'documento'>('formulario');
  const [conAdjuntos, setConAdjuntos] = useState(false);
  const [destino, setDestino] = useState<Destino>('ADJUNTOS');
  const [pestana, setPestana] = useState('caratula');
  const cargado = useRef<number | null>(null);

  // El borrador nace del expediente una sola vez; después manda lo que hay en pantalla.
  useEffect(() => {
    if (expediente && cargado.current !== expediente.servicioId) {
      cargado.current = expediente.servicioId;
      setBorrador(aBorrador(expediente));
    }
  }, [expediente]);

  const pendiente = Boolean(expediente && borrador && hayCambios(expediente, borrador));

  useEffect(() => {
    if (!pendiente) return undefined;
    const avisar = (evento: BeforeUnloadEvent) => evento.preventDefault();
    window.addEventListener('beforeunload', avisar);
    return () => window.removeEventListener('beforeunload', avisar);
  }, [pendiente]);

  /** Fotos, grupos y anexos se guardan al instante: no pisan lo que se está escribiendo. */
  const alCambiar = useCallback(
    (nuevo: Expediente, { enLote = false }: { enLote?: boolean } = {}) => {
      cliente.setQueryData(claveExpediente(servicioId), nuevo);
      void cliente.invalidateQueries({ queryKey: [...CLAVE_EXPEDIENTES, 'lista'] });
      if (!enLote) setVersionVista((v) => v + 1);
    },
    [cliente, servicioId],
  );

  async function guardar(): Promise<boolean> {
    if (!expediente || !borrador) return false;
    if (!pendiente) return true;
    setGuardando(true);
    try {
      const nuevo = await api.put<Expediente>(
        `/expedientes-acta/${servicioId}`,
        aCuerpo(expediente, borrador),
      );
      alCambiar(nuevo);
      setBorrador(aBorrador(nuevo));
      toast.success('Expediente guardado');
      return true;
    } catch (e) {
      toast.error(mensajeDeError(e));
      return false;
    } finally {
      setGuardando(false);
    }
  }

  async function generar() {
    if (!(await guardar())) throw new Error('sin guardar');
    setGenerando(true);
    try {
      const nuevo = await api.post<Expediente>(`/expedientes-acta/${servicioId}/generar`);
      alCambiar(nuevo);
      const ultima = nuevo.versiones[0];
      toast.success(`PDF generado (versión ${ultima?.numero ?? ''})`);
      if (ultima) {
        await descargarArchivo(
          `/expedientes-acta/versiones/${ultima.id}/archivo`,
          `${nuevo.codigoActa}-v${ultima.numero}.pdf`,
        );
      }
    } catch (e) {
      toast.error(mensajeDeError(e));
      throw e;
    } finally {
      setGenerando(false);
    }
  }

  async function descargarWord() {
    if (!(await guardar()) || !expediente) return;
    try {
      await descargarArchivo(
        `/expedientes-acta/${servicioId}/word`,
        `${expediente.codigoActa}.docx`,
      );
    } catch (e) {
      toast.error(mensajeDeError(e));
    }
  }

  const volver = (
    <Link
      to="/acta-liquidacion"
      className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
    >
      <ArrowLeftIcon className="size-4" aria-hidden="true" />
      Acta de liquidación
    </Link>
  );

  if (consulta.isError) {
    return (
      <>
        {volver}
        <div role="alert" className="rounded-md bg-error-fondo px-4 py-3 text-sm text-error">
          {mensajeDeError(consulta.error)}
        </div>
      </>
    );
  }
  if (!expediente || !borrador) {
    return (
      <>
        {volver}
        <div className="grid gap-3" aria-busy="true">
          <Skeleton className="h-8 w-80" />
          <Skeleton className="h-96 w-full" />
        </div>
      </>
    );
  }

  const ocupado = guardando || generando;
  const cambiar = (cambio: (anterior: Borrador) => Borrador) =>
    setBorrador((anterior) => (anterior ? cambio(anterior) : anterior));

  return (
    <>
      {volver}
      <header className="mb-4 flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <h1 className="cifras text-[1.375rem] leading-tight font-semibold break-all">
            {expediente.codigoActa}
          </h1>
          <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
            <EstadoExpedienteBadge estado={expediente.estado} />
            <span>
              {expediente.actividad} · {expediente.base}
            </span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={ocupado}
            onClick={() => void descargarWord()}
          >
            <FileTextIcon aria-hidden="true" />
            Word
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={ocupado || !expediente.tieneFinal || expediente.anulado}
            onClick={() => setConfirmarGenerar(true)}
          >
            {generando ? (
              <LoaderCircleIcon className="animate-spin" aria-hidden="true" />
            ) : (
              <FileCheck2Icon aria-hidden="true" />
            )}
            Generar PDF
          </Button>
          <Button
            type="button"
            variant="principal"
            disabled={ocupado || !pendiente}
            onClick={() => void guardar()}
          >
            {guardando ? (
              <LoaderCircleIcon className="animate-spin" aria-hidden="true" />
            ) : (
              <SaveIcon aria-hidden="true" />
            )}
            {pendiente ? 'Guardar' : 'Guardado'}
          </Button>
        </div>
      </header>

      <RespuestasDelInforme servicioId={servicioId} className="mb-4" />

      {expediente.anulado ? (
        <p role="alert" className="mb-4 rounded-md bg-error-fondo px-4 py-3 text-sm text-error">
          El servicio está anulado: no se puede generar su expediente.
        </p>
      ) : !expediente.tieneFinal ? (
        <p className="mb-4 rounded-md bg-info-fondo px-4 py-3 text-sm text-info">
          {expediente.culminado
            ? null
            : 'La cuadrilla todavía trabaja en este servicio: las fotos van llegando cada día. '}
          Puedes armar el expediente desde ya. El PDF definitivo se genera cuando el servicio tenga
          su valorización FINAL.
        </p>
      ) : null}

      {expediente.faltantes.length > 0 ? (
        <details className="mb-4 rounded-md bg-advertencia-fondo px-4 py-3 text-sm text-advertencia">
          <summary className="cursor-pointer font-medium">
            {expediente.faltantes.length === 1
              ? 'Falta 1 dato'
              : `Faltan ${expediente.faltantes.length} datos`}{' '}
            (según lo último guardado)
          </summary>
          <ul className="mt-2 list-disc columns-1 gap-x-8 pl-5 sm:columns-2">
            {expediente.faltantes.map((faltante) => (
              <li key={faltante}>{faltante}</li>
            ))}
          </ul>
        </details>
      ) : null}

      <AvisosDelActa avisos={expediente.avisos} />

      {/* Pantalla angosta: el formulario y el documento se alternan. */}
      <div
        role="group"
        aria-label="Qué ver"
        className="mb-4 inline-flex rounded-lg bg-muted p-[3px] xl:hidden"
      >
        {(
          [
            ['formulario', 'Datos'],
            ['documento', 'Vista previa'],
          ] as const
        ).map(([valor, etiqueta]) => (
          <button
            key={valor}
            type="button"
            aria-pressed={vista === valor}
            className={cn(
              'rounded-md px-3 py-1 text-sm font-medium text-foreground/60 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none',
              vista === valor && 'bg-background text-foreground shadow-sm',
            )}
            onClick={() => setVista(valor)}
          >
            {etiqueta}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className={cn('min-w-0', vista !== 'formulario' && 'hidden xl:block')}>
          <Formulario
            expediente={expediente}
            borrador={borrador}
            cambiar={cambiar}
            alCambiar={alCambiar}
            alTerminarLote={() => setVersionVista((v) => v + 1)}
            pestana={pestana}
            onPestana={setPestana}
            onAnexoSubido={(tipo) => {
              setDestino(vaTrasLaCotizacion(tipo) ? 'SUSTENTO' : 'ADJUNTOS');
              setConAdjuntos(true);
            }}
          />
        </div>
        <VistaPrevia
          expediente={expediente}
          conAdjuntos={conAdjuntos}
          onConAdjuntos={setConAdjuntos}
          destino={destino}
          onDestino={setDestino}
          onVerFirmas={() => {
            // La pestaña tiene que estar en pantalla para llevar el foco al campo que falta.
            flushSync(() => {
              setPestana('anexos');
              setVista('formulario');
            });
            document.getElementById(ID_INGENIERO)?.focus();
          }}
          version={versionVista}
          pendiente={pendiente}
          className={cn(
            'h-[80vh] xl:sticky xl:top-4 xl:h-[calc(100vh-7rem)]',
            vista !== 'documento' && 'hidden xl:flex',
          )}
        />
      </div>

      <ConfirmDialog
        abierto={confirmarGenerar}
        onAbiertoChange={setConfirmarGenerar}
        titulo="¿Generar el PDF del expediente?"
        descripcion={
          <>
            {expediente.faltantes.length > 0
              ? `Todavía faltan ${expediente.faltantes.length} dato(s): saldrán en blanco. Se guarda como una versión nueva; las anteriores se conservan.`
              : 'Se guardan los cambios y se genera una versión nueva con todo el expediente. Las anteriores se conservan.'}
            {expediente.avisos.length > 0 ? (
              <span className="mt-3 block text-foreground">
                <span className="font-medium">Revisa antes de enviarla a Solgas:</span>
                {expediente.avisos.map((aviso) => (
                  <span key={aviso.tipo} className="mt-1 block">
                    • {aviso.texto}.
                  </span>
                ))}
              </span>
            ) : null}
          </>
        }
        textoConfirmar="Generar PDF"
        onConfirmar={generar}
      />
    </>
  );
}
