import { CheckIcon, CircleAlertIcon, CopyIcon, Share2Icon } from 'lucide-react';
import {
  compararPrioridad,
  ETIQUETA_HOMOLOGACION_LISTA,
  etiquetaPrioridad,
  homologacionLista,
  lineasNotaServicio,
  textoMaterial,
  textoNumeroDia,
} from '@citec/shared';
import { Link } from '@tanstack/react-router';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { BotonDescarga } from '@/components/boton-descarga';
import { PageHeader } from '@/components/page-header';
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
import { Textarea } from '@/components/ui/textarea';
import { mensajeDeError } from '@/lib/api';
import { useDescarga } from '@/lib/control';
import {
  useAgenda,
  useMaterialDelDia,
  type MaterialDelDia,
  type ServicioAgenda,
} from '@/lib/datos';
import { textoHorarioDia } from '@/lib/dias';
import { hoyISO } from '@/lib/formato';
import { textoPersonal } from '@/lib/personal-dia';
import { cn } from '@/lib/utils';
import { useBasesVisibles } from './gantt';

// ───────────── Armado del texto de la nota ─────────────

const fmtFechaLarga = new Intl.DateTimeFormat('es-PE', {
  weekday: 'long',
  day: '2-digit',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});

/** `Date` a medianoche UTC, estable para dar formato sin saltos de zona horaria. */
function fechaUTC(iso: string): Date {
  return new Date(`${iso}T00:00:00Z`);
}

/** «1 servicio» / «3 servicios», con su palabra en singular o plural. */
function contar(n: number, singular: string, plural: string): string {
  return `${n} ${n === 1 ? singular : plural}`;
}

function capitalizar(texto: string): string {
  return texto ? texto.charAt(0).toUpperCase() + texto.slice(1) : texto;
}

/** Una cuadrilla con los servicios que tiene programados ese día. */
interface GrupoCuadrilla {
  id: number;
  codigo: string;
  nombre: string | null;
  servicios: ServicioAgenda[];
}

/**
 * Dentro de una cuadrilla: primero por hora (los sin hora al final), a igual hora la prioridad
 * Alta primero (REQ-055) y luego por instalación.
 */
function ordenarServicios(a: ServicioAgenda, b: ServicioAgenda): number {
  const horaA = a.horaProgramada ?? '99:99';
  const horaB = b.horaProgramada ?? '99:99';
  if (horaA !== horaB) return horaA.localeCompare(horaB);
  return (
    compararPrioridad(a.prioridad, b.prioridad) ||
    a.instalacion.numero.localeCompare(b.instalacion.numero)
  );
}

/** Agrupa los servicios por cuadrilla y los ordena para que la nota salga estable. */
function agruparPorCuadrilla(servicios: ServicioAgenda[]): GrupoCuadrilla[] {
  const porCuadrilla = new Map<number, GrupoCuadrilla>();
  for (const servicio of servicios) {
    let grupo = porCuadrilla.get(servicio.cuadrillaId);
    if (!grupo) {
      grupo = {
        id: servicio.cuadrillaId,
        codigo: servicio.cuadrilla.codigo,
        nombre: servicio.cuadrilla.nombre,
        servicios: [],
      };
      porCuadrilla.set(servicio.cuadrillaId, grupo);
    }
    grupo.servicios.push(servicio);
  }
  const grupos = [...porCuadrilla.values()].sort((a, b) => a.codigo.localeCompare(b.codigo));
  for (const grupo of grupos) grupo.servicios.sort(ordenarServicios);
  return grupos;
}

/** REQ-113: material de cada servicio del día, por su id. */
type Materiales = ReadonlyMap<number, MaterialDelDia>;

