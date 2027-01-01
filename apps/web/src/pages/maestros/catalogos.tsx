import { zodResolver } from '@hookform/resolvers/zod';
import {
  CATEGORIAS_MOTIVO,
  NOMBRE_CATEGORIA_MOTIVO,
  PLAZO_MOTIVO_MAX,
  PLAZO_MOTIVO_MIN,
} from '@citec/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LoaderCircleIcon, PlusIcon } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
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
import { api, mensajeDeError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useActividades, type CatalogoItem, type TipoCatalogoResumen } from '@/lib/datos';
import { puedeAdministrar } from '@/lib/permisos';

type Estado = 'todos' | 'activos' | 'inactivos';

/** Catálogo cuyos valores se mapean a una actividad principal (REQ-050). */
const SERVICIO_SOLGAS = 'SERVICIO_SOLGAS';
const SIN_ACTIVIDAD = '__ninguna__';

/** Catálogo cuyos valores llevan plan de acción (REQ-064). */
const MOTIVO_REPROGRAMACION = 'MOTIVO_REPROGRAMACION';

const PARAM_ACTIVO: Record<Estado, boolean | undefined> = {
  todos: undefined,
  activos: true,
  inactivos: false,
};

const esquemaItem = z.object({
  codigo: z
    .string()
    .trim()
    .min(1, 'Indica el código')
    .max(30, 'El código admite hasta 30 caracteres')
    .regex(/^[a-z0-9_-]+$/i, 'Solo letras sin tilde, números, guion y guion bajo'),
  nombre: z.string().trim().min(1, 'Indica el nombre').max(160, 'Máximo 160 caracteres'),
  descripcion: z.string().trim().max(500, 'Máximo 500 caracteres'),
  orden: z
    .string()
    .trim()
    .refine((v) => v === '' || /^\d{1,4}$/.test(v), 'El orden es un número de 0 a 9999'),
  actividadId: z.string(),
  // Plan de acción del motivo de reprogramación (REQ-064). En los demás catálogos no se usa.
  categoria: z.string(),
  responsable: z.string(),
  accionSugerida: z.string(),
  plazoDias: z.string(),
});

/** En los motivos de reprogramación, el plan es obligatorio (mismas reglas que la API). */
const esquemaItemConPlan = esquemaItem.extend({
  categoria: z.string().min(1, 'Elige la categoría'),
  responsable: z
    .string()
    .trim()
    .min(2, 'Indica el responsable de la acción')
    .max(120, 'Máximo 120 caracteres'),
  accionSugerida: z
    .string()
    .trim()
    .min(3, 'Indica la acción sugerida')
    .max(500, 'Máximo 500 caracteres'),
  plazoDias: z
    .string()
    .trim()
    .refine(
      (v) => /^\d{1,2}$/.test(v) && Number(v) >= PLAZO_MOTIVO_MIN && Number(v) <= PLAZO_MOTIVO_MAX,
      `El plazo es un número de ${PLAZO_MOTIVO_MIN} a ${PLAZO_MOTIVO_MAX} días`,
    ),
});

type ValoresItem = z.infer<typeof esquemaItem>;

/**
 * Plan de acción del motivo de reprogramación (REQ-064): lo ven quienes reprograman y el plan de
 * acción de la programación.
 */
