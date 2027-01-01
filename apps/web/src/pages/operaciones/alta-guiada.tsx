import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import {
  errorCodigoActa,
  leerCodigoActa,
  normalizarCodigoActa,
  tanquePorIdentificador,
} from '@citec/shared';
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  CheckIcon,
  FileUpIcon,
  InfoIcon,
  LoaderCircleIcon,
  PlusIcon,
  SearchIcon,
  TriangleAlertIcon,
  XIcon,
} from 'lucide-react';
import { useId, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { toast } from 'sonner';
import { SinFechaLimiteBadge } from '@/components/estado-badge';
import { PageHeader } from '@/components/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { api, mensajeDeError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import {
  useActividades,
  useBases,
  useCatalogoItems,
  type ActividadRef,
  type RefCatalogo,
} from '@/lib/datos';
import { formatearCantidad, formatearFecha, formatearTarifa, hoyISO } from '@/lib/formato';
import { puedeAdministrar } from '@/lib/permisos';
import { cn } from '@/lib/utils';
import {
  DialogoInstalacion,
  DialogoTanque,
  type InstalacionBase,
  type Tanque,
} from '@/pages/maestros/instalaciones';

/**
 * Módulo Operaciones (REQ-052): alta guiada del servicio.
 * Instalación → actividades principales → códigos de acta → actividades secundarias → fichas.
 * Se arma una ficha (prevalorización en BORRADOR) por código de acta, todas en una sola
 * operación: si una falla, no se crea ninguna. El estado del asistente vive en este componente.
 */

// ───────────── Contratos de la API ─────────────

interface InstalacionDetalle extends InstalacionBase {
  tanques: Tanque[];
}

interface PaginaInstalaciones {
  total: number;
  datos: (InstalacionBase & { tanquesActivos: number })[];
}

interface TanqueRef {
  id: number;
  serie: string;
  capacidadGal: string;
}

interface ActaSinFicha {
  servicioId: number;
  codigoActa: string;
  estado: string;
  fechaLimite: string | null;
  base: RefCatalogo;
  baseSugerida: RefCatalogo | null;
  identificador: string | null;
  tanque: TanqueRef | null;
  tanqueSugerido: boolean;
}

interface GrupoActas {
  actividad: { id: number; codigo: string; nombre: string; usaSerieTanque: boolean };
  actas: ActaSinFicha[];
}

interface PartidaPropuesta {
  partidaId: number;
  codigo: string;
  descripcion: string;
  unidad: string | null;
  obligatoria: boolean;
  cantidadPropuesta: string;
  tarifaVigente: { monto: string; moneda: string } | null;
}

interface AyudaMemoria {
  grupos: { capacidadGal: string | null; tanques: number }[];
  partidas: PartidaPropuesta[];
}

interface FichaCreada {
  servicioId: number;
  versionId: number;
  codigoActa: string;
}

// ───────────── Estado del asistente ─────────────

const PASOS = [
  'Instalación',
  'Actividades principales',
  'Códigos de acta',
  'Actividades secundarias',
  'Confirmar',
] as const;

/** Acta pegada a mano (aún no existe el servicio). */
interface ActaManual {
  clave: string;
  codigoActa: string;
  actividadId: number;
  baseId: number;
  tanqueId: number | null;
  /** Opcional (REQ-054): Solgas puede asignar el acta sin fecha límite. */
  fechaLimite: string | null;
}

/** Acta elegida en el paso 3, ya sea importada (con `servicioId`) o pegada a mano. */
interface ActaElegida {
  clave: string;
  codigoActa: string;
  actividad: ActividadRef;
  servicioId: number | null;
  tanque: TanqueRef | null;
  /** El servicio existente aún no guarda el tanque: se envía el elegido. */
  enviarTanque: boolean;
  base: RefCatalogo | null;
  fechaLimite: string | null;
  manual: ActaManual | null;
}

interface EstadoPartida {
  marcada: boolean;
  cantidad: string;
}

const SIN_TANQUE = '__sin__';
const CANTIDAD = /^\d{1,8}(\.\d{1,4})?$/;

const claveExistente = (servicioId: number) => `s${servicioId}`;

function cantidadValida(texto: string): boolean {
  return CANTIDAD.test(texto.trim()) && Number(texto) > 0;
}

function textoTanque(tanque: TanqueRef): string {
  return `${tanque.serie} (${formatearCantidad(tanque.capacidadGal)} gal)`;
}

// ───────────── Piezas de presentación ─────────────

