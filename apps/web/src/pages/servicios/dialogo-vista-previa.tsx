import { DownloadIcon, LoaderCircleIcon, RefreshCwIcon } from 'lucide-react';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { api, mensajeDeError } from '@/lib/api';
import { obtenerArchivo } from '@/lib/archivos';
import { descargarDocumentoVersion } from '@/lib/valorizacion';

/** `GET|POST /valorizaciones/:id/firmas` (REQ-090). */
interface Firmas {
  elaborado: { nombre: string | null; cargo: string | null };
  revisado: { nombre: string | null; cargo: string | null };
}

interface CamposFirma {
  elaboradoNombre: string;
  elaboradoCargo: string;
  revisadoNombre: string;
  revisadoCargo: string;
}

const aCampos = (firmas: Firmas): CamposFirma => ({
  elaboradoNombre: firmas.elaborado.nombre ?? '',
  elaboradoCargo: firmas.elaborado.cargo ?? '',
  revisadoNombre: firmas.revisado.nombre ?? '',
  revisadoCargo: firmas.revisado.cargo ?? '',
});

const CAMPOS: { campo: keyof CamposFirma; grupo: string; etiqueta: string; maximo: number }[] = [
  { campo: 'elaboradoNombre', grupo: 'Elaborado por', etiqueta: 'Nombre', maximo: 120 },
  { campo: 'elaboradoCargo', grupo: 'Elaborado por', etiqueta: 'Cargo', maximo: 80 },
  { campo: 'revisadoNombre', grupo: 'Revisado por', etiqueta: 'Nombre', maximo: 120 },
  { campo: 'revisadoCargo', grupo: 'Revisado por', etiqueta: 'Cargo', maximo: 80 },
];

/**
 * Vista previa del documento de la versión (REQ-090). Del documento solo se editan las firmas
 * («Elaborado por» y «Revisado por»): el resto sale de las líneas y de la ficha del servicio.
 */
