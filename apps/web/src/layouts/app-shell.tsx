import { Link, Outlet, useRouterState } from '@tanstack/react-router';
import {
  ChevronDownIcon,
  ChevronRightIcon,
  KeyRoundIcon,
  LogOutIcon,
  MenuIcon,
  PanelLeftIcon,
  UserRoundIcon,
} from 'lucide-react';
import { useId, useState } from 'react';
import { Isotipo } from '@/components/logo';
import { ProveedorPantallas, usePantallasAbiertas } from '@/components/pantalla-formulario';
import { ProveedorTitulo, useTituloDePagina } from '@/components/ruta-actual';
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
import { debeCambiarClave, NOMBRE_ROL, nombresDeBases, type Usuario } from '@/lib/sesion';
import { cn } from '@/lib/utils';
import { useMisModulos } from '@/lib/modulos';
import { entradaActivaDelMenu, menuPara, type EntradaMenu } from '@/navegacion';
import { Campana } from './campana';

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
        'flex h-16 shrink-0 items-center gap-2.5 px-4 outline-none focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:ring-inset',
        colapsado && 'justify-center px-0',
      )}
    >
      <Isotipo className="w-9" />
      {colapsado ? (
        <span className="sr-only">CITEC · Control de servicios</span>
      ) : (
        <span className="min-w-0 leading-tight">
          <span className="block font-display text-base leading-tight font-bold text-white">
            CITEC
          </span>
          <span className="block truncate text-xs text-sidebar-muted">Control de servicios</span>
        </span>
      )}
    </Link>
  );
}

function EnlaceMenu({
  entrada,
  activa,
  colapsado,
  anidada,
  onNavegar,
}: {
  entrada: EntradaMenu;
  activa: boolean;
  colapsado: boolean;
  anidada?: boolean;
  onNavegar?: () => void;
}) {
  const { titulo, ruta, icono: Icono } = entrada;
  const enlace = (
    <Link
      to={ruta}
      // La marca de activa la decide el menú (solo la entrada más específica), no el router.
      activeOptions={{ exact: true }}
      aria-current={activa ? 'page' : undefined}
      data-activa={activa ? 'true' : undefined}
      onClick={onNavegar}
      aria-label={colapsado ? titulo : undefined}
      className={cn(
        'flex h-10 items-center gap-3 rounded-md px-3 text-sm font-medium text-white outline-none',
        'hover:bg-sidebar-hover focus-visible:ring-[3px] focus-visible:ring-primary-400',
        colapsado && 'justify-center px-0',
        anidada && !colapsado && 'h-9 gap-2.5 pr-2 pl-3 text-primary-200 hover:text-white',
        // La pantalla actual, en ámbar: junto a la acción principal, el único uso del acento.
        activa &&
          'bg-sidebar-active font-bold text-sidebar-active-foreground hover:bg-brand-accent-hover hover:text-sidebar-active-foreground',
      )}
    >
      <Icono aria-hidden="true" className="size-4 shrink-0" />
      {colapsado ? null : <span className="truncate">{titulo}</span>}
    </Link>
  );
  return colapsado ? (
    <Tooltip>
      <TooltipTrigger asChild>{enlace}</TooltipTrigger>
      <TooltipContent side="right" sideOffset={6}>
        {titulo}
      </TooltipContent>
    </Tooltip>
  ) : (
    enlace
  );
}

