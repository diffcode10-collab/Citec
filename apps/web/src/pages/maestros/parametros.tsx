import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LoaderCircleIcon, PencilIcon, PlusIcon } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { ActivoBadge } from '@/components/activo-badge';
import { crearColumnas, DataTable, type ColumnaTabla } from '@/components/data-table';
import { MotivoDialog } from '@/components/motivo-dialog';
import { PageHeader } from '@/components/page-header';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { api, mensajeDeError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { puedeAdministrar } from '@/lib/permisos';

type TipoParametro = 'NUMERO' | 'PORCENTAJE' | 'TEXTO' | 'BOOLEANO' | 'LISTA_NUMEROS';

interface Parametro {
  clave: string;
  grupo: string;
  nombre: string;
  descripcion: string | null;
  tipo: TipoParametro;
  valor: string;
  actualizadoEn: string;
}

interface GrupoParametros {
  grupo: string;
  parametros: Parametro[];
}

interface CondicionHoraria {
  id: number;
  codigo: string;
  nombre: string;
  recargoPorcentaje: string;
  activo: boolean;
}

const NOMBRE_TIPO: Record<TipoParametro, string> = {
  NUMERO: 'Número',
  PORCENTAJE: 'Porcentaje',
  TEXTO: 'Texto',
  BOOLEANO: 'Sí / No',
  LISTA_NUMEROS: 'Lista de números',
};

/** Nombre visible de cada grupo de parámetros (la API devuelve la clave interna). */
const NOMBRE_GRUPO: Record<string, string> = {
  calculo: 'Cálculo',
  alertas: 'Alertas',
  programacion: 'Programación',
  cotizacion: 'Cotización',
  valorizacion: 'Valorización',
  notificaciones: 'Notificaciones',
  vehiculos: 'Vehículos',
  general: 'General',
};

/** Grupo sin nombre conocido: «tipo_de_cambio» → «Tipo de cambio». */
export function nombreGrupo(grupo: string): string {
  const conocido = NOMBRE_GRUPO[grupo.toLowerCase()];
  if (conocido) return conocido;
  const texto = grupo.replace(/[_-]+/g, ' ').trim().toLocaleLowerCase('es-PE');
  return texto ? texto.charAt(0).toLocaleUpperCase('es-PE') + texto.slice(1) : grupo;
}

function valorLegible(parametro: Parametro): string {
  switch (parametro.tipo) {
    case 'BOOLEANO':
      return parametro.valor === 'true' ? 'Sí' : 'No';
    case 'PORCENTAJE':
      return `${parametro.valor} %`;
    default:
      return parametro.valor;
  }
}

// ───────────── Edición de un parámetro ─────────────

const esquemaParametro = z.object({
  valor: z.string(),
  motivo: z.string().trim().max(300, 'Máximo 300 caracteres'),
});
type ValoresParametro = z.infer<typeof esquemaParametro>;

function DialogoParametro({
  parametro,
  onCerrar,
}: {
  parametro: Parametro | null;
  onCerrar: () => void;
}) {
  const queryClient = useQueryClient();
  const form = useForm<ValoresParametro>({
    resolver: zodResolver(esquemaParametro),
    defaultValues: { valor: '', motivo: '' },
  });

  useEffect(() => {
    if (parametro) form.reset({ valor: parametro.valor, motivo: '' });
  }, [parametro, form]);

  async function enviar(valores: ValoresParametro) {
    if (!parametro) return;
    try {
      await api.patch(`/parametros/${parametro.clave}`, {
        valor: valores.valor,
        motivo: valores.motivo || undefined,
      });
      toast.success('Parámetro actualizado');
      await queryClient.invalidateQueries({ queryKey: ['parametros'] });
      onCerrar();
    } catch (error) {
      toast.error(mensajeDeError(error));
    }
  }

  const enviando = form.formState.isSubmitting;

  return (
    <Dialog
      open={parametro !== null}
      onOpenChange={(abierto) => (abierto || enviando ? undefined : onCerrar())}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Editar parámetro</DialogTitle>
          <DialogDescription>
            {parametro?.nombre} · {parametro ? NOMBRE_TIPO[parametro.tipo] : ''}
          </DialogDescription>
        </DialogHeader>
        {parametro ? (
          <Form {...form}>
            <form
              onSubmit={(evento) => void form.handleSubmit(enviar)(evento)}
              noValidate
              className="flex flex-col gap-4"
            >
              {parametro.descripcion ? (
                <p className="text-sm text-muted-foreground">{parametro.descripcion}</p>
              ) : null}
              <FormField
                control={form.control}
                name="valor"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Valor</FormLabel>
                    <FormControl>
                      {parametro.tipo === 'BOOLEANO' ? (
                        <Select
                          value={field.value}
                          onValueChange={field.onChange}
                          disabled={enviando}
                        >
                          <SelectTrigger className="w-full">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="true">Sí</SelectItem>
                            <SelectItem value="false">No</SelectItem>
                          </SelectContent>
                        </Select>
                      ) : (
                        <Input
                          inputMode={
                            parametro.tipo === 'NUMERO' || parametro.tipo === 'PORCENTAJE'
                              ? 'decimal'
                              : 'text'
                          }
                          autoComplete="off"
                          disabled={enviando}
                          {...field}
                        />
                      )}
                    </FormControl>
                    {parametro.tipo === 'LISTA_NUMEROS' ? (
                      <FormDescription>Números enteros separados por coma.</FormDescription>
                    ) : parametro.tipo === 'PORCENTAJE' ? (
                      <FormDescription>Porcentaje de 0 a 100.</FormDescription>
                    ) : null}
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="motivo"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Motivo del cambio</FormLabel>
                    <FormControl>
                      <Textarea rows={2} maxLength={300} disabled={enviando} {...field} />
                    </FormControl>
                    <FormDescription>Opcional. Queda en la bitácora.</FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <DialogFooter className="mt-1">
                <Button type="button" variant="outline" disabled={enviando} onClick={onCerrar}>
                  Cancelar
                </Button>
                <Button type="submit" disabled={enviando}>
                  {enviando ? (
                    <LoaderCircleIcon className="animate-spin" aria-hidden="true" />
                  ) : null}
                  Guardar cambios
                </Button>
              </DialogFooter>
            </form>
          </Form>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function SeccionParametros({ admin }: { admin: boolean }) {
  const consulta = useQuery({
    queryKey: ['parametros'],
    queryFn: () => api.get<GrupoParametros[]>('/parametros'),
  });
  const [editar, setEditar] = useState<Parametro | null>(null);

  if (consulta.isError) {
    return (
      <div role="alert" className="rounded-md bg-error-fondo px-4 py-3 text-sm text-error">
        {mensajeDeError(consulta.error)}
      </div>
    );
  }

  if (consulta.isLoading) {
    return <p className="text-sm text-muted-foreground">Cargando parámetros…</p>;
  }

  const grupos = consulta.data ?? [];
  if (grupos.length === 0) {
    return <p className="text-sm text-muted-foreground">No hay parámetros registrados.</p>;
  }

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {grupos.map((grupo) => (
        <Card key={grupo.grupo}>
          <CardHeader className="border-b pb-4">
            <CardTitle className="text-base">{nombreGrupo(grupo.grupo)}</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="divide-y">
              {grupo.parametros.map((parametro) => (
                <li
                  key={parametro.clave}
                  className="flex items-start justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
                >
                  <div className="min-w-0">
                    <p className="font-medium text-foreground">{parametro.nombre}</p>
                    {parametro.descripcion ? (
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {parametro.descripcion}
                      </p>
                    ) : null}
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="cifras text-sm font-medium tabular-nums">
                      {valorLegible(parametro)}
                    </span>
                    {admin ? (
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Editar ${parametro.nombre}`}
                        onClick={() => setEditar(parametro)}
                      >
                        <PencilIcon aria-hidden="true" />
                      </Button>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ))}
      <DialogoParametro parametro={editar} onCerrar={() => setEditar(null)} />
    </div>
  );
}

// ───────────── Condiciones horarias ─────────────

const esquemaCondicion = z.object({
  codigo: z
    .string()
    .trim()
    .min(1, 'Indica el código')
    .max(30, 'Máximo 30 caracteres')
    .regex(/^[a-z0-9_-]+$/i, 'Solo letras sin tilde, números, guion y guion bajo'),
  nombre: z.string().trim().min(1, 'Indica el nombre').max(80, 'Máximo 80 caracteres'),
  recargoPorcentaje: z
    .string()
    .trim()
    .refine((v) => /^\d{1,3}(\.\d{1,4})?$/.test(v), 'El recargo es un número de 0 a 500'),
});
type ValoresCondicion = z.infer<typeof esquemaCondicion>;

function DialogoCondicion({
  condicion,
  abierto,
  onAbiertoChange,
}: {
  condicion: CondicionHoraria | null;
  abierto: boolean;
  onAbiertoChange: (abierto: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const editando = condicion !== null;
  const form = useForm<ValoresCondicion>({
    resolver: zodResolver(esquemaCondicion),
    defaultValues: { codigo: '', nombre: '', recargoPorcentaje: '' },
  });

  useEffect(() => {
    if (abierto) {
      form.reset({
        codigo: condicion?.codigo ?? '',
        nombre: condicion?.nombre ?? '',
        recargoPorcentaje: condicion?.recargoPorcentaje ?? '',
      });
    }
  }, [abierto, condicion, form]);

  async function enviar(valores: ValoresCondicion) {
    try {
      if (editando) {
        await api.patch(`/condiciones-horarias/${condicion.id}`, {
          nombre: valores.nombre,
          recargoPorcentaje: valores.recargoPorcentaje,
        });
        toast.success('Condición actualizada');
      } else {
        await api.post('/condiciones-horarias', {
          codigo: valores.codigo.toUpperCase(),
          nombre: valores.nombre,
          recargoPorcentaje: valores.recargoPorcentaje,
        });
        toast.success('Condición creada');
      }
      await queryClient.invalidateQueries({ queryKey: ['condiciones-horarias'] });
      onAbiertoChange(false);
    } catch (error) {
      toast.error(mensajeDeError(error));
    }
  }

  const enviando = form.formState.isSubmitting;

  return (
    <Dialog
      open={abierto}
      onOpenChange={(valor) => (enviando ? undefined : onAbiertoChange(valor))}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {editando ? 'Editar condición horaria' : 'Nueva condición horaria'}
          </DialogTitle>
          <DialogDescription>
            El recargo se aplica sobre la mano de obra del servicio.
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form
            onSubmit={(evento) => void form.handleSubmit(enviar)(evento)}
            noValidate
            className="flex flex-col gap-4"
          >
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
                      disabled={enviando || editando}
                      {...field}
                    />
                  </FormControl>
                  {editando ? <FormDescription>El código no se cambia.</FormDescription> : null}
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
              name="recargoPorcentaje"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Recargo (%)</FormLabel>
                  <FormControl>
                    <Input inputMode="decimal" autoComplete="off" disabled={enviando} {...field} />
                  </FormControl>
                  <FormDescription>Porcentaje de 0 a 500.</FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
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
                {editando ? 'Guardar cambios' : 'Crear condición'}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

function SeccionCondiciones({ admin }: { admin: boolean }) {
  const queryClient = useQueryClient();
  const consulta = useQuery({
    queryKey: ['condiciones-horarias'],
    queryFn: () => api.get<CondicionHoraria[]>('/condiciones-horarias'),
  });

  const [dialogo, setDialogo] = useState<{ abierto: boolean; condicion: CondicionHoraria | null }>({
    abierto: false,
    condicion: null,
  });
  const [cambioEstado, setCambioEstado] = useState<{
    condicion: CondicionHoraria;
    activar: boolean;
  } | null>(null);

  const mutacionEstado = useMutation({
    mutationFn: (datos: { condicion: CondicionHoraria; activar: boolean; motivo: string }) =>
      api.post(
        `/condiciones-horarias/${datos.condicion.id}/${datos.activar ? 'activar' : 'inactivar'}`,
        { motivo: datos.motivo },
      ),
    onSuccess: async (_resultado, variables) => {
      toast.success(variables.activar ? 'Condición activada' : 'Condición inactivada');
      await queryClient.invalidateQueries({ queryKey: ['condiciones-horarias'] });
      setCambioEstado(null);
    },
    onError: (error) => toast.error(mensajeDeError(error)),
  });

  const columnas = useMemo<ColumnaTabla<CondicionHoraria>[]>(() => {
    const col = crearColumnas<CondicionHoraria>();
    const base: ColumnaTabla<CondicionHoraria>[] = [
      col.accessor('codigo', {
        header: 'Código',
        cell: (ctx) => <span className="cifras font-medium">{ctx.row.original.codigo}</span>,
        meta: { className: 'w-40' },
      }),
      col.accessor('nombre', { header: 'Nombre' }),
      col.accessor('recargoPorcentaje', {
        header: 'Recargo',
        cell: (ctx) => `${ctx.row.original.recargoPorcentaje} %`,
        meta: { alineacion: 'derecha', className: 'w-28' },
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
          const condicion = ctx.row.original;
          return (
            <div className="flex justify-end gap-1">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setDialogo({ abierto: true, condicion })}
              >
                Editar
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className={condicion.activo ? 'text-destructive hover:text-destructive' : undefined}
                onClick={() => setCambioEstado({ condicion, activar: !condicion.activo })}
              >
                {condicion.activo ? 'Inactivar' : 'Activar'}
              </Button>
            </div>
          );
        },
      }),
    ];
  }, [admin]);

  return (
    <div className="flex flex-col gap-4">
      {admin ? (
        <div className="flex justify-end">
          <Button onClick={() => setDialogo({ abierto: true, condicion: null })}>
            <PlusIcon aria-hidden="true" />
            Nueva condición
          </Button>
        </div>
      ) : null}

      {consulta.isError ? (
        <div role="alert" className="rounded-md bg-error-fondo px-4 py-3 text-sm text-error">
          {mensajeDeError(consulta.error)}
        </div>
      ) : (
        <DataTable
          titulo="Condiciones horarias"
          columnas={columnas}
          datos={consulta.data ?? []}
          cargando={consulta.isLoading}
          textoBusqueda="Buscar condición"
          obtenerIdFila={(fila) => String(fila.id)}
          vacio={{ titulo: 'No hay condiciones horarias registradas' }}
        />
      )}

      <DialogoCondicion
        condicion={dialogo.condicion}
        abierto={dialogo.abierto}
        onAbiertoChange={(abierto) => setDialogo((actual) => ({ ...actual, abierto }))}
      />

      <MotivoDialog
        abierto={cambioEstado !== null}
        onAbiertoChange={(abierto) => (abierto ? undefined : setCambioEstado(null))}
        titulo={cambioEstado?.activar ? 'Activar condición' : 'Inactivar condición'}
        descripcion={
          cambioEstado?.activar
            ? 'La condición volverá a ofrecerse al registrar servicios.'
            : 'La condición dejará de ofrecerse. No se borra: queda en la bitácora.'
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

export function PaginaParametros() {
  const { usuario } = useAuth();
  const admin = puedeAdministrar(usuario?.rol);

  return (
    <>
      <PageHeader
        titulo="Parámetros"
        descripcion="Valores que ajustan los cálculos, las alertas y los recargos del sistema."
      />
      <Tabs defaultValue="parametros">
        <TabsList>
          <TabsTrigger value="parametros">Parámetros</TabsTrigger>
          <TabsTrigger value="condiciones">Condiciones horarias</TabsTrigger>
        </TabsList>
        <TabsContent value="parametros" className="mt-4">
          <SeccionParametros admin={admin} />
        </TabsContent>
        <TabsContent value="condiciones" className="mt-4">
          <SeccionCondiciones admin={admin} />
        </TabsContent>
      </Tabs>
    </>
  );
}
