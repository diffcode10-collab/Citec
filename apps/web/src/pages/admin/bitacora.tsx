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

/** Entidades que registra la API, con su nombre visible. El orden es el del filtro. */
const NOMBRE_ENTIDAD: Record<string, string> = {
  Servicio: 'Servicio',
  VersionValorizacion: 'Versión de valorización',
  Adicional: 'Adicional',
  Archivo: 'Archivo',
  Instalacion: 'Instalación',
  Tanque: 'Tanque',
  Persona: 'Persona',
  Cuadrilla: 'Cuadrilla',
  ActividadPrincipal: 'Actividad principal',
  ActividadPartida: 'Partida de una actividad',
  Partida: 'Partida del tarifario',
  Material: 'Material',
  KitMaterial: 'Kit de materiales',
  ConteoStock: 'Conteo de stock',
  StockMinimo: 'Stock mínimo',
  CatalogoItem: 'Valor de catálogo',
  PermisoModulo: 'Permiso de módulo',
  RendicionGasto: 'Rendición de gasto',
  GastoDia: 'Gasto del registro diario',
  PlantillaInforme: 'Plantilla de informe',
  CondicionHoraria: 'Condición horaria',
  Parametro: 'Parámetro',
  TipoCambio: 'Tipo de cambio',
  Base: 'Base',
  Usuario: 'Usuario',
};

const ENTIDADES = Object.keys(NOMBRE_ENTIDAD);

/** Acciones que registra la API (bitácora e historial de servicios), con su nombre visible. */
const NOMBRE_ACCION: Record<string, string> = {
  CREAR: 'Creación',
  CREACION: 'Creación',
  EDITAR: 'Edición',
  EDICION: 'Edición',
  ACTIVAR: 'Activación',
  INACTIVAR: 'Inactivación',
  ANULAR: 'Anulación',
  ANULACION: 'Anulación',
  ELIMINAR: 'Eliminación',
  REACTIVAR: 'Reactivación',
  CANCELAR: 'Cancelación',
  CANCELACION: 'Cancelación',
  CAMBIO_ESTADO: 'Cambio de estado',
  PROGRAMACION: 'Programación',
  DESPROGRAMACION: 'Desprogramación',
  REPROGRAMACION: 'Reprogramación',
  REASIGNACION: 'Reasignación',
  INICIAR: 'Inicio de ejecución',
  CULMINAR: 'Culminación',
  CULMINACION: 'Culminación',
  AUTORIZAR: 'Autorización',
  RECHAZAR: 'Rechazo',
  CERRAR_PRELIMINAR: 'Cierre de la prevalorización',
  ENVIAR_VALIDACION: 'Envío a validación',
  VALIDAR: 'Validación',
  OBSERVAR: 'Observación',
  VALORIZADO: 'Valorización registrada',
  LINEA_AGREGADA: 'Línea agregada',
  LINEA_EDITADA: 'Línea editada',
  LINEA_QUITADA: 'Línea quitada',
  LINEA_REALIZADA: 'Línea marcada como realizada',
  MONTO_FINAL: 'Monto final',
  MONTO_PRESENTADO: 'Monto presentado',
  MONTO_APROBADO: 'Monto aprobado',
  CONTROL_SOLGAS: 'Datos de Solgas',
  SUGERENCIAS_GENERADAS: 'Sugerencias generadas',
  SUGERENCIAS_RESUELTAS: 'Sugerencias resueltas',
  SUGERENCIAS_MATERIALES_GENERADAS: 'Materiales del kit sugeridos',
  SUGERENCIAS_MATERIALES_RESUELTAS: 'Materiales del kit resueltos',
  CAMBIO_PRECIO: 'Cambio de precio',
  CAMBIO_TARIFA: 'Cambio de tarifa',
  CORREGIR_PRECIO: 'Corrección de precio',
  CORREGIR_TARIFA: 'Corrección de tarifa',
  BLOQUEO: 'Bloqueo de la cuenta',
  CAMBIO_CLAVE: 'Cambio de contraseña',
  PERMISO: 'Cambio de permiso',
  CONTROL_ADMINISTRATIVO: 'Control administrativo',
  RESTABLECER_CLAVE: 'Contraseña restablecida',
  RECUPERACION: 'Contraseña temporal enviada',
  CLAVE_TEMPORAL: 'Ingreso con contraseña temporal',
  CERRAR_SESIONES: 'Cierre de sesiones',
  ENVIAR_INFORME: 'Envío del informe de campo',
  VALIDAR_INTERNAMENTE: 'OK del analista dado sin señal',
  APROBAR_INFORME: 'OK al informe de campo',
  DEVOLVER_INFORME: 'Informe de campo devuelto',
};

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

/**
 * Respaldo para un nombre sin traducción: separa «PascalCase» y «SNAKE_CASE» en palabras
 * («VersionValorizacion» → «Version valorizacion», «CERRAR_PRELIMINAR» → «Cerrar preliminar»).
 */
export function textoLegible(crudo: string): string {
  const texto = crudo
    .replace(/([\p{Ll}\d])(\p{Lu})/gu, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim()
    .toLocaleLowerCase('es-PE');
  return texto ? texto.charAt(0).toLocaleUpperCase('es-PE') + texto.slice(1) : crudo;
}

export function nombreEntidad(entidad: string): string {
  return NOMBRE_ENTIDAD[entidad] ?? textoLegible(entidad);
}

export function nombreAccion(accion: string): string {
  return NOMBRE_ACCION[accion] ?? textoLegible(accion);
}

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