function IndicadorPasos({ actual }: { actual: number }) {
  return (
    <nav aria-label="Pasos del alta guiada" className="mb-6">
      <ol className="flex flex-wrap gap-x-2 gap-y-2 text-sm">
        {PASOS.map((titulo, indice) => {
          const estado = indice < actual ? 'hecho' : indice === actual ? 'actual' : 'pendiente';
          return (
            <li
              key={titulo}
              aria-current={estado === 'actual' ? 'step' : undefined}
              className={cn(
                'flex items-center gap-2 rounded-full border py-1 pr-3 pl-1',
                estado !== 'actual' && 'pr-1 sm:pr-3',
                estado === 'actual' && 'border-primary bg-primary-50 font-medium text-foreground',
                estado === 'hecho' && 'border-border text-foreground',
                estado === 'pendiente' && 'border-border text-muted-foreground',
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  'cifras grid size-6 place-items-center rounded-full text-xs',
                  estado === 'actual' && 'bg-primary text-primary-foreground',
                  estado === 'hecho' && 'bg-exito-fondo text-exito',
                  estado === 'pendiente' && 'bg-muted',
                )}
              >
                {estado === 'hecho' ? <CheckIcon className="size-3.5" /> : indice + 1}
              </span>
              {/* En pantallas angostas solo se ve el título del paso actual. */}
              <span className={cn(estado !== 'actual' && 'sr-only sm:not-sr-only')}>
                {titulo}
                {estado === 'hecho' ? <span className="sr-only"> (completado)</span> : null}
              </span>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/** Fecha límite del acta o, si Solgas no la asignó (REQ-054), la marca «Sin fecha límite». */
function FechaLimite({ fecha }: { fecha: string | null }) {
  return fecha ? <span>Límite {formatearFecha(fecha)}</span> : <SinFechaLimiteBadge />;
}

function Aviso({
  tono,
  children,
}: {
  tono: 'info' | 'advertencia' | 'error';
  children: ReactNode;
}) {
  const Icono = tono === 'info' ? InfoIcon : TriangleAlertIcon;
  return (
    <p
      role={tono === 'error' ? 'alert' : 'status'}
      className={cn(
        'flex gap-1.5 rounded-md px-3 py-2 text-sm',
        tono === 'info' && 'bg-info-fondo text-info',
        tono === 'advertencia' && 'bg-advertencia-fondo text-advertencia',
        tono === 'error' && 'bg-error-fondo text-error',
      )}
    >
      <Icono aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <span>{children}</span>
    </p>
  );
}

/** Casilla nativa con su etiqueta a la derecha (contenido rico permitido). */
function Casilla({
  id,
  marcada,
  onCambiar,
  children,
  className,
  disabled,
}: {
  id: string;
  marcada: boolean;
  onCambiar: (marcada: boolean) => void;
  children: ReactNode;
  className?: string;
  disabled?: boolean;
}) {
  return (
    <div className={cn('flex items-start gap-3', className)}>
      <input
        id={id}
        type="checkbox"
        checked={marcada}
        disabled={disabled}
        onChange={(evento) => onCambiar(evento.target.checked)}
        className="mt-0.5 size-4 shrink-0 accent-primary"
      />
      <label htmlFor={id} className="min-w-0 flex-1 text-sm">
        {children}
      </label>
    </div>
  );
}

function Seccion({
  titulo,
  descripcion,
  acciones,
  children,
}: {
  titulo: ReactNode;
  descripcion?: ReactNode;
  acciones?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="sombra-tarjeta rounded-lg border bg-card">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b px-4 py-3">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold">{titulo}</h3>
          {descripcion ? (
            <p className="mt-0.5 text-sm text-muted-foreground">{descripcion}</p>
          ) : null}
        </div>
        {acciones}
      </header>
      <div className="flex flex-col gap-3 px-4 py-3">{children}</div>
    </section>
  );
}

// ───────────── Paso 1: instalación ─────────────

function PasoInstalacion({
  elegida,
  onElegir,
  onNueva,
}: {
  elegida: InstalacionDetalle | null;
  onElegir: (id: number) => void;
  onNueva: () => void;
}) {
  const idBusqueda = useId();
  const [texto, setTexto] = useState('');
  const [buscado, setBuscado] = useState<string | null>(null);
  const consulta = useQuery({
    queryKey: ['instalaciones', { q: buscado, activo: true, alta: true }],
    queryFn: () =>
      api.get<PaginaInstalaciones>('/instalaciones', {
        query: { q: buscado ?? undefined, activo: true, porPagina: 20 },
      }),
    enabled: buscado !== null,
  });

  function buscar(evento: FormEvent) {
    evento.preventDefault();
    setBuscado(texto.trim());
  }

  const resultados = consulta.data?.datos ?? [];

  return (
    <div className="flex flex-col gap-4">
      <search>
        <form onSubmit={buscar} className="flex flex-wrap items-end gap-2">
          <div className="flex min-w-64 flex-1 flex-col gap-1.5">
            <Label htmlFor={idBusqueda}>N.° de instalación o razón social</Label>
            <Input
              id={idBusqueda}
              type="search"
              value={texto}
              onChange={(evento) => setTexto(evento.target.value)}
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="search"
            />
          </div>
          <Button type="submit" variant="outline">
            <SearchIcon aria-hidden="true" />
            Buscar
          </Button>
          <Button type="button" variant="outline" onClick={onNueva}>
            <PlusIcon aria-hidden="true" />
            Nueva instalación
          </Button>
        </form>
      </search>

      {buscado === null ? null : consulta.isLoading ? (
        <div className="flex flex-col gap-2" aria-busy="true">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
        </div>
      ) : consulta.isError ? (
        <Aviso tono="error">
          No se pudo buscar la instalación: {mensajeDeError(consulta.error)}
        </Aviso>
      ) : resultados.length === 0 ? (
        <Aviso tono="info">
          No hay instalaciones activas que coincidan con «{buscado}». Revisa el número o créala con
          «Nueva instalación».
        </Aviso>
      ) : (
        <fieldset className="flex flex-col gap-1">
          <legend className="mb-2 text-sm font-medium">
            Resultados ({consulta.data?.total ?? resultados.length})
          </legend>
          <ul className="divide-y rounded-md border bg-card">
            {resultados.map((instalacion) => (
              <li key={instalacion.id}>
                <label className="flex cursor-pointer items-center gap-3 px-3 py-2.5 hover:bg-muted">
                  <input
                    type="radio"
                    name="instalacion"
                    value={instalacion.id}
                    checked={elegida?.id === instalacion.id}
                    onChange={() => onElegir(instalacion.id)}
                    className="size-4 accent-primary"
                  />
                  <span className="cifras w-28 shrink-0 font-medium">{instalacion.numero}</span>
                  <span className="min-w-0 flex-1 truncate text-sm">{instalacion.razonSocial}</span>
                  <span className="hidden text-sm text-muted-foreground sm:inline">
                    {instalacion.base.nombre} · {instalacion.tanquesActivos}{' '}
                    {instalacion.tanquesActivos === 1 ? 'tanque' : 'tanques'}
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </fieldset>
      )}

      {elegida ? (
        <div className="rounded-md border border-primary bg-primary-50 px-3 py-2.5" role="status">
          <p className="text-sm">
            Instalación elegida: <span className="cifras font-medium">{elegida.numero}</span> ·{' '}
            {elegida.razonSocial} · Base {elegida.base.nombre}
          </p>
          <p className="mt-0.5 text-sm text-muted-foreground">
            Tanques activos:{' '}
            {elegida.tanques.filter((t) => t.activo).length === 0
              ? 'ninguno'
              : elegida.tanques
                  .filter((t) => t.activo)
                  .map(textoTanque)
                  .join(', ')}
          </p>
        </div>
      ) : null}
    </div>
  );
}

// ───────────── Paso 2: actividades principales ─────────────

function PasoActividades({
  actividades,
  grupos,
  marcadas,
  onCambiar,
  cargando,
}: {
  actividades: ActividadRef[];
  grupos: GrupoActas[];
  marcadas: Set<number>;
  onCambiar: (marcadas: Set<number>) => void;
  cargando: boolean;
}) {
  const todas = actividades.length > 0 && actividades.every((a) => marcadas.has(a.id));
  const pendientes = (id: number) => grupos.find((g) => g.actividad.id === id)?.actas.length ?? 0;

  if (cargando) {
    return (
      <div className="flex flex-col gap-2" aria-busy="true">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-8 w-full max-w-md" />
        ))}
      </div>
    );
  }

  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="mb-1 text-sm text-muted-foreground">
        Marca una, varias o todas. Entre paréntesis, cuántas actas importadas de esta instalación
        aún no tienen ficha: son las que faltan registrar.
      </legend>
      <Casilla
        id="actividad-todas"
        marcada={todas}
        onCambiar={(valor) => onCambiar(new Set(valor ? actividades.map((a) => a.id) : []))}
        className="border-b pb-3"
      >
        <span className="font-medium">Todas las actividades</span>
      </Casilla>
      <div className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
        {actividades.map((actividad) => {
          const n = pendientes(actividad.id);
          return (
            <Casilla
              key={actividad.id}
              id={`actividad-${actividad.id}`}
              marcada={marcadas.has(actividad.id)}
              onCambiar={(valor) => {
                const nuevas = new Set(marcadas);
                if (valor) nuevas.add(actividad.id);
                else nuevas.delete(actividad.id);
                onCambiar(nuevas);
              }}
            >
              {actividad.nombre}{' '}
              <span className={cn('cifras', n === 0 && 'text-muted-foreground')}>
                ({n} por registrar)
              </span>
            </Casilla>
          );
        })}
      </div>
    </fieldset>
  );
}

// ───────────── Paso 3: códigos de acta ─────────────

/** Selector del tanque de un acta, con el botón para registrar uno nuevo. */
function SelectorTanque({
  id,
  tanques,
  valor,
  onCambiar,
  opcional,
  serieDelActa,
  onRegistrar,
  invalido = false,
}: {
  id: string;
  tanques: Tanque[];
  valor: number | null;
  onCambiar: (tanqueId: number | null) => void;
  opcional: boolean;
  serieDelActa: string | null;
  onRegistrar: (serie: string) => void;
  /** Solo tras intentar avanzar: no se marca el error antes de que el usuario actúe. */
  invalido?: boolean;
}) {
  const activos = tanques.filter((t) => t.activo);
  return (
    <div className="flex flex-wrap items-end gap-2">
      <div className="flex min-w-56 flex-col gap-1.5">
        <Label htmlFor={id}>Tanque{opcional ? ' (opcional)' : ''}</Label>
        <Select
          value={valor === null ? SIN_TANQUE : String(valor)}
          onValueChange={(nuevo) => onCambiar(nuevo === SIN_TANQUE ? null : Number(nuevo))}
        >
          <SelectTrigger id={id} className="w-full" aria-invalid={invalido || undefined}>
            <SelectValue placeholder="Elige el tanque" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={SIN_TANQUE}>
              {opcional ? 'Todos los de la instalación' : 'Sin elegir'}
            </SelectItem>
            {activos.map((tanque) => (
              <SelectItem key={tanque.id} value={String(tanque.id)}>
                {textoTanque(tanque)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="mb-0.5"
        onClick={() => onRegistrar(serieDelActa ?? '')}
      >
        <PlusIcon aria-hidden="true" />
        {serieDelActa ? `Registrar tanque ${serieDelActa}` : 'Registrar tanque'}
      </Button>
    </div>
  );
}

/** Formulario para pegar un código de acta a mano en una actividad. */
function FormularioActaManual({
  actividad,
  instalacion,
  bases,
  ocupados,
  onAgregar,
  onRegistrarTanque,
}: {
  actividad: ActividadRef;
  instalacion: InstalacionDetalle;
  bases: RefCatalogo[];
  ocupados: Set<string>;
  onAgregar: (acta: Omit<ActaManual, 'clave'>) => void;
  onRegistrarTanque: (serie: string, alGuardar: (tanque: Tanque) => void) => void;
}) {
  const prefijo = useId();
  const [codigo, setCodigo] = useState('');
  const [baseId, setBaseId] = useState<number | null>(null);
  const [tanqueId, setTanqueId] = useState<number | null>(null);
  const [tanqueManual, setTanqueManual] = useState(false);
  const [fechaLimite, setFechaLimite] = useState('');
  const [errores, setErrores] = useState<Partial<Record<'codigo' | 'base' | 'tanque', string>>>({});
  const refCodigo = useRef<HTMLInputElement>(null);

  const activos = instalacion.tanques.filter((t) => t.activo);
  const lectura = leerCodigoActa(codigo);
  const baseDelActa = lectura ? (bases.find((b) => b.codigo === lectura.base) ?? null) : null;
  const tanqueDelActa = lectura ? tanquePorIdentificador(lectura.identificador, activos) : null;
  // La base y el tanque siguen a lo leído del código hasta que el usuario los cambie.
  const baseEfectiva = baseId ?? baseDelActa?.id ?? instalacion.baseId;
  const tanqueEfectivo = tanqueManual ? tanqueId : (tanqueDelActa?.id ?? tanqueId);
  // El acta indica una serie que no está registrada en la instalación.
  const serieSinRegistrar =
    actividad.usaSerieTanque &&
    lectura &&
    !tanqueDelActa &&
    lectura.identificador !== instalacion.numero
      ? lectura.identificador
      : null;

  function agregar() {
    const normalizado = normalizarCodigoActa(codigo);
    const nuevos: typeof errores = {};
    const errorCodigo = errorCodigoActa(normalizado);
    if (errorCodigo) nuevos.codigo = errorCodigo;
    else if (ocupados.has(normalizado)) nuevos.codigo = 'Ese código de acta ya está en la lista';
    if (!baseEfectiva) nuevos.base = 'Elige la base del servicio';
    if (actividad.usaSerieTanque && tanqueEfectivo === null) {
      nuevos.tanque = serieSinRegistrar
        ? `Registra el tanque ${serieSinRegistrar} con su capacidad: la ayuda memoria depende de ella`
        : 'Esta actividad se hace sobre un tanque: elígelo o regístralo';
    }
    setErrores(nuevos);
    if (Object.keys(nuevos).length > 0) {
      if (nuevos.codigo) refCodigo.current?.focus();
      return;
    }
    onAgregar({
      codigoActa: normalizado,
      actividadId: actividad.id,
      baseId: baseEfectiva,
      tanqueId: tanqueEfectivo,
      fechaLimite: fechaLimite || null,
    });
    setCodigo('');
    setBaseId(null);
    setTanqueId(null);
    setTanqueManual(false);
    setFechaLimite('');
  }

  const id = (campo: string) => `${prefijo}-${campo}`;

  return (
    <fieldset className="flex flex-col gap-3 rounded-md border bg-card border-dashed px-3 py-3">
      <legend className="px-1 text-sm font-medium">Agregar un código de acta a mano</legend>
      <div className="grid gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)]">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={id('codigo')}>Código de acta de Solgas</Label>
          <Input
            ref={refCodigo}
            id={id('codigo')}
            value={codigo}
            onChange={(evento) => {
              setCodigo(evento.target.value);
              if (errores.codigo) setErrores({ ...errores, codigo: undefined });
            }}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="characters"
            spellCheck={false}
            maxLength={80}
            aria-invalid={errores.codigo ? true : undefined}
            aria-describedby={errores.codigo ? id('codigo-error') : undefined}
            className="cifras"
          />
          {errores.codigo ? (
            <p id={id('codigo-error')} className="text-xs text-error">
              {errores.codigo}
            </p>
          ) : null}
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={id('base')}>
            Base{baseDelActa && baseId === null ? ' (del acta)' : ''}
          </Label>
          <Select value={String(baseEfectiva)} onValueChange={(valor) => setBaseId(Number(valor))}>
            <SelectTrigger id={id('base')} className="w-full">
              <SelectValue placeholder="Elige la base" />
            </SelectTrigger>
            <SelectContent>
              {bases.map((base) => (
                <SelectItem key={base.id} value={String(base.id)}>
                  {base.nombre}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={id('fecha')}>Fecha límite</Label>
          <Input
            id={id('fecha')}
            type="date"
            min={hoyISO()}
            value={fechaLimite}
            onChange={(evento) => setFechaLimite(evento.target.value)}
            aria-describedby={id('fecha-ayuda')}
          />
          <p id={id('fecha-ayuda')} className="text-xs text-muted-foreground">
            Opcional. Complétala cuando Solgas la confirme.
          </p>
        </div>
      </div>
      <SelectorTanque
        id={id('tanque')}
        tanques={instalacion.tanques}
        valor={tanqueEfectivo}
        opcional={!actividad.usaSerieTanque}
        serieDelActa={serieSinRegistrar}
        invalido={Boolean(errores.tanque)}
        onCambiar={(nuevo) => {
          setTanqueManual(true);
          setTanqueId(nuevo);
          if (errores.tanque) setErrores({ ...errores, tanque: undefined });
        }}
        onRegistrar={(serie) =>
          onRegistrarTanque(serie, (tanque) => {
            setTanqueManual(true);
            setTanqueId(tanque.id);
            setErrores((previos) => ({ ...previos, tanque: undefined }));
          })
        }
      />
      {serieSinRegistrar && !errores.tanque ? (
        <Aviso tono="advertencia">
          La serie {serieSinRegistrar} del acta no está registrada en la instalación. Regístrala con
          su capacidad: la ayuda memoria depende de ella.
        </Aviso>
      ) : null}
      {errores.tanque ? <Aviso tono="error">{errores.tanque}</Aviso> : null}
      <div>
        <Button type="button" variant="outline" size="sm" onClick={agregar}>
          <PlusIcon aria-hidden="true" />
          Agregar acta
        </Button>
      </div>
    </fieldset>
  );
}

function PasoActas({
  instalacion,
  actividades,
  grupos,
  bases,
  elegidas,
  onAlternar,
  tanques,
  onTanque,
  manuales,
  onAgregarManual,
  onQuitarManual,
  onRegistrarTanque,
  errores,
}: {
  instalacion: InstalacionDetalle;
  actividades: ActividadRef[];
  grupos: GrupoActas[];
  bases: RefCatalogo[];
  elegidas: Set<number>;
  onAlternar: (servicioId: number, marcada: boolean) => void;
  tanques: Record<number, number | null>;
  onTanque: (servicioId: number, tanqueId: number | null) => void;
  manuales: ActaManual[];
  onAgregarManual: (acta: Omit<ActaManual, 'clave'>) => void;
  onQuitarManual: (clave: string) => void;
  onRegistrarTanque: (serie: string, alGuardar: (tanque: Tanque) => void) => void;
  errores: Record<string, string>;
}) {
  // Actividades con el formulario «a mano» abierto (sin actas importadas se abre solo).
  const [abiertos, setAbiertos] = useState<Set<number>>(new Set());
  const ocupados = new Set([
    ...grupos.flatMap((g) => g.actas.map((a) => a.codigoActa)),
    ...manuales.map((m) => m.codigoActa),
  ]);
  return (
    <div className="flex flex-col gap-4">
      {actividades.map((actividad) => {
        const actas = grupos.find((g) => g.actividad.id === actividad.id)?.actas ?? [];
        const propias = manuales.filter((m) => m.actividadId === actividad.id);
        const error = errores[`actividad-${actividad.id}`];
        return (
          <Seccion
            key={actividad.id}
            titulo={actividad.nombre}
            descripcion={
              actas.length === 0
                ? 'No hay actas importadas sin ficha para esta actividad: agrega el código a mano.'
                : 'Elige las actas importadas o agrega un código a mano.'
            }
          >
            {error ? <Aviso tono="error">{error}</Aviso> : null}
            {actas.length > 0 ? (
              <fieldset className="flex flex-col gap-2">
                <legend className="sr-only">Actas importadas de {actividad.nombre}</legend>
                <ul className="divide-y rounded-md border bg-card">
                  {actas.map((acta) => {
                    const marcada = elegidas.has(acta.servicioId);
                    const tanqueId =
                      acta.servicioId in tanques
                        ? (tanques[acta.servicioId] ?? null)
                        : (acta.tanque?.id ?? null);
                    // El tanque leído del acta se guarda solo; si no hay, hay que elegirlo.
                    const requiereTanque =
                      marcada && actividad.usaSerieTanque && acta.tanque === null;
                    const serieSinRegistrar =
                      actividad.usaSerieTanque && acta.tanque === null && acta.identificador
                        ? acta.identificador
                        : null;
                    const errorActa = errores[claveExistente(acta.servicioId)];
                    return (
                      <li key={acta.servicioId} className="flex flex-col gap-2 px-3 py-2.5">
                        <Casilla
                          id={`acta-${acta.servicioId}`}
                          marcada={marcada}
                          onCambiar={(valor) => onAlternar(acta.servicioId, valor)}
                        >
                          <span className="cifras font-medium break-all">{acta.codigoActa}</span>
                          <span className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground">
                            <span>Base {acta.base.nombre}</span>
                            <span>
                              Tanque{' '}
                              {acta.tanque
                                ? `${textoTanque(acta.tanque)}${acta.tanqueSugerido ? ' · leído del acta' : ''}`
                                : '—'}
                            </span>
                            <FechaLimite fecha={acta.fechaLimite} />
                          </span>
                        </Casilla>
                        {requiereTanque ? (
                          <div className="flex flex-col gap-2 pl-7">
                            {serieSinRegistrar && tanqueId === null ? (
                              <Aviso tono="advertencia">
                                La serie {serieSinRegistrar} del acta no está registrada en la
                                instalación. Regístrala con su capacidad o elige el tanque.
                              </Aviso>
                            ) : null}
                            <SelectorTanque
                              id={`tanque-${acta.servicioId}`}
                              tanques={instalacion.tanques}
                              valor={tanqueId}
                              opcional={false}
                              serieDelActa={serieSinRegistrar}
                              invalido={Boolean(errorActa)}
                              onCambiar={(nuevo) => onTanque(acta.servicioId, nuevo)}
                              onRegistrar={(serie) =>
                                onRegistrarTanque(serie, (tanque) =>
                                  onTanque(acta.servicioId, tanque.id),
                                )
                              }
                            />
                          </div>
                        ) : null}
                        {errorActa ? (
                          <div className="pl-7">
                            <Aviso tono="error">{errorActa}</Aviso>
                          </div>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              </fieldset>
            ) : null}

            {propias.length > 0 ? (
              <ul
                className="flex flex-col gap-2"
                aria-label={`Actas agregadas a mano de ${actividad.nombre}`}
              >
                {propias.map((acta) => {
                  const tanque = instalacion.tanques.find((t) => t.id === acta.tanqueId);
                  return (
                    <li
                      key={acta.clave}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-card px-3 py-2"
                    >
                      <span className="min-w-0 text-sm">
                        <span className="cifras font-medium break-all">{acta.codigoActa}</span>{' '}
                        <Badge variant="outline">A mano</Badge>
                        <span className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground">
                          <span>Base {bases.find((b) => b.id === acta.baseId)?.nombre ?? '—'}</span>
                          <span>Tanque {tanque ? textoTanque(tanque) : '—'}</span>
                          <FechaLimite fecha={acta.fechaLimite} />
                        </span>
                      </span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => onQuitarManual(acta.clave)}
                      >
                        <XIcon aria-hidden="true" />
                        Quitar<span className="sr-only"> el acta {acta.codigoActa}</span>
                      </Button>
                    </li>
                  );
                })}
              </ul>
            ) : null}

            {actas.length === 0 || abiertos.has(actividad.id) ? (
              <FormularioActaManual
                actividad={actividad}
                instalacion={instalacion}
                bases={bases}
                ocupados={ocupados}
                onAgregar={onAgregarManual}
                onRegistrarTanque={onRegistrarTanque}
              />
            ) : (
              <div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  aria-expanded={false}
                  onClick={() => setAbiertos((previos) => new Set(previos).add(actividad.id))}
                >
                  <PlusIcon aria-hidden="true" />
                  Agregar un código de acta a mano
                </Button>
              </div>
            )}
          </Seccion>
        );
      })}
    </div>
  );
}

// ───────────── Paso 4: actividades secundarias ─────────────

function PasoSecundarias({
  actas,
  ayudas,
  estadoPartida,
  onPartida,
  errores,
}: {
  actas: ActaElegida[];
  ayudas: Record<
    string,
    { data?: AyudaMemoria; isLoading: boolean; isError: boolean; error: unknown }
  >;
  estadoPartida: (clave: string, partida: PartidaPropuesta) => EstadoPartida;
  onPartida: (clave: string, partidaId: number, cambio: Partial<EstadoPartida>) => void;
  errores: Record<string, string>;
}) {
  return (
    <div className="flex flex-col gap-4">
      {actas.map((acta) => {
        const ayuda = ayudas[acta.clave];
        const partidas = ayuda?.data?.partidas ?? [];
        const capacidades = (ayuda?.data?.grupos ?? [])
          .filter((g) => g.capacidadGal !== null)
          .map((g) => `${g.tanques} × ${formatearCantidad(g.capacidadGal)} gal`)
          .join(', ');
        return (
          <Seccion
            key={acta.clave}
            titulo={
              <>
                <span className="cifras break-all">{acta.codigoActa}</span> ·{' '}
                {acta.actividad.nombre}
              </>
            }
            descripcion={
              acta.tanque
                ? `Ayuda memoria para el tanque ${textoTanque(acta.tanque)}.`
                : capacidades
                  ? `Ayuda memoria para los tanques de la instalación: ${capacidades}.`
                  : 'La instalación no tiene tanques: se usa la ayuda memoria sin capacidad.'
            }
          >
            {errores[acta.clave] ? <Aviso tono="error">{errores[acta.clave]}</Aviso> : null}
            {!ayuda || ayuda.isLoading ? (
              <div className="flex flex-col gap-2" aria-busy="true">
                <Skeleton className="h-6 w-full" />
                <Skeleton className="h-6 w-full" />
              </div>
            ) : ayuda.isError ? (
              <Aviso tono="error">
                No se pudo cargar la ayuda memoria: {mensajeDeError(ayuda.error)}
              </Aviso>
            ) : partidas.length === 0 ? (
              <Aviso tono="info">
                Esta actividad no tiene actividades secundarias predeterminadas: se agregan luego en
                la ficha con «Agregar línea».
              </Aviso>
            ) : (
              <fieldset className="flex flex-col">
                <legend className="sr-only">
                  Actividades secundarias del acta {acta.codigoActa}
                </legend>
                <ul className="divide-y">
                  {partidas.map((partida) => {
                    const estado = estadoPartida(acta.clave, partida);
                    const idCasilla = `partida-${acta.clave}-${partida.partidaId}`;
                    const invalida = estado.marcada && !cantidadValida(estado.cantidad);
                    return (
                      <li
                        key={partida.partidaId}
                        className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2"
                      >
                        <Casilla
                          id={idCasilla}
                          marcada={estado.marcada}
                          onCambiar={(marcada) =>
                            onPartida(acta.clave, partida.partidaId, { marcada })
                          }
                          className="min-w-64 flex-1"
                        >
                          <span className="cifras text-muted-foreground">{partida.codigo}</span>{' '}
                          {partida.descripcion}
                          {partida.obligatoria ? (
                            <Badge variant="outline" className="ml-2">
                              Obligatoria
                            </Badge>
                          ) : null}
                          <span className="block text-xs text-muted-foreground">
                            Tarifa vigente{' '}
                            {partida.tarifaVigente
                              ? formatearTarifa(
                                  partida.tarifaVigente.monto,
                                  partida.tarifaVigente.moneda,
                                )
                              : 'sin registrar'}
                            {partida.unidad ? ` por ${partida.unidad}` : ''}
                          </span>
                        </Casilla>
                        <div className="flex items-center gap-2">
                          <Label
                            htmlFor={`${idCasilla}-cantidad`}
                            className="text-xs text-muted-foreground"
                          >
                            Cantidad
                          </Label>
                          <Input
                            id={`${idCasilla}-cantidad`}
                            inputMode="decimal"
                            autoComplete="off"
                            value={estado.cantidad}
                            disabled={!estado.marcada}
                            onChange={(evento) =>
                              onPartida(acta.clave, partida.partidaId, {
                                cantidad: evento.target.value,
                              })
                            }
                            aria-invalid={invalida ? true : undefined}
                            className="cifras w-24 text-right"
                          />
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </fieldset>
            )}
          </Seccion>
        );
      })}
    </div>
  );
}

// ───────────── Paso 5: confirmar ─────────────

function PasoResumen({
  instalacion,
  actas,
  marcadasDe,
}: {
  instalacion: InstalacionDetalle;
  actas: ActaElegida[];
  marcadasDe: (acta: ActaElegida) => { partida: PartidaPropuesta; cantidad: string }[] | null;
}) {
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm">
        Se abrirá una ficha de control operativo (prevalorización en borrador) por cada código de
        acta de la instalación <span className="cifras font-medium">{instalacion.numero}</span> (
        {instalacion.razonSocial}). Si alguna no se puede crear, no se crea ninguna.
      </p>
      <ul className="flex flex-col gap-3">
        {actas.map((acta) => {
          const marcadas = marcadasDe(acta) ?? [];
          return (
            <li key={acta.clave} className="rounded-md border bg-card px-3 py-2.5">
              <p className="flex flex-wrap items-center gap-2 text-sm">
                <span className="cifras font-medium break-all">{acta.codigoActa}</span>
                <span className="text-muted-foreground">· {acta.actividad.nombre}</span>
                {acta.manual ? <Badge variant="outline">Se registra el servicio</Badge> : null}
              </p>
              <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
                <span>Base {acta.base?.nombre ?? '—'}</span>
                <span>Tanque {acta.tanque ? textoTanque(acta.tanque) : '—'}</span>
                <FechaLimite fecha={acta.fechaLimite} />
              </p>
              {marcadas.length === 0 ? (
                <p className="mt-1.5 text-sm">Sin actividades secundarias marcadas.</p>
              ) : (
                <ul className="mt-1.5 list-disc pl-5 text-sm">
                  {marcadas.map(({ partida, cantidad }) => (
                    <li key={partida.partidaId}>
                      {partida.descripcion} ·{' '}
                      <span className="cifras">
                        {formatearCantidad(cantidad)} {partida.unidad ?? ''}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// ───────────── Página ─────────────

export function PaginaAltaGuiada() {
  const { usuario } = useAuth();
  // La importación del Excel de Solgas la hacen Gerencia y Coordinación (REQ-050).
  const importaSolgas = puedeAdministrar(usuario?.rol);
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const actividadesConsulta = useActividades();
  const basesConsulta = useBases();
  const tipos = useCatalogoItems('TIPO_INSTALACION');
  const tiposTanque = useCatalogoItems('TIPO_TANQUE');

  const [paso, setPaso] = useState(0);
  const [instalacionId, setInstalacionId] = useState<number | null>(null);
  const [actividadesMarcadas, setActividadesMarcadas] = useState<Set<number>>(new Set());
  const [actasElegidas, setActasElegidas] = useState<Set<number>>(new Set());
  const [tanquesActa, setTanquesActa] = useState<Record<number, number | null>>({});
  const [manuales, setManuales] = useState<ActaManual[]>([]);
  const [partidas, setPartidas] = useState<Record<string, Record<number, EstadoPartida>>>({});
  const [errores, setErrores] = useState<Record<string, string>>({});
  const [errorEnvio, setErrorEnvio] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [nuevaInstalacion, setNuevaInstalacion] = useState(false);
  const [registroTanque, setRegistroTanque] = useState<{
    serie: string;
    alGuardar: (tanque: Tanque) => void;
  } | null>(null);
  const contador = useRef(0);
  const refContenido = useRef<HTMLDivElement>(null);

  const instalacionConsulta = useQuery({
    queryKey: ['instalacion', instalacionId],
    queryFn: () => api.get<InstalacionDetalle>(`/instalaciones/${instalacionId}`),
    enabled: instalacionId !== null,
  });
  const instalacion = instalacionId !== null ? (instalacionConsulta.data ?? null) : null;

  const actasConsulta = useQuery({
    queryKey: ['operaciones', 'actas-sin-ficha', instalacionId],
    queryFn: () =>
      api.get<GrupoActas[]>(`/operaciones/instalaciones/${instalacionId}/actas-sin-ficha`),
    enabled: instalacionId !== null,
  });
  const grupos = useMemo(() => actasConsulta.data ?? [], [actasConsulta.data]);
  const actividades = useMemo(() => actividadesConsulta.data ?? [], [actividadesConsulta.data]);
  const bases = basesConsulta.data ?? [];
  const actividadesElegidas = actividades.filter((a) => actividadesMarcadas.has(a.id));

  // Actas elegidas (importadas y a mano), en el orden de las actividades.
  const actas = useMemo<ActaElegida[]>(() => {
    if (!instalacion) return [];
    const lista: ActaElegida[] = [];
    for (const actividad of actividades) {
      if (!actividadesMarcadas.has(actividad.id)) continue;
      const grupo = grupos.find((g) => g.actividad.id === actividad.id);
      for (const acta of grupo?.actas ?? []) {
        if (!actasElegidas.has(acta.servicioId)) continue;
        const elegido = acta.servicioId in tanquesActa;
        const tanqueId = elegido
          ? (tanquesActa[acta.servicioId] ?? null)
          : (acta.tanque?.id ?? null);
        const tanque = instalacion.tanques.find((t) => t.id === tanqueId) ?? acta.tanque;
        lista.push({
          clave: claveExistente(acta.servicioId),
          codigoActa: acta.codigoActa,
          actividad,
          servicioId: acta.servicioId,
          tanque: tanqueId === null ? null : (tanque ?? null),
          enviarTanque: acta.tanque === null || acta.tanqueSugerido,
          base: acta.base,
          fechaLimite: acta.fechaLimite,
          manual: null,
        });
      }
      for (const manual of manuales) {
        if (manual.actividadId !== actividad.id) continue;
        lista.push({
          clave: manual.clave,
          codigoActa: manual.codigoActa,
          actividad,
          servicioId: null,
          tanque: instalacion.tanques.find((t) => t.id === manual.tanqueId) ?? null,
          enviarTanque: true,
          base: bases.find((b) => b.id === manual.baseId) ?? null,
          fechaLimite: manual.fechaLimite,
          manual,
        });
      }
    }
    return lista;
  }, [
    instalacion,
    actividades,
    actividadesMarcadas,
    grupos,
    actasElegidas,
    tanquesActa,
    manuales,
    bases,
  ]);

  // Ayuda memoria de cada acta (actividad + tanque del acta o los de la instalación).
  const ayudasConsulta = useQueries({
    queries: actas.map((acta) => ({
      queryKey: [
        'operaciones',
        'ayuda-memoria',
        acta.actividad.id,
        instalacionId,
        acta.tanque?.id ?? null,
      ],
      queryFn: () =>
        api.get<AyudaMemoria>('/operaciones/ayuda-memoria', {
          query: {
            actividadId: acta.actividad.id,
            instalacionId: instalacionId ?? undefined,
            tanqueId: acta.tanque?.id,
          },
        }),
      enabled: paso >= 3 && instalacionId !== null,
      staleTime: 60_000,
    })),
  });
  const ayudas = Object.fromEntries(actas.map((acta, i) => [acta.clave, ayudasConsulta[i]!]));

  function estadoPartida(clave: string, partida: PartidaPropuesta): EstadoPartida {
    return (
      partidas[clave]?.[partida.partidaId] ?? {
        // Lo obligatorio de la ayuda memoria viene marcado; el resto lo decide el usuario.
        marcada: partida.obligatoria,
        cantidad: formatearCantidad(partida.cantidadPropuesta).replace(/,/g, ''),
      }
    );
  }

  function cambiarPartida(clave: string, partidaId: number, cambio: Partial<EstadoPartida>) {
    const propuesta = ayudas[clave]?.data?.partidas.find((p) => p.partidaId === partidaId);
    if (!propuesta) return;
    setPartidas((previas) => ({
      ...previas,
      [clave]: {
        ...previas[clave],
        [partidaId]: { ...estadoPartida(clave, propuesta), ...cambio },
      },
    }));
    setErrores((previos) => ({ ...previos, [clave]: '' }));
  }

  function marcadasDe(acta: ActaElegida) {
    const propuesta = ayudas[acta.clave]?.data;
    if (!propuesta) return null;
    return propuesta.partidas
      .map((partida) => ({ partida, ...estadoPartida(acta.clave, partida) }))
      .filter((p) => p.marcada)
      .map(({ partida, cantidad }) => ({ partida, cantidad: cantidad.trim() }));
  }

  // ── Validación por paso ──
  function validar(): Record<string, string> {
    const nuevos: Record<string, string> = {};
    if (paso === 0 && !instalacion) {
      // Elegida pero aún cargando sus datos: no es un error del usuario.
      nuevos.paso =
        instalacionId !== null && !instalacionConsulta.isError
          ? 'Cargando los datos de la instalación elegida. Inténtalo de nuevo en un momento.'
          : 'Busca y elige la instalación, o crea una nueva.';
    }
    if (paso === 1 && actividadesMarcadas.size === 0) {
      nuevos.paso = 'Marca al menos una actividad principal.';
    }
    if (paso === 2) {
      for (const actividad of actividadesElegidas) {
        if (!actas.some((a) => a.actividad.id === actividad.id)) {
          nuevos[`actividad-${actividad.id}`] =
            `Elige al menos un acta de ${actividad.nombre} o agrega una a mano (o desmarca la actividad en el paso anterior).`;
        }
      }
      for (const acta of actas) {
        if (acta.servicioId !== null && acta.actividad.usaSerieTanque && acta.tanque === null) {
          nuevos[acta.clave] =
            'Esta actividad se hace sobre un tanque: elígelo o regístralo con su capacidad.';
        }
      }
    }
    if (paso === 3) {
      for (const acta of actas) {
        const ayuda = ayudas[acta.clave];
        if (!ayuda?.data) {
          nuevos[acta.clave] = ayuda?.isError
            ? 'No se pudo cargar la ayuda memoria de esta acta.'
            : 'Espera a que cargue la ayuda memoria.';
          continue;
        }
        if ((marcadasDe(acta) ?? []).some((p) => !cantidadValida(p.cantidad))) {
          nuevos[acta.clave] =
            'Revisa las cantidades marcadas: deben ser mayores que cero, con hasta 4 decimales.';
        }
      }
    }
    return nuevos;
  }

  function enfocarContenido() {
    // Tras cambiar de paso, el foco va al título del paso para el lector de pantalla.
    requestAnimationFrame(() => refContenido.current?.focus());
  }

  function siguiente() {
    const nuevos = validar();
    setErrores(nuevos);
    if (Object.keys(nuevos).length > 0) {
      requestAnimationFrame(() => {
        refContenido.current
          ?.querySelector<HTMLElement>('[role="alert"]')
          ?.scrollIntoView({ block: 'center' });
      });
      return;
    }
    setPaso((p) => p + 1);
    enfocarContenido();
  }

  function atras() {
    setErrores({});
    setErrorEnvio(null);
    setPaso((p) => p - 1);
    enfocarContenido();
  }

  function elegirInstalacion(id: number) {
    if (id === instalacionId) return;
    setInstalacionId(id);
    setActasElegidas(new Set());
    setTanquesActa({});
    setManuales([]);
    setPartidas({});
    setErrores({});
  }

  async function crearFichas() {
    if (!instalacion || enviando) return;
    setEnviando(true);
    setErrorEnvio(null);
    const fichas = actas.map((acta) => {
      const marcadas = (marcadasDe(acta) ?? []).map(({ partida, cantidad }) => ({
        partidaId: partida.partidaId,
        cantidad,
      }));
      if (acta.manual) {
        return {
          codigoActa: acta.manual.codigoActa,
          actividadId: acta.manual.actividadId,
          baseId: acta.manual.baseId,
          tanqueId: acta.manual.tanqueId,
          fechaLimite: acta.manual.fechaLimite,
          partidas: marcadas,
        };
      }
      return {
        servicioId: acta.servicioId,
        ...(acta.enviarTanque && acta.tanque ? { tanqueId: acta.tanque.id } : {}),
        partidas: marcadas,
      };
    });
    try {
      const creadas = await api.post<FichaCreada[]>('/operaciones/fichas', {
        instalacionId: instalacion.id,
        fichas,
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['operaciones'] }),
        queryClient.invalidateQueries({ queryKey: ['servicios'] }),
        queryClient.invalidateQueries({ queryKey: ['alertas'] }),
        queryClient.invalidateQueries({ queryKey: ['tablero'] }),
      ]);
      const [primera, ...demas] = creadas;
      if (!primera) return;
      const abrir = (ficha: FichaCreada) =>
        void navigate({
          to: '/servicios/$servicioId/prevalorizacion',
          params: { servicioId: String(ficha.servicioId) },
        });
      toast.success(
        creadas.length === 1 ? 'Ficha creada' : `${creadas.length} fichas creadas`,
        demas.length === 0
          ? { description: `Acta ${primera.codigoActa}` }
          : {
              duration: 30_000,
              closeButton: true,
              description: (
                <span className="flex flex-col items-start gap-1">
                  <span>Se abrió la ficha del acta {primera.codigoActa}. Las demás:</span>
                  {demas.map((ficha) => (
                    <button
                      key={ficha.servicioId}
                      type="button"
                      className="cifras text-left text-primary underline underline-offset-2"
                      onClick={() => abrir(ficha)}
                    >
                      Ficha del acta {ficha.codigoActa}
                    </button>
                  ))}
                </span>
              ),
            },
      );
      abrir(primera);
    } catch (error) {
      setErrorEnvio(mensajeDeError(error));
    } finally {
      setEnviando(false);
    }
  }

  const ultimo = paso === PASOS.length - 1;
  const cargandoPaso2 = actividadesConsulta.isLoading || actasConsulta.isLoading;

  return (
    <>
      <PageHeader
        titulo="Alta de servicios"
        descripcion="Arma las fichas de control operativo de una instalación: elige las actividades, los códigos de acta de Solgas y las actividades secundarias de cada acta."
        acciones={
          importaSolgas ? (
            <Button variant="outline" asChild>
              <Link to="/operaciones/importar">
                <FileUpIcon aria-hidden="true" />
                Importar de Solgas
              </Link>
            </Button>
          ) : null
        }
      />
      <IndicadorPasos actual={paso} />

      <div
        ref={refContenido}
        tabIndex={-1}
        aria-labelledby="titulo-paso"
        className="flex flex-col gap-4 sombra-tarjeta rounded-lg border bg-card p-4 text-card-foreground md:p-5 outline-none"
      >
        <h2 id="titulo-paso" className="text-base font-semibold">
          Paso {paso + 1} de {PASOS.length}: {PASOS[paso]}
        </h2>

        {errores.paso ? <Aviso tono="error">{errores.paso}</Aviso> : null}

        {paso === 0 ? (
          <PasoInstalacion
            elegida={instalacion}
            onElegir={elegirInstalacion}
            onNueva={() => setNuevaInstalacion(true)}
          />
        ) : null}

        {paso === 1 ? (
          actasConsulta.isError ? (
            <Aviso tono="error">
              No se pudieron cargar las actas de la instalación:{' '}
              {mensajeDeError(actasConsulta.error)}
            </Aviso>
          ) : (
            <PasoActividades
              actividades={actividades}
              grupos={grupos}
              marcadas={actividadesMarcadas}
              onCambiar={(nuevas) => {
                setActividadesMarcadas(nuevas);
                setErrores({});
              }}
              cargando={cargandoPaso2}
            />
          )
        ) : null}

        {paso === 2 && instalacion ? (
          <PasoActas
            instalacion={instalacion}
            actividades={actividadesElegidas}
            grupos={grupos}
            bases={bases}
            elegidas={actasElegidas}
            onAlternar={(servicioId, marcada) => {
              setActasElegidas((previas) => {
                const nuevas = new Set(previas);
                if (marcada) nuevas.add(servicioId);
                else nuevas.delete(servicioId);
                return nuevas;
              });
              setErrores({});
            }}
            tanques={tanquesActa}
            onTanque={(servicioId, tanqueId) => {
              setTanquesActa((previos) => ({ ...previos, [servicioId]: tanqueId }));
              setErrores((previos) => ({ ...previos, [claveExistente(servicioId)]: '' }));
            }}
            manuales={manuales}
            onAgregarManual={(acta) => {
              contador.current += 1;
              setManuales((previas) => [...previas, { ...acta, clave: `m${contador.current}` }]);
              setErrores({});
            }}
            onQuitarManual={(clave) =>
              setManuales((previas) => previas.filter((acta) => acta.clave !== clave))
            }
            onRegistrarTanque={(serie, alGuardar) => setRegistroTanque({ serie, alGuardar })}
            errores={errores}
          />
        ) : null}

        {paso === 3 ? (
          <PasoSecundarias
            actas={actas}
            ayudas={ayudas}
            estadoPartida={estadoPartida}
            onPartida={cambiarPartida}
            errores={errores}
          />
        ) : null}

        {paso === 4 && instalacion ? (
          <PasoResumen instalacion={instalacion} actas={actas} marcadasDe={marcadasDe} />
        ) : null}

        {errorEnvio ? <Aviso tono="error">No se crearon las fichas. {errorEnvio}</Aviso> : null}
      </div>

      <footer className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <Button type="button" variant="outline" onClick={atras} disabled={paso === 0 || enviando}>
          <ArrowLeftIcon aria-hidden="true" />
          Atrás
        </Button>
        {ultimo ? (
          <Button
            type="button"
            variant="principal"
            onClick={() => void crearFichas()}
            disabled={enviando}
          >
            {enviando ? <LoaderCircleIcon className="animate-spin" aria-hidden="true" /> : null}
            {actas.length === 1 ? 'Crear la ficha' : `Crear ${actas.length} fichas`}
          </Button>
        ) : (
          <Button type="button" variant="principal" onClick={siguiente}>
            Siguiente
            <ArrowRightIcon aria-hidden="true" />
          </Button>
        )}
      </footer>

      <DialogoInstalacion
        instalacion={null}
        bases={bases}
        tipos={tipos.data ?? []}
        baseSugerida={null}
        abierto={nuevaInstalacion}
        onAbiertoChange={setNuevaInstalacion}
        onGuardada={(creada) => {
          elegirInstalacion(creada.id);
          setErrores({});
        }}
      />
      {registroTanque && instalacion ? (
        <DialogoTanque
          instalacionId={instalacion.id}
          tanque={null}
          tiposTanque={tiposTanque.data ?? []}
          serieInicial={registroTanque.serie}
          onCerrar={() => setRegistroTanque(null)}
          onGuardado={(tanque) => {
            registroTanque.alGuardar(tanque);
            void queryClient.invalidateQueries({ queryKey: ['operaciones'] });
          }}
        />
      ) : null}
    </>
  );
}
