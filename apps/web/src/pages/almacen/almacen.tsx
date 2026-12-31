import { Link } from '@tanstack/react-router';
import {
  type EstadoEntrega,
  ETIQUETA_ENTREGA,
  ETIQUETA_MOVIMIENTO_STOCK,
  sumarDias,
} from '@citec/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { FileSpreadsheetIcon, LoaderCircleIcon, PlusIcon, UploadIcon } from 'lucide-react';
import { type ReactNode, useId, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { crearColumnas, DataTable, type ColumnaTabla } from '@/components/data-table';
import { ImportarDialog } from '@/components/importar-dialog';
import { MotivoDialog } from '@/components/motivo-dialog';
import { PageHeader } from '@/components/page-header';
import { Badge } from '@/components/ui/badge';
import { SelectorBase } from '@/components/selector-base';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  type EntregaServicio,
  type MovimientoStock,
  type PedidoSugerido,
  type RangoAlmacen,
  refrescarAlmacen,
  type ResultadoImportacionIngresos,
  useEntregas,
  useMovimientosStock,
  usePedidoSugerido,
} from '@/lib/almacen';
import { api, mensajeDeError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useFiltroBase } from '@/lib/bases';
import type { Base } from '@/lib/datos';
import { descargarRequerimiento } from '@/lib/ejecucion';
import { formatearCantidad, formatearDinero, formatearFecha, hoyISO } from '@/lib/formato';
import { puedeOperar } from '@/lib/permisos';
import { cn } from '@/lib/utils';
import { DialogoMovimiento, type MovimientoAbierto } from './movimiento';

/**
 * Almacén (REQ-116): qué falta entregar a cada servicio programado, los movimientos de la base y
 * qué conviene pedir. El conteo físico y los mínimos siguen en Almacén → Stock por base.
 */

function ErrorDeConsulta({ error }: { error: unknown }) {
  return (
    <div role="alert" className="rounded-md bg-error-fondo px-4 py-3 text-sm text-error">
      {mensajeDeError(error)}
    </div>
  );
}

function Servicio({
  id,
  codigoActa,
  detalle,
}: {
  id: number;
  codigoActa: string;
  detalle: string;
}) {
  return (
    <div className="flex max-w-72 flex-col whitespace-normal">
      <Link
        to="/servicios/$servicioId"
        params={{ servicioId: String(id) }}
        className="cifras font-medium break-all text-primary underline-offset-2 hover:underline"
      >
        {codigoActa}
      </Link>
      <span className="text-xs text-muted-foreground">{detalle}</span>
    </div>
  );
}

// ───────────── Por entregar ─────────────

const VARIANTE_ENTREGA: Record<EstadoEntrega, string> = {
  POR_ENTREGAR: 'bg-advertencia-fondo text-advertencia',
  PARCIAL: 'bg-advertencia-fondo text-advertencia',
  ENTREGADO: 'border text-foreground',
  SIN_LISTA: 'border text-muted-foreground',
};

