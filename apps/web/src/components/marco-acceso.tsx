import { CircleAlertIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Logo } from '@/components/logo';

/** Marco de las pantallas sin sesión: ingreso y recuperación de la contraseña. */
export function MarcoAcceso({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <aside className="relative hidden flex-col justify-between bg-sidebar px-12 py-10 text-white lg:flex">
        <p className="font-display text-sm font-semibold tracking-wide">CITEC SERVICES PERU</p>
        <div className="max-w-md">
          <div aria-hidden="true" className="mb-6 h-1 w-12 rounded-full bg-brand-accent" />
          <p className="font-display text-3xl leading-tight font-semibold text-balance">
            Control económico y operativo de servicios
          </p>
          <p className="mt-4 text-base text-primary-200">
            Programación, ejecución y valorización de los servicios de mantenimiento de GLP, en un
            solo lugar.
          </p>
        </div>
        <p className="text-sm text-primary-300">Bases Norte, Lima y Sur</p>
      </aside>

      <main className="flex flex-col items-center px-4 pt-10 pb-8 sm:justify-center sm:pt-8">
        <div className="w-full max-w-sm">
          <Logo className="mx-auto w-48 lg:mx-0" />
          {children}
        </div>
      </main>
    </div>
  );
}

export function ErrorAcceso({ children }: { children: ReactNode }) {
  return (
    <div
      role="alert"
      className="mt-5 flex items-start gap-2 rounded-md bg-error-fondo px-3 py-2.5 text-sm text-error"
    >
      <CircleAlertIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <span>{children}</span>
    </div>
  );
}
