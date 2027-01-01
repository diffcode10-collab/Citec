import { Link, useNavigate } from '@tanstack/react-router';
import {
  CheckCircle2Icon,
  CircleAlertIcon,
  ClockIcon,
  FilePlus2Icon,
  MessageSquareWarningIcon,
  PencilIcon,
  ReceiptTextIcon,
  SendIcon,
  ShieldCheckIcon,
} from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { mensajeDeError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatearDinero, formatearFechaHora } from '@/lib/formato';
import { puedeOperar } from '@/lib/permisos';
import { cn } from '@/lib/utils';
import {
  conSigno,
  ESTADOS_ABIERTOS,
  ESTADOS_ACTUALIZACION,
  ETIQUETA_DIFERENCIA,
  puedeValidar,
  useValorizacion,
  type Diferencia,
  type LineaValorizacion,
  type ResumenVersion,
  type TipoDiferencia,
  type ValorizacionActual,
} from '@/lib/valorizacion';
import { useServicio } from '../servicio-comun';
import { CompararVersiones } from './valorizacion/comparar';
import { LiquidacionSolgas } from './valorizacion/control-solgas';
import {
  BotonEliminarVersion,
  DialogoEnviarValidacion,
  DialogoMonto,
  DialogoNuevaVersion,
  DialogoObservar,
  DialogoValidar,
} from './valorizacion/dialogos';
import { BotonesDescarga, EstadoVersionBadge, OrigenBadge } from './valorizacion/piezas';

/**
 * Pestaña «Valorización» de la ficha del servicio (REQ-031, REQ-032): versiones, montos de
 * control (preliminar, final, presentado y aprobado), diferencias Δ1–Δ3, plazo de 12 h,
 * validación de Coordinación (R4), comparación de versiones y descarga de documentos.
 * Las líneas se editan en la pantalla de prevalorización.
 */

type DialogoAbierto =
  'nueva' | 'enviar' | 'validar' | 'observar' | 'presentado' | 'aprobado' | null;

const TIPOS_DIFERENCIA: readonly TipoDiferencia[] = ['D1', 'D2', 'D3'];

function resumenDe(v: ValorizacionActual): ResumenVersion[] {
  if (v.versiones && v.versiones.length > 0) return v.versiones;
  return [
    {
      id: v.id,
      numero: v.numero,
      estado: v.estado,
      ingresoUsd: v.ingresoUsd,
      totalUsd: v.totalUsd,
      comentario: v.comentario ?? null,
      creadoEn: v.creadoEn,
      cerradoEn: v.cerradoEn,
      validadoEn: v.validadoEn ?? null,
    },
  ];
}

// ───────────── Piezas ─────────────

function Bloque({
  titulo,
  descripcion,
  children,
}: {
  titulo: string;
  descripcion?: string;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section
      aria-labelledby={id}
      className="flex flex-col gap-3 rounded-lg border bg-card p-4 text-card-foreground md:p-5"
    >
      <div>
        <h3 id={id} className="text-base font-semibold text-titulo-seccion">
          {titulo}
        </h3>
        {descripcion ? <p className="text-xs text-muted-foreground">{descripcion}</p> : null}
      </div>
      {children}
    </section>
  );
}

