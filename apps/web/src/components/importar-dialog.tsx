import { useMutation } from '@tanstack/react-query';
import { DownloadIcon, LoaderCircleIcon } from 'lucide-react';
import { useId, useState } from 'react';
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
import { Label } from '@/components/ui/label';
import { mensajeDeError } from '@/lib/api';
import { descargarArchivo, importarArchivo, type ResultadoImportacion } from '@/lib/archivos';

interface ImportarDialogProps<T extends ResultadoImportacion> {
  titulo: string;
  descripcion: string;
  /** Ruta que recibe el archivo; `?simular=` se agrega sola. */
  rutaImportar: string;
  rutaPlantilla: string;
  nombrePlantilla: string;
  /** Conteos que se muestran entre «Filas con datos» y «Errores». */
  resumen: (resultado: T) => [etiqueta: string, valor: number][];
  /** Tras una carga real (no simulada): avisar y refrescar los datos. */
  onCargado: (resultado: T) => Promise<void> | void;
  onCerrar: () => void;
}

/**
 * Importación desde Excel: descargar la plantilla, validar (simulación en el servidor) y cargar.
 * «Cargar» solo se habilita cuando la última validación del archivo elegido no tuvo errores.
 */
export function ImportarDialog<T extends ResultadoImportacion>({
  titulo,
  descripcion,
  rutaImportar,
  rutaPlantilla,
  nombrePlantilla,
  resumen,
  onCargado,
  onCerrar,
}: ImportarDialogProps<T>) {
  const idArchivo = useId();
  const [archivo, setArchivo] = useState<File | null>(null);
  const [resultado, setResultado] = useState<T | null>(null);
  const [descargando, setDescargando] = useState(false);

  const mutacion = useMutation({
    mutationFn: (datos: { archivo: File; simular: boolean }) =>
      importarArchivo<T>(rutaImportar, datos.archivo, datos.simular),
    onSuccess: async (res) => {
      setResultado(res);
      if (res.cargado) await onCargado(res);
    },
    onError: (error) => toast.error(mensajeDeError(error)),
  });

  async function descargarPlantilla() {
    setDescargando(true);
    try {
      await descargarArchivo(rutaPlantilla, nombrePlantilla);
    } catch (error) {
      toast.error(mensajeDeError(error));
    } finally {
      setDescargando(false);
    }
  }

  const sinErrores = resultado !== null && resultado.errores.length === 0;

  return (
    <Dialog
      open
      onOpenChange={(abierto) => (abierto || mutacion.isPending ? undefined : onCerrar())}
    >
      <DialogContent className="max-h-[90vh] overflow-y-auto overscroll-contain sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{titulo}</DialogTitle>
          <DialogDescription>{descripcion}</DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4">
          <Button
            variant="outline"
            disabled={descargando}
            onClick={() => void descargarPlantilla()}
          >
            {descargando ? (
              <LoaderCircleIcon className="animate-spin" aria-hidden="true" />
            ) : (
              <DownloadIcon aria-hidden="true" />
            )}
            Descargar plantilla
          </Button>

          <div className="grid gap-1.5">
            <Label htmlFor={idArchivo}>Archivo Excel (.xlsx)</Label>
            <Input
              id={idArchivo}
              type="file"
              accept=".xlsx"
              disabled={mutacion.isPending}
              onChange={(evento) => {
                setArchivo(evento.target.files?.[0] ?? null);
                setResultado(null);
              }}
            />
          </div>

          {resultado ? (
            <div role="status" className="rounded-md border p-3 text-sm">
              <p className="font-medium">
                {resultado.cargado ? 'Importación realizada' : 'Resultado de la validación'}
              </p>
              <ul className="mt-1 text-muted-foreground">
                <li>Filas con datos: {resultado.filas}</li>
                {resumen(resultado).map(([etiqueta, valor]) => (
                  <li key={etiqueta}>
                    {etiqueta}: {valor}
                  </li>
                ))}
                <li>Errores: {resultado.errores.length}</li>
              </ul>
              {resultado.errores.length > 0 ? (
                <div
                  role="region"
                  aria-label="Errores por fila"
                  tabIndex={0}
                  className="mt-3 max-h-48 overflow-y-auto overscroll-contain rounded-md bg-error-fondo p-2 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
                >
                  <table className="w-full text-xs">
                    <caption className="sr-only">Errores por fila</caption>
                    <thead className="bg-transparent">
                      <tr className="text-left text-error">
                        <th scope="col" className="pr-2">
                          Fila
                        </th>
                        <th scope="col" className="pr-2">
                          Columna
                        </th>
                        <th scope="col">Problema</th>
                      </tr>
                    </thead>
                    <tbody>
                      {resultado.errores.map((e, indice) => (
                        <tr key={indice} className="align-top text-error">
                          <td className="cifras pr-2">{e.fila}</td>
                          <td className="pr-2">{e.columna}</td>
                          <td>{e.mensaje}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>

        <DialogFooter className="mt-1">
          <Button variant="outline" disabled={mutacion.isPending} onClick={onCerrar}>
            Cerrar
          </Button>
          <Button
            variant="outline"
            disabled={!archivo || mutacion.isPending}
            onClick={() => archivo && mutacion.mutate({ archivo, simular: true })}
          >
            {mutacion.isPending ? (
              <LoaderCircleIcon className="animate-spin" aria-hidden="true" />
            ) : null}
            Validar
          </Button>
          <Button
            disabled={!archivo || !sinErrores || mutacion.isPending || resultado?.cargado}
            onClick={() => archivo && mutacion.mutate({ archivo, simular: false })}
          >
            {mutacion.isPending ? (
              <LoaderCircleIcon className="animate-spin" aria-hidden="true" />
            ) : null}
            Cargar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
