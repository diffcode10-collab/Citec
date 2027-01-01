import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ETIQUETAS_CAMPO_IMPORTACION,
  ETIQUETAS_OMISION,
  type CambioImportacion,
  type CampoImportacion,
  type MotivoOmision,
} from '@citec/shared';
import { CircleAlertIcon, FileUpIcon, LoaderCircleIcon } from 'lucide-react';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { crearColumnas, DataTable, type ColumnaTabla } from '@/components/data-table';
import { PageHeader } from '@/components/page-header';
import {
  BarraAcciones,
  PantallaFormulario,
  SeccionFormulario,
} from '@/components/pantalla-formulario';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { api, mensajeDeError } from '@/lib/api';
import { importarArchivo } from '@/lib/archivos';
import { useAuth } from '@/lib/auth';
import { useLotesImportacion, type LoteImportacion } from '@/lib/datos';
import { formatearFecha, formatearFechaHora } from '@/lib/formato';
import { puedeAdministrar } from '@/lib/permisos';

// ───────────── Tipos (reflejan el contrato de /api/importaciones) ─────────────

interface FilaNueva {
  fila: number;
  codigoActa: string;
  instalacion: string;
  razonSocial: string;
  instalacionNueva: boolean;
  servicioSolgas: string;
  actividad: string;
  base: string;
  tanque: string | null;
  fechaAsignacion: string;
  fechaLimite: string | null;
  servicioId?: number;
}

interface FilaActualizada {
  fila: number;
  codigoActa: string;
  servicioId: number;
  instalacion: string;
  cambios: CambioImportacion[];
}

interface FilaOmitida {
  fila: number;
  codigoActa: string;
  instalacion: string;
  motivo: MotivoOmision;
  servicioId: number | null;
}

interface FilaConError {
  fila: number;
  codigoActa: string | null;
  motivos: string[];
}

interface DetalleLote {
  nuevos: FilaNueva[];
  actualizados: FilaActualizada[];
  omitidos: FilaOmitida[];
  errores: FilaConError[];
  instalacionesNuevas: string[];
  catalogosNuevos: { tipo: string; nombre: string }[];
}

interface ResultadoImportacion extends DetalleLote {
  simulado: boolean;
  cargado: boolean;
  lote: { id: number; codigo: string } | null;
  archivo: { nombre: string; sha256: string };
  yaImportado: { id: number; codigo: string; creadoEn: string } | null;
  resumen: {
    filas: number;
    nuevos: number;
    actualizados: number;
    omitidos: number;
    conError: number;
  };
}

interface LoteDetalle extends LoteImportacion {
  detalle: Partial<DetalleLote>;
}

const NOMBRE_CATALOGO: Record<string, string> = {
  SERVICIO_SOLGAS: 'Servicio de Solgas',
  ALCANCE: 'Alcance',
  RUBRO: 'Rubro',
  CLASIFICACION: 'Clasificación',
};

// ───────────── Columnas de la vista previa ─────────────

const formatoNumero = new Intl.NumberFormat('es-PE');

/** Fechas `AAAA-MM-DD` del archivo en formato peruano; las de catálogo se dejan tal cual. */
function valorCambio(campo: CampoImportacion, valor: string | null): string {
  if (valor === null) return 'sin dato';
  return campo === 'fechaAsignacion' || campo === 'fechaLimite' ? formatearFecha(valor) : valor;
}

function CeldaActa({ codigo }: { codigo: string | null }) {
  return codigo ? (
    <span className="cifras break-all">{codigo}</span>
  ) : (
    <span className="text-muted-foreground">—</span>
  );
}

