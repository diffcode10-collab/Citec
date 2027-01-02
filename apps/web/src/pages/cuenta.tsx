import { zodResolver } from '@hookform/resolvers/zod';
import { Link, useRouter } from '@tanstack/react-router';
import {
  CircleAlertIcon,
  EyeIcon,
  EyeOffIcon,
  LoaderCircleIcon,
  LockKeyholeIcon,
  ShieldAlertIcon,
} from 'lucide-react';
import { useState, type ComponentProps } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { ListaSesiones } from '@/components/lista-sesiones';
import { PageHeader } from '@/components/page-header';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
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
import { nombreEquipo, useCerrarMisSesiones, useMisSesiones } from '@/lib/accesos';
import { ApiError, mensajeDeError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import {
  debeCambiarClave,
  destinoSeguro,
  NOMBRE_ROL,
  nombresDeBases,
  type Usuario,
} from '@/lib/sesion';

/** Coincide con la validación de `POST /auth/cambiar-clave`. */
const LARGO_MINIMO_CLAVE = 10;

const MENSAJE_CLAVE_ACTUAL = 'La contraseña actual no es correcta';

const esquema = z
  .object({
    claveActual: z.string().min(1, 'Escribe tu contraseña actual.'),
    claveNueva: z
      .string()
      .min(
        LARGO_MINIMO_CLAVE,
        `La contraseña nueva debe tener al menos ${LARGO_MINIMO_CLAVE} caracteres.`,
      )
      .max(200, 'La contraseña nueva no puede superar los 200 caracteres.'),
    confirmacion: z.string().min(1, 'Vuelve a escribir la contraseña nueva.'),
  })
  .refine((valores) => valores.confirmacion === valores.claveNueva, {
    path: ['confirmacion'],
    message: 'Las contraseñas no coinciden. Escríbela igual en los dos campos.',
  })
  .refine((valores) => valores.claveNueva !== valores.claveActual, {
    path: ['claveNueva'],
    message: 'La contraseña nueva debe ser distinta de la actual.',
  });

type Valores = z.infer<typeof esquema>;

/** Campo de contraseña con botón para mostrar u ocultar lo escrito. */
function InputClave({ ...props }: Omit<ComponentProps<typeof Input>, 'type'>) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="relative">
      <Input
        {...props}
        type={visible ? 'text' : 'password'}
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        className="h-10 pr-10"
      />
      <button
        type="button"
        onClick={() => setVisible((actual) => !actual)}
        aria-label={visible ? 'Ocultar la contraseña' : 'Mostrar la contraseña'}
        aria-pressed={visible}
        className="absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-r-md text-muted-foreground outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
      >
        {visible ? (
          <EyeOffIcon aria-hidden="true" className="size-4" />
        ) : (
          <EyeIcon aria-hidden="true" className="size-4" />
        )}
      </button>
    </div>
  );
}

function DatosUsuario({ usuario }: { usuario: Usuario }) {
  const filas: Array<[string, string]> = [
    ['Nombre', usuario.nombre],
    ['Usuario', usuario.usuario],
    ['Rol', NOMBRE_ROL[usuario.rol] ?? usuario.rol],
    [usuario.bases.length === 1 ? 'Base' : 'Bases', nombresDeBases(usuario)],
  ];
  return (
    <Card className="gap-4">
      <CardHeader>
        <CardTitle className="text-base">Tus datos</CardTitle>
        <CardDescription>Para corregirlos, pídelo a Coordinación o Gerencia.</CardDescription>
      </CardHeader>
      <CardContent>
        <dl className="grid gap-3 text-sm">
          {filas.map(([etiqueta, valor]) => (
            <div key={etiqueta} className="grid gap-0.5">
              <dt className="text-xs text-muted-foreground">{etiqueta}</dt>
              <dd className="font-medium break-words">{valor}</dd>
            </div>
          ))}
        </dl>
      </CardContent>
    </Card>
  );
}

function FormularioClave({
  usuario,
  obligatorio,
  onCambiada,
}: {
  usuario: Usuario;
  obligatorio: boolean;
  onCambiada: () => void;
}) {
  const { cambiarClave } = useAuth();
  const [error, setError] = useState<string | null>(null);
  const form = useForm<Valores>({
    resolver: zodResolver(esquema),
    defaultValues: { claveActual: '', claveNueva: '', confirmacion: '' },
  });
  const enviando = form.formState.isSubmitting;

  async function enviar({ claveActual, claveNueva }: Valores) {
    setError(null);
    try {
      await cambiarClave(claveActual, claveNueva);
      form.reset();
      toast.success('Contraseña actualizada. Cerramos tus sesiones en otros equipos.');
      onCambiada();
    } catch (causa) {
      if (causa instanceof ApiError && causa.message.startsWith(MENSAJE_CLAVE_ACTUAL)) {
        form.setError('claveActual', { message: 'La contraseña actual no es correcta.' });
        form.resetField('claveActual', { keepError: true });
        form.setFocus('claveActual');
        return;
      }
      setError(mensajeDeError(causa));
    }
  }

  return (
    <Card className="gap-4">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <LockKeyholeIcon aria-hidden="true" className="size-4 text-muted-foreground" />
          Cambiar contraseña
        </CardTitle>
        <CardDescription>
          Al cambiarla, se cierran tus sesiones abiertas en otros equipos. Esta sigue activa.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {error ? (
          <div
            role="alert"
            className="mb-4 flex items-start gap-2 rounded-md bg-error-fondo px-3 py-2.5 text-sm text-error"
          >
            <CircleAlertIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            <span>{error}</span>
          </div>
        ) : null}
        <Form {...form}>
          <form
            onSubmit={(evento) => void form.handleSubmit(enviar)(evento)}
            noValidate
            className="flex max-w-md flex-col gap-4"
          >
            {/* Ayuda a los gestores de contraseñas a saber de qué cuenta es la clave nueva. */}
            <input
              type="text"
              name="username"
              autoComplete="username"
              value={usuario.usuario}
              readOnly
              hidden
            />
            <FormField
              control={form.control}
              name="claveActual"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Contraseña actual</FormLabel>
                  <FormControl>
                    <InputClave
                      autoComplete="current-password"
                      enterKeyHint="next"
                      required
                      autoFocus={obligatorio}
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="claveNueva"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Contraseña nueva</FormLabel>
                  {/* La indicación va antes del campo: el teclado del celular no la tapa. */}
                  <FormDescription>
                    Mínimo {LARGO_MINIMO_CLAVE} caracteres. Usa una que no uses en otros sitios.
                  </FormDescription>
                  <FormControl>
                    <InputClave
                      autoComplete="new-password"
                      enterKeyHint="next"
                      minLength={LARGO_MINIMO_CLAVE}
                      maxLength={200}
                      required
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="confirmacion"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Confirma la contraseña nueva</FormLabel>
                  <FormControl>
                    <InputClave
                      autoComplete="new-password"
                      enterKeyHint="done"
                      required
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <Button
              type="submit"
              variant="principal"
              disabled={enviando}
              className="mt-1 self-start"
            >
              {enviando ? <LoaderCircleIcon aria-hidden="true" className="animate-spin" /> : null}
              {enviando ? 'Guardando…' : 'Cambiar contraseña'}
            </Button>
          </form>
        </Form>
      </CardContent>
    </Card>
  );
}

