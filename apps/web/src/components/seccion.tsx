import { useId, type ComponentProps, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

/**
 * Bloque de una ficha con su título en la franja azul marino (REQ-162): el mismo de los bloques de
 * la prevalorización. Las acciones van en la franja con `variant="sobre-azul"`. Las tablas de
 * adentro llevan la cabecera clara, para no poner dos franjas seguidas.
 */
export function Seccion({
  titulo,
  nivel: Titulo = 'h2',
  insignia,
  descripcion,
  acciones,
  className,
  children,
}: {
  titulo: string;
  /** `h3` si la pestaña ya tiene su propio `h2`. */
  nivel?: 'h2' | 'h3';
  /** Estado de la sección, junto al título. */
  insignia?: ReactNode;
  descripcion?: ReactNode;
  acciones?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section
      aria-labelledby={id}
      className={cn(
        'sombra-tarjeta min-w-0 overflow-hidden rounded-lg border bg-card text-card-foreground',
        '[--tabla-cabecera-foreground:var(--primary-950)] [--tabla-cabecera:var(--primary-100)]',
        className,
      )}
    >
      <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 bg-primary-900 px-4 py-2.5 text-white md:px-5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <Titulo id={id} className="text-base font-semibold text-white">
              {titulo}
            </Titulo>
            {insignia}
          </div>
          {descripcion ? (
            <p className="max-w-[90ch] text-xs text-pretty text-primary-100">{descripcion}</p>
          ) : null}
        </div>
        {acciones ? <div className="flex flex-wrap items-center gap-2">{acciones}</div> : null}
      </header>
      <div className="@container flex flex-col gap-3 p-4 md:p-5">{children}</div>
    </section>
  );
}

/**
 * Rejilla de datos de una `Seccion`. Las columnas salen del ancho del bloque, no del de la
 * ventana, porque el bloque puede ir solo o junto a otra columna.
 */
export function Datos({ className, ...props }: ComponentProps<'dl'>) {
  return (
    <dl
      className={cn(
        'grid grid-cols-2 gap-x-6 gap-y-3 @lg:grid-cols-3 @2xl:grid-cols-4 @5xl:grid-cols-6',
        className,
      )}
      {...props}
    />
  );
}
