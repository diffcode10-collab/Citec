import {
  ANIO_VEHICULO_MIN,
  errorPlaca,
  normalizarPlaca,
  type AlertaVehiculo,
  type EstadoMantenimiento,
} from '@citec/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  DownloadIcon,
  LoaderCircleIcon,
  MoreHorizontalIcon,
  PlusIcon,
  TriangleAlertIcon,
} from 'lucide-react';
import { useEffect, useId, useMemo, useState, type ReactNode } from 'react';
import { useForm, type Control, type FieldPath, type FieldValues } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { ActivoBadge } from '@/components/activo-badge';
import { crearColumnas, DataTable, type ColumnaTabla } from '@/components/data-table';
import { MotivoDialog } from '@/components/motivo-dialog';
import { PageHeader } from '@/components/page-header';
import {
  BarraAcciones,
  FORMULARIO_PANTALLA,
  PantallaFormulario,
  SeccionFormulario,
} from '@/components/pantalla-formulario';
import { OpcionesBase } from '@/components/selector-base';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Form,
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
import { Skeleton } from '@/components/ui/skeleton';
import { api, mensajeDeError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useBasesVisibles } from '@/lib/bases';
import { type Base, type RefCatalogo } from '@/lib/datos';
import {
  ACCEPT_ARCHIVOS,
  descargarDocumentoVehiculo,
  subirDocumentoVehiculo,
  validarArchivoCliente,
  type DocumentoVehiculo,
} from '@/lib/ejecucion';
import { formatearFecha, formatearFechaHora } from '@/lib/formato';
import { puedeOperar } from '@/lib/permisos';
import { cn } from '@/lib/utils';

interface ArchivoVehiculo {
  id: number;
  nombreOriginal: string;
}

/** Vehículo tal como lo devuelve `GET /api/vehiculos` (REQ-083). */
export interface Vehiculo {
  id: number;
  placa: string;
  marca: string;
  modelo: string;
  anio: number | null;
  baseId: number;
  soat: string | null;
  soatVence: string | null;
  revisionTecnica: string | null;
  revisionTecnicaVence: string | null;
  /** Archivo adjunto de cada documento (REQ-092). */
  soatArchivo?: ArchivoVehiculo | null;
  revisionTecnicaArchivo?: ArchivoVehiculo | null;
  odometroKm: number;
  ultimoMantenimientoFecha: string | null;
  ultimoMantenimientoKm: number | null;
  frecuenciaMantenimientoKm: number | null;
  activo: boolean;
  base: RefCatalogo;
  cuadrillas: { id: number; codigo: string; nombre: string | null }[];
  mantenimiento: EstadoMantenimiento;
  alertas: AlertaVehiculo[];
}

interface Lectura {
  id: number;
  km: number;
  kmAnterior: number;
  origen: 'MANUAL' | 'SERVICIO' | 'MANTENIMIENTO';
  nota: string | null;
  registradoEn: string;
  servicio: { id: number; codigoActa: string } | null;
  usuario: { id: number; nombre: string } | null;
}

type VehiculoDetalle = Vehiculo & { lecturas: Lectura[] };

type Estado = 'todos' | 'activos' | 'inactivos';
const PARAM_ACTIVO: Record<Estado, boolean | undefined> = {
  todos: undefined,
  activos: true,
  inactivos: false,
};
const TODAS_BASES = '__todas__';
const ORIGEN: Record<Lectura['origen'], string> = {
  MANUAL: 'Lectura a mano',
  SERVICIO: 'Al culminar un servicio',
  MANTENIMIENTO: 'Mantenimiento',
};

const km = (valor: number) => `${valor.toLocaleString('es-PE')} km`;

const ESTILO_NIVEL = {
  VENCIDO: 'bg-error-fondo text-error',
  PROXIMO: 'bg-advertencia-fondo text-advertencia',
} as const;

function Alertas({ alertas }: { alertas: AlertaVehiculo[] }) {
  if (alertas.length === 0) return <span className="text-muted-foreground">Al día</span>;
  return (
    <ul className="flex flex-col items-start gap-1">
      {alertas.map((alerta) => (
        <li
          key={alerta.tipo}
          className={cn(
            'rounded-sm px-2 py-1 text-xs leading-none font-semibold',
            ESTILO_NIVEL[alerta.nivel],
          )}
        >
          {alerta.mensaje}
        </li>
      ))}
    </ul>
  );
}

// ───────────── Formularios ─────────────

const ENTERO = /^\d{1,7}$/;
const kmTexto = (obligatorio: boolean) =>
  z
    .string()
    .trim()
    .refine((v) => (v === '' ? !obligatorio : ENTERO.test(v)), {
      message: obligatorio
        ? 'Indica los kilómetros en números enteros, sin puntos ni comas'
        : 'Usa números enteros, sin puntos ni comas',
    });
const frecuenciaTexto = z
  .string()
  .trim()
  .refine((v) => v === '' || (ENTERO.test(v) && Number(v) >= 500 && Number(v) <= 100_000), {
    message: 'Entre 500 y 100 000 km',
  });
const fechaTexto = z.string().refine((v) => v === '' || /^\d{4}-\d{2}-\d{2}$/.test(v), {
  message: 'Fecha no válida',
});
const numeroONulo = (texto: string) => (texto === '' ? null : Number(texto));

