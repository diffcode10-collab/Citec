import { type RouterHistory, useRouter } from '@tanstack/react-router';
import { ArrowLeftIcon, LoaderCircleIcon } from 'lucide-react';
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

/**
 * Formulario en pantalla completa (REQ-163): los formularios con muchos datos ocupan toda el área
 * de trabajo en lugar de una ventana flotante. La pantalla de origen queda montada debajo, con sus
 * filtros y su desplazamiento, y se vuelve a ella con «Volver», «Cancelar» o el botón Atrás del
 * navegador. Si ya se escribió algo, salir pide confirmación. Los formularios cortos siguen en
 * `Dialog`.
 */

interface PantallaAbierta {
  id: string;
  titulo: string;
}

interface ZonaPantallas {
  contenedor: HTMLElement | null;
  abiertas: PantallaAbierta[];
  registrar: (pantalla: PantallaAbierta) => () => void;
}

const ContextoZona = createContext<ZonaPantallas | null>(null);
/** Cierra la pantalla que contiene al componente (pide confirmación si hay cambios). */
const ContextoCierre = createContext<{ cerrar: () => void; bloqueado: boolean } | null>(null);

/** Lo usa el marco de la aplicación: dice dónde se dibujan las pantallas y cuáles están abiertas. */
export function ProveedorPantallas({
  contenedor,
  children,
}: {
  contenedor: HTMLElement | null;
  children: ReactNode;
}) {
  const [abiertas, setAbiertas] = useState<PantallaAbierta[]>([]);
  const registrar = useCallback((pantalla: PantallaAbierta) => {
    setAbiertas((actuales) => [...actuales.filter((p) => p.id !== pantalla.id), pantalla]);
    return () => setAbiertas((actuales) => actuales.filter((p) => p.id !== pantalla.id));
  }, []);
  const zona = useMemo(
    () => ({ contenedor, abiertas, registrar }),
    [contenedor, abiertas, registrar],
  );
  return <ContextoZona value={zona}>{children}</ContextoZona>;
}

/** Pantallas abiertas encima de la página, de la primera a la última. */
export function usePantallasAbiertas(): PantallaAbierta[] {
  return useContext(ContextoZona)?.abiertas ?? [];
}

/** Ids de las pantallas abiertas en una entrada del historial. */
const pantallasDe = (estado: unknown): string[] =>
  (estado as { pantallas?: string[] } | undefined)?.pantallas ?? [];

/** Pantallas ya cerradas con un botón cuya entrada está por retirarse: id → temporizador. */
const porRetirar = new Map<string, number>();

/**
 * Cada pantalla es una entrada del historial: «Atrás» la cierra en vez de salir de la página. Al
 * cerrarla con un botón se retira su entrada; si en ese momento se abre otra, la nueva la ocupa.
 */