const colNuevos = crearColumnas<FilaNueva>();
const COLUMNAS_NUEVOS: ColumnaTabla<FilaNueva>[] = [
  colNuevos.accessor('fila', {
    header: 'Fila',
    meta: { alineacion: 'derecha', className: 'w-14' },
  }),
  colNuevos.accessor('codigoActa', {
    header: 'Código de acta',
    cell: (ctx) => <CeldaActa codigo={ctx.row.original.codigoActa} />,
    meta: { className: 'max-w-48 whitespace-normal' },
  }),
  colNuevos.accessor('instalacion', {
    header: 'Instalación',
    cell: (ctx) => {
      const f = ctx.row.original;
      return (
        <span className="flex flex-col items-start gap-0.5">
          <span className="flex items-center gap-1.5">
            <span className="cifras font-medium">{f.instalacion}</span>
            {f.instalacionNueva ? <Badge variant="outline">Nueva</Badge> : null}
          </span>
          <span className="text-xs text-muted-foreground">{f.razonSocial}</span>
        </span>
      );
    },
    meta: { className: 'min-w-40 whitespace-normal' },
  }),
  colNuevos.accessor('actividad', {
    header: 'Actividad',
    cell: (ctx) => (
      <span className="flex flex-col">
        {ctx.row.original.actividad}
        <span className="text-xs text-muted-foreground">{ctx.row.original.servicioSolgas}</span>
      </span>
    ),
    meta: { className: 'min-w-36 whitespace-normal' },
  }),
  colNuevos.accessor('base', {
    header: 'Base sugerida',
    cell: (ctx) => <span className="cifras">{ctx.row.original.base}</span>,
  }),
  colNuevos.accessor('tanque', {
    header: 'Tanque',
    cell: (ctx) => <span className="cifras">{ctx.row.original.tanque ?? '—'}</span>,
  }),
  colNuevos.accessor('fechaAsignacion', {
    header: 'Asignación',
    cell: (ctx) => (
      <span className="cifras">{formatearFecha(ctx.row.original.fechaAsignacion)}</span>
    ),
  }),
  colNuevos.accessor('fechaLimite', {
    header: 'Fecha límite',
    cell: (ctx) =>
      ctx.row.original.fechaLimite ? (
        <span className="cifras">{formatearFecha(ctx.row.original.fechaLimite)}</span>
      ) : (
        <span className="text-muted-foreground">Sin fecha</span>
      ),
  }),
];

const colActualizados = crearColumnas<FilaActualizada>();
const COLUMNAS_ACTUALIZADOS: ColumnaTabla<FilaActualizada>[] = [
  colActualizados.accessor('fila', {
    header: 'Fila',
    meta: { alineacion: 'derecha', className: 'w-14' },
  }),
  colActualizados.accessor('codigoActa', {
    header: 'Código de acta',
    cell: (ctx) => <CeldaActa codigo={ctx.row.original.codigoActa} />,
    meta: { className: 'max-w-48 whitespace-normal' },
  }),
  colActualizados.accessor('instalacion', {
    header: 'Instalación',
    cell: (ctx) => <span className="cifras">{ctx.row.original.instalacion}</span>,
  }),
  colActualizados.display({
    id: 'cambios',
    header: 'Qué cambia',
    cell: (ctx) => (
      <ul className="flex flex-col gap-0.5">
        {ctx.row.original.cambios.map((cambio) => (
          <li key={cambio.campo}>
            <span className="text-muted-foreground">
              {ETIQUETAS_CAMPO_IMPORTACION[cambio.campo]}:{' '}
            </span>
            <span className="cifras">{valorCambio(cambio.campo, cambio.antes)}</span>
            <span aria-label="pasa a"> → </span>
            <span className="cifras font-medium">{valorCambio(cambio.campo, cambio.despues)}</span>
          </li>
        ))}
      </ul>
    ),
    meta: { className: 'min-w-64 whitespace-normal' },
  }),
];

const colOmitidos = crearColumnas<FilaOmitida>();
const COLUMNAS_OMITIDOS: ColumnaTabla<FilaOmitida>[] = [
  colOmitidos.accessor('fila', {
    header: 'Fila',
    meta: { alineacion: 'derecha', className: 'w-14' },
  }),
  colOmitidos.accessor('codigoActa', {
    header: 'Código de acta',
    cell: (ctx) => <CeldaActa codigo={ctx.row.original.codigoActa} />,
    meta: { className: 'max-w-48 whitespace-normal' },
  }),
  colOmitidos.accessor('instalacion', {
    header: 'Instalación',
    cell: (ctx) => <span className="cifras">{ctx.row.original.instalacion}</span>,
  }),
  colOmitidos.accessor((fila) => ETIQUETAS_OMISION[fila.motivo], {
    id: 'motivo',
    header: 'Motivo',
    meta: { className: 'whitespace-normal' },
  }),
];

