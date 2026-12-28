import {
  enlaceWhatsapp,
  ETIQUETA_MEDIO_CONTACTO,
  ETIQUETA_RESULTADO_CONTACTO,
  type MedioContacto,
  MEDIOS_CONTACTO,
  type ResultadoContacto,
  RESULTADOS_CONTACTO,
} from '@citec/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CircleAlertIcon,
  KeyRoundIcon,
  LoaderCircleIcon,
  MailIcon,
  MessageCircleIcon,
  PhoneIcon,
} from 'lucide-react';
import { type FormEvent, useId, useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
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
import { api, mensajeDeError } from '@/lib/api';
import { formatearFecha, formatearFechaHora } from '@/lib/formato';
import { esActionable, type ServicioDetalle } from './servicio-comun';

/**
 * Contacto con el cliente para coordinar la visita (REQ-117): sus datos, los requisitos de acceso,
 * el mensaje listo para WhatsApp o correo y el registro de cada intento.
 */

interface Contacto {
  id: number;
  fecha: string;
  medio: MedioContacto;
  resultado: ResultadoContacto;
  comentario: string | null;
  fechaCita: string | null;
  registradoPor: { id: number; nombre: string } | null;
}

interface ContactoDelServicio {
  nombre: string | null;
  telefono: string | null;
  /** Celular con código de país, si alguno de los teléfonos lo es. */
  celular: string | null;
  correo: string | null;
  requisitosAcceso: string | null;
  proximoDia: string | null;
  mensaje: string;
  /** Por qué no se puede enviar correo desde el sistema, o `null`. */
  correoNoDisponible: string | null;
  contactos: Contacto[];
}

const claveContacto = (servicioId: number) => ['servicio', servicioId, 'contactos'] as const;

function useContactoDelServicio(servicioId: number) {
  return useQuery({
    queryKey: claveContacto(servicioId),
    queryFn: () => api.get<ContactoDelServicio>(`/servicios/${servicioId}/contactos`),
  });
}

function useRefrescar(servicioId: number) {
  const queryClient = useQueryClient();
  return () =>
    Promise.all(
      // La clave del servicio incluye la de sus contactos.
      [['servicio', servicioId], ['servicios'], ['programacion']].map((queryKey) =>
        queryClient.invalidateQueries({ queryKey }),
      ),
    );
}

const citaConfirmada = (datos: ContactoDelServicio) => {
  const ultimo = datos.contactos.find(
    (c) => c.resultado === 'CONFIRMA' || c.resultado === 'PIDE_OTRA_FECHA',
  );
  return ultimo?.resultado === 'CONFIRMA' ? ultimo.fechaCita : null;
};

/** Lo que hay que saber del cliente antes de elegir la fecha, en el diálogo de programar. */
export function AntesDeProgramar({ servicioId }: { servicioId: number }) {
  const { data } = useContactoDelServicio(servicioId);
  if (!data) return null;
  const cita = citaConfirmada(data);
  if (!data.requisitosAcceso && !cita) return null;
  return (
    <div className="flex flex-col gap-1.5 rounded-md bg-info-fondo px-3 py-2 text-sm text-info">
      {data.requisitosAcceso ? (
        <p className="flex items-start gap-2">
          <KeyRoundIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span className="whitespace-pre-line">
            <span className="font-medium">Requisitos de acceso:</span> {data.requisitosAcceso}
          </span>
        </p>
      ) : null}
      {cita ? (
        <p className="flex items-start gap-2">
          <PhoneIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span>
            El cliente confirmó la visita para el{' '}
            <span className="cifras font-medium">{formatearFecha(cita)}</span>.
          </span>
        </p>
      ) : null}
    </div>
  );
}

// ───────────── Registrar un intento ─────────────

/** Fecha y hora local para `<input type="datetime-local">`. */
function ahoraLocal(): string {
  const ahora = new Date();
  return new Date(ahora.getTime() - ahora.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

const esquemaContacto = z
  .object({
    medio: z.enum(MEDIOS_CONTACTO, 'Elige el medio'),
    resultado: z.enum(RESULTADOS_CONTACTO, 'Elige el resultado'),
    fecha: z
      .string()
      .min(1, 'Indica cuándo fue')
      .refine(
        (v) => new Date(v).getTime() <= Date.now() + 60_000,
        'No puede ser posterior a ahora',
      ),
    fechaCita: z.string(),
    comentario: z.string().trim().max(500, 'Máximo 500 caracteres'),
  })
  .refine((v) => v.resultado !== 'CONFIRMA' || v.fechaCita !== '', {
    path: ['fechaCita'],
    message: 'Indica el día que confirmó',
  });
type ValoresContacto = z.infer<typeof esquemaContacto>;

function DialogoRegistrar({
  servicioId,
  proximoDia,
  inicial,
  onCerrar,
}: {
  servicioId: number;
  proximoDia: string | null;
  inicial: { medio: MedioContacto; resultado?: ResultadoContacto };
  onCerrar: () => void;
}) {
  const refrescar = useRefrescar(servicioId);
  const [error, setError] = useState<string | null>(null);
  const form = useForm<ValoresContacto>({
    resolver: zodResolver(esquemaContacto),
    defaultValues: {
      medio: inicial.medio,
      resultado: inicial.resultado,
      fecha: ahoraLocal(),
      fechaCita: proximoDia ?? '',
      comentario: '',
    },
  });
  const enviando = form.formState.isSubmitting;
  const confirma = form.watch('resultado') === 'CONFIRMA';

  async function enviar(valores: ValoresContacto) {
    setError(null);
    try {
      await api.post(`/servicios/${servicioId}/contactos`, {
        medio: valores.medio,
        resultado: valores.resultado,
        fecha: new Date(valores.fecha).toISOString(),
        comentario: valores.comentario || null,
        fechaCita: valores.resultado === 'CONFIRMA' ? valores.fechaCita : null,
      });
      toast.success(
        valores.resultado === 'CONFIRMA'
          ? 'Cita confirmada: el servicio quedó coordinado con el cliente'
          : 'Contacto registrado',
      );
      await refrescar();
      onCerrar();
    } catch (causa) {
      setError(mensajeDeError(causa));
    }
  }

  return (
    <Dialog open onOpenChange={(abierto) => (abierto || enviando ? undefined : onCerrar())}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Registrar contacto</DialogTitle>
          <DialogDescription>
            Queda en la ficha del servicio con tu nombre. Si algo cambia, registra otro.
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form
            onSubmit={(evento) => void form.handleSubmit(enviar)(evento)}
            noValidate
            className="flex flex-col gap-4"
          >
            <FormField
              control={form.control}
              name="medio"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Medio</FormLabel>
                  <Select value={field.value} onValueChange={field.onChange} disabled={enviando}>
                    <FormControl>
                      <SelectTrigger className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {MEDIOS_CONTACTO.map((medio) => (
                        <SelectItem key={medio} value={medio}>
                          {ETIQUETA_MEDIO_CONTACTO[medio]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="resultado"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Resultado</FormLabel>
                  <Select value={field.value} onValueChange={field.onChange} disabled={enviando}>
                    <FormControl>
                      <SelectTrigger className="w-full">
                        <SelectValue placeholder="Elige el resultado" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {RESULTADOS_CONTACTO.map((resultado) => (
                        <SelectItem key={resultado} value={resultado}>
                          {ETIQUETA_RESULTADO_CONTACTO[resultado]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
            {confirma ? (
              <FormField
                control={form.control}
                name="fechaCita"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Día confirmado</FormLabel>
                    <FormControl>
                      <Input type="date" disabled={enviando} {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            ) : null}
            <FormField
              control={form.control}
              name="fecha"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Cuándo se le contactó</FormLabel>
                  <FormControl>
                    <Input
                      type="datetime-local"
                      max={ahoraLocal()}
                      disabled={enviando}
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="comentario"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Comentario (opcional)</FormLabel>
                  <FormControl>
                    <Textarea rows={2} maxLength={500} disabled={enviando} {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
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
                Registrar
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

// ───────────── Mensaje listo ─────────────

function DialogoMensaje({
  servicioId,
  por,
  datos,
  onCerrar,
  onAbierto,
}: {
  servicioId: number;
  por: 'WHATSAPP' | 'CORREO';
  datos: ContactoDelServicio;
  onCerrar: () => void;
  /** Se abrió WhatsApp: falta que la persona diga si lo envió. */
  onAbierto: () => void;
}) {
  const id = useId();
  const refrescar = useRefrescar(servicioId);
  const [mensaje, setMensaje] = useState(datos.mensaje);
  const [enviando, setEnviando] = useState(false);
  const [validado, setValidado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const corto = mensaje.trim().length < 10;

  async function enviar(evento: FormEvent) {
    evento.preventDefault();
    setValidado(true);
    if (corto) {
      document.getElementById(id)?.focus();
      return;
    }
    if (por === 'WHATSAPP') {
      window.open(enlaceWhatsapp(datos.celular!, mensaje.trim()), '_blank', 'noopener,noreferrer');
      onAbierto();
      return;
    }
    setEnviando(true);
    setError(null);
    try {
      await api.post(`/servicios/${servicioId}/contactos/correo`, { mensaje: mensaje.trim() });
      toast.success('Correo enviado al cliente');
      await refrescar();
      onCerrar();
    } catch (causa) {
      setError(mensajeDeError(causa));
      setEnviando(false);
    }
  }

  return (
    <Dialog open onOpenChange={(abierto) => (abierto || enviando ? undefined : onCerrar())}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {por === 'WHATSAPP' ? 'Mensaje de WhatsApp' : 'Correo al cliente'}
          </DialogTitle>
          <DialogDescription>
            {por === 'WHATSAPP'
              ? `Se abre WhatsApp con el mensaje escrito para +${datos.celular}. Lo envías tú.`
              : `Se envía a ${datos.correo} desde el correo del sistema, con tus datos para responder.`}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={(evento) => void enviar(evento)} noValidate className="flex flex-col gap-4">
          <div className="grid gap-1.5">
            <Label htmlFor={id}>Mensaje</Label>
            <Textarea
              id={id}
              rows={9}
              maxLength={2000}
              disabled={enviando}
              value={mensaje}
              aria-invalid={(validado && corto) || undefined}
              aria-describedby={validado && corto ? `${id}-error` : undefined}
              onChange={(evento) => setMensaje(evento.target.value)}
            />
            {validado && corto ? (
              <p id={`${id}-error`} className="text-xs text-error">
                Escribe el mensaje
              </p>
            ) : null}
          </div>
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
              {por === 'WHATSAPP' ? 'Abrir WhatsApp' : 'Enviar correo'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ───────────── Sección de la ficha ─────────────

type Abierto =
  | { tipo: 'mensaje'; por: 'WHATSAPP' | 'CORREO' }
  | { tipo: 'registrar'; medio: MedioContacto; resultado?: ResultadoContacto };

export function ContactoConCliente({
  servicio,
  operar,
}: {
  servicio: ServicioDetalle;
  operar: boolean;
}) {
  const idTitulo = useId();
  const consulta = useContactoDelServicio(servicio.id);
  const [abierto, setAbierto] = useState<Abierto | null>(null);
  const datos = consulta.data;
  const cerrar = () => setAbierto(null);
  const cita = datos ? citaConfirmada(datos) : null;
  const cambioLaFecha = cita !== null && !!datos?.proximoDia && cita !== datos.proximoDia;
  const puedeContactar = operar && esActionable(servicio);

  return (
    <section aria-labelledby={idTitulo} className="rounded-lg border bg-card p-4">
      <h2 id={idTitulo} className="text-sm font-semibold">
        Contacto con el cliente
      </h2>
      {consulta.isError ? (
        <p role="alert" className="mt-2 text-sm text-error">
          {mensajeDeError(consulta.error)}
        </p>
      ) : !datos ? (
        <Skeleton className="mt-3 h-20 w-full" />
      ) : (
        <div className="mt-3 flex flex-col gap-4">
          <dl className="grid gap-3 text-sm sm:grid-cols-3">
            {(
              [
                ['Contacto', datos.nombre],
                ['Teléfono', datos.telefono],
                ['Correo', datos.correo],
              ] as const
            ).map(([etiqueta, valor]) => (
              <div key={etiqueta} className="min-w-0">
                <dt className="text-xs text-muted-foreground">{etiqueta}</dt>
                <dd className="mt-0.5 break-words">
                  {valor ?? <span className="text-muted-foreground">Sin registrar</span>}
                </dd>
              </div>
            ))}
            <div className="min-w-0 sm:col-span-3">
              <dt className="text-xs text-muted-foreground">Requisitos de acceso</dt>
              <dd className="mt-0.5 break-words whitespace-pre-line">
                {datos.requisitosAcceso ?? (
                  <span className="text-muted-foreground">
                    Sin registrar. Se completan en Maestros → Instalaciones.
                  </span>
                )}
              </dd>
            </div>
          </dl>

          {cambioLaFecha ? (
            <p className="flex items-start gap-2 rounded-md bg-advertencia-fondo px-3 py-2 text-sm text-advertencia">
              <CircleAlertIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
              El cliente confirmó para el {formatearFecha(cita)} y el servicio está programado para
              el {formatearFecha(datos.proximoDia)}. Vuelve a confirmar la cita.
            </p>
          ) : null}

          {puedeContactar ? (
            <div className="flex flex-col gap-1.5">
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!datos.celular}
                  onClick={() => setAbierto({ tipo: 'mensaje', por: 'WHATSAPP' })}
                >
                  <MessageCircleIcon aria-hidden="true" />
                  WhatsApp
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!datos.correo || datos.correoNoDisponible !== null}
                  onClick={() => setAbierto({ tipo: 'mensaje', por: 'CORREO' })}
                >
                  <MailIcon aria-hidden="true" />
                  Correo
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setAbierto({ tipo: 'registrar', medio: 'LLAMADA' })}
                >
                  <PhoneIcon aria-hidden="true" />
                  Registrar contacto
                </Button>
              </div>
              {!datos.celular || !datos.correo || datos.correoNoDisponible ? (
                <p className="text-xs text-muted-foreground">
                  {[
                    datos.celular ? null : 'WhatsApp necesita un celular en la instalación.',
                    datos.correo
                      ? datos.correoNoDisponible && `Correo: ${datos.correoNoDisponible}.`
                      : 'El correo necesita la dirección del contacto.',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                </p>
              ) : null}
            </div>
          ) : null}

          {datos.contactos.length === 0 ? (
            <p className="text-sm text-muted-foreground">Todavía no se registró ningún contacto.</p>
          ) : (
            <ul className="flex flex-col divide-y border-t">
              {datos.contactos.map((contacto) => (
                <li key={contacto.id} className="py-2 text-sm">
                  <p>
                    <span className="font-medium">
                      {ETIQUETA_RESULTADO_CONTACTO[contacto.resultado]}
                      {contacto.fechaCita ? ` del ${formatearFecha(contacto.fechaCita)}` : ''}
                    </span>
                    <span className="text-muted-foreground">
                      {' '}
                      · {ETIQUETA_MEDIO_CONTACTO[contacto.medio]}
                    </span>
                  </p>
                  {contacto.comentario ? <p>{contacto.comentario}</p> : null}
                  <p className="text-xs text-muted-foreground">
                    <time dateTime={contacto.fecha} className="cifras">
                      {formatearFechaHora(contacto.fecha)}
                    </time>
                    {contacto.registradoPor ? ` · ${contacto.registradoPor.nombre}` : ''}
                  </p>
                </li>
              ))}
            </ul>
          )}

          {abierto?.tipo === 'mensaje' ? (
            <DialogoMensaje
              servicioId={servicio.id}
              por={abierto.por}
              datos={datos}
              onCerrar={cerrar}
              onAbierto={() =>
                setAbierto({
                  tipo: 'registrar',
                  medio: 'WHATSAPP',
                  resultado: 'MENSAJE_ENVIADO',
                })
              }
            />
          ) : null}
          {abierto?.tipo === 'registrar' ? (
            <DialogoRegistrar
              servicioId={servicio.id}
              proximoDia={datos.proximoDia}
              inicial={abierto}
              onCerrar={cerrar}
            />
          ) : null}
        </div>
      )}
    </section>
  );
}
