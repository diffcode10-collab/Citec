import { zodResolver } from '@hookform/resolvers/zod';
import { LoaderCircleIcon } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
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
import { hoyISO } from '@/lib/formato';

/** Qué maestro recibe el ítem nuevo (REQ-075; la actividad secundaria, REQ-090). */
export type TipoItemNuevo = 'material' | 'perfil' | 'partida';

export interface MaterialCreado {
  id: number;
  codigo: string;
  descripcion: string;
  unidad: string;
  precioVigente: { costo: string; moneda: 'USD' | 'PEN' } | null;
}

export interface PerfilCreado {
  id: number;
  codigo: string;
  nombre: string;
  tipo: 'DIRECTA' | 'INDIRECTA';
  unidad: string;
  costo: string;
  moneda: 'USD' | 'PEN';
}

/** Actividad secundaria creada en el tarifario (`POST /partidas`). */
export interface PartidaCreada {
  id: number;
  codigo: string;
  descripcion: string;
  unidad: string;
  tarifaVigente: { monto: string; moneda: 'USD' | 'PEN' } | null;
}

const DECIMAL = /^\d{1,10}(\.\d{1,4})?$/;

const TEXTOS: Record<
  TipoItemNuevo,
  { titulo: string; descripcion: string; nombre: string; guardar: string }
> = {
  material: {
    titulo: 'Nuevo material',
    descripcion:
      'Se guarda en el maestro de materiales y queda disponible para todas las prevalorizaciones.',
    nombre: 'Descripción',
    guardar: 'Crear material',
  },
  perfil: {
    titulo: 'Nuevo perfil de mano de obra',
    descripcion:
      'Se guarda en el maestro de perfiles de mano de obra y queda disponible para todas las prevalorizaciones.',
    nombre: 'Nombre',
    guardar: 'Crear perfil',
  },
  partida: {
    titulo: 'Nueva actividad secundaria',
    descripcion:
      'Se guarda en el tarifario como partida no contractual y queda disponible para todas las prevalorizaciones.',
    nombre: 'Descripción',
    guardar: 'Crear actividad',
  },
};

function esquema(tipo: TipoItemNuevo) {
  return z
    .object({
      codigo: z
        .string()
        .trim()
        .min(1, 'Indica el código')
        .max(tipo === 'material' ? 40 : 30),
      nombre: z
        .string()
        .trim()
        .min(tipo === 'perfil' ? 2 : 3, 'Indica el nombre')
        .max(tipo === 'material' ? 300 : tipo === 'partida' ? 400 : 120),
      unidad: z.string().trim().min(1, 'Indica la unidad').max(20),
      costo: z.string().trim(),
      moneda: z.enum(['PEN', 'USD']),
    })
    .superRefine((v, ctx) => {
      // El perfil y la actividad siempre llevan monto; el material puede crearse sin precio.
      if (v.costo === '' && tipo !== 'material') {
        ctx.addIssue({
          path: ['costo'],
          code: 'custom',
          message: tipo === 'partida' ? 'Indica la tarifa' : 'Indica el costo',
        });
      }
      if (v.costo !== '' && (!DECIMAL.test(v.costo) || Number(v.costo) <= 0)) {
        ctx.addIssue({
          path: ['costo'],
          code: 'custom',
          message: 'Monto no válido (mayor que cero, hasta 4 decimales)',
        });
      }
    });
}

type Valores = z.infer<ReturnType<typeof esquema>>;

/**
 * Crea un material, un perfil de mano de obra o una actividad secundaria sin salir de «Agregar
 * línea» (REQ-075, REQ-090). El ítem se
 * guarda en su maestro con las mismas reglas de la API; quien no administra maestros no llega
 * aquí.
 */
