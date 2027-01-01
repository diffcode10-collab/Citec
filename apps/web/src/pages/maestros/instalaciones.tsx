import { avisoDeUbicacion, type UbicacionRegistrada } from '@citec/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { DownloadIcon, LoaderCircleIcon, PlusIcon, UploadIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { ActivoBadge } from '@/components/activo-badge';
import { AvisoUbicacion } from '@/components/aviso-ubicacion';
import { ImportarDialog } from '@/components/importar-dialog';
import { MotivoDialog } from '@/components/motivo-dialog';
import { PageHeader } from '@/components/page-header';
import {
  BarraAcciones,
  FORMULARIO_PANTALLA,
  PantallaFormulario,
  SeccionFormulario,
} from '@/components/pantalla-formulario';
import { Badge } from '@/components/ui/badge';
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
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { api, mensajeDeError } from '@/lib/api';
import { useBasesVisibles } from '@/lib/bases';
import { descargarArchivo, importarArchivo, type ResultadoImportacion } from '@/lib/archivos';
import { useAuth } from '@/lib/auth';
import { useCatalogoItems, type Base, type RefCatalogo } from '@/lib/datos';
import { puedeAdministrar, puedeOperar } from '@/lib/permisos';

export interface Tanque {
  id: number;
  instalacionId: number;
  serie: string;
  capacidadGal: string;
  tipoId: number | null;
  anioFabricacion: number | null;
  activo: boolean;
  tipo: RefCatalogo | null;
}

export interface InstalacionBase {
  id: number;
  numero: string;
  razonSocial: string;
  tipoId: number | null;
  baseId: number;
  direccion: string | null;
  distrito: string | null;
  provincia: string | null;
  departamento: string | null;
  ubigeo: string | null;
  latitud: string | null;
  longitud: string | null;
  /** REQ-132: la que tiene Solgas, para compararla. */
  ubicacionSolgas?: { latitud: string; longitud: string } | null;
  enlaceMapa: string | null;
  zonaMovilizacion: string | null;
  contactoNombre: string | null;
  contactoTelefono: string | null;
  contactoCorreo?: string | null;
  /** REQ-117: qué piden para dejar entrar. */
  requisitosAcceso?: string | null;
  observaciones: string | null;
  activo: boolean;
  tipo: RefCatalogo | null;
  base: RefCatalogo;
}

interface InstalacionListado extends InstalacionBase {
  tanquesActivos: number;
}

interface InstalacionDetalle extends InstalacionBase {
  tanques: Tanque[];
}

interface PaginaInstalaciones {
  total: number;
  pagina: number;
  porPagina: number;
  datos: InstalacionListado[];
}

type Estado = 'todos' | 'activos' | 'inactivos';
const PARAM_ACTIVO: Record<Estado, boolean | undefined> = {
  todos: undefined,
  activos: true,
  inactivos: false,
};
const TODAS = '__todas__';
const SIN_TIPO = '__sin__';
const POR_PAGINA = 25;

// ───────────── Alta / edición de instalación ─────────────

const esquemaInstalacion = z.object({
  numero: z.string().trim().min(1, 'Indica el número').max(20),
  razonSocial: z.string().trim().min(2, 'Indica la razón social').max(200),
  baseId: z.string().min(1, 'Elige la base'),
  tipoId: z.string(),
  direccion: z.string().trim().max(300),
  distrito: z.string().trim().max(80),
  provincia: z.string().trim().max(80),
  departamento: z.string().trim().max(80),
  ubigeo: z
    .string()
    .trim()
    .refine((v) => v === '' || /^\d{6}$/.test(v), 'El ubigeo tiene 6 dígitos'),
  latitud: z
    .string()
    .trim()
    .refine((v) => v === '' || /^-?\d{1,3}(\.\d{1,7})?$/.test(v), 'Latitud no válida'),
  longitud: z
    .string()
    .trim()
    .refine((v) => v === '' || /^-?\d{1,3}(\.\d{1,7})?$/.test(v), 'Longitud no válida'),
  contactoNombre: z.string().trim().max(120),
  contactoTelefono: z.string().trim().max(60),
  contactoCorreo: z
    .string()
    .trim()
    .max(120)
    .refine((v) => v === '' || z.email().safeParse(v).success, 'El correo no es válido'),
  requisitosAcceso: z.string().trim().max(1000),
  observaciones: z.string().trim().max(2000),
});
type ValoresInstalacion = z.infer<typeof esquemaInstalacion>;

interface PropsInstalacion {
  instalacion: InstalacionBase | null;
  bases: Base[];
  tipos: RefCatalogo[];
  baseSugerida: number | null;
  /** Recibe la instalación guardada (p. ej. para elegirla en el alta guiada de Operaciones). */
  onGuardada?: (instalacion: InstalacionBase) => void;
}

/** Alta o edición en pantalla completa (REQ-163). Se monta al abrirla, con los datos del momento. */
export function DialogoInstalacion({
  abierto,
  onAbiertoChange,
  ...props
}: PropsInstalacion & {
  abierto: boolean;
  onAbiertoChange: (abierto: boolean) => void;
}) {
  return abierto ? (
    <FormularioInstalacion {...props} onCerrar={() => onAbiertoChange(false)} />
  ) : null;
}

