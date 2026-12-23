import { Link } from '@tanstack/react-router';
import {
  ChevronRightIcon,
  FileSpreadsheetIcon,
  FileTextIcon,
  LoaderCircleIcon,
  PackageIcon,
  TriangleAlertIcon,
} from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { PageHeader } from '@/components/page-header';
import { Badge } from '@/components/ui/badge';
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { mensajeDeError } from '@/lib/api';
import { useBases } from '@/lib/datos';
import {
  descargarRequerimiento,
  formatearCantidad,
  useRequerimientoMateriales,
  type FiltroRequerimiento,
  type ItemRequerimiento,
} from '@/lib/ejecucion';
import { formatearDinero, formatearFecha, hoyISO } from '@/lib/formato';
import { cn } from '@/lib/utils';

/** Valor del selector para sumar todas las bases que el usuario puede ver. */
const TODAS = 'todas';

/** Lunes y domingo de la semana de `dia` (`AAAA-MM-DD`), sin saltos de zona horaria. */
function semanaDe(dia: string): { desde: string; hasta: string } {
  const fecha = new Date(`${dia}T00:00:00.000Z`);
  const desdeLunes = (fecha.getUTCDay() + 6) % 7;
  const lunes = new Date(fecha.getTime() - desdeLunes * 86_400_000);
  const domingo = new Date(lunes.getTime() + 6 * 86_400_000);
  return { desde: lunes.toISOString().slice(0, 10), hasta: domingo.toISOString().slice(0, 10) };
}

function contar(n: number, singular: string, plural: string): string {
  return `${n} ${n === 1 ? singular : plural}`;
}

/** REQ-067: «Solicitar» cuando falta en alguna base o el saldo queda bajo el mínimo. */
function MarcaSolicitar({ item }: { item: ItemRequerimiento }) {
  if (item.materialId === null) return <span className="text-muted-foreground">—</span>;
  return item.solicitar ? (
    <Badge variant="destructive">Solicitar</Badge>
  ) : (
    <span className="text-xs text-muted-foreground">No</span>
  );
}

/** Clave estable de un material del resultado (por material o por descripción y unidad). */
function claveItem(item: ItemRequerimiento): string {
  return `${item.materialId ?? item.descripcion}|${item.unidad ?? ''}`;
}

