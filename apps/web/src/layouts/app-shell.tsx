import { BASES } from '@citec/shared';
import { Link, Outlet } from '@tanstack/react-router';
import { ChevronDownIcon, LogOutIcon, MenuIcon, PanelLeftIcon } from 'lucide-react';
import { useState } from 'react';
import { Isotipo } from '@/components/logo';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useAuth } from '@/lib/auth';
import { NOMBRE_ROL, type Usuario } from '@/lib/sesion';
import { cn } from '@/lib/utils';
import { menuPara } from '@/navegacion';

const CLAVE_COLAPSADO = 'citec.menu.colapsado';

function leerColapsado(): boolean {
  try {
    return window.localStorage.getItem(CLAVE_COLAPSADO) === '1';
  } catch {
    return false;
  }
}

function guardarColapsado(colapsado: boolean) {
  try {
    window.localStorage.setItem(CLAVE_COLAPSADO, colapsado ? '1' : '0');
  } catch {
    // Sin almacenamiento (modo privado): la preferencia dura solo esta sesión.
  }
}

function Marca({ colapsado }: { colapsado: boolean }) {
  return (
    <Link
      to="/"
      className={cn(
        'flex h-14 shrink-0 items-center gap-2.5 border-b border-sidebar-border px-3 outline-none focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:ring-inset',
        colapsado && 'justify-center px-0',
      )}
    >
      <Isotipo />
      {colapsado ? (
        <span className="sr-only">CITEC · Control de servicios</span>
      ) : (
        <span className="min-w-0 leading-tight">
          <span className="block font-display text-sm font-semibold tracking-wide text-white">
            CITEC
          </span>
          <span className="block truncate text-xs text-sidebar-muted">Control de servicios</span>
        </span>
      )}
    </Link>
  );
}