function Entregas({
  rango,
  operar,
  onMover,
}: {
  rango: RangoAlmacen;
  operar: boolean;
  onMover: (movimiento: MovimientoAbierto) => void;
}) {
  const consulta = useEntregas(rango);
  const columnas = useMemo<ColumnaTabla<EntregaServicio>[]>(() => {
    const col = crearColumnas<EntregaServicio>();
    return [
      col.accessor((s) => `${s.codigoActa} ${s.razonSocial}`, {
        id: 'servicio',
        header: 'Servicio',
        cell: ({ row: { original: s } }) => (
          <Servicio id={s.id} codigoActa={s.codigoActa} detalle={s.razonSocial} />
        ),
      }),
      col.accessor((s) => s.dias[0] ?? '', {
        id: 'dias',
        header: 'Programado',
        cell: ({ row: { original: s } }) => (
          <span className="cifras">
            {formatearFecha(s.dias[0])}
            {s.dias.length > 1 ? ` y ${s.dias.length - 1} más` : ''}
          </span>
        ),
      }),
      col.accessor((s) => ETIQUETA_ENTREGA[s.estado], {
        id: 'estado',
        header: 'Material',
        cell: ({ row: { original: s } }) => (
          <div className="flex flex-col items-start gap-0.5">
            <span
              className={cn(
                'rounded-sm px-1.5 py-0.5 text-xs font-medium whitespace-nowrap',
                VARIANTE_ENTREGA[s.estado],
              )}
            >
              {ETIQUETA_ENTREGA[s.estado]}
            </span>
            {s.pendientes > 0 ? (
              <span className="text-xs text-muted-foreground">
                {s.pendientes === 1 ? 'Falta 1' : `Faltan ${s.pendientes}`} de {s.materiales}{' '}
                {s.materiales === 1 ? 'material' : 'materiales'}
              </span>
            ) : null}
            {s.porVerificar.length > 0 ? (
              <span className="max-w-64 text-xs whitespace-normal text-muted-foreground">
                Por verificar: {s.porVerificar.join(', ')}
              </span>
            ) : null}
          </div>
        ),
      }),
      ...(operar
        ? [
            col.display({
              id: 'acciones',
              header: '',
              meta: { alineacion: 'derecha' },
              cell: ({ row: { original: s } }) => (
                <div className="flex justify-end gap-1">
                  {s.estado === 'PARCIAL' || s.estado === 'ENTREGADO' ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`Devolver material de ${s.codigoActa}`}
                      onClick={() => onMover({ tipo: 'DEVOLUCION', servicio: s })}
                    >
                      Devolver
                    </Button>
                  ) : null}
                  <Button
                    variant={s.pendientes > 0 ? 'outline' : 'ghost'}
                    size="sm"
                    aria-label={`Entregar material a ${s.codigoActa}`}
                    onClick={() => onMover({ tipo: 'SALIDA', servicio: s })}
                  >
                    Entregar
                  </Button>
                </div>
              ),
            }),
          ]
        : []),
    ];
  }, [operar, onMover]);

  if (consulta.isError) return <ErrorDeConsulta error={consulta.error} />;
  return (
    <DataTable
      titulo="Servicios por entregar"
      columnas={columnas}
      datos={consulta.data ?? []}
      cargando={consulta.isLoading}
      textoBusqueda="Buscar por acta o instalación"
      obtenerIdFila={(fila) => String(fila.id)}
      vacio={{
        titulo: 'No hay servicios programados en estas fechas',
        descripcion: 'Cambia el rango o programa los servicios.',
      }}
    />
  );
}

// ───────────── Movimientos ─────────────

