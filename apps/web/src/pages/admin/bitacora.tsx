import { NOMBRE_ENTIDAD_BITACORA, nombreAccion, nombreEntidad } from '@citec/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { PageHeader } from '@/components/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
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
import { Input } from '@/components/ui/input';
import { api, mensajeDeError } from '@/lib/api';
import { formatearFechaHora } from '@/lib/formato';

interface EntradaBitacora {
  id: string;
  entidad: string;
  entidadId: string;
  accion: string;
  antes: unknown;
  despues: unknown;
  motivo: string | null;
  usuarioId: number | null;
  fecha: string;
  usuario: { id: number; usuario: string; nombre: string } | null;
}

interface PaginaBitacora {
  total: number;
  pagina: number;
  porPagina: number;
  datos: EntradaBitacora[];
}

const ENTIDADES = Object.keys(NOMBRE_ENTIDAD_BITACORA);

const ACCIONES_DESTRUCTIVAS = new Set([
  'INACTIVAR',
  'ANULAR',
  'ANULACION',
  'CANCELAR',
  'CANCELACION',
  'RECHAZAR',
  'BLOQUEO',
]);
const ACCIONES_DE_ALTA = new Set(['CREAR', 'CREACION', 'ACTIVAR', 'REACTIVAR']);

const TODAS = '__todas__';
const POR_PAGINA = 50;

function AccionBadge({ accion }: { accion: string }) {
  const destructiva = ACCIONES_DESTRUCTIVAS.has(accion);
  const creacion = ACCIONES_DE_ALTA.has(accion);
  return (
    <Badge variant={destructiva ? 'destructive' : creacion ? 'secondary' : 'outline'}>
      {nombreAccion(accion)}
    </Badge>
  );
}

