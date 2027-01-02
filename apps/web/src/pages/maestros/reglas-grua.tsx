import { textoRangoCapacidad } from '@citec/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LoaderCircleIcon, PlusIcon } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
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
import { Skeleton } from '@/components/ui/skeleton';
import { api, mensajeDeError } from '@/lib/api';
import { useActividades, useCatalogoItems } from '@/lib/datos';
import { cn } from '@/lib/utils';

/** Regla de grúa (REQ-118): qué servicios la necesitan según actividad, tipo y capacidad. */
interface ReglaGrua {
  id: number;
  actividadId: number | null;
  tipoTanqueId: number | null;
  /** Decimales como texto. */
  capacidadMinGal: string | null;
  capacidadMaxGal: string | null;
  activo: boolean;
  actividad: { id: number; codigo: string; nombre: string } | null;
  tipoTanque: { id: number; codigo: string; nombre: string } | null;
}

const CLAVE = ['reglas-grua'] as const;
const CUALQUIERA = 'cualquiera';
const CAPACIDAD = /^\d{1,8}(\.\d{1,2})?$/;

const capacidad = z
  .string()
  .trim()
  .refine((v) => v === '' || CAPACIDAD.test(v), 'Número con hasta 2 decimales');
const esquema = z
  .object({
    actividadId: z.string(),
    tipoTanqueId: z.string(),
    capacidadMinGal: capacidad,
    capacidadMaxGal: capacidad,
  })
  .refine(
    (v) =>
      v.actividadId !== CUALQUIERA ||
      v.tipoTanqueId !== CUALQUIERA ||
      v.capacidadMinGal !== '' ||
      v.capacidadMaxGal !== '',
    { path: ['actividadId'], message: 'Indica la actividad, el tipo de tanque o la capacidad' },
  )
  .refine(
    (v) =>
      v.capacidadMinGal === '' ||
      v.capacidadMaxGal === '' ||
      Number(v.capacidadMinGal) <= Number(v.capacidadMaxGal),
    { path: ['capacidadMaxGal'], message: 'No puede ser menor que la mínima' },
  );
type Valores = z.infer<typeof esquema>;

