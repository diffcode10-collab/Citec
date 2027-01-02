import {
  CAPACIDAD_DIA_MAX,
  CAPACIDAD_DIA_MIN,
  errorDocumentoPersona,
  errorNombrePersona,
  errorTelefonoPersona,
} from '@citec/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CircleAlertIcon, CircleCheckIcon, PlusIcon } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { api, mensajeDeError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useBasesVisibles } from '@/lib/bases';
import { useCatalogoItems, useParametroNumero, type Base, type RefCatalogo } from '@/lib/datos';
import { puedeOperar, puedeVerMontos } from '@/lib/permisos';
import { usePerfilesActivos } from '@/lib/registro-diario';
import { cn } from '@/lib/utils';

interface Persona {
  id: number;
  nombres: string;
  apellidos: string;
  documento: string | null;
  telefono: string | null;
  cargoId: number | null;
  baseId: number;
  sctrVence: string | null;
  examenMedicoVence: string | null;
  induccionVence: string | null;
  /** Perfil de mano de obra que se propone en el registro diario (REQ-058). */
  perfilManoObraId?: number | null;
  activo: boolean;
  cargo: RefCatalogo | null;
  base: RefCatalogo;
  habilitado: boolean;
  motivosNoHabilitado: string[];
}

interface Cuadrilla {
  id: number;
  codigo: string;
  nombre: string | null;
  baseId: number;
  liderId: number | null;
  placaUnidad: string | null;
  /** Servicios por día (REQ-065); `null` usa el parámetro general. */
  capacidadDia: number | null;
  /** REQ-083: vehículo en que se traslada. */
  vehiculoId: number | null;
  vehiculo: { id: number; placa: string; marca: string; modelo: string } | null;
  activo: boolean;
  base: RefCatalogo;
  lider: Persona | null;
  integrantes: Persona[];
}

/** Teléfono como enlace para llamar desde el celular; «—» si no hay. */
function Telefono({ numero }: { numero: string | null }) {
  if (!numero) return <>—</>;
  return (
    <a
      href={`tel:${numero.replace(/[^\d+]/g, '')}`}
      className="cifras whitespace-nowrap underline-offset-2 hover:underline"
    >
      {numero}
    </a>
  );
}

type Estado = 'todos' | 'activos' | 'inactivos';
const PARAM_ACTIVO: Record<Estado, boolean | undefined> = {
  todos: undefined,
  activos: true,
  inactivos: false,
};
const TODAS_BASES = '__todas__';
const SIN_CARGO = '__sin__';
const SIN_LIDER = '__sin__';
const SIN_VEHICULO = '__sin__';
const SIN_PERFIL = '__sin__';

function nombreCompleto(persona: Persona): string {
  return `${persona.apellidos}, ${persona.nombres}`;
}

function HabilitadoBadge({ persona }: { persona: Persona }) {
  if (persona.habilitado) {
    return (
      <span className="inline-flex items-center gap-1 text-sm text-exito">
        <CircleCheckIcon aria-hidden="true" className="size-3.5" />
        Habilitado
      </span>
    );
  }
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="inline-flex cursor-help items-center gap-1 text-sm text-error">
          <CircleAlertIcon aria-hidden="true" className="size-3.5" />
          No habilitado
        </span>
      </TooltipTrigger>
      <TooltipContent>{persona.motivosNoHabilitado.join(' · ')}</TooltipContent>
    </Tooltip>
  );
}

// ───────────── Personas ─────────────

/** Regla de `@citec/shared` (mensaje o `null`) como validación de Zod: la misma que usa la API. */
const con = (regla: (texto: string) => string | null) => (texto: string, ctx: z.RefinementCtx) => {
  const mensaje = regla(texto);
  if (mensaje) ctx.addIssue({ code: 'custom', message: mensaje });
};

const esquemaPersona = z.object({
  nombres: z
    .string()
    .trim()
    .min(2, 'Indica los nombres')
    .max(120)
    .superRefine(con(errorNombrePersona)),
  apellidos: z
    .string()
    .trim()
    .min(2, 'Indica los apellidos')
    .max(120)
    .superRefine(con(errorNombrePersona)),
  documento: z.string().trim().max(12).superRefine(con(errorDocumentoPersona)),
  telefono: z.string().trim().max(30).superRefine(con(errorTelefonoPersona)),
  cargoId: z.string(),
  baseId: z.string().min(1, 'Elige la base'),
  sctrVence: z.string(),
  examenMedicoVence: z.string(),
  induccionVence: z.string(),
  perfilManoObraId: z.string(),
});
type ValoresPersona = z.infer<typeof esquemaPersona>;

