import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LoaderCircleIcon, PlusIcon } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { ActivoBadge } from '@/components/activo-badge';
import { crearColumnas, DataTable, type ColumnaTabla } from '@/components/data-table';
import { MotivoDialog } from '@/components/motivo-dialog';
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
import { api, mensajeDeError } from '@/lib/api';
import { formatearTarifa } from '@/lib/formato';

/**
 * Perfiles de mano de obra (`/perfiles-mano-obra`): técnico, ayudante, ingeniero de seguridad…
 * Su costo se propone al agregar una línea de mano de obra y queda congelado en la línea, así
 * que cambiarlo aquí no altera lo ya valorizado.
 */

type Moneda = 'USD' | 'PEN';
type TipoManoObra = 'DIRECTA' | 'INDIRECTA';

export interface PerfilManoObra {
  id: number;
  codigo: string;
  nombre: string;
  tipo: TipoManoObra;
  unidad: string;
  costo: string;
  moneda: Moneda;
  activo: boolean;
}

const ETIQUETA_TIPO: Record<TipoManoObra, string> = {
  DIRECTA: 'Directa',
  INDIRECTA: 'Indirecta',
};

type Estado = 'todos' | 'activos' | 'inactivos';
const PARAM_ACTIVO: Record<Estado, boolean | undefined> = {
  todos: undefined,
  activos: true,
  inactivos: false,
};

const esquemaPerfil = z.object({
  codigo: z.string().trim().min(1, 'Indica el código').max(30, 'Máximo 30 caracteres'),
  nombre: z.string().trim().min(2, 'Indica el nombre').max(120, 'Máximo 120 caracteres'),
  tipo: z.enum(['DIRECTA', 'INDIRECTA']),
  unidad: z.string().trim().min(1, 'Indica la unidad').max(20, 'Máximo 20 caracteres'),
  costo: z
    .string()
    .trim()
    .regex(/^\d{1,10}(\.\d{1,4})?$/, 'El costo es un número no negativo con hasta 4 decimales'),
  moneda: z.enum(['PEN', 'USD']),
});
type ValoresPerfil = z.infer<typeof esquemaPerfil>;

