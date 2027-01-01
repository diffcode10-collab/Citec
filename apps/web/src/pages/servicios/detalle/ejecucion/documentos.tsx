import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { BanIcon, FileTextIcon, UploadIcon } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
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
import { Form, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { mensajeDeError } from '@/lib/api';
import {
  anularArchivo,
  formatearTamano,
  refrescarServicio,
  subirArchivoServicio,
  useArchivosServicio,
  validarArchivoCliente,
  type ArchivoServicio,
} from '@/lib/ejecucion';
import { formatearFechaHora } from '@/lib/formato';
import { cn } from '@/lib/utils';
import {
  BotonDescargar,
  CampoArchivo,
  Casilla,
  ErrorRaiz,
  NombreArchivo,
  PieDialogo,
  SelectTipoDocumento,
} from './comun';

// ───────────── Subir ─────────────

const esquemaSubir = z
  .object({
    archivo: z.instanceof(File).nullable(),
    tipoDocumentoId: z.string().min(1, 'Elige el tipo de documento'),
  })
  .superRefine((valores, ctx) => {
    if (!valores.archivo) {
      ctx.addIssue({ code: 'custom', message: 'Elige el archivo', path: ['archivo'] });
      return;
    }
    const error = validarArchivoCliente(valores.archivo);
    if (error) ctx.addIssue({ code: 'custom', message: error, path: ['archivo'] });
  });
type ValoresSubir = z.infer<typeof esquemaSubir>;

function DialogoSubir({ servicioId, onCerrar }: { servicioId: number; onCerrar: () => void }) {
  const queryClient = useQueryClient();
  const form = useForm<ValoresSubir>({
    resolver: zodResolver(esquemaSubir),
    defaultValues: { archivo: null, tipoDocumentoId: '' },
  });
  const enviando = form.formState.isSubmitting;

  async function enviar(valores: ValoresSubir) {
    if (!valores.archivo) return;
    try {
      await subirArchivoServicio(servicioId, valores.archivo, Number(valores.tipoDocumentoId));
      toast.success('Documento subido');
      await refrescarServicio(queryClient, servicioId);
      onCerrar();
    } catch (error) {
      form.setError('root', { message: mensajeDeError(error) });
    }
  }

  return (
    <Dialog open onOpenChange={(abierto) => (abierto || enviando ? undefined : onCerrar())}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Subir documento</DialogTitle>
          <DialogDescription>
            Acta, fotos, conformidad u otro sustento del servicio. Queda en la bitácora.
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form
            onSubmit={(evento) => void form.handleSubmit(enviar)(evento)}
            noValidate
            encType="multipart/form-data"
            className="flex flex-col gap-4"
          >
            <FormField
              control={form.control}
              name="tipoDocumentoId"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Tipo de documento</FormLabel>
                  <SelectTipoDocumento
                    valor={field.value}
                    onCambiar={field.onChange}
                    disabled={enviando}
                  />
                  <FormMessage />
                </FormItem>
              )}
            />
            <CampoArchivo nombre="archivo" etiqueta="Archivo" disabled={enviando} />
            <ErrorRaiz>{form.formState.errors.root?.message}</ErrorRaiz>
            <PieDialogo enviando={enviando} onCerrar={onCerrar} textoConfirmar="Subir" />
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

// ───────────── Lista ─────────────

function UsoArchivo({ archivo }: { archivo: ArchivoServicio }) {
  if (archivo.adicionalSustento) return <>Sustento de adicional</>;
  if (archivo.adicionalAutorizacion) return <>Autorización de adicional</>;
  return <span className="text-muted-foreground">—</span>;
}

export function Documentos({
  servicioId,
  operar,
  anulado,
}: {
  servicioId: number;
  operar: boolean;
  anulado: boolean;
}) {
  const queryClient = useQueryClient();
  const [verAnulados, setVerAnulados] = useState(false);
  const [subir, setSubir] = useState(false);
  const [anular, setAnular] = useState<ArchivoServicio | null>(null);
  const consulta = useArchivosServicio(servicioId, verAnulados);
  const archivos = consulta.data ?? [];

  async function confirmarAnulacion(motivo: string) {
    if (!anular) return;
    try {
      await anularArchivo(anular.id, motivo);
    } catch (error) {
      toast.error(mensajeDeError(error));
      throw error;
    }
    toast.success('Documento anulado');
    await refrescarServicio(queryClient, servicioId);
  }

  return (
    <Seccion
      titulo="Documentos de sustento"
      descripcion="Archivos del servicio. No se borran: se anulan con motivo."
      acciones={
        <>
          <Casilla etiqueta="Mostrar anulados" marcada={verAnulados} onCambiar={setVerAnulados} />
          {operar && !anulado ? (
            <Button size="sm" variant="sobre-azul" onClick={() => setSubir(true)}>
              <UploadIcon aria-hidden="true" />
              Subir documento
            </Button>
          ) : null}
        </>
      }
    >
      {consulta.isError ? (
        <ErrorRaiz>{mensajeDeError(consulta.error)}</ErrorRaiz>
      ) : consulta.isLoading ? (
        <Skeleton className="h-24 w-full" />
      ) : archivos.length === 0 ? (
        <div className="flex flex-col items-center gap-1 rounded-md border bg-card border-dashed px-4 py-6 text-center text-sm text-muted-foreground">
          <FileTextIcon aria-hidden="true" className="size-5" />
          {verAnulados ? 'El servicio no tiene documentos.' : 'Aún no hay documentos de sustento.'}
        </div>
      ) : (
        <Table>
          <caption className="sr-only">Documentos de sustento del servicio</caption>
          <TableHeader>
            <TableRow>
              <TableHead>Documento</TableHead>
              <TableHead>Tipo</TableHead>
              <TableHead className="text-right">Tamaño</TableHead>
              <TableHead>Subido por</TableHead>
              <TableHead>Uso</TableHead>
              <TableHead>
                <span className="sr-only">Acciones</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {archivos.map((archivo) => {
              const anuladoArchivo = archivo.anuladoEn !== null;
              const enUso =
                archivo.adicionalSustento !== null || archivo.adicionalAutorizacion !== null;
              return (
                <TableRow
                  key={archivo.id}
                  className={cn(anuladoArchivo && 'text-muted-foreground')}
                >
                  <TableCell className="max-w-72">
                    {anuladoArchivo ? (
                      <div className="min-w-0">
                        <NombreArchivo nombre={archivo.nombreOriginal} className="line-through" />
                        <p className="text-xs whitespace-normal">
                          Anulado el {formatearFechaHora(archivo.anuladoEn)}
                          {archivo.motivoAnulacion ? `: ${archivo.motivoAnulacion}` : ''}
                        </p>
                      </div>
                    ) : (
                      <BotonDescargar archivo={archivo} />
                    )}
                  </TableCell>
                  <TableCell>{archivo.tipoDocumento?.nombre ?? '—'}</TableCell>
                  <TableCell className="cifras text-right">
                    {formatearTamano(archivo.tamanoBytes)}
                  </TableCell>
                  <TableCell>
                    <div>{archivo.subidoPor?.nombre ?? '—'}</div>
                    <div className="cifras text-xs text-muted-foreground">
                      {formatearFechaHora(archivo.creadoEn)}
                    </div>
                  </TableCell>
                  <TableCell>
                    <UsoArchivo archivo={archivo} />
                  </TableCell>
                  <TableCell className="text-right">
                    {operar && !anuladoArchivo ? (
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        className="text-destructive hover:text-destructive"
                        disabled={enUso}
                        title={
                          enUso
                            ? 'Respalda un adicional vigente: anula primero el adicional'
                            : undefined
                        }
                        onClick={() => setAnular(archivo)}
                      >
                        <BanIcon aria-hidden="true" />
                        Anular
                        <span className="sr-only"> {archivo.nombreOriginal}</span>
                      </Button>
                    ) : null}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}

      {subir ? <DialogoSubir servicioId={servicioId} onCerrar={() => setSubir(false)} /> : null}
      <MotivoDialog
        abierto={anular !== null}
        onAbiertoChange={(abierto) => (abierto ? undefined : setAnular(null))}
        titulo="Anular documento"
        descripcion={
          anular
            ? `«${anular.nombreOriginal}». No se borra: queda anulado y el motivo se guarda en la bitácora.`
            : undefined
        }
        etiqueta="Motivo de la anulación"
        onConfirmar={confirmarAnulacion}
      />
    </Seccion>
  );
}