function FilaMaterial({
  item,
  abierta,
  onAlternar,
}: {
  item: ItemRequerimiento;
  abierta: boolean;
  onAlternar: () => void;
}) {
  const detalleId = useId();
  return (
    <>
      <TableRow>
        <TableCell className="w-10 pr-0">
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-expanded={abierta}
            aria-controls={detalleId}
            onClick={onAlternar}
          >
            <ChevronRightIcon
              aria-hidden="true"
              className={cn('transition-transform', abierta && 'rotate-90')}
            />
            <span className="sr-only">
              {abierta ? 'Ocultar' : 'Ver'} servicios de {item.descripcion}
            </span>
          </Button>
        </TableCell>
        <TableCell className="cifras text-muted-foreground">{item.codigo ?? '—'}</TableCell>
        <TableCell className="min-w-56 whitespace-normal">{item.descripcion}</TableCell>
        <TableCell>{item.unidad ?? '—'}</TableCell>
        <TableCell className="cifras text-right font-medium">
          {formatearCantidad(item.cantidadTotal)}
        </TableCell>
        <TableCell className="cifras text-right">
          {item.materialId === null ? (
            '—'
          ) : item.stockBase === null ? (
            <span className="text-xs text-muted-foreground">Sin conteo</span>
          ) : (
            formatearCantidad(item.stockBase)
          )}
        </TableCell>
        <TableCell
          className={cn(
            'cifras text-right',
            item.faltante !== null && Number(item.faltante) > 0 && 'font-medium text-error',
          )}
        >
          {item.faltante === null ? '—' : formatearCantidad(item.faltante)}
        </TableCell>
        <TableCell className="cifras text-right">
          {item.materialId === null ? (
            '—'
          ) : item.valorFaltanteUsd === null ? (
            <span className="text-xs text-muted-foreground">Sin precio</span>
          ) : (
            formatearDinero(item.valorFaltanteUsd)
          )}
        </TableCell>
        <TableCell>
          <MarcaSolicitar item={item} />
        </TableCell>
        <TableCell className="cifras text-right">{item.servicios.length}</TableCell>
      </TableRow>
      <TableRow id={detalleId} hidden={!abierta} className="bg-muted/30 hover:bg-muted/30">
        <TableCell colSpan={10} className="p-0">
          {abierta ? (
            <div className="flex flex-col gap-3 py-2 pr-2 pl-12">
              {item.porBase.length > 0 ? (
                <table className="w-full text-sm">
                  <caption className="sr-only">Stock de {item.descripcion} por base</caption>
                  <thead>
                    <tr className="text-xs text-muted-foreground">
                      <th scope="col" className="px-2 py-1 text-left font-medium">
                        Base
                      </th>
                      <th scope="col" className="px-2 py-1 text-right font-medium">
                        Requerido
                      </th>
                      <th scope="col" className="px-2 py-1 text-right font-medium">
                        Stock
                      </th>
                      <th scope="col" className="px-2 py-1 text-left font-medium">
                        Fecha de conteo
                      </th>
                      <th scope="col" className="px-2 py-1 text-right font-medium">
                        Mínimo
                      </th>
                      <th scope="col" className="px-2 py-1 text-right font-medium">
                        Faltante
                      </th>
                      <th scope="col" className="px-2 py-1 text-right font-medium">
                        Valor (USD)
                      </th>
                      <th scope="col" className="px-2 py-1 text-left font-medium">
                        Solicitar
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {item.porBase.map((b) => (
                      <tr key={b.baseId} className="border-t">
                        <td className="px-2 py-1">{b.base}</td>
                        <td className="cifras px-2 py-1 text-right">
                          {formatearCantidad(b.requerido)}
                        </td>
                        <td className="cifras px-2 py-1 text-right">
                          {b.stock === null ? 'Sin conteo' : formatearCantidad(b.stock)}
                        </td>
                        <td className="cifras px-2 py-1">{formatearFecha(b.fechaConteo)}</td>
                        <td className="cifras px-2 py-1 text-right">
                          {formatearCantidad(b.minimo)}
                        </td>
                        <td className="cifras px-2 py-1 text-right">
                          {formatearCantidad(b.faltante)}
                        </td>
                        <td className="cifras px-2 py-1 text-right">
                          {b.valorFaltanteUsd === null
                            ? 'Sin precio'
                            : formatearDinero(b.valorFaltanteUsd)}
                        </td>
                        <td className="px-2 py-1">
                          {b.solicitar
                            ? b.bajoMinimo && Number(b.faltante) === 0
                              ? 'Sí (bajo el mínimo)'
                              : 'Sí'
                            : 'No'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : null}
              <table className="w-full text-sm">
                <caption className="sr-only">Servicios que requieren {item.descripcion}</caption>
                <thead>
                  <tr className="text-xs text-muted-foreground">
                    <th scope="col" className="px-2 py-1 text-left font-medium">
                      Código de acta
                    </th>
                    <th scope="col" className="px-2 py-1 text-left font-medium">
                      Instalación
                    </th>
                    <th scope="col" className="px-2 py-1 text-left font-medium">
                      Base
                    </th>
                    <th scope="col" className="px-2 py-1 text-left font-medium">
                      Días programados
                    </th>
                    <th scope="col" className="px-2 py-1 text-left font-medium">
                      Origen
                    </th>
                    <th scope="col" className="px-2 py-1 text-right font-medium">
                      Cantidad
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {item.servicios.map((servicio) => (
                    <tr key={`${servicio.servicioId}-${servicio.origen}`} className="border-t">
                      <td className="px-2 py-1">
                        <Link
                          to="/servicios/$servicioId"
                          params={{ servicioId: String(servicio.servicioId) }}
                          className="cifras break-all underline-offset-2 hover:underline"
                        >
                          {servicio.codigoActa}
                        </Link>
                      </td>
                      <td className="px-2 py-1">
                        <span className="block">{servicio.razonSocial}</span>
                        <span className="cifras block text-xs text-muted-foreground">
                          {servicio.instalacion}
                        </span>
                      </td>
                      <td className="px-2 py-1">{servicio.base}</td>
                      <td className="cifras px-2 py-1">
                        {/* REQ-057: los días del servicio dentro del rango. */}
                        {servicio.dias?.length
                          ? servicio.dias.map((dia) => formatearFecha(dia)).join(', ')
                          : formatearFecha(servicio.fechaProgramada)}
                      </td>
                      <td className="px-2 py-1 whitespace-nowrap">
                        {/* REQ-063: lo que la ficha aún no refleja sale del kit de materiales. */}
                        {servicio.origen === 'KIT' ? (
                          'Kit de materiales'
                        ) : (
                          <span className="cifras">Ficha v{servicio.versionNumero}</span>
                        )}
                      </td>
                      <td className="cifras px-2 py-1 text-right">
                        {formatearCantidad(servicio.cantidad)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </TableCell>
      </TableRow>
    </>
  );
}

/**
 * Requerimiento de materiales (REQ-030): suma los suministros de la prevalorización cerrada
 * de los servicios programados en el rango, por material, para preparar el pedido a almacén.
 */
export function PaginaRequerimientoMateriales() {
  const bases = useBases();
  const basesLista = useMemo(() => bases.data ?? [], [bases.data]);
  const semana = useMemo(() => semanaDe(hoyISO()), []);
  const [base, setBase] = useState<string>(TODAS);
  const [desde, setDesde] = useState(semana.desde);
  const [hasta, setHasta] = useState(semana.hasta);
  const [abiertos, setAbiertos] = useState<ReadonlySet<string>>(() => new Set());
  const [descargando, setDescargando] = useState<'excel' | 'pdf' | null>(null);
  const tituloTabla = useId();

  const rangoInvalido = desde !== '' && hasta !== '' && desde > hasta;
  const filtro: FiltroRequerimiento = {
    baseId: base === TODAS ? null : Number(base),
    desde,
    hasta,
  };
  const consulta = useRequerimientoMateriales(filtro);
  const datos = consulta.data;
  const items = datos?.items ?? [];
  const aSolicitar = items.filter((i) => i.solicitar).length;

  function alternar(clave: string) {
    setAbiertos((previos) => {
      const siguientes = new Set(previos);
      if (siguientes.has(clave)) siguientes.delete(clave);
      else siguientes.add(clave);
      return siguientes;
    });
  }

  async function descargar(formato: 'excel' | 'pdf') {
    setDescargando(formato);
    try {
      await descargarRequerimiento(filtro, formato);
    } catch (error) {
      toast.error(mensajeDeError(error));
    } finally {
      setDescargando(null);
    }
  }

  const sinBases = !bases.isLoading && basesLista.length === 0;
  const puedeDescargar = !rangoInvalido && desde !== '' && hasta !== '' && !descargando;

  return (
    <>
      <PageHeader
        titulo="Requerimiento de materiales"
        descripcion="Suministros de la prevalorización cerrada y kit de materiales de los servicios programados en el rango que aún no se ejecutan, agrupados por material y comparados con el stock de cada base."
        acciones={
          <>
            <Button
              variant="outline"
              size="sm"
              disabled={!puedeDescargar}
              onClick={() => void descargar('pdf')}
            >
              {descargando === 'pdf' ? (
                <LoaderCircleIcon aria-hidden="true" className="animate-spin" />
              ) : (
                <FileTextIcon aria-hidden="true" />
              )}
              Descargar PDF
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={!puedeDescargar}
              onClick={() => void descargar('excel')}
            >
              {descargando === 'excel' ? (
                <LoaderCircleIcon aria-hidden="true" className="animate-spin" />
              ) : (
                <FileSpreadsheetIcon aria-hidden="true" />
              )}
              Descargar Excel
            </Button>
          </>
        }
      />

      <search className="mb-4">
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(evento) => evento.preventDefault()}
          aria-label="Filtros del requerimiento"
        >
          <div className="grid gap-1.5">
            <Label htmlFor="requerimiento-base">Base</Label>
            <Select value={base} onValueChange={setBase} disabled={sinBases}>
              <SelectTrigger id="requerimiento-base" size="sm" className="w-48">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={TODAS}>Todas mis bases</SelectItem>
                {basesLista.map((opcion) => (
                  <SelectItem key={opcion.id} value={String(opcion.id)}>
                    {opcion.nombre}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="requerimiento-desde">Desde</Label>
            <Input
              id="requerimiento-desde"
              type="date"
              value={desde}
              max={hasta || undefined}
              onChange={(evento) => setDesde(evento.target.value)}
              aria-invalid={rangoInvalido || undefined}
              aria-describedby={rangoInvalido ? 'requerimiento-rango' : undefined}
              className="h-8 w-40"
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="requerimiento-hasta">Hasta</Label>
            <Input
              id="requerimiento-hasta"
              type="date"
              value={hasta}
              min={desde || undefined}
              onChange={(evento) => setHasta(evento.target.value)}
              aria-invalid={rangoInvalido || undefined}
              aria-describedby={rangoInvalido ? 'requerimiento-rango' : undefined}
              className="h-8 w-40"
            />
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              setDesde(semana.desde);
              setHasta(semana.hasta);
            }}
          >
            Esta semana
          </Button>
        </form>
        {rangoInvalido ? (
          <p id="requerimiento-rango" role="alert" className="mt-2 text-sm text-error">
            «Desde» no puede ser posterior a «Hasta».
          </p>
        ) : null}
      </search>

      {consulta.isError ? (
        <div role="alert" className="rounded-md bg-error-fondo px-4 py-3 text-sm text-error">
          {mensajeDeError(consulta.error)}
        </div>
      ) : sinBases ? (
        <div className="rounded-lg border px-4 py-10 text-center text-sm text-muted-foreground">
          Tu usuario no tiene bases asignadas.
        </div>
      ) : rangoInvalido ? null : !datos ? (
        <Skeleton className="h-64 w-full" aria-busy="true" />
      ) : (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-muted-foreground" aria-live="polite">
            {contar(datos.totalServicios, 'servicio programado', 'servicios programados')} del{' '}
            <span className="cifras">{formatearFecha(datos.desde)}</span> al{' '}
            <span className="cifras">{formatearFecha(datos.hasta)}</span> ·{' '}
            {contar(items.length, 'material', 'materiales')}
            {aSolicitar > 0 ? (
              <>
                {' · '}
                <span className="font-medium text-foreground">
                  {contar(aSolicitar, 'por solicitar', 'por solicitar')}
                </span>{' '}
                (faltante valorizado{' '}
                <span className="cifras">USD {formatearDinero(datos.valorFaltanteUsd)}</span>
                {datos.materialesSinPrecio > 0
                  ? `; ${contar(datos.materialesSinPrecio, 'material sin precio', 'materiales sin precio')}`
                  : ''}
                )
              </>
            ) : null}
          </p>

          {datos.serviciosSinValorizacion > 0 ? (
            <div
              role="status"
              className="flex items-start gap-2 rounded-md bg-advertencia-fondo px-3 py-2 text-sm text-advertencia"
            >
              <TriangleAlertIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
              <p>
                <span className="font-medium">
                  {contar(
                    datos.serviciosSinValorizacion,
                    'servicio sin valorización',
                    'servicios sin valorización',
                  )}
                </span>
                <span className="text-foreground/80">
                  : no tienen la prevalorización cerrada; de ellos solo se suma el kit de materiales
                  de su actividad. Ciérrala para incluir sus demás suministros.
                </span>
              </p>
            </div>
          ) : null}

          {items.length === 0 ? (
            <div className="flex flex-col items-center gap-1 rounded-lg border border-dashed px-4 py-10 text-center text-sm text-muted-foreground">
              <PackageIcon aria-hidden="true" className="size-5" />
              No hay materiales de suministro para los servicios programados en el rango.
            </div>
          ) : (
            <div
              role="region"
              aria-labelledby={tituloTabla}
              tabIndex={0}
              className={cn('rounded-lg border', consulta.isFetching && 'opacity-70')}
            >
              <Table>
                <caption id={tituloTabla} className="sr-only">
                  Materiales requeridos, agrupados por material
                </caption>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-10">
                      <span className="sr-only">Detalle</span>
                    </TableHead>
                    <TableHead>Código</TableHead>
                    <TableHead>Material</TableHead>
                    <TableHead>Unidad</TableHead>
                    <TableHead className="text-right">Cantidad total</TableHead>
                    <TableHead className="text-right">Stock base</TableHead>
                    <TableHead className="text-right">Faltante</TableHead>
                    <TableHead className="text-right">Valor faltante (USD)</TableHead>
                    <TableHead>Solicitar</TableHead>
                    <TableHead className="text-right">Servicios</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {items.map((item) => {
                    const clave = claveItem(item);
                    return (
                      <FilaMaterial
                        key={clave}
                        item={item}
                        abierta={abiertos.has(clave)}
                        onAlternar={() => alternar(clave)}
                      />
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </div>
      )}
    </>
  );
}
