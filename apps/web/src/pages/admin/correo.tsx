import { esCorreo, separarCorreos } from '@citec/shared';
import { CircleAlertIcon, LoaderCircleIcon } from 'lucide-react';
import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { toast } from 'sonner';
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
import { mensajeDeError } from '@/lib/api';
import {
  useAjustesAvisos,
  useEditarAviso,
  useEditarSupervisor,
  useGuardarServidor,
  useServidorCorreo,
  type AjusteAviso,
  type ConfiguracionServidor,
} from '@/lib/correo';
import { formatearFechaHora } from '@/lib/formato';

const SIN_CORRECCION = { autoCapitalize: 'none', autoCorrect: 'off', spellCheck: false } as const;

function Aviso({ children }: { children: ReactNode }) {
  return (
    <p
      role="alert"
      className="flex items-start gap-1.5 rounded-md bg-error-fondo px-3 py-2 text-sm text-error"
    >
      <CircleAlertIcon aria-label="Error" className="mt-0.5 size-4 shrink-0" />
      <span>{children}</span>
    </p>
  );
}

// ───────────── Servidor de correo ─────────────

const TEXTO_ORIGEN: Record<ConfiguracionServidor['origen'], string> = {
  SISTEMA: 'El correo sale con la cuenta configurada aquí.',
  SERVIDOR:
    'El correo sale con la cuenta configurada en el servidor. Si guardas una aquí, rige esta.',
  NINGUNO: 'El correo no está configurado: los avisos se registran, pero no se envían.',
};

function Campo({
  id,
  etiqueta,
  ayuda,
  children,
}: {
  id: string;
  etiqueta: string;
  ayuda?: string;
  children: ReactNode;
}) {
  return (
    <div className="grid content-start gap-1.5">
      <Label htmlFor={id}>{etiqueta}</Label>
      {children}
      {ayuda ? (
        <p id={`${id}-ayuda`} className="text-xs text-muted-foreground">
          {ayuda}
        </p>
      ) : null}
    </div>
  );
}

