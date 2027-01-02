import { Link } from '@tanstack/react-router';
import {
  franjaLibre,
  lunesDeSemana,
  MOTIVOS_FUERA_DEL_PLAN,
  type RevisionFila,
  revisarPlanSemanal,
  sumarDias,
  TEXTO_FUERA_DEL_PLAN,
  textoMaterialDelPlan,
} from '@citec/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  CircleAlertIcon,
  LoaderCircleIcon,
  TriangleAlertIcon,
} from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { RiesgoBadge } from '@/components/estado-badge';
import { PageHeader } from '@/components/page-header';
import { SelectorBase } from '@/components/selector-base';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { api, mensajeDeError } from '@/lib/api';
import { useFiltroBase } from '@/lib/bases';
import {
  type Base,
  type FilaPlanPropuesta,
  type PlanSemanal,
  type ResultadoPlanConfirmado,
  type ServicioPlanSemanal,
  usePlanSemanal,
} from '@/lib/datos';
import { formatearFecha, hoyISO } from '@/lib/formato';
import { cn } from '@/lib/utils';

/**
 * Plan semanal propuesto (REQ-115): el sistema reparte los pendientes de la base entre sus
 * cuadrillas y explica por qué; el analista cambia el día, la cuadrilla o el horario, o quita
 * servicios, y recién al confirmar se programan. Las reglas están en `@citec/shared`.
 */

const nServicios = (n: number) => `${n} ${n === 1 ? 'servicio' : 'servicios'}`;

type Ajuste = Partial<Pick<FilaPlanPropuesta, 'fecha' | 'cuadrillaId' | 'horaInicio' | 'horaFin'>>;

interface Fila {
  servicioId: number;
  servicio: ServicioPlanSemanal;
  razones: string[];
  material: FilaPlanPropuesta['material'];
  fecha: string;
  cuadrillaId: number;
  horaInicio: string;
  horaFin: string;
  /** El analista cambió el día, la cuadrilla o el horario propuesto. */
  ajustada: boolean;
}

// ───────────── Tabla ─────────────

function EnlaceServicio({ servicio }: { servicio: ServicioPlanSemanal }) {
  return (
    <Link
      to="/servicios/$servicioId"
      params={{ servicioId: String(servicio.id) }}
      className="cifras font-medium break-all text-primary underline-offset-2 hover:underline"
    >
      {servicio.codigoActa}
    </Link>
  );
}