function useEntradaDeHistorial({
  historial,
  id,
  hayCambios,
  enviando,
  alVolver,
  alIntentarSalir,
}: {
  historial: RouterHistory | undefined;
  id: string;
  hayCambios: boolean;
  enviando: boolean;
  /** El navegador ya salió de la pantalla. */
  alVolver: () => void;
  /** Hay cambios sin guardar y alguien navega: resuelve `true` si acepta perderlos. */
  alIntentarSalir: () => Promise<boolean>;
}) {
  const actual = useRef({ hayCambios, enviando, alVolver, alIntentarSalir });
  useLayoutEffect(() => {
    actual.current = { hayCambios, enviando, alVolver, alIntentarSalir };
  });

  useEffect(() => {
    if (!historial) return;
    const abiertas = pantallasDe(historial.location.state);
    const ultima = abiertas.at(-1);
    const libre = ultima !== undefined && porRetirar.has(ultima);
    if (libre) {
      window.clearTimeout(porRetirar.get(ultima));
      porRetirar.delete(ultima);
    }
    // El modo estricto monta dos veces: la entrada del primer montaje (`ultima === id`) se aprovecha.
    if (!abiertas.includes(id)) {
      const { href } = historial.location;
      const opciones = { ignoreBlocker: true };
      if (libre) historial.replace(href, { pantallas: [...abiertas.slice(0, -1), id] }, opciones);
      else historial.push(href, { pantallas: [...abiertas, id] }, opciones);
    }
    const dejarDeEscuchar = historial.subscribe(({ location, action }) => {
      if (action.type === 'PUSH' || action.type === 'REPLACE') return;
      if (!pantallasDe(location.state).includes(id)) actual.current.alVolver();
    });
    return () => {
      dejarDeEscuchar();
      // Si al cerrar se navegó a otra página, la entrada actual ya no es esta y no se toca.
      const temporizador = window.setTimeout(() => {
        porRetirar.delete(id);
        if (pantallasDe(historial.location.state).at(-1) === id) {
          historial.back({ ignoreBlocker: true });
        }
      });
      porRetirar.set(id, temporizador);
    };
  }, [historial, id]);

  useEffect(() => {
    if (!historial || !hayCambios) return;
    return historial.block({
      enableBeforeUnload: () => !actual.current.enviando,
      blockerFn: async ({ currentLocation, nextLocation, action }) => {
        // Al guardar, la propia pantalla navega; un filtro de la misma página no la cierra.
        if (actual.current.enviando) return false;
        if (action === 'REPLACE' && nextLocation.pathname === currentLocation.pathname)
          return false;
        return !(await actual.current.alIntentarSalir());
      },
    });
  }, [historial, hayCambios]);
}

/** Quién abrió la pantalla; si fue una opción de un menú, el botón que lo despliega. */
function origenDelFoco(): HTMLElement | null {
  const activo = document.activeElement;
  const menu = activo?.closest('[role="menu"]');
  const boton = menu?.getAttribute('aria-labelledby');
  const elemento = boton ? document.getElementById(boton) : activo;
  return elemento instanceof HTMLElement && elemento !== document.body ? elemento : null;
}

/** Foco por devolver al elemento que abrió la pantalla que se acaba de cerrar. */
let regreso: { origen: HTMLElement | null; cuadro: number } | null = null;

/** Devuelve el foco cuando la página vuelve a verse: mientras está oculta no puede recibirlo. */
function devolverFoco(origen: HTMLElement | null, intentos = 20) {
  const cuadro = requestAnimationFrame(() => {
    regreso = null;
    if (!origen?.isConnected || document.activeElement !== document.body) return;
    origen.focus({ preventScroll: true });
    if (document.activeElement !== origen && intentos > 0) devolverFoco(origen, intentos - 1);
  });
  regreso = { origen, cuadro };
}

/** Lo que la persona ve elegido o escrito, para saber si un botón cambió algún dato. */
function datosALaVista(zona: HTMLElement): string {
  const campos = zona.querySelectorAll('input, select, textarea, [aria-pressed], [aria-checked]');
  return Array.from(campos, (campo) => {
    if (campo instanceof HTMLInputElement) return `${campo.checked}${campo.value}`;
    if (campo instanceof HTMLSelectElement || campo instanceof HTMLTextAreaElement)
      return campo.value;
    return `${campo.ariaPressed}${campo.ariaChecked}`;
  }).join('\n');
}