function hoyLocal(): string {
  const ahora = new Date();
  const dos = (n: number) => String(n).padStart(2, '0');
  return `${ahora.getFullYear()}-${dos(ahora.getMonth() + 1)}-${dos(ahora.getDate())}`;
}

const esquemaVehiculo = z
  .object({
    placa: z.string().superRefine((valor, ctx) => {
      const error = errorPlaca(valor);
      if (error) ctx.addIssue({ code: 'custom', message: error });
    }),
    marca: z.string().trim().min(2, 'Indica la marca').max(60, 'Máximo 60 caracteres'),
    modelo: z.string().trim().min(1, 'Indica el modelo').max(60, 'Máximo 60 caracteres'),
    anio: z
      .string()
      .trim()
      .refine(
        (v) =>
          v === '' ||
          (/^\d{4}$/.test(v) &&
            Number(v) >= ANIO_VEHICULO_MIN &&
            Number(v) <= new Date().getFullYear() + 1),
        { message: `Entre ${ANIO_VEHICULO_MIN} y el próximo año` },
      ),
    baseId: z.string().min(1, 'Elige la base'),
    soatVence: fechaTexto,
    revisionTecnicaVence: fechaTexto,
    frecuenciaMantenimientoKm: frecuenciaTexto,
    odometroKm: kmTexto(false),
    ultimoMantenimientoFecha: fechaTexto,
    ultimoMantenimientoKm: kmTexto(false),
  })
  .superRefine((valores, ctx) => {
    if (
      valores.ultimoMantenimientoKm !== '' &&
      Number(valores.ultimoMantenimientoKm) > Number(valores.odometroKm || 0)
    ) {
      ctx.addIssue({
        code: 'custom',
        message: 'No puede ser mayor que el odómetro actual',
        path: ['ultimoMantenimientoKm'],
      });
    }
  });
type ValoresVehiculo = z.infer<typeof esquemaVehiculo>;

/** Campo de texto, número o fecha con su etiqueta, ayuda y error. */
function Campo<T extends FieldValues>({
  control,
  name,
  etiqueta,
  ayuda,
  tipo = 'text',
  numerico = false,
  maximo,
  disabled,
  className,
}: {
  control: Control<T>;
  name: FieldPath<T>;
  etiqueta: string;
  ayuda?: ReactNode;
  tipo?: 'text' | 'date';
  /** Solo dígitos: lo que no sea un número no llega a escribirse (REQ-092). */
  numerico?: boolean;
  /** Cantidad máxima de caracteres. */
  maximo?: number;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <FormField
      control={control}
      name={name}
      render={({ field }) => (
        <FormItem className={className}>
          <FormLabel>{etiqueta}</FormLabel>
          <FormControl>
            <Input
              type={tipo}
              inputMode={numerico ? 'numeric' : undefined}
              pattern={numerico ? '[0-9]*' : undefined}
              maxLength={maximo}
              autoComplete="off"
              className={cn((numerico || tipo === 'date') && 'cifras')}
              disabled={disabled}
              {...field}
              onChange={(evento) =>
                field.onChange(
                  numerico ? evento.target.value.replace(/\D/g, '') : evento.target.value,
                )
              }
            />
          </FormControl>
          {ayuda ? <FormDescription>{ayuda}</FormDescription> : null}
          <FormMessage />
        </FormItem>
      )}
    />
  );
}

const DOCUMENTOS: { tipo: DocumentoVehiculo; nombre: string }[] = [
  { tipo: 'soat', nombre: 'el SOAT' },
  { tipo: 'revision-tecnica', nombre: 'la revisión técnica' },
];
const SIN_ARCHIVOS: Record<DocumentoVehiculo, File | null> = {
  soat: null,
  'revision-tecnica': null,
};
const SIN_ERRORES: Record<DocumentoVehiculo, string | null> = {
  soat: null,
  'revision-tecnica': null,
};

/** Archivo de un documento del vehículo (REQ-092): se sube al guardar; el anterior se reemplaza. */
function CampoArchivo({
  etiqueta,
  actual,
  elegido,
  error,
  disabled,
  onElegir,
}: {
  etiqueta: string;
  actual: ArchivoVehiculo | null;
  elegido: File | null;
  error: string | null;
  disabled: boolean;
  onElegir: (archivo: File | null) => void;
}) {
  const id = useId();
  return (
    <div className="grid min-w-0 gap-2">
      <label htmlFor={id} className="text-sm leading-none font-medium">
        {etiqueta}
      </label>
      <Input
        id={id}
        type="file"
        accept={ACCEPT_ARCHIVOS}
        disabled={disabled}
        aria-invalid={error ? true : undefined}
        aria-describedby={`${id}-ayuda`}
        onChange={(evento) => onElegir(evento.target.files?.[0] ?? null)}
      />
      <p
        id={`${id}-ayuda`}
        className={cn('text-sm break-words', error ? 'text-error' : 'text-muted-foreground')}
      >
        {error ??
          (elegido
            ? actual
              ? `Reemplazará a «${actual.nombreOriginal}» al guardar.`
              : 'Se adjunta al guardar.'
            : actual
              ? `Adjunto: ${actual.nombreOriginal}. Elige otro para reemplazarlo.`
              : 'PDF o imagen, hasta 20 MB.')}
      </p>
    </div>
  );
}