function Navegacion({ colapsado, onNavegar }: { colapsado: boolean; onNavegar?: () => void }) {
  const { usuario } = useAuth();
  const menu = usuario ? menuPara(usuario.rol) : [];
  return (
    <nav aria-label="Principal" className="flex-1 overflow-y-auto px-2 py-3">
      {menu.map((grupo, indice) => (
        <div key={grupo.titulo ?? 'principal'} className={cn(indice > 0 && 'mt-4')}>
          {grupo.titulo ? (
            colapsado ? (
              <div aria-hidden="true" className="mx-2 mb-2 border-t border-sidebar-border" />
            ) : (
              <p className="mb-1 px-3 text-xs font-medium text-sidebar-muted">{grupo.titulo}</p>
            )
          ) : null}
          <ul className="flex flex-col gap-0.5">
            {grupo.entradas.map(({ titulo, ruta, icono: Icono, exacta }) => {
              const enlace = (
                <Link
                  to={ruta}
                  activeOptions={{ exact: exacta ?? false }}
                  onClick={onNavegar}
                  aria-label={colapsado ? titulo : undefined}
                  className={cn(
                    'relative flex h-9 items-center gap-3 rounded-md px-3 text-sm text-primary-200 outline-none',
                    'hover:bg-sidebar-hover hover:text-white focus-visible:ring-[3px] focus-visible:ring-primary-400',
                    'data-[status=active]:bg-sidebar-active data-[status=active]:font-medium data-[status=active]:text-white',
                    // Indicador ámbar de la entrada activa: único uso del acento de marca en el menú.
                    'data-[status=active]:before:absolute data-[status=active]:before:inset-y-1.5 data-[status=active]:before:left-0 data-[status=active]:before:w-[3px] data-[status=active]:before:rounded-full data-[status=active]:before:bg-brand-accent',
                    colapsado && 'justify-center px-0',
                  )}
                >
                  <Icono aria-hidden="true" className="size-4 shrink-0" />
                  {colapsado ? null : <span className="truncate">{titulo}</span>}
                </Link>
              );
              return (
                <li key={ruta}>
                  {colapsado ? (
                    <Tooltip>
                      <TooltipTrigger asChild>{enlace}</TooltipTrigger>
                      <TooltipContent side="right" sideOffset={6}>
                        {titulo}
                      </TooltipContent>
                    </Tooltip>
                  ) : (
                    enlace
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

function iniciales(nombre: string): string {
  const partes = nombre.trim().split(/\s+/).filter(Boolean);
  const primera = partes[0]?.[0] ?? '';
  const segunda = partes.length > 1 ? (partes[partes.length - 1]?.[0] ?? '') : '';
  return (primera + segunda).toUpperCase() || '?';
}

function nombresDeBases(usuario: Usuario): string {
  if (usuario.bases.length === 0) return 'Sin base asignada';
  return usuario.bases
    .map((codigo) => BASES.find((base) => base.codigo === codigo)?.nombre ?? codigo)
    .join(', ');
}

function MenuUsuario({ usuario }: { usuario: Usuario }) {
  const { cerrarSesion } = useAuth();
  const [saliendo, setSaliendo] = useState(false);

  async function salir() {
    setSaliendo(true);
    // Al quedar sin sesión, el router lleva a /login.
    await cerrarSesion();
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          className="h-10 gap-2.5 px-2"
          aria-label={`Cuenta de ${usuario.nombre}`}
        >
          <span
            aria-hidden="true"
            className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary-100 text-xs font-semibold text-primary-800"
          >
            {iniciales(usuario.nombre)}
          </span>
          <span className="hidden min-w-0 text-left leading-tight sm:block">
            <span className="block max-w-48 truncate text-sm font-medium text-foreground">
              {usuario.nombre}
            </span>
            <span className="block text-xs font-normal text-muted-foreground">
              {NOMBRE_ROL[usuario.rol] ?? usuario.rol}
            </span>
          </span>
          <ChevronDownIcon aria-hidden="true" className="text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuLabel className="font-normal">
          <span className="block truncate font-medium">{usuario.nombre}</span>
          <span className="block truncate text-xs text-muted-foreground">
            {usuario.usuario} · {NOMBRE_ROL[usuario.rol] ?? usuario.rol}
          </span>
          <span className="mt-1 block text-xs text-muted-foreground">
            {usuario.bases.length === 1 ? 'Base' : 'Bases'}: {nombresDeBases(usuario)}
          </span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem disabled={saliendo} onSelect={() => void salir()}>
          <LogOutIcon aria-hidden="true" />
          Cerrar sesión
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Estructura de las pantallas con sesión: menú lateral, cabecera y contenido. */
export function AppShell() {
  const { usuario } = useAuth();
  const [colapsado, setColapsado] = useState(leerColapsado);
  const [menuMovil, setMenuMovil] = useState(false);

  function alternarColapsado() {
    setColapsado((actual) => {
      guardarColapsado(!actual);
      return !actual;
    });
  }

  // Sin usuario no hay nada que mostrar: la guarda de la ruta ya está llevando a /login.
  if (!usuario) return null;

  return (
    <div className="flex h-dvh overflow-hidden bg-background">
      <a
        href="#contenido"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-background focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:text-primary focus:shadow-md"
      >
        Saltar al contenido
      </a>

      <aside
        className={cn(
          'hidden shrink-0 flex-col bg-sidebar text-sidebar-foreground md:flex',
          colapsado ? 'w-14' : 'w-60',
        )}
      >
        <Marca colapsado={colapsado} />
        <Navegacion colapsado={colapsado} />
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center gap-2 border-b bg-background px-2 md:px-3">
          <Sheet open={menuMovil} onOpenChange={setMenuMovil}>
            <SheetTrigger asChild>
              <Button variant="ghost" size="icon" className="md:hidden" aria-label="Abrir el menú">
                <MenuIcon aria-hidden="true" />
              </Button>
            </SheetTrigger>
            <SheetContent
              side="left"
              className="w-64 gap-0 border-sidebar-border bg-sidebar p-0 text-sidebar-foreground [&>button]:text-white"
            >
              <SheetHeader className="sr-only">
                <SheetTitle>Menú</SheetTitle>
                <SheetDescription>Navegación principal</SheetDescription>
              </SheetHeader>
              <Marca colapsado={false} />
              <Navegacion colapsado={false} onNavegar={() => setMenuMovil(false)} />
            </SheetContent>
          </Sheet>

          <Button
            variant="ghost"
            size="icon"
            className="hidden md:inline-flex"
            aria-label={colapsado ? 'Expandir el menú' : 'Contraer el menú'}
            aria-expanded={!colapsado}
            onClick={alternarColapsado}
          >
            <PanelLeftIcon aria-hidden="true" />
          </Button>

          <div className="ml-auto">
            <MenuUsuario usuario={usuario} />
          </div>
        </header>

        <main id="contenido" tabIndex={-1} className="flex-1 overflow-y-auto outline-none">
          <div className="mx-auto w-full max-w-[1600px] px-4 py-5 md:px-6 md:py-6">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
