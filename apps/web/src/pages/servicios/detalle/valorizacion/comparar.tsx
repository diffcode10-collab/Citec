import { useId, useState, type ReactNode } from 'react';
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
import { formatearCantidad, formatearDinero, formatearMonto } from '@/lib/formato';
import {
  conSigno,
  ETIQUETA_CAMPO,
  ETIQUETA_ESTADO_VERSION,
  etiquetaSeccion,
  useComparacion,
  type CampoComparado,
  type Comparacion,
  type LineaComparada,
  type ResumenVersion,
} from '@/lib/valorizacion';
import { OrigenBadge } from './piezas';

/** Comparación de dos versiones: líneas agregadas, quitadas y cambiadas, y la diferencia de totales. */

const ETIQUETA_TOTAL: Record<keyof Comparacion['totales'], string> = {
  ingresoUsd: 'Ingreso',
  costoUsd: 'Costo',
  margenUsd: 'Margen',
  igvUsd: 'IGV',
  totalUsd: 'Total con IGV',
};

function valorCampo(linea: LineaComparada, campo: CampoComparado): string {
  const valor = linea[campo];
  if (typeof valor === 'boolean') return valor ? 'Sí' : 'No';
  if (valor === null) return campo === 'realizada' ? 'Sí' : '—';
  if (campo === 'costoUnitario') return formatearDinero(valor, linea.monedaCosto ?? linea.moneda);
  if (campo === 'precioUnitario') return formatearDinero(valor, linea.moneda);
  if (campo === 'cantidad') return formatearCantidad(valor);
  return String(valor);
}