const colErrores = crearColumnas<FilaConError>();
const COLUMNAS_ERRORES: ColumnaTabla<FilaConError>[] = [
  colErrores.accessor('fila', {
    header: 'Fila',
    meta: { alineacion: 'derecha', className: 'w-14' },
  }),
  colErrores.accessor((fila) => fila.codigoActa ?? '', {
    id: 'codigoActa',
    header: 'Código de acta',
    cell: (ctx) => <CeldaActa codigo={ctx.row.original.codigoActa} />,
    meta: { className: 'max-w-48 whitespace-normal' },
  }),
  colErrores.accessor((fila) => fila.motivos.join(' · '), {
    id: 'motivos',
    header: 'Problema',
    cell: (ctx) => (
      <ul className="flex flex-col gap-0.5 text-error">
        {ctx.row.original.motivos.map((motivo) => (
          <li key={motivo}>{motivo}</li>
        ))}
      </ul>
    ),
    meta: { className: 'min-w-64 whitespace-normal' },
  }),
];

// ───────────── Vista previa (también sirve para el detalle de un lote) ─────────────

type Pestana = 'nuevos' | 'actualizados' | 'omitidos' | 'errores';

function PestanaConteo({ valor, children }: { valor: number; children: ReactNode }) {
  return (
    <>
      {children}
      <span className="cifras rounded-sm bg-muted px-1.5 text-xs text-muted-foreground">
        {formatoNumero.format(valor)}
      </span>
    </>
  );
}

function VistaPrevia({ detalle }: { detalle: Partial<DetalleLote> }) {
  const nuevos = detalle.nuevos ?? [];
  const actualizados = detalle.actualizados ?? [];
  const omitidos = detalle.omitidos ?? [];
  const errores = detalle.errores ?? [];
  const inicial: Pestana =
    nuevos.length > 0
      ? 'nuevos'
      : actualizados.length > 0
        ? 'actualizados'
        : errores.length > 0
          ? 'errores'
          : 'omitidos';
  const [pestana, setPestana] = useState<Pestana>(inicial);
  const fila = (f: { fila: number }) => String(f.fila);

  return (
    <Tabs value={pestana} onValueChange={(valor) => setPestana(valor as Pestana)}>
      {/* Las pestañas no se parten en dos líneas: en pantallas angostas se desplazan. */}
      <div className="overflow-x-auto pb-1.5">
        <TabsList variant="line">
          <TabsTrigger value="nuevos" className="flex-none">
            <PestanaConteo valor={nuevos.length}>Nuevos</PestanaConteo>
          </TabsTrigger>
          <TabsTrigger value="actualizados" className="flex-none">
            <PestanaConteo valor={actualizados.length}>Actualizados</PestanaConteo>
          </TabsTrigger>
          <TabsTrigger value="omitidos" className="flex-none">
            <PestanaConteo valor={omitidos.length}>Omitidos</PestanaConteo>
          </TabsTrigger>
          <TabsTrigger value="errores" className="flex-none">
            <PestanaConteo valor={errores.length}>Con error</PestanaConteo>
          </TabsTrigger>
        </TabsList>
      </div>
      <TabsContent value="nuevos">
        <DataTable
          titulo="Servicios nuevos"
          columnas={COLUMNAS_NUEVOS}
          datos={nuevos}
          filasPorPagina={10}
          textoBusqueda="Buscar acta o instalación"
          obtenerIdFila={fila}
          vacio={{
            titulo: 'No hay servicios nuevos',
            descripcion: 'Todos los códigos de acta del archivo ya están en el sistema.',
          }}
        />
      </TabsContent>
      <TabsContent value="actualizados">
        <DataTable
          titulo="Servicios actualizados"
          columnas={COLUMNAS_ACTUALIZADOS}
          datos={actualizados}
          filasPorPagina={10}
          textoBusqueda="Buscar acta o instalación"
          obtenerIdFila={fila}
          vacio={{
            titulo: 'Ningún servicio cambia',
            descripcion:
              'Los que ya existen quedan marcados «Por revisar» solo si Solgas cambió algún dato.',
          }}
        />
      </TabsContent>
      <TabsContent value="omitidos">
        <DataTable
          titulo="Filas omitidas"
          columnas={COLUMNAS_OMITIDOS}
          datos={omitidos}
          filasPorPagina={10}
          textoBusqueda="Buscar acta o motivo"
          obtenerIdFila={fila}
          vacio={{ titulo: 'No se omite ninguna fila' }}
        />
      </TabsContent>
      <TabsContent value="errores">
        <DataTable
          titulo="Filas con error"
          columnas={COLUMNAS_ERRORES}
          datos={errores}
          filasPorPagina={10}
          textoBusqueda="Buscar acta o problema"
          obtenerIdFila={fila}
          vacio={{ titulo: 'Ninguna fila tiene errores' }}
        />
      </TabsContent>
    </Tabs>
  );
}

