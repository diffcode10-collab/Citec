import { avisoOtraBase, diaCorto, ETIQUETA_OCUPADO, textoHorario } from '@citec/shared';
import { BanIcon, CircleAlertIcon, SearchIcon, TruckIcon } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { mensajeDeError } from '@/lib/api';
import {
  type DiaConsulta,
  type Disponibilidad,
  type Integrante,
  type PersonaDisponible,
  type PlantillaCuadrilla,
  useDisponibilidad,
} from '@/lib/personal-dia';
import { cn } from '@/lib/utils';

/**
 * Selector del personal de la cuadrilla (REQ-059): la lista del personal de todas las bases con
 * su disponibilidad en los días elegidos. Quien ya trabaja en otro servicio a esas horas se ve en
 * gris con «Asignado a otra actividad» y no se puede elegir; igual quien no está habilitado. Se
 * filtra por base y se busca por nombre; se marca al líder. Si se elige personal de otra base,
 * se avisa con quién coordinar su traslado.
 *
 * REQ-087: se puede elegir a cualquiera, de cualquier base; la base y la cuadrilla de cada
 * persona se muestran solo como referencia. Lo elegido es la cuadrilla (armada) del servicio.
 * Con `cuadrilla`, ofrece además el atajo de precargar una cuadrilla del maestro: si después se
 * agrega a alguien que no es de ella, deja de ser esa cuadrilla y pasa a ser una armada.
 *
 * Lo usan «Programar servicio» (todos los días del plan) y el cambio de personal de un día.
 */

const TODAS = 'todas';

/** Por qué no se puede elegir a la persona, o null si está disponible. */
function bloqueo(persona: PersonaDisponible): { titulo: string; detalle: string } | null {
  if (persona.ocupado) {
    return {
      titulo: ETIQUETA_OCUPADO,
      detalle: persona.ocupaciones
        .map((o) => `Acta ${o.codigoActa} · ${diaCorto(o.fecha)} ${textoHorario(o)}`)
        .join(' · '),
    };
  }
  if (!persona.habilitado) {
    return { titulo: 'No habilitado', detalle: persona.motivosNoHabilitado.join(', ') };
  }
  return null;
}

/** Cargo y perfil de mano de obra en un solo texto (sin repetir si dicen lo mismo). */
function cargoOPerfil(persona: PersonaDisponible): string {
  const cargo = persona.cargo?.nombre ?? null;
  const perfil = persona.perfil ?? null;
  return [...new Set([cargo, perfil].filter((t): t is string => Boolean(t)))].join(' · ');
}

/** Cuadrilla del maestro a la que pertenece (referencial). */
function textoCuadrilla(persona: PersonaDisponible): string {
  if (!persona.cuadrilla) return '';
  return [persona.cuadrilla.codigo, persona.cuadrilla.nombre].filter(Boolean).join(' · ');
}

/** Personal precargado de una cuadrilla: líder e integrantes que estén disponibles. */
export function precargaDeCuadrilla(datos: Disponibilidad, cuadrillaId: number): Integrante[] {
  const plantilla = datos.cuadrillas.find((c) => c.id === cuadrillaId);
  if (!plantilla) return [];
  const disponibles = new Set(datos.personas.filter((p) => p.disponible).map((p) => p.id));
  const elegidos: Integrante[] = [];
  if (plantilla.liderId !== null && disponibles.has(plantilla.liderId)) {
    elegidos.push({ personaId: plantilla.liderId, esLider: true });
  }
  for (const id of plantilla.integranteIds) {
    if (disponibles.has(id)) elegidos.push({ personaId: id, esLider: false });
  }
  return elegidos;
}

