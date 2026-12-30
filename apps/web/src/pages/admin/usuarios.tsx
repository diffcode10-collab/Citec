import type { ModuloRestringido } from '@citec/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { HistoryIcon, KeyRoundIcon, LoaderCircleIcon, PlusIcon } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { ActivoBadge } from '@/components/activo-badge';
import { BuscadorOpciones } from '@/components/buscador-opciones';
import { crearColumnas, DataTable, type ColumnaTabla } from '@/components/data-table';
import { MotivoDialog } from '@/components/motivo-dialog';
import { PageHeader } from '@/components/page-header';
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
import { api, mensajeDeError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useBases, type Base } from '@/lib/datos';
import { CLAVE_MIS_MODULOS } from '@/lib/modulos';
import { DialogoAccesos } from './accesos-usuario';
import { usePersonalActivo } from '@/lib/registro-diario';
import { NOMBRE_ROL, ROLES, ROLES_OFICINA, type Rol } from '@/lib/sesion';
import { cn } from '@/lib/utils';

interface UsuarioAdmin {
  id: number;
  usuario: string;
  nombre: string;
  correo: string | null;
  rol: Rol;
  activo: boolean;
  debeCambiarClave: boolean;
  bloqueadoHasta: string | null;
  ultimoAcceso: string | null;
  creadoEn: string;
  /** REQ-101: ficha de personal del usuario de campo. */
  persona?: { id: number; nombres: string; apellidos: string } | null;
  bases: Base[];
}

interface ValoresUsuario {
  usuario: string;
  nombre: string;
  correo: string;
  rol: Rol;
  clave: string;
  baseIds: number[];
  /** Id de la persona (texto del buscador); solo para el rol CAMPO. */
  personaId: string;
}

function esquemaUsuario(modo: 'crear' | 'editar') {
  return z
    .object({
      usuario:
        modo === 'crear'
          ? z
              .string()
              .trim()
              .min(3, 'Mínimo 3 caracteres')
              .max(60, 'Máximo 60 caracteres')
              .regex(/^[a-z0-9._-]+$/i, 'Solo letras, números, punto, guion y guion bajo')
          : z.string(),
      nombre: z.string().trim().min(3, 'Indica el nombre').max(120, 'Máximo 120 caracteres'),
      correo: z
        .string()
        .trim()
        .max(160, 'Máximo 160 caracteres')
        .refine((v) => v === '' || z.email().safeParse(v).success, 'Correo no válido'),
      rol: z.enum(ROLES),
      clave:
        modo === 'crear'
          ? z.string().min(10, 'La contraseña debe tener al menos 10 caracteres').max(200)
          : z.string(),
      baseIds: z.array(z.number().int().positive()),
      personaId: z.string(),
    })
    .refine((v) => v.rol !== 'CAMPO' || v.personaId !== '', {
      path: ['personaId'],
      message: 'Elige a la persona que usará la app de campo',
    });
}

function SelectorBases({
  bases,
  valor,
  onChange,
  deshabilitado,
}: {
  bases: Base[];
  valor: number[];
  onChange: (ids: number[]) => void;
  deshabilitado?: boolean;
}) {
  if (bases.length === 0) {
    return <p className="text-sm text-muted-foreground">No hay bases disponibles.</p>;
  }
  return (
    <div className="flex flex-wrap gap-2">
      {bases.map((base) => {
        const activa = valor.includes(base.id);
        return (
          <Button
            key={base.id}
            type="button"
            size="sm"
            variant={activa ? 'default' : 'outline'}
            aria-pressed={activa}
            disabled={deshabilitado}
            onClick={() =>
              onChange(activa ? valor.filter((id) => id !== base.id) : [...valor, base.id])
            }
          >
            {base.nombre}
          </Button>
        );
      })}
    </div>
  );
}