function SelectorVersion({
  etiqueta,
  valor,
  onCambiar,
  versiones,
}: {
  etiqueta: string;
  valor: number | null;
  onCambiar: (id: number) => void;
  versiones: ResumenVersion[];
}) {
  const id = useId();
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className="text-xs font-medium text-muted-foreground">
        {etiqueta}
      </label>
      <Select
        value={valor === null ? '' : String(valor)}
        onValueChange={(v) => onCambiar(Number(v))}
      >
        <SelectTrigger id={id} className="w-full sm:w-56">
          <SelectValue placeholder="Elige la versión" />
        </SelectTrigger>
        <SelectContent>
          {versiones.map((version) => (
            <SelectItem key={version.id} value={String(version.id)}>
              v{version.numero} · {ETIQUETA_ESTADO_VERSION[version.estado]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

function TablaLineas({
  titulo,
  vacio,
  cabeceras,
  children,
  cantidad,
}: {
  titulo: string;
  vacio: string;
  cabeceras: string[];
  children: ReactNode;
  cantidad: number;
}) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <h4 id={id} className="text-sm font-semibold">
        {titulo} <span className="cifras font-normal text-muted-foreground">({cantidad})</span>
      </h4>
      {cantidad === 0 ? (
        <p className="text-sm text-muted-foreground">{vacio}</p>
      ) : (
        <div
          role="region"
          aria-label={titulo}
          tabIndex={0}
          className="overflow-x-auto rounded-md border bg-card outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          <Table>
            <caption className="sr-only">{titulo}</caption>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                {cabeceras.map((cabecera, i) => (
                  <TableHead
                    key={cabecera}
                    className={`px-3 ${i >= cabeceras.length - 1 ? 'text-right' : ''}`}
                  >
                    {cabecera}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>{children}</TableBody>
          </Table>
        </div>
      )}
    </section>
  );
}

function FilasSimples({ lineas }: { lineas: LineaComparada[] }) {
  return lineas.map((linea) => (
    <TableRow key={linea.id}>
      <TableCell className="px-3 text-muted-foreground">{etiquetaSeccion(linea.seccion)}</TableCell>
      <TableCell className="px-3">
        {linea.descripcion}
        <OrigenBadge origen={linea.origen} dia={linea.gastoDia?.dia.numero} />
      </TableCell>
      <TableCell className="cifras px-3 text-right">
        {formatearCantidad(linea.cantidad)} {linea.unidad ?? ''}
      </TableCell>
      <TableCell className="cifras px-3 text-right">
        {formatearDinero(linea.ingresoUsd, 'USD')}
      </TableCell>
    </TableRow>
  ));
}

function Resultado({ comparacion }: { comparacion: Comparacion }) {
  const { agregadas, quitadas, cambiadas } = comparacion.lineas;
  const sinCambios = agregadas.length + quitadas.length + cambiadas.length === 0;
  return (
    <div className="flex flex-col gap-5">
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {(Object.keys(ETIQUETA_TOTAL) as (keyof Comparacion['totales'])[]).map((campo) => {
          const total = comparacion.totales[campo];
          return (
            <div key={campo} className="rounded-md border bg-card px-3 py-2">
              <dt className="text-xs text-muted-foreground">{ETIQUETA_TOTAL[campo]}</dt>
              <dd className="cifras text-sm font-semibold">USD {conSigno(total.diferencia)}</dd>
              <dd className="cifras text-xs text-muted-foreground">
                {formatearMonto(total.desde)} → {formatearMonto(total.hasta)}
              </dd>
            </div>
          );
        })}
      </dl>

      {sinCambios ? (
        <p className="text-sm text-muted-foreground">Las dos versiones tienen las mismas líneas.</p>
      ) : (
        <>
          <TablaLineas
            titulo="Líneas agregadas"
            vacio="No se agregaron líneas."
            cantidad={agregadas.length}
            cabeceras={['Sección', 'Descripción', 'Cantidad', 'Ingreso']}
          >
            <FilasSimples lineas={agregadas} />
          </TablaLineas>
          <TablaLineas
            titulo="Líneas quitadas"
            vacio="No se quitaron líneas."
            cantidad={quitadas.length}
            cabeceras={['Sección', 'Descripción', 'Cantidad', 'Ingreso']}
          >
            <FilasSimples lineas={quitadas} />
          </TablaLineas>
          <TablaLineas
            titulo="Líneas cambiadas"
            vacio="Ninguna línea cambió."
            cantidad={cambiadas.length}
            cabeceras={['Sección', 'Descripción', 'Cambios', 'Δ ingreso']}
          >
            {cambiadas.map((cambio, i) => (
              <TableRow key={`${cambio.despues.id}-${i}`}>
                <TableCell className="px-3 align-top text-muted-foreground">
                  {etiquetaSeccion(cambio.seccion)}
                </TableCell>
                <TableCell className="px-3 align-top">{cambio.descripcion}</TableCell>
                <TableCell className="px-3 align-top">
                  <ul className="flex flex-col gap-0.5">
                    {cambio.cambios.map((campo) => (
                      <li key={campo} className="text-sm">
                        <span className="text-muted-foreground">{ETIQUETA_CAMPO[campo]}: </span>
                        <span className="cifras">{valorCampo(cambio.antes, campo)}</span>
                        <span aria-label="pasa a"> → </span>
                        <span className="cifras">{valorCampo(cambio.despues, campo)}</span>
                      </li>
                    ))}
                  </ul>
                </TableCell>
                <TableCell className="cifras px-3 text-right align-top">
                  USD {conSigno(cambio.diferenciaIngresoUsd)}
                </TableCell>
              </TableRow>
            ))}
          </TablaLineas>
        </>
      )}
    </div>
  );
}

export function CompararVersiones({
  servicioId,
  versiones,
}: {
  servicioId: number;
  versiones: ResumenVersion[];
}) {
  const ultima = versiones.at(-1)?.id ?? null;
  const penultima = versiones.at(-2)?.id ?? null;
  const [desde, setDesde] = useState<number | null>(penultima);
  const [hasta, setHasta] = useState<number | null>(ultima);
  const consulta = useComparacion(servicioId, desde, hasta);
  const titulo = useId();

  return (
    <section
      aria-labelledby={titulo}
      className="flex flex-col gap-4 rounded-lg border bg-card p-4 text-card-foreground md:p-5"
    >
      <div>
        <h3 id={titulo} className="text-sm font-semibold">
          Comparar versiones
        </h3>
        <p className="text-xs text-muted-foreground">
          Elige dos versiones para ver qué líneas se agregaron, quitaron o cambiaron.
        </p>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <SelectorVersion
          etiqueta="Desde"
          valor={desde}
          onCambiar={setDesde}
          versiones={versiones}
        />
        <SelectorVersion
          etiqueta="Hasta"
          valor={hasta}
          onCambiar={setHasta}
          versiones={versiones}
        />
      </div>

      {desde !== null && desde === hasta ? (
        <p className="text-sm text-muted-foreground">Elige dos versiones distintas.</p>
      ) : consulta.isLoading ? (
        <div aria-busy="true" className="flex flex-col gap-2">
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
      ) : consulta.isError ? (
        <div role="alert" className="rounded-md bg-error-fondo px-4 py-3 text-sm text-error">
          {mensajeDeError(consulta.error)}
        </div>
      ) : consulta.data ? (
        <Resultado comparacion={consulta.data} />
      ) : null}
    </section>
  );
}