export function DialogoNuevoItem({
  tipo,
  textoInicial,
  onCreado,
  onCerrar,
}: {
  tipo: TipoItemNuevo;
  /** Lo que el usuario escribió en el buscador: se propone como nombre. */
  textoInicial: string;
  onCreado: (item: MaterialCreado | PerfilCreado | PartidaCreada) => void | Promise<void>;
  onCerrar: () => void;
}) {
  const textos = TEXTOS[tipo];
  const form = useForm<Valores>({
    resolver: zodResolver(esquema(tipo)),
    defaultValues: {
      codigo: '',
      nombre: textoInicial,
      unidad: tipo === 'perfil' ? 'H-H' : 'UND',
      costo: '',
      // La tarifa del contrato está en dólares.
      moneda: tipo === 'partida' ? 'USD' : 'PEN',
    },
  });
  const enviando = form.formState.isSubmitting;

  async function enviar(valores: Valores) {
    try {
      const creado =
        tipo === 'material'
          ? await api.post<MaterialCreado>('/materiales', {
              codigo: valores.codigo,
              descripcion: valores.nombre,
              unidad: valores.unidad,
              ...(valores.costo !== '' && {
                precio: { costo: valores.costo, moneda: valores.moneda, vigenteDesde: hoyISO() },
              }),
            })
          : tipo === 'partida'
            ? await api.post<PartidaCreada>('/partidas', {
                codigo: valores.codigo,
                descripcion: valores.nombre,
                unidad: valores.unidad,
                contractual: false,
                tarifa: { monto: valores.costo, moneda: valores.moneda, vigenteDesde: hoyISO() },
              })
            : await api.post<PerfilCreado>('/perfiles-mano-obra', {
                codigo: valores.codigo,
                nombre: valores.nombre,
                unidad: valores.unidad,
                costo: valores.costo,
                moneda: valores.moneda,
              });
      await onCreado(creado);
      onCerrar();
    } catch (error) {
      form.setError('root', { message: mensajeDeError(error) });
    }
  }

  return (
    <Dialog open onOpenChange={(abierto) => (abierto || enviando ? undefined : onCerrar())}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{textos.titulo}</DialogTitle>
          <DialogDescription>{textos.descripcion}</DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form
            // El diálogo vive dentro del formulario de la línea: su envío no debe llegar a él.
            onSubmit={(evento) => {
              evento.stopPropagation();
              void form.handleSubmit(enviar)(evento);
            }}
            noValidate
            className="flex flex-col gap-4"
          >
            <FormField
              control={form.control}
              name="nombre"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{textos.nombre}</FormLabel>
                  <FormControl>
                    <Input autoComplete="off" disabled={enviando} {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <div className="grid items-start gap-4 sm:grid-cols-2">
              <FormField
                control={form.control}
                name="codigo"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Código</FormLabel>
                    <FormControl>
                      <Input
                        autoComplete="off"
                        disabled={enviando}
                        {...field}
                        onChange={(evento) => field.onChange(evento.target.value.toUpperCase())}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="unidad"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Unidad</FormLabel>
                    <FormControl>
                      <Input autoComplete="off" disabled={enviando} {...field} />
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
                    <FormLabel>
                      {tipo === 'material'
                        ? 'Costo vigente (opcional)'
                        : tipo === 'partida'
                          ? 'Tarifa (precio al cliente)'
                          : 'Costo por unidad'}
                    </FormLabel>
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
                        <SelectItem value="PEN">Soles (PEN)</SelectItem>
                        <SelectItem value="USD">Dólares (USD)</SelectItem>
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>
            {form.formState.errors.root ? (
              <p role="alert" className="text-sm text-error">
                {form.formState.errors.root.message}
              </p>
            ) : null}
            <DialogFooter>
              <Button type="button" variant="outline" disabled={enviando} onClick={onCerrar}>
                Cancelar
              </Button>
              <Button type="submit" disabled={enviando}>
                {enviando ? <LoaderCircleIcon className="animate-spin" aria-hidden="true" /> : null}
                {textos.guardar}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