function FormularioInstalacion({
  instalacion,
  bases,
  tipos,
  baseSugerida,
  onGuardada,
  onCerrar,
}: PropsInstalacion & { onCerrar: () => void }) {
  const queryClient = useQueryClient();
  const editando = instalacion !== null;
  const form = useForm<ValoresInstalacion>({
    resolver: zodResolver(esquemaInstalacion),
    defaultValues: {
      numero: instalacion?.numero ?? '',
      razonSocial: instalacion?.razonSocial ?? '',
      baseId: instalacion ? String(instalacion.baseId) : baseSugerida ? String(baseSugerida) : '',
      tipoId: instalacion?.tipoId ? String(instalacion.tipoId) : SIN_TIPO,
      direccion: instalacion?.direccion ?? '',
      distrito: instalacion?.distrito ?? '',
      provincia: instalacion?.provincia ?? '',
      departamento: instalacion?.departamento ?? '',
      ubigeo: instalacion?.ubigeo ?? '',
      latitud: instalacion?.latitud ?? '',
      longitud: instalacion?.longitud ?? '',
      contactoNombre: instalacion?.contactoNombre ?? '',
      contactoTelefono: instalacion?.contactoTelefono ?? '',
      contactoCorreo: instalacion?.contactoCorreo ?? '',
      requisitosAcceso: instalacion?.requisitosAcceso ?? '',
      observaciones: instalacion?.observaciones ?? '',
    },
  });

  // Se revisa al salir del campo: mientras se escribe, una coordenada a medias siempre cae lejos.
  const [ubicacion, setUbicacion] = useState<UbicacionRegistrada | null>(instalacion);
  const revisarUbicacion = () => setUbicacion(form.getValues());

  async function enviar(valores: ValoresInstalacion) {
    const cuerpo = {
      numero: valores.numero,
      razonSocial: valores.razonSocial,
      baseId: Number(valores.baseId),
      tipoId: valores.tipoId === SIN_TIPO ? null : Number(valores.tipoId),
      direccion: valores.direccion || null,
      distrito: valores.distrito || null,
      provincia: valores.provincia || null,
      departamento: valores.departamento || null,
      ubigeo: valores.ubigeo || null,
      latitud: valores.latitud || null,
      longitud: valores.longitud || null,
      contactoNombre: valores.contactoNombre || null,
      contactoTelefono: valores.contactoTelefono || null,
      contactoCorreo: valores.contactoCorreo || null,
      requisitosAcceso: valores.requisitosAcceso || null,
      observaciones: valores.observaciones || null,
    };
    try {
      let guardada: InstalacionBase;
      if (editando) {
        guardada = await api.patch<InstalacionBase>(`/instalaciones/${instalacion.id}`, cuerpo);
        toast.success('Instalación actualizada');
      } else {
        guardada = await api.post<InstalacionBase>('/instalaciones', cuerpo);
        toast.success('Instalación creada');
      }
      await queryClient.invalidateQueries({ queryKey: ['instalaciones'] });
      onCerrar();
      onGuardada?.(guardada);
    } catch (error) {
      toast.error(mensajeDeError(error));
    }
  }

  const enviando = form.formState.isSubmitting;

  return (
    <PantallaFormulario
      titulo={editando ? 'Editar instalación' : 'Nueva instalación'}
      descripcion="Datos del cliente de Solgas. Los tanques se gestionan desde el detalle."
      onCerrar={onCerrar}
      bloqueado={enviando}
    >
      <Form {...form}>
        <form
          onSubmit={(evento) => void form.handleSubmit(enviar)(evento)}
          noValidate
          className={FORMULARIO_PANTALLA}
        >
          <div className="grid items-start gap-5 xl:grid-cols-2">
            <div className="flex min-w-0 flex-col gap-5">
              <SeccionFormulario titulo="Datos de la instalación">
                <div className="grid gap-4 sm:grid-cols-2">
                  <FormField
                    control={form.control}
                    name="numero"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Número de instalación</FormLabel>
                        <FormControl>
                          <Input autoComplete="off" disabled={enviando} {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="razonSocial"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Razón social</FormLabel>
                        <FormControl>
                          <Input autoComplete="off" disabled={enviando} {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="baseId"
                    render={({ field }) => (
                      <FormItem className="min-w-0 grid-cols-1">
                        <FormLabel>Base</FormLabel>
                        <Select
                          value={field.value}
                          onValueChange={field.onChange}
                          disabled={enviando}
                        >
                          <FormControl>
                            <SelectTrigger ref={field.ref} className="w-full">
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
                  <FormField
                    control={form.control}
                    name="tipoId"
                    render={({ field }) => (
                      <FormItem className="min-w-0 grid-cols-1">
                        <FormLabel>Tipo</FormLabel>
                        <Select
                          value={field.value}
                          onValueChange={field.onChange}
                          disabled={enviando}
                        >
                          <FormControl>
                            <SelectTrigger className="w-full">
                              <SelectValue />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            <SelectItem value={SIN_TIPO}>Sin tipo</SelectItem>
                            {tipos.map((tipo) => (
                              <SelectItem key={tipo.id} value={String(tipo.id)}>
                                {tipo.nombre}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
              </SeccionFormulario>
              <SeccionFormulario titulo="Ubicación">
                <FormField
                  control={form.control}
                  name="direccion"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Dirección</FormLabel>
                      <FormControl>
                        <Input autoComplete="off" disabled={enviando} {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <div className="grid gap-4 sm:grid-cols-3">
                  <FormField
                    control={form.control}
                    name="distrito"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Distrito</FormLabel>
                        <FormControl>
                          <Input autoComplete="off" disabled={enviando} {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="provincia"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Provincia</FormLabel>
                        <FormControl>
                          <Input autoComplete="off" disabled={enviando} {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="departamento"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Departamento</FormLabel>
                        <FormControl>
                          <Input autoComplete="off" disabled={enviando} {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="ubigeo"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Ubigeo</FormLabel>
                        <FormControl>
                          <Input
                            inputMode="numeric"
                            autoComplete="off"
                            disabled={enviando}
                            {...field}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="latitud"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Latitud</FormLabel>
                        <FormControl>
                          <Input
                            inputMode="decimal"
                            autoComplete="off"
                            disabled={enviando}
                            {...field}
                            onBlur={() => {
                              field.onBlur();
                              revisarUbicacion();
                            }}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="longitud"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Longitud</FormLabel>
                        <FormControl>
                          <Input
                            inputMode="decimal"
                            autoComplete="off"
                            disabled={enviando}
                            {...field}
                            onBlur={() => {
                              field.onBlur();
                              revisarUbicacion();
                            }}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
                <div role="status" className="empty:hidden">
                  <AvisoUbicacion
                    registrada={ubicacion}
                    solgas={instalacion?.ubicacionSolgas ?? null}
                  />
                </div>
              </SeccionFormulario>
            </div>
            <div className="flex min-w-0 flex-col gap-5">
              <SeccionFormulario titulo="Contacto">
                <div className="grid gap-4 sm:grid-cols-2">
                  <FormField
                    control={form.control}
                    name="contactoNombre"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Contacto</FormLabel>
                        <FormControl>
                          <Input autoComplete="off" disabled={enviando} {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="contactoTelefono"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Teléfono del contacto</FormLabel>
                        <FormControl>
                          <Input autoComplete="off" disabled={enviando} {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="contactoCorreo"
                    render={({ field }) => (
                      <FormItem className="sm:col-span-2">
                        <FormLabel>Correo del contacto</FormLabel>
                        <FormControl>
                          <Input
                            type="email"
                            inputMode="email"
                            autoComplete="off"
                            disabled={enviando}
                            {...field}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
              </SeccionFormulario>
              <SeccionFormulario titulo="Acceso y observaciones">
                <FormField
                  control={form.control}
                  name="requisitosAcceso"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Requisitos de acceso</FormLabel>
                      <FormControl>
                        <Textarea rows={2} maxLength={1000} disabled={enviando} {...field} />
                      </FormControl>
                      <FormDescription>
                        SCTR, inducción, EPP, horario de ingreso… Se ven al programar el servicio.
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="observaciones"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Observaciones</FormLabel>
                      <FormControl>
                        <Textarea rows={2} maxLength={2000} disabled={enviando} {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </SeccionFormulario>
            </div>
          </div>
          <BarraAcciones
            enviando={enviando}
            textoConfirmar={editando ? 'Guardar cambios' : 'Crear instalación'}
          />
        </form>
      </Form>
    </PantallaFormulario>
  );
}

// ───────────── Tanques ─────────────

const esquemaTanque = z.object({
  serie: z.string().trim().min(1, 'Indica la serie').max(40),
  capacidadGal: z
    .string()
    .trim()
    .refine((v) => /^\d{1,8}(\.\d{1,2})?$/.test(v) && Number(v) > 0, 'Capacidad mayor que cero'),
  tipoId: z.string(),
  anioFabricacion: z
    .string()
    .trim()
    .refine((v) => v === '' || /^\d{4}$/.test(v), 'Año de 4 dígitos'),
});
type ValoresTanque = z.infer<typeof esquemaTanque>;

export function DialogoTanque({
  instalacionId,
  tanque,
  tiposTanque,
  onCerrar,
  serieInicial = '',
  onGuardado,
}: {
  instalacionId: number;
  tanque: Tanque | null;
  tiposTanque: RefCatalogo[];
  onCerrar: () => void;
  /** Serie propuesta al agregar (p. ej. la leída del código de acta). */
  serieInicial?: string;
  /** Recibe el tanque guardado (p. ej. para elegirlo en el alta guiada de Operaciones). */
  onGuardado?: (tanque: Tanque) => void;
}) {
  const queryClient = useQueryClient();
  const editando = tanque !== null;
  const form = useForm<ValoresTanque>({
    resolver: zodResolver(esquemaTanque),
    defaultValues: { serie: '', capacidadGal: '', tipoId: SIN_TIPO, anioFabricacion: '' },
  });

  useEffect(() => {
    form.reset({
      serie: tanque?.serie ?? serieInicial,
      capacidadGal: tanque?.capacidadGal ?? '',
      tipoId: tanque?.tipoId ? String(tanque.tipoId) : SIN_TIPO,
      anioFabricacion: tanque?.anioFabricacion ? String(tanque.anioFabricacion) : '',
    });
  }, [tanque, serieInicial, form]);

  async function enviar(valores: ValoresTanque) {
    const cuerpo = {
      serie: valores.serie,
      capacidadGal: valores.capacidadGal,
      tipoId: valores.tipoId === SIN_TIPO ? null : Number(valores.tipoId),
      anioFabricacion: valores.anioFabricacion === '' ? null : Number(valores.anioFabricacion),
    };
    try {
      let guardado: Tanque;
      if (editando) {
        guardado = await api.patch<Tanque>(`/instalaciones/tanques/${tanque.id}`, cuerpo);
        toast.success('Tanque actualizado');
      } else {
        guardado = await api.post<Tanque>(`/instalaciones/${instalacionId}/tanques`, cuerpo);
        toast.success('Tanque agregado');
      }
      await queryClient.invalidateQueries({ queryKey: ['instalacion', instalacionId] });
      await queryClient.invalidateQueries({ queryKey: ['instalaciones'] });
      onCerrar();
      onGuardado?.(guardado);
    } catch (error) {
      toast.error(mensajeDeError(error));
    }
  }

  const enviando = form.formState.isSubmitting;

  return (
    <Dialog open onOpenChange={(abierto) => (abierto || enviando ? undefined : onCerrar())}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{editando ? 'Editar tanque' : 'Agregar tanque'}</DialogTitle>
          <DialogDescription>Serie única dentro de la instalación.</DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form
            onSubmit={(evento) => void form.handleSubmit(enviar)(evento)}
            noValidate
            className="flex flex-col gap-4"
          >
            <FormField
              control={form.control}
              name="serie"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Serie</FormLabel>
                  <FormControl>
                    <Input autoComplete="off" disabled={enviando} {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <div className="grid grid-cols-2 gap-3">
              <FormField
                control={form.control}
                name="capacidadGal"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Capacidad (gal)</FormLabel>
                    <FormControl>
                      <Input
                        inputMode="decimal"
                        autoComplete="off"
                        disabled={enviando}
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="anioFabricacion"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Año</FormLabel>
                    <FormControl>
                      <Input
                        inputMode="numeric"
                        autoComplete="off"
                        disabled={enviando}
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>
            <FormField
              control={form.control}
              name="tipoId"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Tipo de tanque</FormLabel>
                  <Select value={field.value} onValueChange={field.onChange} disabled={enviando}>
                    <FormControl>
                      <SelectTrigger className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value={SIN_TIPO}>Sin tipo</SelectItem>
                      {tiposTanque.map((tipo) => (
                        <SelectItem key={tipo.id} value={String(tipo.id)}>
                          {tipo.nombre}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
            <DialogFooter className="mt-1">
              <Button type="button" variant="outline" disabled={enviando} onClick={onCerrar}>
                Cancelar
              </Button>
              <Button type="submit" disabled={enviando}>
                {enviando ? <LoaderCircleIcon className="animate-spin" aria-hidden="true" /> : null}
                {editando ? 'Guardar' : 'Agregar'}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

function Dato({ etiqueta, valor }: { etiqueta: string; valor: string | null }) {
  return (
    <div>
      <p className="text-xs text-muted-foreground">{etiqueta}</p>
      <p className="text-sm">{valor || '—'}</p>
    </div>
  );
}

function SheetDetalle({
  instalacionId,
  operar,
  tiposTanque,
  onCerrar,
}: {
  instalacionId: number | null;
  operar: boolean;
  tiposTanque: RefCatalogo[];
  onCerrar: () => void;
}) {
  const queryClient = useQueryClient();
  const consulta = useQuery({
    queryKey: ['instalacion', instalacionId],
    queryFn: () => api.get<InstalacionDetalle>(`/instalaciones/${instalacionId}`),
    enabled: instalacionId !== null,
  });

  const [tanque, setTanque] = useState<{ abierto: boolean; tanque: Tanque | null }>({
    abierto: false,
    tanque: null,
  });
  const [estadoTanque, setEstadoTanque] = useState<{ tanque: Tanque; activar: boolean } | null>(
    null,
  );

  const mutacionTanque = useMutation({
    mutationFn: (datos: { tanque: Tanque; activar: boolean; motivo: string }) =>
      api.post(
        `/instalaciones/tanques/${datos.tanque.id}/${datos.activar ? 'activar' : 'inactivar'}`,
        { motivo: datos.motivo },
      ),
    onSuccess: async (_resultado, variables) => {
      toast.success(variables.activar ? 'Tanque activado' : 'Tanque inactivado');
      await queryClient.invalidateQueries({ queryKey: ['instalacion', instalacionId] });
      await queryClient.invalidateQueries({ queryKey: ['instalaciones'] });
      setEstadoTanque(null);
    },
    onError: (error) => toast.error(mensajeDeError(error)),
  });

  const instalacion = consulta.data;

  return (
    <Sheet
      open={instalacionId !== null}
      onOpenChange={(abierto) => (abierto ? undefined : onCerrar())}
    >
      <SheetContent side="right" className="w-full gap-0 overflow-y-auto sm:max-w-xl">
        <SheetHeader>
          <SheetTitle>
            {instalacion ? `Instalación ${instalacion.numero}` : 'Instalación'}
          </SheetTitle>
          <SheetDescription>{instalacion?.razonSocial ?? 'Cargando…'}</SheetDescription>
        </SheetHeader>

        <div className="flex flex-col gap-5 p-4">
          {consulta.isLoading ? (
            <Skeleton className="h-40 w-full" />
          ) : consulta.isError ? (
            <p className="text-sm text-error">{mensajeDeError(consulta.error)}</p>
          ) : instalacion ? (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <ActivoBadge activo={instalacion.activo} />
                <Badge variant="outline">{instalacion.base.nombre}</Badge>
                {instalacion.tipo ? (
                  <Badge variant="secondary">{instalacion.tipo.nombre}</Badge>
                ) : null}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <Dato etiqueta="Dirección" valor={instalacion.direccion} />
                <Dato etiqueta="Distrito" valor={instalacion.distrito} />
                <Dato etiqueta="Provincia" valor={instalacion.provincia} />
                <Dato etiqueta="Departamento" valor={instalacion.departamento} />
                <Dato etiqueta="Ubigeo" valor={instalacion.ubigeo} />
                <Dato
                  etiqueta="Coordenadas"
                  valor={
                    instalacion.latitud && instalacion.longitud
                      ? `${instalacion.latitud}, ${instalacion.longitud}`
                      : null
                  }
                />
                <Dato etiqueta="Contacto" valor={instalacion.contactoNombre} />
                <Dato etiqueta="Teléfono" valor={instalacion.contactoTelefono} />
                <Dato etiqueta="Correo del contacto" valor={instalacion.contactoCorreo ?? null} />
              </div>
              <AvisoUbicacion registrada={instalacion} solgas={instalacion.ubicacionSolgas} />
              {instalacion.requisitosAcceso ? (
                <Dato etiqueta="Requisitos de acceso" valor={instalacion.requisitosAcceso} />
              ) : null}
              {instalacion.observaciones ? (
                <Dato etiqueta="Observaciones" valor={instalacion.observaciones} />
              ) : null}

              <Separator />

              <div className="flex items-center justify-between">
                <h3 className="font-semibold">Tanques</h3>
                {operar ? (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setTanque({ abierto: true, tanque: null })}
                  >
                    <PlusIcon aria-hidden="true" />
                    Agregar tanque
                  </Button>
                ) : null}
              </div>

              {instalacion.tanques.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Esta instalación todavía no tiene tanques.
                </p>
              ) : (
                <ul className="flex flex-col gap-2">
                  {instalacion.tanques.map((t) => (
                    <li
                      key={t.id}
                      className="flex items-start justify-between gap-3 rounded-md border bg-card p-3"
                    >
                      <div className="min-w-0">
                        <p className="font-medium">
                          <span className="cifras">{t.serie}</span>
                          {t.activo ? null : (
                            <span className="ml-2 text-xs text-muted-foreground">(inactivo)</span>
                          )}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {t.capacidadGal} gal
                          {t.tipo ? ` · ${t.tipo.nombre}` : ''}
                          {t.anioFabricacion ? ` · ${t.anioFabricacion}` : ''}
                        </p>
                      </div>
                      {operar ? (
                        <div className="flex shrink-0 gap-1">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => setTanque({ abierto: true, tanque: t })}
                          >
                            Editar
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            className={
                              t.activo ? 'text-destructive hover:text-destructive' : undefined
                            }
                            onClick={() => setEstadoTanque({ tanque: t, activar: !t.activo })}
                          >
                            {t.activo ? 'Inactivar' : 'Activar'}
                          </Button>
                        </div>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </>
          ) : null}
        </div>

        {tanque.abierto && instalacionId !== null ? (
          <DialogoTanque
            instalacionId={instalacionId}
            tanque={tanque.tanque}
            tiposTanque={tiposTanque}
            onCerrar={() => setTanque({ abierto: false, tanque: null })}
          />
        ) : null}

        <MotivoDialog
          abierto={estadoTanque !== null}
          onAbiertoChange={(abierto) => (abierto ? undefined : setEstadoTanque(null))}
          titulo={estadoTanque?.activar ? 'Activar tanque' : 'Inactivar tanque'}
          descripcion={
            estadoTanque?.activar
              ? 'El tanque volverá a estar disponible.'
              : 'El tanque dejará de estar disponible. No se borra: queda en la bitácora.'
          }
          textoConfirmar={estadoTanque?.activar ? 'Activar' : 'Inactivar'}
          destructivo={!estadoTanque?.activar}
          onConfirmar={async (motivo) => {
            if (estadoTanque) await mutacionTanque.mutateAsync({ ...estadoTanque, motivo });
          }}
        />
      </SheetContent>
    </Sheet>
  );
}

// ───────────── Importación ─────────────

interface ResultadoImportacionSolgas extends ResultadoImportacion {
  actualizadas: number;
  sinCambios: number;
}

/**
 * REQ-073: datos de referencia de Solgas por instalación (base B2B). Se muestran en el resumen
 * del servicio; no cambian las instalaciones ni sus tanques.
 */
function DialogoImportarSolgas({ onCerrar }: { onCerrar: () => void }) {
  const queryClient = useQueryClient();
  return (
    <ImportarDialog<ResultadoImportacionSolgas>
      titulo="Importar datos de Solgas"
      descripcion="Una fila por instalación, con los datos de la base B2B de Solgas: nombre, canal, ficha según SAP, dirección de Osinergmin, coordenadas y tanques según SAP. Se muestran en el resumen del servicio y no cambian las instalaciones ni sus tanques. Si la instalación ya tiene datos, se reemplazan por los del archivo. Máximo 2000 filas por archivo."
      rutaImportar="/instalaciones/datos-solgas/importar"
      rutaPlantilla="/instalaciones/datos-solgas/plantilla"
      nombrePlantilla="plantilla-datos-solgas.xlsx"
      resumen={(res) => [
        [res.cargado ? 'Instalaciones nuevas' : 'Instalaciones por agregar', res.nuevas],
        [res.cargado ? 'Actualizadas' : 'Por actualizar', res.actualizadas],
        ['Sin cambios', res.sinCambios],
      ]}
      onCargado={async (res) => {
        toast.success(
          `Datos de Solgas importados: ${res.nuevas} nuevas y ${res.actualizadas} actualizadas.`,
        );
        await queryClient.invalidateQueries({ queryKey: ['servicio'] });
      }}
      onCerrar={onCerrar}
    />
  );
}

function DialogoImportar({ onCerrar }: { onCerrar: () => void }) {
  const queryClient = useQueryClient();
  const inputRef = useRef<HTMLInputElement>(null);
  const [archivo, setArchivo] = useState<File | null>(null);
  const [resultado, setResultado] = useState<ResultadoImportacion | null>(null);
  const [descargando, setDescargando] = useState(false);

  const mutacion = useMutation({
    mutationFn: (datos: { archivo: File; simular: boolean }) =>
      importarArchivo<ResultadoImportacion>(
        '/instalaciones/importar',
        datos.archivo,
        datos.simular,
      ),
    onSuccess: async (res) => {
      setResultado(res);
      if (res.cargado) {
        toast.success(`Se cargaron ${res.nuevas} instalaciones nuevas.`);
        await queryClient.invalidateQueries({ queryKey: ['instalaciones'] });
      }
    },
    onError: (error) => toast.error(mensajeDeError(error)),
  });

  async function descargarPlantilla() {
    setDescargando(true);
    try {
      await descargarArchivo('/instalaciones/plantilla', 'plantilla-instalaciones.xlsx');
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
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Importar instalaciones</DialogTitle>
          <DialogDescription>
            Descarga la plantilla, complétala y súbela. Primero se valida (simulación) y luego se
            carga.
          </DialogDescription>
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
            <Label htmlFor="importar-archivo">Archivo Excel (.xlsx)</Label>
            <Input
              id="importar-archivo"
              ref={inputRef}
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
            <div className="rounded-md border bg-card p-3 text-sm">
              <p className="font-medium">
                {resultado.cargado ? 'Importación realizada' : 'Resultado de la validación'}
              </p>
              <ul className="mt-1 text-muted-foreground">
                <li>Filas con datos: {resultado.filas}</li>
                <li>Nuevas: {resultado.nuevas}</li>
                <li>Ya existentes (sin tocar): {resultado.existentes}</li>
                <li>Errores: {resultado.errores.length}</li>
              </ul>
              {resultado.errores.length > 0 ? (
                <div className="mt-3 max-h-48 overflow-y-auto rounded-md bg-error-fondo p-2">
                  <table className="w-full text-xs">
                    <thead className="bg-transparent">
                      <tr className="text-left text-error">
                        <th className="pr-2">Fila</th>
                        <th className="pr-2">Columna</th>
                        <th>Problema</th>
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

export function PaginaInstalaciones() {
  const { usuario } = useAuth();
  const operar = puedeOperar(usuario?.rol);
  const admin = puedeAdministrar(usuario?.rol);
  const queryClient = useQueryClient();

  const bases = useBasesVisibles();
  const tipos = useCatalogoItems('TIPO_INSTALACION');
  const tiposTanque = useCatalogoItems('TIPO_TANQUE');

  const [q, setQ] = useState('');
  const [busqueda, setBusqueda] = useState('');
  const [base, setBase] = useState<string>(TODAS);
  const [tipo, setTipo] = useState<string>(TODAS);
  const [estado, setEstado] = useState<Estado>('activos');
  const [porRevisar, setPorRevisar] = useState(false);
  const [pagina, setPagina] = useState(1);

  const [dialogo, setDialogo] = useState<{ abierto: boolean; instalacion: InstalacionBase | null }>(
    {
      abierto: false,
      instalacion: null,
    },
  );
  const [detalle, setDetalle] = useState<number | null>(null);
  const [importar, setImportar] = useState(false);
  const [importarSolgas, setImportarSolgas] = useState(false);
  const [cambioEstado, setCambioEstado] = useState<{
    instalacion: InstalacionListado;
    activar: boolean;
  } | null>(null);

  // Busca mientras se escribe: espera a que la persona haga una pausa para no consultar cada letra.
  useEffect(() => {
    const espera = setTimeout(() => {
      setBusqueda(q.trim());
      setPagina(1);
    }, 300);
    return () => clearTimeout(espera);
  }, [q]);

  const consulta = useQuery({
    queryKey: ['instalaciones', { q: busqueda, base, tipo, estado, porRevisar, pagina }],
    queryFn: () =>
      api.get<PaginaInstalaciones>('/instalaciones', {
        query: {
          q: busqueda || undefined,
          baseId: base === TODAS ? undefined : Number(base),
          tipoId: tipo === TODAS ? undefined : Number(tipo),
          activo: PARAM_ACTIVO[estado],
          ubicacionPorRevisar: porRevisar || undefined,
          pagina,
          porPagina: POR_PAGINA,
        },
      }),
    placeholderData: keepPreviousData,
  });

  const mutacionEstado = useMutation({
    mutationFn: (datos: { instalacion: InstalacionListado; activar: boolean; motivo: string }) =>
      api.post(
        `/instalaciones/${datos.instalacion.id}/${datos.activar ? 'activar' : 'inactivar'}`,
        { motivo: datos.motivo },
      ),
    onSuccess: async (_resultado, variables) => {
      toast.success(variables.activar ? 'Instalación activada' : 'Instalación inactivada');
      await queryClient.invalidateQueries({ queryKey: ['instalaciones'] });
      setCambioEstado(null);
    },
    onError: (error) => toast.error(mensajeDeError(error)),
  });

  const total = consulta.data?.total ?? 0;
  const paginas = Math.max(Math.ceil(total / POR_PAGINA), 1);
  const datos = consulta.data?.datos ?? [];

  function aplicarFiltro(cambio: () => void) {
    cambio();
    setPagina(1);
  }

  const filtrosActivos =
    q !== '' || base !== TODAS || tipo !== TODAS || estado !== 'activos' || porRevisar;

  return (
    <>
      <PageHeader
        titulo="Instalaciones"
        descripcion="Clientes de Solgas con su ubicación y sus tanques."
        acciones={
          <>
            {admin ? (
              <>
                <Button variant="outline" onClick={() => setImportarSolgas(true)}>
                  <UploadIcon aria-hidden="true" />
                  Importar datos de Solgas
                </Button>
                <Button variant="outline" onClick={() => setImportar(true)}>
                  <UploadIcon aria-hidden="true" />
                  Importar
                </Button>
              </>
            ) : null}
            {operar ? (
              <Button
                variant="principal"
                onClick={() => setDialogo({ abierto: true, instalacion: null })}
              >
                <PlusIcon aria-hidden="true" />
                Nueva instalación
              </Button>
            ) : null}
          </>
        }
      />

      <form
        className="mb-4 panel-filtros"
        onSubmit={(evento) => {
          evento.preventDefault();
          aplicarFiltro(() => setBusqueda(q.trim()));
        }}
      >
        <div className="grid gap-1.5">
          <Label htmlFor="inst-q">Buscar</Label>
          <Input
            id="inst-q"
            type="search"
            value={q}
            onChange={(evento) => setQ(evento.target.value)}
            placeholder="Número o razón social"
            autoComplete="off"
            className="w-64"
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="inst-base">Base</Label>
          <Select value={base} onValueChange={(valor) => aplicarFiltro(() => setBase(valor))}>
            <SelectTrigger id="inst-base" className="w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <OpcionesBase bases={bases.lista} todas={TODAS} />
            </SelectContent>
          </Select>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="inst-tipo">Tipo</Label>
          <Select value={tipo} onValueChange={(valor) => aplicarFiltro(() => setTipo(valor))}>
            <SelectTrigger id="inst-tipo" className="w-44">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={TODAS}>Todos los tipos</SelectItem>
              {(tipos.data ?? []).map((t) => (
                <SelectItem key={t.id} value={String(t.id)}>
                  {t.nombre}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="inst-estado">Estado</Label>
          <Select
            value={estado}
            onValueChange={(valor) => aplicarFiltro(() => setEstado(valor as Estado))}
          >
            <SelectTrigger id="inst-estado" className="w-36">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="activos">Solo activos</SelectItem>
              <SelectItem value="todos">Todos</SelectItem>
              <SelectItem value="inactivos">Solo inactivos</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="inst-ubicacion">Ubicación</Label>
          <Select
            value={porRevisar ? 'revisar' : TODAS}
            onValueChange={(valor) => aplicarFiltro(() => setPorRevisar(valor === 'revisar'))}
          >
            <SelectTrigger id="inst-ubicacion" className="w-36">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={TODAS}>Todas</SelectItem>
              <SelectItem value="revisar">Por revisar</SelectItem>
            </SelectContent>
          </Select>
        </div>
        {filtrosActivos ? (
          <Button
            type="button"
            variant="ghost"
            onClick={() =>
              aplicarFiltro(() => {
                setQ('');
                setBusqueda('');
                setBase(TODAS);
                setTipo(TODAS);
                setEstado('activos');
                setPorRevisar(false);
              })
            }
          >
            Limpiar
          </Button>
        ) : null}
      </form>

      {consulta.isError ? (
        <div role="alert" className="rounded-md bg-error-fondo px-4 py-3 text-sm text-error">
          {mensajeDeError(consulta.error)}
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <div className="rounded-md border bg-card">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="px-3">Número</TableHead>
                  <TableHead className="px-3">Razón social</TableHead>
                  <TableHead className="px-3">Base</TableHead>
                  <TableHead className="px-3">Tipo</TableHead>
                  <TableHead className="px-3 text-right">Tanques</TableHead>
                  <TableHead className="px-3">Estado</TableHead>
                  <TableHead className="px-3" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {consulta.isLoading ? (
                  Array.from({ length: 8 }, (_, fila) => (
                    <TableRow key={fila} className="hover:bg-transparent">
                      {Array.from({ length: 7 }, (_, celda) => (
                        <TableCell key={celda} className="px-3">
                          <Skeleton className="h-4 w-full max-w-32" />
                        </TableCell>
                      ))}
                    </TableRow>
                  ))
                ) : datos.length === 0 ? (
                  <TableRow className="hover:bg-transparent">
                    <TableCell colSpan={7} className="px-3 py-10 text-center text-muted-foreground">
                      No hay instalaciones con estos filtros.
                    </TableCell>
                  </TableRow>
                ) : (
                  datos.map((instalacion) => (
                    <TableRow key={instalacion.id}>
                      <TableCell className="px-3">
                        <Link
                          to="/instalaciones/$instalacionId"
                          params={{ instalacionId: String(instalacion.id) }}
                          className="cifras font-medium text-primary underline-offset-2 hover:underline"
                        >
                          {instalacion.numero}
                        </Link>
                      </TableCell>
                      <TableCell className="px-3">
                        {instalacion.razonSocial}
                        {avisoDeUbicacion(instalacion, instalacion.ubicacionSolgas) ? (
                          <span className="block text-xs text-advertencia">
                            Ubicación por revisar
                          </span>
                        ) : null}
                      </TableCell>
                      <TableCell className="px-3">{instalacion.base.nombre}</TableCell>
                      <TableCell className="px-3">{instalacion.tipo?.nombre ?? '—'}</TableCell>
                      <TableCell className="cifras px-3 text-right">
                        {instalacion.tanquesActivos}
                      </TableCell>
                      <TableCell className="px-3">
                        <ActivoBadge activo={instalacion.activo} />
                      </TableCell>
                      <TableCell className="px-3 text-right whitespace-nowrap">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setDetalle(instalacion.id)}
                        >
                          Detalle
                        </Button>
                        {operar ? (
                          <>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => setDialogo({ abierto: true, instalacion })}
                            >
                              Editar
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              className={
                                instalacion.activo
                                  ? 'text-destructive hover:text-destructive'
                                  : undefined
                              }
                              onClick={() =>
                                setCambioEstado({ instalacion, activar: !instalacion.activo })
                              }
                            >
                              {instalacion.activo ? 'Inactivar' : 'Activar'}
                            </Button>
                          </>
                        ) : null}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <p role="status" className="cifras text-sm text-muted-foreground">
              {consulta.isLoading
                ? 'Cargando…'
                : `${total.toLocaleString('es-PE')} ${total === 1 ? 'instalación' : 'instalaciones'}`}
            </p>
            <nav aria-label="Paginación de instalaciones" className="flex items-center gap-2">
              <span className="cifras text-sm text-muted-foreground">
                Página {pagina} de {paginas}
              </span>
              <Button
                variant="outline"
                size="sm"
                disabled={pagina <= 1 || consulta.isFetching}
                onClick={() => setPagina((p) => Math.max(1, p - 1))}
              >
                Anterior
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={pagina >= paginas || consulta.isFetching}
                onClick={() => setPagina((p) => p + 1)}
              >
                Siguiente
              </Button>
            </nav>
          </div>
        </div>
      )}

      <DialogoInstalacion
        instalacion={dialogo.instalacion}
        bases={bases.lista}
        tipos={tipos.data ?? []}
        baseSugerida={base === TODAS ? null : Number(base)}
        abierto={dialogo.abierto}
        onAbiertoChange={(abierto) => setDialogo((actual) => ({ ...actual, abierto }))}
      />

      <SheetDetalle
        instalacionId={detalle}
        operar={operar}
        tiposTanque={tiposTanque.data ?? []}
        onCerrar={() => setDetalle(null)}
      />

      {importar ? <DialogoImportar onCerrar={() => setImportar(false)} /> : null}
      {importarSolgas ? <DialogoImportarSolgas onCerrar={() => setImportarSolgas(false)} /> : null}

      <MotivoDialog
        abierto={cambioEstado !== null}
        onAbiertoChange={(abierto) => (abierto ? undefined : setCambioEstado(null))}
        titulo={cambioEstado?.activar ? 'Activar instalación' : 'Inactivar instalación'}
        descripcion={
          cambioEstado?.activar
            ? 'La instalación volverá a estar disponible.'
            : 'La instalación dejará de estar disponible. No se borra: queda en la bitácora.'
        }
        textoConfirmar={cambioEstado?.activar ? 'Activar' : 'Inactivar'}
        destructivo={!cambioEstado?.activar}
        onConfirmar={async (motivo) => {
          if (cambioEstado) await mutacionEstado.mutateAsync({ ...cambioEstado, motivo });
        }}
      />
    </>
  );
}