/** Líneas del registro diario con su distintivo «Registro diario · Día n» (REQ-058). */
function LineasRegistroDiario({ lineas }: { lineas: LineaValorizacion[] }) {
  return (
    <ul aria-label="Líneas del registro diario" className="divide-y rounded-md border bg-card">
      {lineas.map((linea) => {
        const noRealizada = linea.realizada === false;
        return (
          <li
            key={linea.id}
            className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-3 py-2 text-sm"
          >
            <span className={cn('min-w-0', noRealizada && 'text-muted-foreground line-through')}>
              {linea.descripcion}
              {noRealizada ? <span className="sr-only"> (no realizada)</span> : null}
              <OrigenBadge origen={linea.origen} dia={linea.gastoDia?.dia.numero} />
            </span>
            <span className="cifras whitespace-nowrap">
              {linea.cobrable ? formatearDinero(linea.ingresoUsd, 'USD') : 'No se cobra'}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function Monto({ etiqueta, valor }: { etiqueta: string; valor: string | null | undefined }) {
  return (
    <div className="min-w-0 rounded-md border bg-card px-3 py-2">
      <dt className="text-xs text-muted-foreground">{etiqueta}</dt>
      <dd className="cifras mt-0.5 text-sm font-semibold">
        {valor ? formatearDinero(valor, 'USD') : <span className="text-muted-foreground">—</span>}
      </dd>
    </div>
  );
}

function FilaDiferencia({ tipo, diferencia }: { tipo: TipoDiferencia; diferencia?: Diferencia }) {
  const { titulo, formula } = ETIQUETA_DIFERENCIA[tipo];
  return (
    <li className="grid gap-x-4 gap-y-0.5 border-t py-2 first:border-t-0 sm:grid-cols-[9rem_8rem_1fr]">
      <p className="text-sm">
        <span className="font-medium">{titulo}</span>{' '}
        <span className="text-xs text-muted-foreground">{formula}</span>
      </p>
      <p className="cifras text-sm font-semibold">
        {diferencia ? `USD ${conSigno(diferencia.montoUsd)}` : '—'}
      </p>
      <div className="min-w-0 text-sm">
        {!diferencia ? (
          <span className="text-muted-foreground">Aún no se registra.</span>
        ) : diferencia.motivo || diferencia.comentario ? (
          <>
            {diferencia.motivo ? (
              <p>
                <span className="text-muted-foreground">Motivo: </span>
                {diferencia.motivo.nombre}
              </p>
            ) : null}
            {diferencia.comentario ? (
              <p className="break-words whitespace-pre-line">{diferencia.comentario}</p>
            ) : null}
          </>
        ) : (
          <span className="text-muted-foreground">Sin diferencia que justificar.</span>
        )}
      </div>
    </li>
  );
}

/** Regla R3: plazo de valorización desde la culminación del servicio. */
function Plazo({ montos }: { montos: ValorizacionActual['servicio'] }) {
  if (!montos?.culminadoEn) {
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <ClockIcon aria-hidden="true" className="size-4" />
        El plazo de 12 h corre desde la culminación del servicio, que aún no se registra.
      </p>
    );
  }
  if (montos.valorizadoEn) {
    return montos.fueraDePlazo ? (
      <p className="flex items-center gap-2 text-sm font-medium text-error">
        <CircleAlertIcon aria-hidden="true" className="size-4" />
        Valorizado fuera de plazo el {formatearFechaHora(montos.valorizadoEn)} (culminado el{' '}
        {formatearFechaHora(montos.culminadoEn)}).
      </p>
    ) : (
      <p className="flex items-center gap-2 text-sm font-medium text-exito">
        <CheckCircle2Icon aria-hidden="true" className="size-4" />
        Valorizado a tiempo el {formatearFechaHora(montos.valorizadoEn)} (culminado el{' '}
        {formatearFechaHora(montos.culminadoEn)}).
      </p>
    );
  }
  return (
    <p
      className={`flex items-center gap-2 text-sm font-medium ${montos.fueraDePlazo ? 'text-error' : 'text-advertencia'}`}
    >
      <ClockIcon aria-hidden="true" className="size-4" />
      {montos.fueraDePlazo ? 'Fuera de plazo: ' : 'Pendiente de valorizar: '}
      culminado el {formatearFechaHora(montos.culminadoEn)} Se cuenta al enviar a validación.
    </p>
  );
}

function LineaDeTiempo({
  versiones,
  actual,
  codigoActa,
  servicioId,
  operar,
}: {
  versiones: ResumenVersion[];
  servicioId: number;
  operar: boolean;
  actual: ValorizacionActual;
  codigoActa?: string;
}) {
  return (
    <ol className="relative flex flex-col gap-5 before:absolute before:top-1.5 before:bottom-1.5 before:left-[3px] before:w-px before:bg-border">
      {versiones.map((version) => {
        const esActual = version.id === actual.id;
        const validador =
          version.validadoPor?.nombre ?? (esActual ? actual.validadoPor?.nombre : undefined);
        return (
          <li key={version.id} className="relative pl-5">
            <span
              aria-hidden="true"
              className="absolute top-1.5 left-0 size-[7px] rounded-full bg-muted-foreground"
            />
            <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
              Versión {version.numero}
              {version.numero === 1 ? (
                <span className="text-xs font-normal text-muted-foreground">(prevalorización)</span>
              ) : null}
              <EstadoVersionBadge estado={version.estado} />
            </p>
            <dl className="mt-1 grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs sm:grid-cols-4 lg:grid-cols-2">
              <div>
                <dt className="text-muted-foreground">Ingreso (sin IGV)</dt>
                <dd className="cifras text-sm">{formatearDinero(version.ingresoUsd, 'USD')}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Total con IGV</dt>
                <dd className="cifras text-sm">{formatearDinero(version.totalUsd, 'USD')}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Creada</dt>
                <dd className="cifras">{formatearFechaHora(version.creadoEn)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Cerrada</dt>
                <dd className="cifras">{formatearFechaHora(version.cerradoEn)}</dd>
              </div>
            </dl>
            {version.validadoEn ? (
              <p className="mt-1 flex items-center gap-1 text-xs text-exito">
                <ShieldCheckIcon aria-hidden="true" className="size-3.5" />
                Validada el {formatearFechaHora(version.validadoEn)}
                {validador ? ` por ${validador}` : ''}
              </p>
            ) : null}
            {version.comentario ? (
              <p className="mt-1 text-sm break-words whitespace-pre-line">
                <span className="text-muted-foreground">Observación: </span>
                {version.comentario}
              </p>
            ) : null}
            <BotonesDescarga
              className="mt-2"
              tamano="xs"
              version={{
                id: version.id,
                numero: version.numero,
                estado: version.estado,
                numeroCotizacion: actual.numeroCotizacion,
              }}
              codigoActa={codigoActa}
            />
            {operar ? <BotonEliminarVersion servicioId={servicioId} version={version} /> : null}
          </li>
        );
      })}
    </ol>
  );
}

// ───────────── Pestaña ─────────────

export function PestanaValorizacion({ servicioId }: { servicioId: number }) {
  const { usuario } = useAuth();
  const operar = puedeOperar(usuario?.rol);
  const coordinacion = puedeValidar(usuario?.rol);
  const navigate = useNavigate();
  const consulta = useValorizacion(servicioId);
  const servicio = useServicio(servicioId);
  const [dialogo, setDialogo] = useState<DialogoAbierto>(null);

  const codigoActa = servicio.data?.codigoActa;
  const anulado = Boolean(servicio.data?.anuladoEn);
  const enlacePrevalorizacion = {
    to: '/servicios/$servicioId/prevalorizacion',
    params: { servicioId: String(servicioId) },
  } as const;

  if (consulta.isLoading) {
    return (
      <section aria-label="Valorización" aria-busy="true" className="flex flex-col gap-3">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-40 w-full" />
      </section>
    );
  }

  if (consulta.isError) {
    return (
      <section aria-label="Valorización">
        <div role="alert" className="rounded-md bg-error-fondo px-4 py-3 text-sm text-error">
          {mensajeDeError(consulta.error)}
        </div>
      </section>
    );
  }

  const v = consulta.data ?? null;
  if (!v) {
    return (
      <section
        aria-label="Valorización"
        className="flex flex-col items-center gap-2 rounded-md border bg-card border-dashed px-6 py-12 text-center"
      >
        <ReceiptTextIcon aria-hidden="true" className="size-6 text-muted-foreground" />
        <p className="font-medium">Este servicio aún no tiene prevalorización</p>
        <p className="max-w-[55ch] text-sm text-muted-foreground">
          La valorización parte de la prevalorización (versión 1). Cuando se cierre como preliminar,
          aquí verás sus versiones, montos y diferencias.
        </p>
        {operar && !anulado ? (
          <Button asChild size="sm" className="mt-2">
            <Link {...enlacePrevalorizacion}>Ir a la prevalorización</Link>
          </Button>
        ) : null}
      </section>
    );
  }

  const versiones = resumenDe(v);
  const montos = v.servicio;
  const diferencias: Diferencia[] = v.diferencias ?? [];
  const hayPreliminar = versiones.some((x) => x.estado === 'PRELIMINAR');
  const abierta = versiones.find((x) => ESTADOS_ABIERTOS.includes(x.estado));
  const conPresentado = Boolean(montos?.montoPresentado);
  const puedeNuevaVersion = operar && hayPreliminar && !abierta && !conPresentado && !anulado;
  const enActualizacion = ESTADOS_ACTUALIZACION.includes(v.estado);
  const tieneFinal = Boolean(montos?.montoFinal);
  const tienePresentado = Boolean(montos?.montoPresentado);
  const tieneAprobado = Boolean(montos?.montoAprobado);
  // REQ-058: líneas que vienen del registro diario de los días trabajados.
  const lineasRegistro = (v.lineas ?? []).filter((l) => l.origen === 'REGISTRO_DIARIO');

  return (
    <section aria-label="Valorización" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="flex flex-wrap items-center gap-2 text-base font-semibold">
            Versión {v.numero} <EstadoVersionBadge estado={v.estado} />
          </h2>
          <p className="text-sm text-muted-foreground">
            {v.numeroCotizacion ? `Cotización ${v.numeroCotizacion} · ` : ''}
            Ingreso {formatearDinero(v.ingresoUsd, 'USD')} sin IGV
          </p>
        </div>
        <div
          role="toolbar"
          aria-label="Acciones de la valorización"
          className="flex flex-wrap gap-2"
        >
          {operar && v.estado === 'BORRADOR' ? (
            <Button asChild variant="outline" size="sm">
              <Link {...enlacePrevalorizacion}>
                <PencilIcon aria-hidden="true" />
                Continuar prevalorización
              </Link>
            </Button>
          ) : null}
          {operar && enActualizacion ? (
            <>
              <Button asChild variant="outline" size="sm">
                <Link {...enlacePrevalorizacion}>
                  <PencilIcon aria-hidden="true" />
                  Editar versión {v.numero}
                </Link>
              </Button>
              <Button variant="principal" size="sm" onClick={() => setDialogo('enviar')}>
                <SendIcon aria-hidden="true" />
                Enviar a validación
              </Button>
            </>
          ) : null}
          {coordinacion && v.estado === 'POR_VALIDAR' ? (
            <>
              <Button variant="outline" size="sm" onClick={() => setDialogo('observar')}>
                <MessageSquareWarningIcon aria-hidden="true" />
                Observar
              </Button>
              <Button variant="principal" size="sm" onClick={() => setDialogo('validar')}>
                <ShieldCheckIcon aria-hidden="true" />
                Validar
              </Button>
            </>
          ) : null}
          {puedeNuevaVersion ? (
            <Button size="sm" onClick={() => setDialogo('nueva')}>
              <FilePlus2Icon aria-hidden="true" />
              Nueva versión
            </Button>
          ) : null}
        </div>
      </div>

      {v.estado === 'POR_VALIDAR' && !coordinacion ? (
        <p
          role="status"
          className="rounded-md bg-advertencia-fondo px-4 py-3 text-sm text-advertencia"
        >
          La versión {v.numero} espera la validación de Coordinación.
        </p>
      ) : null}
      {v.estado === 'OBSERVADA' && v.comentario ? (
        <div role="status" className="rounded-md bg-error-fondo px-4 py-3 text-sm text-error">
          <p className="font-medium">Coordinación observó la versión {v.numero}.</p>
          <p className="break-words whitespace-pre-line">{v.comentario}</p>
        </div>
      ) : null}
      {hayPreliminar && !abierta && conPresentado && operar ? (
        <p className="text-sm text-muted-foreground">
          El servicio ya tiene monto presentado: la valorización final no se puede reabrir.
        </p>
      ) : null}

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(18rem,26rem)]">
        <div className="flex min-w-0 flex-col gap-4">
          <Bloque
            titulo="Resumen de control"
            descripcion="Montos en USD sin IGV. Los calcula y guarda el servidor."
          >
            {montos?.paraRevision ? (
              <p className="inline-flex w-fit items-center gap-1.5 rounded-sm bg-advertencia-fondo px-2 py-1 text-xs font-medium text-advertencia">
                <CircleAlertIcon aria-hidden="true" className="size-3.5" />
                Para revisión: la diferencia entre preliminar y final supera la tolerancia
              </p>
            ) : null}
            <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Monto etiqueta="Preliminar" valor={montos?.montoPreliminar} />
              <Monto etiqueta="Final" valor={montos?.montoFinal} />
              <Monto etiqueta="Presentado" valor={montos?.montoPresentado} />
              <Monto etiqueta="Aprobado" valor={montos?.montoAprobado} />
            </dl>
            {operar ? (
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!tieneFinal || tieneAprobado || anulado}
                  title={
                    !tieneFinal
                      ? 'Requiere la valorización FINAL validada por Coordinación (regla R4)'
                      : tieneAprobado
                        ? 'Ya hay monto aprobado; el presentado no se puede cambiar'
                        : undefined
                  }
                  onClick={() => setDialogo('presentado')}
                >
                  Registrar monto presentado
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!tienePresentado || anulado}
                  title={!tienePresentado ? 'Primero registra el monto presentado' : undefined}
                  onClick={() => setDialogo('aprobado')}
                >
                  Registrar monto aprobado
                </Button>
              </div>
            ) : null}
          </Bloque>

          {/* REQ-068: acta de liquidación y datos de cobro de Solgas. */}
          <LiquidacionSolgas servicioId={servicioId} operar={operar} />

          <Bloque
            titulo="Diferencias"
            descripcion="Toda diferencia distinta de cero lleva motivo y comentario (regla R5)."
          >
            <ul className="rounded-md border bg-card px-3">
              {TIPOS_DIFERENCIA.map((tipo) => (
                <FilaDiferencia
                  key={tipo}
                  tipo={tipo}
                  diferencia={diferencias.find((d) => d.tipo === tipo)}
                />
              ))}
            </ul>
          </Bloque>

          {lineasRegistro.length > 0 ? (
            <Bloque
              titulo={`Registro diario en la versión ${v.numero}`}
              descripcion="Lo gastado en los días trabajados (pestaña Ejecución). Precio = costo × factor de la versión."
            >
              <LineasRegistroDiario lineas={lineasRegistro} />
            </Bloque>
          ) : null}

          <Bloque titulo="Plazo de valorización (12 h)">
            <Plazo montos={montos} />
          </Bloque>
        </div>

        <Bloque
          titulo="Versiones"
          descripcion="Cada cambio después de la preliminar crea una versión nueva."
        >
          <LineaDeTiempo
            versiones={versiones}
            actual={v}
            codigoActa={codigoActa}
            servicioId={servicioId}
            operar={operar && !anulado}
          />
        </Bloque>
      </div>

      {versiones.length >= 2 ? (
        <CompararVersiones servicioId={servicioId} versiones={versiones} />
      ) : null}

      {dialogo === 'nueva' ? (
        <DialogoNuevaVersion
          servicioId={servicioId}
          onCerrar={() => setDialogo(null)}
          onCreada={() => void navigate(enlacePrevalorizacion)}
        />
      ) : null}
      {dialogo === 'enviar' ? (
        <DialogoEnviarValidacion
          servicioId={servicioId}
          version={v}
          onCerrar={() => setDialogo(null)}
        />
      ) : null}
      {dialogo === 'validar' ? (
        <DialogoValidar
          servicioId={servicioId}
          version={v}
          montoPreliminar={montos?.montoPreliminar ?? null}
          onCerrar={() => setDialogo(null)}
        />
      ) : null}
      {dialogo === 'observar' ? (
        <DialogoObservar servicioId={servicioId} version={v} onCerrar={() => setDialogo(null)} />
      ) : null}
      {dialogo === 'presentado' && montos?.montoFinal ? (
        <DialogoMonto
          servicioId={servicioId}
          tipo="presentado"
          montoBase={montos.montoFinal}
          onCerrar={() => setDialogo(null)}
        />
      ) : null}
      {dialogo === 'aprobado' && montos?.montoPresentado ? (
        <DialogoMonto
          servicioId={servicioId}
          tipo="aprobado"
          montoBase={montos.montoPresentado}
          onCerrar={() => setDialogo(null)}
        />
      ) : null}
    </section>
  );
}
