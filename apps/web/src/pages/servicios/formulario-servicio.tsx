import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import {
  errorCodigoActa,
  leerCodigoActa,
  normalizarCodigoActa,
  tanquePorIdentificador,
} from '@citec/shared';
import { LoaderCircleIcon, SearchIcon } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useForm, type UseFormReturn } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { Badge } from '@/components/ui/badge';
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { api, ApiError, mensajeDeError } from '@/lib/api';
import { useActividades, useBases, useCondicionesHorarias } from '@/lib/datos';
import { formatearFecha, hoyISO } from '@/lib/formato';
import { cn } from '@/lib/utils';
import { porcentajeLegible, type RefCorta, type ServicioDetalle } from './servicio-comun';

/**
 * Alta y edición de un servicio (REQ-014). Sigue el orden del Excel de Operaciones:
 * N.° de instalación → actividad principal → código de acta.
 *
 * El código de acta lo asigna Solgas y se copia tal cual (REQ-051): el sistema no lo arma.
 * Al escribirlo se sugieren la base y, si el identificador es la serie de un tanque de la
 * instalación, el tanque. El usuario confirma o cambia ambos.
 *
 * Al editar, la API solo deja cambiar fecha límite, código de acta, condición horaria,
 * ingeniero, homologación, indicaciones y observaciones: lo demás se muestra fijo.
 */

const SIN = '__sin__';

// ───────────── Contrato de GET /api/instalaciones/por-numero/:numero ─────────────

interface TanqueInstalacion {
  id: number;
  serie: string;
  capacidadGal: string;
  activo: boolean;
}

interface InstalacionEncontrada {
  id: number;
  numero: string;
  razonSocial: string;
  activo: boolean;
  base: RefCorta;
  tipo: RefCorta | null;
  tanques: TanqueInstalacion[];
}

// ───────────── Esquema ─────────────

const esquema = z
  .object({
    numeroInstalacion: z.string().trim(),
    instalacionId: z.string(),
    actividadId: z.string().min(1, 'Elige la actividad principal'),
    /** Copia de `usaSerieTanque` de la actividad elegida, para validar el tanque. */
    usaSerieTanque: z.boolean(),
    tanqueId: z.string(),
    /** Solo al crear: base del servicio (sugerida por el código de acta). */
    baseId: z.string(),
    codigoActa: z.string().superRefine((valor, ctx) => {
      const error = errorCodigoActa(normalizarCodigoActa(valor));
      if (error) ctx.addIssue({ code: 'custom', message: error });
    }),
    fechaAsignacion: z.string().min(1, 'Indica la fecha de asignación'),
    /**
     * Opcional (REQ-054): Solgas asigna muchos servicios sin fecha límite y el analista la
     * completa después. Una vez registrada ya no se puede dejar vacía.
     */
    fechaLimite: z.string(),
    /** Al editar: el servicio ya tenía fecha límite. */
    fechaLimiteRegistrada: z.boolean(),
    condicionHorariaId: z.string(),
    ingenieroSolgas: z.string().trim().max(120, 'Máximo 120 caracteres'),
    requiereHomologacion: z.enum(['true', 'false']),
    estadoHomologacion: z.enum(['PENDIENTE', 'EN_TRAMITE', 'APROBADA']),
    indicaciones: z.string().trim().max(2000, 'Máximo 2000 caracteres'),
    observaciones: z.string().trim().max(2000, 'Máximo 2000 caracteres'),
  })
  .superRefine((valores, ctx) => {
    if (!valores.instalacionId) {
      ctx.addIssue({
        code: 'custom',
        path: ['numeroInstalacion'],
        message: valores.numeroInstalacion
          ? 'Busca la instalación para confirmarla'
          : 'Escribe el N.° de instalación',
      });
    }
    if (valores.usaSerieTanque && (valores.tanqueId === '' || valores.tanqueId === SIN)) {
      ctx.addIssue({
        code: 'custom',
        path: ['tanqueId'],
        message: 'Esta actividad se hace sobre un tanque: elígelo',
      });
    }
    if (valores.instalacionId && !valores.baseId) {
      ctx.addIssue({ code: 'custom', path: ['baseId'], message: 'Elige la base del servicio' });
    }
    if (valores.fechaLimiteRegistrada && !valores.fechaLimite) {
      ctx.addIssue({
        code: 'custom',
        path: ['fechaLimite'],
        message: 'La fecha límite ya está registrada: puedes cambiarla, pero no dejarla vacía',
      });
    }
    if (
      valores.fechaAsignacion &&
      valores.fechaLimite &&
      valores.fechaLimite < valores.fechaAsignacion
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['fechaLimite'],
        message: 'La fecha límite no puede ser anterior a la de asignación',
      });
    }
  });

