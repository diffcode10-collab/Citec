import logoCitec from '@/assets/logo-citec.webp';
import { cn } from '@/lib/utils';

/** Logo completo de CITEC (512 × 210). Va siempre sobre fondo blanco: el texto es azul rey. */
export function Logo({ className }: { className?: string }) {
  return (
    <img
      src={logoCitec}
      alt="CITEC Services Perú"
      width={512}
      height={210}
      className={cn('h-auto w-44', className)}
    />
  );
}

/**
 * Solo el isotipo (la «C» ámbar y azul), recortado del logo completo.
 * En el archivo ocupa aproximadamente x 183–331 e y 0–128 de 512 × 210.
 */
export function Isotipo({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'relative block aspect-[148/128] w-8 shrink-0 overflow-hidden rounded-md bg-white',
        className,
      )}
    >
      <img
        src={logoCitec}
        alt=""
        className="absolute top-0 max-w-none"
        style={{ width: '345.9%', left: '-123.6%' }}
      />
    </span>
  );
}
