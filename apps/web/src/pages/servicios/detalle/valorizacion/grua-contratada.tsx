import { lineaPideGrua } from '@citec/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LoaderCircleIcon } from 'lucide-react';
import { type FormEvent, useId, useState } from 'react';
import { toast } from 'sonner';
import { MotivoDialog } from '@/components/motivo-dialog';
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
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { api, mensajeDeError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatearFechaHora } from '@/lib/formato';
import { puedeContratarGrua } from '@/lib/permisos';
import { cn } from '@/lib/utils';
import type { LineaValorizacion } from '@/lib/valorizacion';

/** En B.3: si la grúa que pide la prevalorización ya se contrató y con quién (REQ-147). */

interface GruaDelServicio {
  /** Lo que pide la última ficha; `null` si no pide grúa o el servicio ya se ejecutó. */
  pedida: { descripciones: string[]; detalle: string | null } | null;
  contratacion: {
    en: string;
    por: { id: number; nombre: string } | null;
    proveedor: string | null;
    nota: string | null;
  } | null;
}

interface Contratacion {
  contratada: boolean;
  proveedor?: string | null;
  /** Nota al contratar; motivo al quitar la marca. */
  nota: string | null;
}

export function GruaContratada({
  servicioId,
  anulado,
  lineas,
}: {
  servicioId: number;
  anulado: boolean;
  /** Líneas de la versión actual. */
  lineas: readonly LineaValorizacion[];
}) {
  const queryClient = useQueryClient();
  const { usuario } = useAuth();
  const puede = puedeContratarGrua(usuario?.rol) && !anulado;
  const [dialogo, setDialogo] = useState<'contratar' | 'quitar' | null>(null);
  // Cuelga de la clave del servicio: al cambiar la ficha se vuelve a leer.
  const clave = ['servicio', servicioId, 'grua'] as const;
  const consulta = useQuery({
    queryKey: clave,
    queryFn: () => api.get<GruaDelServicio>(`/servicios/${servicioId}/grua`),
  });
  const guardar = useMutation({
    mutationFn: (cuerpo: Contratacion) =>
      api.put<GruaDelServicio>(`/servicios/${servicioId}/grua/contratacion`, cuerpo),
    onSuccess: (grua, { contratada }) => {
      queryClient.setQueryData(clave, grua);
      setDialogo(null);
      toast.success(contratada ? 'Grúa marcada como contratada' : 'Marca quitada');
      void queryClient.invalidateQueries({ queryKey: ['avisos'] });
      void queryClient.invalidateQueries({ queryKey: ['requerimiento-materiales'] });
    },
    onError: (error) => toast.error(mensajeDeError(error)),
  });

  const deGrua = lineas.filter(lineaPideGrua);
  if (consulta.isError) {
    return deGrua.length > 0 ? (
      <p role="alert" className="text-sm text-error">
        No se pudo leer si la grúa está contratada. {mensajeDeError(consulta.error)}
      </p>
    ) : null;
  }
  if (!consulta.data) return deGrua.length > 0 ? <Skeleton className="h-12 w-full" /> : null;
  const { pedida, contratacion } = consulta.data;
  if (!pedida && !contratacion) return null;

  return (
    <div
      role="group"
      aria-label="Contratación de la grúa"
      className={cn(
        'flex flex-wrap items-center justify-between gap-3 rounded-md px-3 py-2.5 text-sm',
        contratacion ? 'bg-exito-fondo' : 'bg-advertencia-fondo',
      )}
    >
      <div className="min-w-0 flex-1 basis-60">
        <p className={cn('font-medium', contratacion ? 'text-exito' : 'text-advertencia')}>
          {contratacion
            ? `Grúa contratada${contratacion.proveedor ? ` con ${contratacion.proveedor}` : ''}`
            : 'Grúa por contratar'}
        </p>
        {contratacion ? (
          <p className="mt-0.5 break-words">
            {contratacion.por?.nombre ? `${contratacion.por.nombre}, ` : ''}
            {formatearFechaHora(contratacion.en)}
            {contratacion.nota ? ` · ${contratacion.nota}` : ''}
          </p>
        ) : (
          <p className="mt-0.5 break-words">{pedida!.descripciones.join('; ')}</p>
        )}
        {contratacion && deGrua.length === 0 ? <p>La ficha ya no pide grúa.</p> : null}
      </div>
      {!puede ? null : contratacion ? (
        <Button variant="ghost" size="sm" onClick={() => setDialogo('quitar')}>
          Quitar marca
        </Button>
      ) : (
        <Button size="sm" onClick={() => setDialogo('contratar')}>
          Marcar como contratada
        </Button>
      )}

      {dialogo === 'contratar' ? (
        <DialogoContratada
          proveedorSugerido={deGrua.find((l) => l.proveedor)?.proveedor ?? ''}
          guardando={guardar.isPending}
          onGuardar={(datos) => guardar.mutate({ contratada: true, ...datos })}
          onCerrar={() => setDialogo(null)}
        />
      ) : null}
      <MotivoDialog
        abierto={dialogo === 'quitar'}
        onAbiertoChange={(abierto) => (abierto ? undefined : setDialogo(null))}
        titulo="Quitar la marca de contratada"
        descripcion="El motivo queda registrado con tu nombre. Gerencia la vuelve a ver como pendiente."
        textoConfirmar="Quitar marca"
        onConfirmar={async (motivo) => {
          await guardar.mutateAsync({ contratada: false, nota: motivo });
        }}
      />
    </div>
  );
}

/** Marca la grúa como contratada, con quién y una nota. */
function DialogoContratada({
  proveedorSugerido,
  guardando,
  onGuardar,
  onCerrar,
}: {
  proveedorSugerido: string;
  guardando: boolean;
  onGuardar: (datos: { proveedor: string | null; nota: string | null }) => void;
  onCerrar: () => void;
}) {
  const id = useId();
  const [proveedor, setProveedor] = useState(proveedorSugerido);
  const [nota, setNota] = useState('');
  function guardar(evento: FormEvent) {
    evento.preventDefault();
    onGuardar({ proveedor: proveedor.trim() || null, nota: nota.trim() || null });
  }
  return (
    <Dialog open onOpenChange={(abierto) => (abierto || guardando ? undefined : onCerrar())}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Marcar la grúa como contratada</DialogTitle>
          <DialogDescription>
            Queda registrado con tu nombre y deja de aparecer como pendiente para Gerencia.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={guardar} noValidate className="flex flex-col gap-4">
          <div className="grid gap-1.5">
            <Label htmlFor={`${id}-proveedor`}>Proveedor (opcional)</Label>
            <Input
              id={`${id}-proveedor`}
              name="proveedor"
              autoComplete="off"
              maxLength={160}
              disabled={guardando}
              value={proveedor}
              onChange={(evento) => setProveedor(evento.target.value)}
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor={`${id}-nota`}>Nota (opcional)</Label>
            <Textarea
              id={`${id}-nota`}
              name="nota"
              rows={2}
              maxLength={300}
              placeholder="Hora de llegada, condiciones, contacto…"
              disabled={guardando}
              value={nota}
              onChange={(evento) => setNota(evento.target.value)}
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={guardando} onClick={onCerrar}>
              Cancelar
            </Button>
            <Button type="submit" disabled={guardando}>
              {guardando ? <LoaderCircleIcon aria-hidden="true" className="animate-spin" /> : null}
              Marcar como contratada
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
