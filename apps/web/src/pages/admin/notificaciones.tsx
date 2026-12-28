import {
  CircleAlertIcon,
  CircleCheckIcon,
  CircleMinusIcon,
  CircleXIcon,
  ClockIcon,
  LoaderCircleIcon,
  MailIcon,
  PlayIcon,
  type LucideIcon,
} from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { PageHeader } from '@/components/page-header';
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { mensajeDeError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import {
  ESTADOS_NOTIFICACION,
  PROCESOS_NOTIFICACION,
  TIPOS_NOTIFICACION,
  useCorreoPrueba,
  useEjecutarProceso,
  useNotificaciones,
  type EstadoNotificacion,
  type Notificacion,
  type ProcesoNotificacion,
  type ResumenProceso,
} from '@/lib/control';
import { formatearFecha, formatearFechaHora } from '@/lib/formato';
import { puedeAdministrar } from '@/lib/permisos';
import { cn } from '@/lib/utils';
import { AvisosPorCorreo, ServidorDeCorreo } from './correo';

const TODOS = '__todos__';
const POR_PAGINA = 50;
const COLUMNAS = 7;

// ───────────── Estado: etiqueta + ícono + color (nunca solo color) ─────────────

const PRESENTACION: Record<
  EstadoNotificacion,
  { etiqueta: string; icono: LucideIcon; clases: string }
> = {
  ENVIADA: { etiqueta: 'Enviada', icono: CircleCheckIcon, clases: 'bg-exito-fondo text-exito' },
  PENDIENTE: { etiqueta: 'Pendiente', icono: ClockIcon, clases: 'bg-info-fondo text-info' },
  ERROR: { etiqueta: 'Error', icono: CircleXIcon, clases: 'bg-error-fondo text-error' },
  OMITIDA: {
    etiqueta: 'Omitida',
    icono: CircleMinusIcon,
    clases: 'border border-border bg-muted text-muted-foreground',
  },
};

function EstadoNotificacionBadge({ estado }: { estado: EstadoNotificacion }) {
  const { etiqueta, icono: Icono, clases } = PRESENTACION[estado];
  return (
    <span
      className={cn(
        'inline-flex w-fit items-center gap-1 rounded-sm px-1.5 py-0.5 text-xs font-medium whitespace-nowrap',
        clases,
      )}
    >
      <Icono aria-hidden="true" className="size-3 shrink-0" />
      {etiqueta}
    </span>
  );
}

function nombreTipo(tipo: string): string {
  return TIPOS_NOTIFICACION[tipo] ?? tipo;
}

// ───────────── Resumen de un proceso ejecutado ─────────────

const ETIQUETAS_RESUMEN: Record<string, string> = {
  horas: 'Plazo (horas)',
  hoy: 'Fecha revisada',
  revisados: 'Servicios revisados',
  marcados: 'Marcados fuera de plazo',
  adicionales: 'Adicionales pendientes',
  bases: 'Bases avisadas',
  reintentadas: 'Reintentadas',
  creadas: 'Correos creados',
  enviadas: 'Enviados',
  omitidas: 'Omitidos',
  conError: 'Con error',
};

/** Aplana el resumen (incluido `notificaciones`, que viene anidado) en pares etiqueta/valor. */
function filasResumen(
  resumen: ResumenProceso,
): { clave: string; etiqueta: string; valor: string }[] {
  const filas: { clave: string; etiqueta: string; valor: string }[] = [];
  for (const [clave, valor] of Object.entries(resumen)) {
    if (valor && typeof valor === 'object') {
      filas.push(...filasResumen(valor as ResumenProceso));
    } else if (typeof valor === 'number' || typeof valor === 'string') {
      filas.push({
        clave,
        etiqueta: ETIQUETAS_RESUMEN[clave] ?? clave,
        valor:
          clave === 'hoy' && typeof valor === 'string'
            ? formatearFecha(valor)
            : typeof valor === 'number'
              ? valor.toLocaleString('es-PE')
              : valor,
      });
    }
  }
  return filas;
}

function TarjetaProceso({ proceso }: { proceso: (typeof PROCESOS_NOTIFICACION)[number] }) {
  const ejecutar = useEjecutarProceso();
  const tituloId = useId();
  const resumen = ejecutar.data ? filasResumen(ejecutar.data) : null;
  return (
    <section
      aria-labelledby={tituloId}
      className="flex flex-col justify-between gap-3 rounded-lg border bg-background p-4"
    >
      <div>
        <h3 id={tituloId} className="text-sm font-semibold">
          {proceso.nombre}
        </h3>
        <p className="mt-1 text-sm text-muted-foreground">{proceso.descripcion}</p>
      </div>
      <div className="flex flex-col gap-2">
        <Button
          variant="outline"
          size="sm"
          className="w-fit"
          disabled={ejecutar.isPending}
          onClick={() => ejecutar.mutate(proceso.codigo as ProcesoNotificacion)}
        >
          {ejecutar.isPending ? (
            <LoaderCircleIcon aria-hidden="true" className="animate-spin" />
          ) : (
            <PlayIcon aria-hidden="true" />
          )}
          {ejecutar.isPending ? 'Ejecutando…' : 'Ejecutar ahora'}
          <span className="sr-only">: {proceso.nombre}</span>
        </Button>
        <div role="status" className="text-sm">
          {ejecutar.isError ? (
            <p className="flex items-center gap-1 text-error">
              <CircleAlertIcon aria-label="Error" className="size-4 shrink-0" />
              {mensajeDeError(ejecutar.error)}
            </p>
          ) : resumen ? (
            <div className="rounded-md bg-muted p-2">
              <p className="mb-1 text-xs font-semibold">Resultado de {proceso.nombre}</p>
              <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-0.5 text-xs">
                {resumen.map((fila, indice) => (
                  <div key={`${fila.clave}-${indice}`} className="contents">
                    <dt className="text-muted-foreground">{fila.etiqueta}</dt>
                    <dd className="cifras text-right font-medium">{fila.valor}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}

// ───────────── Correo de prueba ─────────────

function mensajePrueba(resultado: Notificacion | null): {
  tono: 'ok' | 'aviso' | 'error';
  texto: string;
} {
  if (!resultado) {
    return { tono: 'error', texto: 'No se registró el correo de prueba. Inténtalo de nuevo.' };
  }
  switch (resultado.estado) {
    case 'ENVIADA':
      return { tono: 'ok', texto: `Correo enviado a ${resultado.destinatarios}.` };
    case 'OMITIDA':
      return {
        tono: 'aviso',
        texto: `${resultado.error ?? 'Sin motivo'}: el correo quedó omitido.`,
      };
    case 'ERROR':
      return {
        tono: 'error',
        texto: `No se pudo enviar: ${resultado.error ?? 'error desconocido'}.`,
      };
    case 'PENDIENTE':
      return { tono: 'aviso', texto: 'El correo quedó pendiente de envío.' };
  }
}

function DialogoCorreoPrueba({
  abierto,
  onAbierto,
}: {
  abierto: boolean;
  onAbierto: (abierto: boolean) => void;
}) {
  const prueba = useCorreoPrueba();
  const [correo, setCorreo] = useState('');
  const pistaId = useId();
  const resultado = prueba.isSuccess ? mensajePrueba(prueba.data) : null;

  function enviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (!evento.currentTarget.checkValidity()) return;
    prueba.mutate(correo.trim());
  }

  return (
    <Dialog
      open={abierto}
      onOpenChange={(nuevo) => {
        onAbierto(nuevo);
        if (!nuevo) prueba.reset();
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Enviar correo de prueba</DialogTitle>
          <DialogDescription>
            Comprueba el envío con la cuenta configurada. El intento queda en el registro.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={enviar} className="grid gap-4">
          <div className="grid gap-1.5">
            <Label htmlFor="prueba-correo">Correo de destino</Label>
            <span id={pistaId} className="text-xs text-muted-foreground">
              Formato: nombre@empresa.com
            </span>
            <Input
              id="prueba-correo"
              type="email"
              required
              maxLength={160}
              autoComplete="email"
              spellCheck={false}
              aria-describedby={pistaId}
              value={correo}
              onChange={(evento) => setCorreo(evento.target.value)}
              className="user-invalid:border-destructive"
            />
          </div>

          <div role="status" aria-live="polite" className="text-sm empty:hidden">
            {prueba.isError ? (
              <p className="flex items-start gap-1.5 rounded-md bg-error-fondo px-3 py-2 text-error">
                <CircleAlertIcon aria-label="Error" className="mt-0.5 size-4 shrink-0" />
                {mensajeDeError(prueba.error)}
              </p>
            ) : resultado && prueba.data ? (
              <div
                className={cn(
                  'flex flex-col gap-1.5 rounded-md px-3 py-2',
                  resultado.tono === 'ok'
                    ? 'bg-exito-fondo text-exito'
                    : resultado.tono === 'aviso'
                      ? 'bg-advertencia-fondo text-advertencia'
                      : 'bg-error-fondo text-error',
                )}
              >
                <EstadoNotificacionBadge estado={prueba.data.estado} />
                <p>{resultado.texto}</p>
              </div>
            ) : resultado ? (
              <p className="rounded-md bg-error-fondo px-3 py-2 text-error">{resultado.texto}</p>
            ) : null}
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onAbierto(false)}>
              Cerrar
            </Button>
            <Button type="submit" disabled={prueba.isPending}>
              {prueba.isPending ? (
                <LoaderCircleIcon aria-hidden="true" className="animate-spin" />
              ) : (
                <MailIcon aria-hidden="true" />
              )}
              {prueba.isPending ? 'Enviando…' : 'Enviar'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ───────────── Página ─────────────

export function PaginaNotificaciones() {
  const { usuario } = useAuth();
  const autorizado = puedeAdministrar(usuario?.rol);

  const [estado, setEstado] = useState<string>(TODOS);
  const [tipo, setTipo] = useState<string>(TODOS);
  const [desde, setDesde] = useState('');
  const [hasta, setHasta] = useState('');
  const [pagina, setPagina] = useState(1);
  const [dialogoPrueba, setDialogoPrueba] = useState(false);
  const tituloTablaId = useId();

  const consulta = useNotificaciones(
    {
      estado: estado === TODOS ? undefined : (estado as EstadoNotificacion),
      tipo: tipo === TODOS ? undefined : tipo,
      desde: desde || undefined,
      hasta: hasta || undefined,
      pagina,
      porPagina: POR_PAGINA,
    },
    autorizado,
  );

  if (!autorizado) {
    return (
      <>
        <PageHeader titulo="Notificaciones" />
        <div
          role="alert"
          className="rounded-md bg-advertencia-fondo px-4 py-3 text-sm text-advertencia"
        >
          Solo Gerencia y Coordinación pueden ver el registro de notificaciones.
        </div>
      </>
    );
  }

  const total = consulta.data?.total ?? 0;
  const paginas = Math.max(Math.ceil(total / POR_PAGINA), 1);
  const datos = consulta.data?.datos ?? [];
  const hayFiltros = estado !== TODOS || tipo !== TODOS || desde !== '' || hasta !== '';

  function reiniciar(cambio: () => void) {
    cambio();
    setPagina(1);
  }

  return (
    <>
      <PageHeader
        titulo="Notificaciones"
        descripcion="Correos que envía el sistema: qué se avisó, qué avisos salen y con qué cuenta."
        acciones={
          <Button variant="outline" onClick={() => setDialogoPrueba(true)}>
            <MailIcon aria-hidden="true" />
            Enviar correo de prueba
          </Button>
        }
      />

      <Tabs defaultValue="registro" className="gap-4">
        <TabsList>
          <TabsTrigger value="registro">Registro</TabsTrigger>
          <TabsTrigger value="avisos">Avisos</TabsTrigger>
          <TabsTrigger value="servidor">Servidor de correo</TabsTrigger>
        </TabsList>
        <TabsContent value="avisos">
          <AvisosPorCorreo />
        </TabsContent>
        <TabsContent value="servidor">
          <ServidorDeCorreo />
        </TabsContent>
        <TabsContent value="registro">
          <section aria-labelledby="procesos-titulo" className="mb-6">
            <h2 id="procesos-titulo" className="mb-2 text-base font-semibold">
              Procesos programados
            </h2>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {PROCESOS_NOTIFICACION.map((proceso) => (
                <TarjetaProceso key={proceso.codigo} proceso={proceso} />
              ))}
            </div>
          </section>

          <h2 id={tituloTablaId} className="mb-2 text-base font-semibold">
            Registro de envíos
          </h2>

          <fieldset className="mb-4 flex flex-wrap items-end gap-3">
            <legend className="sr-only">Filtros del registro</legend>
            <div className="grid gap-1.5">
              <Label htmlFor="notif-estado">Estado</Label>
              <Select value={estado} onValueChange={(valor) => reiniciar(() => setEstado(valor))}>
                <SelectTrigger id="notif-estado" className="w-40">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={TODOS}>Todos</SelectItem>
                  {ESTADOS_NOTIFICACION.map((e) => (
                    <SelectItem key={e} value={e}>
                      {PRESENTACION[e].etiqueta}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="notif-tipo">Tipo</Label>
              <Select value={tipo} onValueChange={(valor) => reiniciar(() => setTipo(valor))}>
                <SelectTrigger id="notif-tipo" className="w-60">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={TODOS}>Todos los tipos</SelectItem>
                  {Object.entries(TIPOS_NOTIFICACION).map(([codigo, nombre]) => (
                    <SelectItem key={codigo} value={codigo}>
                      {nombre}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="notif-desde">Desde</Label>
              <Input
                id="notif-desde"
                type="date"
                value={desde}
                max={hasta || undefined}
                onChange={(evento) => reiniciar(() => setDesde(evento.target.value))}
                className="w-44"
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="notif-hasta">Hasta</Label>
              <Input
                id="notif-hasta"
                type="date"
                value={hasta}
                min={desde || undefined}
                onChange={(evento) => reiniciar(() => setHasta(evento.target.value))}
                className="w-44"
              />
            </div>
            {hayFiltros ? (
              <Button
                variant="outline"
                onClick={() =>
                  reiniciar(() => {
                    setEstado(TODOS);
                    setTipo(TODOS);
                    setDesde('');
                    setHasta('');
                  })
                }
              >
                Limpiar filtros
              </Button>
            ) : null}
          </fieldset>

          {consulta.isError ? (
            <div role="alert" className="rounded-md bg-error-fondo px-4 py-3 text-sm text-error">
              {mensajeDeError(consulta.error)}
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              <div
                role="region"
                aria-labelledby={tituloTablaId}
                tabIndex={0}
                className="overflow-auto rounded-md border"
              >
                <Table aria-labelledby={tituloTablaId}>
                  <TableHeader className="bg-primary-50">
                    <TableRow className="hover:bg-transparent">
                      <TableHead className="h-9 px-3 text-xs font-semibold">Fecha</TableHead>
                      <TableHead className="h-9 px-3 text-xs font-semibold">Estado</TableHead>
                      <TableHead className="h-9 px-3 text-xs font-semibold">Tipo</TableHead>
                      <TableHead className="h-9 px-3 text-xs font-semibold">Asunto</TableHead>
                      <TableHead className="h-9 px-3 text-xs font-semibold">
                        Destinatarios
                      </TableHead>
                      <TableHead className="h-9 px-3 text-right text-xs font-semibold">
                        Intentos
                      </TableHead>
                      <TableHead className="h-9 px-3 text-xs font-semibold">Error</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {consulta.isLoading ? (
                      Array.from({ length: 6 }, (_, fila) => (
                        <TableRow key={fila} className="hover:bg-transparent">
                          {Array.from({ length: COLUMNAS }, (_, celda) => (
                            <TableCell key={celda} className="px-3">
                              <Skeleton className="h-4 w-full max-w-32" />
                            </TableCell>
                          ))}
                        </TableRow>
                      ))
                    ) : datos.length === 0 ? (
                      <TableRow className="hover:bg-transparent">
                        <TableCell
                          colSpan={COLUMNAS}
                          className="px-3 py-10 text-center text-muted-foreground"
                        >
                          {hayFiltros
                            ? 'No hay notificaciones con estos filtros.'
                            : 'Todavía no se ha registrado ninguna notificación.'}
                        </TableCell>
                      </TableRow>
                    ) : (
                      datos.map((n) => (
                        <TableRow key={n.id} className="align-top hover:bg-accent/60">
                          <TableCell className="px-3 whitespace-nowrap">
                            <span className="block">{formatearFechaHora(n.creadoEn)}</span>
                            {n.enviadoEn ? (
                              <span className="block text-xs text-muted-foreground">
                                Enviada {formatearFechaHora(n.enviadoEn)}
                              </span>
                            ) : null}
                          </TableCell>
                          <TableCell className="px-3">
                            <EstadoNotificacionBadge estado={n.estado} />
                          </TableCell>
                          <TableCell className="px-3 whitespace-nowrap">
                            {nombreTipo(n.tipo)}
                          </TableCell>
                          <TableCell className="max-w-72 min-w-48 px-3 whitespace-normal">
                            {n.asunto}
                          </TableCell>
                          <TableCell className="max-w-64 px-3 whitespace-normal">
                            <span className="line-clamp-2 break-all" title={n.destinatarios}>
                              {n.destinatarios
                                ? n.destinatarios.split(',').join(', ')
                                : 'Sin destinatarios'}
                            </span>
                          </TableCell>
                          <TableCell className="cifras px-3 text-right">{n.intentos}</TableCell>
                          <TableCell className="max-w-64 px-3 whitespace-normal">
                            {n.error ? (
                              <span className="line-clamp-3 text-muted-foreground" title={n.error}>
                                {n.error}
                              </span>
                            ) : (
                              <span className="text-muted-foreground">—</span>
                            )}
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <p role="status" className="cifras text-sm text-muted-foreground">
                  {consulta.isLoading
                    ? 'Cargando…'
                    : `${total.toLocaleString('es-PE')} notificaci${total === 1 ? 'ón' : 'ones'}`}
                </p>
                <nav aria-label="Paginación de notificaciones" className="flex items-center gap-2">
                  <span className="cifras text-sm text-muted-foreground">
                    Página {pagina} de {paginas}
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={pagina <= 1 || consulta.isFetching}
                    onClick={() => setPagina((p) => Math.max(1, p - 1))}
                  >
                    Anterior
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={pagina >= paginas || consulta.isFetching}
                    onClick={() => setPagina((p) => p + 1)}
                  >
                    Siguiente
                  </Button>
                </nav>
              </div>
            </div>
          )}
        </TabsContent>
      </Tabs>

      <DialogoCorreoPrueba abierto={dialogoPrueba} onAbierto={setDialogoPrueba} />
    </>
  );
}
