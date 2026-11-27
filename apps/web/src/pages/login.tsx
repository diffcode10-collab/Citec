import { zodResolver } from '@hookform/resolvers/zod';
import { useRouter } from '@tanstack/react-router';
import { CircleAlertIcon, EyeIcon, EyeOffIcon, LoaderCircleIcon } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { Logo } from '@/components/logo';
import { Button } from '@/components/ui/button';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { ApiError, mensajeDeError } from '@/lib/api';
import { useAuth } from '@/lib/auth';

const esquema = z.object({
  usuario: z.string().trim().min(1, 'Escribe tu usuario.'),
  clave: z.string().min(1, 'Escribe tu contraseña.'),
});

type Valores = z.infer<typeof esquema>;

/** Solo se vuelve a rutas internas: evita redirecciones a otros sitios. */
function destinoSeguro(destino: string | undefined): string {
  if (!destino || !destino.startsWith('/') || destino.startsWith('//')) return '/';
  if (destino.startsWith('/login')) return '/';
  return destino;
}

export function PaginaLogin({ destino }: { destino?: string }) {
  const { iniciarSesion } = useAuth();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [verClave, setVerClave] = useState(false);

  const form = useForm<Valores>({
    resolver: zodResolver(esquema),
    defaultValues: { usuario: '', clave: '' },
  });
  const enviando = form.formState.isSubmitting;

  async function enviar({ usuario, clave }: Valores) {
    setError(null);
    try {
      await iniciarSesion(usuario, clave);
      router.history.push(destinoSeguro(destino));
    } catch (causa) {
      const credencialesInvalidas = causa instanceof ApiError && causa.statusCode === 401;
      setError(
        credencialesInvalidas
          ? 'Usuario o contraseña incorrectos. Revísalos e inténtalo de nuevo.'
          : mensajeDeError(causa),
      );
      if (credencialesInvalidas) {
        form.resetField('clave');
        form.setFocus('clave');
      }
    }
  }

  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <aside className="relative hidden flex-col justify-between bg-sidebar px-12 py-10 text-white lg:flex">
        <p className="font-display text-sm font-semibold tracking-wide">CITEC SERVICES PERU</p>
        <div className="max-w-md">
          <div aria-hidden="true" className="mb-6 h-1 w-12 rounded-full bg-brand-accent" />
          <p className="font-display text-3xl leading-tight font-semibold text-balance">
            Control económico y operativo de servicios
          </p>
          <p className="mt-4 text-base text-primary-200">
            Programación, ejecución y valorización de los servicios de mantenimiento de GLP, en un
            solo lugar.
          </p>
        </div>
        <p className="text-sm text-primary-300">Bases Norte, Lima y Sur</p>
      </aside>

      <main className="flex flex-col items-center px-4 pt-10 pb-8 sm:justify-center sm:pt-8">
        <div className="w-full max-w-sm">
          <Logo className="mx-auto w-48 lg:mx-0" />
          <h1 className="mt-8 text-2xl font-semibold">Iniciar sesión</h1>
          <p className="mt-1 text-muted-foreground">Ingresa con el usuario que te asignó CITEC.</p>

          {error ? (
            <div
              role="alert"
              className="mt-5 flex items-start gap-2 rounded-md bg-error-fondo px-3 py-2.5 text-sm text-error"
            >
              <CircleAlertIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
              <span>{error}</span>
            </div>
          ) : null}

          <Form {...form}>
            <form
              onSubmit={(evento) => void form.handleSubmit(enviar)(evento)}
              noValidate
              className="mt-6 flex flex-col gap-4"
            >
              <FormField
                control={form.control}
                name="usuario"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Usuario</FormLabel>
                    <FormControl>
                      <Input
                        type="text"
                        autoComplete="username"
                        autoCapitalize="none"
                        autoCorrect="off"
                        spellCheck={false}
                        enterKeyHint="next"
                        required
                        autoFocus
                        className="h-10"
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="clave"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Contraseña</FormLabel>
                    <div className="relative">
                      <FormControl>
                        <Input
                          type={verClave ? 'text' : 'password'}
                          autoComplete="current-password"
                          enterKeyHint="done"
                          required
                          className="h-10 pr-10"
                          {...field}
                        />
                      </FormControl>
                      <button
                        type="button"
                        onClick={() => setVerClave((actual) => !actual)}
                        aria-label={verClave ? 'Ocultar la contraseña' : 'Mostrar la contraseña'}
                        aria-pressed={verClave}
                        className="absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-r-md text-muted-foreground outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
                      >
                        {verClave ? (
                          <EyeOffIcon aria-hidden="true" className="size-4" />
                        ) : (
                          <EyeIcon aria-hidden="true" className="size-4" />
                        )}
                      </button>
                    </div>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <Button type="submit" size="lg" disabled={enviando} className="mt-2 w-full">
                {enviando ? <LoaderCircleIcon className="animate-spin" aria-hidden="true" /> : null}
                {enviando ? 'Ingresando…' : 'Ingresar'}
              </Button>
            </form>
          </Form>

          <p className="mt-8 text-xs text-muted-foreground">
            Si no puedes ingresar, pide a Administración que revise tu usuario.
          </p>
        </div>
      </main>
    </div>
  );
}
