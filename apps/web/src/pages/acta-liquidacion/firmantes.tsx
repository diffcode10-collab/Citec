import { useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import {
  ArrowLeftIcon,
  DownloadIcon,
  LoaderCircleIcon,
  PencilIcon,
  PlusIcon,
  UploadIcon,
  XIcon,
} from 'lucide-react';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { PageHeader } from '@/components/page-header';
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
import { Skeleton } from '@/components/ui/skeleton';
import { api, mensajeDeError } from '@/lib/api';
import { descargarArchivo, obtenerArchivo } from '@/lib/archivos';
import {
  CLAVE_EXPEDIENTES,
  CLAVE_FIRMANTES,
  subirConCampos,
  useFirmantes,
  type DocumentoLegajo,
  type Firmante,
} from '@/lib/expediente-acta';
import { cn } from '@/lib/utils';

const CAMPOS = [
  { clave: 'nombre', etiqueta: 'Nombre completo', maximo: 120, obligatorio: true },
  { clave: 'cargo', etiqueta: 'Cargo', maximo: 120 },
  { clave: 'documento', etiqueta: 'DNI', maximo: 20 },
  { clave: 'colegiatura', etiqueta: 'N.° de colegiatura (CIP)', maximo: 40 },
  { clave: 'telefono', etiqueta: 'Teléfono', maximo: 40 },
  { clave: 'correo', etiqueta: 'Correo', maximo: 120 },
] as const;
type ClaveCampo = (typeof CAMPOS)[number]['clave'];

const VACIO: Record<ClaveCampo, string> = {
  nombre: '',
  cargo: '',
  documento: '',
  colegiatura: '',
  telefono: '',
  correo: '',
};

function DialogoFirmante({
  firmante,
  abierto,
  onCerrar,
}: {
  firmante: Firmante | null;
  abierto: boolean;
  onCerrar: () => void;
}) {
  const cliente = useQueryClient();
  const id = useId();
  const [valores, setValores] = useState(VACIO);
  const [activo, setActivo] = useState(true);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!abierto) return;
    setError(null);
    setActivo(firmante?.activo ?? true);
    setValores(
      firmante
        ? (Object.fromEntries(CAMPOS.map((c) => [c.clave, firmante[c.clave] ?? ''])) as Record<
            ClaveCampo,
            string
          >)
        : VACIO,
    );
  }, [abierto, firmante]);

  async function guardar(evento: FormEvent) {
    evento.preventDefault();
    setEnviando(true);
    setError(null);
    try {
      const cuerpo = { ...valores, activo };
      if (firmante) await api.patch(`/firmantes/${firmante.id}`, cuerpo);
      else await api.post('/firmantes', cuerpo);
      await cliente.invalidateQueries({ queryKey: CLAVE_FIRMANTES });
      await cliente.invalidateQueries({ queryKey: CLAVE_EXPEDIENTES });
      toast.success(firmante ? 'Firmante actualizado' : 'Firmante registrado');
      onCerrar();
    } catch (e) {
      setError(mensajeDeError(e));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Dialog open={abierto} onOpenChange={(valor) => (!valor && !enviando ? onCerrar() : undefined)}>
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={guardar} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{firmante ? 'Editar firmante' : 'Nuevo firmante'}</DialogTitle>
            <DialogDescription>
              Estos datos se imprimen en las actas que firme. La firma escaneada y el legajo se
              suben después, desde la lista.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            {CAMPOS.map((campo) => (
              <div
                key={campo.clave}
                className={cn('grid gap-1.5', campo.clave === 'nombre' && 'sm:col-span-2')}
              >
                <Label htmlFor={`${id}-${campo.clave}`}>{campo.etiqueta}</Label>
                <Input
                  id={`${id}-${campo.clave}`}
                  value={valores[campo.clave]}
                  maxLength={campo.maximo}
                  required={'obligatorio' in campo}
                  minLength={'obligatorio' in campo ? 3 : undefined}
                  type={campo.clave === 'correo' ? 'email' : 'text'}
                  inputMode={campo.clave === 'telefono' ? 'tel' : undefined}
                  autoComplete="off"
                  disabled={enviando}
                  onChange={(e) => setValores((v) => ({ ...v, [campo.clave]: e.target.value }))}
                />
              </div>
            ))}
          </div>
          {firmante ? (
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="size-4 accent-primary"
                checked={activo}
                disabled={enviando}
                onChange={(e) => setActivo(e.target.checked)}
              />
              Activo (se puede elegir en actas nuevas)
            </label>
          ) : null}
          {error ? (
            <p role="alert" className="text-sm text-error">
              {error}
            </p>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={enviando} onClick={onCerrar}>
              Cancelar
            </Button>
            <Button type="submit" disabled={enviando}>
              {enviando ? <LoaderCircleIcon className="animate-spin" aria-hidden="true" /> : null}
              Guardar
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Miniatura de la firma escaneada (archivo protegido: se trae con el token). */
function FirmaEscaneada({ firmante }: { firmante: Firmante }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!firmante.tieneFirma) return undefined;
    let vigente = true;
    let creada: string | null = null;
    obtenerArchivo(`/firmantes/${firmante.id}/firma`)
      .then((blob) => {
        if (!vigente) return;
        creada = URL.createObjectURL(blob);
        setUrl(creada);
      })
      .catch(() => setUrl(null));
    return () => {
      vigente = false;
      if (creada) URL.revokeObjectURL(creada);
      setUrl(null);
    };
    // `documentos` no cambia la firma; `tieneFirma` y el id sí. La clave del componente fuerza la recarga al reemplazarla.
  }, [firmante.id, firmante.tieneFirma]);

  if (!firmante.tieneFirma) {
    return (
      <div className="flex h-20 w-48 items-center justify-center rounded-md border border-dashed border-advertencia bg-advertencia-fondo px-3 text-center text-xs text-advertencia">
        Falta la firma escaneada
      </div>
    );
  }
  return (
    <div className="flex h-20 w-48 items-center justify-center rounded-md border bg-white p-1">
      {url ? (
        <img src={url} alt={`Firma de ${firmante.nombre}`} className="max-h-full max-w-full" />
      ) : (
        <Skeleton className="h-full w-full" />
      )}
    </div>
  );
}

function TarjetaFirmante({ firmante, onEditar }: { firmante: Firmante; onEditar: () => void }) {
  const cliente = useQueryClient();
  const id = useId();
  const entradaFirma = useRef<HTMLInputElement>(null);
  const [version, setVersion] = useState(0);
  const [subiendo, setSubiendo] = useState<'firma' | 'legajo' | null>(null);
  const [titulo, setTitulo] = useState('');
  const [vence, setVence] = useState('');
  const [archivo, setArchivo] = useState<File | null>(null);
  /** Último archivo que entró al legajo: se confirma con su nombre (REQ-146). */
  const [subido, setSubido] = useState<string | null>(null);
  const [retirar, setRetirar] = useState<DocumentoLegajo | null>(null);
  const entradaLegajo = useRef<HTMLInputElement>(null);

  const refrescar = async () => {
    await cliente.invalidateQueries({ queryKey: CLAVE_FIRMANTES });
    await cliente.invalidateQueries({ queryKey: CLAVE_EXPEDIENTES });
  };

  async function subirFirma(elegido: File | undefined) {
    if (!elegido) return;
    setSubiendo('firma');
    try {
      await subirConCampos(`/firmantes/${firmante.id}/firma`, elegido, elegido.name);
      await refrescar();
      setVersion((v) => v + 1);
      toast.success('Firma guardada');
    } catch (e) {
      toast.error(mensajeDeError(e));
    } finally {
      setSubiendo(null);
      if (entradaFirma.current) entradaFirma.current.value = '';
    }
  }

  async function subirLegajo(evento: FormEvent) {
    evento.preventDefault();
    if (!archivo) return;
    setSubiendo('legajo');
    try {
      await subirConCampos(`/firmantes/${firmante.id}/documentos`, archivo, archivo.name, {
        titulo: titulo.trim(),
        ...(vence ? { vence } : {}),
      });
      await refrescar();
      setTitulo('');
      setVence('');
      setArchivo(null);
      if (entradaLegajo.current) entradaLegajo.current.value = '';
      setSubido(archivo.name);
      toast.success(`Subido al legajo: ${archivo.name}`);
    } catch (e) {
      toast.error(mensajeDeError(e));
    } finally {
      setSubiendo(null);
    }
  }

  const datos = [
    firmante.cargo,
    firmante.documento ? `DNI ${firmante.documento}` : null,
    firmante.colegiatura ? `CIP ${firmante.colegiatura}` : null,
    firmante.telefono,
    firmante.correo,
  ].filter(Boolean);

  return (
    <section
      aria-labelledby={`${id}-nombre`}
      className={cn('rounded-md border bg-card p-4', !firmante.activo && 'bg-muted/40')}
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 id={`${id}-nombre`} className="text-base font-semibold">
            {firmante.nombre}
            {firmante.activo ? null : (
              <span className="ml-2 rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
                Inactivo
              </span>
            )}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {datos.length ? datos.join(' · ') : 'Sin más datos registrados'}
          </p>
          <Button variant="outline" size="sm" className="mt-3" onClick={onEditar}>
            <PencilIcon aria-hidden="true" />
            Editar datos
          </Button>
        </div>
        <div className="grid gap-2">
          <FirmaEscaneada key={version} firmante={firmante} />
          <input
            ref={entradaFirma}
            type="file"
            accept="image/png,image/jpeg"
            className="sr-only"
            aria-label={`Imagen de la firma de ${firmante.nombre}`}
            onChange={(e) => void subirFirma(e.target.files?.[0])}
          />
          <Button
            variant="outline"
            size="sm"
            disabled={subiendo !== null}
            onClick={() => entradaFirma.current?.click()}
          >
            {subiendo === 'firma' ? (
              <LoaderCircleIcon className="animate-spin" aria-hidden="true" />
            ) : (
              <UploadIcon aria-hidden="true" />
            )}
            {firmante.tieneFirma ? 'Reemplazar firma' : 'Subir firma'}
          </Button>
          <p className="max-w-48 text-xs text-muted-foreground">PNG o JPG, hasta 2 MB.</p>
        </div>
      </div>

      <h3 className="mt-5 mb-2 text-sm font-semibold">
        Legajo ({firmante.documentos.length} documento{firmante.documentos.length === 1 ? '' : 's'})
      </h3>
      {firmante.documentos.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Todavía no hay documentos. Sube el currículum, la habilidad, el título y los certificados:
          se adjuntan al final de las actas donde firme como ingeniero.
        </p>
      ) : (
        <ul className="divide-y rounded-md border bg-card">
          {firmante.documentos.map((documento) => (
            <li
              key={documento.id}
              className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2"
            >
              <span className="min-w-0 flex-1 text-sm">
                <span className="font-medium">{documento.titulo}</span>
                {documento.venceTexto ? (
                  <span
                    className={cn(
                      'cifras ml-2 rounded-full px-2 py-0.5 text-xs font-medium',
                      documento.vencido
                        ? 'bg-error-fondo text-error'
                        : 'bg-muted text-muted-foreground',
                    )}
                  >
                    {documento.vencido ? 'Venció el' : 'Vence el'} {documento.venceTexto}
                  </span>
                ) : null}
              </span>
              <Button
                variant="ghost"
                size="sm"
                aria-label={`Descargar ${documento.titulo}`}
                onClick={() =>
                  void descargarArchivo(
                    `/firmantes/documentos/${documento.id}/archivo`,
                    documento.nombre,
                  ).catch((e) => toast.error(mensajeDeError(e)))
                }
              >
                <DownloadIcon aria-hidden="true" />
              </Button>
              <Button
                variant="ghost"
                size="sm"
                aria-label={`Retirar ${documento.titulo} del legajo`}
                onClick={() => setRetirar(documento)}
              >
                <XIcon aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ul>
      )}

      <form onSubmit={subirLegajo} className="mt-3 flex flex-wrap items-end gap-3">
        <div className="grid min-w-48 flex-1 gap-1.5">
          <Label htmlFor={`${id}-titulo`}>Documento</Label>
          <Input
            id={`${id}-titulo`}
            value={titulo}
            maxLength={160}
            minLength={3}
            required
            placeholder="Certificado de habilidad"
            autoComplete="off"
            onChange={(e) => setTitulo(e.target.value)}
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor={`${id}-vence`}>Vence (opcional)</Label>
          <Input
            id={`${id}-vence`}
            type="date"
            value={vence}
            className="w-40"
            onChange={(e) => setVence(e.target.value)}
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor={`${id}-archivo`}>Archivo (PDF, JPG o PNG)</Label>
          <Input
            id={`${id}-archivo`}
            ref={entradaLegajo}
            type="file"
            required
            accept="application/pdf,image/jpeg,image/png"
            className="w-64"
            onChange={(e) => {
              const elegido = e.target.files?.[0] ?? null;
              setArchivo(elegido);
              setSubido(null);
              // El nombre del documento parte del archivo; se corrige antes de subirlo.
              if (elegido && !titulo.trim()) {
                setTitulo(elegido.name.replace(/\.[^.]+$/, '').slice(0, 160));
              }
            }}
          />
        </div>
        <Button
          type="submit"
          variant={archivo ? 'default' : 'outline'}
          disabled={subiendo !== null || !archivo}
        >
          {subiendo === 'legajo' ? (
            <LoaderCircleIcon className="animate-spin" aria-hidden="true" />
          ) : (
            <PlusIcon aria-hidden="true" />
          )}
          Agregar al legajo
        </Button>
        <p role="status" className="w-full text-xs">
          {subiendo === 'legajo' ? (
            <span className="text-muted-foreground">Subiendo {archivo?.name}…</span>
          ) : archivo ? (
            <span className="font-medium text-advertencia">
              {archivo.name} todavía no se subió: pulsa «Agregar al legajo».
            </span>
          ) : subido ? (
            <span className="font-medium text-exito">Subido al legajo: {subido}</span>
          ) : null}
        </p>
      </form>

      <ConfirmDialog
        abierto={retirar !== null}
        onAbiertoChange={(valor) => (valor ? undefined : setRetirar(null))}
        titulo="¿Retirar el documento del legajo?"
        descripcion={
          retirar
            ? `«${retirar.titulo}» dejará de adjuntarse a las actas. Los PDF ya generados no cambian.`
            : undefined
        }
        textoConfirmar="Retirar"
        destructivo
        onConfirmar={async () => {
          try {
            await api.post(`/firmantes/documentos/${retirar!.id}/retirar`);
            await refrescar();
            toast.success('Documento retirado');
          } catch (e) {
            toast.error(mensajeDeError(e));
            throw e;
          }
        }}
      />
    </section>
  );
}

/**
 * Biblioteca de firmantes (REQ-099): sus datos, su firma escaneada y su legajo se registran una
 * vez y se eligen en cada acta.
 */
export function PaginaFirmantes() {
  const consulta = useFirmantes();
  const [edicion, setEdicion] = useState<{ firmante: Firmante | null } | null>(null);
  const firmantes = consulta.data ?? [];

  return (
    <>
      <Link
        to="/acta-liquidacion"
        className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeftIcon className="size-4" aria-hidden="true" />
        Acta de liquidación
      </Link>
      <PageHeader
        titulo="Firmantes"
        descripcion="Personas que firman las actas. Registra una vez sus datos, su firma escaneada y su legajo; en cada acta solo eliges quién firma."
        acciones={
          <Button variant="principal" onClick={() => setEdicion({ firmante: null })}>
            <PlusIcon aria-hidden="true" />
            Nuevo firmante
          </Button>
        }
      />

      {consulta.isError ? (
        <div role="alert" className="rounded-md bg-error-fondo px-4 py-3 text-sm text-error">
          {mensajeDeError(consulta.error)}
        </div>
      ) : consulta.isLoading ? (
        <div className="grid gap-3">
          <Skeleton className="h-40 w-full" />
          <Skeleton className="h-40 w-full" />
        </div>
      ) : firmantes.length === 0 ? (
        <div className="rounded-md border bg-card border-dashed px-4 py-10 text-center">
          <p className="font-medium">Todavía no hay firmantes</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Registra al responsable de la empresa, al responsable de la cotización y al ingeniero
            que firma los informes.
          </p>
        </div>
      ) : (
        <div className="grid gap-4">
          {firmantes.map((firmante) => (
            <TarjetaFirmante
              key={firmante.id}
              firmante={firmante}
              onEditar={() => setEdicion({ firmante })}
            />
          ))}
        </div>
      )}

      <DialogoFirmante
        abierto={edicion !== null}
        firmante={edicion?.firmante ?? null}
        onCerrar={() => setEdicion(null)}
      />
    </>
  );
}