function Movimientos({
  baseId,
  operar,
  onMover,
}: {
  baseId: number | null;
  operar: boolean;
  onMover: (movimiento: MovimientoAbierto) => void;
}) {
  const queryClient = useQueryClient();
  const consulta = useMovimientosStock(baseId);
  const [porAnular, setPorAnular] = useState<MovimientoStock | null>(null);
  const anular = useMutation({
    mutationFn: ({ id, motivo }: { id: number; motivo: string }) =>
      api.post(`/stock-materiales/movimientos/${id}/anular`, { motivo }),
    onSuccess: async () => {
      toast.success('Movimiento anulado');
      setPorAnular(null);
      await refrescarAlmacen(queryClient);
    },
    onError: (error) => toast.error(mensajeDeError(error)),
  });
  const columnas = useMemo<ColumnaTabla<MovimientoStock>[]>(() => {
    const col = crearColumnas<MovimientoStock>();
    return [
      col.accessor('fecha', {
        header: 'Fecha',
        cell: (ctx) => <span className="cifras">{formatearFecha(ctx.getValue())}</span>,
      }),
      col.accessor((m) => ETIQUETA_MOVIMIENTO_STOCK[m.tipo], {
        id: 'tipo',
        header: 'Movimiento',
        cell: ({ row: { original: m } }) => (
          <div className="flex flex-col items-start gap-0.5">
            <span className={cn(m.anuladoEn && 'text-muted-foreground line-through')}>
              {ETIQUETA_MOVIMIENTO_STOCK[m.tipo]}
            </span>
            {m.anuladoEn ? <Badge variant="outline">Anulado</Badge> : null}
          </div>
        ),
      }),
      col.accessor((m) => `${m.material.codigo} ${m.material.descripcion}`, {
        id: 'material',
        header: 'Material',
        cell: ({ row: { original: m } }) => (
          <div className="flex max-w-72 flex-col whitespace-normal">
            <span>{m.material.descripcion}</span>
            <span className="cifras text-xs text-muted-foreground">{m.material.codigo}</span>
          </div>
        ),
      }),
      col.display({
        id: 'cantidad',
        header: 'Cantidad',
        meta: { alineacion: 'derecha' },
        cell: ({ row: { original: m } }) => (
          <span
            className={cn(
              'cifras whitespace-nowrap',
              m.anuladoEn && 'text-muted-foreground line-through',
            )}
          >
            {m.tipo === 'SALIDA' ? '−' : '+'}
            {formatearCantidad(m.cantidad)}{' '}
            <span className="text-xs text-muted-foreground">{m.material.unidad}</span>
          </span>
        ),
      }),
      col.accessor((m) => `${m.servicio?.codigoActa ?? ''} ${m.referencia ?? ''}`, {
        id: 'servicio',
        header: 'Servicio o referencia',
        cell: ({ row: { original: m } }) => (
          <div className="flex flex-col gap-0.5">
            {m.servicio ? (
              <Servicio
                id={m.servicio.id}
                codigoActa={m.servicio.codigoActa}
                detalle={m.servicio.instalacion.razonSocial}
              />
            ) : null}
            {m.referencia ? <span className="text-xs">{m.referencia}</span> : null}
            {!m.servicio && !m.referencia ? <span className="text-muted-foreground">—</span> : null}
          </div>
        ),
      }),
      col.accessor((m) => m.registradoPor?.nombre ?? '', {
        id: 'registro',
        header: 'Registro',
        cell: ({ row: { original: m } }) => (
          <div className="flex max-w-64 flex-col text-xs whitespace-normal text-muted-foreground">
            <span>{m.registradoPor?.nombre ?? '—'}</span>
            {m.motivo ? <span>Motivo: {m.motivo}</span> : null}
            {m.motivoAnulacion ? <span>Anulado: {m.motivoAnulacion}</span> : null}
          </div>
        ),
      }),
      ...(operar
        ? [
            col.display({
              id: 'acciones',
              header: '',
              meta: { alineacion: 'derecha' },
              cell: ({ row: { original: m } }) =>
                m.anuladoEn ? null : (
                  <div className="flex justify-end gap-1">
                    {m.tipo === 'SALIDA' && m.servicio ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={`Devolver material de ${m.servicio.codigoActa}`}
                        onClick={() => onMover({ tipo: 'DEVOLUCION', servicio: m.servicio })}
                      >
                        Devolver
                      </Button>
                    ) : null}
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-destructive hover:text-destructive"
                      aria-label={`Anular ${ETIQUETA_MOVIMIENTO_STOCK[m.tipo].toLowerCase()} de ${m.material.descripcion}`}
                      onClick={() => setPorAnular(m)}
                    >
                      Anular
                    </Button>
                  </div>
                ),
            }),
          ]
        : []),
    ];
  }, [operar, onMover]);

  if (consulta.isError) return <ErrorDeConsulta error={consulta.error} />;
  return (
    <>
      <DataTable
        titulo="Movimientos de almacén"
        columnas={columnas}
        datos={consulta.data ?? []}
        cargando={consulta.isLoading}
        textoBusqueda="Buscar por material, acta o referencia"
        obtenerIdFila={(fila) => String(fila.id)}
        vacio={{
          titulo: 'Todavía no hay movimientos',
          descripcion: 'Aquí quedan los ingresos, las salidas a servicios y las devoluciones.',
        }}
      />
      <MotivoDialog
        abierto={porAnular !== null}
        onAbiertoChange={(abierto) => (abierto ? undefined : setPorAnular(null))}
        titulo="Anular movimiento"
        descripcion="Deja de contar en el stock. No se borra: queda en la lista y en la bitácora."
        onConfirmar={async (motivo) => {
          if (porAnular) await anular.mutateAsync({ id: porAnular.id, motivo });
        }}
      />
    </>
  );
}