type Valores = z.infer<typeof esquema>;
type CampoFormulario = keyof Valores;

const CAMPOS: readonly CampoFormulario[] = [
  'numeroInstalacion',
  'actividadId',
  'tanqueId',
  'baseId',
  'codigoActa',
  'fechaAsignacion',
  'fechaLimite',
  'condicionHorariaId',
  'ingenieroSolgas',
  'requiereHomologacion',
  'estadoHomologacion',
  'indicaciones',
  'observaciones',
];

/** Lleva un error de la API al campo que corresponde; si no hay uno claro, al formulario. */
function aplicarErrorApi(form: UseFormReturn<Valores>, error: unknown) {
  const mensaje = mensajeDeError(error);
  const estado = error instanceof ApiError ? error.statusCode : 0;

  let campo: CampoFormulario | null = null;
  let texto = mensaje;
  if (estado === 409 && /código de acta/i.test(mensaje)) {
    campo = 'codigoActa';
  } else if (estado === 400) {
    // El ZodPipe responde «campo: mensaje».
    const conCampo = /^([\w.]+): (.+)$/.exec(mensaje);
    const nombre = conCampo?.[1] === 'instalacionId' ? 'numeroInstalacion' : conCampo?.[1];
    if (conCampo && nombre && (CAMPOS as readonly string[]).includes(nombre)) {
      campo = nombre as CampoFormulario;
      texto = conCampo[2] ?? mensaje;
    } else if (/tanque/i.test(mensaje)) campo = 'tanqueId';
    else if (/base/i.test(mensaje)) campo = 'baseId';
    else if (/instalación/i.test(mensaje)) campo = 'numeroInstalacion';
    else if (/actividad/i.test(mensaje)) campo = 'actividadId';
    else if (/condición horaria/i.test(mensaje)) campo = 'condicionHorariaId';
  }

  if (campo) form.setError(campo, { message: texto }, { shouldFocus: true });
  else form.setError('root', { message: mensaje });
}

function aFecha(valor: string | null | undefined): string {
  return valor ? valor.slice(0, 10) : '';
}

// ───────────── Piezas de presentación ─────────────

function Grupo({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <fieldset className="flex min-w-0 flex-col gap-4">
      <legend className="mb-3 text-sm font-semibold text-foreground">{titulo}</legend>
      {children}
    </fieldset>
  );
}

function DatoFijo({ etiqueta, children }: { etiqueta: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{etiqueta}</dt>
      <dd className="text-sm break-words">{children}</dd>
    </div>
  );
}

function FichaInstalacion({ instalacion }: { instalacion: InstalacionEncontrada }) {
  const tanques = instalacion.tanques.filter((t) => t.activo);
  return (
    <div className="rounded-md border bg-muted px-3 py-2.5" aria-live="polite">
      <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
        {instalacion.razonSocial}
        {!instalacion.activo ? <Badge variant="outline">Inactiva</Badge> : null}
      </p>
      <dl className="mt-1.5 grid grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-3">
        <DatoFijo etiqueta="Base">{instalacion.base.nombre}</DatoFijo>
        <DatoFijo etiqueta="Tipo">{instalacion.tipo?.nombre ?? '—'}</DatoFijo>
        <DatoFijo etiqueta="Tanques activos">
          {tanques.length === 0 ? (
            'Ninguno'
          ) : (
            <span className="cifras">
              {tanques.map((t) => `${t.serie} (${t.capacidadGal} gal)`).join(', ')}
            </span>
          )}
        </DatoFijo>
      </dl>
    </div>
  );
}

