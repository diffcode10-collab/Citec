import { zodResolver } from '@hookform/resolvers/zod';
import { Link, useRouter } from '@tanstack/react-router';
import { EyeIcon, EyeOffIcon, LoaderCircleIcon } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { ErrorAcceso, MarcoAcceso } from '@/components/marco-acceso';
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
import { destinoSeguro } from '@/lib/sesion';

const esquema = z.object({
  usuario: z.string().trim().min(1, 'Escribe tu usuario.'),
  clave: z.string().min(1, 'Escribe tu contraseña.'),
});

type Valores = z.infer<typeof esquema>;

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
      // Si debe cambiar la clave, la guarda de la ruta lo lleva a /cuenta y luego vuelve aquí.
      router.history.push(destinoSeguro(destino));
    } catch (causa) {
      const credencialesInvalidas = causa instanceof ApiError && causa.statusCode === 401;
      setError(mensajeDeError(causa));
      if (credencialesInvalidas) {
        form.resetField('clave');
        form.setFocus('clave');
      }
    }
  }

  return (
    <MarcoAcceso>
      <h1 className="mt-8 text-2xl font-semibold">Iniciar sesión</h1>
      <p className="mt-1 text-muted-foreground">Ingresa con el usuario que te asignó CITEC.</p>

      {error ? <ErrorAcceso>{error}</ErrorAcceso> : null}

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
          <Button
            type="submit"
            variant="principal"
            size="lg"
            disabled={enviando}
            className="mt-2 w-full"
          >
            {enviando ? <LoaderCircleIcon className="animate-spin" aria-hidden="true" /> : null}
            {enviando ? 'Ingresando…' : 'Ingresar'}
          </Button>
        </form>
      </Form>

      <Button asChild variant="link" className="mt-3 w-full">
        <Link to="/recuperar">Olvidé mi contraseña</Link>
      </Button>
    </MarcoAcceso>
  );
}