/** Documento en la ficha del vehículo: vencimiento y, si lo hay, el archivo para descargar. */
function DocumentoAdjunto({
  vehiculoId,
  tipo,
  numero,
  vence,
  archivo,
}: {
  vehiculoId: number;
  tipo: DocumentoVehiculo;
  numero: string | null;
  vence: string | null;
  archivo: ArchivoVehiculo | null;
}) {
  const [descargando, setDescargando] = useState(false);
  const texto = [numero, vence ? `vence ${formatearFecha(vence)}` : null]
    .filter(Boolean)
    .join(' · ');
  if (!texto && !archivo) return <>—</>;

  async function descargar() {
    if (!archivo) return;
    setDescargando(true);
    try {
      await descargarDocumentoVehiculo(vehiculoId, tipo, archivo.nombreOriginal);
    } catch (error) {
      toast.error(mensajeDeError(error));
    } finally {
      setDescargando(false);
    }
  }

  return (
    <span className="flex flex-col items-start gap-1">
      {texto ? <span>{texto}</span> : null}
      {archivo ? (
        <Button
          type="button"
          variant="link"
          size="sm"
          className="h-auto max-w-full p-0 text-left whitespace-normal"
          disabled={descargando}
          onClick={() => void descargar()}
        >
          <DownloadIcon aria-hidden="true" />
          <span className="break-all">{archivo.nombreOriginal}</span>
        </Button>
      ) : (
        <span className="text-xs text-muted-foreground">Sin archivo adjunto</span>
      )}
    </span>
  );
}

function Pie({
  enviando,
  onCerrar,
  texto,
}: {
  enviando: boolean;
  onCerrar: () => void;
  texto: string;
}) {
  return (
    <DialogFooter>
      <Button type="button" variant="outline" disabled={enviando} onClick={onCerrar}>
        Cancelar
      </Button>
      <Button type="submit" disabled={enviando}>
        {enviando ? <LoaderCircleIcon className="animate-spin" aria-hidden="true" /> : null}
        {texto}
      </Button>
    </DialogFooter>
  );
}