export function DialogoVistaPrevia({
  version,
  codigoActa,
  editable,
  onCerrar,
  onCerrarPreliminar,
}: {
  version: { id: number; numero: number; estado: string; numeroCotizacion?: string | null };
  codigoActa: string;
  /** Las firmas se cambian mientras la versión no está cerrada. */
  editable: boolean;
  onCerrar: () => void;
  /** Con la versión en borrador: continúa al cierre como preliminar. */
  onCerrarPreliminar?: () => void;
}) {
  const id = useId();
  const [campos, setCampos] = useState<CamposFirma | null>(null);
  const [guardados, setGuardados] = useState<CamposFirma | null>(null);
  const [documento, setDocumento] = useState<string | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const urlActual = useRef<string | null>(null);

  const cargarDocumento = useCallback(async () => {
    setCargando(true);
    setError(null);
    try {
      const blob = await obtenerArchivo(`/valorizaciones/${version.id}/pdf`);
      if (urlActual.current) URL.revokeObjectURL(urlActual.current);
      urlActual.current = URL.createObjectURL(blob);
      setDocumento(urlActual.current);
    } catch (fallo) {
      setError(mensajeDeError(fallo));
    } finally {
      setCargando(false);
    }
  }, [version.id]);

  useEffect(() => {
    let vigente = true;
    void api
      .get<Firmas>(`/valorizaciones/${version.id}/firmas`)
      .then((firmas) => {
        if (!vigente) return;
        setCampos(aCampos(firmas));
        setGuardados(aCampos(firmas));
      })
      .catch((fallo: unknown) => (vigente ? setError(mensajeDeError(fallo)) : undefined));
    void cargarDocumento();
    return () => {
      vigente = false;
      if (urlActual.current) URL.revokeObjectURL(urlActual.current);
      urlActual.current = null;
    };
  }, [version.id, cargarDocumento]);

  const conCambios =
    campos !== null &&
    guardados !== null &&
    CAMPOS.some(({ campo }) => campos[campo].trim() !== guardados[campo]);

  /** Guarda las firmas (si cambiaron) y vuelve a generar el documento. */
  async function guardar(): Promise<boolean> {
    if (!campos || !conCambios) return true;
    setGuardando(true);
    try {
      const firmas = await api.post<Firmas>(`/valorizaciones/${version.id}/firmas`, campos);
      setCampos(aCampos(firmas));
      setGuardados(aCampos(firmas));
      return true;
    } catch (fallo) {
      toast.error(mensajeDeError(fallo));
      return false;
    } finally {
      setGuardando(false);
    }
  }

  async function actualizar() {
    if (await guardar()) await cargarDocumento();
  }

  async function continuarAlCierre() {
    if (await guardar()) onCerrarPreliminar?.();
  }

  const ocupado = guardando || cargando;
  const grupos = ['Elaborado por', 'Revisado por'];

  return (
    <Dialog open onOpenChange={(abierto) => (abierto || guardando ? undefined : onCerrar())}>
      <DialogContent className="max-h-[95vh] overflow-y-auto sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle>Vista previa del documento</DialogTitle>
          <DialogDescription>
            {editable
              ? 'Así saldrá el PDF. Del documento solo se editan las firmas; lo demás se cambia en las líneas o en la ficha del servicio.'
              : 'Así sale el PDF de esta versión. Ya está cerrada: las firmas no se pueden cambiar.'}
          </DialogDescription>
        </DialogHeader>

        <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1fr)_17rem]">
          <div className="relative min-h-[18rem] min-w-0 overflow-hidden rounded-md border bg-muted/40">
            {documento ? (
              <iframe
                src={documento}
                title="Documento de la prevalorización"
                className="h-[62vh] w-full"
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

          <div className="flex min-w-0 flex-col gap-4">
            {grupos.map((grupo) => (
              <fieldset key={grupo} className="grid gap-2" disabled={!editable || guardando}>
                <legend className="mb-1 text-sm font-semibold">{grupo}</legend>
                {CAMPOS.filter((c) => c.grupo === grupo).map(({ campo, etiqueta, maximo }) => (
                  <div key={campo} className="grid gap-1">
                    <label htmlFor={`${id}-${campo}`} className="text-xs text-muted-foreground">
                      {etiqueta}
                    </label>
                    <Input
                      id={`${id}-${campo}`}
                      value={campos?.[campo] ?? ''}
                      onChange={(evento) =>
                        setCampos((previo) =>
                          previo ? { ...previo, [campo]: evento.target.value } : previo,
                        )
                      }
                      maxLength={maximo}
                      autoComplete="off"
                      disabled={campos === null}
                    />
                  </div>
                ))}
              </fieldset>
            ))}
            {editable ? (
              <>
                <p className="text-xs text-muted-foreground">
                  Si dejas un campo vacío, el documento usa a quien elaboró la versión y al
                  ingeniero del cliente.
                </p>
                <Button
                  type="button"
                  variant="outline"
                  disabled={ocupado || !conCambios}
                  onClick={() => void actualizar()}
                >
                  {guardando ? (
                    <LoaderCircleIcon className="animate-spin" aria-hidden="true" />
                  ) : (
                    <RefreshCwIcon aria-hidden="true" />
                  )}
                  Guardar firmas y actualizar
                </Button>
              </>
            ) : null}
          </div>
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" disabled={guardando} onClick={onCerrar}>
            Cerrar vista previa
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={ocupado}
            onClick={() =>
              void descargarDocumentoVersion(version, 'pdf', codigoActa).catch((fallo: unknown) =>
                toast.error(mensajeDeError(fallo)),
              )
            }
          >
            <DownloadIcon aria-hidden="true" />
            Descargar PDF
          </Button>
          {editable && onCerrarPreliminar ? (
            <Button type="button" disabled={ocupado} onClick={() => void continuarAlCierre()}>
              Cerrar como preliminar
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