function DialogoRegla({ regla, onCerrar }: { regla: ReglaGrua | null; onCerrar: () => void }) {
  const queryClient = useQueryClient();
  const actividades = useActividades();
  const tipos = useCatalogoItems('TIPO_TANQUE');
  const form = useForm<Valores>({
    resolver: zodResolver(esquema),
    defaultValues: {
      actividadId: regla?.actividadId ? String(regla.actividadId) : CUALQUIERA,
      tipoTanqueId: regla?.tipoTanqueId ? String(regla.tipoTanqueId) : CUALQUIERA,
      capacidadMinGal: regla?.capacidadMinGal ?? '',
      capacidadMaxGal: regla?.capacidadMaxGal ?? '',
    },
  });
  const enviando = form.formState.isSubmitting;

  async function enviar(valores: Valores) {
    const cuerpo = {
      actividadId: valores.actividadId === CUALQUIERA ? null : Number(valores.actividadId),
      tipoTanqueId: valores.tipoTanqueId === CUALQUIERA ? null : Number(valores.tipoTanqueId),
      capacidadMinGal: valores.capacidadMinGal || null,
      capacidadMaxGal: valores.capacidadMaxGal || null,
    };
    try {
      if (regla) await api.patch(`/reglas-grua/${regla.id}`, cuerpo);
      else await api.post('/reglas-grua', cuerpo);
      toast.success('Regla guardada');
      await refrescarGrua(queryClient);
      onCerrar();
    } catch (error) {
      toast.error(mensajeDeError(error));
    }
  }

  const listas = [
    {
      nombre: 'actividadId',
      etiqueta: 'Actividad',
      vacio: 'Cualquier actividad',
      opciones: actividades.data ?? [],
      actual: regla?.actividad,
    },
    {
      nombre: 'tipoTanqueId',
      etiqueta: 'Tipo de tanque',
      vacio: 'Cualquier tipo',
      opciones: tipos.data ?? [],
      actual: regla?.tipoTanque,
    },
  ] as const;

  return (
    <Dialog open onOpenChange={(abierto) => (abierto || enviando ? undefined : onCerrar())}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{regla ? 'Editar regla de grúa' : 'Nueva regla de grúa'}</DialogTitle>
          <DialogDescription>
            El servicio necesita grúa si cumple todo lo indicado aquí. Lo que dejes abierto vale
            para cualquiera.
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form
            onSubmit={(evento) => void form.handleSubmit(enviar)(evento)}
            noValidate
            className="flex flex-col gap-4"
          >
            {listas.map((lista) => {
              // Uno inactivado después se sigue viendo en la regla que lo usa.
              const { actual } = lista;
              const opciones =
                actual && !lista.opciones.some((o) => o.id === actual.id)
                  ? [...lista.opciones, actual]
                  : lista.opciones;
              return (
                <FormField
                  key={lista.nombre}
                  control={form.control}
                  name={lista.nombre}
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{lista.etiqueta}</FormLabel>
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
                          <SelectItem value={CUALQUIERA}>{lista.vacio}</SelectItem>
                          {opciones.map((opcion) => (
                            <SelectItem key={opcion.id} value={String(opcion.id)}>
                              {opcion.nombre}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              );
            })}
            <div className="grid grid-cols-2 gap-3">
              {(
                [
                  ['capacidadMinGal', 'Capacidad mín (gal)', 'Sin mínimo'],
                  ['capacidadMaxGal', 'Capacidad máx (gal)', 'Sin máximo'],
                ] as const
              ).map(([nombre, etiqueta, vacio]) => (
                <FormField
                  key={nombre}
                  control={form.control}
                  name={nombre}
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{etiqueta}</FormLabel>
                      <FormControl>
                        <Input
                          inputMode="decimal"
                          autoComplete="off"
                          placeholder={vacio}
                          disabled={enviando}
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              ))}
            </div>
            <DialogFooter className="mt-1">
              <Button type="button" variant="outline" disabled={enviando} onClick={onCerrar}>
                Cancelar
              </Button>
              <Button type="submit" disabled={enviando}>
                {enviando ? <LoaderCircleIcon className="animate-spin" aria-hidden="true" /> : null}
                Guardar
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

/** La regla cambia la marca de los servicios en la bolsa y la ficha. */
function refrescarGrua(queryClient: ReturnType<typeof useQueryClient>) {
  return Promise.all(
    [CLAVE, ['servicios'], ['servicio']].map((queryKey) =>
      queryClient.invalidateQueries({ queryKey }),
    ),
  );
}

export function SeccionReglasGrua({ admin }: { admin: boolean }) {
  const queryClient = useQueryClient();
  const [dialogo, setDialogo] = useState<{ regla: ReglaGrua | null } | null>(null);
  const [cambio, setCambio] = useState<ReglaGrua | null>(null);
  const consulta = useQuery({
    queryKey: CLAVE,
    queryFn: () => api.get<ReglaGrua[]>('/reglas-grua'),
  });
  const cambiarEstado = useMutation({
    mutationFn: ({ regla, motivo }: { regla: ReglaGrua; motivo: string }) =>
      api.post(`/reglas-grua/${regla.id}/${regla.activo ? 'inactivar' : 'activar'}`, { motivo }),
    onSuccess: async (_, { regla }) => {
      toast.success(regla.activo ? 'Regla inactivada' : 'Regla activada');
      setCambio(null);
      await refrescarGrua(queryClient);
    },
    onError: (error) => toast.error(mensajeDeError(error)),
  });

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-[70ch] text-sm text-muted-foreground">
          Un servicio se marca con «Necesita grúa» si cumple una de estas reglas. La grúa se pide y
          se contrata en la prevalorización, en B.3 Facilidades y otras actividades.
        </p>
        {admin ? (
          <Button variant="principal" onClick={() => setDialogo({ regla: null })}>
            <PlusIcon aria-hidden="true" />
            Nueva regla
          </Button>
        ) : null}
      </div>
      {consulta.isError ? (
        <div role="alert" className="rounded-md bg-error-fondo px-4 py-3 text-sm text-error">
          {mensajeDeError(consulta.error)}
        </div>
      ) : consulta.isLoading ? (
        <Skeleton className="h-24 w-full" />
      ) : (consulta.data ?? []).length === 0 ? (
        <p className="rounded-lg border bg-card border-dashed px-4 py-6 text-center text-sm text-muted-foreground">
          Todavía no hay reglas: ningún servicio se marca solo.
        </p>
      ) : (
        <ul className="flex max-w-3xl flex-col gap-2">
          {consulta.data?.map((regla) => {
            const nombre = [
              regla.actividad?.nombre ?? 'Cualquier actividad',
              regla.tipoTanque ? `tanque ${regla.tipoTanque.nombre}` : 'cualquier tipo de tanque',
              textoRangoCapacidad(regla).toLowerCase(),
            ].join(' · ');
            return (
              <li
                key={regla.id}
                className={cn(
                  'flex flex-wrap items-center justify-between gap-3 rounded-md border bg-card px-3 py-2',
                  !regla.activo && 'bg-muted/40 text-muted-foreground',
                )}
              >
                <p className="flex min-w-0 flex-wrap items-center gap-2 text-sm">
                  <span>{nombre}</span>
                  {regla.activo ? null : <Badge variant="outline">Inactiva</Badge>}
                </p>
                {admin ? (
                  <div className="flex shrink-0 gap-1">
                    {regla.activo ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={`Editar la regla ${nombre}`}
                        onClick={() => setDialogo({ regla })}
                      >
                        Editar
                      </Button>
                    ) : null}
                    <Button
                      variant="ghost"
                      size="sm"
                      className={regla.activo ? 'text-destructive hover:text-destructive' : ''}
                      aria-label={`${regla.activo ? 'Inactivar' : 'Activar'} la regla ${nombre}`}
                      onClick={() => setCambio(regla)}
                    >
                      {regla.activo ? 'Inactivar' : 'Activar'}
                    </Button>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
      {dialogo ? <DialogoRegla regla={dialogo.regla} onCerrar={() => setDialogo(null)} /> : null}
      <MotivoDialog
        abierto={cambio !== null}
        onAbiertoChange={(abierto) => (abierto ? undefined : setCambio(null))}
        titulo={cambio?.activo ? 'Inactivar regla' : 'Activar regla'}
        descripcion="Cambia la marca de los servicios que dependen de esta regla. Queda en la bitácora."
        textoConfirmar={cambio?.activo ? 'Inactivar' : 'Activar'}
        destructivo={cambio?.activo ?? false}
        onConfirmar={async (motivo) => {
          if (cambio) await cambiarEstado.mutateAsync({ regla: cambio, motivo });
        }}
      />
    </div>
  );
}