function Navegacion({ colapsado, onNavegar }: { colapsado: boolean; onNavegar?: () => void }) {
  const { usuario } = useAuth();
  const pathname = useRouterState({ select: (estado) => estado.location.pathname });
  const idBase = useId();
  // Mientras deba cambiar la clave, el router solo deja estar en /cuenta: no se ofrece el menú.
  const bloqueado = debeCambiarClave(usuario);
  const { modulos } = useMisModulos();
  const menu = usuario && !bloqueado ? menuPara(usuario.rol, modulos) : [];
  const activa = entradaActivaDelMenu(menu, pathname);
  // Lo que el usuario abrió o cerró a mano; sin decisión, el grupo se abre solo si contiene la pantalla actual.
  const [manual, setManual] = useState<Record<string, boolean>>({});

  return (
    <nav
      aria-label="Principal"
      className="flex-1 overflow-y-auto px-2 py-3 [scrollbar-color:var(--primary-700)_transparent] [scrollbar-width:thin]"
    >
      {bloqueado && !colapsado ? (
        <p className="flex items-start gap-2 px-3 py-2 text-xs text-primary-200">
          <KeyRoundIcon aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
          Cambia tu contraseña para usar el menú.
        </p>
      ) : null}
      {menu.map((grupo, indice) => {
        const titulo = grupo.titulo;
        const contieneActiva = grupo.entradas.some((entrada) => entrada === activa);
        const enlaces = grupo.entradas.map((entrada) => (
          <li key={entrada.ruta}>
            <EnlaceMenu
              entrada={entrada}
              activa={entrada === activa}
              colapsado={colapsado}
              anidada={titulo !== undefined}
              onNavegar={onNavegar}
            />
          </li>
        ));
        // Entradas sueltas, o menú contraído a íconos: todo a la vista, con una línea entre grupos.
        if (!titulo || colapsado) {
          return (
            <div key={titulo ?? grupo.entradas[0]?.ruta} className={cn(indice > 0 && 'mt-1')}>
              {titulo && colapsado ? (
                <div aria-hidden="true" className="mx-2 my-2 border-t border-sidebar-border" />
              ) : null}
              <ul className="flex flex-col gap-0.5">{enlaces}</ul>
            </div>
          );
        }
        const abierto = manual[titulo] ?? contieneActiva;
        const GrupoIcono = grupo.icono;
        const panelId = `${idBase}-${titulo}`;
        return (
          <div key={titulo} className="mt-1">
            <button
              type="button"
              aria-expanded={abierto}
              aria-controls={panelId}
              onClick={() => setManual((previo) => ({ ...previo, [titulo]: !abierto }))}
              className={cn(
                'flex h-10 w-full items-center gap-3 rounded-md px-3 text-left text-sm text-white outline-none hover:bg-sidebar-hover focus-visible:ring-[3px] focus-visible:ring-primary-400',
                contieneActiva ? 'font-bold' : 'font-medium',
              )}
            >
              {GrupoIcono ? <GrupoIcono aria-hidden="true" className="size-4 shrink-0" /> : null}
              <span className="min-w-0 flex-1 truncate">{titulo}</span>
              {/* Grupo cerrado con la pantalla actual dentro: un punto ámbar avisa dónde está. */}
              {contieneActiva && !abierto ? (
                <span aria-hidden="true" className="size-1.5 rounded-full bg-brand-accent" />
              ) : null}
              <ChevronRightIcon
                aria-hidden="true"
                className={cn(
                  'size-4 shrink-0 text-sidebar-muted transition-transform duration-150',
                  abierto && 'rotate-90',
                )}
              />
            </button>
            <ul id={panelId} hidden={!abierto} className="mt-0.5 mb-1.5 ml-4 flex flex-col gap-0.5">
              {enlaces}
            </ul>
          </div>
        );
      })}
    </nav>
  );
}

/**
 * Iniciales del avatar: primera letra del primer y del último nombre. Solo cuentan las
 * letras (con tildes y ñ) y se ignoran las aclaraciones entre paréntesis: «Juan Pérez (demo)»
 * da «JP», no «J(».
 */
export function iniciales(nombre: string): string {
  const partes = nombre
    .replace(/\([^)]*\)?/g, ' ')
    .split(/\s+/)
    .map((parte) => parte.match(/\p{L}/u)?.[0] ?? '')
    .filter(Boolean);
  const primera = partes[0] ?? '';
  const segunda = partes.length > 1 ? (partes[partes.length - 1] ?? '') : '';
  return (primera + segunda).toLocaleUpperCase('es-PE') || '?';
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
            className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary-700 text-xs font-bold text-white"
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
        <DropdownMenuItem asChild>
          <Link to="/cuenta">
            <UserRoundIcon aria-hidden="true" />
            Mi cuenta
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem disabled={saliendo} onSelect={() => void salir()}>
          <LogOutIcon aria-hidden="true" />
          Cerrar sesión
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * La página. Con un formulario en pantalla completa encima queda invisible pero montada: al volver
 * conserva sus filtros y su desplazamiento.
 */
function Pagina() {
  const tapada = usePantallasAbiertas().length > 0;
  return (
    <div className={cn('h-full overflow-y-auto', tapada && 'invisible')}>
      <div className="mx-auto w-full max-w-[1600px] px-4 py-5 md:px-6 md:py-6">
        <Outlet />
      </div>
    </div>
  );
}