// ───────────── Pedido sugerido ─────────────

const colPedido = crearColumnas<PedidoSugerido['lineas'][number]>();
const COLUMNAS_PEDIDO: ColumnaTabla<PedidoSugerido['lineas'][number]>[] = [
  colPedido.accessor((l) => `${l.codigo ?? ''} ${l.descripcion}`, {
    id: 'material',
    header: 'Material',
    cell: ({ row: { original: l } }) => (
      <div className="flex min-w-48 flex-col whitespace-normal">
        <span>{l.descripcion}</span>
        <span className="cifras text-xs text-muted-foreground">{l.codigo ?? '—'}</span>
      </div>
    ),
  }),
  colPedido.display({
    id: 'requerido',
    header: 'Requerido',
    meta: { alineacion: 'derecha' },
    cell: (ctx) => <span className="cifras">{formatearCantidad(ctx.row.original.requerido)}</span>,
  }),
  colPedido.display({
    id: 'stock',
    header: 'Stock',
    meta: { alineacion: 'derecha' },
    cell: ({ row: { original: l } }) =>
      l.stock === null ? (
        <span className="text-xs text-muted-foreground">Sin conteo</span>
      ) : (
        <span className="cifras">{formatearCantidad(l.stock)}</span>
      ),
  }),
  colPedido.display({
    id: 'minimo',
    header: 'Mínimo',
    meta: { alineacion: 'derecha' },
    cell: ({ row: { original: l } }) => (
      <span className="cifras">{l.minimo === null ? '—' : formatearCantidad(l.minimo)}</span>
    ),
  }),
  colPedido.display({
    id: 'pedir',
    header: 'Pedir',
    meta: { alineacion: 'derecha' },
    cell: ({ row: { original: l } }) => (
      <span className="cifras font-semibold">
        {formatearCantidad(l.pedir)}{' '}
        <span className="text-xs font-normal text-muted-foreground">{l.unidad}</span>
      </span>
    ),
  }),
  colPedido.display({
    id: 'valor',
    header: 'Valor (USD)',
    meta: { alineacion: 'derecha' },
    cell: ({ row: { original: l } }) =>
      l.valorUsd === null ? (
        <span className="text-xs text-muted-foreground">Sin precio</span>
      ) : (
        <span className="cifras">{formatearDinero(l.valorUsd)}</span>
      ),
  }),
];

