import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { BellIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { api } from '@/lib/api';
import type { Rol } from '@/lib/sesion';

/** Algo que espera a este usuario, de `GET /avisos`. Se va solo cuando se resuelve (REQ-147, REQ-151). */
interface Aviso {
  clave: string;
  tipo: 'GRUA' | 'INFORME_CAMPO';
  titulo: string;
  detalle: string;
  servicioId: number;
}

const ROLES_CON_AVISOS: readonly Rol[] = ['GERENCIA', 'COORDINACION', 'ANALISTA'];
const CADA_MS = 60_000;

/** Campana del encabezado: lo pendiente de cada usuario, aunque no tenga correo configurado. */
export function Campana({ rol }: { rol: Rol }) {
  return ROLES_CON_AVISOS.includes(rol) ? <CampanaDeAvisos /> : null;
}

function CampanaDeAvisos() {
  const [abierta, setAbierta] = useState(false);
  const { data: avisos, refetch } = useQuery({
    queryKey: ['avisos'],
    queryFn: () => api.get<Aviso[]>('/avisos'),
    refetchInterval: CADA_MS,
    staleTime: CADA_MS / 2,
  });
  // Lo que ya estaba al entrar no se anuncia: solo lo que llega con la pantalla abierta.
  const conocidos = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!avisos) return;
    const previos = conocidos.current;
    conocidos.current = new Set(avisos.map((a) => a.clave));
    if (!previos) return;
    const nuevos = avisos.filter((a) => !previos.has(a.clave));
    if (nuevos.length === 1) toast.info(nuevos[0]!.titulo, { description: nuevos[0]!.detalle });
    else if (nuevos.length > 1) toast.info(`${nuevos.length} avisos nuevos`);
  }, [avisos]);

  const total = avisos?.length ?? 0;
  return (
    <Popover
      open={abierta}
      onOpenChange={(abrir) => {
        setAbierta(abrir);
        // Al abrirla se ve lo de ese momento, no lo de la última consulta.
        if (abrir) void refetch();
      }}
    >
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="relative"
          aria-label={
            total === 0
              ? 'Avisos: nada pendiente'
              : `Avisos: ${total} ${total === 1 ? 'pendiente' : 'pendientes'}`
          }
        >
          <BellIcon aria-hidden="true" />
          {total > 0 ? (
            <span
              aria-hidden="true"
              className="cifras absolute top-0.5 right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-error px-1 text-[0.625rem] leading-none font-semibold text-white"
            >
              {total > 99 ? '99+' : total}
            </span>
          ) : null}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[min(22rem,calc(100vw-1rem))] p-0">
        <h2 className="border-b px-3 py-2.5 text-sm font-semibold">Pendientes para ti</h2>
        {total === 0 ? (
          <p className="px-3 py-6 text-center text-sm text-muted-foreground">
            No tienes nada pendiente.
          </p>
        ) : (
          <ul className="max-h-[min(24rem,60dvh)] divide-y overflow-y-auto">
            {avisos?.map((aviso) => (
              <li key={aviso.clave}>
                <Link
                  {...(aviso.tipo === 'GRUA'
                    ? // La grúa se marca como contratada en B.3 de la prevalorización.
                      ({ to: '/servicios/$servicioId/prevalorizacion', hash: 'b3' } as const)
                    : ({
                        to: '/servicios/$servicioId',
                        search: { pestana: 'ejecucion' },
                      } as const))}
                  params={{ servicioId: String(aviso.servicioId) }}
                  onClick={() => setAbierta(false)}
                  className="block px-3 py-2.5 text-sm outline-none hover:bg-primary-50 focus-visible:bg-primary-50"
                >
                  <span className="block font-medium">{aviso.titulo}</span>
                  <span className="block text-muted-foreground">{aviso.detalle}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  );
}