/** Líneas de un servicio en la nota: horario, instalación, actividad, personal, vehículo y marcas. */
function lineasDeServicio(servicio: ServicioAgenda, material?: Materiales): string[] {
  const lineas: string[] = [];
  // REQ-080: con varios turnos, «08:00–12:00 y 14:00–18:00».
  const hora = textoHorarioDia({
    horaInicio: servicio.horaProgramada,
    horaFin: servicio.horaFin,
    turnos: servicio.turnos,
  });
  // REQ-057: un servicio de varios días dice qué día del plan es («día 2/4»).
  const dia =
    servicio.dia && servicio.dia.total > 1
      ? ` · Día ${textoNumeroDia(servicio.dia.numero, servicio.dia.total)}`
      : '';
  lineas.push(
    `• ${hora}${dia} · Inst. ${servicio.instalacion.numero} · ${servicio.instalacion.razonSocial}`,
  );
  lineas.push(`   ${servicio.actividad.nombre} · Acta ${servicio.codigoActa}`);
  // REQ-086: datos de la instalación, «---» y el servicio con su comentario.
  if (servicio.nota) lineas.push(...lineasNotaServicio(servicio.nota));
  // REQ-059: quién va ese día (el personal asignado al día, no la plantilla).
  const personal = textoPersonal(servicio.personal);
  if (personal) lineas.push(`   Personal: ${personal}`);
  // REQ-093: el vehículo elegido al programar.
  if (servicio.vehiculo) {
    const { placa, marca, modelo } = servicio.vehiculo;
    lineas.push(`   Vehículo: ${placa} · ${marca} ${modelo}`);
  }
  const suyo = material?.get(servicio.id);
  if (suyo) {
    const texto = textoMaterial(suyo);
    lineas.push(suyo.estado === 'FALTA' ? `   ⚠️ ${texto}` : `   📦 Material: ${texto}`);
  }
  const marcas: string[] = [];
  const prioridad = etiquetaPrioridad(servicio.prioridad);
  if (prioridad) marcas.push(`Prioridad ${prioridad.toLowerCase()}`);
  if (servicio.coordinadoConCliente) marcas.push('🤝 Coordinado con cliente');
  if (servicio.requiereHomologacion) {
    marcas.push(
      homologacionLista(servicio)
        ? `🛡️ ${ETIQUETA_HOMOLOGACION_LISTA}`
        : '🛡️ Requiere homologación',
    );
  }
  if (marcas.length > 0) lineas.push(`   ${marcas.join(' · ')}`);
  return lineas;
}

/** «CTL-01 · Nombre», o «Cuadrilla armada» si se armó al programar (REQ-087). */
function nombreDeCuadrilla(servicio: ServicioAgenda): string {
  if (servicio.armada) return 'Cuadrilla armada';
  const { codigo, nombre } = servicio.cuadrilla;
  return nombre ? `${codigo} · ${nombre}` : codigo;
}

/**
 * Nota de un solo servicio (REQ-093), para enviarla por separado a su equipo: el mismo detalle
 * que lleva en la nota del día, con su base, su fecha y su cuadrilla.
 */
export function construirNotaServicio(
  servicio: ServicioAgenda,
  baseNombre: string,
  fecha: string,
  material?: Materiales,
): string {
  return [
    `📋 Programación — ${baseNombre || 'Base'}`,
    `📅 ${capitalizar(fmtFechaLarga.format(fechaUTC(fecha)))}`,
    `👥 ${nombreDeCuadrilla(servicio)}`,
    '',
    ...lineasDeServicio(servicio, material),
  ].join('\n');
}

/** Clave estable de un servicio en un día (un servicio puede tener varios días). */
const claveDeNota = (servicio: ServicioAgenda) =>
  `${servicio.id}-${servicio.dia?.id ?? servicio.fechaProgramada}`;

/**
 * Texto plano de la programación del día, listo para pegar en WhatsApp: encabezado con base
 * y fecha, un resumen por cuadrilla (con cuántos servicios) y el detalle de cada servicio.
 * Si no hay nada programado, el propio texto lo dice.
 */
export function construirNota(
  servicios: ServicioAgenda[],
  baseNombre: string,
  fecha: string,
  material?: Materiales,
): string {
  const encabezado = [
    `📋 Programación diaria — ${baseNombre || 'Base'}`,
    `📅 ${capitalizar(fmtFechaLarga.format(fechaUTC(fecha)))}`,
  ];

  if (servicios.length === 0) {
    return [...encabezado, '', 'Sin servicios programados para esta fecha.'].join('\n');
  }

  const grupos = agruparPorCuadrilla(servicios);
  const lineas = [
    ...encabezado,
    '',
    `Resumen: ${contar(servicios.length, 'servicio', 'servicios')} en ${contar(
      grupos.length,
      'cuadrilla',
      'cuadrillas',
    )}.`,
  ];

  for (const grupo of grupos) {
    const nombreCuadrilla = grupo.nombre ? `${grupo.codigo} · ${grupo.nombre}` : grupo.codigo;
    lineas.push('');
    lineas.push(
      `👥 ${nombreCuadrilla} — ${contar(grupo.servicios.length, 'servicio', 'servicios')}`,
    );
    for (const servicio of grupo.servicios) {
      lineas.push('');
      lineas.push(...lineasDeServicio(servicio, material));
    }
  }

  return lineas.join('\n');
}

