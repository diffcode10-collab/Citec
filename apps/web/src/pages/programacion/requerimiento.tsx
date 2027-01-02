import { NOMBRE_TIPO_CONTRATACION } from '@citec/shared';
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
import { OpcionesBase } from '@/components/selector-base';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectTrigger, SelectValue } from '@/components/ui/select';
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
import { useBasesVisibles } from '@/lib/bases';
import {
  descargarRequerimiento,
  formatearCantidad,
  useRequerimientoMateriales,
  type ActividadRequerida,
  type FiltroRequerimiento,
  type ItemRequerimiento,
} from '@/lib/ejecucion';
import { formatearDinero, formatearFecha, hoyISO } from '@/lib/formato';
import { cn } from '@/lib/utils';

/** Valor del selector para sumar todas las bases que el usuario puede ver. */
const TODAS = 'todas';

/** Del lunes de la semana de `dia` (`AAAA-MM-DD`) al domingo, `semanas` completas. */
function semanasDesde(dia: string, semanas: number): { desde: string; hasta: string } {
  const fecha = new Date(`${dia}T00:00:00.000Z`);
  const desdeLunes = (fecha.getUTCDay() + 6) % 7;
  const lunes = new Date(fecha.getTime() - desdeLunes * 86_400_000);
  const domingo = new Date(lunes.getTime() + (semanas * 7 - 1) * 86_400_000);
  return { desde: lunes.toISOString().slice(0, 10), hasta: domingo.toISOString().slice(0, 10) };
}

/** Días del servicio en el rango; los que aún no se programan lo dicen (REQ-141). */
function textoDias(servicio: { dias?: string[]; fechaProgramada: string | null }): string {
  if (servicio.dias?.length) return servicio.dias.map((dia) => formatearFecha(dia)).join(', ');
  return servicio.fechaProgramada ? formatearFecha(servicio.fechaProgramada) : 'Sin fecha';
}