function DialogoPerfil({
  perfil,
  abierto,
  onAbiertoChange,
}: {
  perfil: PerfilManoObra | null;
  abierto: boolean;
  onAbiertoChange: (abierto: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const editando = perfil !== null;
  const form = useForm<ValoresPerfil>({
    resolver: zodResolver(esquemaPerfil),
    defaultValues: {
      codigo: '',
      nombre: '',
      tipo: 'DIRECTA',
      unidad: 'H-H',
      costo: '',
      moneda: 'PEN',
    },
  });

  useEffect(() => {
    if (abierto) {
      form.reset({
        codigo: perfil?.codigo ?? '',
        nombre: perfil?.nombre ?? '',
        tipo: perfil?.tipo ?? 'DIRECTA',
        unidad: perfil?.unidad ?? 'H-H',
        costo: perfil?.costo ?? '',
        moneda: perfil?.moneda ?? 'PEN',
      });
    }
  }, [abierto, perfil, form]);

  async function enviar(v: ValoresPerfil) {
    const cuerpo = { ...v, codigo: v.codigo.toUpperCase() };
    try {
      if (editando) {
        await api.patch(`/perfiles-mano-obra/${perfil.id}`, cuerpo);
        toast.success('Perfil actualizado');
      } else {
        await api.post('/perfiles-mano-obra', cuerpo);
        toast.success('Perfil creado');
      }
      await queryClient.invalidateQueries({ queryKey: ['perfiles-mano-obra'] });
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
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {editando ? 'Editar perfil de mano de obra' : 'Nuevo perfil de mano de obra'}
          </DialogTitle>
          <DialogDescription>
            El costo se propone al agregar mano de obra en la prevalorización. Cambiarlo no altera
            las líneas ya registradas.
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form
            onSubmit={(evento) => void form.handleSubmit(enviar)(evento)}
            noValidate
            className="flex flex-col gap-4"
          >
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
                        maxLength={30}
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
                name="tipo"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Tipo</FormLabel>
                    <Select value={field.value} onValueChange={field.onChange} disabled={enviando}>
                      <FormControl>
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="DIRECTA">Directa</SelectItem>
                        <SelectItem value="INDIRECTA">Indirecta</SelectItem>
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>
            <FormField
              control={form.control}
              name="nombre"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Nombre</FormLabel>
                  <FormControl>
                    <Input
                      autoComplete="off"
                      placeholder="Técnico, ayudante, ingeniero de seguridad…"
                      maxLength={120}
                      disabled={enviando}
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <div className="grid gap-4 sm:grid-cols-3">
              <FormField
                control={form.control}
                name="unidad"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Unidad</FormLabel>
                    <FormControl>
                      <Input
                        autoComplete="off"
                        placeholder="H-H, DÍA…"
                        maxLength={20}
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
                name="costo"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Costo unitario</FormLabel>
                    <FormControl>
                      <Input
                        inputMode="decimal"
                        autoComplete="off"
                        placeholder="0.00"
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
                name="moneda"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Moneda</FormLabel>
                    <Select value={field.value} onValueChange={field.onChange} disabled={enviando}>
                      <FormControl>
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="PEN">PEN</SelectItem>
                        <SelectItem value="USD">USD</SelectItem>
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>
            <p className="-mt-2 text-xs text-muted-foreground">Costo por unidad, sin IGV.</p>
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
                {editando ? 'Guardar cambios' : 'Crear perfil'}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

export function SeccionPerfiles({ admin }: { admin: boolean }) {
  const queryClient = useQueryClient();
  const [estado, setEstado] = useState<Estado>('activos');
  const [dialogo, setDialogo] = useState<{ abierto: boolean; perfil: PerfilManoObra | null }>({
    abierto: false,
    perfil: null,
  });
  const [cambioEstado, setCambioEstado] = useState<{
    perfil: PerfilManoObra;
    activar: boolean;
  } | null>(null);

  const consulta = useQuery({
    queryKey: ['perfiles-mano-obra', { estado }],
    queryFn: () =>
      api.get<PerfilManoObra[]>('/perfiles-mano-obra', {
        query: { activo: PARAM_ACTIVO[estado] },
      }),
  });

  const mutacionEstado = useMutation({
    mutationFn: (datos: { perfil: PerfilManoObra; activar: boolean; motivo: string }) =>
      api.post(
        `/perfiles-mano-obra/${datos.perfil.id}/${datos.activar ? 'activar' : 'inactivar'}`,
        { motivo: datos.motivo },
      ),
    onSuccess: async (_resultado, variables) => {
      toast.success(variables.activar ? 'Perfil activado' : 'Perfil inactivado');
      await queryClient.invalidateQueries({ queryKey: ['perfiles-mano-obra'] });
      setCambioEstado(null);
    },
    onError: (error) => toast.error(mensajeDeError(error)),
  });

  const columnas = useMemo<ColumnaTabla<PerfilManoObra>[]>(() => {
    const col = crearColumnas<PerfilManoObra>();
    const base: ColumnaTabla<PerfilManoObra>[] = [
      col.accessor('codigo', {
        header: 'Código',
        cell: (ctx) => <span className="cifras font-medium">{ctx.row.original.codigo}</span>,
        meta: { className: 'w-36' },
      }),
      col.accessor('nombre', { header: 'Nombre' }),
      col.accessor('tipo', {
        header: 'Tipo',
        cell: (ctx) => (
          <Badge variant={ctx.row.original.tipo === 'DIRECTA' ? 'outline' : 'secondary'}>
            {ETIQUETA_TIPO[ctx.row.original.tipo]}
          </Badge>
        ),
        meta: { className: 'w-28' },
      }),
      col.accessor('unidad', { header: 'Unidad', meta: { className: 'w-24' } }),
      col.display({
        id: 'costo',
        header: 'Costo unitario',
        meta: { alineacion: 'derecha', className: 'w-36' },
        cell: (ctx) => (
          <span className="cifras whitespace-nowrap">
            {formatearTarifa(ctx.row.original.costo, ctx.row.original.moneda)}
          </span>
        ),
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
          const perfil = ctx.row.original;
          return (
            <div className="flex justify-end gap-1">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setDialogo({ abierto: true, perfil })}
              >
                Editar
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className={perfil.activo ? 'text-destructive hover:text-destructive' : undefined}
                onClick={() => setCambioEstado({ perfil, activar: !perfil.activo })}
              >
                {perfil.activo ? 'Inactivar' : 'Activar'}
              </Button>
            </div>
          );
        },
      }),
    ];
  }, [admin]);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-[70ch] text-sm text-muted-foreground">
          Perfiles para la mano de obra (B.1) de la prevalorización. El costo se congela en cada
          línea al agregarla.
        </p>
        {admin ? (
          <Button variant="principal" onClick={() => setDialogo({ abierto: true, perfil: null })}>
            <PlusIcon aria-hidden="true" />
            Nuevo perfil
          </Button>
        ) : null}
      </div>

      {consulta.isError ? (
        <div role="alert" className="rounded-md bg-error-fondo px-4 py-3 text-sm text-error">
          {mensajeDeError(consulta.error)}
        </div>
      ) : (
        <DataTable
          titulo="Perfiles de mano de obra"
          columnas={columnas}
          datos={consulta.data ?? []}
          cargando={consulta.isLoading}
          textoBusqueda="Buscar por código o nombre"
          obtenerIdFila={(fila) => String(fila.id)}
          barra={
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
          }
          vacio={{
            titulo: 'No hay perfiles de mano de obra',
            descripcion: admin
              ? 'Usa «Nuevo perfil» para registrar el primero.'
              : 'Pide a Coordinación o Gerencia que registre los perfiles.',
          }}
        />
      )}

      <DialogoPerfil
        perfil={dialogo.perfil}
        abierto={dialogo.abierto}
        onAbiertoChange={(abierto) => setDialogo((actual) => ({ ...actual, abierto }))}
      />

      <MotivoDialog
        abierto={cambioEstado !== null}
        onAbiertoChange={(abierto) => (abierto ? undefined : setCambioEstado(null))}
        titulo={cambioEstado?.activar ? 'Activar perfil' : 'Inactivar perfil'}
        descripcion={
          cambioEstado?.activar
            ? 'El perfil volverá a ofrecerse en la mano de obra de la prevalorización.'
            : 'El perfil dejará de ofrecerse. No se borra: queda en la bitácora.'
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
