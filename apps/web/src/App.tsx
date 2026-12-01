import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import { LoaderCircleIcon } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { Toaster } from '@/components/ui/sonner';
import { TooltipProvider } from '@/components/ui/tooltip';
import { AuthProvider, useAuth } from '@/lib/auth';
import type { RouterApp } from '@/router';

function Rutas({ router }: { router: RouterApp }) {
  const { estado, usuario } = useAuth();
  const habiaSesion = useRef(false);

  useEffect(() => {
    // Sesión cerrada o vencida: se reevalúan las guardas y la ruta protegida lleva a /login.
    if (habiaSesion.current && !usuario) void router.invalidate();
    habiaSesion.current = usuario !== null;
  }, [usuario, router]);

  if (estado === 'cargando') {
    return (
      <div
        role="status"
        className="flex min-h-dvh items-center justify-center gap-2 text-muted-foreground"
      >
        <LoaderCircleIcon aria-hidden="true" className="size-4 animate-spin" />
        Cargando…
      </div>
    );
  }

  return <RouterProvider router={router} />;
}

export function App({ router, queryClient }: { router: RouterApp; queryClient: QueryClient }) {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <TooltipProvider delayDuration={300}>
          <Rutas router={router} />
        </TooltipProvider>
        <Toaster />
      </AuthProvider>
    </QueryClientProvider>
  );
}