function FormularioVehiculo({
  vehiculo,
  bases,
  baseSugerida,
  onCerrar,
}: {
  vehiculo: Vehiculo | null;
  bases: Base[];
  baseSugerida: number | null;
  onCerrar: () => void;
}) {
  const queryClient = useQueryClient();
  const editando = vehiculo !== null;
  const form = useForm<ValoresVehiculo>({
    resolver: zodResolver(esquemaVehiculo),
    defaultValues: valoresDe(vehiculo, baseSugerida ?? bases[0]?.id ?? null),
  });

  const [archivos, setArchivos] = useState<Record<DocumentoVehiculo, File | null>>(SIN_ARCHIVOS);
  const [errorArchivo, setErrorArchivo] =
    useState<Record<DocumentoVehiculo, string | null>>(SIN_ERRORES);

  // Si la pantalla se abrió antes de que llegaran las bases, se propone la primera al llegar.
  const primeraBase = bases[0]?.id;
  useEffect(() => {
    if (primeraBase !== undefined && form.getValues('baseId') === '') {
      form.setValue('baseId', String(primeraBase));
    }
  }, [primeraBase, form]);

  function elegirArchivo(tipo: DocumentoVehiculo, archivo: File | null) {
    const error = archivo ? validarArchivoCliente(archivo) : null;
    setErrorArchivo((previo) => ({ ...previo, [tipo]: error }));
    setArchivos((previo) => ({ ...previo, [tipo]: error ? null : archivo }));
  }

  /** Sube los archivos elegidos. Devuelve los que no se pudieron subir. */
  async function subirArchivos(vehiculoId: number): Promise<string[]> {
    const fallidos: string[] = [];
    for (const { tipo, nombre } of DOCUMENTOS) {
      const archivo = archivos[tipo];
      if (!archivo) continue;
      try {
        await subirDocumentoVehiculo(vehiculoId, tipo, archivo);
      } catch (error) {
        fallidos.push(`${nombre}: ${mensajeDeError(error)}`);
      }
    }
    return fallidos;
  }

  async function enviar(valores: ValoresVehiculo) {
    const datos = {
      placa: normalizarPlaca(valores.placa),
      marca: valores.marca,
      modelo: valores.modelo,
      anio: numeroONulo(valores.anio),
      soatVence: valores.soatVence || null,
      revisionTecnicaVence: valores.revisionTecnicaVence || null,
      frecuenciaMantenimientoKm: numeroONulo(valores.frecuenciaMantenimientoKm),
    };
    try {
      let vehiculoId: number;
      if (editando) {
        await api.patch(`/vehiculos/${vehiculo.id}`, datos);
        vehiculoId = vehiculo.id;
      } else {
        const creado = await api.post<{ id: number }>('/vehiculos', {
          ...datos,
          baseId: Number(valores.baseId),
          odometroKm: Number(valores.odometroKm || 0),
          ultimoMantenimientoFecha: valores.ultimoMantenimientoFecha || null,
          ultimoMantenimientoKm: numeroONulo(valores.ultimoMantenimientoKm),
        });
        vehiculoId = creado.id;
      }
      // El vehículo ya quedó guardado: un archivo que falle se avisa y se puede subir al editar.
      const fallidos = await subirArchivos(vehiculoId);
      if (fallidos.length > 0) {
        toast.warning(`El vehículo se guardó, pero no se adjuntó ${fallidos.join(' · ')}`);
      } else {
        toast.success(editando ? 'Vehículo actualizado' : 'Vehículo registrado');
      }
      await queryClient.invalidateQueries({ queryKey: ['vehiculos'] });
      onCerrar();
    } catch (error) {
      toast.error(mensajeDeError(error));
    }
  }

  const enviando = form.formState.isSubmitting;

  return (
    <PantallaFormulario
      titulo={editando ? `Editar vehículo ${vehiculo.placa}` : 'Nuevo vehículo'}
      descripcion={
        editando
          ? 'El odómetro y el mantenimiento se registran con su propia acción, para que quede el historial.'
          : 'Con el odómetro, el último mantenimiento y la frecuencia, el sistema avisa cuándo toca el siguiente.'
      }
      onCerrar={onCerrar}
      bloqueado={enviando}
    >
      <Form {...form}>
        <form
          onSubmit={(evento) => void form.handleSubmit(enviar)(evento)}
          noValidate
          className={FORMULARIO_PANTALLA}
        >
          <div className="grid gap-5 xl:grid-cols-2">
            <SeccionFormulario titulo="Datos del vehículo">
              <div className="grid gap-4 sm:grid-cols-2">
                <Campo
                  control={form.control}
                  name="placa"
                  etiqueta="Placa"
                  ayuda="Por ejemplo, ABC-123."
                  disabled={enviando}
                />
                {editando ? (
                  <div className="flex flex-col gap-2 text-sm">
                    <span className="leading-none font-medium">Base</span>
                    <span className="flex min-h-10 items-center text-muted-foreground">
                      {vehiculo.base.nombre}
                    </span>
                  </div>
                ) : (
                  <FormField
                    control={form.control}
                    name="baseId"
                    render={({ field }) => (
                      <FormItem className="min-w-0 grid-cols-1">
                        <FormLabel>Base</FormLabel>
                        <Select value={field.value} onValueChange={field.onChange}>
                          <FormControl>
                            <SelectTrigger ref={field.ref} className="w-full" disabled={enviando}>
                              <SelectValue placeholder="Elige la base" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            {bases.map((base) => (
                              <SelectItem key={base.id} value={String(base.id)}>
                                {base.nombre}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                )}
                <Campo control={form.control} name="marca" etiqueta="Marca" disabled={enviando} />
                <Campo control={form.control} name="modelo" etiqueta="Modelo" disabled={enviando} />
                <Campo
                  control={form.control}
                  name="anio"
                  etiqueta="Año"
                  numerico
                  maximo={4}
                  disabled={enviando}
                />
                <Campo
                  control={form.control}
                  name="frecuenciaMantenimientoKm"
                  etiqueta="Mantenimiento cada (km)"
                  ayuda="Por ejemplo, 5000."
                  numerico
                  maximo={6}
                  disabled={enviando}
                />
              </div>
            </SeccionFormulario>
            <SeccionFormulario titulo="Documentos">
              <div className="grid gap-4 sm:grid-cols-2">
                <CampoArchivo
                  etiqueta="SOAT: archivo (opcional)"
                  actual={vehiculo?.soatArchivo ?? null}
                  elegido={archivos.soat}
                  error={errorArchivo.soat}
                  disabled={enviando}
                  onElegir={(archivo) => elegirArchivo('soat', archivo)}
                />
                <Campo
                  control={form.control}
                  name="soatVence"
                  etiqueta="SOAT: vence el"
                  tipo="date"
                  disabled={enviando}
                />
                <CampoArchivo
                  etiqueta="Revisión técnica: archivo (opcional)"
                  actual={vehiculo?.revisionTecnicaArchivo ?? null}
                  elegido={archivos['revision-tecnica']}
                  error={errorArchivo['revision-tecnica']}
                  disabled={enviando}
                  onElegir={(archivo) => elegirArchivo('revision-tecnica', archivo)}
                />
                <Campo
                  control={form.control}
                  name="revisionTecnicaVence"
                  etiqueta="Revisión técnica: vence el"
                  tipo="date"
                  disabled={enviando}
                />
              </div>
            </SeccionFormulario>
            {editando ? null : (
              <SeccionFormulario titulo="Odómetro y mantenimiento" className="xl:col-span-2">
                <div className="grid gap-4 sm:grid-cols-3">
                  <Campo
                    control={form.control}
                    name="odometroKm"
                    etiqueta="Odómetro actual (km)"
                    numerico
                    maximo={7}
                    disabled={enviando}
                  />
                  <Campo
                    control={form.control}
                    name="ultimoMantenimientoFecha"
                    etiqueta="Último mantenimiento"
                    tipo="date"
                    disabled={enviando}
                  />
                  <Campo
                    control={form.control}
                    name="ultimoMantenimientoKm"
                    etiqueta="Odómetro de ese mantenimiento (km)"
                    numerico
                    maximo={7}
                    disabled={enviando}
                  />
                </div>
              </SeccionFormulario>
            )}
          </div>
          <BarraAcciones
            enviando={enviando}
            textoConfirmar={editando ? 'Guardar cambios' : 'Registrar vehículo'}
          />
        </form>
      </Form>
    </PantallaFormulario>
  );
}

function valoresDe(vehiculo: Vehiculo | null, baseId: number | null): ValoresVehiculo {
  const texto = (valor: number | null | undefined) => (valor == null ? '' : String(valor));
  return {
    placa: vehiculo?.placa ?? '',
    marca: vehiculo?.marca ?? '',
    modelo: vehiculo?.modelo ?? '',
    anio: texto(vehiculo?.anio),
    baseId: texto(vehiculo?.baseId ?? baseId),
    soatVence: vehiculo?.soatVence ?? '',
    revisionTecnicaVence: vehiculo?.revisionTecnicaVence ?? '',
    frecuenciaMantenimientoKm: texto(vehiculo?.frecuenciaMantenimientoKm),
    odometroKm: texto(vehiculo?.odometroKm),
    ultimoMantenimientoFecha: vehiculo?.ultimoMantenimientoFecha ?? '',
    ultimoMantenimientoKm: texto(vehiculo?.ultimoMantenimientoKm),
  };
}

/** Lectura del odómetro a mano: no puede ser menor que la anterior. */
function DialogoOdometro({ vehiculo, onCerrar }: { vehiculo: Vehiculo; onCerrar: () => void }) {
  const queryClient = useQueryClient();
  const esquema = useMemo(
    () =>
      z.object({
        km: kmTexto(true).refine((v) => !ENTERO.test(v) || Number(v) >= vehiculo.odometroKm, {
          message: `No puede ser menor que el anterior (${km(vehiculo.odometroKm)})`,
        }),
        nota: z.string().trim().max(300, 'Máximo 300 caracteres'),
      }),
    [vehiculo.odometroKm],
  );
  const form = useForm<z.infer<typeof esquema>>({
    resolver: zodResolver(esquema),
    defaultValues: { km: '', nota: '' },
  });
  const enviando = form.formState.isSubmitting;

  async function enviar(valores: z.infer<typeof esquema>) {
    try {
      await api.post(`/vehiculos/${vehiculo.id}/odometro`, {
        km: Number(valores.km),
        nota: valores.nota || null,
      });
      toast.success('Odómetro registrado');
      await queryClient.invalidateQueries({ queryKey: ['vehiculos'] });
      onCerrar();
    } catch (error) {
      toast.error(mensajeDeError(error));
    }
  }

  return (
    <Dialog open onOpenChange={(abierto) => (abierto || enviando ? undefined : onCerrar())}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Registrar odómetro de {vehiculo.placa}</DialogTitle>
          <DialogDescription>
            Última lectura: <span className="cifras">{km(vehiculo.odometroKm)}</span>.
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form
            onSubmit={(evento) => void form.handleSubmit(enviar)(evento)}
            noValidate
            className="flex flex-col gap-4"
          >
            <Campo
              control={form.control}
              name="km"
              etiqueta="Odómetro (km)"
              numerico
              disabled={enviando}
            />
            <Campo
              control={form.control}
              name="nota"
              etiqueta="Nota"
              ayuda="Opcional."
              disabled={enviando}
            />
            <Pie enviando={enviando} onCerrar={onCerrar} texto="Registrar odómetro" />
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

/** Mantenimiento hecho: reinicia la cuenta de kilómetros para el siguiente. */
function DialogoMantenimiento({
  vehiculo,
  onCerrar,
}: {
  vehiculo: Vehiculo;
  onCerrar: () => void;
}) {
  const queryClient = useQueryClient();
  const minimo = vehiculo.ultimoMantenimientoKm ?? 0;
  const esquema = useMemo(
    () =>
      z.object({
        fecha: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/, 'Indica la fecha')
          .refine((v) => v <= hoyLocal(), { message: 'La fecha no puede ser futura' }),
        km: kmTexto(true).refine((v) => !ENTERO.test(v) || Number(v) >= minimo, {
          message: `No puede ser menor que el del mantenimiento anterior (${km(minimo)})`,
        }),
        frecuenciaKm: frecuenciaTexto.refine((v) => v !== '', {
          message: 'Indica cada cuántos kilómetros toca',
        }),
        nota: z.string().trim().max(300, 'Máximo 300 caracteres'),
      }),
    [minimo],
  );
  const form = useForm<z.infer<typeof esquema>>({
    resolver: zodResolver(esquema),
    defaultValues: {
      fecha: hoyLocal(),
      km: String(vehiculo.odometroKm),
      frecuenciaKm:
        vehiculo.frecuenciaMantenimientoKm == null
          ? ''
          : String(vehiculo.frecuenciaMantenimientoKm),
      nota: '',
    },
  });
  const enviando = form.formState.isSubmitting;

  async function enviar(valores: z.infer<typeof esquema>) {
    try {
      await api.post(`/vehiculos/${vehiculo.id}/mantenimiento`, {
        fecha: valores.fecha,
        km: Number(valores.km),
        frecuenciaKm: Number(valores.frecuenciaKm),
        nota: valores.nota || null,
      });
      toast.success('Mantenimiento registrado');
      await queryClient.invalidateQueries({ queryKey: ['vehiculos'] });
      onCerrar();
    } catch (error) {
      toast.error(mensajeDeError(error));
    }
  }

  return (
    <Dialog open onOpenChange={(abierto) => (abierto || enviando ? undefined : onCerrar())}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Registrar mantenimiento de {vehiculo.placa}</DialogTitle>
          <DialogDescription>
            El siguiente mantenimiento se cuenta desde el odómetro que indiques aquí.
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form
            onSubmit={(evento) => void form.handleSubmit(enviar)(evento)}
            noValidate
            className="flex flex-col gap-4"
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <Campo
                control={form.control}
                name="fecha"
                etiqueta="Fecha del mantenimiento"
                tipo="date"
                disabled={enviando}
              />
              <Campo
                control={form.control}
                name="km"
                etiqueta="Odómetro (km)"
                numerico
                disabled={enviando}
              />
            </div>
            <Campo
              control={form.control}
              name="frecuenciaKm"
              etiqueta="Siguiente mantenimiento cada (km)"
              numerico
              disabled={enviando}
            />
            <Campo
              control={form.control}
              name="nota"
              etiqueta="Nota"
              ayuda="Opcional: taller, trabajo realizado."
              disabled={enviando}
            />
            <Pie enviando={enviando} onCerrar={onCerrar} texto="Registrar mantenimiento" />
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

/** Ficha del vehículo con el historial de lecturas del odómetro. */
function DialogoHistorial({ vehiculo, onCerrar }: { vehiculo: Vehiculo; onCerrar: () => void }) {
  const consulta = useQuery({
    queryKey: ['vehiculos', 'detalle', vehiculo.id],
    queryFn: () => api.get<VehiculoDetalle>(`/vehiculos/${vehiculo.id}`),
  });
  const detalle = consulta.data ?? null;
  const dato = (etiqueta: string, valor: ReactNode) => (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{etiqueta}</dt>
      <dd className="text-sm break-words">{valor ?? '—'}</dd>
    </div>
  );
  const actual = detalle ?? vehiculo;

  return (
    <Dialog open onOpenChange={(abierto) => (abierto ? undefined : onCerrar())}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>
            {vehiculo.placa} · {vehiculo.marca} {vehiculo.modelo}
          </DialogTitle>
          <DialogDescription>Documentos, mantenimiento y lecturas del odómetro.</DialogDescription>
        </DialogHeader>
        <Alertas alertas={actual.alertas} />
        <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3">
          {dato('Odómetro', <span className="cifras">{km(actual.odometroKm)}</span>)}
          {dato(
            'Último mantenimiento',
            actual.ultimoMantenimientoKm === null ? null : (
              <span className="cifras">
                {km(actual.ultimoMantenimientoKm)}
                {actual.ultimoMantenimientoFecha
                  ? ` · ${formatearFecha(actual.ultimoMantenimientoFecha)}`
                  : ''}
              </span>
            ),
          )}
          {dato(
            'Próximo mantenimiento',
            actual.mantenimiento.proximoKm === null ? null : (
              <span className="cifras">{km(actual.mantenimiento.proximoKm)}</span>
            ),
          )}
          {dato(
            'SOAT',
            <DocumentoAdjunto
              vehiculoId={actual.id}
              tipo="soat"
              numero={actual.soat}
              vence={actual.soatVence}
              archivo={actual.soatArchivo ?? null}
            />,
          )}
          {dato(
            'Revisión técnica',
            <DocumentoAdjunto
              vehiculoId={actual.id}
              tipo="revision-tecnica"
              numero={actual.revisionTecnica}
              vence={actual.revisionTecnicaVence}
              archivo={actual.revisionTecnicaArchivo ?? null}
            />,
          )}
          {dato(
            'Cuadrilla',
            actual.cuadrillas.length > 0 ? actual.cuadrillas.map((c) => c.codigo).join(', ') : null,
          )}
        </dl>

        <section aria-labelledby="titulo-lecturas" className="flex flex-col gap-2">
          <h3 id="titulo-lecturas" className="text-sm font-semibold">
            Lecturas del odómetro
          </h3>
          {consulta.isLoading ? (
            <Skeleton className="h-16 w-full" />
          ) : consulta.isError ? (
            <p role="alert" className="text-sm text-error">
              {mensajeDeError(consulta.error)}
            </p>
          ) : detalle && detalle.lecturas.length > 0 ? (
            <ul className="divide-y rounded-md border bg-card">
              {detalle.lecturas.map((lectura) => (
                <li
                  key={lectura.id}
                  className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 px-3 py-2 text-sm"
                >
                  <span className="cifras font-medium">
                    {km(lectura.km)}
                    <span className="font-normal text-muted-foreground">
                      {' '}
                      (+{(lectura.km - lectura.kmAnterior).toLocaleString('es-PE')})
                    </span>
                  </span>
                  <span className="cifras text-xs text-muted-foreground">
                    {formatearFechaHora(lectura.registradoEn)}
                  </span>
                  <span className="w-full text-xs text-muted-foreground">
                    {ORIGEN[lectura.origen]}
                    {lectura.servicio ? ` · acta ${lectura.servicio.codigoActa}` : ''}
                    {lectura.usuario ? ` · ${lectura.usuario.nombre}` : ''}
                    {lectura.nota ? ` · ${lectura.nota}` : ''}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">Todavía no hay lecturas registradas.</p>
          )}
        </section>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onCerrar}>
            Cerrar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ───────────── Pantalla ─────────────

type Accion =
  | { tipo: 'odometro' | 'mantenimiento' | 'historial'; vehiculo: Vehiculo }
  | { tipo: 'estado'; vehiculo: Vehiculo; activar: boolean };

export function PaginaVehiculos() {
  const { usuario } = useAuth();
  const operar = puedeOperar(usuario?.rol);
  const queryClient = useQueryClient();
  const bases = useBasesVisibles().lista;
  const idAlertas = useId();
  const [base, setBase] = useState<string>(TODAS_BASES);
  const [estado, setEstado] = useState<Estado>('activos');
  const [soloAlertas, setSoloAlertas] = useState(false);
  const [dialogo, setDialogo] = useState<{ abierto: boolean; vehiculo: Vehiculo | null }>({
    abierto: false,
    vehiculo: null,
  });
  const [accion, setAccion] = useState<Accion | null>(null);

  const consulta = useQuery({
    queryKey: ['vehiculos', { base, estado }],
    queryFn: () =>
      api.get<Vehiculo[]>('/vehiculos', {
        query: {
          baseId: base === TODAS_BASES ? undefined : Number(base),
          activo: PARAM_ACTIVO[estado],
        },
      }),
  });
  const todos = useMemo(() => consulta.data ?? [], [consulta.data]);
  const conAlerta = todos.filter((v) => v.alertas.length > 0).length;
  const datos = useMemo(
    () => (soloAlertas ? todos.filter((v) => v.alertas.length > 0) : todos),
    [todos, soloAlertas],
  );

  const mutacionEstado = useMutation({
    mutationFn: (d: { vehiculo: Vehiculo; activar: boolean; motivo: string }) =>
      api.post(`/vehiculos/${d.vehiculo.id}/${d.activar ? 'activar' : 'inactivar'}`, {
        motivo: d.motivo,
      }),
    onSuccess: async (_resultado, variables) => {
      toast.success(variables.activar ? 'Vehículo activado' : 'Vehículo inactivado');
      await queryClient.invalidateQueries({ queryKey: ['vehiculos'] });
      await queryClient.invalidateQueries({ queryKey: ['cuadrillas'] });
      setAccion(null);
    },
    onError: (error) => toast.error(mensajeDeError(error)),
  });

  const columnas = useMemo<ColumnaTabla<Vehiculo>[]>(() => {
    const col = crearColumnas<Vehiculo>();
    return [
      col.accessor((v) => `${v.placa} ${v.marca} ${v.modelo}`, {
        id: 'vehiculo',
        header: 'Vehículo',
        cell: (ctx) => {
          const v = ctx.row.original;
          return (
            <div className="min-w-36">
              <span className="cifras font-medium">{v.placa}</span>
              <span className="block text-xs text-muted-foreground">
                {v.marca} {v.modelo}
                {v.anio ? ` · ${v.anio}` : ''}
              </span>
            </div>
          );
        },
      }),
      col.display({
        id: 'base',
        header: 'Base',
        cell: (ctx) => ctx.row.original.base.nombre,
        meta: { className: 'w-24' },
      }),
      col.accessor((v) => v.cuadrillas.map((c) => c.codigo).join(', '), {
        id: 'cuadrilla',
        header: 'Cuadrilla',
        cell: (ctx) => ctx.getValue() || <span className="text-muted-foreground">Sin asignar</span>,
        meta: { className: 'w-32' },
      }),
      col.display({
        id: 'odometro',
        header: 'Odómetro',
        cell: (ctx) => <span className="cifras">{km(ctx.row.original.odometroKm)}</span>,
        meta: { alineacion: 'derecha', className: 'w-32' },
      }),
      col.display({
        id: 'mantenimiento',
        header: 'Próximo mantenimiento',
        cell: (ctx) => {
          const { proximoKm, faltanKm } = ctx.row.original.mantenimiento;
          if (proximoKm === null || faltanKm === null) {
            return <span className="text-muted-foreground">Sin frecuencia</span>;
          }
          return (
            <div className="min-w-32">
              <span className="cifras">{km(proximoKm)}</span>
              <span className="cifras block text-xs text-muted-foreground">
                {faltanKm > 0 ? `faltan ${km(faltanKm)}` : `pasado por ${km(-faltanKm)}`}
              </span>
            </div>
          );
        },
      }),
      col.display({
        id: 'alertas',
        header: 'Alertas',
        cell: (ctx) =>
          ctx.row.original.activo ? <Alertas alertas={ctx.row.original.alertas} /> : '—',
      }),
      col.accessor('activo', {
        header: 'Estado',
        cell: (ctx) => <ActivoBadge activo={ctx.row.original.activo} />,
        meta: { className: 'w-24' },
      }),
      col.display({
        id: 'acciones',
        header: '',
        meta: { alineacion: 'derecha', className: 'w-14' },
        cell: (ctx) => {
          const vehiculo = ctx.row.original;
          return (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={`Acciones del vehículo ${vehiculo.placa}`}
                >
                  <MoreHorizontalIcon aria-hidden="true" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => setAccion({ tipo: 'historial', vehiculo })}>
                  Ver ficha e historial
                </DropdownMenuItem>
                {operar ? (
                  <>
                    <DropdownMenuItem
                      disabled={!vehiculo.activo}
                      onSelect={() => setAccion({ tipo: 'odometro', vehiculo })}
                    >
                      Registrar odómetro
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      disabled={!vehiculo.activo}
                      onSelect={() => setAccion({ tipo: 'mantenimiento', vehiculo })}
                    >
                      Registrar mantenimiento
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onSelect={() => setDialogo({ abierto: true, vehiculo })}>
                      Editar
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      variant={vehiculo.activo ? 'destructive' : 'default'}
                      onSelect={() =>
                        setAccion({ tipo: 'estado', vehiculo, activar: !vehiculo.activo })
                      }
                    >
                      {vehiculo.activo ? 'Inactivar' : 'Activar'}
                    </DropdownMenuItem>
                  </>
                ) : null}
              </DropdownMenuContent>
            </DropdownMenu>
          );
        },
      }),
    ];
  }, [operar]);

  const estadoAccion = accion?.tipo === 'estado' ? accion : null;

  return (
    <>
      <PageHeader
        titulo="Vehículos"
        descripcion="Unidades de las cuadrillas: documentos, odómetro y mantenimiento por kilometraje. El sistema avisa cuando se acerca el mantenimiento o vence el SOAT o la revisión técnica."
        acciones={
          operar ? (
            <Button
              variant="principal"
              onClick={() => setDialogo({ abierto: true, vehiculo: null })}
            >
              <PlusIcon aria-hidden="true" />
              Nuevo vehículo
            </Button>
          ) : null
        }
      />

      {conAlerta > 0 ? (
        <p
          role="status"
          className="mb-4 flex items-start gap-2 rounded-md bg-advertencia-fondo px-4 py-3 text-sm text-advertencia"
        >
          <TriangleAlertIcon className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>
            {conAlerta === 1
              ? '1 vehículo necesita atención'
              : `${conAlerta} vehículos necesitan atención`}
            : mantenimiento cercano o documentos por vencer.
          </span>
        </p>
      ) : null}

      {consulta.isError ? (
        <div role="alert" className="rounded-md bg-error-fondo px-4 py-3 text-sm text-error">
          {mensajeDeError(consulta.error)}
        </div>
      ) : (
        <DataTable
          titulo="Vehículos"
          columnas={columnas}
          datos={datos}
          cargando={consulta.isLoading}
          textoBusqueda="Buscar por placa, marca o cuadrilla"
          obtenerIdFila={(fila) => String(fila.id)}
          barra={
            <div className="flex flex-wrap items-center gap-2">
              <Select value={base} onValueChange={setBase}>
                <SelectTrigger className="w-40" aria-label="Base">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <OpcionesBase bases={bases} todas={TODAS_BASES} />
                </SelectContent>
              </Select>
              <Select value={estado} onValueChange={(valor) => setEstado(valor as Estado)}>
                <SelectTrigger className="w-36" aria-label="Estado">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="activos">Solo activos</SelectItem>
                  <SelectItem value="todos">Todos</SelectItem>
                  <SelectItem value="inactivos">Solo inactivos</SelectItem>
                </SelectContent>
              </Select>
              <label
                htmlFor={idAlertas}
                className="flex min-h-8 cursor-pointer items-center gap-2 text-sm"
              >
                <input
                  id={idAlertas}
                  type="checkbox"
                  checked={soloAlertas}
                  onChange={(evento) => setSoloAlertas(evento.target.checked)}
                  className="size-4 accent-primary"
                />
                Solo con alertas
              </label>
            </div>
          }
          vacio={{
            titulo: soloAlertas ? 'Ningún vehículo tiene alertas' : 'No hay vehículos registrados',
          }}
        />
      )}

      {dialogo.abierto ? (
        <FormularioVehiculo
          vehiculo={dialogo.vehiculo}
          bases={bases}
          baseSugerida={base === TODAS_BASES ? null : Number(base)}
          onCerrar={() => setDialogo({ abierto: false, vehiculo: null })}
        />
      ) : null}
      {accion?.tipo === 'odometro' ? (
        <DialogoOdometro vehiculo={accion.vehiculo} onCerrar={() => setAccion(null)} />
      ) : null}
      {accion?.tipo === 'mantenimiento' ? (
        <DialogoMantenimiento vehiculo={accion.vehiculo} onCerrar={() => setAccion(null)} />
      ) : null}
      {accion?.tipo === 'historial' ? (
        <DialogoHistorial vehiculo={accion.vehiculo} onCerrar={() => setAccion(null)} />
      ) : null}
      <MotivoDialog
        abierto={estadoAccion !== null}
        onAbiertoChange={(abierto) => (abierto ? undefined : setAccion(null))}
        titulo={
          estadoAccion?.activar
            ? `Activar vehículo ${estadoAccion.vehiculo.placa}`
            : `Inactivar vehículo ${estadoAccion?.vehiculo.placa ?? ''}`
        }
        descripcion={
          estadoAccion?.activar
            ? 'El vehículo volverá a estar disponible para asignarlo a una cuadrilla.'
            : 'El vehículo deja de avisar y se quita de su cuadrilla. No se borra: queda en la bitácora.'
        }
        textoConfirmar={estadoAccion?.activar ? 'Activar' : 'Inactivar'}
        destructivo={!estadoAccion?.activar}
        onConfirmar={async (motivo) => {
          if (estadoAccion) await mutacionEstado.mutateAsync({ ...estadoAccion, motivo });
        }}
      />
    </>
  );
}