function FormularioServidor({ datos }: { datos: ConfiguracionServidor }) {
  const { servidor } = datos;
  const guardar = useGuardarServidor();
  const id = useId();
  const [puerto, setPuerto] = useState(String(servidor?.puerto ?? 587));
  const [activo, setActivo] = useState(servidor?.activo ?? true);

  function enviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    const formulario = evento.currentTarget;
    const campos = new FormData(formulario);
    const texto = (nombre: string) => String(campos.get(nombre) ?? '').trim();
    const clave = String(campos.get('clave') ?? '');
    guardar.mutate(
      {
        activo,
        host: texto('host'),
        puerto: Number(puerto),
        usuario: texto('usuario') || null,
        ...(clave && { clave }),
        remitenteNombre: texto('remitenteNombre'),
        remitenteCorreo: texto('remitenteCorreo'),
      },
      {
        onSuccess: () => {
          (formulario.elements.namedItem('clave') as HTMLInputElement).value = '';
          toast.success('Correo guardado. Envía una prueba para comprobarlo.');
        },
      },
    );
  }

  return (
    <form onSubmit={enviar} aria-label="Servidor de correo" className="grid max-w-3xl gap-5">
      <p className="text-sm text-muted-foreground">{TEXTO_ORIGEN[datos.origen]}</p>
      {servidor && !servidor.claveLegible ? (
        <Aviso>La contraseña guardada ya no se puede leer. Escríbela de nuevo y guarda.</Aviso>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <Campo
          id={`${id}-host`}
          etiqueta="Servidor SMTP"
          ayuda="Lo da el proveedor del correo. Ejemplo: smtp.ejemplo.pe"
        >
          <Input
            id={`${id}-host`}
            name="host"
            required
            maxLength={200}
            autoComplete="off"
            inputMode="url"
            {...SIN_CORRECCION}
            aria-describedby={`${id}-host-ayuda`}
            defaultValue={servidor?.host ?? ''}
          />
        </Campo>
        <Campo
          id={`${id}-puerto`}
          etiqueta="Puerto"
          ayuda="587 es el más común; 465 si el proveedor pide SSL."
        >
          <Select value={puerto} onValueChange={setPuerto}>
            <SelectTrigger
              id={`${id}-puerto`}
              className="w-full"
              aria-describedby={`${id}-puerto-ayuda`}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {datos.puertos.map((p) => (
                <SelectItem key={p} value={String(p)}>
                  {p}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Campo>
        <Campo id={`${id}-usuario`} etiqueta="Usuario" ayuda="Casi siempre, el correo completo.">
          <Input
            id={`${id}-usuario`}
            name="usuario"
            maxLength={160}
            autoComplete="off"
            {...SIN_CORRECCION}
            aria-describedby={`${id}-usuario-ayuda`}
            defaultValue={servidor?.usuario ?? ''}
          />
        </Campo>
        <Campo
          id={`${id}-clave`}
          etiqueta="Contraseña"
          ayuda={
            servidor?.tieneClave
              ? 'Hay una guardada. Escribe solo si quieres cambiarla.'
              : 'Se guarda cifrada y no se vuelve a mostrar.'
          }
        >
          <Input
            id={`${id}-clave`}
            name="clave"
            type="password"
            maxLength={300}
            autoComplete="new-password"
            aria-describedby={`${id}-clave-ayuda`}
          />
        </Campo>
        <Campo id={`${id}-nombre`} etiqueta="Nombre del remitente">
          <Input
            id={`${id}-nombre`}
            name="remitenteNombre"
            required
            maxLength={120}
            autoComplete="off"
            defaultValue={servidor?.remitenteNombre ?? 'CITEC Control de servicios'}
          />
        </Campo>
        <Campo id={`${id}-correo`} etiqueta="Correo del remitente">
          <Input
            id={`${id}-correo`}
            name="remitenteCorreo"
            type="email"
            required
            maxLength={160}
            autoComplete="off"
            {...SIN_CORRECCION}
            defaultValue={servidor?.remitenteCorreo ?? ''}
          />
        </Campo>
      </div>

      <label className="flex w-fit items-center gap-2 py-1 text-sm">
        <input
          type="checkbox"
          className="size-4 accent-primary"
          checked={activo}
          onChange={(evento) => setActivo(evento.target.checked)}
        />
        Enviar los avisos por correo
      </label>

      {guardar.isError ? <Aviso>{mensajeDeError(guardar.error)}</Aviso> : null}

      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={guardar.isPending}>
          {guardar.isPending ? (
            <LoaderCircleIcon aria-hidden="true" className="animate-spin" />
          ) : null}
          Guardar correo
        </Button>
        {servidor ? (
          <p className="text-xs text-muted-foreground">
            Último cambio: {formatearFechaHora(servidor.actualizadoEn)}
            {servidor.actualizadoPor ? `, ${servidor.actualizadoPor}` : ''}
          </p>
        ) : null}
      </div>
    </form>
  );
}

export function ServidorDeCorreo() {
  const consulta = useServidorCorreo();
  if (consulta.isError) return <Aviso>{mensajeDeError(consulta.error)}</Aviso>;
  if (!consulta.data) return <Skeleton className="h-72 w-full max-w-3xl" />;
  return <FormularioServidor datos={consulta.data} />;
}

// ───────────── Avisos ─────────────

/** Campo de correos con su propio «Guardar», que solo aparece si hay algo que guardar. */
function EditorCorreos({
  etiqueta,
  valor,
  varios,
  guardando,
  onGuardar,
}: {
  etiqueta: string;
  valor: string;
  varios: boolean;
  guardando: boolean;
  onGuardar: (correos: string) => Promise<unknown>;
}) {
  const id = useId();
  const [texto, setTexto] = useState(valor);
  const [error, setError] = useState<string | null>(null);
  const cambio = texto.trim() !== valor;

  async function enviar(evento: FormEvent) {
    evento.preventDefault();
    const limpio = texto.trim();
    const malos = varios
      ? separarCorreos(limpio).noValidos
      : limpio && !esCorreo(limpio)
        ? [limpio]
        : [];
    if (malos.length > 0) {
      setError(`Revisa: ${malos.join(', ')}`);
      document.getElementById(id)?.focus();
      return;
    }
    const correos = varios ? separarCorreos(limpio).correos.join(', ') : limpio;
    try {
      await onGuardar(correos);
      setTexto(correos);
      toast.success('Correos guardados');
    } catch (fallo) {
      setError(mensajeDeError(fallo));
    }
  }

  return (
    <form onSubmit={(evento) => void enviar(evento)} noValidate className="grid gap-1">
      <Label htmlFor={id} className="text-xs text-muted-foreground">
        {etiqueta}
      </Label>
      <div className="flex gap-2">
        <Input
          id={id}
          inputMode="email"
          autoComplete="off"
          {...SIN_CORRECCION}
          maxLength={varios ? 2000 : 160}
          value={texto}
          aria-invalid={error !== null}
          aria-describedby={error ? `${id}-error` : undefined}
          onChange={(evento) => {
            setTexto(evento.target.value);
            setError(null);
          }}
        />
        {cambio ? (
          <Button type="submit" variant="outline" disabled={guardando}>
            Guardar
            <span className="sr-only">: {etiqueta}</span>
          </Button>
        ) : null}
      </div>
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-xs text-error">
          {error}
        </p>
      ) : null}
    </form>
  );
}

function FilaAviso({ aviso }: { aviso: AjusteAviso }) {
  const editar = useEditarAviso();
  const id = useId();
  return (
    <li className="grid gap-3 px-4 py-3 md:grid-cols-2 md:gap-6">
      <div className="flex items-start gap-3">
        <input
          id={id}
          type="checkbox"
          className="mt-0.5 size-4 shrink-0 accent-primary"
          checked={aviso.activo}
          disabled={editar.isPending}
          aria-describedby={`${id}-descripcion`}
          onChange={(evento) =>
            editar.mutate(
              { tipo: aviso.tipo, activo: evento.target.checked },
              { onError: (error) => toast.error(mensajeDeError(error)) },
            )
          }
        />
        <div>
          <label htmlFor={id} className="text-sm font-medium">
            {aviso.nombre}
          </label>
          <p id={`${id}-descripcion`} className="text-sm text-muted-foreground">
            {aviso.descripcion}
          </p>
        </div>
      </div>
      <EditorCorreos
        key={aviso.correosAdicionales}
        etiqueta={`Con copia a: ${aviso.nombre}`}
        valor={aviso.correosAdicionales}
        varios
        guardando={editar.isPending}
        onGuardar={(correosAdicionales) =>
          editar.mutateAsync({ tipo: aviso.tipo, correosAdicionales })
        }
      />
    </li>
  );
}

export function AvisosPorCorreo() {
  const consulta = useAjustesAvisos();
  const supervisor = useEditarSupervisor();
  if (consulta.isError) return <Aviso>{mensajeDeError(consulta.error)}</Aviso>;
  if (!consulta.data) return <Skeleton className="h-96 w-full" />;
  return (
    <div className="grid gap-6">
      <section aria-labelledby="avisos-titulo">
        <h2 id="avisos-titulo" className="text-base font-semibold">
          Qué avisos se envían
        </h2>
        <p className="mb-3 text-sm text-muted-foreground">
          Lo desactivado no se envía. Los correos adicionales reciben el aviso además de sus
          destinatarios; sepáralos con comas.
        </p>
        <ul className="divide-y sombra-tarjeta rounded-lg border bg-card">
          {consulta.data.avisos.map((aviso) => (
            <FilaAviso key={aviso.tipo} aviso={aviso} />
          ))}
        </ul>
      </section>

      <section aria-labelledby="supervisores-titulo">
        <h2 id="supervisores-titulo" className="text-base font-semibold">
          Supervisor de Solgas por base
        </h2>
        <p className="mb-3 text-sm text-muted-foreground">
          Recibe un correo cuando un servicio de su base llega a 2 reprogramaciones. Si lo dejas
          vacío, no se le escribe.
        </p>
        <div className="grid gap-4 sombra-tarjeta rounded-lg border bg-card p-4 md:grid-cols-3">
          {consulta.data.bases.map((base) => (
            <EditorCorreos
              key={`${base.id}-${base.correoSupervisorSolgas ?? ''}`}
              etiqueta={`Base ${base.nombre}`}
              valor={base.correoSupervisorSolgas ?? ''}
              varios={false}
              guardando={supervisor.isPending}
              onGuardar={(correo) => supervisor.mutateAsync({ baseId: base.id, correo })}
            />
          ))}
        </div>
      </section>
    </div>
  );
}
