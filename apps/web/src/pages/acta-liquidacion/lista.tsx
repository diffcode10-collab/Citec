import { ESTADOS_EXPEDIENTE, NOMBRE_ESTADO_EXPEDIENTE } from '@citec/shared';
import { Link } from '@tanstack/react-router';
import { ListChecksIcon, UsersIcon } from 'lucide-react';
import { useState } from 'react';
import { PageHeader } from '@/components/page-header';
import { OpcionesBase } from '@/components/selector-base';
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
import { useBasesVisibles } from '@/lib/bases';
import { useExpedientes, type FilaExpediente } from '@/lib/expediente-acta';
import { formatearDinero, formatearFecha } from '@/lib/formato';
import { EstadoExpedienteBadge, TextoPlazoCierre } from './comun';

/** «1 de 2 días cerrados · 22 fotos» */
const textoAvance = ({ diasCerrados, dias, fotos }: NonNullable<FilaExpediente['avance']>) =>
  `${dias > 1 ? `${diasCerrados} de ${dias} días cerrados · ` : ''}${fotos} ${fotos === 1 ? 'foto' : 'fotos'}`;

const TODAS = '__todas__';
const TODOS = '__todos__';
const COLUMNAS = 7;

/**
 * Módulo «Acta de liquidación» (REQ-099): los servicios con el estado del expediente que se envía a
 * Solgas. Primero los que la cuadrilla todavía trabaja y ya mandan fotos (REQ-158); después los
 * ejecutados. Entran los roles con permiso del módulo.
 */