export function PantallaFormulario({
  titulo,
  descripcion,
  datos,
  onCerrar,
  bloqueado = false,
  hayCambios: cambiosInformados,
  className,
  children,
}: {
  titulo: string;
  descripcion?: ReactNode;
  /** Datos de referencia a la derecha del título (fecha límite, estado…). */
  datos?: ReactNode;
  onCerrar: () => void;
  /** Mientras se envía no se puede salir. */
  bloqueado?: boolean;
  /**
   * Si hay algo sin guardar. Solo para los formularios que siguen abiertos después de guardar: el
   * resto no lo pasa y la pantalla lo detecta sola.
   */
  hayCambios?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const id = useId();
  const zona = useContext(ContextoZona);
  const historial = useRouter({ warn: false })?.history as RouterHistory | undefined;
  const tituloRef = useRef<HTMLHeadingElement>(null);
  // Solo cuentan los cambios que siguen a un gesto de la persona, no los que llegan de la API.
  const interactuo = useRef(false);
  const [detectados, setDetectados] = useState(false);
  const hayCambios = cambiosInformados ?? detectados;
  const [salida, setSalida] = useState<((salir: boolean) => void) | null>(null);

  const registrar = zona?.registrar;
  useLayoutEffect(() => registrar?.({ id, titulo }), [registrar, id, titulo]);

  useLayoutEffect(() => {
    // Si otra pantalla se cerró en este mismo cuadro (o es el segundo montaje del modo estricto),
    // se hereda su origen: el suyo ya no existe.
    if (regreso) cancelAnimationFrame(regreso.cuadro);
    const origen = regreso ? regreso.origen : origenDelFoco();
    regreso = null;
    // Si se abrió desde un menú, este suelta el foco recién cuando termina de cerrarse.
    let cuadro = 0;
    const sostener = (intentos: number) => {
      if (document.activeElement === document.body || intentos === 30)
        tituloRef.current?.focus({ preventScroll: true });
      if (intentos > 0) cuadro = requestAnimationFrame(() => sostener(intentos - 1));
    };
    sostener(30);
    return () => {
      cancelAnimationFrame(cuadro);
      devolverFoco(origen);
    };
  }, []);

  const preguntar = useCallback(
    () => new Promise<boolean>((resolver) => setSalida(() => resolver)),
    [],
  );
  const responder = (salir: boolean) => {
    salida?.(salir);
    setSalida(null);
  };

  const onCerrarRef = useRef(onCerrar);
  useLayoutEffect(() => {
    onCerrarRef.current = onCerrar;
  });
  useEntradaDeHistorial({
    historial,
    id,
    hayCambios,
    enviando: bloqueado,
    alVolver: () => onCerrarRef.current(),
    alIntentarSalir: preguntar,
  });

  const cerrar = useCallback(() => {
    if (bloqueado) return;
    if (!hayCambios) onCerrarRef.current();
    else void preguntar().then((salir) => (salir ? onCerrarRef.current() : undefined));
  }, [bloqueado, hayCambios, preguntar]);
  const cierre = useMemo(() => ({ cerrar, bloqueado }), [cerrar, bloqueado]);

  const tituloId = `${id}-titulo`;
  const marcarGesto = () => {
    interactuo.current = true;
  };
  const pantalla = (
    <section
      aria-labelledby={tituloId}
      data-slot="pantalla-formulario"
      onPointerDownCapture={marcarGesto}
      onKeyDownCapture={marcarGesto}
      onChangeCapture={() => {
        if (interactuo.current) setDetectados(true);
      }}
      // Un botón no emite `change`, pero puede cambiar datos: elegir un día, mover todas las fechas.
      onClickCapture={({ currentTarget }) => {
        if (detectados) return;
        const antes = datosALaVista(currentTarget);
        requestAnimationFrame(() => {
          if (currentTarget.isConnected && datosALaVista(currentTarget) !== antes)
            setDetectados(true);
        });
      }}
      className={cn(
        zona?.contenedor &&
          'absolute inset-0 flex flex-col overflow-y-auto bg-canvas [scroll-padding-block:1rem_6rem]',
      )}
    >
      <div
        className={cn(
          'mx-auto flex w-full max-w-[1600px] flex-1 flex-col px-4 pt-5 md:px-6 md:pt-6',
          className,
        )}
      >
        <header className="mb-5 flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
          <div className="flex min-w-0 items-start gap-2">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="-ml-2 shrink-0"
              aria-label="Volver"
              disabled={bloqueado}
              onClick={cerrar}
            >
              <ArrowLeftIcon aria-hidden="true" />
            </Button>
            <div className="min-w-0">
              <h1
                ref={tituloRef}
                id={tituloId}
                tabIndex={-1}
                className="text-[1.375rem] leading-9 font-semibold outline-none"
              >
                {titulo}
              </h1>
              {descripcion ? (
                <div className="max-w-[80ch] text-sm text-muted-foreground">{descripcion}</div>
              ) : null}
            </div>
          </div>
          {datos ? <div className="flex flex-wrap items-center gap-2">{datos}</div> : null}
        </header>
        <ContextoCierre value={cierre}>{children}</ContextoCierre>
      </div>
      <ConfirmDialog
        abierto={salida !== null}
        onAbiertoChange={(abierto) => (abierto ? undefined : responder(false))}
        titulo="¿Salir sin guardar?"
        descripcion="Lo que escribiste en este formulario se pierde."
        textoConfirmar="Salir sin guardar"
        textoCancelar="Seguir editando"
        destructivo
        onConfirmar={() => responder(true)}
      />
    </section>
  );

  return zona?.contenedor ? createPortal(pantalla, zona.contenedor) : pantalla;
}

/** Clases del `<form>` de una pantalla: llena el alto para que la barra quede siempre abajo. */
export const FORMULARIO_PANTALLA = 'flex flex-1 flex-col gap-5';

/** Bloque del formulario con su título. */
export function SeccionFormulario({
  titulo,
  descripcion,
  acciones,
  className,
  children,
}: {
  titulo: string;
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
        'flex min-w-0 flex-col gap-4 sombra-tarjeta rounded-lg border bg-card p-4 text-card-foreground md:p-5',
        className,
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <h2 id={id} className="text-base leading-snug font-semibold">
            {titulo}
          </h2>
          {descripcion ? (
            <p className="mt-0.5 text-sm text-muted-foreground">{descripcion}</p>
          ) : null}
        </div>
        {acciones}
      </div>
      {children}
    </section>
  );
}

/**
 * Barra inferior de la pantalla, siempre a la vista: un resumen de lo que se va a guardar, el botón
 * para salir y la acción principal (`submit` del formulario).
 */
export function BarraAcciones({
  textoConfirmar,
  textoCancelar = 'Cancelar',
  enviando = false,
  deshabilitado = false,
  resumen,
  children,
}: {
  textoConfirmar: ReactNode;
  textoCancelar?: string;
  enviando?: boolean;
  deshabilitado?: boolean;
  /** Lo elegido hasta ahora, en pocas palabras. En celular no se muestra. */
  resumen?: ReactNode;
  /** Otros botones, antes de la acción principal. */
  children?: ReactNode;
}) {
  const cierre = useContext(ContextoCierre);
  return (
    <div
      data-slot="barra-acciones"
      className="sticky bottom-0 z-10 -mx-4 mt-auto flex flex-wrap items-center justify-between gap-x-6 gap-y-2 bg-primary-900 px-4 py-3 text-white md:-mx-6 md:px-6 min-[1600px]:rounded-t-lg"
    >
      <div className="hidden min-w-0 flex-wrap items-center gap-x-6 gap-y-1 text-sm sm:flex">
        {resumen}
      </div>
      <div className="flex w-full gap-2.5 *:flex-1 sm:ml-auto sm:w-auto sm:*:flex-none">
        <Button
          type="button"
          variant="sobre-azul"
          disabled={enviando || cierre?.bloqueado}
          onClick={cierre?.cerrar}
        >
          {textoCancelar}
        </Button>
        {children}
        <Button type="submit" variant="principal" disabled={enviando || deshabilitado}>
          {enviando ? <LoaderCircleIcon className="animate-spin" aria-hidden="true" /> : null}
          {textoConfirmar}
        </Button>
      </div>
    </div>
  );
}
