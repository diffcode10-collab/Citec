import { Link } from '@tanstack/react-router';
import { Button } from '@/components/ui/button';

export function NoEncontrada() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-3 px-4 text-center">
      <h1 className="text-xl font-semibold">No encontramos esta página</h1>
      <p className="max-w-[50ch] text-muted-foreground">
        La dirección no existe o cambió. Revisa el enlace o vuelve al inicio.
      </p>
      <Button asChild>
        <Link to="/">Ir al inicio</Link>
      </Button>
    </main>
  );
}
