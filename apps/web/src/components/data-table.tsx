import {
  columnFilteringFeature,
  createColumnHelper,
  createFilteredRowModel,
  createPaginatedRowModel,
  createSortedRowModel,
  filterFn_includesString,
  globalFilteringFeature,
  rowPaginationFeature,
  rowSortingFeature,
  sortFn_alphanumeric,
  sortFn_datetime,
  sortFn_text,
  tableFeatures,
  useTable,
  type ColumnDef,
  type RowData,
} from '@tanstack/react-table';
import { ArrowDownIcon, ArrowUpDownIcon, ArrowUpIcon, SearchIcon } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { cn } from '@/lib/utils';

/** Funciones de TanStack Table v9 que usa la app: orden, búsqueda global y paginación en el cliente. */
export const caracteristicasTabla = tableFeatures({
  columnFilteringFeature,
  globalFilteringFeature,
  rowSortingFeature,
  rowPaginationFeature,
  filteredRowModel: createFilteredRowModel(),
  sortedRowModel: createSortedRowModel(),
  paginatedRowModel: createPaginatedRowModel(),
  filterFns: { includesString: filterFn_includesString },
  sortFns: { alphanumeric: sortFn_alphanumeric, text: sortFn_text, datetime: sortFn_datetime },
});

declare module '@tanstack/react-table' {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  interface ColumnMeta<TFeatures, TData, TValue> {
    /** Los montos y las cantidades van a la derecha. */
    alineacion?: 'derecha' | 'centro';
    /** Clases extra para las celdas de la columna (por ejemplo, un ancho). */
    className?: string;
  }
}

export type ColumnaTabla<TFila extends RowData> = ColumnDef<
  typeof caracteristicasTabla,
  TFila,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- el valor depende de cada columna
  any
>;

/**
 * Ayudante tipado para definir columnas. Defínelas fuera del componente (o con `useMemo`):
 * un arreglo nuevo en cada render recalcula toda la tabla.
 */
export function crearColumnas<TFila extends RowData>() {
  return createColumnHelper<typeof caracteristicasTabla, TFila>();
}

interface EstadoVacio {
  titulo: string;
  descripcion?: ReactNode;
  /** Por ejemplo, el botón «Nueva instalación». */
  accion?: ReactNode;
}

interface DataTableProps<TFila extends RowData> {
  /** Nombre accesible de la tabla, por ejemplo «Instalaciones». */
  titulo: string;
  columnas: ColumnaTabla<TFila>[];
  datos: TFila[];
  cargando?: boolean;
  /** Muestra el buscador. Busca en todas las columnas de texto y número. */
  buscable?: boolean;
  textoBusqueda?: string;
  /** Filtros o acciones que van junto al buscador. */
  barra?: ReactNode;
  vacio?: EstadoVacio;
  filasPorPagina?: number;
  obtenerIdFila?: (fila: TFila) => string;
  className?: string;
}

const ALINEACION = { derecha: 'text-right', centro: 'text-center' } as const;
const FILAS_ESQUELETO = 6;
const formatoNumero = new Intl.NumberFormat('es-PE');