function CamposPlanMotivo({ enviando }: { enviando: boolean }) {
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-[minmax(0,1fr)_7rem]">
        <FormField
          name="categoria"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Categoría</FormLabel>
              <Select value={field.value} onValueChange={field.onChange} disabled={enviando}>
                <FormControl>
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Elige la categoría" />
                  </SelectTrigger>
                </FormControl>
                <SelectContent>
                  {CATEGORIAS_MOTIVO.map((categoria) => (
                    <SelectItem key={categoria} value={categoria}>
                      {NOMBRE_CATEGORIA_MOTIVO[categoria]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          name="plazoDias"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Plazo (días)</FormLabel>
              <FormControl>
                <Input
                  type="number"
                  inputMode="numeric"
                  min={PLAZO_MOTIVO_MIN}
                  max={PLAZO_MOTIVO_MAX}
                  step={1}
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
        name="responsable"
        render={({ field }) => (
          <FormItem>
            <FormLabel>Responsable de la acción</FormLabel>
            <FormControl>
              <Input
                autoComplete="off"
                maxLength={120}
                placeholder="Por ejemplo: Coordinador CITEC"
                disabled={enviando}
                {...field}
              />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />
      <FormField
        name="accionSugerida"
        render={({ field }) => (
          <FormItem>
            <FormLabel>Acción sugerida</FormLabel>
            <FormControl>
              <Textarea rows={2} maxLength={500} disabled={enviando} {...field} />
            </FormControl>
            <FormDescription>
              El plazo cuenta desde la fecha que se mueve: da la fecha máxima para reprogramar.
            </FormDescription>
            <FormMessage />
          </FormItem>
        )}
      />
    </div>
  );
}

interface DialogoItemProps {
  tipo: string;
  nombreTipo: string;
  item: CatalogoItem | null;
  abierto: boolean;
  onAbiertoChange: (abierto: boolean) => void;
}

function DialogoItem({ tipo, nombreTipo, item, abierto, onAbiertoChange }: DialogoItemProps) {
  const queryClient = useQueryClient();
  const editando = item !== null;
  const conActividad = tipo === SERVICIO_SOLGAS;
  const conPlan = tipo === MOTIVO_REPROGRAMACION;
  const actividades = useActividades(false);

  // El diálogo se monta de nuevo al cambiar de catálogo (`key`), así el esquema no cambia en vivo.
  const form = useForm<ValoresItem>({
    resolver: zodResolver(conPlan ? esquemaItemConPlan : esquemaItem),
    defaultValues: {
      codigo: '',
      nombre: '',
      descripcion: '',
      orden: '',
      actividadId: SIN_ACTIVIDAD,
      categoria: '',
      responsable: '',
      accionSugerida: '',
      plazoDias: '',
    },
  });

  useEffect(() => {
    if (abierto) {
      form.reset({
        codigo: item?.codigo ?? '',
        nombre: item?.nombre ?? '',
        descripcion: item?.descripcion ?? '',
        orden: item ? String(item.orden) : '',
        actividadId: item?.actividadId ? String(item.actividadId) : SIN_ACTIVIDAD,
        categoria: item?.accion?.categoria ?? '',
        responsable: item?.accion?.responsable ?? '',
        accionSugerida: item?.accion?.accionSugerida ?? '',
        plazoDias: item?.accion ? String(item.accion.plazoDias) : '',
      });
    }
  }, [abierto, item, form]);

  async function enviar(valores: ValoresItem) {
    const cuerpo = {
      codigo: valores.codigo.toUpperCase(),
      nombre: valores.nombre,
      descripcion: valores.descripcion || null,
      orden: valores.orden === '' ? undefined : Number(valores.orden),
      ...(conActividad && {
        actividadId: valores.actividadId === SIN_ACTIVIDAD ? null : Number(valores.actividadId),
      }),
      ...(conPlan && {
        accion: {
          categoria: valores.categoria,
          responsable: valores.responsable,
          accionSugerida: valores.accionSugerida,
          plazoDias: Number(valores.plazoDias),
        },
      }),
    };
    try {
      if (editando) {
        await api.patch(`/catalogos/items/${item.id}`, cuerpo);
        toast.success('Valor actualizado');
      } else {
        await api.post(`/catalogos/${tipo}`, cuerpo);
        toast.success('Valor creado');
      }
      await queryClient.invalidateQueries({ queryKey: ['catalogo', tipo] });
      await queryClient.invalidateQueries({ queryKey: ['catalogos'] });
      onAbiertoChange(false);
    } catch (error) {
      toast.error(mensajeDeError(error));
    }
  }

  const enviando = form.formState.isSubmitting;
  const codigoBloqueado = editando && item.enUso;

  const titulo = editando ? 'Editar valor' : 'Nuevo valor';
  const textoConfirmar = editando ? 'Guardar cambios' : 'Crear valor';

  const datosBasicos = (
    <>
      <FormField
        control={form.control}
        name="codigo"
        render={({ field }) => (
          <FormItem>
            <FormLabel>Código</FormLabel>
            <FormControl>
              <Input
                autoCapitalize="characters"
                autoComplete="off"
                disabled={enviando || codigoBloqueado}
                {...field}
              />
            </FormControl>
            {codigoBloqueado ? (
              <FormDescription>
                El código no se puede cambiar porque el valor ya está en uso.
              </FormDescription>
            ) : null}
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
        name="descripcion"
        render={({ field }) => (
          <FormItem>
            <FormLabel>Descripción</FormLabel>
            <FormControl>
              <Textarea rows={2} maxLength={500} disabled={enviando} {...field} />
            </FormControl>
            <FormDescription>Opcional.</FormDescription>
            <FormMessage />
          </FormItem>
        )}
      />
      {conActividad ? (
        <FormField
          control={form.control}
          name="actividadId"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Actividad principal</FormLabel>
              <Select value={field.value} onValueChange={field.onChange} disabled={enviando}>
                <FormControl>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                </FormControl>
                <SelectContent>
                  <SelectItem value={SIN_ACTIVIDAD}>Sin actividad (no se importa)</SelectItem>
                  {(actividades.data ?? []).map((a) => (
                    <SelectItem key={a.id} value={String(a.id)}>
                      {a.nombre}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FormDescription>
                La importación del Excel de asignados crea los servicios con esta actividad. Sin
                actividad, las filas de este servicio quedan con error.
              </FormDescription>
              <FormMessage />
            </FormItem>
          )}
        />
      ) : null}
    </>
  );
  const campoOrden = (
    <FormField
      control={form.control}
      name="orden"
      render={({ field }) => (
        <FormItem>
          <FormLabel>Orden</FormLabel>
          <FormControl>
            <Input
              inputMode="numeric"
              autoComplete="off"
              placeholder="Al final de la lista"
              disabled={enviando}
              {...field}
            />
          </FormControl>
          <FormDescription>Opcional. Define el orden en los selectores.</FormDescription>
          <FormMessage />
        </FormItem>
      )}
    />
  );

  // Con plan de acción son ocho datos: van en pantalla completa. Los demás caben en una ventana.
  if (conPlan) {
    if (!abierto) return null;
    return (
      <PantallaFormulario
        titulo={titulo}
        descripcion={nombreTipo}
        onCerrar={() => onAbiertoChange(false)}
        bloqueado={enviando}
      >
        <Form {...form}>
          <form
            onSubmit={(evento) => void form.handleSubmit(enviar)(evento)}
            noValidate
            className={FORMULARIO_PANTALLA}
          >
            <div className="grid items-start gap-5 xl:grid-cols-2">
              <SeccionFormulario titulo="Motivo">
                {datosBasicos}
                {campoOrden}
              </SeccionFormulario>
              <SeccionFormulario titulo="Plan de acción">
                <CamposPlanMotivo enviando={enviando} />
              </SeccionFormulario>
            </div>
            <BarraAcciones textoConfirmar={textoConfirmar} enviando={enviando} />
          </form>
        </Form>
      </PantallaFormulario>
    );
  }

  return (
    <Dialog
      open={abierto}
      onOpenChange={(valor) => (enviando ? undefined : onAbiertoChange(valor))}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{titulo}</DialogTitle>
          <DialogDescription>{nombreTipo}</DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form
            onSubmit={(evento) => void form.handleSubmit(enviar)(evento)}
            noValidate
            className="flex flex-col gap-4"
          >
            {datosBasicos}
            {campoOrden}
            <DialogFooter className="mt-1">
              <Button
                type="button"
                variant="outline"
                disabled={enviando}
                onClick={() => onAbiertoChange(false)}
              >
                Cancelar
              </Button>
              <Button type="submit" disabled={enviando}>
                {enviando ? <LoaderCircleIcon className="animate-spin" aria-hidden="true" /> : null}
                {textoConfirmar}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

/** Texto del plan para la búsqueda de la tabla. */
function planComoTexto(item: CatalogoItem): string {
  const plan = item.accion;
  return plan
    ? `${NOMBRE_CATEGORIA_MOTIVO[plan.categoria]} ${plan.responsable} ${plan.accionSugerida}`
    : '';
}

function CeldaPlan({ item }: { item: CatalogoItem }) {
  const plan = item.accion;
  if (!plan) return <span className="text-advertencia">Sin plan de acción</span>;
  return (
    <div className="flex max-w-md flex-col gap-0.5 whitespace-normal">
      <span className="font-medium">
        {NOMBRE_CATEGORIA_MOTIVO[plan.categoria]} · {plan.responsable}
      </span>
      <span className="text-muted-foreground">{plan.accionSugerida}</span>
    </div>
  );
}

export function PaginaCatalogos() {
  const { usuario } = useAuth();
  const admin = puedeAdministrar(usuario?.rol);
  const queryClient = useQueryClient();

  const [tipo, setTipo] = useState('');
  const [estado, setEstado] = useState<Estado>('todos');
  const [editar, setEditar] = useState<{ abierto: boolean; item: CatalogoItem | null }>({
    abierto: false,
    item: null,
  });
  const [cambioEstado, setCambioEstado] = useState<{ item: CatalogoItem; activar: boolean } | null>(
    null,
  );

  const tipos = useQuery({
    queryKey: ['catalogos'],
    queryFn: () => api.get<TipoCatalogoResumen[]>('/catalogos'),
  });

  useEffect(() => {
    if (tipo === '' && tipos.data && tipos.data.length > 0) {
      setTipo(tipos.data[0]!.tipo);
    }
  }, [tipo, tipos.data]);

  const tipoActual = tipos.data?.find((t) => t.tipo === tipo);

  const items = useQuery({
    queryKey: ['catalogo', tipo, { estado }],
    queryFn: () =>
      api.get<CatalogoItem[]>(`/catalogos/${tipo}`, {
        query: { activo: PARAM_ACTIVO[estado] },
      }),
    enabled: tipo !== '',
  });

  const mutacionEstado = useMutation({
    mutationFn: (datos: { item: CatalogoItem; activar: boolean; motivo: string }) =>
      api.post(`/catalogos/items/${datos.item.id}/${datos.activar ? 'activar' : 'inactivar'}`, {
        motivo: datos.motivo,
      }),
    onSuccess: async (_resultado, variables) => {
      toast.success(variables.activar ? 'Valor activado' : 'Valor inactivado');
      await queryClient.invalidateQueries({ queryKey: ['catalogo', tipo] });
      await queryClient.invalidateQueries({ queryKey: ['catalogos'] });
      setCambioEstado(null);
    },
    onError: (error) => toast.error(mensajeDeError(error)),
  });

  const columnas = useMemo<ColumnaTabla<CatalogoItem>[]>(() => {
    const col = crearColumnas<CatalogoItem>();
    const base: ColumnaTabla<CatalogoItem>[] = [
      col.accessor('codigo', {
        header: 'Código',
        cell: (ctx) => <span className="cifras font-medium">{ctx.row.original.codigo}</span>,
        meta: { className: 'w-40' },
      }),
      col.accessor('nombre', { header: 'Nombre' }),
      // En los motivos de reprogramación, el plan de acción ocupa el lugar de la descripción.
      ...(tipo === MOTIVO_REPROGRAMACION
        ? [
            col.accessor((item) => planComoTexto(item), {
              id: 'plan',
              header: 'Plan de acción',
              cell: (ctx) => <CeldaPlan item={ctx.row.original} />,
            }),
            col.accessor((item) => item.accion?.plazoDias ?? null, {
              id: 'plazo',
              header: 'Plazo',
              cell: (ctx) => {
                const plazo = ctx.row.original.accion?.plazoDias;
                return plazo === undefined ? '—' : `${plazo} ${plazo === 1 ? 'día' : 'días'}`;
              },
              meta: { alineacion: 'derecha', className: 'w-24' },
            }),
          ]
        : [
            col.accessor('descripcion', {
              header: 'Descripción',
              cell: (ctx) => ctx.row.original.descripcion ?? '—',
            }),
          ]),
      ...(tipo === SERVICIO_SOLGAS
        ? [
            col.accessor((item) => item.actividad?.nombre ?? '', {
              id: 'actividad',
              header: 'Actividad principal',
              cell: (ctx) =>
                ctx.row.original.actividad?.nombre ?? (
                  <span className="text-error">Sin actividad</span>
                ),
            }),
          ]
        : []),
      col.accessor('orden', {
        header: 'Orden',
        meta: { alineacion: 'derecha', className: 'w-20' },
      }),
      col.accessor('activo', {
        header: 'Estado',
        cell: (ctx) => <ActivoBadge activo={ctx.row.original.activo} />,
        meta: { className: 'w-28' },
      }),
    ];
    if (!admin) return base;
    return [
      ...base,
      col.display({
        id: 'acciones',
        header: '',
        meta: { alineacion: 'derecha', className: 'w-44' },
        cell: (ctx) => {
          const item = ctx.row.original;
          return (
            <div className="flex justify-end gap-1">
              <Button variant="ghost" size="sm" onClick={() => setEditar({ abierto: true, item })}>
                Editar
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className={item.activo ? 'text-destructive hover:text-destructive' : undefined}
                onClick={() => setCambioEstado({ item, activar: !item.activo })}
              >
                {item.activo ? 'Inactivar' : 'Activar'}
              </Button>
            </div>
          );
        },
      }),
    ];
  }, [admin, tipo]);

  return (
    <>
      <PageHeader
        titulo="Catálogos"
        descripcion="Listas de valores que alimentan los formularios y los cálculos del sistema."
        acciones={
          admin ? (
            <Button
              variant="principal"
              disabled={tipo === ''}
              onClick={() => setEditar({ abierto: true, item: null })}
            >
              <PlusIcon aria-hidden="true" />
              Nuevo valor
            </Button>
          ) : null
        }
      />

      <div className="panel-filtros mb-3 *:min-w-64">
        <div className="grid gap-1.5">
          <label htmlFor="catalogo-tipo" className="text-sm font-medium">
            Catálogo
          </label>
          <Select value={tipo} onValueChange={setTipo}>
            <SelectTrigger id="catalogo-tipo" className="w-full" aria-busy={tipos.isLoading}>
              <SelectValue placeholder={tipos.isLoading ? 'Cargando…' : 'Elige un catálogo'} />
            </SelectTrigger>
            <SelectContent>
              {(tipos.data ?? []).map((t) => (
                <SelectItem key={t.tipo} value={t.tipo}>
                  {t.nombre} ({t.activos})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="grid gap-1.5">
          <label htmlFor="catalogo-estado" className="text-sm font-medium">
            Mostrar
          </label>
          <Select value={estado} onValueChange={(valor) => setEstado(valor as Estado)}>
            <SelectTrigger id="catalogo-estado" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="todos">Todos</SelectItem>
              <SelectItem value="activos">Solo activos</SelectItem>
              <SelectItem value="inactivos">Solo inactivos</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {items.isError ? (
        <div role="alert" className="rounded-md bg-error-fondo px-4 py-3 text-sm text-error">
          {mensajeDeError(items.error)}
        </div>
      ) : (
        <DataTable
          titulo={tipoActual?.nombre ?? 'Catálogo'}
          columnas={columnas}
          datos={items.data ?? []}
          cargando={items.isLoading || (tipo === '' && tipos.isLoading)}
          textoBusqueda="Buscar por código o nombre"
          obtenerIdFila={(fila) => String(fila.id)}
          vacio={{
            titulo: 'Este catálogo no tiene valores',
            descripcion: admin
              ? 'Usa «Nuevo valor» para agregar el primero.'
              : 'Pide a Coordinación o Gerencia que registre los valores.',
          }}
        />
      )}

      {tipoActual ? (
        <DialogoItem
          key={tipo}
          tipo={tipo}
          nombreTipo={tipoActual.nombre}
          item={editar.item}
          abierto={editar.abierto}
          onAbiertoChange={(abierto) => setEditar((actual) => ({ ...actual, abierto }))}
        />
      ) : null}

      <MotivoDialog
        abierto={cambioEstado !== null}
        onAbiertoChange={(abierto) => (abierto ? undefined : setCambioEstado(null))}
        titulo={cambioEstado?.activar ? 'Activar valor' : 'Inactivar valor'}
        descripcion={
          cambioEstado?.activar
            ? 'El valor volverá a estar disponible en los formularios. El motivo queda en la bitácora.'
            : 'El valor dejará de ofrecerse en los formularios. No se borra: queda en la bitácora.'
        }
        etiqueta="Motivo"
        textoConfirmar={cambioEstado?.activar ? 'Activar' : 'Inactivar'}
        destructivo={!cambioEstado?.activar}
        onConfirmar={async (motivo) => {
          if (cambioEstado) await mutacionEstado.mutateAsync({ ...cambioEstado, motivo });
        }}
      />
    </>
  );
}