export function PaginaBitacora() {
  const [entidad, setEntidad] = useState<string>(TODAS);
  const [desde, setDesde] = useState('');
  const [hasta, setHasta] = useState('');
  const [pagina, setPagina] = useState(1);
  const [detalle, setDetalle] = useState<EntradaBitacora | null>(null);

  const consulta = useQuery({
    queryKey: ['bitacora', { entidad, desde, hasta, pagina }],
    queryFn: () =>
      api.get<PaginaBitacora>('/bitacora', {
        query: {
          entidad: entidad === TODAS ? undefined : entidad,
          desde: desde || undefined,
          hasta: hasta || undefined,
          pagina,
          porPagina: POR_PAGINA,
        },
      }),
    placeholderData: keepPreviousData,
  });

  const total = consulta.data?.total ?? 0;
  const paginas = Math.max(Math.ceil(total / POR_PAGINA), 1);
  const datos = consulta.data?.datos ?? [];

  function reiniciar(cambio: () => void) {
    cambio();
    setPagina(1);
  }

  return (
    <>
      <PageHeader
        titulo="Bitácora"
        descripcion="Registro de cambios del sistema. Solo lectura: nada se edita ni se borra."
      />

      <div className="mb-4 flex flex-wrap items-end gap-3">
        <div className="grid gap-1.5">
          <Label htmlFor="bitacora-entidad">Entidad</Label>
          <Select value={entidad} onValueChange={(valor) => reiniciar(() => setEntidad(valor))}>
            <SelectTrigger id="bitacora-entidad" className="w-64">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={TODAS}>Todas las entidades</SelectItem>
              {ENTIDADES.map((e) => (
                <SelectItem key={e} value={e}>
                  {nombreEntidad(e)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="bitacora-desde">Desde</Label>
          <Input
            id="bitacora-desde"
            type="date"
            value={desde}
            max={hasta || undefined}
            onChange={(evento) => reiniciar(() => setDesde(evento.target.value))}
            className="w-44"
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="bitacora-hasta">Hasta</Label>
          <Input
            id="bitacora-hasta"
            type="date"
            value={hasta}
            min={desde || undefined}
            onChange={(evento) => reiniciar(() => setHasta(evento.target.value))}
            className="w-44"
          />
        </div>
        {entidad !== TODAS || desde || hasta ? (
          <Button
            variant="outline"
            onClick={() =>
              reiniciar(() => {
                setEntidad(TODAS);
                setDesde('');
                setHasta('');
              })
            }
          >
            Limpiar filtros
          </Button>
        ) : null}
      </div>

      {consulta.isError ? (
        <div role="alert" className="rounded-md bg-error-fondo px-4 py-3 text-sm text-error">
          {mensajeDeError(consulta.error)}
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <div className="rounded-md border">
            <Table>
              <TableHeader className="bg-primary-50">
                <TableRow className="hover:bg-transparent">
                  <TableHead className="h-9 px-3 text-xs font-semibold">Fecha</TableHead>
                  <TableHead className="h-9 px-3 text-xs font-semibold">Usuario</TableHead>
                  <TableHead className="h-9 px-3 text-xs font-semibold">Entidad</TableHead>
                  <TableHead className="h-9 px-3 text-xs font-semibold">ID</TableHead>
                  <TableHead className="h-9 px-3 text-xs font-semibold">Acción</TableHead>
                  <TableHead className="h-9 px-3 text-xs font-semibold">Motivo</TableHead>
                  <TableHead className="h-9 px-3 text-xs font-semibold" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {consulta.isLoading ? (
                  Array.from({ length: 8 }, (_, fila) => (
                    <TableRow key={fila} className="hover:bg-transparent">
                      {Array.from({ length: 7 }, (_, celda) => (
                        <TableCell key={celda} className="px-3">
                          <Skeleton className="h-4 w-full max-w-32" />
                        </TableCell>
                      ))}
                    </TableRow>
                  ))
                ) : datos.length === 0 ? (
                  <TableRow className="hover:bg-transparent">
                    <TableCell colSpan={7} className="px-3 py-10 text-center text-muted-foreground">
                      No hay movimientos con estos filtros.
                    </TableCell>
                  </TableRow>
                ) : (
                  datos.map((entrada) => (
                    <TableRow key={entrada.id} className="hover:bg-accent/60">
                      <TableCell className="px-3 whitespace-nowrap">
                        {formatearFechaHora(entrada.fecha)}
                      </TableCell>
                      <TableCell className="px-3">
                        {entrada.usuario ? entrada.usuario.nombre : 'Sistema'}
                      </TableCell>
                      <TableCell className="px-3">{nombreEntidad(entrada.entidad)}</TableCell>
                      <TableCell className="cifras px-3">{entrada.entidadId}</TableCell>
                      <TableCell className="px-3">
                        <AccionBadge accion={entrada.accion} />
                      </TableCell>
                      <TableCell className="max-w-72 px-3">
                        <span className="line-clamp-2 text-muted-foreground">
                          {entrada.motivo ?? '—'}
                        </span>
                      </TableCell>
                      <TableCell className="px-3 text-right">
                        <Button variant="ghost" size="sm" onClick={() => setDetalle(entrada)}>
                          Detalle
                        </Button>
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
                : `${total.toLocaleString('es-PE')} movimiento${total === 1 ? '' : 's'}`}
            </p>
            <nav aria-label="Paginación de la bitácora" className="flex items-center gap-2">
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

      <Dialog
        open={detalle !== null}
        onOpenChange={(abierto) => (abierto ? undefined : setDetalle(null))}
      >
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Detalle del movimiento</DialogTitle>
            <DialogDescription>
              {detalle
                ? `${nombreEntidad(detalle.entidad)} ${detalle.entidadId} · ${nombreAccion(detalle.accion)} · ${formatearFechaHora(detalle.fecha)}`
                : ''}
            </DialogDescription>
          </DialogHeader>
          {detalle ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="min-w-0">
                <p className="mb-1 text-xs font-semibold text-muted-foreground">Antes</p>
                <pre className="max-h-72 overflow-auto rounded-md border bg-muted p-3 text-xs whitespace-pre-wrap break-words">
                  {detalle.antes ? JSON.stringify(detalle.antes, null, 2) : '—'}
                </pre>
              </div>
              <div className="min-w-0">
                <p className="mb-1 text-xs font-semibold text-muted-foreground">Después</p>
                <pre className="max-h-72 overflow-auto rounded-md border bg-muted p-3 text-xs whitespace-pre-wrap break-words">
                  {detalle.despues ? JSON.stringify(detalle.despues, null, 2) : '—'}
                </pre>
              </div>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  );
}
