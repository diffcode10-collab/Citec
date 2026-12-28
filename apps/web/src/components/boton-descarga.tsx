import { FileDownIcon, LoaderCircleIcon } from 'lucide-react';
import type { ComponentProps } from 'react';
import { Button } from '@/components/ui/button';

/** Botón de una descarga (PDF o Excel): mientras se genera, no se puede repetir. */
export function BotonDescarga({
  descargando,
  disabled,
  children,
  ...props
}: Omit<ComponentProps<typeof Button>, 'variant' | 'size'> & { descargando: boolean }) {
  return (
    <Button variant="outline" size="sm" disabled={disabled || descargando} {...props}>
      {descargando ? (
        <LoaderCircleIcon aria-hidden="true" className="animate-spin" />
      ) : (
        <FileDownIcon aria-hidden="true" />
      )}
      {children}
    </Button>
  );
}
