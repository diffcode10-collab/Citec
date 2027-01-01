import type { ReactNode } from 'react';
import { useAnunciarTitulo } from '@/components/ruta-actual';
import { cn } from '@/lib/utils';

interface PageHeaderProps {
  titulo: string;
  descripcion?: ReactNode;
  /** Botones de la pantalla. Uno solo lleva la variante `principal` (ámbar). */
  acciones?: ReactNode;
  className?: string;
}

export function PageHeader({ titulo, descripcion, acciones, className }: PageHeaderProps) {
  useAnunciarTitulo(titulo);
  return (
    <header
      className={cn('mb-5 flex flex-wrap items-start justify-between gap-x-6 gap-y-3', className)}
    >
      <div className="min-w-0 grow basis-80">
        <h1 className="text-[1.375rem] leading-tight font-semibold">{titulo}</h1>
        {descripcion ? (
          <p className="mt-1 max-w-[70ch] text-sm text-muted-foreground">{descripcion}</p>
        ) : null}
      </div>
      {acciones ? <div className="flex flex-wrap items-center gap-2">{acciones}</div> : null}
    </header>
  );
}