/** Instalaciones y valores de catálogo que la importación agrega. */
function Altas({ detalle }: { detalle: Partial<DetalleLote> }) {
  const instalaciones = detalle.instalacionesNuevas ?? [];
  const catalogos = detalle.catalogosNuevos ?? [];
  if (instalaciones.length === 0 && catalogos.length === 0) return null;
  const sinMapear = catalogos.filter((c) => c.tipo === 'SERVICIO_SOLGAS');
  return (
    <div className="flex flex-col gap-1 text-sm text-muted-foreground">
      {instalaciones.length > 0 ? (
        <p>
          Se {instalaciones.length === 1 ? 'crea' : 'crean'}{' '}
          <span className="cifras font-medium text-foreground">{instalaciones.length}</span>{' '}
          {instalaciones.length === 1 ? 'instalación nueva' : 'instalaciones nuevas'} con los datos
          del archivo.
        </p>
      ) : null}
      {catalogos.length > 0 ? (
        <p>
          Se agregan a los catálogos:{' '}
          {catalogos.map((c) => `${c.nombre} (${NOMBRE_CATALOGO[c.tipo] ?? c.tipo})`).join(', ')}.
        </p>
      ) : null}
      {sinMapear.length > 0 ? (
        <p>
          Los servicios de Solgas nuevos quedan sin actividad: asígnala en Maestros → Catálogos →
          Servicios de Solgas y vuelve a importar el archivo.
        </p>
      ) : null}
    </div>
  );
}

// ───────────── Pantalla de importación ─────────────

