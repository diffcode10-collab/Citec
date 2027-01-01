import { useQueryClient } from '@tanstack/react-query';
import { DownloadIcon, LoaderCircleIcon } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { useFormContext, useWatch } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { SeccionFormulario } from '@/components/pantalla-formulario';
import { Button } from '@/components/ui/button';
import { DialogFooter } from '@/components/ui/dialog';
import {
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { mensajeDeError } from '@/lib/api';
import { useCatalogoItems } from '@/lib/datos';
import {
  ACCEPT_ARCHIVOS,
  AYUDA_ARCHIVOS,
  claveArchivos,
  descargarArchivoServicio,
  formatearTamano,
  subirArchivoServicio,
  validarArchivoCliente,
  type ArchivoServicio,
} from '@/lib/ejecucion';
import { cn } from '@/lib/utils';

/** Valor del selector cuando no se elige tipo de documento. */
export const SIN_TIPO = 'sin-tipo';

// ───────────── Piezas de presentación ─────────────

/** Bloque de la pestaña con su título enlazado (región con nombre). */
export function Seccion({
  titulo,
  descripcion,
  acciones,
  children,
}: {
  titulo: string;
  descripcion?: ReactNode;
  acciones?: ReactNode;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section
      aria-labelledby={id}
      className="flex flex-col gap-3 rounded-lg border bg-card p-4 text-card-foreground md:p-5"
    >
      <header className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
        <div className="min-w-0">
          <h2 id={id} className="text-base font-semibold">
            {titulo}
          </h2>
          {descripcion ? (
            <p className="mt-0.5 max-w-[70ch] text-sm text-muted-foreground">{descripcion}</p>
          ) : null}
        </div>
        {acciones ? <div className="flex flex-wrap items-center gap-2">{acciones}</div> : null}
      </header>
      {children}
    </section>
  );
}

/** Fija, para que solo actúe cuando el aviso aparece y no en cada render. */
const traerALaVista = (nodo: HTMLElement | null) => nodo?.scrollIntoView?.({ block: 'nearest' });

export function ErrorRaiz({
  children,
  enPantalla = false,
}: {
  children: ReactNode;
  /** En una pantalla completa se envía desde la barra fija: el aviso se desplaza hasta verse. */
  enPantalla?: boolean;
}) {
  if (!children) return null;
  return (
    <div
      ref={enPantalla ? traerALaVista : undefined}
      role="alert"
      className="rounded-md bg-error-fondo px-3 py-2 text-sm text-error"
    >
      {children}
    </div>
  );
}

export function PieDialogo({
  enviando,
  onCerrar,
  textoConfirmar,
  destructivo = false,
}: {
  enviando: boolean;
  onCerrar: () => void;
  textoConfirmar: string;
  destructivo?: boolean;
}) {
  return (
    <DialogFooter className="mt-1">
      <Button type="button" variant="outline" disabled={enviando} onClick={onCerrar}>
        Volver
      </Button>
      <Button type="submit" variant={destructivo ? 'destructive' : 'default'} disabled={enviando}>
        {enviando ? <LoaderCircleIcon className="animate-spin" aria-hidden="true" /> : null}
        {textoConfirmar}
      </Button>
    </DialogFooter>
  );
}

/** Casilla nativa con su etiqueta a la derecha. */
export function Casilla({
  etiqueta,
  marcada,
  onCambiar,
  disabled,
  className,
}: {
  etiqueta: string;
  marcada: boolean;
  onCambiar: (marcada: boolean) => void;
  disabled?: boolean;
  className?: string;
}) {
  const id = useId();
  return (
    <div className={cn('flex items-center gap-2', className)}>
      <input
        id={id}
        type="checkbox"
        checked={marcada}
        disabled={disabled}
        onChange={(evento) => onCambiar(evento.target.checked)}
        className="size-4 accent-primary"
      />
      <label htmlFor={id} className="text-sm">
        {etiqueta}
      </label>
    </div>
  );
}

/** Nombre de archivo que se recorta sin perder la extensión. */
export function NombreArchivo({ nombre, className }: { nombre: string; className?: string }) {
  const punto = nombre.lastIndexOf('.');
  const base = punto > 0 ? nombre.slice(0, punto) : nombre;
  const extension = punto > 0 ? nombre.slice(punto) : '';
  return (
    <span className={cn('flex min-w-0 whitespace-nowrap', className)} title={nombre}>
      <span className="truncate">{base}</span>
      {extension}
    </span>
  );
}

/** Botón que descarga un archivo con el token de la sesión (la ruta exige Authorization). */
export function BotonDescargar({
  archivo,
  texto,
  className,
}: {
  archivo: { id: number; nombreOriginal: string };
  /** Por defecto, el nombre del archivo. */
  texto?: string;
  className?: string;
}) {
  const [descargando, setDescargando] = useState(false);

  async function descargar() {
    setDescargando(true);
    try {
      await descargarArchivoServicio(archivo);
    } catch (error) {
      toast.error(mensajeDeError(error));
    } finally {
      setDescargando(false);
    }
  }

  return (
    <Button
      type="button"
      variant="link"
      size="xs"
      className={cn('h-auto max-w-full min-w-0 justify-start px-0', className)}
      disabled={descargando}
      onClick={() => void descargar()}
    >
      {descargando ? (
        <LoaderCircleIcon aria-hidden="true" className="animate-spin" />
      ) : (
        <DownloadIcon aria-hidden="true" />
      )}
      {texto ?? <NombreArchivo nombre={archivo.nombreOriginal} />}
    </Button>
  );
}

// ───────────── Tipo de documento ─────────────

export function SelectTipoDocumento({
  valor,
  onCambiar,
  disabled,
  opcional = false,
}: {
  valor: string;
  onCambiar: (valor: string) => void;
  disabled?: boolean;
  opcional?: boolean;
}) {
  const tipos = useCatalogoItems('TIPO_DOCUMENTO');
  return (
    <Select value={valor} onValueChange={onCambiar} disabled={disabled || tipos.isLoading}>
      <FormControl>
        <SelectTrigger className="w-full">
          <SelectValue
            placeholder={tipos.isLoading ? 'Cargando tipos…' : 'Elige el tipo de documento'}
          />
        </SelectTrigger>
      </FormControl>
      <SelectContent>
        {opcional ? <SelectItem value={SIN_TIPO}>Sin tipo</SelectItem> : null}
        {(tipos.data ?? []).map((tipo) => (
          <SelectItem key={tipo.id} value={String(tipo.id)}>
            {tipo.nombre}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

// ───────────── Campo de archivo ─────────────

/**
 * Input de archivo nativo conectado a react-hook-form. Valida tamaño y extensión en cuanto
 * se elige el archivo, para no esperar a la subida.
 */
export function CampoArchivo({
  nombre,
  etiqueta,
  disabled,
}: {
  nombre: string;
  etiqueta: string;
  disabled?: boolean;
}) {
  const form = useFormContext();
  return (
    <FormField
      control={form.control}
      name={nombre}
      render={({ field }) => {
        const archivo = field.value as File | null;
        return (
          <FormItem>
            <FormLabel>{etiqueta}</FormLabel>
            <FormControl>
              <Input
                type="file"
                accept={ACCEPT_ARCHIVOS}
                disabled={disabled}
                name={field.name}
                ref={field.ref}
                onBlur={field.onBlur}
                onChange={(evento) => {
                  field.onChange(evento.target.files?.[0] ?? null);
                  void form.trigger(nombre);
                }}
                className="h-auto py-1.5"
              />
            </FormControl>
            <FormDescription>
              {archivo ? `${archivo.name} · ${formatearTamano(archivo.size)}. ` : ''}
              {AYUDA_ARCHIVOS}
            </FormDescription>
            <FormMessage />
          </FormItem>
        );
      }}
    />
  );
}

// ───────────── Adjunto: subir uno nuevo o elegir uno ya subido ─────────────

export const esquemaAdjunto = z.object({
  modo: z.enum(['subir', 'existente']),
  archivo: z.instanceof(File).nullable(),
  tipoDocumentoId: z.string(),
  archivoId: z.string(),
});
export type ValoresAdjunto = z.infer<typeof esquemaAdjunto>;

export const ADJUNTO_VACIO: ValoresAdjunto = {
  modo: 'subir',
  archivo: null,
  tipoDocumentoId: SIN_TIPO,
  archivoId: '',
};

/**
 * Reglas del adjunto. `faltante` es el mensaje cuando es obligatorio y no se indicó
 * (por ejemplo, el de la regla R2). Las rutas de error cuelgan de `prefijo`.
 */
export function validarAdjunto(
  valor: ValoresAdjunto,
  ctx: z.RefinementCtx,
  { obligatorio, faltante, prefijo }: { obligatorio: boolean; faltante: string; prefijo: string },
) {
  if (valor.modo === 'subir') {
    if (!valor.archivo) {
      if (obligatorio)
        ctx.addIssue({ code: 'custom', message: faltante, path: [prefijo, 'archivo'] });
      return;
    }
    const error = validarArchivoCliente(valor.archivo);
    if (error) ctx.addIssue({ code: 'custom', message: error, path: [prefijo, 'archivo'] });
    return;
  }
  if (!valor.archivoId && obligatorio) {
    ctx.addIssue({ code: 'custom', message: faltante, path: [prefijo, 'archivoId'] });
  }
}

/** Archivos vigentes del servicio que todavía no respaldan a ningún adicional. */
export function archivosDisponibles(archivos: ArchivoServicio[] | undefined): ArchivoServicio[] {
  return (archivos ?? []).filter(
    (a) => a.anuladoEn === null && a.adicionalSustento === null && a.adicionalAutorizacion === null,
  );
}

/**
 * Campos del adjunto dentro de un `<fieldset>`: dos radios (subir o elegir) y, según el modo,
 * el input de archivo con su tipo o la lista de archivos ya subidos del servicio. En una pantalla
 * completa es una sección más, con la leyenda por título, y no un recuadro dentro de otro.
 */
export function CamposAdjunto({
  prefijo,
  leyenda,
  ayuda,
  disponibles,
  disabled,
  enPantalla = false,
}: {
  prefijo: string;
  leyenda: string;
  ayuda?: string;
  disponibles: ArchivoServicio[];
  disabled?: boolean;
  enPantalla?: boolean;
}) {
  const form = useFormContext();
  const modo = useWatch({
    control: form.control,
    name: `${prefijo}.modo`,
  }) as ValoresAdjunto['modo'];
  const nombreRadios = useId();
  const ayudaId = useId();

  const campos = (
    <>
      <div className="flex flex-wrap gap-x-5 gap-y-2">
        {(
          [
            ['subir', 'Subir un archivo'],
            ['existente', 'Usar uno ya subido'],
          ] as const
        ).map(([valor, texto]) => (
          <label key={valor} className="flex items-center gap-2 text-sm">
            <input
              type="radio"
              name={nombreRadios}
              value={valor}
              checked={modo === valor}
              disabled={disabled}
              onChange={() => {
                form.setValue(`${prefijo}.modo`, valor);
                form.clearErrors(prefijo);
              }}
              className="size-4 accent-primary"
            />
            {texto}
          </label>
        ))}
      </div>

      {modo === 'subir' ? (
        <div className="grid gap-3">
          <CampoArchivo nombre={`${prefijo}.archivo`} etiqueta="Archivo" disabled={disabled} />
          <FormField
            control={form.control}
            name={`${prefijo}.tipoDocumentoId`}
            render={({ field }) => (
              <FormItem>
                <FormLabel>Tipo de documento</FormLabel>
                <SelectTipoDocumento
                  valor={field.value as string}
                  onCambiar={field.onChange}
                  disabled={disabled}
                  opcional
                />
                <FormMessage />
              </FormItem>
            )}
          />
        </div>
      ) : (
        <FormField
          control={form.control}
          name={`${prefijo}.archivoId`}
          render={({ field }) => (
            <FormItem>
              <FormLabel>Archivo del servicio</FormLabel>
              <Select
                value={field.value as string}
                onValueChange={field.onChange}
                disabled={disabled || disponibles.length === 0}
              >
                <FormControl>
                  <SelectTrigger ref={field.ref} className="w-full">
                    <SelectValue
                      placeholder={
                        disponibles.length === 0 ? 'No hay archivos libres' : 'Elige el archivo'
                      }
                    />
                  </SelectTrigger>
                </FormControl>
                <SelectContent>
                  {disponibles.map((archivo) => (
                    <SelectItem key={archivo.id} value={String(archivo.id)}>
                      {archivo.nombreOriginal}
                      {archivo.tipoDocumento ? ` · ${archivo.tipoDocumento.nombre}` : ''}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FormDescription>
                Solo archivos vigentes que aún no respaldan otro adicional.
              </FormDescription>
              <FormMessage />
            </FormItem>
          )}
        />
      )}
    </>
  );

  if (enPantalla) {
    return (
      <SeccionFormulario
        titulo={leyenda}
        descripcion={ayuda ? <span id={ayudaId}>{ayuda}</span> : undefined}
      >
        <fieldset
          className="flex min-w-0 flex-col gap-4"
          aria-describedby={ayuda ? ayudaId : undefined}
        >
          <legend className="sr-only">{leyenda}</legend>
          {campos}
        </fieldset>
      </SeccionFormulario>
    );
  }

  return (
    <fieldset
      className="flex flex-col gap-3 rounded-md border bg-card p-3"
      aria-describedby={ayuda ? ayudaId : undefined}
    >
      <legend className="px-1 text-sm font-medium">{leyenda}</legend>
      {ayuda ? (
        <p id={ayudaId} className="-mt-1 text-sm text-muted-foreground">
          {ayuda}
        </p>
      ) : null}
      {campos}
    </fieldset>
  );
}

/**
 * Devuelve el id del archivo del adjunto: lo sube si es nuevo (y lo deja en la lista del
 * servicio) o toma el elegido. `null` si no hay adjunto.
 */
export function useResolverAdjunto(servicioId: number) {
  const queryClient = useQueryClient();
  return async (valor: ValoresAdjunto): Promise<{ id: number; subido: boolean } | null> => {
    if (valor.modo === 'existente') {
      return valor.archivoId ? { id: Number(valor.archivoId), subido: false } : null;
    }
    if (!valor.archivo) return null;
    const subido = await subirArchivoServicio(
      servicioId,
      valor.archivo,
      valor.tipoDocumentoId === SIN_TIPO ? null : Number(valor.tipoDocumentoId),
    );
    queryClient.setQueryData<ArchivoServicio[]>(claveArchivos(servicioId, false), (previos) =>
      previos ? [subido, ...previos] : previos,
    );
    void queryClient.invalidateQueries({ queryKey: ['servicio', servicioId, 'archivos'] });
    return { id: subido.id, subido: true };
  };
}
