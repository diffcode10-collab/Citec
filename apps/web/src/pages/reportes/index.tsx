import { CircleAlertIcon, FileSpreadsheetIcon, LoaderCircleIcon } from 'lucide-react';
import { useId, useState } from 'react';
import { PageHeader } from '@/components/page-header';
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
import { useDescarga, useReportes } from '@/lib/control';
import { useBases } from '@/lib/datos';
import { hoyISO } from '@/lib/formato';

const TODAS = '__todas__';

/** Primer y último día del mes de la fecha `AAAA-MM-DD`. */
function mesDe(iso: string): { desde: string; hasta: string } {
  const [anio, mes] = iso.split('-').map(Number) as [number, number];
  const ultimo = new Date(Date.UTC(anio, mes, 0)).getUTCDate();
  const prefijo = iso.slice(0, 8);
  return { desde: `${prefijo}01`, hasta: `${prefijo}${String(ultimo).padStart(2, '0')}` };
}

export function PaginaReportes() {
  const reportes = useReportes();
  const bases = useBases();
  const basesLista = bases.data ?? [];

  const [mes] = useState(() => mesDe(hoyISO()));
  const [baseId, setBaseId] = useState<string>(TODAS);
  const [desde, setDesde] = useState(mes.desde);
  const [hasta, setHasta] = useState(mes.hasta);
  const { descargar, enCurso, error } = useDescarga();

  const errorRangoId = useId();
  const rangoInvalido = desde !== '' && hasta !== '' && desde > hasta;
  const filtros = {
    baseId: baseId === TODAS ? undefined : Number(baseId),
    desde: desde || undefined,
    hasta: hasta || undefined,
  };
  const codigoBase =
    baseId === TODAS ? 'todas' : (basesLista.find((b) => String(b.id) === baseId)?.codigo ?? '');

  const lista = reportes.data ?? [];
  const esMesActual = desde === mes.desde && hasta === mes.hasta;

  return (
    <>
      <PageHeader
        titulo="Reportes"
        descripcion="Descarga en Excel la información de control. Los filtros se aplican a todos los reportes y solo incluyen las bases que puedes ver."
      />

      <fieldset className="mb-5 flex flex-wrap items-end gap-3">
        <legend className="sr-only">Filtros de los reportes</legend>
        <div className="grid gap-1.5">
          <Label htmlFor="reportes-base">Base</Label>
          <Select value={baseId} onValueChange={setBaseId} disabled={bases.isLoading}>
            <SelectTrigger id="reportes-base" className="w-48">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={TODAS}>
                {basesLista.length > 1 ? 'Todas mis bases' : 'Mi base'}
              </SelectItem>
              {basesLista.map((base) => (
                <SelectItem key={base.id} value={String(base.id)}>
                  {base.nombre}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="reportes-desde">Desde</Label>
          <Input
            id="reportes-desde"
            type="date"
            value={desde}
            max={hasta || undefined}
            aria-invalid={rangoInvalido}
            aria-describedby={rangoInvalido ? errorRangoId : undefined}
            onChange={(evento) => setDesde(evento.target.value)}
            className="w-44"
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="reportes-hasta">Hasta</Label>
          <Input
            id="reportes-hasta"
            type="date"
            value={hasta}
            min={desde || undefined}
            aria-invalid={rangoInvalido}
            aria-describedby={rangoInvalido ? errorRangoId : undefined}
            onChange={(evento) => setHasta(evento.target.value)}
            className="w-44"
          />
        </div>
        {!esMesActual ? (
          <Button
            variant="outline"
            onClick={() => {
              setDesde(mes.desde);
              setHasta(mes.hasta);
            }}
          >
            Mes actual
          </Button>
        ) : null}
        {rangoInvalido ? (
          <p
            id={errorRangoId}
            className="flex basis-full items-center gap-1 text-sm text-error"
            role="alert"
          >
            <CircleAlertIcon aria-label="Error" className="size-4 shrink-0" />
            «Desde» no puede ser posterior a «Hasta». Corrige el rango para descargar.
          </p>
        ) : null}
      </fieldset>

      {reportes.isError ? (
        <div role="alert" className="rounded-md bg-error-fondo px-4 py-3 text-sm text-error">
          {mensajeDeError(reportes.error)}
        </div>
      ) : reportes.isLoading ? (
        <div className="grid gap-3 md:grid-cols-2" aria-busy="true">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-32 w-full" />
          ))}
        </div>
      ) : lista.length === 0 ? (
        <div className="rounded-lg border px-4 py-10 text-center text-sm text-muted-foreground">
          No hay reportes disponibles para tu usuario.
        </div>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2">
          {lista.map((reporte) => {
            const descargando = enCurso === reporte.codigo;
            const errorReporte = error?.clave === reporte.codigo ? error.mensaje : null;
            return (
              <li
                key={reporte.codigo}
                className="flex flex-col justify-between gap-3 rounded-lg border bg-background p-4"
              >
                <div>
                  <h2 className="flex items-center gap-2 text-base font-semibold">
                    <FileSpreadsheetIcon
                      aria-hidden="true"
                      className="size-4 shrink-0 text-muted-foreground"
                    />
                    {reporte.nombre}
                  </h2>
                  <p className="mt-1 text-sm text-muted-foreground">{reporte.descripcion}</p>
                  <p className="mt-2 text-xs text-muted-foreground">
                    El rango de fechas filtra por: {reporte.fechaFiltro.toLowerCase()}.
                  </p>
                </div>
                <div className="flex flex-col items-start gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={rangoInvalido || descargando}
                    onClick={() =>
                      void descargar(
                        reporte.codigo,
                        reporte.ruta,
                        filtros,
                        `reporte-${reporte.codigo}-${codigoBase}-${desde || 'inicio'}_${hasta || 'hoy'}.xlsx`,
                      )
                    }
                  >
                    {descargando ? (
                      <LoaderCircleIcon aria-hidden="true" className="animate-spin" />
                    ) : (
                      <FileSpreadsheetIcon aria-hidden="true" />
                    )}
                    {descargando ? 'Descargando…' : 'Descargar Excel'}{' '}
                    <span className="sr-only">de {reporte.nombre}</span>
                  </Button>
                  {errorReporte ? (
                    <p role="alert" className="flex items-center gap-1 text-sm text-error">
                      <CircleAlertIcon aria-label="Error" className="size-4 shrink-0" />
                      {errorReporte}
                    </p>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