export function DataTable<TFila extends RowData>({
  titulo,
  columnas,
  datos,
  cargando = false,
  buscable = true,
  textoBusqueda = 'Buscar',
  barra,
  vacio = { titulo: 'Todavía no hay registros' },
  filasPorPagina = 20,
  obtenerIdFila,
  className,
}: DataTableProps<TFila>) {
  const idBusqueda = useId();
  const [busqueda, setBusqueda] = useState('');

  const tabla = useTable({
    features: caracteristicasTabla,
    columns: columnas,
    data: datos,
    getRowId: obtenerIdFila,
    globalFilterFn: 'includesString',
    state: { globalFilter: busqueda },
    onGlobalFilterChange: setBusqueda,
    initialState: { pagination: { pageIndex: 0, pageSize: filasPorPagina } },
  });

  const filas = tabla.getRowModel().rows;
  const totalFiltrado = tabla.getPrePaginatedRowModel().rows.length;
  const { pageIndex, pageSize } = tabla.state.pagination;
  const paginas = Math.max(tabla.getPageCount(), 1);
  const desde = totalFiltrado === 0 ? 0 : pageIndex * pageSize + 1;
  const hasta = Math.min((pageIndex + 1) * pageSize, totalFiltrado);
  const sinDatos = !cargando && datos.length === 0;
  const sinResultados = !cargando && datos.length > 0 && totalFiltrado === 0;
  const cantidadColumnas = tabla.getAllLeafColumns().length;

  const resumen = cargando
    ? 'Cargando…'
    : totalFiltrado === 0
      ? 'Sin registros'
      : `${formatoNumero.format(desde)}–${formatoNumero.format(hasta)} de ${formatoNumero.format(totalFiltrado)}`;

  return (
    <div className={cn('flex flex-col gap-3', className)}>
      {buscable || barra ? (
        <div className="flex flex-wrap items-center gap-2">
          {buscable ? (
            <div className="relative w-full sm:w-72">
              <label htmlFor={idBusqueda} className="sr-only">
                {textoBusqueda} en {titulo}
              </label>
              <SearchIcon
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                id={idBusqueda}
                type="search"
                value={busqueda}
                onChange={(evento) => setBusqueda(evento.target.value)}
                placeholder={textoBusqueda}
                autoComplete="off"
                enterKeyHint="search"
                className="pl-8"
              />
            </div>
          ) : null}
          {barra}
        </div>
      ) : null}

      <div
        role="region"
        aria-label={titulo}
        tabIndex={0}
        className="rounded-md border outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
      >
        <Table aria-busy={cargando}>
          <caption className="sr-only">{titulo}</caption>
          <TableHeader className="bg-primary-50">
            {tabla.getHeaderGroups().map((grupo) => (
              <TableRow key={grupo.id} className="hover:bg-transparent">
                {grupo.headers.map((encabezado) => {
                  const columna = encabezado.column;
                  const orden = columna.getIsSorted();
                  const meta = columna.columnDef.meta;
                  const alineacion = meta?.alineacion ? ALINEACION[meta.alineacion] : undefined;
                  const contenido = encabezado.isPlaceholder ? null : (
                    <tabla.FlexRender header={encabezado} />
                  );
                  return (
                    <TableHead
                      key={encabezado.id}
                      scope="col"
                      aria-sort={
                        orden === 'asc' ? 'ascending' : orden === 'desc' ? 'descending' : undefined
                      }
                      className={cn('h-9 px-3 text-xs font-semibold', alineacion, meta?.className)}
                    >
                      {columna.getCanSort() && !encabezado.isPlaceholder ? (
                        <button
                          type="button"
                          onClick={columna.getToggleSortingHandler()}
                          className={cn(
                            '-mx-1.5 inline-flex min-h-6 items-center gap-1 rounded-sm px-1.5 outline-none hover:text-primary focus-visible:ring-[3px] focus-visible:ring-ring/50',
                            meta?.alineacion === 'derecha' && 'flex-row-reverse',
                          )}
                        >
                          {contenido}
                          {orden === 'asc' ? (
                            <ArrowUpIcon aria-hidden="true" className="size-3.5" />
                          ) : orden === 'desc' ? (
                            <ArrowDownIcon aria-hidden="true" className="size-3.5" />
                          ) : (
                            <ArrowUpDownIcon
                              aria-hidden="true"
                              className="size-3.5 text-muted-foreground"
                            />
                          )}
                        </button>
                      ) : (
                        contenido
                      )}
                    </TableHead>
                  );
                })}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {cargando ? (
              Array.from({ length: FILAS_ESQUELETO }, (_, fila) => (
                <TableRow key={fila} className="hover:bg-transparent">
                  {Array.from({ length: cantidadColumnas }, (_, celda) => (
                    <TableCell key={celda} className="px-3">
                      <Skeleton className="h-4 w-full max-w-40" />
                    </TableCell>
                  ))}
                </TableRow>
              ))
            ) : sinDatos || sinResultados ? (
              <TableRow className="hover:bg-transparent">
                <TableCell
                  colSpan={cantidadColumnas}
                  className="px-3 py-10 text-center whitespace-normal"
                >
                  <p className="font-medium text-foreground">
                    {sinResultados ? 'Ningún registro coincide con la búsqueda' : vacio.titulo}
                  </p>
                  {sinResultados ? (
                    <div className="mt-3">
                      <Button variant="outline" size="sm" onClick={() => setBusqueda('')}>
                        Limpiar búsqueda
                      </Button>
                    </div>
                  ) : (
                    <>
                      {vacio.descripcion ? (
                        <p className="mx-auto mt-1 max-w-[60ch] text-muted-foreground">
                          {vacio.descripcion}
                        </p>
                      ) : null}
                      {vacio.accion ? <div className="mt-3">{vacio.accion}</div> : null}
                    </>
                  )}
                </TableCell>
              </TableRow>
            ) : (
              filas.map((fila) => (
                <TableRow key={fila.id} className="hover:bg-accent/60">
                  {fila.getAllCells().map((celda) => {
                    const meta = celda.column.columnDef.meta;
                    return (
                      <TableCell
                        key={celda.id}
                        className={cn(
                          'px-3',
                          meta?.alineacion ? ALINEACION[meta.alineacion] : undefined,
                          meta?.className,
                        )}
                      >
                        <tabla.FlexRender cell={celda} />
                      </TableCell>
                    );
                  })}
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p role="status" className="cifras text-sm text-muted-foreground">
          {resumen}
        </p>
        {paginas > 1 ? (
          <nav aria-label={`Paginación de ${titulo}`} className="flex items-center gap-2">
            <span className="cifras text-sm text-muted-foreground">
              Página {pageIndex + 1} de {paginas}
            </span>
            <Button
              variant="outline"
              size="sm"
              disabled={!tabla.getCanPreviousPage()}
              onClick={() => tabla.previousPage()}
            >
              Anterior
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={!tabla.getCanNextPage()}
              onClick={() => tabla.nextPage()}
            >
              Siguiente
            </Button>
          </nav>
        ) : null}
      </div>
    </div>
  );
}
