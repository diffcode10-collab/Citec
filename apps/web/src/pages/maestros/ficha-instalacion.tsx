import {
  celularParaWhatsapp,
  NOMBRE_VENCIMIENTO_INSTALACION,
  TIPOS_VENCIMIENTO_INSTALACION,
  type EstadoServicio,
  type SemaforoFechaLimite,
  type TipoVencimientoInstalacion,
} from '@citec/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { CircleAlertIcon, LoaderCircleIcon, PlusIcon } from 'lucide-react';
import { type FormEvent, type ReactNode, useId, useRef, useState } from 'react';
import { toast } from 'sonner';
import { ActivoBadge } from '@/components/activo-badge';
import { EstadoBadge } from '@/components/estado-badge';
import { MotivoDialog } from '@/components/motivo-dialog';
import { PageHeader } from '@/components/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { api, mensajeDeError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { descargarArchivoServicio } from '@/lib/ejecucion';
import { formatearDinero, formatearFecha } from '@/lib/formato';
import { puedeOperar } from '@/lib/permisos';
import { cn } from '@/lib/utils';
import type { InstalacionBase, Tanque } from './instalaciones';

/** Ficha de la instalación (REQ-121): datos, historial, documentos, vencimientos e indicadores. */

interface Vencimiento {
  id: number;
  tipo: TipoVencimientoInstalacion;
  /** `AAAA-MM-DD`. */
  vence: string;
  nota: string | null;
  realizadoEn: string | null;
  tanque: { id: number; serie: string } | null;
  /** `null` si ya se realizó. */
  semaforo: SemaforoFechaLimite | null;
}

interface FichaInstalacion extends InstalacionBase {
  tanques: Tanque[];
  indicadores: {
    servicios: number;
    ejecutados: number;
    reprogramaciones: number;
    cumplimiento: number | null;
    /** Solo llega a los roles que ven montos. */
    montoTotal?: string;
  };
  servicios: {
    id: number;
    codigoActa: string;
    estado: EstadoServicio;
    fechaAsignacion: string;
    fechaProgramada: string | null;
    culminadoEn: string | null;
    reprogramaciones: number;
    actividad: { nombre: string };
    tanque: { serie: string } | null;
    monto?: string | null;
    montoEsFinal?: boolean;
  }[];
  documentos: {
    id: number;
    nombreOriginal: string;
    creadoEn: string;
    tipoDocumento: { nombre: string } | null;
    servicio: { id: number; codigoActa: string };
  }[];
  vencimientos: Vencimiento[];
}

/** Servicios y documentos que se listan antes de «Ver todos». */
const MAXIMO_SERVICIOS = 15;
const MAXIMO_DOCUMENTOS = 8;
const TODA = 'toda';

const claveFicha = (id: number) => ['instalacion', id, 'ficha'] as const;
const hoyLocal = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Lima' });
const dias = (n: number) => `${n} ${n === 1 ? 'día' : 'días'}`;

function Panel({
  titulo,
  accion,
  children,
}: {
  titulo: string;
  accion?: ReactNode;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section
      aria-labelledby={id}
      className="sombra-tarjeta rounded-lg border bg-card p-4 text-card-foreground"
    >
      <div className="mb-3 flex min-h-8 flex-wrap items-center justify-between gap-2">
        <h2 id={id} className="text-base font-semibold">
          {titulo}
        </h2>
        {accion}
      </div>
      {children}
    </section>
  );
}

function Dato({ etiqueta, children }: { etiqueta: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{etiqueta}</dt>
      <dd className="text-sm break-words">{children || '—'}</dd>
    </div>
  );
}