function FilaDelPlan({
  fila,
  plan,
  incluida,
  revision,
  onIncluir,
  onAjustar,
}: {
  fila: Fila;
  plan: PlanSemanal;
  incluida: boolean;
  revision: RevisionFila | undefined;
  onIncluir: (incluir: boolean) => void;
  onAjustar: (cambio: Ajuste) => void;
}) {
  const { servicio } = fila;
  const mensajesId = useId();
  const errores = incluida ? (revision?.errores ?? []) : [];
  const avisos = incluida ? (revision?.avisos ?? []) : [];
  const describe = errores.length + avisos.length > 0 ? mensajesId : undefined;
  const acta = servicio.codigoActa;
  return (
    <tr className={cn('border-b align-top last:border-b-0', !incluida && 'bg-muted/40')}>
      <td className="py-3 pr-2 pl-3">
        <input
          type="checkbox"
          checked={incluida}
          onChange={(evento) => onIncluir(evento.target.checked)}
          aria-label={`Incluir ${acta}`}
          className="mt-0.5 size-4 accent-primary"
        />
      </td>
      <th scope="row" className="min-w-52 px-2 py-3 text-left font-normal">
        <div className={cn('flex flex-col items-start gap-0.5', !incluida && 'opacity-70')}>
          <EnlaceServicio servicio={servicio} />
          <span className="text-xs text-muted-foreground">
            <span className="cifras">{servicio.instalacion.numero}</span> ·{' '}
            {servicio.instalacion.razonSocial}
          </span>
          <span className="text-xs text-muted-foreground">
            {servicio.actividad.nombre}
            {servicio.zona ? ` · ${servicio.zona}` : ''}
          </span>
          {servicio.riesgo ? <RiesgoBadge riesgo={servicio.riesgo} className="mt-1" /> : null}
        </div>
      </th>
      <td className="min-w-48 px-2 py-3 text-xs text-muted-foreground">
        <ul className="flex flex-col gap-0.5">
          {fila.razones.map((razon) => (
            <li key={razon}>{razon}</li>
          ))}
          {fila.material.estado === 'FALTA' ? (
            <li className="flex items-start gap-1 font-medium text-advertencia">
              <TriangleAlertIcon aria-hidden="true" className="mt-0.5 size-3 shrink-0" />
              {textoMaterialDelPlan(fila.material)}
            </li>
          ) : (
            <li>{textoMaterialDelPlan(fila.material)}</li>
          )}
          {fila.ajustada ? <li className="font-medium text-foreground">Cambiado por ti</li> : null}
        </ul>
      </td>
      <td className="px-2 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <Input
            type="date"
            aria-label={`Día de ${acta}`}
            aria-invalid={errores.length > 0 || undefined}
            aria-describedby={describe}
            disabled={!incluida}
            min={servicio.fechaAsignacion}
            value={fila.fecha}
            onChange={(evento) => onAjustar({ fecha: evento.target.value })}
            className="cifras h-8 w-36 text-sm"
          />
          <Select
            value={String(fila.cuadrillaId)}
            onValueChange={(valor) => onAjustar({ cuadrillaId: Number(valor) })}
            disabled={!incluida}
          >
            <SelectTrigger size="sm" className="w-36" aria-label={`Cuadrilla de ${acta}`}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {plan.cuadrillas.map((cuadrilla) => (
                <SelectItem key={cuadrilla.id} value={String(cuadrilla.id)}>
                  {cuadrilla.codigo}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <span className="flex items-center gap-1">
            <Input
              type="time"
              aria-label={`Inicio de ${acta}`}
              aria-describedby={describe}
              disabled={!incluida}
              value={fila.horaInicio}
              onChange={(evento) => onAjustar({ horaInicio: evento.target.value })}
              className="cifras h-8 w-32 text-sm"
            />
            <span aria-hidden="true">–</span>
            <Input
              type="time"
              aria-label={`Fin de ${acta}`}
              aria-describedby={describe}
              disabled={!incluida}
              value={fila.horaFin}
              onChange={(evento) => onAjustar({ horaFin: evento.target.value })}
              className="cifras h-8 w-32 text-sm"
            />
          </span>
        </div>
        {describe ? (
          <ul id={mensajesId} className="mt-1.5 flex flex-col gap-0.5 text-xs">
            {errores.map((texto) => (
              <li key={texto} className="flex items-start gap-1 text-error">
                <CircleAlertIcon aria-hidden="true" className="mt-0.5 size-3 shrink-0" />
                {texto}
              </li>
            ))}
            {avisos.map((texto) => (
              <li key={texto} className="flex items-start gap-1 text-advertencia">
                <TriangleAlertIcon aria-hidden="true" className="mt-0.5 size-3 shrink-0" />
                {texto}
              </li>
            ))}
          </ul>
        ) : null}
      </td>
    </tr>
  );
}

// ───────────── Los que quedan fuera ─────────────

function FueraDelPlan({ plan }: { plan: PlanSemanal }) {
  const tituloId = useId();
  if (plan.fuera.length === 0) return null;
  return (
    <section aria-labelledby={tituloId}>
      <h2 id={tituloId} className="mb-2 text-base font-semibold">
        Fuera de la propuesta ({plan.fuera.length})
      </h2>
      <div className="flex flex-col divide-y sombra-tarjeta rounded-lg border bg-card">
        {MOTIVOS_FUERA_DEL_PLAN.map((motivo) => {
          const lista = plan.fuera.filter((f) => f.motivo === motivo);
          if (lista.length === 0) return null;
          const { titulo, explicacion } = TEXTO_FUERA_DEL_PLAN[motivo];
          return (
            <details key={motivo} className="px-4 py-3">
              <summary className="cursor-pointer text-sm">
                <span className="font-medium">{titulo}</span>{' '}
                <span className="text-muted-foreground">({lista.length})</span>
              </summary>
              <p className="mt-2 text-sm text-muted-foreground">{explicacion}</p>
              <ul className="mt-2 flex flex-col gap-1.5 text-sm">
                {lista.map(({ servicio }) => (
                  <li key={servicio.id}>
                    <EnlaceServicio servicio={servicio} />{' '}
                    <span className="text-xs text-muted-foreground">
                      {servicio.instalacion.razonSocial} ·{' '}
                      {servicio.fechaLimite
                        ? `límite ${formatearFecha(servicio.fechaLimite)}`
                        : 'sin fecha límite'}
                    </span>
                  </li>
                ))}
              </ul>
            </details>
          );
        })}
      </div>
    </section>
  );
}

// ───────────── Editor de la propuesta ─────────────

function EditorDelPlan({
  plan,
  onConfirmado,
}: {
  plan: PlanSemanal;
  onConfirmado: (resultado: ResultadoPlanConfirmado, plan: PlanSemanal) => void;
}) {
  const [ajustes, setAjustes] = useState<Record<number, Ajuste>>({});
  const [quitados, setQuitados] = useState<ReadonlySet<number>>(new Set());
  const [confirmando, setConfirmando] = useState(false);
  const [avisoErrores, setAvisoErrores] = useState(false);

  const filas = useMemo<Fila[]>(
    () =>
      plan.propuestos.map((p) => {
        const ajuste = ajustes[p.servicio.id];
        return { ...p, ...ajuste, servicioId: p.servicio.id, ajustada: ajuste !== undefined };
      }),
    [plan, ajustes],
  );
  const incluidas = filas.filter((f) => !quitados.has(f.servicioId));
  const revision = revisarPlanSemanal(
    incluidas,
    new Map(plan.propuestos.map((p) => [p.servicio.id, p.servicio])),
    plan.cuadrillas,
  );
  const conErrores = incluidas.filter((f) => revision.get(f.servicioId)!.errores.length > 0);
  const sinMaterial = incluidas.filter((f) => f.material.estado === 'FALTA').length;
  const conAvisos = incluidas.filter((f) => revision.get(f.servicioId)!.avisos.length > 0);

  const confirmar = useMutation({
    mutationFn: () =>
      api.post<ResultadoPlanConfirmado>('/programacion/plan-semanal', {
        servicios: incluidas.map(({ servicioId, fecha, cuadrillaId, horaInicio, horaFin }) => ({
          servicioId,
          fecha,
          cuadrillaId,
          horaInicio,
          horaFin,
        })),
      }),
    onSuccess: (resultado) => {
      setConfirmando(false);
      onConfirmado(resultado, plan);
    },
  });

  function ajustar(fila: Fila, cambio: Ajuste) {
    const nueva = { ...fila, ...cambio };
    let { horaInicio, horaFin } = nueva;
    // Al cambiar de día o de cuadrilla se busca su primera franja libre; si no hay, se avisa.
    if (cambio.fecha !== undefined || cambio.cuadrillaId !== undefined) {
      const cuadrilla = plan.cuadrillas.find((c) => c.id === nueva.cuadrillaId);
      const previos = cuadrilla?.ocupacion.find((o) => o.fecha === nueva.fecha)?.servicios ?? [];
      const otras = incluidas.filter(
        (o) =>
          o.servicioId !== fila.servicioId &&
          o.cuadrillaId === nueva.cuadrillaId &&
          o.fecha === nueva.fecha,
      );
      const libre = franjaLibre(plan.horario, cuadrilla?.capacidad ?? 0, [
        ...previos.flatMap((p) => p.turnos),
        ...otras,
      ]);
      if (libre) ({ horaInicio, horaFin } = libre);
    }
    setAjustes((actual) => ({
      ...actual,
      [fila.servicioId]: {
        fecha: nueva.fecha,
        cuadrillaId: nueva.cuadrillaId,
        horaInicio,
        horaFin,
      },
    }));
  }

  if (filas.length === 0) {
    return (
      <div className="sombra-tarjeta rounded-lg border bg-card px-4 py-10 text-center">
        <p className="text-sm font-medium">No hay servicios para proponer esta semana</p>
        <p className="mt-1 text-sm text-muted-foreground">
          {plan.cuadrillas.length === 0
            ? 'La base no tiene cuadrillas activas. Regístralas en Maestros.'
            : plan.dias.length === 0
              ? 'Ya no le quedan días laborables. Pasa a la semana siguiente.'
              : 'Abajo está por qué quedó fuera cada pendiente, si hay alguno.'}
        </p>
      </div>
    );
  }

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground" aria-live="polite">
          {incluidas.length} de {nServicios(filas.length)} en el plan
          {sinMaterial > 0 ? ` · ${sinMaterial} sin material suficiente` : ''}
          {conAvisos.length > 0 ? ` · ${conAvisos.length} con avisos` : ''}
          {conErrores.length > 0 ? ` · ${conErrores.length} por corregir` : ''}
        </p>
        <Button
          variant="principal"
          disabled={incluidas.length === 0}
          onClick={() => {
            setAvisoErrores(conErrores.length > 0);
            if (conErrores.length === 0) setConfirmando(true);
          }}
        >
          Programar {nServicios(incluidas.length)}
        </Button>
      </div>
      {avisoErrores && conErrores.length > 0 ? (
        <p role="alert" className="mb-3 rounded-md bg-error-fondo px-4 py-3 text-sm text-error">
          Corrige o quita antes de programar:{' '}
          {conErrores.map((f) => f.servicio.codigoActa).join(', ')}.
        </p>
      ) : null}
      <div
        role="region"
        aria-label="Plan propuesto"
        tabIndex={0}
        className="overflow-x-auto sombra-tarjeta rounded-lg border bg-card outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
      >
        <table className="w-full border-collapse text-sm">
          <caption className="sr-only">
            Servicios propuestos para la semana, por día. Puedes cambiar el día, la cuadrilla y el
            horario, o quitarlos.
          </caption>
          <thead className="text-left text-xs">
            <tr>
              <th scope="col" className="py-2 pr-2 pl-3 font-medium">
                <span className="sr-only">Incluir</span>
              </th>
              <th scope="col" className="px-2 py-2 font-medium">
                Servicio
              </th>
              <th scope="col" className="px-2 py-2 font-medium">
                Por qué
              </th>
              <th scope="col" className="px-2 py-2 font-medium">
                Día, cuadrilla y horario
              </th>
            </tr>
          </thead>
          <tbody>
            {filas.map((fila) => (
              <FilaDelPlan
                key={fila.servicioId}
                fila={fila}
                plan={plan}
                incluida={!quitados.has(fila.servicioId)}
                revision={revision.get(fila.servicioId)}
                onIncluir={(incluir) =>
                  setQuitados((actual) => {
                    const nuevos = new Set(actual);
                    if (incluir) nuevos.delete(fila.servicioId);
                    else nuevos.add(fila.servicioId);
                    return nuevos;
                  })
                }
                onAjustar={(cambio) => ajustar(fila, cambio)}
              />
            ))}
          </tbody>
        </table>
      </div>

      {confirmando ? (
        <Dialog
          open
          onOpenChange={(abierto) =>
            abierto || confirmar.isPending ? undefined : setConfirmando(false)
          }
        >
          <DialogContent>
            <DialogHeader>
              <DialogTitle>¿Programar {nServicios(incluidas.length)}?</DialogTitle>
              <DialogDescription>
                Cada uno queda programado por un día, con el personal y el vehículo de su cuadrilla.
                Los que necesiten más días se ajustan en su ficha.
                {conAvisos.length > 0
                  ? ` ${nServicios(conAvisos.length)} con avisos de capacidad u horario.`
                  : ''}
              </DialogDescription>
            </DialogHeader>
            {confirmar.isError ? (
              <p role="alert" className="text-sm text-error">
                {mensajeDeError(confirmar.error)}
              </p>
            ) : null}
            <DialogFooter>
              <Button
                variant="outline"
                disabled={confirmar.isPending}
                onClick={() => setConfirmando(false)}
              >
                Volver
              </Button>
              <Button disabled={confirmar.isPending} onClick={() => confirmar.mutate()}>
                {confirmar.isPending ? (
                  <LoaderCircleIcon aria-hidden="true" className="animate-spin" />
                ) : null}
                Programar
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : null}
    </div>
  );
}

// ───────────── Resultado ─────────────

interface MensajeResultado {
  acta: string;
  textos: string[];
}

function Resultado({
  rechazados,
  advertencias,
  onCerrar,
}: {
  rechazados: MensajeResultado[];
  advertencias: MensajeResultado[];
  onCerrar: () => void;
}) {
  const bloque = (titulo: string, lista: MensajeResultado[]) =>
    lista.length > 0 ? (
      <div>
        <p className="font-medium">{titulo}</p>
        <ul className="mt-1 flex flex-col gap-0.5">
          {lista.map(({ acta, textos }) => (
            <li key={acta}>
              <span className="cifras font-medium">{acta}</span>: {textos.join('. ')}
            </li>
          ))}
        </ul>
      </div>
    ) : null;
  return (
    <div
      role="status"
      className="mb-5 flex items-start justify-between gap-4 rounded-md bg-advertencia-fondo px-4 py-3 text-sm text-advertencia"
    >
      <div className="flex flex-col gap-3">
        {bloque('No se programaron', rechazados)}
        {bloque('Programados con avisos', advertencias)}
      </div>
      <Button variant="ghost" size="sm" onClick={onCerrar}>
        Cerrar
      </Button>
    </div>
  );
}

/** La propuesta de una base: sus servicios del plan y los que quedaron fuera. */
function PlanDeBase({
  base,
  semana,
  conTitulo,
}: {
  base: Base;
  semana: string | null;
  conTitulo: boolean;
}) {
  const queryClient = useQueryClient();
  const tituloId = useId();
  const [resultado, setResultado] = useState<{
    rechazados: MensajeResultado[];
    advertencias: MensajeResultado[];
  } | null>(null);
  const consulta = usePlanSemanal(base.id, semana);
  const plan = consulta.data;

  async function alConfirmar(respuesta: ResultadoPlanConfirmado, confirmado: PlanSemanal) {
    const actas = new Map(confirmado.propuestos.map((p) => [p.servicio.id, p.servicio.codigoActa]));
    const rechazados = respuesta.rechazados.map((r) => ({
      acta: actas.get(r.servicioId) ?? `N.º ${r.servicioId}`,
      textos: [r.mensaje],
    }));
    const advertencias = respuesta.programados
      .filter((p) => p.advertencias.length > 0)
      .map((p) => ({ acta: p.codigoActa, textos: p.advertencias }));
    setResultado(rechazados.length + advertencias.length > 0 ? { rechazados, advertencias } : null);
    const n = respuesta.programados.length;
    if (n > 0) toast.success(`${nServicios(n)} ${n === 1 ? 'programado' : 'programados'}`);
    else toast.error('No se programó ningún servicio');
    await Promise.all(
      ['programacion', 'servicios', 'servicio', 'alertas'].map((clave) =>
        queryClient.invalidateQueries({ queryKey: [clave] }),
      ),
    );
  }

  return (
    <section
      aria-labelledby={conTitulo ? tituloId : undefined}
      className={cn('flex flex-col gap-4', conTitulo && 'border-t pt-4')}
    >
      {conTitulo ? (
        <h2 id={tituloId} className="text-lg font-semibold">
          {base.nombre}
        </h2>
      ) : null}
      {resultado ? <Resultado {...resultado} onCerrar={() => setResultado(null)} /> : null}
      {consulta.isError ? (
        <div role="alert" className="rounded-md bg-error-fondo px-4 py-3 text-sm text-error">
          {mensajeDeError(consulta.error)}
        </div>
      ) : !plan ? (
        <Cargando />
      ) : (
        <div className="flex flex-col gap-6">
          {/* Una propuesta nueva empieza sin los ajustes de la anterior. */}
          <EditorDelPlan
            key={`${plan.semana.desde}-${consulta.dataUpdatedAt}`}
            plan={plan}
            onConfirmado={alConfirmar}
          />
          <FueraDelPlan plan={plan} />
        </div>
      )}
    </section>
  );
}

function Cargando() {
  return (
    <div role="status" aria-label="Armando la propuesta" className="flex flex-col gap-3">
      <Skeleton className="h-8 w-64" />
      <Skeleton className="h-64 w-full" />
    </div>
  );
}

// ───────────── Página ─────────────

export function PaginaPlanSemanal() {
  const { bases, elegida, mostradas, setBaseId } = useFiltroBase();
  // `null`: la que decide la API (la actual o, si ya no le quedan días, la siguiente).
  const [semana, setSemana] = useState<string | null>(null);
  // La semana que se ve es la misma en todas las bases: la dice el plan de la primera.
  const { data: plan } = usePlanSemanal(mostradas[0]?.id ?? null, semana);

  function cambiarSemana(dias: number) {
    if (plan) setSemana(sumarDias(plan.semana.desde, dias));
  }

  return (
    <>
      <PageHeader
        titulo="Plan semanal"
        descripcion="El sistema propone qué servicios pendientes atender en la semana, por fecha límite, prioridad, zona, capacidad y material. Nada se programa hasta que lo confirmes."
        acciones={
          bases.lista.length > 1 ? (
            <SelectorBase bases={bases.lista} elegida={elegida} onElegir={setBaseId} />
          ) : null
        }
      />

      {bases.isError ? (
        <div role="alert" className="rounded-md bg-error-fondo px-4 py-3 text-sm text-error">
          {mensajeDeError(bases.error)}
        </div>
      ) : bases.isLoading ? (
        <Cargando />
      ) : mostradas.length === 0 ? (
        <p className="text-sm text-muted-foreground">No tienes una base asignada.</p>
      ) : (
        <div className="flex flex-col gap-6">
          {plan ? (
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                aria-label="Semana anterior"
                disabled={plan.semana.desde <= lunesDeSemana(hoyISO())}
                onClick={() => cambiarSemana(-7)}
              >
                <ChevronLeftIcon aria-hidden="true" />
              </Button>
              <p className="cifras text-sm font-medium">
                Del {formatearFecha(plan.semana.desde)} al {formatearFecha(plan.semana.hasta)}
              </p>
              <Button
                variant="outline"
                size="sm"
                aria-label="Semana siguiente"
                onClick={() => cambiarSemana(7)}
              >
                <ChevronRightIcon aria-hidden="true" />
              </Button>
            </div>
          ) : null}
          {mostradas.map((base) => (
            <PlanDeBase
              key={base.id}
              base={base}
              semana={semana}
              conTitulo={mostradas.length > 1}
            />
          ))}
        </div>
      )}
    </>
  );
}