// ───────────── Página ─────────────

type EstadoCopia = 'inactivo' | 'ok' | 'error';

export function PaginaNotaDiaria() {
  const bases = useBasesVisibles();
  const basesLista = bases.lista;

  const [baseId, setBaseId] = useState<number | null>(null);
  const [fecha, setFecha] = useState<string>(() => hoyISO());

  const notaId = useId();

  // Arranca en la base del usuario (la primera de las suyas).
  useEffect(() => {
    if (baseId === null && bases.inicial) setBaseId(bases.inicial.id);
  }, [baseId, bases.inicial]);

  const agenda = useAgenda({ desde: fecha, hasta: fecha, baseId });
  const servicios = useMemo(() => agenda.data ?? [], [agenda.data]);

  const baseActual = basesLista.find((base) => base.id === baseId);
  const baseNombre = baseActual?.nombre ?? '';
  const { descargar, enCurso, error: errorDescarga } = useDescarga();
  const materialDelDia = useMaterialDelDia(baseId, fecha);
  const material = useMemo(
    () => new Map((materialDelDia.data ?? []).map((m) => [m.servicioId, m])),
    [materialDelDia.data],
  );
  // La agenda repite el servicio por cada día suyo: aquí se cuenta una vez.
  const conFaltantes = [...material.values()].filter((m) => m.estado === 'FALTA').length;
  const nota = useMemo(
    () => construirNota(servicios, baseNombre, fecha, material),
    [servicios, baseNombre, fecha, material],
  );

  // ── Copiar al portapapeles con confirmación accesible (región role="status") ──
  const [estadoCopia, setEstadoCopia] = useState<EstadoCopia>('inactivo');
  const [mensajeCopia, setMensajeCopia] = useState('');
  const ultimoMensaje = useRef('');
  const temporizador = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (temporizador.current) clearTimeout(temporizador.current);
    };
  }, []);

  function anunciar(texto: string) {
    // VoiceOver ignora un mensaje idéntico al anterior: un espacio fino lo diferencia sin leerse.
    let mensaje = texto;
    if (mensaje === ultimoMensaje.current) mensaje += '\u00A0';
    ultimoMensaje.current = mensaje;
    setMensajeCopia(mensaje);
  }

  async function copiar() {
    try {
      await navigator.clipboard.writeText(nota);
      setEstadoCopia('ok');
      anunciar('Copiado');
    } catch {
      // El portapapeles puede estar denegado o sin contexto seguro: también lo avisamos.
      setEstadoCopia('error');
      anunciar('No se pudo copiar');
    }
    if (temporizador.current) clearTimeout(temporizador.current);
    temporizador.current = setTimeout(() => {
      setEstadoCopia('inactivo');
      setMensajeCopia('');
      ultimoMensaje.current = '';
    }, 2500);
  }

  // ── Compartir: Web Share API si existe; si no, enlace a WhatsApp ──
  const compartirNativo = typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  const waHref = useMemo(() => `https://wa.me/?text=${encodeURIComponent(nota)}`, [nota]);

  async function compartir() {
    try {
      await navigator.share({ title: `Programación — ${baseNombre}`, text: nota });
    } catch {
      // El usuario canceló el diálogo nativo o no se pudo compartir: sin acción.
    }
  }

  // ── REQ-093: una nota por servicio, en el mismo orden que la nota del día ──
  const notasPorServicio = useMemo(
    () =>
      agruparPorCuadrilla(servicios).flatMap((grupo) =>
        grupo.servicios.map((servicio) => ({
          clave: claveDeNota(servicio),
          servicio,
          texto: construirNotaServicio(servicio, baseNombre, fecha, material),
        })),
      ),
    [servicios, baseNombre, fecha, material],
  );
  const [copiaServicio, setCopiaServicio] = useState<{ clave: string; ok: boolean } | null>(null);
  const temporizadorServicio = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    return () => {
      if (temporizadorServicio.current) clearTimeout(temporizadorServicio.current);
    };
  }, []);

  async function copiarServicio(clave: string, texto: string) {
    let ok = true;
    try {
      await navigator.clipboard.writeText(texto);
    } catch {
      ok = false;
    }
    setCopiaServicio({ clave, ok });
    if (temporizadorServicio.current) clearTimeout(temporizadorServicio.current);
    temporizadorServicio.current = setTimeout(() => setCopiaServicio(null), 2500);
  }

  const sinBases = !bases.isLoading && basesLista.length === 0;
  // Espera también el material: una nota copiada antes saldría sin sus faltantes.
  const cargando = bases.isLoading || agenda.isLoading || materialDelDia.isLoading;
  const error = bases.isError ? bases.error : agenda.isError ? agenda.error : null;
  const vacio = !cargando && !error && baseId !== null && servicios.length === 0;

  return (
    <>
      <PageHeader
        titulo="Nota diaria"
        descripcion="Genera el texto de la programación del día, por base, para copiarlo o compartirlo por WhatsApp."
        acciones={
          <>
            {(['pdf', 'xlsx'] as const).map((formato) => (
              <BotonDescarga
                key={formato}
                descargando={enCurso === `diaria-${formato}`}
                disabled={baseId === null}
                onClick={() =>
                  void descargar(
                    `diaria-${formato}`,
                    `/programacion/formatos/diaria.${formato}`,
                    { baseId, fecha },
                    `FO-OP-08-programacion-diaria-${baseActual?.codigo ?? 'base'}-${fecha}.${formato}`,
                  )
                }
              >
                Programación diaria ({formato === 'pdf' ? 'PDF' : 'Excel'})
              </BotonDescarga>
            ))}
          </>
        }
      />

      {errorDescarga ? (
        <div role="alert" className="mb-4 rounded-md bg-error-fondo px-4 py-3 text-sm text-error">
          No se pudo descargar la programación diaria: {errorDescarga.mensaje}
        </div>
      ) : null}

      <div className="mb-4 flex flex-wrap items-end gap-3">
        <div className="grid gap-1.5">
          <Label htmlFor="nota-base">Base</Label>
          <Select
            value={baseId === null ? '' : String(baseId)}
            onValueChange={(valor) => setBaseId(Number(valor))}
            disabled={basesLista.length === 0}
          >
            <SelectTrigger id="nota-base" size="sm" className="w-44" aria-label="Base">
              <SelectValue placeholder="Elige la base" />
            </SelectTrigger>
            <SelectContent>
              {basesLista.map((base) => (
                <SelectItem key={base.id} value={String(base.id)}>
                  {base.nombre}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="grid gap-1.5">
          <Label htmlFor="nota-fecha">Fecha</Label>
          <Input
            id="nota-fecha"
            type="date"
            value={fecha}
            onChange={(evento) => setFecha(evento.target.value || hoyISO())}
            className="w-44"
          />
        </div>

        <Button variant="outline" size="sm" onClick={() => setFecha(hoyISO())}>
          Hoy
        </Button>
      </div>

      {error ? (
        <div role="alert" className="rounded-md bg-error-fondo px-4 py-3 text-sm text-error">
          {mensajeDeError(error)}
        </div>
      ) : cargando ? (
        <Skeleton className="h-72 w-full" />
      ) : sinBases ? (
        <div className="rounded-lg border px-4 py-10 text-center text-sm text-muted-foreground">
          Tu usuario no tiene bases asignadas para ver la programación.
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {vacio ? (
            <div
              role="status"
              className="rounded-lg border border-dashed px-4 py-6 text-center text-sm text-muted-foreground"
            >
              No hay servicios programados el {capitalizar(fmtFechaLarga.format(fechaUTC(fecha)))}
              {baseNombre ? ` en ${baseNombre}` : ''}. Igual puedes copiar la nota: avisa que el día
              está libre.
            </div>
          ) : null}

          {materialDelDia.isError ? (
            <p role="alert" className="rounded-md bg-error-fondo px-4 py-3 text-sm text-error">
              La nota salió sin el material: {mensajeDeError(materialDelDia.error)}
            </p>
          ) : conFaltantes > 0 ? (
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md bg-advertencia-fondo px-4 py-3 text-sm text-advertencia">
              <CircleAlertIcon aria-hidden="true" className="size-4 shrink-0" />
              {conFaltantes === 1
                ? 'A 1 servicio le falta material.'
                : `A ${conFaltantes} servicios les falta material.`}
              <Link
                to="/programacion/requerimiento"
                className="font-medium underline underline-offset-4"
              >
                Ver el requerimiento
              </Link>
            </p>
          ) : null}

          <div className="grid gap-1.5">
            <Label htmlFor={notaId}>Nota para WhatsApp</Label>
            <Textarea
              id={notaId}
              readOnly
              spellCheck={false}
              value={nota}
              rows={12}
              className="max-h-[65vh] overflow-auto font-mono text-sm leading-relaxed"
            />
          </div>

          <div
            className="flex flex-wrap items-center gap-2"
            role="group"
            aria-label="Acciones de la nota"
          >
            <Button type="button" onClick={() => void copiar()}>
              {estadoCopia === 'ok' ? (
                <CheckIcon aria-hidden="true" />
              ) : (
                <CopyIcon aria-hidden="true" />
              )}
              Copiar
            </Button>

            {compartirNativo ? (
              <Button type="button" variant="outline" onClick={() => void compartir()}>
                <Share2Icon aria-hidden="true" />
                Compartir
              </Button>
            ) : (
              <Button asChild variant="outline">
                <a href={waHref} target="_blank" rel="noopener noreferrer">
                  <Share2Icon aria-hidden="true" />
                  Compartir por WhatsApp
                </a>
              </Button>
            )}

            {/* La región viva es la confirmación visible y la que anuncian los lectores de pantalla. */}
            <span
              role="status"
              aria-live="polite"
              className={cn(
                'inline-flex items-center gap-1 text-sm font-medium transition-opacity',
                estadoCopia === 'inactivo' ? 'opacity-0' : 'opacity-100',
                estadoCopia === 'error' ? 'text-error' : 'text-primary',
              )}
            >
              {estadoCopia === 'ok' ? (
                <CheckIcon aria-hidden="true" className="size-4" />
              ) : estadoCopia === 'error' ? (
                <CircleAlertIcon aria-hidden="true" className="size-4" />
              ) : null}
              {mensajeCopia}
            </span>
          </div>

          {notasPorServicio.length > 0 ? (
            <section aria-labelledby={`${notaId}-servicios`} className="mt-4 flex flex-col gap-3">
              <div>
                <h2 id={`${notaId}-servicios`} className="text-base font-semibold">
                  Una nota por servicio
                </h2>
                <p className="text-sm text-muted-foreground">
                  Para enviar a cada equipo solo lo suyo. Cada nota lleva su cuadrilla, su personal
                  y los datos de la instalación.
                </p>
              </div>
              <ul className="grid gap-3 xl:grid-cols-2">
                {notasPorServicio.map(({ clave, servicio, texto }) => {
                  const copia = copiaServicio?.clave === clave ? copiaServicio : null;
                  const titulo = `Inst. ${servicio.instalacion.numero} · ${servicio.instalacion.razonSocial}`;
                  return (
                    <li key={clave} className="flex min-w-0 flex-col gap-2 rounded-lg border p-3">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h3 className="text-sm font-semibold break-words">{titulo}</h3>
                          <p className="text-xs text-muted-foreground">
                            {nombreDeCuadrilla(servicio)} · Acta {servicio.codigoActa}
                          </p>
                        </div>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => void copiarServicio(clave, texto)}
                          aria-label={`Copiar la nota de ${titulo}`}
                        >
                          {copia?.ok ? (
                            <CheckIcon aria-hidden="true" />
                          ) : (
                            <CopyIcon aria-hidden="true" />
                          )}
                          {copia ? (copia.ok ? 'Copiado' : 'No se pudo copiar') : 'Copiar'}
                        </Button>
                      </div>
                      <pre className="max-h-64 overflow-auto rounded-md bg-muted/50 p-2 font-mono text-xs leading-relaxed break-words whitespace-pre-wrap">
                        {texto}
                      </pre>
                    </li>
                  );
                })}
              </ul>
              <span role="status" aria-live="polite" className="sr-only">
                {copiaServicio
                  ? copiaServicio.ok
                    ? 'Nota del servicio copiada'
                    : 'No se pudo copiar la nota del servicio'
                  : ''}
              </span>
            </section>
          ) : null}
        </div>
      )}
    </>
  );
}