/** Opciones excluyentes (2 a 5) a la vista, como radios nativos agrupados con su leyenda. */
function Radios<T extends string>({
  leyenda,
  name,
  valor,
  opciones,
  onCambiar,
  disabled,
}: {
  leyenda: string;
  name: string;
  valor: T;
  opciones: { valor: T; etiqueta: string }[];
  onCambiar: (valor: T) => void;
  disabled?: boolean;
}) {
  return (
    <fieldset className="flex min-w-0 flex-col gap-2">
      <legend className="mb-2 text-sm leading-none font-medium">{leyenda}</legend>
      <div className="flex flex-wrap gap-x-5 gap-y-2">
        {opciones.map((opcion) => (
          <label
            key={opcion.valor}
            className={cn(
              'inline-flex items-center gap-2 py-1 text-sm',
              disabled && 'cursor-not-allowed opacity-60',
            )}
          >
            <input
              type="radio"
              name={name}
              value={opcion.valor}
              checked={valor === opcion.valor}
              onChange={() => onCambiar(opcion.valor)}
              disabled={disabled}
              className="size-4 accent-primary"
            />
            {opcion.etiqueta}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

// ───────────── Diálogo ─────────────

type PropsDialogoServicio =
  | { modo: 'crear'; onCerrar: () => void }
  | { modo: 'editar'; servicio: ServicioDetalle; onCerrar: () => void };

export function DialogoServicio(props: PropsDialogoServicio) {
  const { onCerrar } = props;
  const servicio = props.modo === 'editar' ? props.servicio : null;
  const creando = servicio === null;

  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const actividades = useActividades();
  const condiciones = useCondicionesHorarias();
  const bases = useBases();

  const form = useForm<Valores>({
    resolver: zodResolver(esquema),
    // Valida al salir del campo y limpia el error en cuanto se corrige.
    mode: 'onTouched',
    defaultValues: servicio
      ? {
          numeroInstalacion: servicio.instalacion.numero,
          instalacionId: String(servicio.instalacion.id),
          actividadId: String(servicio.actividad.id),
          usaSerieTanque: false,
          tanqueId: servicio.tanqueId === null ? SIN : String(servicio.tanqueId),
          baseId: String(servicio.baseId),
          codigoActa: servicio.codigoActa,
          fechaAsignacion: aFecha(servicio.fechaAsignacion),
          fechaLimite: aFecha(servicio.fechaLimite),
          fechaLimiteRegistrada: servicio.fechaLimite !== null,
          condicionHorariaId:
            servicio.condicionHorariaId === null ? SIN : String(servicio.condicionHorariaId),
          ingenieroSolgas: servicio.ingenieroSolgas ?? '',
          requiereHomologacion: servicio.requiereHomologacion ? 'true' : 'false',
          estadoHomologacion: servicio.estadoHomologacion ?? 'PENDIENTE',
          indicaciones: servicio.indicaciones ?? '',
          observaciones: servicio.observaciones ?? '',
        }
      : {
          numeroInstalacion: '',
          instalacionId: '',
          actividadId: '',
          usaSerieTanque: false,
          tanqueId: SIN,
          baseId: '',
          codigoActa: '',
          fechaAsignacion: hoyISO(),
          fechaLimite: '',
          fechaLimiteRegistrada: false,
          condicionHorariaId: SIN,
          ingenieroSolgas: '',
          requiereHomologacion: 'false',
          estadoHomologacion: 'PENDIENTE',
          indicaciones: '',
          observaciones: '',
        },
  });

  // ── Búsqueda de la instalación por número ──
  const [numeroBuscado, setNumeroBuscado] = useState<string | null>(null);
  const busqueda = useQuery({
    queryKey: ['instalaciones', 'por-numero', numeroBuscado],
    queryFn: () =>
      api.get<InstalacionEncontrada>(
        `/instalaciones/por-numero/${encodeURIComponent(numeroBuscado ?? '')}`,
      ),
    enabled: creando && numeroBuscado !== null,
    retry: false,
  });
  const instalacion = creando && numeroBuscado !== null ? (busqueda.data ?? null) : null;

  useEffect(() => {
    if (!creando || numeroBuscado === null) return;
    if (busqueda.data) {
      const activos = busqueda.data.tanques.filter((t) => t.activo);
      form.setValue('instalacionId', String(busqueda.data.id));
      // Con un solo tanque activo, se propone ese.
      form.setValue('tanqueId', activos.length === 1 ? String(activos[0]?.id) : SIN);
      form.clearErrors('numeroInstalacion');
    } else if (busqueda.isError) {
      form.setValue('instalacionId', '');
      form.setError('numeroInstalacion', { message: mensajeDeError(busqueda.error) });
    }
  }, [creando, numeroBuscado, busqueda.data, busqueda.isError, busqueda.error, form]);

  function buscarInstalacion() {
    const numero = form.getValues('numeroInstalacion').trim();
    if (!numero) {
      form.setError('numeroInstalacion', { message: 'Escribe el N.° de instalación' });
      return;
    }
    if (numero === numeroBuscado) return;
    form.setValue('instalacionId', '');
    setNumeroBuscado(numero);
  }

  // ── Actividad, código de acta, base y tanque ──
  const [actividadId, codigoActa, requiereHomologacion, fechaAsignacion] = form.watch([
    'actividadId',
    'codigoActa',
    'requiereHomologacion',
    'fechaAsignacion',
  ]);
  // Al editar un servicio que ya tiene fecha límite, se puede cambiar pero no vaciar (REQ-054).
  const fechaLimiteRegistrada = Boolean(servicio?.fechaLimite);
  const listaActividades = actividades.data ?? [];
  const actividad = listaActividades.find((a) => String(a.id) === actividadId) ?? null;
  const usaSerieTanque = actividad?.usaSerieTanque === true;

  // El tanque solo se valida al crear: al editar no se puede cambiar.
  useEffect(() => {
    form.setValue('usaSerieTanque', creando && usaSerieTanque);
  }, [form, creando, usaSerieTanque]);

  const tanquesActivos = useMemo(
    () => (instalacion?.tanques ?? []).filter((t) => t.activo),
    [instalacion],
  );

  // Lo que se lee del código sirve solo para sugerir: nunca bloquea un código de Solgas.
  const lectura = useMemo(() => leerCodigoActa(codigoActa), [codigoActa]);
  const listaBases = bases.data ?? [];
  const baseDelActa = lectura
    ? (listaBases.find((base) => base.codigo === lectura.base) ?? null)
    : null;
  const baseSugerida = baseDelActa ?? instalacion?.base ?? null;
  const tanqueDelActa =
    creando && lectura ? tanquePorIdentificador(lectura.identificador, tanquesActivos) : null;

  // La base y el tanque siguen a la sugerencia hasta que el usuario los cambie a mano.
  const [baseManual, setBaseManual] = useState(false);
  const [tanqueManual, setTanqueManual] = useState(false);
  const idBaseSugerida = baseSugerida ? String(baseSugerida.id) : '';
  useEffect(() => {
    if (!creando || baseManual) return;
    if (form.getValues('baseId') === idBaseSugerida) return;
    form.setValue('baseId', idBaseSugerida, { shouldValidate: form.formState.isSubmitted });
  }, [creando, baseManual, idBaseSugerida, form]);
  const idTanqueDelActa = tanqueDelActa ? String(tanqueDelActa.id) : null;
  useEffect(() => {
    if (!creando || tanqueManual || idTanqueDelActa === null) return;
    form.setValue('tanqueId', idTanqueDelActa, { shouldValidate: form.formState.isSubmitted });
  }, [creando, tanqueManual, idTanqueDelActa, form]);

  // ── Envío ──
  async function enviar(valores: Valores) {
    const condicionHorariaId =
      valores.condicionHorariaId === SIN ? null : Number(valores.condicionHorariaId);
    const homologa = valores.requiereHomologacion === 'true';
    try {
      if (servicio) {
        await api.patch(`/servicios/${servicio.id}`, {
          // Vacía solo puede quedar si nunca se registró: entonces no se envía.
          fechaLimite: valores.fechaLimite || undefined,
          codigoActa: normalizarCodigoActa(valores.codigoActa),
          condicionHorariaId,
          ingenieroSolgas: valores.ingenieroSolgas || null,
          requiereHomologacion: homologa,
          estadoHomologacion: homologa ? valores.estadoHomologacion : null,
          indicaciones: valores.indicaciones || null,
          observaciones: valores.observaciones || null,
        });
        toast.success('Cambios guardados');
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ['servicios'] }),
          queryClient.invalidateQueries({ queryKey: ['servicio', servicio.id] }),
          queryClient.invalidateQueries({ queryKey: ['alertas'] }),
        ]);
      } else {
        const creado = await api.post<{ id: number; codigoActa: string }>('/servicios', {
          codigoActa: normalizarCodigoActa(valores.codigoActa),
          instalacionId: Number(valores.instalacionId),
          baseId: Number(valores.baseId),
          actividadId: Number(valores.actividadId),
          tanqueId:
            valores.tanqueId === SIN || valores.tanqueId === '' ? null : Number(valores.tanqueId),
          fechaAsignacion: valores.fechaAsignacion,
          fechaLimite: valores.fechaLimite || null,
          condicionHorariaId,
          ingenieroSolgas: valores.ingenieroSolgas || undefined,
          requiereHomologacion: homologa,
          estadoHomologacion: homologa ? valores.estadoHomologacion : undefined,
          indicaciones: valores.indicaciones || undefined,
          observaciones: valores.observaciones || undefined,
        });
        toast.success(`Servicio registrado · Acta ${creado.codigoActa}`, {
          action: {
            label: 'Ver ficha',
            onClick: () =>
              void navigate({
                to: '/servicios/$servicioId',
                params: { servicioId: String(creado.id) },
              }),
          },
        });
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ['servicios'] }),
          queryClient.invalidateQueries({ queryKey: ['alertas'] }),
          queryClient.invalidateQueries({ queryKey: ['tablero'] }),
        ]);
      }
      onCerrar();
    } catch (error) {
      aplicarErrorApi(form, error);
    }
  }

  const enviando = form.formState.isSubmitting;
  const errorGeneral = form.formState.errors.root?.message;
  const listaCondiciones = condiciones.data ?? [];

  return (
    <Dialog open onOpenChange={(abierto) => (abierto || enviando ? undefined : onCerrar())}>
      <DialogContent
        className="max-h-[90vh] overflow-y-auto sm:max-w-2xl"
        // Un clic fuera no descarta lo ya escrito: para salir, «Cancelar» o Esc.
        onInteractOutside={(evento) => {
          if (form.formState.isDirty) evento.preventDefault();
        }}
      >
        <DialogHeader>
          <DialogTitle>{servicio ? 'Editar servicio' : 'Nuevo servicio'}</DialogTitle>
          <DialogDescription>
            {creando
              ? 'Busca la instalación, elige la actividad principal y copia el código de acta de Solgas: la base y el tanque se sugieren solos.'
              : 'La instalación, la base, la actividad y el tanque no cambian. Para corregirlos, anula el servicio y regístralo de nuevo.'}
          </DialogDescription>
        </DialogHeader>

        <Form {...form}>
          <form
            onSubmit={(evento) => void form.handleSubmit(enviar)(evento)}
            noValidate
            aria-label={creando ? 'Nuevo servicio' : 'Editar servicio'}
            className="flex flex-col gap-6"
          >
            <Grupo titulo="Instalación y actividad">
              {servicio ? (
                <dl className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-md border bg-muted px-3 py-2.5 sm:grid-cols-3">
                  <DatoFijo etiqueta="Instalación">
                    <span className="cifras">{servicio.instalacion.numero}</span> ·{' '}
                    {servicio.instalacion.razonSocial}
                  </DatoFijo>
                  <DatoFijo etiqueta="Base">{servicio.base.nombre}</DatoFijo>
                  <DatoFijo etiqueta="Actividad principal">
                    {servicio.actividad.codigo} · {servicio.actividad.nombre}
                  </DatoFijo>
                  <DatoFijo etiqueta="Tanque">
                    {servicio.tanque
                      ? `${servicio.tanque.serie} · ${servicio.tanque.capacidadGal} gal`
                      : 'Sin tanque'}
                  </DatoFijo>
                  <DatoFijo etiqueta="Fecha de asignación">
                    <span className="cifras">{formatearFecha(servicio.fechaAsignacion)}</span>
                  </DatoFijo>
                </dl>
              ) : (
                <>
                  <FormField
                    control={form.control}
                    name="numeroInstalacion"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>N.° de instalación</FormLabel>
                        <div className="flex gap-2">
                          <FormControl>
                            <Input
                              autoComplete="off"
                              autoCorrect="off"
                              autoCapitalize="none"
                              spellCheck={false}
                              enterKeyHint="search"
                              placeholder="Ej.: 60012345"
                              autoFocus
                              required
                              disabled={enviando}
                              className="cifras"
                              {...field}
                              onChange={(evento) => {
                                field.onChange(evento);
                                // Si cambia el número, la instalación encontrada deja de valer.
                                if (numeroBuscado !== null) {
                                  setNumeroBuscado(null);
                                  form.setValue('instalacionId', '');
                                }
                              }}
                              onBlur={() => {
                                // Con número, se busca; el resultado decide el error.
                                if (field.value.trim()) buscarInstalacion();
                                else field.onBlur();
                              }}
                              onKeyDown={(evento) => {
                                if (evento.key === 'Enter' && !evento.nativeEvent.isComposing) {
                                  evento.preventDefault();
                                  buscarInstalacion();
                                }
                              }}
                            />
                          </FormControl>
                          <Button
                            type="button"
                            variant="outline"
                            disabled={enviando || busqueda.isFetching}
                            onClick={buscarInstalacion}
                          >
                            {busqueda.isFetching ? (
                              <LoaderCircleIcon className="animate-spin" aria-hidden="true" />
                            ) : (
                              <SearchIcon aria-hidden="true" />
                            )}
                            Buscar
                          </Button>
                        </div>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  {instalacion ? <FichaInstalacion instalacion={instalacion} /> : null}
                </>
              )}

              {creando ? (
                <FormField
                  control={form.control}
                  name="actividadId"
                  render={({ field }) => (
                    <FormItem className="sm:max-w-[calc(50%-0.5rem)]">
                      <FormLabel>Actividad principal</FormLabel>
                      <Select
                        value={field.value}
                        onValueChange={(valor) => {
                          field.onChange(valor);
                          field.onBlur();
                        }}
                        disabled={enviando || actividades.isLoading}
                      >
                        <FormControl>
                          <SelectTrigger className="w-full">
                            <SelectValue
                              placeholder={
                                actividades.isLoading ? 'Cargando…' : 'Elige la actividad'
                              }
                            />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {listaActividades.map((a) => (
                            <SelectItem key={a.id} value={String(a.id)}>
                              {a.codigo} · {a.nombre}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              ) : null}

              <FormField
                control={form.control}
                name="codigoActa"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Código de acta</FormLabel>
                    <FormControl>
                      <Input
                        autoComplete="off"
                        autoCorrect="off"
                        autoCapitalize="characters"
                        spellCheck={false}
                        enterKeyHint="next"
                        maxLength={80}
                        required
                        placeholder={creando ? 'Cópialo del acta o del Excel de Solgas' : ''}
                        disabled={enviando}
                        className="cifras"
                        {...field}
                        onChange={(evento) => field.onChange(evento.target.value.toUpperCase())}
                      />
                    </FormControl>
                    <FormDescription aria-live="polite">
                      {lectura ? (
                        <>
                          Se lee: identificador{' '}
                          <span className="cifras">{lectura.identificador}</span> · servicio{' '}
                          <span className="cifras">{lectura.codigoServicio}</span> · activo{' '}
                          <span className="cifras">{lectura.activo}</span> · base{' '}
                          <span className="cifras">{lectura.base}</span>.
                        </>
                      ) : codigoActa.trim() ? (
                        'No se reconoce la forma del código: se guarda tal cual. Elige la base y el tanque a mano.'
                      ) : (
                        'Lo asigna Solgas: cópialo tal cual. Identifica al servicio y no se repite.'
                      )}
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />

              {creando ? (
                <div className="grid gap-4 sm:grid-cols-2">
                  <FormField
                    control={form.control}
                    name="baseId"
                    render={({ field }) => (
                      <FormItem>
                        <Radios
                          leyenda="Base del servicio"
                          name="baseId"
                          valor={field.value}
                          onCambiar={(valor) => {
                            setBaseManual(true);
                            field.onChange(valor);
                          }}
                          disabled={enviando || bases.isLoading}
                          opciones={listaBases.map((base) => ({
                            valor: String(base.id),
                            etiqueta: base.nombre,
                          }))}
                        />
                        <FormDescription aria-live="polite">
                          {baseManual
                            ? 'Elegida a mano.'
                            : baseDelActa
                              ? `Sugerida por el código de acta (${baseDelActa.codigo}). Confírmala.`
                              : instalacion
                                ? 'La de la instalación: el código de acta no indica otra. Confírmala.'
                                : 'Se sugiere con el código de acta o la instalación.'}
                        </FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="tanqueId"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>
                          Tanque
                          {usaSerieTanque ? (
                            <span className="font-normal text-muted-foreground">
                              {' '}
                              (obligatorio)
                            </span>
                          ) : null}
                        </FormLabel>
                        <Select
                          value={field.value}
                          onValueChange={(valor) => {
                            setTanqueManual(true);
                            field.onChange(valor);
                            field.onBlur();
                          }}
                          disabled={enviando || instalacion === null}
                        >
                          <FormControl>
                            <SelectTrigger className="w-full">
                              <SelectValue placeholder="Elige el tanque" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            <SelectItem value={SIN}>Sin tanque</SelectItem>
                            {tanquesActivos.map((t) => (
                              <SelectItem key={t.id} value={String(t.id)}>
                                {t.serie} · {t.capacidadGal} gal
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <FormDescription aria-live="polite">
                          {instalacion === null
                            ? 'Primero busca la instalación.'
                            : tanqueDelActa && !tanqueManual
                              ? `Según el código de acta: ${tanqueDelActa.serie} · ${tanqueDelActa.capacidadGal} gal.`
                              : usaSerieTanque
                                ? 'Esta actividad se hace sobre un tanque.'
                                : 'Opcional.'}
                        </FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
              ) : null}
            </Grupo>

            <Grupo titulo="Plazos y condición">
              <div className="grid gap-4 sm:grid-cols-3">
                {creando ? (
                  <FormField
                    control={form.control}
                    name="fechaAsignacion"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Fecha de asignación</FormLabel>
                        <FormControl>
                          <Input type="date" required disabled={enviando} {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                ) : null}
                <FormField
                  control={form.control}
                  name="fechaLimite"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Fecha límite</FormLabel>
                      <FormControl>
                        <Input
                          type="date"
                          required={fechaLimiteRegistrada}
                          min={fechaAsignacion || undefined}
                          disabled={enviando}
                          {...field}
                        />
                      </FormControl>
                      {fechaLimiteRegistrada ? null : (
                        <FormDescription>
                          Opcional. Complétala cuando Solgas la confirme.
                        </FormDescription>
                      )}
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="condicionHorariaId"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Condición horaria</FormLabel>
                      <Select
                        value={field.value}
                        onValueChange={field.onChange}
                        disabled={enviando || condiciones.isLoading}
                      >
                        <FormControl>
                          <SelectTrigger className="w-full">
                            <SelectValue />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          <SelectItem value={SIN}>Sin indicar</SelectItem>
                          {listaCondiciones.map((c) => (
                            <SelectItem key={c.id} value={String(c.id)}>
                              {c.nombre}
                              {c.recargoPorcentaje && !/^0*(\.0*)?$/.test(c.recargoPorcentaje)
                                ? ` · +${porcentajeLegible(c.recargoPorcentaje)} %`
                                : ''}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
              <FormField
                control={form.control}
                name="ingenieroSolgas"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Ingeniero de Solgas</FormLabel>
                    <FormControl>
                      <Input
                        autoComplete="off"
                        maxLength={120}
                        disabled={enviando}
                        className="sm:max-w-sm"
                        {...field}
                      />
                    </FormControl>
                    <FormDescription>Opcional. Quien asignó el servicio en Solgas.</FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </Grupo>

            <Grupo titulo="Homologación">
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField
                  control={form.control}
                  name="requiereHomologacion"
                  render={({ field }) => (
                    <Radios
                      leyenda="¿Requiere documentación de homologación?"
                      name="requiereHomologacion"
                      valor={field.value}
                      onCambiar={field.onChange}
                      disabled={enviando}
                      opciones={[
                        { valor: 'false', etiqueta: 'No' },
                        { valor: 'true', etiqueta: 'Sí' },
                      ]}
                    />
                  )}
                />
                {requiereHomologacion === 'true' ? (
                  <FormField
                    control={form.control}
                    name="estadoHomologacion"
                    render={({ field }) => (
                      <Radios
                        leyenda="Estado del trámite"
                        name="estadoHomologacion"
                        valor={field.value}
                        onCambiar={field.onChange}
                        disabled={enviando}
                        opciones={[
                          { valor: 'PENDIENTE', etiqueta: 'Pendiente' },
                          { valor: 'EN_TRAMITE', etiqueta: 'En trámite' },
                          { valor: 'APROBADA', etiqueta: 'Aprobada' },
                        ]}
                      />
                    )}
                  />
                ) : null}
              </div>
            </Grupo>

            <Grupo titulo="Notas">
              <FormField
                control={form.control}
                name="indicaciones"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Indicaciones</FormLabel>
                    <FormControl>
                      <Textarea rows={2} maxLength={2000} disabled={enviando} {...field} />
                    </FormControl>
                    <FormDescription>Salen en la nota diaria de programación.</FormDescription>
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
            </Grupo>

            {errorGeneral ? (
              <p role="alert" className="rounded-md bg-error-fondo px-3 py-2 text-sm text-error">
                {errorGeneral}
              </p>
            ) : null}

            <DialogFooter>
              <Button type="button" variant="outline" disabled={enviando} onClick={onCerrar}>
                Cancelar
              </Button>
              <Button type="submit" disabled={enviando}>
                {enviando ? <LoaderCircleIcon className="animate-spin" aria-hidden="true" /> : null}
                {creando ? 'Registrar servicio' : 'Guardar cambios'}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
