import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { ListaSesiones } from '@/components/lista-sesiones';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  NOMBRE_RESULTADO,
  nombreEquipo,
  useAccesosDeUsuario,
  type ResultadoAcceso,
} from '@/lib/accesos';
import { api, mensajeDeError } from '@/lib/api';
import { formatearFechaHora } from '@/lib/formato';
import { cn } from '@/lib/utils';

const CON_PROBLEMA = new Set<ResultadoAcceso>([
  'CLAVE_INCORRECTA',
  'CUENTA_BLOQUEADA',
  'USUARIO_INACTIVO',
  'CANAL_INCORRECTO',
  'RECUPERACION_FALLIDA',
  'RECUPERACION_SIN_CORREO',
]);

/** Sesiones abiertas y últimos ingresos de un usuario (REQ-128). */
export function DialogoAccesos({
  usuario,
  onCerrar,
}: {
  usuario: { id: number; nombre: string; usuario: string } | null;
  onCerrar: () => void;
}) {
  const queryClient = useQueryClient();
  const consulta = useAccesosDeUsuario(usuario?.id ?? null);
  const [confirmando, setConfirmando] = useState(false);
  const cerrar = useMutation({
    mutationFn: () => api.post<{ cerradas: number }>(`/usuarios/${usuario!.id}/cerrar-sesiones`),
    onSuccess: ({ cerradas }) =>
      toast.success(cerradas === 1 ? 'Se cerró 1 sesión' : `Se cerraron ${cerradas} sesiones`),
    onError: (error) => toast.error(mensajeDeError(error)),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['usuarios'] }),
  });
  const sesiones = consulta.data?.sesiones ?? [];
  const registros = consulta.data?.registros ?? [];
  const cerrables = sesiones.filter((s) => !s.actual).length;

  return (
    <>
      <Dialog
        open={usuario !== null}
        onOpenChange={(abierto) => (abierto ? undefined : onCerrar())}
      >
        <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Accesos</DialogTitle>
            <DialogDescription>
              {usuario ? `${usuario.nombre} (${usuario.usuario})` : ''}
            </DialogDescription>
          </DialogHeader>
          {consulta.isError ? (
            <div role="alert" className="rounded-md bg-error-fondo px-4 py-3 text-sm text-error">
              {mensajeDeError(consulta.error)}
            </div>
          ) : consulta.isLoading ? (
            <p className="text-sm text-muted-foreground">Cargando accesos…</p>
          ) : (
            <div className="grid gap-6">
              <section aria-labelledby="sesiones-abiertas">
                <div className="flex items-center justify-between gap-3">
                  <h3 id="sesiones-abiertas" className="text-sm font-semibold">
                    Sesiones abiertas
                  </h3>
                  {cerrables > 0 ? (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={cerrar.isPending}
                      onClick={() => setConfirmando(true)}
                    >
                      Cerrar sesiones
                    </Button>
                  ) : null}
                </div>
                {sesiones.length === 0 ? (
                  <p className="mt-1 text-sm text-muted-foreground">No tiene sesiones abiertas.</p>
                ) : (
                  <ListaSesiones sesiones={sesiones} />
                )}
              </section>
              <section aria-labelledby="ultimos-ingresos">
                <h3 id="ultimos-ingresos" className="text-sm font-semibold">
                  Últimos ingresos e intentos
                </h3>
                {registros.length === 0 ? (
                  <p className="mt-1 text-sm text-muted-foreground">
                    Todavía no hay ingresos registrados.
                  </p>
                ) : (
                  <ul className="divide-y">
                    {registros.map((registro) => (
                      <li key={registro.id} className="py-2 text-sm">
                        <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                          <span
                            className={cn(CON_PROBLEMA.has(registro.resultado) && 'text-error')}
                          >
                            {NOMBRE_RESULTADO[registro.resultado]}
                          </span>
                          <time
                            dateTime={registro.fecha}
                            className="text-xs text-muted-foreground tabular-nums"
                          >
                            {formatearFechaHora(registro.fecha)}
                          </time>
                        </div>
                        <p className="text-xs text-muted-foreground">
                          {nombreEquipo(registro.agente)}
                          {registro.ip ? ` · IP ${registro.ip}` : ''}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          )}
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        abierto={confirmando}
        onAbiertoChange={setConfirmando}
        titulo="Cerrar sesiones"
        descripcion={`${usuario?.nombre ?? 'El usuario'} saldrá de los equipos donde está conectado y deberá ingresar otra vez.`}
        textoConfirmar="Cerrar sesiones"
        onConfirmar={async () => {
          await cerrar.mutateAsync();
        }}
      />
    </>
  );
}