function FormularioPersona({
  persona,
  bases,
  cargos,
  baseSugerida,
  onCerrar,
}: {
  persona: Persona | null;
  bases: Base[];
  cargos: RefCatalogo[];
  baseSugerida: number | null;
  onCerrar: () => void;
}) {
  const queryClient = useQueryClient();
  const { usuario } = useAuth();
  const verMontos = puedeVerMontos(usuario?.rol);
  const editando = persona !== null;
  const form = useForm<ValoresPersona>({
    resolver: zodResolver(esquemaPersona),
    defaultValues: {
      nombres: persona?.nombres ?? '',
      apellidos: persona?.apellidos ?? '',
      documento: persona?.documento ?? '',
      telefono: persona?.telefono ?? '',
      cargoId: persona?.cargoId ? String(persona.cargoId) : SIN_CARGO,
      baseId: persona ? String(persona.baseId) : baseSugerida ? String(baseSugerida) : '',
      sctrVence: persona?.sctrVence ?? '',
      examenMedicoVence: persona?.examenMedicoVence ?? '',
      induccionVence: persona?.induccionVence ?? '',
      perfilManoObraId: persona?.perfilManoObraId ? String(persona.perfilManoObraId) : SIN_PERFIL,
    },
  });
  const perfiles = usePerfilesActivos(verMontos);

  async function enviar(valores: ValoresPersona) {
    const cuerpo = {
      nombres: valores.nombres,
      apellidos: valores.apellidos,
      documento: valores.documento || null,
      telefono: valores.telefono || null,
      cargoId: valores.cargoId === SIN_CARGO ? null : Number(valores.cargoId),
      baseId: Number(valores.baseId),
      sctrVence: valores.sctrVence || null,
      examenMedicoVence: valores.examenMedicoVence || null,
      induccionVence: valores.induccionVence || null,
      // El SOMA no ve montos ni perfiles: no se envía y no se toca.
      ...(verMontos && {
        perfilManoObraId:
          valores.perfilManoObraId === SIN_PERFIL ? null : Number(valores.perfilManoObraId),
      }),
    };
    try {
      if (editando) {
        await api.patch(`/personas/${persona.id}`, cuerpo);
        toast.success('Persona actualizada');
      } else {
        await api.post('/personas', cuerpo);
        toast.success('Persona creada');
      }
      await queryClient.invalidateQueries({ queryKey: ['personas'] });
      onCerrar();
    } catch (error) {
      toast.error(mensajeDeError(error));
    }
  }

  const enviando = form.formState.isSubmitting;

  return (
    <PantallaFormulario
      titulo={editando ? 'Editar persona' : 'Nueva persona'}
      descripcion="Las fechas de vencimiento definen si la persona está habilitada para ser programada."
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
            <SeccionFormulario titulo="Datos personales">
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField
                  control={form.control}
                  name="nombres"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Nombres</FormLabel>
                      <FormControl>
                        <Input autoComplete="off" disabled={enviando} {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="apellidos"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Apellidos</FormLabel>
                      <FormControl>
                        <Input autoComplete="off" disabled={enviando} {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="documento"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>DNI o carné de extranjería</FormLabel>
                      <FormControl>
                        <Input
                          autoComplete="off"
                          inputMode="numeric"
                          maxLength={12}
                          disabled={enviando}
                          {...field}
                          // Solo números: lo demás no llega a escribirse.
                          onChange={(evento) =>
                            field.onChange(evento.target.value.replace(/\D/g, ''))
                          }
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="telefono"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Teléfono</FormLabel>
                      <FormControl>
                        <Input
                          type="tel"
                          autoComplete="off"
                          inputMode="tel"
                          maxLength={20}
                          disabled={enviando}
                          {...field}
                          onChange={(evento) =>
                            field.onChange(evento.target.value.replace(/[^\d +]/g, ''))
                          }
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
            </SeccionFormulario>
            <SeccionFormulario titulo="Base y cargo">
              <div className="grid gap-4 sm:grid-cols-2">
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
                  name="cargoId"
                  render={({ field }) => (
                    <FormItem className="min-w-0 grid-cols-1">
                      <FormLabel>Cargo</FormLabel>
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
                          <SelectItem value={SIN_CARGO}>Sin cargo</SelectItem>
                          {cargos.map((cargo) => (
                            <SelectItem key={cargo.id} value={String(cargo.id)}>
                              {cargo.nombre}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
              {verMontos ? (
                <FormField
                  control={form.control}
                  name="perfilManoObraId"
                  render={({ field }) => (
                    <FormItem className="min-w-0 grid-cols-1">
                      <FormLabel>Perfil de mano de obra</FormLabel>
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
                          <SelectItem value={SIN_PERFIL}>Sin perfil</SelectItem>
                          {(perfiles.data ?? []).map((perfil) => (
                            <SelectItem key={perfil.id} value={String(perfil.id)}>
                              {perfil.nombre}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormDescription>
                        Se propone al registrar sus horas-hombre en el registro diario.
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              ) : null}
            </SeccionFormulario>
            <SeccionFormulario titulo="Fechas de vencimiento" className="xl:col-span-2">
              <div className="grid gap-4 sm:grid-cols-3">
                <FormField
                  control={form.control}
                  name="sctrVence"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>SCTR</FormLabel>
                      <FormControl>
                        <Input type="date" disabled={enviando} {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="examenMedicoVence"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Examen médico</FormLabel>
                      <FormControl>
                        <Input type="date" disabled={enviando} {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="induccionVence"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Inducción</FormLabel>
                      <FormControl>
                        <Input type="date" disabled={enviando} {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
            </SeccionFormulario>
          </div>
          <BarraAcciones
            enviando={enviando}
            textoConfirmar={editando ? 'Guardar cambios' : 'Crear persona'}
          />
        </form>
      </Form>
    </PantallaFormulario>
  );
}

function SeccionPersonas({ operar, bases }: { operar: boolean; bases: Base[] }) {
  const queryClient = useQueryClient();
  const cargos = useCatalogoItems('CARGO_PERSONAL');

  const [base, setBase] = useState<string>(TODAS_BASES);
  const [estado, setEstado] = useState<Estado>('activos');
  const [dialogo, setDialogo] = useState<{ abierto: boolean; persona: Persona | null }>({
    abierto: false,
    persona: null,
  });
  const [cambioEstado, setCambioEstado] = useState<{ persona: Persona; activar: boolean } | null>(
    null,
  );

  const consulta = useQuery({
    queryKey: ['personas', { base, estado }],
    queryFn: () =>
      api.get<Persona[]>('/personas', {
        query: {
          baseId: base === TODAS_BASES ? undefined : Number(base),
          activo: PARAM_ACTIVO[estado],
        },
      }),
  });

  const mutacionEstado = useMutation({
    mutationFn: (datos: { persona: Persona; activar: boolean; motivo: string }) =>
      api.post(`/personas/${datos.persona.id}/${datos.activar ? 'activar' : 'inactivar'}`, {
        motivo: datos.motivo,
      }),
    onSuccess: async (_resultado, variables) => {
      toast.success(variables.activar ? 'Persona activada' : 'Persona inactivada');
      await queryClient.invalidateQueries({ queryKey: ['personas'] });
      setCambioEstado(null);
    },
    onError: (error) => toast.error(mensajeDeError(error)),
  });

  const columnas = useMemo<ColumnaTabla<Persona>[]>(() => {
    const col = crearColumnas<Persona>();
    const base0: ColumnaTabla<Persona>[] = [
      col.display({
        id: 'nombre',
        header: 'Persona',
        cell: (ctx) => <span className="font-medium">{nombreCompleto(ctx.row.original)}</span>,
      }),
      col.accessor('documento', {
        header: 'Documento',
        cell: (ctx) => ctx.row.original.documento ?? '—',
        meta: { className: 'w-36' },
      }),
      // REQ-092: el teléfono a la vista, sin abrir la ficha de la persona.
      col.accessor('telefono', {
        header: 'Teléfono',
        cell: (ctx) => <Telefono numero={ctx.row.original.telefono} />,
        meta: { className: 'w-36' },
      }),
      col.display({
        id: 'cargo',
        header: 'Cargo',
        cell: (ctx) => ctx.row.original.cargo?.nombre ?? '—',
      }),
      col.display({
        id: 'base',
        header: 'Base',
        cell: (ctx) => ctx.row.original.base.nombre,
        meta: { className: 'w-28' },
      }),
      col.display({
        id: 'habilitado',
        header: 'Habilitación',
        cell: (ctx) => <HabilitadoBadge persona={ctx.row.original} />,
        meta: { className: 'w-36' },
      }),
      col.accessor('activo', {
        header: 'Estado',
        cell: (ctx) => <ActivoBadge activo={ctx.row.original.activo} />,
        meta: { className: 'w-28' },
      }),
    ];
    if (!operar) return base0;
    return [
      ...base0,
      col.display({
        id: 'acciones',
        header: '',
        meta: { alineacion: 'derecha', className: 'w-44' },
        cell: (ctx) => {
          const persona = ctx.row.original;
          return (
            <div className="flex justify-end gap-1">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setDialogo({ abierto: true, persona })}
              >
                Editar
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className={persona.activo ? 'text-destructive hover:text-destructive' : undefined}
                onClick={() => setCambioEstado({ persona, activar: !persona.activo })}
              >
                {persona.activo ? 'Inactivar' : 'Activar'}
              </Button>
            </div>
          );
        },
      }),
    ];
  }, [operar]);

  return (
    <div className="flex flex-col gap-4">
      {operar ? (
        <div className="flex justify-end">
          <Button variant="principal" onClick={() => setDialogo({ abierto: true, persona: null })}>
            <PlusIcon aria-hidden="true" />
            Nueva persona
          </Button>
        </div>
      ) : null}

      {consulta.isError ? (
        <div role="alert" className="rounded-md bg-error-fondo px-4 py-3 text-sm text-error">
          {mensajeDeError(consulta.error)}
        </div>
      ) : (
        <DataTable
          titulo="Personas"
          columnas={columnas}
          datos={consulta.data ?? []}
          cargando={consulta.isLoading}
          textoBusqueda="Buscar por nombre o documento"
          obtenerIdFila={(fila) => String(fila.id)}
          barra={
            <FiltrosBaseEstado
              bases={bases}
              base={base}
              onBase={setBase}
              estado={estado}
              onEstado={setEstado}
            />
          }
          vacio={{ titulo: 'No hay personas registradas' }}
        />
      )}

      {dialogo.abierto ? (
        <FormularioPersona
          persona={dialogo.persona}
          bases={bases}
          cargos={cargos.data ?? []}
          baseSugerida={base === TODAS_BASES ? null : Number(base)}
          onCerrar={() => setDialogo({ abierto: false, persona: null })}
        />
      ) : null}

      <MotivoDialog
        abierto={cambioEstado !== null}
        onAbiertoChange={(abierto) => (abierto ? undefined : setCambioEstado(null))}
        titulo={cambioEstado?.activar ? 'Activar persona' : 'Inactivar persona'}
        descripcion={
          cambioEstado?.activar
            ? 'La persona volverá a estar disponible para las cuadrillas.'
            : 'La persona dejará de estar disponible. No se borra: queda en la bitácora.'
        }
        textoConfirmar={cambioEstado?.activar ? 'Activar' : 'Inactivar'}
        destructivo={!cambioEstado?.activar}
        onConfirmar={async (motivo) => {
          if (cambioEstado) await mutacionEstado.mutateAsync({ ...cambioEstado, motivo });
        }}
      />
    </div>
  );
}

// ───────────── Cuadrillas ─────────────

const esquemaCuadrilla = z.object({
  codigo: z.string().trim().min(1, 'Indica el código').max(20),
  nombre: z.string().trim().max(80),
  baseId: z.string().min(1, 'Elige la base'),
  placaUnidad: z.string().trim().max(15),
  // REQ-065: vacío = la capacidad general (parámetro).
  capacidadDia: z
    .string()
    .trim()
    .refine(
      (v) =>
        v === '' ||
        (/^\d+$/.test(v) && Number(v) >= CAPACIDAD_DIA_MIN && Number(v) <= CAPACIDAD_DIA_MAX),
      `Indica un número entero de ${CAPACIDAD_DIA_MIN} a ${CAPACIDAD_DIA_MAX}, o déjalo vacío`,
    ),
  liderId: z.string(),
  vehiculoId: z.string(),
  personaIds: z.array(z.number().int().positive()),
});
type ValoresCuadrilla = z.infer<typeof esquemaCuadrilla>;

function FormularioCuadrilla({
  cuadrilla,
  bases,
  baseSugerida,
  onCerrar,
}: {
  cuadrilla: Cuadrilla | null;
  bases: Base[];
  baseSugerida: number | null;
  onCerrar: () => void;
}) {
  const queryClient = useQueryClient();
  const editando = cuadrilla !== null;
  const form = useForm<ValoresCuadrilla>({
    resolver: zodResolver(esquemaCuadrilla),
    defaultValues: {
      codigo: cuadrilla?.codigo ?? '',
      nombre: cuadrilla?.nombre ?? '',
      baseId: cuadrilla ? String(cuadrilla.baseId) : baseSugerida ? String(baseSugerida) : '',
      placaUnidad: cuadrilla?.placaUnidad ?? '',
      capacidadDia: cuadrilla?.capacidadDia == null ? '' : String(cuadrilla.capacidadDia),
      liderId: cuadrilla?.liderId ? String(cuadrilla.liderId) : SIN_LIDER,
      vehiculoId: cuadrilla?.vehiculoId ? String(cuadrilla.vehiculoId) : SIN_VEHICULO,
      personaIds: cuadrilla?.integrantes.map((i) => i.id) ?? [],
    },
  });
  const capacidadGeneral = useParametroNumero('CAPACIDAD_CUADRILLA_DIA');

  const baseId = form.watch('baseId');
  const personaIds = form.watch('personaIds');

  const personas = useQuery({
    queryKey: ['personas', { base: baseId, estado: 'activos' }],
    queryFn: () =>
      api.get<Persona[]>('/personas', { query: { baseId: Number(baseId), activo: true } }),
    enabled: baseId !== '',
  });
  const personasLista = personas.data ?? [];
  // REQ-083: vehículos activos de la base, para asignar uno a la cuadrilla.
  const vehiculos = useQuery({
    queryKey: ['vehiculos', { base: baseId, estado: 'activos' }],
    queryFn: () =>
      api.get<{ id: number; placa: string; marca: string; modelo: string }[]>('/vehiculos', {
        query: { baseId: Number(baseId), activo: true },
      }),
    enabled: baseId !== '',
  });
  const vehiculosLista = vehiculos.data ?? [];
  const vehiculoId = form.watch('vehiculoId');
  const liderId = form.watch('liderId');
  const conVehiculo = vehiculoId !== SIN_VEHICULO;
  const vehiculo = vehiculosLista.find((v) => String(v.id) === vehiculoId);
  const lider = personasLista.find((p) => String(p.id) === liderId);

  async function enviar(valores: ValoresCuadrilla) {
    const liderId = valores.liderId === SIN_LIDER ? null : Number(valores.liderId);
    const vehiculoId = valores.vehiculoId === SIN_VEHICULO ? null : Number(valores.vehiculoId);
    const capacidadDia = valores.capacidadDia === '' ? null : Number(valores.capacidadDia);
    try {
      if (editando) {
        await api.patch(`/cuadrillas/${cuadrilla.id}`, {
          codigo: valores.codigo.toUpperCase(),
          nombre: valores.nombre || null,
          placaUnidad: valores.placaUnidad || null,
          capacidadDia,
          liderId,
          vehiculoId,
          personaIds: valores.personaIds,
        });
        toast.success('Cuadrilla actualizada');
      } else {
        await api.post('/cuadrillas', {
          codigo: valores.codigo.toUpperCase(),
          nombre: valores.nombre || null,
          baseId: Number(valores.baseId),
          placaUnidad: valores.placaUnidad || null,
          capacidadDia,
          liderId,
          vehiculoId,
          personaIds: valores.personaIds,
        });
        toast.success('Cuadrilla creada');
      }
      await queryClient.invalidateQueries({ queryKey: ['cuadrillas'] });
      onCerrar();
    } catch (error) {
      toast.error(mensajeDeError(error));
    }
  }

  const enviando = form.formState.isSubmitting;

  return (
    <PantallaFormulario
      titulo={editando ? 'Editar cuadrilla' : 'Nueva cuadrilla'}
      descripcion="El líder y los integrantes deben ser personas activas de la base de la cuadrilla."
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
              <SeccionFormulario titulo="Datos de la cuadrilla">
                <div className="grid gap-4 sm:grid-cols-2">
                  <FormField
                    control={form.control}
                    name="codigo"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Código</FormLabel>
                        <FormControl>
                          <Input
                            autoComplete="off"
                            autoCapitalize="characters"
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
                    name="baseId"
                    render={({ field }) => (
                      <FormItem className="min-w-0 grid-cols-1">
                        <FormLabel>Base</FormLabel>
                        <Select
                          value={field.value}
                          onValueChange={(valor) => {
                            field.onChange(valor);
                            // Al cambiar de base, los integrantes y el líder ya no aplican.
                            form.setValue('personaIds', []);
                            form.setValue('liderId', SIN_LIDER);
                          }}
                          disabled={enviando || editando}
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
                    name="nombre"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Nombre</FormLabel>
                        <FormControl>
                          <Input autoComplete="off" disabled={enviando} {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="capacidadDia"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Capacidad (servicios por día)</FormLabel>
                        <FormControl>
                          <Input
                            type="number"
                            inputMode="numeric"
                            min={CAPACIDAD_DIA_MIN}
                            max={CAPACIDAD_DIA_MAX}
                            step={1}
                            autoComplete="off"
                            disabled={enviando}
                            {...field}
                          />
                        </FormControl>
                        <FormDescription>
                          {capacidadGeneral.data != null
                            ? `Vacío: la general (${capacidadGeneral.data} por día).`
                            : 'Vacío: la capacidad general.'}{' '}
                          Pasarla se avisa al programar, no se bloquea.
                        </FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
              </SeccionFormulario>
              <SeccionFormulario titulo="Vehículo de la cuadrilla">
                <div className="grid gap-4 sm:grid-cols-2">
                  <FormField
                    control={form.control}
                    name="vehiculoId"
                    render={({ field }) => (
                      <FormItem className="min-w-0 grid-cols-1">
                        <FormLabel>Vehículo</FormLabel>
                        <Select
                          value={field.value}
                          onValueChange={field.onChange}
                          disabled={enviando || baseId === ''}
                        >
                          <FormControl>
                            <SelectTrigger className="w-full">
                              <SelectValue placeholder="Sin vehículo" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            <SelectItem value={SIN_VEHICULO}>Sin vehículo</SelectItem>
                            {vehiculosLista.map((vehiculo) => (
                              <SelectItem key={vehiculo.id} value={String(vehiculo.id)}>
                                {vehiculo.placa} · {vehiculo.marca} {vehiculo.modelo}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <FormDescription>
                          {vehiculos.isSuccess && vehiculosLista.length === 0
                            ? 'La base no tiene vehículos: regístralos en Maestros → Vehículos.'
                            : 'Al culminar un servicio se registra su odómetro.'}
                        </FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  {conVehiculo ? null : (
                    <FormField
                      control={form.control}
                      name="placaUnidad"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Placa de la unidad</FormLabel>
                          <FormControl>
                            <Input autoComplete="off" disabled={enviando} {...field} />
                          </FormControl>
                          <FormDescription>Solo si el vehículo no está registrado.</FormDescription>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  )}
                </div>
              </SeccionFormulario>
            </div>
            <SeccionFormulario titulo="Líder e integrantes">
              <FormField
                control={form.control}
                name="liderId"
                render={({ field }) => (
                  <FormItem className="min-w-0 grid-cols-1">
                    <FormLabel>Líder</FormLabel>
                    <Select
                      value={field.value}
                      onValueChange={field.onChange}
                      disabled={enviando || baseId === ''}
                    >
                      <FormControl>
                        <SelectTrigger className="w-full">
                          <SelectValue placeholder="Sin líder" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value={SIN_LIDER}>Sin líder</SelectItem>
                        {personasLista.map((persona) => (
                          <SelectItem key={persona.id} value={String(persona.id)}>
                            {nombreCompleto(persona)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <Controller
                control={form.control}
                name="personaIds"
                render={({ field }) => (
                  <fieldset className="flex min-w-0 flex-col gap-2">
                    <legend className="mb-2 text-sm leading-none font-medium">Integrantes</legend>
                    {baseId === '' ? (
                      <p className="text-sm text-muted-foreground">Elige una base primero.</p>
                    ) : personas.isLoading ? (
                      <p className="text-sm text-muted-foreground">Cargando personas…</p>
                    ) : personasLista.length === 0 ? (
                      <p className="text-sm text-muted-foreground">
                        Esta base no tiene personas activas.
                      </p>
                    ) : (
                      <div className="grid gap-x-4 sm:grid-cols-2">
                        {personasLista.map((persona) => (
                          <label
                            key={persona.id}
                            className="flex min-h-10 min-w-0 items-center gap-2 text-sm sm:min-h-8"
                          >
                            <input
                              type="checkbox"
                              checked={field.value.includes(persona.id)}
                              onChange={(evento) =>
                                field.onChange(
                                  evento.target.checked
                                    ? [...field.value, persona.id]
                                    : field.value.filter((id) => id !== persona.id),
                                )
                              }
                              disabled={enviando}
                              className="size-4 shrink-0 accent-primary"
                            />
                            <span className="min-w-0 break-words">{nombreCompleto(persona)}</span>
                          </label>
                        ))}
                      </div>
                    )}
                  </fieldset>
                )}
              />
              <p className="text-xs text-muted-foreground">
                {personaIds.length} integrante{personaIds.length === 1 ? '' : 's'} seleccionado
                {personaIds.length === 1 ? '' : 's'}.
              </p>
            </SeccionFormulario>
          </div>
          <BarraAcciones
            enviando={enviando}
            textoConfirmar={editando ? 'Guardar cambios' : 'Crear cuadrilla'}
            resumen={
              <>
                <span className="cifras">
                  <strong>{personaIds.length}</strong>{' '}
                  {personaIds.length === 1 ? 'integrante' : 'integrantes'}
                </span>
                {lider ? <span>Líder: {nombreCompleto(lider)}</span> : null}
                {vehiculo ? <span className="cifras">{vehiculo.placa}</span> : null}
              </>
            }
          />
        </form>
      </Form>
    </PantallaFormulario>
  );
}

function SeccionCuadrillas({ operar, bases }: { operar: boolean; bases: Base[] }) {
  const queryClient = useQueryClient();
  const [base, setBase] = useState<string>(TODAS_BASES);
  const [estado, setEstado] = useState<Estado>('activos');
  const [dialogo, setDialogo] = useState<{ abierto: boolean; cuadrilla: Cuadrilla | null }>({
    abierto: false,
    cuadrilla: null,
  });
  const [cambioEstado, setCambioEstado] = useState<{
    cuadrilla: Cuadrilla;
    activar: boolean;
  } | null>(null);

  const consulta = useQuery({
    queryKey: ['cuadrillas', { base, estado }],
    queryFn: () =>
      api.get<Cuadrilla[]>('/cuadrillas', {
        query: {
          baseId: base === TODAS_BASES ? undefined : Number(base),
          activo: PARAM_ACTIVO[estado],
        },
      }),
  });

  const mutacionEstado = useMutation({
    mutationFn: (datos: { cuadrilla: Cuadrilla; activar: boolean; motivo: string }) =>
      api.post(`/cuadrillas/${datos.cuadrilla.id}/${datos.activar ? 'activar' : 'inactivar'}`, {
        motivo: datos.motivo,
      }),
    onSuccess: async (_resultado, variables) => {
      toast.success(variables.activar ? 'Cuadrilla activada' : 'Cuadrilla inactivada');
      await queryClient.invalidateQueries({ queryKey: ['cuadrillas'] });
      setCambioEstado(null);
    },
    onError: (error) => toast.error(mensajeDeError(error)),
  });

  const general = useParametroNumero('CAPACIDAD_CUADRILLA_DIA').data;
  const columnas = useMemo<ColumnaTabla<Cuadrilla>[]>(() => {
    const col = crearColumnas<Cuadrilla>();
    const base0: ColumnaTabla<Cuadrilla>[] = [
      col.accessor('codigo', {
        header: 'Código',
        cell: (ctx) => <span className="cifras font-medium">{ctx.row.original.codigo}</span>,
        meta: { className: 'w-32' },
      }),
      col.accessor('nombre', {
        header: 'Nombre',
        cell: (ctx) => ctx.row.original.nombre ?? '—',
      }),
      col.display({
        id: 'base',
        header: 'Base',
        cell: (ctx) => ctx.row.original.base.nombre,
        meta: { className: 'w-28' },
      }),
      col.display({
        id: 'lider',
        header: 'Líder',
        cell: (ctx) => (ctx.row.original.lider ? nombreCompleto(ctx.row.original.lider) : '—'),
      }),
      col.display({
        id: 'telefono',
        header: 'Teléfono del líder',
        cell: (ctx) => <Telefono numero={ctx.row.original.lider?.telefono ?? null} />,
        meta: { className: 'w-40' },
      }),
      col.display({
        id: 'integrantes',
        header: 'Integrantes',
        cell: (ctx) => ctx.row.original.integrantes.length,
        meta: { alineacion: 'derecha', className: 'w-28' },
      }),
      col.accessor('placaUnidad', {
        header: 'Placa',
        cell: (ctx) => ctx.row.original.vehiculo?.placa ?? ctx.row.original.placaUnidad ?? '—',
        meta: { className: 'w-28' },
      }),
      col.accessor('capacidadDia', {
        header: 'Capacidad',
        cell: (ctx) =>
          ctx.row.original.capacidadDia === null ? (
            <span className="text-muted-foreground">
              General{general != null ? <span className="cifras"> ({general})</span> : null}
            </span>
          ) : (
            <span className="cifras">{ctx.row.original.capacidadDia} por día</span>
          ),
        meta: { className: 'w-28' },
      }),
      col.accessor('activo', {
        header: 'Estado',
        cell: (ctx) => <ActivoBadge activo={ctx.row.original.activo} />,
        meta: { className: 'w-28' },
      }),
    ];
    if (!operar) return base0;
    return [
      ...base0,
      col.display({
        id: 'acciones',
        header: '',
        meta: { alineacion: 'derecha', className: 'w-44' },
        cell: (ctx) => {
          const cuadrilla = ctx.row.original;
          return (
            <div className="flex justify-end gap-1">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setDialogo({ abierto: true, cuadrilla })}
              >
                Editar
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className={cn(cuadrilla.activo && 'text-destructive hover:text-destructive')}
                onClick={() => setCambioEstado({ cuadrilla, activar: !cuadrilla.activo })}
              >
                {cuadrilla.activo ? 'Inactivar' : 'Activar'}
              </Button>
            </div>
          );
        },
      }),
    ];
  }, [operar, general]);

  return (
    <div className="flex flex-col gap-4">
      {operar ? (
        <div className="flex justify-end">
          <Button
            variant="principal"
            onClick={() => setDialogo({ abierto: true, cuadrilla: null })}
          >
            <PlusIcon aria-hidden="true" />
            Nueva cuadrilla
          </Button>
        </div>
      ) : null}

      {consulta.isError ? (
        <div role="alert" className="rounded-md bg-error-fondo px-4 py-3 text-sm text-error">
          {mensajeDeError(consulta.error)}
        </div>
      ) : (
        <DataTable
          titulo="Cuadrillas"
          columnas={columnas}
          datos={consulta.data ?? []}
          cargando={consulta.isLoading}
          textoBusqueda="Buscar por código o nombre"
          obtenerIdFila={(fila) => String(fila.id)}
          barra={
            <FiltrosBaseEstado
              bases={bases}
              base={base}
              onBase={setBase}
              estado={estado}
              onEstado={setEstado}
            />
          }
          vacio={{ titulo: 'No hay cuadrillas registradas' }}
        />
      )}

      {dialogo.abierto ? (
        <FormularioCuadrilla
          cuadrilla={dialogo.cuadrilla}
          bases={bases}
          baseSugerida={base === TODAS_BASES ? null : Number(base)}
          onCerrar={() => setDialogo({ abierto: false, cuadrilla: null })}
        />
      ) : null}

      <MotivoDialog
        abierto={cambioEstado !== null}
        onAbiertoChange={(abierto) => (abierto ? undefined : setCambioEstado(null))}
        titulo={cambioEstado?.activar ? 'Activar cuadrilla' : 'Inactivar cuadrilla'}
        descripcion={
          cambioEstado?.activar
            ? 'La cuadrilla volverá a estar disponible para programar.'
            : 'La cuadrilla dejará de estar disponible. No se borra: queda en la bitácora.'
        }
        textoConfirmar={cambioEstado?.activar ? 'Activar' : 'Inactivar'}
        destructivo={!cambioEstado?.activar}
        onConfirmar={async (motivo) => {
          if (cambioEstado) await mutacionEstado.mutateAsync({ ...cambioEstado, motivo });
        }}
      />
    </div>
  );
}

function FiltrosBaseEstado({
  bases,
  base,
  onBase,
  estado,
  onEstado,
}: {
  bases: Base[];
  base: string;
  onBase: (valor: string) => void;
  estado: Estado;
  onEstado: (valor: Estado) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Label className="sr-only">Base</Label>
      <Select value={base} onValueChange={onBase}>
        <SelectTrigger className="w-40" aria-label="Base">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <OpcionesBase bases={bases} todas={TODAS_BASES} />
        </SelectContent>
      </Select>
      <Select value={estado} onValueChange={(valor) => onEstado(valor as Estado)}>
        <SelectTrigger className="w-36" aria-label="Estado">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="activos">Solo activos</SelectItem>
          <SelectItem value="todos">Todos</SelectItem>
          <SelectItem value="inactivos">Solo inactivos</SelectItem>
        </SelectContent>
      </Select>
    </div>
  );
}

export function PaginaCuadrillas() {
  const { usuario } = useAuth();
  const operar = puedeOperar(usuario?.rol);
  const bases = useBasesVisibles();
  const basesLista = bases.lista;

  return (
    <>
      <PageHeader
        titulo="Cuadrillas y personal"
        descripcion="Personas con su habilitación y las cuadrillas que conforman por base."
      />
      <Tabs defaultValue="personas">
        <TabsList>
          <TabsTrigger value="personas">Personas</TabsTrigger>
          <TabsTrigger value="cuadrillas">Cuadrillas</TabsTrigger>
        </TabsList>
        <TabsContent value="personas" className="mt-4">
          <SeccionPersonas operar={operar} bases={basesLista} />
        </TabsContent>
        <TabsContent value="cuadrillas" className="mt-4">
          <SeccionCuadrillas operar={operar} bases={basesLista} />
        </TabsContent>
      </Tabs>
    </>
  );
}