export function PaginaActasLiquidacion() {
  const bases = useBasesVisibles();
  const [q, setQ] = useState('');
  const [busqueda, setBusqueda] = useState('');
  const [base, setBase] = useState<string>(TODAS);
  const [estado, setEstado] = useState<string>(TODOS);
  const [desde, setDesde] = useState('');
  const [hasta, setHasta] = useState('');

  const consulta = useExpedientes({
    baseId: base === TODAS ? null : Number(base),
    desde,
    hasta,
    q: busqueda,
  });
  const todos = consulta.data ?? [];
  const datos = estado === TODOS ? todos : todos.filter((fila) => fila.estado === estado);
  const filtrosActivos =
    base !== TODAS || estado !== TODOS || busqueda !== '' || desde !== '' || hasta !== '';

  return (
    <>
      <PageHeader
        titulo="Acta de liquidación"
        descripcion="Servicios ejecutados y los que están en ejecución con fotos recibidas. Abre uno para armar el expediente que se envía a Solgas: acta, cotización, informe con fotos, anexos y legajo."
        acciones={
          <>
            <Button asChild variant="outline">
              <Link to="/acta-liquidacion/plantillas">
                <ListChecksIcon aria-hidden="true" />
                Plantillas de informe
              </Link>
            </Button>
            <Button asChild variant="outline">
              <Link to="/acta-liquidacion/firmantes">
                <UsersIcon aria-hidden="true" />
                Firmantes
              </Link>
            </Button>
          </>
        }
      />

      <form
        className="mb-4 flex flex-wrap items-end gap-3"
        onSubmit={(evento) => {
          evento.preventDefault();
          setBusqueda(q.trim());
        }}
      >
        <div className="grid gap-1.5">
          <Label htmlFor="acta-q">Buscar</Label>
          <Input
            id="acta-q"
            type="search"
            value={q}
            onChange={(evento) => setQ(evento.target.value)}
            placeholder="Acta, N.° o razón social"
            autoComplete="off"
            className="w-60"
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="acta-estado">Expediente</Label>
          <Select value={estado} onValueChange={setEstado}>
            <SelectTrigger id="acta-estado" className="w-44">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={TODOS}>Todos</SelectItem>
              {ESTADOS_EXPEDIENTE.map((e) => (
                <SelectItem key={e} value={e}>
                  {NOMBRE_ESTADO_EXPEDIENTE[e]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="acta-base">Base</Label>
          <Select value={base} onValueChange={setBase}>
            <SelectTrigger id="acta-base" className="w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <OpcionesBase bases={bases.lista} todas={TODAS} />
            </SelectContent>
          </Select>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="acta-desde">Ejecutado desde</Label>
          <Input
            id="acta-desde"
            type="date"
            value={desde}
            max={hasta || undefined}
            onChange={(evento) => setDesde(evento.target.value)}
            className="w-40"
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="acta-hasta">hasta</Label>
          <Input
            id="acta-hasta"
            type="date"
            value={hasta}
            min={desde || undefined}
            onChange={(evento) => setHasta(evento.target.value)}
            className="w-40"
          />
        </div>
        <Button type="submit" variant="outline">
          Buscar
        </Button>
        {filtrosActivos ? (
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              setQ('');
              setBusqueda('');
              setBase(TODAS);
              setEstado(TODOS);
              setDesde('');
              setHasta('');
            }}
          >
            Limpiar
          </Button>
        ) : null}
      </form>

      {consulta.isError ? (
        <div role="alert" className="rounded-md bg-error-fondo px-4 py-3 text-sm text-error">
          {mensajeDeError(consulta.error)}
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <div
            role="region"
            aria-label="Servicios y su expediente"
            tabIndex={0}
            className="rounded-md border outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            <Table aria-busy={consulta.isFetching}>
              <caption className="sr-only">
                Servicios en ejecución y ejecutados, con el estado de su expediente
              </caption>
              <TableHeader className="bg-primary-50">
                <TableRow className="hover:bg-transparent">
                  <TableHead className="h-9 px-3 text-xs font-semibold">Código de acta</TableHead>
                  <TableHead className="h-9 px-3 text-xs font-semibold">Instalación</TableHead>
                  <TableHead className="h-9 px-3 text-xs font-semibold">Actividad</TableHead>
                  <TableHead className="h-9 px-3 text-xs font-semibold">Ejecutado</TableHead>
                  <TableHead className="h-9 px-3 text-right text-xs font-semibold">
                    Monto final
                  </TableHead>
                  <TableHead className="h-9 px-3 text-xs font-semibold">Expediente</TableHead>
                  <TableHead className="h-9 px-3 text-xs font-semibold">Plazo</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {consulta.isLoading ? (
                  Array.from({ length: 6 }, (_, fila) => (
                    <TableRow key={fila} className="hover:bg-transparent">
                      {Array.from({ length: COLUMNAS }, (_, celda) => (
                        <TableCell key={celda} className="px-3">
                          <Skeleton className="h-4 w-full max-w-28" />
                        </TableCell>
                      ))}
                    </TableRow>
                  ))
                ) : datos.length === 0 ? (
                  <TableRow className="hover:bg-transparent">
                    <TableCell
                      colSpan={COLUMNAS}
                      className="px-3 py-10 text-center whitespace-normal text-muted-foreground"
                    >
                      {filtrosActivos
                        ? 'No hay servicios con estos filtros.'
                        : 'Todavía no hay servicios. Aparecen aquí cuando llegan las primeras fotos de la cuadrilla o cuando se culminan.'}
                    </TableCell>
                  </TableRow>
                ) : (
                  datos.map((fila) => (
                    <TableRow key={fila.servicioId} className="hover:bg-accent/60">
                      <TableCell className="max-w-64 min-w-44 px-3 align-top whitespace-normal">
                        <Link
                          to="/acta-liquidacion/$servicioId"
                          params={{ servicioId: String(fila.servicioId) }}
                          className="cifras font-medium break-all text-primary underline-offset-2 hover:underline focus-visible:underline"
                          aria-label={`Armar el acta ${fila.codigoActa}`}
                        >
                          {fila.codigoActa}
                        </Link>
                      </TableCell>
                      <TableCell className="min-w-36 px-3 align-top whitespace-normal">
                        <span className="cifras font-medium">{fila.numeroInstalacion}</span>
                        <span className="text-xs text-muted-foreground">
                          {' · '}
                          {fila.base}
                        </span>
                        <span className="block max-w-56 text-xs text-muted-foreground">
                          {fila.cliente}
                        </span>
                      </TableCell>
                      <TableCell className="max-w-44 min-w-28 px-3 align-top whitespace-normal">
                        {fila.actividad}
                      </TableCell>
                      <TableCell className="cifras px-3 align-top">
                        {fila.avance ? (
                          <>
                            <span className="font-medium text-info">En ejecución</span>
                            <span className="block text-xs text-muted-foreground">
                              {textoAvance(fila.avance)}
                            </span>
                          </>
                        ) : fila.culminadoEn ? (
                          formatearFecha(fila.culminadoEn)
                        ) : (
                          '—'
                        )}
                      </TableCell>
                      <TableCell className="cifras px-3 text-right align-top">
                        {fila.tieneFinal ? (
                          formatearDinero(fila.montoFinal, 'USD')
                        ) : (
                          <span className="text-xs text-muted-foreground">
                            Sin valorización FINAL
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="px-3 align-top">
                        <EstadoExpedienteBadge estado={fila.estado} />
                        {fila.ultimaVersion ? (
                          <span className="cifras ml-2 text-xs text-muted-foreground">
                            v{fila.ultimaVersion}
                          </span>
                        ) : null}
                        {fila.porAprobar > 0 ? (
                          <span className="cifras mt-1 block text-xs font-medium text-advertencia">
                            {fila.porAprobar === 1
                              ? '1 informe espera el OK'
                              : `${fila.porAprobar} informes esperan el OK`}
                          </span>
                        ) : null}
                      </TableCell>
                      <TableCell className="cifras px-3 align-top">
                        <TextoPlazoCierre cierre={fila.cierre} />
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
          <p role="status" className="cifras text-sm text-muted-foreground">
            {consulta.isLoading
              ? 'Cargando…'
              : `${datos.length.toLocaleString('es-PE')} servicio${datos.length === 1 ? '' : 's'}`}
          </p>
        </div>
      )}
    </>
  );
}