function DialogoUsuario({
  usuario,
  abierto,
  onAbiertoChange,
}: {
  usuario: UsuarioAdmin | null;
  abierto: boolean;
  onAbiertoChange: (abierto: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const bases = useBases();
  const editando = usuario !== null;
  const modo = editando ? 'editar' : 'crear';

  const form = useForm<ValoresUsuario>({
    resolver: zodResolver(esquemaUsuario(modo)),
    defaultValues: {
      usuario: '',
      nombre: '',
      correo: '',
      rol: 'ANALISTA',
      clave: '',
      baseIds: [],
      personaId: '',
    },
  });
  const deCampo = form.watch('rol') === 'CAMPO';
  const personal = usePersonalActivo(abierto && deCampo);
  const opcionesPersonal = useMemo(
    () =>
      (personal.data ?? []).map((p) => ({
        valor: String(p.id),
        etiqueta: `${p.nombres} ${p.apellidos}${p.base ? ` · ${p.base.codigo}` : ''}`,
      })),
    [personal.data],
  );

  useEffect(() => {
    if (abierto) {
      form.reset({
        usuario: usuario?.usuario ?? '',
        nombre: usuario?.nombre ?? '',
        correo: usuario?.correo ?? '',
        rol: usuario?.rol ?? 'ANALISTA',
        clave: '',
        baseIds: usuario?.bases.map((b) => b.id) ?? [],
        personaId: usuario?.persona ? String(usuario.persona.id) : '',
      });
    }
  }, [abierto, usuario, form]);

  async function enviar(valores: ValoresUsuario) {
    const personaId = valores.rol === 'CAMPO' ? Number(valores.personaId) : null;
    try {
      if (editando) {
        await api.patch(`/usuarios/${usuario.id}`, {
          nombre: valores.nombre,
          correo: valores.correo || null,
          rol: valores.rol,
          baseIds: valores.baseIds,
          personaId,
        });
        toast.success('Usuario actualizado');
      } else {
        await api.post('/usuarios', {
          usuario: valores.usuario.toLowerCase(),
          nombre: valores.nombre,
          correo: valores.correo || null,
          rol: valores.rol,
          clave: valores.clave,
          baseIds: valores.baseIds,
          personaId,
        });
        toast.success('Usuario creado. Deberá cambiar su contraseña al ingresar.');
      }
      await queryClient.invalidateQueries({ queryKey: ['usuarios'] });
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
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{editando ? 'Editar usuario' : 'Nuevo usuario'}</DialogTitle>
          <DialogDescription>
            {editando
              ? 'El nombre de acceso no se cambia. Usa «Restablecer contraseña» para una clave nueva.'
              : 'El usuario deberá cambiar su contraseña la primera vez que ingrese.'}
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
                name="usuario"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Usuario</FormLabel>
                    <FormControl>
                      <Input
                        autoComplete="off"
                        autoCapitalize="none"
                        disabled={enviando || editando}
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="nombre"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Nombre completo</FormLabel>
                    <FormControl>
                      <Input autoComplete="off" disabled={enviando} {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="correo"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Correo</FormLabel>
                    <FormControl>
                      <Input type="email" autoComplete="off" disabled={enviando} {...field} />
                    </FormControl>
                    <FormDescription>
                      Aquí recibe su contraseña temporal si la olvida.
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="rol"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Rol</FormLabel>
                    <Select value={field.value} onValueChange={field.onChange} disabled={enviando}>
                      <FormControl>
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {ROLES.map((rol) => (
                          <SelectItem key={rol} value={rol}>
                            {NOMBRE_ROL[rol]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>

            {editando ? null : (
              <FormField
                control={form.control}
                name="clave"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Contraseña temporal</FormLabel>
                    <FormControl>
                      <Input type="text" autoComplete="off" disabled={enviando} {...field} />
                    </FormControl>
                    <FormDescription>Al menos 10 caracteres.</FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
            )}

            {deCampo ? (
              <FormField
                control={form.control}
                name="personaId"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Persona del maestro de personal</FormLabel>
                    <FormControl>
                      <BuscadorOpciones
                        opciones={opcionesPersonal}
                        valor={field.value || null}
                        onCambiar={(valor) => field.onChange(valor ?? '')}
                        onBlur={field.onBlur}
                        disabled={enviando}
                        placeholder="Escribe un nombre"
                      />
                    </FormControl>
                    <FormDescription>
                      Este usuario solo entra por la app de campo y ve los servicios donde esa
                      persona es líder de cuadrilla.
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
            ) : (
              <Controller
                control={form.control}
                name="baseIds"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Bases asignadas</FormLabel>
                    <SelectorBases
                      bases={bases.data ?? []}
                      valor={field.value}
                      onChange={field.onChange}
                      deshabilitado={enviando}
                    />
                    <FormDescription>
                      Gerencia, Coordinación y Administración ven las tres bases igualmente.
                    </FormDescription>
                  </FormItem>
                )}
              />
            )}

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
                {editando ? 'Guardar cambios' : 'Crear usuario'}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

const esquemaClave = z.object({
  clave: z.string().min(10, 'La contraseña debe tener al menos 10 caracteres').max(200),
});
type ValoresClave = z.infer<typeof esquemaClave>;

function DialogoClave({
  usuario,
  onCerrar,
}: {
  usuario: UsuarioAdmin | null;
  onCerrar: () => void;
}) {
  const form = useForm<ValoresClave>({
    resolver: zodResolver(esquemaClave),
    defaultValues: { clave: '' },
  });

  useEffect(() => {
    if (usuario) form.reset({ clave: '' });
  }, [usuario, form]);

  async function enviar(valores: ValoresClave) {
    if (!usuario) return;
    try {
      await api.post(`/usuarios/${usuario.id}/restablecer-clave`, { clave: valores.clave });
      toast.success('Contraseña restablecida. El usuario deberá cambiarla al ingresar.');
      onCerrar();
    } catch (error) {
      toast.error(mensajeDeError(error));
    }
  }

  const enviando = form.formState.isSubmitting;

  return (
    <Dialog
      open={usuario !== null}
      onOpenChange={(abierto) => (abierto || enviando ? undefined : onCerrar())}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Restablecer contraseña</DialogTitle>
          <DialogDescription>
            {usuario ? `${usuario.nombre} (${usuario.usuario})` : ''}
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
              name="clave"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Nueva contraseña temporal</FormLabel>
                  <FormControl>
                    <Input type="text" autoComplete="off" disabled={enviando} {...field} />
                  </FormControl>
                  <FormDescription>Al menos 10 caracteres.</FormDescription>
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
                Restablecer
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

interface PermisosModulos {
  rolFijo: Rol;
  modulos: { codigo: ModuloRestringido; nombre: string; descripcion: string; roles: Rol[] }[];
}

/**
 * Permisos de los módulos de acceso restringido (REQ-096): un check por rol y módulo. Solo
 * Gerencia los cambia; Coordinación los ve. Gerencia siempre conserva el acceso.
 */
export function SeccionPermisosModulos() {
  const { usuario } = useAuth();
  const queryClient = useQueryClient();
  const editable = usuario?.rol === 'GERENCIA';

  const consulta = useQuery({
    queryKey: ['permisos-modulos', 'matriz'],
    queryFn: () => api.get<PermisosModulos>('/permisos-modulos'),
  });

  const mutacion = useMutation({
    mutationFn: (cambio: { rol: Rol; modulo: ModuloRestringido; permitido: boolean }) =>
      api.put<PermisosModulos>('/permisos-modulos', cambio),
    onSuccess: async (datos, cambio) => {
      queryClient.setQueryData(['permisos-modulos', 'matriz'], datos);
      await queryClient.invalidateQueries({ queryKey: CLAVE_MIS_MODULOS });
      const modulo = datos.modulos.find((m) => m.codigo === cambio.modulo)?.nombre ?? '';
      toast.success(
        cambio.permitido
          ? `${NOMBRE_ROL[cambio.rol]} ahora entra a ${modulo}`
          : `${NOMBRE_ROL[cambio.rol]} ya no entra a ${modulo}`,
      );
    },
    onError: (error) => toast.error(mensajeDeError(error)),
  });

  return (
    <section aria-labelledby="titulo-permisos" className="mt-8">
      <h2 id="titulo-permisos" className="text-base font-semibold">
        Permisos de módulos
      </h2>
      <p className="mt-1 max-w-prose text-sm text-muted-foreground">
        Marca qué roles entran a cada módulo de acceso restringido. Aplica a todos los usuarios del
        rol. {editable ? 'El cambio rige de inmediato.' : 'Solo Gerencia puede cambiarlos.'}
      </p>

      {consulta.isError ? (
        <div role="alert" className="mt-3 rounded-md bg-error-fondo px-4 py-3 text-sm text-error">
          {mensajeDeError(consulta.error)}
        </div>
      ) : (
        <div className="mt-3 overflow-x-auto rounded-md border">
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr className="border-b bg-muted/50 text-left">
                <th scope="col" className="px-3 py-2 font-medium">
                  Módulo
                </th>
                {ROLES_OFICINA.map((rol) => (
                  <th key={rol} scope="col" className="px-2 py-2 text-center font-medium">
                    {NOMBRE_ROL[rol]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {consulta.isLoading ? (
                <tr>
                  <td
                    colSpan={ROLES_OFICINA.length + 1}
                    className="px-3 py-4 text-muted-foreground"
                  >
                    Cargando permisos…
                  </td>
                </tr>
              ) : (
                consulta.data?.modulos.map((modulo) => (
                  <tr key={modulo.codigo} className="border-b last:border-b-0">
                    <th scope="row" className="px-3 py-2 text-left font-normal">
                      <span className="font-medium">{modulo.nombre}</span>
                      <span className="block text-xs text-muted-foreground">
                        {modulo.descripcion}
                      </span>
                    </th>
                    {ROLES_OFICINA.map((rol) => {
                      const fijo = rol === consulta.data.rolFijo;
                      return (
                        <td key={rol} className="px-2 py-2 text-center">
                          <input
                            type="checkbox"
                            className="size-4 accent-primary disabled:cursor-not-allowed"
                            aria-label={`${NOMBRE_ROL[rol]} entra a ${modulo.nombre}`}
                            title={fijo ? 'Gerencia siempre tiene acceso' : undefined}
                            checked={modulo.roles.includes(rol)}
                            disabled={!editable || fijo || mutacion.isPending}
                            onChange={(evento) =>
                              mutacion.mutate({
                                rol,
                                modulo: modulo.codigo,
                                permitido: evento.target.checked,
                              })
                            }
                          />
                        </td>
                      );
                    })}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export function PaginaUsuarios() {
  const { usuario: actual } = useAuth();
  const queryClient = useQueryClient();

  const [dialogo, setDialogo] = useState<{ abierto: boolean; usuario: UsuarioAdmin | null }>({
    abierto: false,
    usuario: null,
  });
  const [accesos, setAccesos] = useState<UsuarioAdmin | null>(null);
  const [clave, setClave] = useState<UsuarioAdmin | null>(null);
  const [cambioEstado, setCambioEstado] = useState<{
    usuario: UsuarioAdmin;
    activar: boolean;
  } | null>(null);

  const consulta = useQuery({
    queryKey: ['usuarios'],
    queryFn: () => api.get<UsuarioAdmin[]>('/usuarios'),
  });

  const mutacionEstado = useMutation({
    mutationFn: (datos: { usuario: UsuarioAdmin; activar: boolean; motivo: string }) =>
      api.post(`/usuarios/${datos.usuario.id}/${datos.activar ? 'activar' : 'inactivar'}`, {
        motivo: datos.motivo,
      }),
    onSuccess: async (_resultado, variables) => {
      toast.success(variables.activar ? 'Usuario activado' : 'Usuario inactivado');
      await queryClient.invalidateQueries({ queryKey: ['usuarios'] });
      setCambioEstado(null);
    },
    onError: (error) => toast.error(mensajeDeError(error)),
  });

  const columnas = useMemo<ColumnaTabla<UsuarioAdmin>[]>(() => {
    const col = crearColumnas<UsuarioAdmin>();
    return [
      col.accessor('usuario', {
        header: 'Usuario',
        cell: (ctx) => <span className="font-medium">{ctx.row.original.usuario}</span>,
        meta: { className: 'w-40' },
      }),
      col.accessor('nombre', { header: 'Nombre' }),
      col.accessor('rol', {
        header: 'Rol',
        cell: (ctx) => {
          const { rol, persona } = ctx.row.original;
          return persona
            ? `${NOMBRE_ROL[rol]} · ${persona.nombres} ${persona.apellidos}`
            : NOMBRE_ROL[rol];
        },
        meta: { className: 'w-36' },
      }),
      col.display({
        id: 'bases',
        header: 'Bases',
        cell: (ctx) => {
          const bases = ctx.row.original.bases;
          if (bases.length === 0) return <span className="text-muted-foreground">—</span>;
          return (
            <div className="flex flex-wrap gap-1">
              {bases.map((base) => (
                <Badge key={base.id} variant="outline">
                  {base.codigo}
                </Badge>
              ))}
            </div>
          );
        },
      }),
      col.accessor('activo', {
        header: 'Estado',
        cell: (ctx) => <ActivoBadge activo={ctx.row.original.activo} />,
        meta: { className: 'w-28' },
      }),
      col.display({
        id: 'acciones',
        header: '',
        meta: { alineacion: 'derecha', className: 'w-64' },
        cell: (ctx) => {
          const fila = ctx.row.original;
          const esYoMismo = String(fila.id) === actual?.id;
          return (
            <div className="flex justify-end gap-1">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setDialogo({ abierto: true, usuario: fila })}
              >
                Editar
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Ver accesos de ${fila.nombre}`}
                title="Accesos"
                onClick={() => setAccesos(fila)}
              >
                <HistoryIcon aria-hidden="true" />
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Restablecer contraseña de ${fila.nombre}`}
                onClick={() => setClave(fila)}
              >
                <KeyRoundIcon aria-hidden="true" />
              </Button>
              <Button
                variant="ghost"
                size="sm"
                disabled={fila.activo && esYoMismo}
                className={cn(fila.activo && 'text-destructive hover:text-destructive')}
                onClick={() => setCambioEstado({ usuario: fila, activar: !fila.activo })}
              >
                {fila.activo ? 'Inactivar' : 'Activar'}
              </Button>
            </div>
          );
        },
      }),
    ];
  }, [actual?.id]);

  return (
    <>
      <PageHeader
        titulo="Usuarios"
        descripcion="Acceso al sistema: altas, roles, bases y restablecimiento de contraseñas."
        acciones={
          <Button onClick={() => setDialogo({ abierto: true, usuario: null })}>
            <PlusIcon aria-hidden="true" />
            Nuevo usuario
          </Button>
        }
      />

      {consulta.isError ? (
        <div role="alert" className="rounded-md bg-error-fondo px-4 py-3 text-sm text-error">
          {mensajeDeError(consulta.error)}
        </div>
      ) : (
        <DataTable
          titulo="Usuarios"
          columnas={columnas}
          datos={consulta.data ?? []}
          cargando={consulta.isLoading}
          textoBusqueda="Buscar por usuario o nombre"
          obtenerIdFila={(fila) => String(fila.id)}
          vacio={{ titulo: 'No hay usuarios registrados' }}
        />
      )}

      <SeccionPermisosModulos />

      <DialogoUsuario
        usuario={dialogo.usuario}
        abierto={dialogo.abierto}
        onAbiertoChange={(abierto) =>
          setDialogo((actualDialogo) => ({ ...actualDialogo, abierto }))
        }
      />

      <DialogoAccesos usuario={accesos} onCerrar={() => setAccesos(null)} />

      <DialogoClave usuario={clave} onCerrar={() => setClave(null)} />

      <MotivoDialog
        abierto={cambioEstado !== null}
        onAbiertoChange={(abierto) => (abierto ? undefined : setCambioEstado(null))}
        titulo={cambioEstado?.activar ? 'Activar usuario' : 'Inactivar usuario'}
        descripcion={
          cambioEstado?.activar
            ? 'El usuario podrá volver a ingresar al sistema.'
            : 'El usuario no podrá ingresar y se cerrarán sus sesiones. No se borra: queda en la bitácora.'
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