function Indicadores({ indicadores: i }: { indicadores: FichaInstalacion['indicadores'] }) {
  const datos: [string, string][] = [
    ['Servicios', String(i.servicios)],
    ['Ejecutados', String(i.ejecutados)],
    ['Reprogramaciones', String(i.reprogramaciones)],
    ['Ejecutados a tiempo', i.cumplimiento === null ? '—' : `${i.cumplimiento} %`],
    ...(i.montoTotal === undefined
      ? []
      : [['Monto acumulado', formatearDinero(i.montoTotal, 'USD')] as [string, string]]),
  ];
  return (
    <dl className="mb-4 flex flex-wrap gap-x-10 gap-y-3 sombra-tarjeta rounded-lg border bg-card px-4 py-3">
      {datos.map(([etiqueta, valor]) => (
        <div key={etiqueta} className="flex flex-col-reverse">
          <dt className="text-xs text-muted-foreground">{etiqueta}</dt>
          <dd className="cifras text-lg leading-tight font-semibold">{valor}</dd>
        </div>
      ))}
    </dl>
  );
}

function Historial({ servicios }: { servicios: FichaInstalacion['servicios'] }) {
  const [todos, setTodos] = useState(false);
  if (servicios.length === 0) {
    return <p className="text-sm text-muted-foreground">Todavía no tiene servicios.</p>;
  }
  const verMontos = servicios[0]!.monto !== undefined;
  const visibles = todos ? servicios : servicios.slice(0, MAXIMO_SERVICIOS);
  const cabecera = 'px-3';
  return (
    <>
      <div
        role="region"
        aria-label="Historial de servicios"
        tabIndex={0}
        className="overflow-x-auto rounded-md border bg-card outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
      >
        <Table>
          <caption className="sr-only">
            Servicios de la instalación, del más reciente al más antiguo
          </caption>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className={cabecera}>Código de acta</TableHead>
              <TableHead className={cabecera}>Fecha</TableHead>
              <TableHead className={cabecera}>Actividad</TableHead>
              <TableHead className={cabecera}>Estado</TableHead>
              {verMontos ? (
                <TableHead className={cn(cabecera, 'text-right')}>Monto</TableHead>
              ) : null}
            </TableRow>
          </TableHeader>
          <TableBody>
            {visibles.map((s) => {
              const [cuando, fecha] = s.culminadoEn
                ? ['Ejecutado', s.culminadoEn]
                : s.fechaProgramada
                  ? ['Programado', s.fechaProgramada]
                  : ['Asignado', s.fechaAsignacion];
              return (
                <TableRow key={s.id}>
                  <TableHead
                    scope="row"
                    className="h-auto min-w-40 px-3 py-2 align-top whitespace-normal"
                  >
                    <Link
                      to="/servicios/$servicioId"
                      params={{ servicioId: String(s.id) }}
                      className="cifras font-medium break-all text-primary underline-offset-2 hover:underline"
                    >
                      {s.codigoActa}
                    </Link>
                  </TableHead>
                  <TableCell className="cifras px-3 py-2 align-top">
                    {formatearFecha(fecha)}
                    <span className="block text-xs text-muted-foreground">{cuando}</span>
                  </TableCell>
                  <TableCell className="min-w-36 px-3 py-2 align-top whitespace-normal">
                    {s.actividad.nombre}
                    {s.tanque ? (
                      <span className="cifras block text-xs text-muted-foreground">
                        Tanque {s.tanque.serie}
                      </span>
                    ) : null}
                  </TableCell>
                  <TableCell className="px-3 py-2 align-top">
                    <EstadoBadge estado={s.estado} />
                    {s.reprogramaciones > 0 ? (
                      <span className="mt-1 block text-xs text-muted-foreground">
                        {s.reprogramaciones}{' '}
                        {s.reprogramaciones === 1 ? 'reprogramación' : 'reprogramaciones'}
                      </span>
                    ) : null}
                  </TableCell>
                  {verMontos ? (
                    <TableCell className="cifras px-3 py-2 text-right align-top">
                      {formatearDinero(s.monto, 'USD')}
                      {s.monto && !s.montoEsFinal ? (
                        <span className="block text-xs text-muted-foreground">preliminar</span>
                      ) : null}
                    </TableCell>
                  ) : null}
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
      {servicios.length > MAXIMO_SERVICIOS ? (
        <Button
          variant="ghost"
          size="sm"
          className="mt-2"
          aria-expanded={todos}
          onClick={() => setTodos(!todos)}
        >
          {todos ? 'Ver menos' : `Ver los ${servicios.length} servicios`}
        </Button>
      ) : null}
    </>
  );
}

function Documentos({ documentos }: { documentos: FichaInstalacion['documentos'] }) {
  const [todos, setTodos] = useState(false);
  if (documentos.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        Sus servicios todavía no tienen documentos adjuntos.
      </p>
    );
  }
  const visibles = todos ? documentos : documentos.slice(0, MAXIMO_DOCUMENTOS);
  return (
    <>
      <ul className="flex flex-col divide-y">
        {visibles.map((d) => (
          <li key={d.id} className="py-2 text-sm first:pt-0">
            <button
              type="button"
              className="text-left font-medium break-all text-primary underline-offset-2 hover:underline"
              aria-label={`Descargar ${d.nombreOriginal}`}
              onClick={() =>
                void descargarArchivoServicio(d).catch((error: unknown) =>
                  toast.error(mensajeDeError(error)),
                )
              }
            >
              {d.nombreOriginal}
            </button>
            <p className="text-xs text-muted-foreground">
              {d.tipoDocumento ? `${d.tipoDocumento.nombre} · ` : ''}
              <span className="cifras">
                {formatearFecha(d.creadoEn)} · {d.servicio.codigoActa}
              </span>
            </p>
          </li>
        ))}
      </ul>
      {documentos.length > MAXIMO_DOCUMENTOS ? (
        <Button variant="ghost" size="sm" aria-expanded={todos} onClick={() => setTodos(!todos)}>
          {todos ? 'Ver menos' : `Ver los ${documentos.length} documentos`}
        </Button>
      ) : null}
    </>
  );
}

// ───────────── Vencimientos ─────────────

function CampoFecha({
  etiqueta,
  error,
  ayuda,
  ...props
}: { etiqueta: string; error?: string; ayuda?: string } & React.ComponentProps<typeof Input>) {
  const id = useId();
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{etiqueta}</Label>
      <Input
        id={id}
        type="date"
        aria-invalid={error ? true : undefined}
        aria-describedby={error || ayuda ? `${id}-nota` : undefined}
        {...props}
      />
      {error || ayuda ? (
        <p
          id={`${id}-nota`}
          className={cn('text-xs', error ? 'text-error' : 'text-muted-foreground')}
        >
          {error ?? ayuda}
        </p>
      ) : null}
    </div>
  );
}

/** Registrar uno nuevo o, con `realizar`, cerrar el que se hizo y programar el siguiente. */
function DialogoVencimiento({
  ficha,
  realizar,
  onCerrar,
}: {
  ficha: FichaInstalacion;
  realizar: Vencimiento | null;
  onCerrar: () => void;
}) {
  const queryClient = useQueryClient();
  const idTipo = useId();
  const idTanque = useId();
  const idNota = useId();
  const formulario = useRef<HTMLFormElement>(null);
  const [tipo, setTipo] = useState<TipoVencimientoInstalacion>('PREVENTIVO');
  const [tanque, setTanque] = useState(TODA);
  const [fecha, setFecha] = useState(realizar ? hoyLocal() : '');
  const [proximo, setProximo] = useState('');
  const [nota, setNota] = useState('');
  const [validado, setValidado] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const errorFecha = !fecha
    ? 'Indica la fecha'
    : realizar && fecha > hoyLocal()
      ? 'No puede ser una fecha futura'
      : undefined;
  const errorProximo =
    realizar && proximo && proximo <= fecha
      ? 'Debe ser posterior al día en que se realizó'
      : undefined;

  async function enviar(evento: FormEvent) {
    evento.preventDefault();
    setValidado(true);
    setError(null);
    if (errorFecha || errorProximo) {
      // El foco va al primer campo con error, ya marcado en este render.
      requestAnimationFrame(() =>
        formulario.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(),
      );
      return;
    }
    setEnviando(true);
    try {
      const ruta = `/instalaciones/${ficha.id}/vencimientos`;
      const nueva = realizar
        ? await api.post<FichaInstalacion>(`${ruta}/${realizar.id}/realizar`, {
            realizadoEn: fecha,
            proximoVence: proximo || null,
          })
        : await api.post<FichaInstalacion>(ruta, {
            tipo,
            tanqueId: tanque === TODA ? null : Number(tanque),
            vence: fecha,
            nota,
          });
      queryClient.setQueryData(claveFicha(ficha.id), nueva);
      void queryClient.invalidateQueries({ queryKey: ['alertas'] });
      toast.success(realizar ? 'Registrado como realizado' : 'Vencimiento registrado');
      onCerrar();
    } catch (causa) {
      setError(mensajeDeError(causa));
      setEnviando(false);
    }
  }

  return (
    <Dialog open onOpenChange={(abierto) => (abierto || enviando ? undefined : onCerrar())}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {realizar
              ? `${NOMBRE_VENCIMIENTO_INSTALACION[realizar.tipo]}: realizado`
              : 'Registrar vencimiento'}
          </DialogTitle>
          <DialogDescription>
            {realizar
              ? 'Cierra este vencimiento y, si corresponde, programa el siguiente.'
              : 'Se avisa con anticipación en el inicio y por correo.'}
          </DialogDescription>
        </DialogHeader>
        <form
          ref={formulario}
          noValidate
          onSubmit={(evento) => void enviar(evento)}
          className="flex flex-col gap-4"
        >
          {realizar ? null : (
            <>
              <div className="grid gap-1.5">
                <Label htmlFor={idTipo}>Qué vence</Label>
                <Select
                  value={tipo}
                  onValueChange={(v) => setTipo(v as TipoVencimientoInstalacion)}
                  disabled={enviando}
                >
                  <SelectTrigger id={idTipo} className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {TIPOS_VENCIMIENTO_INSTALACION.map((t) => (
                      <SelectItem key={t} value={t}>
                        {NOMBRE_VENCIMIENTO_INSTALACION[t]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor={idTanque}>Tanque</Label>
                <Select value={tanque} onValueChange={setTanque} disabled={enviando}>
                  <SelectTrigger id={idTanque} className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={TODA}>Toda la instalación</SelectItem>
                    {ficha.tanques
                      .filter((t) => t.activo)
                      .map((t) => (
                        <SelectItem key={t.id} value={String(t.id)}>
                          {t.serie} ({t.capacidadGal} gal)
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
              </div>
            </>
          )}
          <CampoFecha
            etiqueta={realizar ? 'Día en que se realizó' : 'Vence el'}
            required
            disabled={enviando}
            value={fecha}
            max={realizar ? hoyLocal() : undefined}
            onChange={(evento) => setFecha(evento.target.value)}
            error={validado ? errorFecha : undefined}
          />
          {realizar ? (
            <CampoFecha
              etiqueta="El siguiente vence el (opcional)"
              disabled={enviando}
              value={proximo}
              onChange={(evento) => setProximo(evento.target.value)}
              error={validado ? errorProximo : undefined}
            />
          ) : (
            <div className="grid gap-1.5">
              <Label htmlFor={idNota}>Nota (opcional)</Label>
              <Input
                id={idNota}
                maxLength={300}
                autoComplete="off"
                disabled={enviando}
                value={nota}
                onChange={(evento) => setNota(evento.target.value)}
              />
            </div>
          )}
          {error ? (
            <p role="alert" className="flex items-start gap-2 text-sm text-error">
              <CircleAlertIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
              {error}
            </p>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={enviando} onClick={onCerrar}>
              Cancelar
            </Button>
            <Button type="submit" disabled={enviando}>
              {enviando ? <LoaderCircleIcon aria-hidden="true" className="animate-spin" /> : null}
              Guardar
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Vencimientos({
  vencimientos,
  operar,
  onRealizar,
  onAnular,
}: {
  vencimientos: Vencimiento[];
  operar: boolean;
  onRealizar: (v: Vencimiento) => void;
  onAnular: (v: Vencimiento) => void;
}) {
  const vigentes = vencimientos.filter((v) => !v.realizadoEn);
  const realizados = vencimientos
    .filter((v) => v.realizadoEn)
    .sort((a, b) => b.realizadoEn!.localeCompare(a.realizadoEn!));
  const nombre = (v: Vencimiento) =>
    `${NOMBRE_VENCIMIENTO_INSTALACION[v.tipo]}${v.tanque ? ` · tanque ${v.tanque.serie}` : ''}`;
  return (
    <>
      {vigentes.length === 0 ? (
        <p className="text-sm text-muted-foreground">No hay vencimientos registrados.</p>
      ) : (
        <ul className="flex flex-col divide-y">
          {vigentes.map((v) => {
            const { nivel, dias: faltan } = v.semaforo ?? { nivel: 'NORMAL', dias: 0 };
            return (
              <li key={v.id} className="py-2 text-sm first:pt-0">
                <p className="font-medium">{nombre(v)}</p>
                <p
                  className={cn(
                    'text-xs text-muted-foreground',
                    nivel === 'VENCIDO' && 'font-medium text-error',
                    nivel === 'ALERTA' && 'font-medium text-advertencia',
                  )}
                >
                  {faltan < 0
                    ? `Venció hace ${dias(-faltan)}`
                    : faltan === 0
                      ? 'Vence hoy'
                      : `Vence en ${dias(faltan)}`}{' '}
                  <span className="cifras">({formatearFecha(v.vence)})</span>
                </p>
                {v.nota ? <p className="text-xs text-muted-foreground">{v.nota}</p> : null}
                {operar ? (
                  <div className="mt-1 -ml-3 flex">
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`Marcar como realizado: ${nombre(v)}`}
                      onClick={() => onRealizar(v)}
                    >
                      Realizado
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-destructive hover:text-destructive"
                      aria-label={`Anular: ${nombre(v)}`}
                      onClick={() => onAnular(v)}
                    >
                      Anular
                    </Button>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
      {realizados.length > 0 ? (
        <details className="mt-2 border-t pt-2 text-sm">
          <summary className="cursor-pointer text-xs font-medium">
            Realizados ({realizados.length})
          </summary>
          <ul className="mt-1 text-xs text-muted-foreground">
            {realizados.map((v) => (
              <li key={v.id} className="py-0.5">
                <span className="cifras">{formatearFecha(v.realizadoEn)}</span> · {nombre(v)}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </>
  );
}

// ───────────── Página ─────────────

export function PaginaFichaInstalacion({ instalacionId }: { instalacionId: number }) {
  const { usuario } = useAuth();
  const queryClient = useQueryClient();
  const [dialogo, setDialogo] = useState<{ realizar: Vencimiento | null } | null>(null);
  const [anular, setAnular] = useState<Vencimiento | null>(null);
  const consulta = useQuery({
    queryKey: claveFicha(instalacionId),
    queryFn: () => api.get<FichaInstalacion>(`/instalaciones/${instalacionId}/ficha`),
    enabled: Number.isInteger(instalacionId) && instalacionId > 0,
  });
  const ficha = consulta.data;

  if (consulta.isError || !(Number.isInteger(instalacionId) && instalacionId > 0)) {
    return (
      <>
        <PageHeader titulo="Instalación" />
        <div role="alert" className="rounded-md bg-error-fondo px-4 py-3 text-sm text-error">
          {consulta.isError ? mensajeDeError(consulta.error) : 'La instalación no existe.'}
        </div>
      </>
    );
  }
  if (!ficha) {
    return (
      <div aria-busy="true" className="flex flex-col gap-4">
        <Skeleton className="h-10 w-72" />
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  const operar = puedeOperar(usuario?.rol) && ficha.activo;
  const celular = celularParaWhatsapp(ficha.contactoTelefono);
  const lugar = [ficha.direccion, ficha.distrito, ficha.provincia, ficha.departamento];
  return (
    <>
      <PageHeader
        titulo={`Instalación ${ficha.numero}`}
        descripcion={ficha.razonSocial}
        className="mb-3"
      />
      <div className="mb-5 flex flex-wrap items-center gap-2">
        <Badge variant="outline">{ficha.base.nombre}</Badge>
        {ficha.tipo ? <Badge variant="secondary">{ficha.tipo.nombre}</Badge> : null}
        {ficha.activo ? null : <ActivoBadge activo={false} />}
      </div>

      <Indicadores indicadores={ficha.indicadores} />

      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="flex min-w-0 flex-col gap-5">
          <Panel titulo="Historial de servicios">
            <Historial servicios={ficha.servicios} />
          </Panel>
          <Panel titulo="Documentos">
            <Documentos documentos={ficha.documentos} />
          </Panel>
        </div>
        <div className="flex min-w-0 flex-col gap-5">
          <Panel
            titulo="Vencimientos"
            accion={
              operar ? (
                <Button size="sm" variant="outline" onClick={() => setDialogo({ realizar: null })}>
                  <PlusIcon aria-hidden="true" />
                  Registrar
                </Button>
              ) : null
            }
          >
            <Vencimientos
              vencimientos={ficha.vencimientos}
              operar={operar}
              onRealizar={(v) => setDialogo({ realizar: v })}
              onAnular={setAnular}
            />
          </Panel>
          <Panel titulo="Contacto y acceso">
            <dl className="grid gap-3">
              <Dato etiqueta="Contacto">{ficha.contactoNombre}</Dato>
              <Dato etiqueta="Teléfono">
                {ficha.contactoTelefono && celular ? (
                  <a
                    href={`tel:+${celular}`}
                    className="cifras text-primary underline-offset-2 hover:underline"
                  >
                    {ficha.contactoTelefono}
                  </a>
                ) : (
                  ficha.contactoTelefono
                )}
              </Dato>
              <Dato etiqueta="Correo">{ficha.contactoCorreo}</Dato>
              <Dato etiqueta="Dirección">{lugar.filter(Boolean).join(', ')}</Dato>
              <Dato etiqueta="Requisitos de acceso">{ficha.requisitosAcceso}</Dato>
              {ficha.observaciones ? (
                <Dato etiqueta="Observaciones">{ficha.observaciones}</Dato>
              ) : null}
            </dl>
          </Panel>
          <Panel titulo="Tanques">
            {ficha.tanques.length === 0 ? (
              <p className="text-sm text-muted-foreground">No tiene tanques registrados.</p>
            ) : (
              <ul className="flex flex-col divide-y">
                {ficha.tanques.map((t) => (
                  <li key={t.id} className="py-2 text-sm first:pt-0 last:pb-0">
                    <span className="cifras font-medium">{t.serie}</span>
                    {t.activo ? null : (
                      <span className="text-xs text-muted-foreground"> (inactivo)</span>
                    )}
                    <span className="block text-xs text-muted-foreground">
                      {[
                        `${t.capacidadGal} gal`,
                        t.tipo?.nombre,
                        t.anioFabricacion && `fabricado en ${t.anioFabricacion}`,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      </div>

      {dialogo ? (
        <DialogoVencimiento
          ficha={ficha}
          realizar={dialogo.realizar}
          onCerrar={() => setDialogo(null)}
        />
      ) : null}
      <MotivoDialog
        abierto={anular !== null}
        onAbiertoChange={(abierto) => (abierto ? undefined : setAnular(null))}
        titulo="Anular vencimiento"
        descripcion="Deja de avisar. Queda en la bitácora con tu nombre."
        textoConfirmar="Anular"
        destructivo
        onConfirmar={async (motivo) => {
          if (!anular) return;
          try {
            const nueva = await api.post<FichaInstalacion>(
              `/instalaciones/${ficha.id}/vencimientos/${anular.id}/anular`,
              { motivo },
            );
            queryClient.setQueryData(claveFicha(ficha.id), nueva);
            void queryClient.invalidateQueries({ queryKey: ['alertas'] });
            toast.success('Vencimiento anulado');
            setAnular(null);
          } catch (error) {
            toast.error(mensajeDeError(error));
          }
        }}
      />
    </>
  );
}