/**
 * Dónde está la persona: grupo del menú, pantalla y, si hay un formulario en pantalla completa
 * encima, su título. Sale del propio menú; las pantallas que cuelgan de otra enlazan a ella.
 */
function Ruta({ usuario }: { usuario: Usuario }) {
  const pathname = useRouterState({ select: (estado) => estado.location.pathname });
  const { modulos } = useMisModulos();
  const tituloDePagina = useTituloDePagina();
  const formulario = usePantallasAbiertas().at(-1);
  const menu = debeCambiarClave(usuario) ? [] : menuPara(usuario.rol, modulos);
  const entrada = entradaActivaDelMenu(menu, pathname);
  if (!entrada) return null;
  const grupo = menu.find((g) => g.entradas.includes(entrada))?.titulo;
  const enPantalla = pathname === entrada.ruta;
  // Lo que sigue a la entrada del menú: la ficha abierta y el formulario que la cubre.
  const siguientes = [enPantalla ? null : tituloDePagina, formulario?.titulo].filter(Boolean);
  const CLASE_ACTUAL = 'font-semibold text-foreground';
  return (
    <nav aria-label="Ruta" className="hidden min-w-0 md:block">
      <ol className="flex min-w-0 items-center text-sm whitespace-nowrap text-muted-foreground [&>li+li]:before:mx-2 [&>li+li]:before:content-['›']">
        {grupo ? <li className="shrink-0">{grupo}</li> : null}
        <li aria-current={siguientes.length === 0 ? 'page' : undefined} className="shrink-0">
          {enPantalla ? (
            <span className={cn(siguientes.length === 0 && CLASE_ACTUAL)}>{entrada.titulo}</span>
          ) : (
            <Link
              to={entrada.ruta}
              className="rounded-sm font-medium text-primary underline-offset-2 outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50"
            >
              {entrada.titulo}
            </Link>
          )}
        </li>
        {siguientes.map((titulo, indice) => {
          const ultimo = indice === siguientes.length - 1;
          return (
            <li
              key={titulo}
              aria-current={ultimo ? 'page' : undefined}
              className={cn('min-w-0 truncate', ultimo && CLASE_ACTUAL)}
            >
              {titulo}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/** Estructura de las pantallas con sesión: menú lateral, cabecera y contenido. */
export function AppShell() {
  const { usuario } = useAuth();
  const [colapsado, setColapsado] = useState(leerColapsado);
  const [menuMovil, setMenuMovil] = useState(false);
  const [contenedor, setContenedor] = useState<HTMLElement | null>(null);

  function alternarColapsado() {
    setColapsado((actual) => {
      guardarColapsado(!actual);
      return !actual;
    });
  }

  // Sin usuario no hay nada que mostrar: la guarda de la ruta ya está llevando a /login.
  if (!usuario) return null;

  return (
    <ProveedorTitulo>
      <ProveedorPantallas contenedor={contenedor}>
        <div className="flex h-dvh overflow-hidden bg-canvas">
          <a
            href="#contenido"
            className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-background focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:text-primary focus:shadow-md"
          >
            Saltar al contenido
          </a>

          <aside
            className={cn(
              'hidden shrink-0 flex-col bg-sidebar text-sidebar-foreground md:flex',
              colapsado ? 'w-14' : 'w-64',
            )}
          >
            <Marca colapsado={colapsado} />
            <Navegacion colapsado={colapsado} />
          </aside>

          <div className="flex min-w-0 flex-1 flex-col">
            <header className="flex h-14 shrink-0 items-center gap-2 border-b bg-canvas-header px-2 md:px-4">
              <Sheet open={menuMovil} onOpenChange={setMenuMovil}>
                <SheetTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="md:hidden"
                    aria-label="Abrir el menú"
                  >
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

              <Ruta usuario={usuario} />

              <div className="ml-auto flex items-center gap-1">
                {debeCambiarClave(usuario) ? null : <Campana rol={usuario.rol} />}
                <MenuUsuario usuario={usuario} />
              </div>
            </header>

            <main
              id="contenido"
              tabIndex={-1}
              className="relative min-h-0 flex-1 [--muted-foreground:var(--neutral-700)] outline-none"
            >
              <Pagina />
              {/* Formularios en pantalla completa: cubren la página; el último tapa a los anteriores. */}
              <div ref={setContenedor} className="contents [&>*:not(:last-child)]:invisible" />
            </main>
          </div>
        </div>
      </ProveedorPantallas>
    </ProveedorTitulo>
  );
}