export function SelectorPersonal({
  servicioId,
  dias,
  valor,
  onCambiar,
  cuadrilla,
  disabled = false,
  invalido = false,
  descripcionId,
}: {
  servicioId: number;
  /** Días para los que se arma la cuadrilla (sin horas: el día completo). */
  dias: readonly DiaConsulta[];
  valor: readonly Integrante[];
  onCambiar: (valor: Integrante[]) => void;
  /**
   * REQ-087: atajo opcional. `valor` es la cuadrilla del maestro con que se guarda (o `null`:
   * cuadrilla armada); al elegir una se precargan sus integrantes disponibles.
   */
  cuadrilla?: {
    valor: number | null;
    onCambiar: (cuadrillaId: number | null, plantilla: PlantillaCuadrilla | null) => void;
  };
  disabled?: boolean;
  invalido?: boolean;
  /** Id del mensaje de error o ayuda del formulario. */
  descripcionId?: string;
}) {
  const consulta = useDisponibilidad(servicioId, dias);
  const datos = consulta.data;
  const cuadrillaId = cuadrilla?.valor ?? null;
  const [base, setBase] = useState<string>(TODAS);
  const [busqueda, setBusqueda] = useState('');
  const [quitados, setQuitados] = useState<string[]>([]);
  /** Código de la cuadrilla que dejó de serlo al agregar a alguien de fuera. */
  const [dejoDeSer, setDejoDeSer] = useState<string | null>(null);
  // Si ya llega personal elegido (se copió de otro día), la cuadrilla no lo vuelve a precargar.
  const precargada = useRef<number | null>(valor.length > 0 ? cuadrillaId : null);
  const idCuadrilla = useId();
  const idBase = useId();
  const idBuscar = useId();
  const idResumen = useId();
  const idLista = useId();
  const nombreLider = useId();

  const personas = useMemo(() => datos?.personas ?? [], [datos]);
  const porId = useMemo(() => new Map(personas.map((p) => [p.id, p])), [personas]);
  const baseElegida = base;
  const plantilla = datos?.cuadrillas.find((c) => c.id === cuadrillaId) ?? null;

  // Elegir otra cuadrilla precarga a sus integrantes disponibles.
  useEffect(() => {
    if (cuadrillaId === null) {
      precargada.current = null;
      return;
    }
    if (!datos || precargada.current === cuadrillaId) return;
    precargada.current = cuadrillaId;
    onCambiar(precargaDeCuadrilla(datos, cuadrillaId));
    setQuitados([]);
  }, [datos, cuadrillaId, onCambiar]);

  // Si al cambiar los días alguien elegido deja de estar disponible, sale de la selección.
  useEffect(() => {
    if (!datos || consulta.isPlaceholderData) return;
    const fuera = valor.filter((v) => {
      const persona = porId.get(v.personaId);
      return persona && !persona.disponible;
    });
    if (fuera.length === 0) return;
    setQuitados(fuera.map((v) => porId.get(v.personaId)!.nombre));
    onCambiar(valor.filter((v) => !fuera.includes(v)));
  }, [datos, consulta.isPlaceholderData, valor, porId, onCambiar]);

  const elegidos = new Map(valor.map((v) => [v.personaId, v]));
  const lider = valor.find((v) => v.esLider);
  const texto = busqueda.trim().toLocaleLowerCase('es');
  const visibles = personas.filter(
    (p) =>
      (baseElegida === TODAS || String(p.base.id) === baseElegida || elegidos.has(p.id)) &&
      (texto === '' ||
        p.nombre.toLocaleLowerCase('es').includes(texto) ||
        cargoOPerfil(p).toLocaleLowerCase('es').includes(texto) ||
        textoCuadrilla(p).toLocaleLowerCase('es').includes(texto)),
  );
  const deOtraBase = valor
    .map((v) => porId.get(v.personaId))
    .filter((p): p is PersonaDisponible => Boolean(p?.otraBase));

  function alternar(persona: PersonaDisponible) {
    setQuitados([]);
    if (elegidos.has(persona.id)) {
      onCambiar(valor.filter((v) => v.personaId !== persona.id));
      return;
    }
    // El primero que se elige queda como líder; se puede cambiar.
    onCambiar([...valor, { personaId: persona.id, esLider: lider === undefined }]);
    // REQ-087: con alguien de fuera ya no es la cuadrilla del maestro: es una cuadrilla armada.
    if (
      cuadrilla &&
      plantilla &&
      plantilla.liderId !== persona.id &&
      !plantilla.integranteIds.includes(persona.id)
    ) {
      setDejoDeSer(plantilla.codigo);
      cuadrilla.onCambiar(null, null);
    }
  }

  function elegirCuadrilla(texto: string) {
    const elegida = datos?.cuadrillas.find((c) => String(c.id) === texto) ?? null;
    setDejoDeSer(null);
    setQuitados([]);
    cuadrilla?.onCambiar(elegida?.id ?? null, elegida);
  }

  function marcarLider(personaId: number) {
    onCambiar(valor.map((v) => ({ ...v, esLider: v.personaId === personaId })));
  }

  if (dias.length === 0) {
    return (
      <p className="rounded-md border bg-card border-dashed px-3 py-2 text-sm text-muted-foreground">
        Elige primero los días: la lista muestra quién está libre esos días.
      </p>
    );
  }
  if (consulta.isLoading) return <Skeleton className="h-48 w-full" />;
  if (consulta.isError || !datos) {
    return (
      <p role="alert" className="rounded-md bg-error-fondo px-3 py-2 text-sm text-error">
        No se pudo cargar el personal: {mensajeDeError(consulta.error)}
      </p>
    );
  }

  const nombreDeLider = lider ? porId.get(lider.personaId)?.nombre : undefined;

  return (
    <div className="flex min-w-0 flex-col gap-2">
      {cuadrilla ? (
        <div className="flex flex-col gap-1">
          <label htmlFor={idCuadrilla} className="text-xs text-muted-foreground">
            Precargar una cuadrilla (opcional)
          </label>
          <select
            id={idCuadrilla}
            value={cuadrillaId === null ? '' : String(cuadrillaId)}
            onChange={(evento) => elegirCuadrilla(evento.target.value)}
            disabled={disabled}
            className="h-10 rounded-md border border-input bg-background px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <option value="">Sin cuadrilla: armarla con el personal</option>
            {datos.cuadrillas.map((c) => (
              <option key={c.id} value={String(c.id)}>
                {c.codigo}
                {c.nombre ? ` · ${c.nombre}` : ''}
              </option>
            ))}
          </select>
        </div>
      ) : null}
      <div className="grid gap-2 sm:grid-cols-[15rem_1fr]">
        <div className="flex flex-col gap-1">
          <label htmlFor={idBase} className="text-xs text-muted-foreground">
            Base
          </label>
          <select
            id={idBase}
            value={baseElegida}
            onChange={(evento) => setBase(evento.target.value)}
            disabled={disabled}
            className="h-10 rounded-md border border-input bg-background px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <option value={TODAS}>Todas las bases</option>
            {datos.bases.map((b) => (
              <option key={b.id} value={String(b.id)}>
                {b.codigo} · {b.nombre}
                {b.id === datos.baseId ? ' (del servicio)' : ''}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={idBuscar} className="text-xs text-muted-foreground">
            Buscar
          </label>
          <div className="relative">
            <SearchIcon
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              id={idBuscar}
              type="search"
              autoComplete="off"
              placeholder="Nombre, cargo o cuadrilla"
              value={busqueda}
              onChange={(evento) => setBusqueda(evento.target.value)}
              disabled={disabled}
              className="pl-8"
            />
          </div>
        </div>
      </div>

      <p id={idResumen} aria-live="polite" className="text-sm text-muted-foreground">
        <span className="cifras font-medium text-foreground">{valor.length}</span> elegido(s)
        {' · '}
        {nombreDeLider ? (
          <>
            Líder: <span className="font-medium text-foreground">{nombreDeLider}</span>
          </>
        ) : (
          'sin líder'
        )}
        {cuadrilla ? (
          <>
            {' · '}
            {plantilla ? (
              <>
                Cuadrilla <span className="font-medium text-foreground">{plantilla.codigo}</span>
              </>
            ) : (
              'cuadrilla armada para este servicio'
            )}
          </>
        ) : null}
      </p>
      {dejoDeSer ? (
        <p role="status" className="text-sm text-info">
          Agregaste a alguien que no es de la cuadrilla {dejoDeSer}: se guarda como una cuadrilla
          armada para este servicio. Las cuadrillas del maestro no cambian.
        </p>
      ) : null}
      {quitados.length > 0 ? (
        <p role="status" className="text-sm text-advertencia">
          Se quitó a {quitados.join(', ')}: ya no está disponible esos días.
        </p>
      ) : null}

      <ul
        id={idLista}
        aria-label="Personal"
        aria-describedby={[idResumen, descripcionId].filter(Boolean).join(' ')}
        aria-invalid={invalido || undefined}
        className={cn(
          'max-h-[min(26rem,55vh)] divide-y overflow-y-auto overscroll-contain rounded-md border bg-card',
          // Desde 640 px, columnas alineadas: casilla, nombre, cargo o perfil, base, cuadrilla.
          'sm:grid sm:grid-cols-[auto_minmax(9rem,1.5fr)_minmax(5rem,1fr)_auto_minmax(5rem,1fr)_minmax(4rem,max-content)]',
          invalido && 'border-error',
        )}
      >
        {/* Encabezado solo visual: cada dato ya se nombra en su fila. */}
        <li
          aria-hidden="true"
          className="sticky top-0 z-10 col-span-full hidden grid-cols-subgrid items-center gap-x-3 bg-muted px-3 py-1.5 text-xs font-medium text-muted-foreground sm:grid"
        >
          <span />
          <span>Personal</span>
          <span>Cargo o perfil</span>
          <span>Base</span>
          <span>Cuadrilla</span>
          <span />
        </li>
        {visibles.length === 0 ? (
          <li className="col-span-full px-3 py-3 text-sm text-muted-foreground">
            {texto ? 'Nadie coincide con la búsqueda.' : 'Esta base no tiene personal activo.'}
          </li>
        ) : (
          visibles.map((persona) => (
            <FilaPersona
              key={persona.id}
              persona={persona}
              elegido={elegidos.get(persona.id)}
              nombreLider={nombreLider}
              disabled={disabled}
              onAlternar={() => alternar(persona)}
              onLider={() => marcarLider(persona.id)}
            />
          ))
        )}
      </ul>

      {deOtraBase.length > 0 ? (
        <div
          role="status"
          className="rounded-md bg-advertencia-fondo px-3 py-2 text-sm text-advertencia"
        >
          <p className="flex items-center gap-1.5 font-medium">
            <TruckIcon aria-hidden="true" className="size-4 shrink-0" />
            Personal de otra base
          </p>
          <ul className="mt-1 list-disc pl-6">
            {deOtraBase.map((p) => (
              <li key={p.id}>
                {avisoOtraBase({
                  persona: p.nombre,
                  base: p.base.nombre,
                  supervisores: (
                    datos.bases.find((b) => b.id === p.base.id)?.supervisores ?? []
                  ).map((s) => s.nombre),
                })}
                .
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

function FilaPersona({
  persona,
  elegido,
  nombreLider,
  disabled,
  onAlternar,
  onLider,
}: {
  persona: PersonaDisponible;
  elegido: Integrante | undefined;
  nombreLider: string;
  disabled: boolean;
  onAlternar: () => void;
  onLider: () => void;
}) {
  const idCasilla = useId();
  const idMotivo = useId();
  const motivo = bloqueo(persona);
  const cargo = cargoOPerfil(persona);
  const cuadrilla = textoCuadrilla(persona);
  // Quien ya no está disponible pero sigue elegido se puede desmarcar.
  const bloqueada = motivo !== null && !elegido;
  return (
    <li
      className={cn(
        'flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1 px-3 py-1.5',
        'sm:col-span-full sm:grid sm:grid-cols-subgrid',
        bloqueada && 'bg-muted/40 text-muted-foreground',
        elegido && 'bg-primary/5',
      )}
    >
      <input
        id={idCasilla}
        type="checkbox"
        checked={Boolean(elegido)}
        onChange={onAlternar}
        disabled={disabled || bloqueada}
        aria-describedby={motivo ? idMotivo : undefined}
        className="size-4 shrink-0 accent-primary disabled:cursor-not-allowed"
      />
      <label
        htmlFor={idCasilla}
        className={cn(
          'flex min-w-0 flex-1 flex-col',
          bloqueada ? 'cursor-not-allowed' : 'cursor-pointer',
        )}
      >
        <span className={cn('truncate text-sm', !bloqueada && 'font-medium text-foreground')}>
          {persona.nombre}
        </span>
        {/* En pantallas angostas, los datos van debajo del nombre. */}
        <span className="truncate text-xs text-muted-foreground sm:hidden">
          {[cargo, persona.base.codigo, cuadrilla].filter(Boolean).join(' · ')}
        </span>
      </label>
      <span className="hidden truncate text-sm sm:block" title={cargo || undefined}>
        {cargo || '—'}
      </span>
      <span className="hidden text-sm sm:block" title={persona.base.nombre}>
        {persona.base.codigo}
      </span>
      <span className="hidden truncate text-sm sm:block" title={cuadrilla || undefined}>
        {cuadrilla || '—'}
      </span>
      <span className="flex min-w-0 flex-wrap items-center justify-end gap-x-3 gap-y-1 sm:max-w-52">
        {motivo ? (
          <span id={idMotivo} className="flex min-w-0 flex-col items-end text-right text-xs">
            <span className="inline-flex items-center gap-1 rounded-sm border bg-background px-1.5 py-0.5 font-medium whitespace-nowrap text-muted-foreground">
              {persona.ocupado ? (
                <BanIcon aria-hidden="true" className="size-3" />
              ) : (
                <CircleAlertIcon aria-hidden="true" className="size-3" />
              )}
              {motivo.titulo}
            </span>
            {motivo.detalle ? (
              <span
                className="cifras mt-0.5 line-clamp-2 text-muted-foreground"
                title={motivo.detalle}
              >
                {motivo.detalle}
              </span>
            ) : null}
          </span>
        ) : null}
        {elegido ? (
          <label className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 text-xs">
            <input
              type="radio"
              name={nombreLider}
              checked={elegido.esLider}
              onChange={onLider}
              disabled={disabled}
              aria-label={`Líder: ${persona.nombre}`}
              className="size-4 accent-primary"
            />
            <span aria-hidden="true">Líder</span>
          </label>
        ) : null}
      </span>
    </li>
  );
}
