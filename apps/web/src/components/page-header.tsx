import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

interface PageHeaderProps {
  titulo: string;
  descripcion?: ReactNode;
  /** Botones de la pantalla. Un solo botón primario por pantalla. */
  acciones?: ReactNode;
  className?: string;
}

export function PageHeader({ titulo, descripcion, acciones, className }: PageHeaderProps) {
  return (
    <header
      className={cn('mb-5 flex flex-wrap items-start justify-between gap-x-6 gap-y-3', className)}
    >
      <div className="min-w-0">
        <h1 className="text-xl leading-tight font-semibold text-foreground">{titulo}</h1>
        {descripcion ? (
          <p className="mt-1 max-w-[70ch] text-sm text-muted-foreground">{descripcion}</p>
        ) : null}
      </div>
      {acciones ? <div className="flex flex-wrap items-center gap-2">{acciones}</div> : null}
    </header>
  );
}