function Pedido({ rango }: { rango: RangoAlmacen }) {
  const consulta = usePedidoSugerido(rango);
  const [descargando, setDescargando] = useState(false);
  const pedido = consulta.data;

  async function descargar() {
    setDescargando(true);
    try {
      await descargarRequerimiento(rango, 'excel');
    } catch (error) {
      toast.error(mensajeDeError(error));
    } finally {
      setDescargando(false);
    }
  }

  if (consulta.isError) return <ErrorDeConsulta error={consulta.error} />;
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted-foreground">
        Lo que falta para atender los servicios de estas fechas y dejar cada material en su mínimo.
        {pedido && pedido.lineas.length > 0
          ? ` Vale ${formatearDinero(pedido.valorUsd)}${
              pedido.sinPrecio > 0 ? `, sin contar ${pedido.sinPrecio} sin precio` : ''
            }.`
          : ''}
      </p>
      {pedido && pedido.porVerificar.length > 0 ? (
        <p className="rounded-md bg-muted px-3 py-2 text-sm text-muted-foreground">
          Escritos a mano en las fichas, revísalos aparte: {pedido.porVerificar.join(', ')}.
        </p>
      ) : null}
      <DataTable
        titulo="Pedido sugerido"
        columnas={COLUMNAS_PEDIDO}
        datos={pedido?.lineas ?? []}
        cargando={consulta.isLoading}
        textoBusqueda="Buscar material"
        obtenerIdFila={(fila) => `${fila.materialId}-${fila.baseId}`}
        filasPorPagina={50}
        barra={
          <Button
            variant="outline"
            size="sm"
            disabled={descargando || !pedido}
            onClick={() => void descargar()}
          >
            {descargando ? (
              <LoaderCircleIcon aria-hidden="true" className="animate-spin" />
            ) : (
              <FileSpreadsheetIcon aria-hidden="true" />
            )}
            Descargar Excel
          </Button>
        }
        vacio={{
          titulo: 'No hace falta pedir nada',
          descripcion: 'El stock alcanza para estas fechas y ningún material está bajo su mínimo.',
        }}
      />
    </div>
  );
}

// ───────────── Página ─────────────

/** Ingresos de una o varias bases desde un solo Excel (REQ-157). */
function DialogoImportarIngresos({ onCerrar }: { onCerrar: () => void }) {
  const queryClient = useQueryClient();
  return (
    <ImportarDialog<ResultadoImportacionIngresos>
      titulo="Importar ingresos"
      descripcion="Un solo archivo sirve para Norte, Lima y Sur: una fila por material, con su base. La plantilla trae la lista de materiales para copiar el código. Primero valida el archivo y luego cárgalo."
      rutaImportar="/stock-materiales/movimientos/importar"
      rutaPlantilla="/stock-materiales/movimientos/plantilla"
      nombrePlantilla="plantilla-ingresos-almacen.xlsx"
      resumen={(res) => [
        [res.cargado ? 'Ingresos registrados' : 'Ingresos por registrar', res.nuevas],
        ...res.porBase.map(({ base, ingresos }): [string, number] => [`En ${base}`, ingresos]),
        ['Ya registrados, no se repiten', res.existentes],
        ...(res.antesDelConteo > 0
          ? [
              ['Anteriores al último conteo, no cambian el stock', res.antesDelConteo] as [
                string,
                number,
              ],
            ]
          : []),
      ]}
      onCargado={async (res) => {
        toast.success(
          res.nuevas === 0
            ? 'Todos los ingresos del archivo ya estaban registrados.'
            : `Ingresos registrados: ${res.nuevas}.`,
        );
        await refrescarAlmacen(queryClient);
      }}
      onCerrar={onCerrar}
    />
  );
}

function BotonIngreso({ onAbrir }: { onAbrir: () => void }) {
  return (
    <Button size="sm" onClick={onAbrir}>
      <PlusIcon aria-hidden="true" />
      Registrar ingreso
    </Button>
  );
}

