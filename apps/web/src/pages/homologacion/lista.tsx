import { Link } from '@tanstack/react-router';
import { ESTADOS_HOMOLOGACION, type EstadoHomologacion } from '@citec/shared';
import { useState } from 'react';
import { EstadoBadge } from '@/components/estado-badge';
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
import { useHomologaciones } from '@/lib/homologacion';
import { useAuth } from '@/lib/auth';
import { cn } from '@/lib/utils';
import { IncidentesPorAtender } from '@/pages/inicio-campo';
import {
  ETIQUETA_HOMOLOGACION,
  HomologacionCelda,
  SemaforoLimite,
} from '@/pages/servicios/servicio-comun';

const TODAS = '__todas__';
const TODOS = '__todos__';
const POR_PAGINA = 25;
const COLUMNAS = 6;

/**
 * Módulo de Homologación (REQ-056): servicios que requieren homologación, con su estado y el
 * avance de los requisitos. Lo ven el SOMA, Gerencia, Coordinación, el supervisor y el analista.
 */
export function PaginaHomologacion() {
  const { usuario } = useAuth();
  const bases = useBases();
  const [q, setQ] = useState('');
  const [busqueda, setBusqueda] = useState('');
  const [base, setBase] = useState<string>(TODAS);
  const [estado, setEstado] = useState<string>(TODOS);
  const [pagina, setPagina] = useState(1);

  const consulta = useHomologaciones({
    baseId: base === TODAS ? null : Number(base),
    estado: estado === TODOS ? null : (estado as EstadoHomologacion),
    q: busqueda,
    pagina,
    porPagina: POR_PAGINA,
  });
  const total = consulta.data?.total ?? 0;
  const paginas = Math.max(Math.ceil(total / POR_PAGINA), 1);
  const datos = consulta.data?.datos ?? [];
  const filtrosActivos = base !== TODAS || estado !== TODOS || busqueda !== '';

  function aplicarFiltro(cambio: () => void) {
    cambio();
    setPagina(1);
  }

  return (
    <>
      <PageHeader
        titulo="Homologación"
        descripcion="Servicios que requieren homologación: el analista registra los requisitos y el SOMA lleva cada uno hasta concluir. No se programan hasta que la homologación esté concluida."
      />

      {usuario?.rol === 'SOMA' ? <IncidentesPorAtender /> : null}

      <form
        className="mb-4 flex flex-wrap items-end gap-3"
        onSubmit={(evento) => {
          evento.preventDefault();
          aplicarFiltro(() => setBusqueda(q.trim()));
        }}
      >
        <div className="grid gap-1.5">
          <Label htmlFor="hom-q">Buscar</Label>
          <Input
            id="hom-q"
            type="search"
            value={q}
            onChange={(evento) => setQ(evento.target.value)}
            placeholder="Acta, N.° o razón social"
            autoComplete="off"
            className="w-60"
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="hom-estado">Estado</Label>
          <Select value={estado} onValueChange={(valor) => aplicarFiltro(() => setEstado(valor))}>
            <SelectTrigger id="hom-estado" className="w-60">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={TODOS}>Todos los estados</SelectItem>
              {ESTADOS_HOMOLOGACION.map((e) => (
                <SelectItem key={e} value={e}>
                  {ETIQUETA_HOMOLOGACION[e]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="hom-base">Base</Label>
          <Select value={base} onValueChange={(valor) => aplicarFiltro(() => setBase(valor))}>
            <SelectTrigger id="hom-base" className="w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={TODAS}>Todas las bases</SelectItem>
              {(bases.data ?? []).map((b) => (
                <SelectItem key={b.id} value={String(b.id)}>
                  {b.nombre}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <Button type="submit" variant="outline">
          Buscar
        </Button>
        {filtrosActivos ? (
          <Button
            type="button"
            variant="ghost"
            onClick={() =>
              aplicarFiltro(() => {
                setQ('');
                setBusqueda('');
                setBase(TODAS);
                setEstado(TODOS);
              })
            }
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
            aria-label="Servicios que requieren homologación"
            tabIndex={0}
            className="rounded-md border outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            <Table aria-busy={consulta.isFetching}>
              <caption className="sr-only">Servicios que requieren homologación</caption>
              <TableHeader className="bg-primary-50">
                <TableRow className="hover:bg-transparent">
                  <TableHead className="h-9 px-3 text-xs font-semibold">Código de acta</TableHead>
                  <TableHead className="h-9 px-3 text-xs font-semibold">Instalación</TableHead>
                  <TableHead className="h-9 px-3 text-xs font-semibold">Actividad</TableHead>
                  <TableHead className="h-9 px-3 text-xs font-semibold">Homologación</TableHead>
                  <TableHead className="h-9 px-3 text-right text-xs font-semibold">
                    Requisitos concluidos
                  </TableHead>
                  <TableHead className="h-9 px-3 text-xs font-semibold">Fecha límite</TableHead>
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
                        : 'Ningún servicio requiere homologación. Se marca en la ficha del servicio («¿Requiere documentación de homologación?»).'}
                    </TableCell>
                  </TableRow>
                ) : (
                  datos.map((servicio) => {
                    const { total: totalReq, subsanados } = servicio.requisitos;
                    return (
                      <TableRow key={servicio.id} className="hover:bg-accent/60">
                        <TableCell className="max-w-44 px-3 align-top whitespace-normal">
                          <Link
                            to="/homologacion/$servicioId"
                            params={{ servicioId: String(servicio.id) }}
                            className="cifras font-medium break-all text-primary underline-offset-2 hover:underline focus-visible:underline"
                            aria-label={`Ver la homologación del servicio ${servicio.codigoActa}`}
                          >
                            {servicio.codigoActa}
                          </Link>
                          <span className="mt-1 block">
                            <EstadoBadge estado={servicio.estado} />
                          </span>
                        </TableCell>
                        <TableCell className="min-w-36 px-3 align-top whitespace-normal">
                          <span className="cifras font-medium">{servicio.instalacion.numero}</span>
                          <span className="text-xs text-muted-foreground">
                            {' · '}
                            {servicio.base.nombre}
                          </span>
                          <span className="block max-w-56 text-xs text-muted-foreground">
                            {servicio.instalacion.razonSocial}
                          </span>
                        </TableCell>
                        <TableCell className="max-w-40 min-w-28 px-3 align-top whitespace-normal">
                          {servicio.actividad.nombre}
                        </TableCell>
                        <TableCell className="px-3 align-top">
                          <HomologacionCelda servicio={servicio} />
                        </TableCell>
                        <TableCell
                          className={cn(
                            'cifras px-3 text-right align-top',
                            totalReq === 0 && 'text-muted-foreground',
                          )}
                        >
                          {totalReq === 0 ? 'Sin requisitos' : `${subsanados} de ${totalReq}`}
                        </TableCell>
                        <TableCell className="px-3 align-top">
                          <SemaforoLimite servicio={servicio} />
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <p role="status" className="cifras text-sm text-muted-foreground">
              {consulta.isLoading
                ? 'Cargando…'
                : `${total.toLocaleString('es-PE')} servicio${total === 1 ? '' : 's'}`}
            </p>
            <nav aria-label="Paginación de homologaciones" className="flex items-center gap-2">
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
    </>
  );
}