/** Equipos donde la cuenta sigue abierta (REQ-128). */
function SesionesAbiertas() {
  const consulta = useMisSesiones(true);
  const cerrar = useCerrarMisSesiones();
  const sesiones = consulta.data ?? [];
  const otras = sesiones.filter((s) => !s.actual).length;

  function alCerrar(id: string | null) {
    cerrar.mutate(id, {
      onSuccess: () => toast.success(id ? 'Sesión cerrada' : 'Se cerraron tus otras sesiones'),
      onError: (error) => toast.error(mensajeDeError(error)),
    });
  }

  return (
    <Card className="gap-3">
      <CardHeader>
        <CardTitle className="text-base">Sesiones abiertas</CardTitle>
        <CardDescription>Si no reconoces alguna, ciérrala y cambia tu contraseña.</CardDescription>
      </CardHeader>
      <CardContent>
        {consulta.isError ? (
          <p role="alert" className="text-sm text-error">
            {mensajeDeError(consulta.error)}
          </p>
        ) : consulta.isLoading ? (
          <p className="text-sm text-muted-foreground">Cargando sesiones…</p>
        ) : (
          <ListaSesiones
            sesiones={sesiones}
            accion={(sesion) =>
              sesion.actual ? null : (
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={cerrar.isPending}
                  aria-label={`Cerrar la sesión de ${nombreEquipo(sesion.agente)}`}
                  onClick={() => alCerrar(sesion.id)}
                >
                  Cerrar
                </Button>
              )
            }
          />
        )}
        {otras > 1 ? (
          <Button
            variant="outline"
            size="sm"
            className="mt-2"
            disabled={cerrar.isPending}
            onClick={() => alCerrar(null)}
          >
            Cerrar las otras {otras}
          </Button>
        ) : null}
      </CardContent>
    </Card>
  );
}

/** «Mi cuenta»: datos del usuario y cambio de contraseña. */
export function PaginaCuenta({ destino }: { destino?: string }) {
  const { usuario } = useAuth();
  const router = useRouter();
  if (!usuario) return null;
  const obligatorio = debeCambiarClave(usuario);

  function alCambiar() {
    // Si era obligatorio, sigue a donde iba (o al inicio).
    if (obligatorio) router.history.push(destinoSeguro(destino));
  }

  return (
    <>
      <PageHeader titulo="Mi cuenta" descripcion="Tus datos de acceso y tu contraseña." />
      {obligatorio ? (
        <div
          role="status"
          className="mb-5 flex max-w-3xl items-start gap-2 rounded-md bg-advertencia-fondo px-4 py-3 text-sm text-foreground"
        >
          <ShieldAlertIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-advertencia" />
          <span>
            <span className="font-medium">Cambia tu contraseña para continuar.</span> Es tu primer
            ingreso o entraste con una contraseña temporal. Hasta que la cambies no podrás usar el
            resto del sistema.
          </span>
        </div>
      ) : null}
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
        <DatosUsuario usuario={usuario} />
        <div className="grid gap-4">
          <FormularioClave usuario={usuario} obligatorio={obligatorio} onCambiada={alCambiar} />
          {obligatorio ? null : <SesionesAbiertas />}
        </div>
      </div>
    </>
  );
}

/** Aviso para un rol que entra por URL a una pantalla que no le corresponde. */
export function AccesoRestringido() {
  return (
    <div className="flex flex-col items-center gap-3 px-4 py-16 text-center">
      <ShieldAlertIcon aria-hidden="true" className="size-8 text-muted-foreground" />
      <h1 className="text-xl font-semibold">No tienes acceso a esta pantalla</h1>
      <p className="max-w-[50ch] text-muted-foreground">
        Tu rol no tiene permiso para ver esta sección. Si la necesitas para tu trabajo, pídelo a
        Coordinación o Gerencia.
      </p>
      <Button asChild>
        <Link to="/">Ir al inicio</Link>
      </Button>
    </div>
  );
}