export function PaginaAlmacen() {
  const id = useId();
  const { usuario } = useAuth();
  const operar = puedeOperar(usuario?.rol);
  const { bases, elegida, mostradas, setBaseId } = useFiltroBase();
  const [desde, setDesde] = useState(hoyISO);
  const [hasta, setHasta] = useState(() => sumarDias(hoyISO(), 13));
  const [movimiento, setMovimiento] = useState<{ base: Base; abierto: MovimientoAbierto } | null>(
    null,
  );
  const [importar, setImportar] = useState(false);
  const rangoMalo = desde !== '' && hasta !== '' && desde > hasta;

  const ingresar = (base: Base) =>
    setMovimiento({ base, abierto: { tipo: 'INGRESO', servicio: null } });

  /** El contenido de una pestaña: el de la base elegida o una sección por cada una (REQ-143). */
  const porBase = (contenido: (base: Base) => ReactNode) =>
    elegida ? (
      <div key={elegida.id}>{contenido(elegida)}</div>
    ) : (
      <div className="flex flex-col gap-8">
        {mostradas.map((base) => (
          <section key={base.id} aria-label={`Base ${base.nombre}`} className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-semibold">{base.nombre}</h2>
              {operar ? <BotonIngreso onAbrir={() => ingresar(base)} /> : null}
            </div>
            {contenido(base)}
          </section>
        ))}
      </div>
    );

  const filtroFechas = (
    <div className="mb-4 flex flex-wrap items-end gap-3">
      {(
        [
          ['Desde', desde, setDesde],
          ['Hasta', hasta, setHasta],
        ] as const
      ).map(([etiqueta, valor, cambiar]) => (
        <div key={etiqueta} className="grid gap-1.5">
          <Label htmlFor={`${id}-${etiqueta}`}>{etiqueta}</Label>
          <Input
            id={`${id}-${etiqueta}`}
            type="date"
            value={valor}
            aria-invalid={rangoMalo || undefined}
            aria-describedby={rangoMalo ? `${id}-rango` : undefined}
            onChange={(evento) => cambiar(evento.target.value)}
            className="h-8 w-40"
          />
        </div>
      ))}
      {rangoMalo ? (
        <p id={`${id}-rango`} className="pb-1.5 text-sm text-error">
          «Desde» no puede ser posterior a «Hasta».
        </p>
      ) : null}
    </div>
  );

  return (
    <>
      <PageHeader
        titulo="Entregas y movimientos"
        descripcion="Entrega el material de cada servicio, registra lo que vuelve y lo que ingresa. El stock se actualiza solo desde el último conteo."
        acciones={
          <div className="flex flex-wrap items-center gap-2">
            {bases.lista.length > 1 ? (
              <SelectorBase bases={bases.lista} elegida={elegida} onElegir={setBaseId} />
            ) : null}
            {operar ? (
              <Button variant="outline" size="sm" onClick={() => setImportar(true)}>
                <UploadIcon aria-hidden="true" />
                Importar ingresos
              </Button>
            ) : null}
            {operar && elegida ? <BotonIngreso onAbrir={() => ingresar(elegida)} /> : null}
          </div>
        }
      />

      {bases.isError ? (
        <ErrorDeConsulta error={bases.error} />
      ) : !bases.isLoading && mostradas.length === 0 ? (
        <p className="text-sm text-muted-foreground">No tienes una base asignada.</p>
      ) : (
        <Tabs defaultValue="entregas" className="gap-4">
          <TabsList>
            <TabsTrigger value="entregas">Por entregar</TabsTrigger>
            <TabsTrigger value="movimientos">Movimientos</TabsTrigger>
            <TabsTrigger value="pedido">Pedido sugerido</TabsTrigger>
          </TabsList>
          <TabsContent value="entregas">
            {filtroFechas}
            {porBase((base) => (
              <Entregas
                rango={{ baseId: base.id, desde, hasta }}
                operar={operar}
                onMover={(abierto) => setMovimiento({ base, abierto })}
              />
            ))}
          </TabsContent>
          <TabsContent value="movimientos">
            {porBase((base) => (
              <Movimientos
                baseId={base.id}
                operar={operar}
                onMover={(abierto) => setMovimiento({ base, abierto })}
              />
            ))}
          </TabsContent>
          <TabsContent value="pedido">
            {filtroFechas}
            {porBase((base) => (
              <Pedido rango={{ baseId: base.id, desde, hasta }} />
            ))}
          </TabsContent>
        </Tabs>
      )}

      {importar ? <DialogoImportarIngresos onCerrar={() => setImportar(false)} /> : null}
      {movimiento ? (
        <DialogoMovimiento
          abierto={movimiento.abierto}
          base={movimiento.base}
          onCerrar={() => setMovimiento(null)}
        />
      ) : null}
    </>
  );
}