function textoFicha(servicio: { versionNumero: number | null; borrador?: boolean }): string {
  return `Ficha v${servicio.versionNumero}${servicio.borrador ? ' (borrador)' : ''}`;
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
                  <thead className="cabecera-clara">
                    <tr className="text-xs">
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
                <thead className="cabecera-clara">
                  <tr className="text-xs">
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
                        {textoDias(servicio)}
                      </td>
                      <td className="px-2 py-1 whitespace-nowrap">
                        {/* REQ-063: lo que la ficha aún no refleja sale del kit de materiales. */}
                        {servicio.origen === 'KIT' ? (
                          'Kit de materiales'
                        ) : (
                          <span className="cifras">{textoFicha(servicio)}</span>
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

/** Lo escrito como actividad o facilidad en las fichas, con los servicios que lo piden (REQ-141). */
function TablaActividades({ actividades }: { actividades: ActividadRequerida[] }) {
  const titulo = useId();
  return (
    <section aria-labelledby={titulo} className="mt-3 flex flex-col gap-2">
      <div>
        <h2 id={titulo} className="text-base font-semibold">
          Actividades y facilidades por atender
        </h2>
        <p className="max-w-[80ch] text-sm text-muted-foreground">
          Lo que cada ficha pide en B.2 y B.3. No tiene stock con qué compararse: para controlar un
          material, regístralo en «A. Suministros».
        </p>
      </div>
      <div className="overflow-x-auto sombra-tarjeta rounded-lg border bg-card">
        <Table>
          <caption className="sr-only">Actividades y facilidades por atender</caption>
          <TableHeader>
            <TableRow>
              <TableHead>Actividad o facilidad</TableHead>
              <TableHead>Unidad</TableHead>
              <TableHead className="text-right">Cantidad</TableHead>
              <TableHead>Servicios</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {actividades.map((actividad) => (
              <TableRow
                key={[
                  actividad.bloque,
                  actividad.descripcion,
                  actividad.unidad,
                  actividad.tipoContratacion,
                ].join('|')}
                className="align-top"
              >
                <TableCell className="min-w-64 whitespace-normal">
                  {actividad.descripcion}
                  <span className="block text-xs text-muted-foreground">
                    {actividad.bloque}
                    {actividad.tipoContratacion
                      ? ` · ${NOMBRE_TIPO_CONTRATACION[actividad.tipoContratacion]}`
                      : ''}
                  </span>
                </TableCell>
                <TableCell>{actividad.unidad ?? '—'}</TableCell>
                <TableCell className="cifras text-right font-medium">
                  {formatearCantidad(actividad.cantidadTotal)}
                </TableCell>
                <TableCell className="min-w-72 whitespace-normal">
                  <ul className="flex flex-col gap-1.5">
                    {actividad.servicios.map((servicio) => (
                      <li key={servicio.servicioId}>
                        <Link
                          to="/servicios/$servicioId"
                          params={{ servicioId: String(servicio.servicioId) }}
                          className="cifras break-all underline-offset-2 hover:underline"
                        >
                          {servicio.codigoActa}
                        </Link>
                        {servicio.gruaContratada == null ? null : (
                          <Badge
                            variant={servicio.gruaContratada ? 'secondary' : 'destructive'}
                            className="ml-1.5"
                          >
                            {servicio.gruaContratada ? 'Grúa contratada' : 'Grúa por contratar'}
                          </Badge>
                        )}
                        {servicio.detalle ? (
                          <span className="block text-sm">{servicio.detalle}</span>
                        ) : null}
                        <span className="block text-xs text-muted-foreground">
                          {servicio.razonSocial} · {servicio.base} · {textoDias(servicio)} ·{' '}
                          {textoFicha(servicio)}
                          {actividad.servicios.length > 1
                            ? ` · ${formatearCantidad(servicio.cantidad)} ${actividad.unidad ?? ''}`
                            : ''}
                        </span>
                      </li>
                    ))}
                  </ul>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </section>
  );
}

/**
 * Requerimiento (REQ-030, REQ-141): todo lo que piden las fichas de los servicios por ejecutar del
 * rango y de los que aún no tienen fecha. Los materiales, comparados con el stock; las actividades
 * y facilidades, en su propia lista.
 */
export function PaginaRequerimientoMateriales() {
  const bases = useBasesVisibles();
  const basesLista = bases.lista;
  const { semana, mes } = useMemo(() => {
    const hoy = hoyISO();
    return { semana: semanasDesde(hoy, 1), mes: semanasDesde(hoy, 4) };
  }, []);
  const [base, setBase] = useState<string>(TODAS);
  const [desde, setDesde] = useState(mes.desde);
  const [hasta, setHasta] = useState(mes.hasta);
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
  const actividades = datos?.actividades ?? [];
  const fuera = datos?.fueraDeRango ?? null;

  function elegirRango(rango: { desde: string; hasta: string }) {
    setDesde(rango.desde);
    setHasta(rango.hasta);
  }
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
        descripcion="Todo lo que piden las fichas de los servicios por ejecutar: los programados en el rango y los que aún no tienen fecha. Los materiales se comparan con el stock de cada base."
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
          className="panel-filtros"
          onSubmit={(evento) => evento.preventDefault()}
          aria-label="Filtros del requerimiento"
        >
          <div className="grid gap-1.5">
            <Label htmlFor="requerimiento-base">Base</Label>
            <Select value={base} onValueChange={setBase} disabled={sinBases}>
              <SelectTrigger id="requerimiento-base" className="w-48">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <OpcionesBase bases={basesLista} todas={TODAS} />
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
          <Button type="button" variant="outline" size="sm" onClick={() => elegirRango(semana)}>
            Esta semana
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={() => elegirRango(mes)}>
            Próximas 4 semanas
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
        <div className="sombra-tarjeta rounded-lg border bg-card px-4 py-10 text-center text-sm text-muted-foreground">
          Tu usuario no tiene bases asignadas.
        </div>
      ) : rangoInvalido ? null : !datos ? (
        <Skeleton className="h-64 w-full" aria-busy="true" />
      ) : (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-muted-foreground" aria-live="polite">
            {contar(
              datos.totalServicios - datos.serviciosSinProgramar,
              'servicio programado',
              'servicios programados',
            )}{' '}
            del <span className="cifras">{formatearFecha(datos.desde)}</span> al{' '}
            <span className="cifras">{formatearFecha(datos.hasta)}</span>
            {datos.serviciosSinProgramar > 0
              ? ` y ${contar(datos.serviciosSinProgramar, 'sin fecha', 'sin fecha')}`
              : ''}{' '}
            · {contar(items.length, 'material', 'materiales')}
            {actividades.length > 0
              ? ` · ${contar(actividades.length, 'actividad', 'actividades')}`
              : ''}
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

          {fuera ? (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md border bg-card px-3 py-2 text-sm">
              <p>
                {fuera.cantidad === 1
                  ? 'Hay 1 servicio con prevalorización programado'
                  : `Hay ${fuera.cantidad} servicios con prevalorización programados`}{' '}
                fuera de este rango (del{' '}
                <span className="cifras">{formatearFecha(fuera.desde)}</span> al{' '}
                <span className="cifras">{formatearFecha(fuera.hasta)}</span>).
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  elegirRango({
                    desde: fuera.desde < desde ? fuera.desde : desde,
                    hasta: fuera.hasta > hasta ? fuera.hasta : hasta,
                  })
                }
              >
                Incluirlos
              </Button>
            </div>
          ) : null}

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
                    'servicio sin prevalorización',
                    'servicios sin prevalorización',
                  )}
                </span>
                <span className="text-foreground/80">
                  : de ellos solo se suma el kit de materiales de su actividad. Crea la
                  prevalorización para incluir lo demás.
                </span>
              </p>
            </div>
          ) : null}

          {items.length === 0 ? (
            <div className="flex flex-col items-center gap-1 rounded-lg border bg-card border-dashed px-4 py-10 text-center text-sm text-muted-foreground">
              <PackageIcon aria-hidden="true" className="size-5" />
              Ningún servicio por ejecutar pide materiales en este rango.
            </div>
          ) : (
            <div
              role="region"
              aria-labelledby={tituloTabla}
              tabIndex={0}
              className={cn(
                'sombra-tarjeta rounded-lg border bg-card',
                consulta.isFetching && 'opacity-70',
              )}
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

          {actividades.length > 0 ? <TablaActividades actividades={actividades} /> : null}
        </div>
      )}
    </>
  );
}
