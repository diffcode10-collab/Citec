import { zodResolver } from '@hookform/resolvers/zod';
import { Link } from '@tanstack/react-router';
import { LoaderCircleIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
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
import { api, mensajeDeError } from '@/lib/api';

const esquema = z.object({
  usuario: z.string().trim().min(1, 'Escribe tu usuario o tu correo.'),
});
type Valores = z.infer<typeof esquema>;

/** «Olvidé mi contraseña» (REQ-128): pide que se envíe una contraseña temporal al correo. */
export function PaginaRecuperar() {
  const [error, setError] = useState<string | null>(null);
  const [enviado, setEnviado] = useState(false);
  const titulo = useRef<HTMLHeadingElement>(null);
  const form = useForm<Valores>({
    resolver: zodResolver(esquema),
    defaultValues: { usuario: '' },
  });
  const enviando = form.formState.isSubmitting;

  // El formulario desaparece: el foco pasa al resultado para que el lector de pantalla lo anuncie.
  useEffect(() => {
    if (enviado) titulo.current?.focus();
  }, [enviado]);

  async function enviar({ usuario }: Valores) {
    setError(null);
    try {
      await api.post('/auth/recuperar', { usuario });
      setEnviado(true);
    } catch (causa) {
      setError(mensajeDeError(causa));
    }
  }

  if (enviado) {
    return (
      <MarcoAcceso>
        <h1 ref={titulo} tabIndex={-1} className="mt-8 text-2xl font-semibold outline-none">
          Revisa tu correo
        </h1>
        <p className="mt-2 text-muted-foreground">
          Si la cuenta existe y tiene un correo registrado, en unos minutos llegará una contraseña
          temporal. Vence en 30 minutos y sirve una sola vez.
        </p>
        <p className="mt-3 text-muted-foreground">
          Ingresa con tu usuario y esa contraseña. Después crearás una nueva.
        </p>
        <Button asChild size="lg" className="mt-6 w-full">
          <Link to="/login">Ir a iniciar sesión</Link>
        </Button>
        <p className="mt-8 text-xs text-muted-foreground">
          ¿No llegó? Revisa la carpeta de correo no deseado. Si tu usuario no tiene correo, pide a
          Coordinación o Gerencia que restablezca tu contraseña.
        </p>
      </MarcoAcceso>
    );
  }

  return (
    <MarcoAcceso>
      <h1 className="mt-8 text-2xl font-semibold">Recuperar contraseña</h1>
      <p className="mt-1 text-muted-foreground">
        Te enviaremos una contraseña temporal al correo registrado en tu cuenta.
      </p>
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
                <FormLabel>Usuario o correo</FormLabel>
                <FormControl>
                  <Input
                    type="text"
                    inputMode="email"
                    autoComplete="username"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    enterKeyHint="send"
                    maxLength={160}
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
          <Button type="submit" size="lg" disabled={enviando} className="mt-2 w-full">
            {enviando ? <LoaderCircleIcon className="animate-spin" aria-hidden="true" /> : null}
            {enviando ? 'Enviando…' : 'Enviar contraseña temporal'}
          </Button>
        </form>
      </Form>
      <Button asChild variant="link" className="mt-3 w-full">
        <Link to="/login">Volver a iniciar sesión</Link>
      </Button>
    </MarcoAcceso>
  );
}