function PantallaImportar({ onCerrar }: { onCerrar: () => void }) {
  const id = useId();
  const queryClient = useQueryClient();
  const [archivo, setArchivo] = useState<File | null>(null);
  const [resultado, setResultado] = useState<ResultadoImportacion | null>(null);

  const mutacion = useMutation({
    mutationFn: (datos: { archivo: File; simular: boolean }) =>
      importarArchivo<ResultadoImportacion>(
        '/importaciones/asignados',
        datos.archivo,
        datos.simular,
      ),
    onSuccess: async (res) => {
      setResultado(res);
      if (res.cargado && res.lote) {
        toast.success(
          `Lote ${res.lote.codigo} cargado: ${res.resumen.nuevos} nuevos y ${res.resumen.actualizados} actualizados.`,
        );
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ['lotes-importacion'] }),
          queryClient.invalidateQueries({ queryKey: ['servicios'] }),
          queryClient.invalidateQueries({ queryKey: ['catalogo'] }),
          queryClient.invalidateQueries({ queryKey: ['catalogos'] }),
          queryClient.invalidateQueries({ queryKey: ['instalaciones'] }),
        ]);
      }
    },
    onError: (error) => toast.error(mensajeDeError(error)),
  });

  // La barra desaparece al cargar: se vuelve al inicio del resultado, donde está «Cerrar».
  const tituloResultado = useRef<HTMLHeadingElement>(null);
  const cargado = resultado?.cargado === true;
  useEffect(() => {
    if (cargado) tituloResultado.current?.focus();
  }, [cargado]);

  const ocupado = mutacion.isPending;
  const simulando = ocupado && mutacion.variables?.simular;
  const cargando = ocupado && !mutacion.variables?.simular;
  const validado = resultado !== null && !resultado.cargado;

  return (
    <PantallaFormulario
      titulo="Importar asignados de Solgas"
      descripcion="Sube el Excel que descargas de la plataforma de Solgas. Primero se valida y ves qué entra; nada se guarda hasta que pulses «Cargar»."
      onCerrar={onCerrar}
      bloqueado={ocupado}
      // Una vez cargado el lote no queda nada por guardar; buscar en la vista previa no cuenta.
      hayCambios={archivo !== null && !resultado?.cargado}
    >
      <div className="flex flex-1 flex-col gap-5 pb-5">
        <SeccionFormulario titulo="Archivo">
          <div className="grid max-w-md gap-1.5">
            <Label htmlFor="importar-asignados-archivo">Archivo Excel (.xlsx)</Label>
            <Input
              id="importar-asignados-archivo"
              type="file"
              accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              disabled={ocupado || resultado?.cargado}
              onChange={(evento) => {
                setArchivo(evento.target.files?.[0] ?? null);
                setResultado(null);
              }}
            />
          </div>
        </SeccionFormulario>

        {resultado ? (
          <section aria-labelledby={`${id}-resultado`} className="flex min-w-0 flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2
                ref={tituloResultado}
                id={`${id}-resultado`}
                tabIndex={-1}
                className="text-base font-semibold outline-none"
              >
                {resultado.cargado ? 'Resultado' : 'Vista previa'}
              </h2>
              {resultado.cargado ? (
                <Button variant="principal" onClick={onCerrar}>
                  Cerrar
                </Button>
              ) : null}
            </div>
            <p role="status" className="text-sm">
              {resultado.cargado && resultado.lote ? (
                <>
                  Lote <span className="cifras font-semibold">{resultado.lote.codigo}</span>{' '}
                  cargado.{' '}
                </>
              ) : (
                'Aún no se guardó nada. '
              )}
              <span className="text-muted-foreground">
                {formatoNumero.format(resultado.resumen.filas)} filas ·{' '}
                {formatoNumero.format(resultado.resumen.nuevos)} nuevos ·{' '}
                {formatoNumero.format(resultado.resumen.actualizados)} actualizados ·{' '}
                {formatoNumero.format(resultado.resumen.omitidos)} omitidos ·{' '}
                {formatoNumero.format(resultado.resumen.conError)} con error
              </span>
            </p>
            {resultado.yaImportado && !resultado.cargado ? (
              <p
                role="alert"
                className="flex items-start gap-2 rounded-md bg-advertencia-fondo px-3 py-2 text-sm text-advertencia"
              >
                <CircleAlertIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                <span>
                  Este archivo ya se importó en el lote{' '}
                  <span className="cifras font-semibold">{resultado.yaImportado.codigo}</span> (
                  {formatearFechaHora(resultado.yaImportado.creadoEn)}). Puedes cargarlo de nuevo:
                  lo que ya existe sin cambios se omite.
                </span>
              </p>
            ) : null}
            {resultado.resumen.conError > 0 && !resultado.cargado ? (
              <p className="text-sm text-muted-foreground">
                Las filas con error no se cargan; el resto del lote sí. Quedan en el detalle del
                lote para corregirlas.
              </p>
            ) : null}
            <Altas detalle={resultado} />
            <VistaPrevia key={resultado.cargado ? 'cargado' : 'previa'} detalle={resultado} />
          </section>
        ) : null}
      </div>

      {resultado?.cargado ? null : (
        // Aparte de la vista previa: Enter en su buscador no debe cargar el lote.
        <form
          noValidate
          className="sticky bottom-0 z-10 mt-auto"
          onSubmit={(evento) => {
            evento.preventDefault();
            if (archivo && validado && !ocupado) mutacion.mutate({ archivo, simular: false });
          }}
        >
          <BarraAcciones
            textoConfirmar="Cargar"
            enviando={cargando}
            deshabilitado={!archivo || !validado || ocupado}
            resumen={
              resultado ? (
                <span>
                  Por cargar:{' '}
                  <strong className="cifras">
                    {formatoNumero.format(resultado.resumen.nuevos)} nuevos
                  </strong>{' '}
                  y{' '}
                  <strong className="cifras">
                    {formatoNumero.format(resultado.resumen.actualizados)} actualizados
                  </strong>
                </span>
              ) : null
            }
          >
            <Button
              type="button"
              // Hasta validar, esta es la acción que sigue.
              variant={validado ? 'sobre-azul' : 'principal'}
              disabled={!archivo || ocupado}
              onClick={() => archivo && mutacion.mutate({ archivo, simular: true })}
            >
              {simulando ? <LoaderCircleIcon className="animate-spin" aria-hidden="true" /> : null}
              {validado ? 'Validar de nuevo' : 'Validar'}
            </Button>
          </BarraAcciones>
        </form>
      )}
    </PantallaFormulario>
  );
}

// ───────────── Detalle de un lote ─────────────

function PantallaLote({ loteId, onCerrar }: { loteId: number; onCerrar: () => void }) {
  const consulta = useQuery({
    queryKey: ['lote-importacion', loteId],
    queryFn: () => api.get<LoteDetalle>(`/importaciones/lotes/${loteId}`),
  });
  const lote = consulta.data;
  return (
    <PantallaFormulario
      titulo={lote ? `Lote ${lote.codigo}` : 'Lote'}
      descripcion={
        lote
          ? `${lote.archivoNombre} · ${formatearFechaHora(lote.creadoEn)} · ${lote.usuario.nombre}`
          : 'Cargando el detalle del lote…'
      }
      onCerrar={onCerrar}
      // Solo se consulta: buscar en las tablas no es un cambio.
      hayCambios={false}
    >
      <div className="flex flex-col gap-3 pb-5">
        {consulta.isError ? (
          <p role="alert" className="rounded-md bg-error-fondo px-4 py-3 text-sm text-error">
            {mensajeDeError(consulta.error)}
          </p>
        ) : lote ? (
          <>
            <Altas detalle={lote.detalle} />
            <VistaPrevia detalle={lote.detalle} />
          </>
        ) : (
          <Skeleton className="h-64 w-full" />
        )}
      </div>
    </PantallaFormulario>
  );
}

// ───────────── Página ─────────────

const colLotes = crearColumnas<LoteImportacion>();

function columnasLotes(onVer: (id: number) => void): ColumnaTabla<LoteImportacion>[] {
  const numero = (
    clave: 'filas' | 'nuevos' | 'actualizados' | 'omitidos' | 'conError',
    titulo: string,
  ) =>
    colLotes.accessor(clave, {
      header: titulo,
      cell: (ctx) => (
        <span className="cifras">{formatoNumero.format(ctx.row.original[clave])}</span>
      ),
      meta: { alineacion: 'derecha' },
    });
  return [
    colLotes.accessor('codigo', {
      header: 'Lote',
      cell: (ctx) => (
        <button
          type="button"
          className="cifras font-medium text-primary underline-offset-2 hover:underline focus-visible:underline"
          onClick={() => onVer(ctx.row.original.id)}
        >
          {ctx.row.original.codigo}
        </button>
      ),
    }),
    colLotes.accessor('creadoEn', {
      header: 'Cargado',
      cell: (ctx) => (
        <span className="cifras">{formatearFechaHora(ctx.row.original.creadoEn)}</span>
      ),
      sortFn: 'datetime',
    }),
    colLotes.accessor('archivoNombre', {
      header: 'Archivo',
      meta: { className: 'max-w-56 truncate' },
    }),
    colLotes.accessor((lote) => lote.usuario.nombre, { id: 'usuario', header: 'Cargado por' }),
    numero('filas', 'Filas'),
    numero('nuevos', 'Nuevos'),
    numero('actualizados', 'Actualizados'),
    numero('omitidos', 'Omitidos'),
    numero('conError', 'Con error'),
  ];
}

export function PaginaImportarAsignados() {
  const { usuario } = useAuth();
  const admin = puedeAdministrar(usuario?.rol);
  const lotes = useLotesImportacion();
  const [importar, setImportar] = useState(false);
  const [loteVer, setLoteVer] = useState<number | null>(null);
  const [columnas] = useState(() => columnasLotes(setLoteVer));

  return (
    <>
      <PageHeader
        titulo="Importar de Solgas"
        descripcion="Cada carga del Excel de asignados de Solgas es un lote. Los servicios nuevos entran pendientes y sin ficha, con la base por confirmar; los que cambian quedan marcados «Por revisar» en la bolsa."
        acciones={
          admin ? (
            <Button variant="principal" onClick={() => setImportar(true)}>
              <FileUpIcon aria-hidden="true" />
              Importar archivo
            </Button>
          ) : null
        }
      />

      {lotes.isError ? (
        <div role="alert" className="rounded-md bg-error-fondo px-4 py-3 text-sm text-error">
          {mensajeDeError(lotes.error)}
        </div>
      ) : (
        <DataTable
          titulo="Lotes de importación"
          columnas={columnas}
          datos={lotes.data?.datos ?? []}
          cargando={lotes.isLoading}
          textoBusqueda="Buscar lote o archivo"
          obtenerIdFila={(lote) => String(lote.id)}
          vacio={{
            titulo: 'Todavía no hay lotes',
            descripcion: admin
              ? 'Usa «Importar archivo» para cargar el primer Excel de asignados.'
              : 'Gerencia o Coordinación cargan el Excel de asignados de Solgas.',
          }}
        />
      )}

      {importar ? <PantallaImportar onCerrar={() => setImportar(false)} /> : null}
      {loteVer !== null ? (
        <PantallaLote loteId={loteVer} onCerrar={() => setLoteVer(null)} />
      ) : null}
    </>
  );
}
