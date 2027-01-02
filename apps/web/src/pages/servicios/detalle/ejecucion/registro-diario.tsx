import {
  cobrablePorDefecto,
  CONCEPTOS_GASTO_SUGERIDOS,
  type EstadoDia,
  NOMBRE_ESTADO_DIA,
  NOMBRE_TIPO_GASTO,
  TIPOS_GASTO_DIA,
  type TipoGastoDia,
} from '@citec/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import {
  BanIcon,
  CalendarCheckIcon,
  CalendarClockIcon,
  CalendarDaysIcon,
  CircleCheckIcon,
  FlagIcon,
  type LucideIcon,
  PlayIcon,
  PlusIcon,
} from 'lucide-react';
import { type ReactNode, useEffect, useMemo, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { Seccion } from '@/components/seccion';
import { MotivoDialog } from '@/components/motivo-dialog';
import { BuscadorOpciones } from '@/components/buscador-opciones';
import {
  BarraAcciones,
  FORMULARIO_PANTALLA,
  PantallaFormulario,
  SeccionFormulario,
} from '@/components/pantalla-formulario';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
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
import { useCatalogoItems } from '@/lib/datos';
import { textoHorarioDia } from '@/lib/dias';
import {
  esDecimalPositivo,
  formatearCantidad,
  formatearMonto,
  refrescarServicio,
  useArchivosServicio,
} from '@/lib/ejecucion';
import { formatearFechaHora } from '@/lib/formato';
import {
  anularGasto,
  type DiaRegistro,
  type GastoDia,
  registrarGasto,
  textoCambioValorizacion,
  useGastosAsociados,
  useMaterialesActivos,
  usePerfilesActivos,
  usePersonalActivo,
  useRegistroDiario,
  type DatosGasto,
} from '@/lib/registro-diario';
import { cn } from '@/lib/utils';
import {
  ADJUNTO_VACIO,
  archivosDisponibles,
  BotonDescargar,
  CamposAdjunto,
  Casilla,
  ErrorRaiz,
  esquemaAdjunto,
  useResolverAdjunto,
  validarAdjunto,
} from './comun';
import { DialogoRegistro, type ServicioConEjecucion } from './inicio-culminacion';

/**
 * Registro diario de ejecución (REQ-058): línea de tiempo de los días de trabajo. Por cada día,
 * iniciar y cerrar (con lo realizado y las horas ejecutadas) y lo gastado: horas-hombre,
 * movilización, repuestos, grúa y otros. Al cerrar el día, lo gastado entra a la valorización.
 * Nada se borra: un gasto se anula con motivo.
 */

/** Estados del servicio desde los que se inicia o cierra un día (coincide con la API). */
const ESTADOS_EJECUTABLES = ['PROGRAMADO', 'REPROGRAMADO'];
const DIAS_VIGENTES: EstadoDia[] = ['PROGRAMADO', 'EN_CURSO', 'EJECUTADO'];
const NINGUNO = 'ninguno';

const PRESENTACION_DIA: Record<EstadoDia, { icono: LucideIcon; clases: string; punto: string }> = {
  PROGRAMADO: {
    icono: CalendarCheckIcon,
    clases: 'bg-estado-programado-fondo text-estado-programado-texto',
    punto: 'border-2 border-estado-programado bg-background',
  },
  EN_CURSO: {
    icono: PlayIcon,
    clases: 'bg-advertencia-fondo text-advertencia',
    punto: 'bg-advertencia',
  },
  EJECUTADO: {
    icono: CircleCheckIcon,
    clases: 'bg-estado-ejecutado-fondo text-estado-ejecutado-texto',
    punto: 'bg-estado-ejecutado',
  },
  REPROGRAMADO: {
    icono: CalendarClockIcon,
    clases: 'border bg-background text-muted-foreground',
    punto: 'border border-muted-foreground bg-background',
  },
  ANULADO: {
    icono: BanIcon,
    clases: 'border bg-background text-muted-foreground',
    punto: 'border border-muted-foreground bg-background',
  },
};

function EstadoDiaBadge({ estado }: { estado: EstadoDia }) {
  const { icono: Icono, clases } = PRESENTACION_DIA[estado];
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-sm px-2 py-1 text-xs leading-none font-semibold whitespace-nowrap',
        clases,
      )}
    >
      <Icono aria-hidden="true" className="size-3" />
      {NOMBRE_ESTADO_DIA[estado]}
    </span>
  );
}

const fmtHora = new Intl.DateTimeFormat('es-PE', {
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'America/Lima',
});
const fmtDiaLima = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' });

/** Cierre del día: solo la hora si es el mismo día del inicio (hora de Lima). */
function textoCierre(inicio: string | null, fin: string): string {
  const mismoDia =
    inicio !== null && fmtDiaLima.format(new Date(inicio)) === fmtDiaLima.format(new Date(fin));
  return mismoDia ? fmtHora.format(new Date(fin)) : formatearFechaHora(fin);
}

const fmtDia = new Intl.DateTimeFormat('es-PE', {
  weekday: 'short',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  timeZone: 'UTC',
});

/** «vie., 20/11/2026» (las fechas de día llegan a medianoche UTC). */
const textoFecha = (iso: string) => fmtDia.format(new Date(`${iso.slice(0, 10)}T00:00:00.000Z`));

/** «S/ 380.00 · USD 290.00» con los totales por moneda (texto de la API). */
function textoTotales(totales: DiaRegistro['costoTotal']): string | null {
  const partes = [
    totales.PEN ? `S/ ${formatearMonto(totales.PEN)}` : null,
    totales.USD ? `USD ${formatearMonto(totales.USD)}` : null,
  ].filter(Boolean);
  return partes.length > 0 ? partes.join(' · ') : null;
}

/** Símbolo de moneda para las columnas de costo. */
const simbolo = (moneda: 'USD' | 'PEN') => (moneda === 'PEN' ? 'S/' : 'USD');

/** Persona, perfil o material del gasto, debajo de la descripción. */
function detalleGasto(gasto: GastoDia): string | null {
  if (gasto.tipo === 'HORAS_HOMBRE') {
    return gasto.perfil ? `Perfil ${gasto.perfil.nombre}` : null;
  }
  if (gasto.tipo === 'REPUESTO' && gasto.material) return `Material ${gasto.material.codigo}`;
  return gasto.tipoOtro?.nombre ?? null;
}

// ───────────── Bloque ─────────────

type Dialogo =
  | { tipo: 'inicio' | 'culminacion'; dia: DiaRegistro }
  | { tipo: 'gasto'; dia: DiaRegistro }
  | { tipo: 'anular'; gasto: GastoDia; dia: DiaRegistro };

export function RegistroDiario({
  servicio,
  operar,
}: {
  servicio: ServicioConEjecucion;
  operar: boolean;
}) {
  const queryClient = useQueryClient();
  const consulta = useRegistroDiario(servicio.id);
  const [dialogo, setDialogo] = useState<Dialogo | null>(null);
  const dias = consulta.data ?? [];
  const vigentes = dias.filter((d) => DIAS_VIGENTES.includes(d.estado));
  const anulado = servicio.anuladoEn !== null;
  const ejecutable =
    !anulado &&
    ESTADOS_EJECUTABLES.includes(servicio.estado) &&
    (servicio.cuadrillaId !== null || Boolean(servicio.cuadrillaArmada));
  // El día que se trabaja ahora: el que está en curso o, si ninguno, el primero programado.
  const actual =
    vigentes.find((d) => d.estado === 'EN_CURSO') ??
    vigentes.find((d) => d.estado === 'PROGRAMADO') ??
    null;

  async function confirmarAnulacion(motivo: string) {
    if (dialogo?.tipo !== 'anular') return;
    try {
      const resultado = await anularGasto(servicio.id, dialogo.gasto.id, motivo);
      toast.success('Gasto anulado', {
        description: textoCambioValorizacion(resultado.valorizacion) ?? undefined,
      });
    } catch (error) {
      toast.error(mensajeDeError(error));
      throw error;
    }
    await refrescarServicio(queryClient, servicio.id);
  }

  return (
    <Seccion
      titulo="Registro diario"
      descripcion="Por cada día trabajado, lo realizado y lo gastado. Al cerrar el día, lo gastado entra a la valorización; las horas-hombre y la movilización se cobran."
    >
      {consulta.isError ? (
        <ErrorRaiz>{mensajeDeError(consulta.error)}</ErrorRaiz>
      ) : consulta.isLoading ? (
        <Skeleton className="h-32 w-full" />
      ) : dias.length === 0 ? (
        <div className="flex flex-col items-center gap-1 rounded-md border bg-card border-dashed px-4 py-6 text-center text-sm text-muted-foreground">
          <CalendarDaysIcon aria-hidden="true" className="size-5" />
          El servicio aún no tiene días de trabajo. Al programarlo, aquí se registra cada día.
        </div>
      ) : (
        <ol aria-label="Días de trabajo" className="flex flex-col">
          {dias.map((dia, indice) => (
            <DiaItem
              key={dia.id}
              dia={dia}
              total={vigentes.length}
              ultimo={indice === dias.length - 1}
              acciones={
                operar ? (
                  <AccionesDia
                    dia={dia}
                    esActual={ejecutable && actual?.id === dia.id}
                    admiteGastos={!anulado && ['EN_CURSO', 'EJECUTADO'].includes(dia.estado)}
                    total={vigentes.length}
                    onAbrir={(tipo) => setDialogo({ tipo, dia })}
                  />
                ) : null
              }
              onAnular={
                operar && !anulado ? (gasto) => setDialogo({ tipo: 'anular', gasto, dia }) : null
              }
            />
          ))}
        </ol>
      )}

      {dialogo?.tipo === 'inicio' || dialogo?.tipo === 'culminacion' ? (
        <DialogoRegistro
          key={`${dialogo.tipo}-${dialogo.dia.id}`}
          modo={dialogo.tipo}
          servicio={servicio}
          dia={{
            numero: dialogo.dia.numero,
            total: vigentes.length,
            inicioReal: dialogo.dia.inicioReal,
          }}
          onCerrar={() => setDialogo(null)}
        />
      ) : null}
      {dialogo?.tipo === 'gasto' ? (
        <FormularioGasto
          key={dialogo.dia.id}
          servicioId={servicio.id}
          dia={dialogo.dia}
          onCerrar={() => setDialogo(null)}
        />
      ) : null}
      <MotivoDialog
        abierto={dialogo?.tipo === 'anular'}
        onAbiertoChange={(abierto) => (abierto ? undefined : setDialogo(null))}
        titulo="Anular gasto"
        descripcion={
          dialogo?.tipo === 'anular'
            ? `«${dialogo.gasto.descripcion}» del día ${dialogo.dia.numero}. No se borra: queda anulado y, si ya estaba en la valorización abierta, su línea pasa a no realizada.`
            : undefined
        }
        etiqueta="Motivo de la anulación"
        onConfirmar={confirmarAnulacion}
      />
    </Seccion>
  );
}

function AccionesDia({
  dia,
  esActual,
  admiteGastos,
  total,
  onAbrir,
}: {
  dia: DiaRegistro;
  esActual: boolean;
  admiteGastos: boolean;
  total: number;
  onAbrir: (tipo: 'inicio' | 'culminacion' | 'gasto') => void;
}) {
  const ultimo = dia.numero === total;
  return (
    <>
      {admiteGastos ? (
        <Button size="sm" variant="outline" onClick={() => onAbrir('gasto')}>
          <PlusIcon aria-hidden="true" />
          Registrar gasto
        </Button>
      ) : null}
      {esActual && dia.estado === 'PROGRAMADO' ? (
        <Button size="sm" variant="principal" onClick={() => onAbrir('inicio')}>
          <PlayIcon aria-hidden="true" />
          Iniciar día {dia.numero}
        </Button>
      ) : null}
      {esActual && dia.estado === 'EN_CURSO' ? (
        <Button size="sm" variant="principal" onClick={() => onAbrir('culminacion')}>
          <FlagIcon aria-hidden="true" />
          {ultimo && total > 1 ? `Cerrar último día` : `Cerrar día ${dia.numero}`}
        </Button>
      ) : null}
    </>
  );
}

// ───────────── Día ─────────────

function DiaItem({
  dia,
  total,
  ultimo,
  acciones,
  onAnular,
}: {
  dia: DiaRegistro;
  total: number;
  ultimo: boolean;
  acciones: ReactNode;
  onAnular: ((gasto: GastoDia) => void) | null;
}) {
  const vigente = DIAS_VIGENTES.includes(dia.estado);
  const tituloId = `dia-${dia.id}`;
  const totales = textoTotales(dia.costoTotal);
  // REQ-080: los turnos del día y la cuadrilla que lo trabaja.
  const horario = [
    textoHorarioDia(dia, 'Sin horario'),
    dia.cuadrilla
      ? `Cuadrilla ${dia.cuadrilla.nombre ?? dia.cuadrilla.codigo}`
      : dia.armada
        ? 'Cuadrilla armada'
        : null,
    dia.vehiculo ? `Vehículo ${dia.vehiculo.placa}` : null,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <li
      aria-labelledby={tituloId}
      className="relative grid grid-cols-[1rem_minmax(0,1fr)] gap-x-3 pb-6 last:pb-0"
    >
      {/* Riel de la línea de tiempo: punto por estado y trazo hacia el día siguiente. */}
      <span aria-hidden="true" className="relative flex justify-center pt-1.5">
        <span className={cn('size-2.5 rounded-full', PRESENTACION_DIA[dia.estado].punto)} />
        {!ultimo ? <span className="absolute top-5 bottom-[-0.25rem] w-px bg-border" /> : null}
      </span>

      <div className={cn('flex min-w-0 flex-col gap-3', !vigente && 'text-muted-foreground')}>
        <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
          <div className="min-w-0">
            <h3 id={tituloId} className="flex flex-wrap items-center gap-2 text-sm font-medium">
              {vigente ? `Día ${dia.numero} de ${total}` : 'Día fuera del plan'}
              <span className="cifras font-normal text-muted-foreground">
                {textoFecha(dia.fecha)}
              </span>
              <EstadoDiaBadge estado={dia.estado} />
            </h3>
            <p className="cifras mt-0.5 text-xs text-muted-foreground">
              {horario}
              {dia.horasEstimadas ? ` · ${formatearCantidad(dia.horasEstimadas)} h estimadas` : ''}
            </p>
          </div>
          {acciones ? <div className="flex flex-wrap gap-2">{acciones}</div> : null}
        </header>

        {!vigente && dia.motivoAnulacion ? (
          <p className="text-sm">Motivo: {dia.motivoAnulacion}</p>
        ) : null}

        {dia.estado === 'EJECUTADO' || dia.estado === 'EN_CURSO' ? (
          <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[minmax(0,2fr)_repeat(2,minmax(0,1fr))]">
            <div className="min-w-0">
              <dt className="text-xs text-muted-foreground">Lo realizado</dt>
              <dd className="mt-0.5 break-words whitespace-pre-line">
                {dia.realizado ?? (
                  <span className="text-muted-foreground">
                    {dia.estado === 'EN_CURSO' ? 'Se registra al cerrar el día.' : '—'}
                  </span>
                )}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Inicio y cierre</dt>
              <dd className="cifras mt-0.5">
                {formatearFechaHora(dia.inicioReal)}
                {dia.finReal ? ` – ${textoCierre(dia.inicioReal, dia.finReal)}` : ''}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Horas ejecutadas</dt>
              <dd className="cifras mt-0.5">
                {dia.horasEjecutadas ? `${formatearCantidad(dia.horasEjecutadas)} h` : '—'}
                {dia.cerradoPor ? (
                  <span className="block font-sans text-xs text-muted-foreground">
                    Cerró {dia.cerradoPor.nombre}
                  </span>
                ) : null}
              </dd>
            </div>
          </dl>
        ) : null}

        {dia.gastos.length > 0 ? (
          <TablaGastos dia={dia} onAnular={onAnular} />
        ) : vigente && dia.estado !== 'PROGRAMADO' ? (
          <p className="text-sm text-muted-foreground">Sin gastos registrados en este día.</p>
        ) : null}

        {totales ? (
          <p className="text-sm">
            <span className="text-muted-foreground">Costo del día: </span>
            <span className="cifras font-medium">{totales}</span>
          </p>
        ) : null}
      </div>
    </li>
  );
}

function TablaGastos({
  dia,
  onAnular,
}: {
  dia: DiaRegistro;
  onAnular: ((gasto: GastoDia) => void) | null;
}) {
  return (
    <Table>
      <caption className="sr-only">Gastos del día {dia.numero}</caption>
      <TableHeader>
        <TableRow>
          <TableHead>Tipo</TableHead>
          <TableHead>Detalle</TableHead>
          <TableHead className="text-right">Cantidad</TableHead>
          <TableHead className="text-right">Costo unit.</TableHead>
          <TableHead className="text-right">Costo</TableHead>
          <TableHead>Se cobra</TableHead>
          <TableHead>Valorización</TableHead>
          <TableHead>
            <span className="sr-only">Acciones</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {dia.gastos.map((gasto) => {
          const anulado = gasto.anuladoEn !== null;
          const descripcionId = `gasto-${gasto.id}`;
          const detalle = detalleGasto(gasto);
          return (
            <TableRow key={gasto.id} className={cn(anulado && 'text-muted-foreground')}>
              <TableCell className="whitespace-nowrap">{NOMBRE_TIPO_GASTO[gasto.tipo]}</TableCell>
              <TableCell className="min-w-56 whitespace-normal">
                <p id={descripcionId} className={cn(anulado && 'line-through')}>
                  {gasto.descripcion}
                </p>
                {gasto.desdeCampo ? (
                  <Badge variant="outline" className="my-0.5">
                    Registrado desde campo
                  </Badge>
                ) : null}
                <p className="text-xs text-muted-foreground">
                  {[detalle, gasto.creadoPor?.nombre, formatearFechaHora(gasto.creadoEn)]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
                {gasto.archivo ? (
                  <BotonDescargar archivo={gasto.archivo} className="mt-1 max-w-48" />
                ) : null}
                {anulado ? (
                  <p className="mt-0.5 text-xs">
                    Anulado el {formatearFechaHora(gasto.anuladoEn)}
                    {gasto.motivoAnulacion ? `: ${gasto.motivoAnulacion}` : ''}
                  </p>
                ) : null}
              </TableCell>
              <TableCell className="cifras text-right whitespace-nowrap">
                {formatearCantidad(gasto.cantidad)}
                {gasto.unidad ? ` ${gasto.unidad}` : ''}
              </TableCell>
              <TableCell className="cifras text-right whitespace-nowrap">
                {simbolo(gasto.moneda)} {formatearMonto(gasto.costoUnitario)}
              </TableCell>
              <TableCell
                className={cn('cifras text-right whitespace-nowrap', anulado && 'line-through')}
              >
                {simbolo(gasto.moneda)} {formatearMonto(gasto.costoTotal)}
              </TableCell>
              <TableCell>{gasto.cobrable ? 'Sí' : 'No'}</TableCell>
              <TableCell className="whitespace-nowrap">
                {gasto.lineas.length > 0 ? (
                  <span className="cifras">
                    {gasto.lineas
                      .map(
                        (l) =>
                          `v${l.version.numero}${l.realizada === false ? ' (no realizada)' : ''}`,
                      )
                      .join(', ')}
                  </span>
                ) : (
                  <span className="text-muted-foreground">
                    {dia.estado === 'EJECUTADO' ? 'En la próxima versión' : 'Al cerrar el día'}
                  </span>
                )}
              </TableCell>
              <TableCell>
                {onAnular && !anulado ? (
                  <div className="flex justify-end">
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      className="text-destructive hover:text-destructive"
                      aria-describedby={descripcionId}
                      onClick={() => onAnular(gasto)}
                    >
                      <BanIcon aria-hidden="true" />
                      Anular
                    </Button>
                  </div>
                ) : null}
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

// ───────────── Registrar gasto ─────────────

/** `true` si el decimal (texto) es mayor que 24, sin pasar por float. */
function pasaDe24(texto: string): boolean {
  const [entero = '0', fraccion = ''] = texto.trim().split('.');
  const horas = Number(entero);
  return horas > 24 || (horas === 24 && /[1-9]/.test(fraccion));
}

/** Costo unitario con hasta 4 decimales (texto, sin float); vacío permitido. */
const esCostoValido = (texto: string) => /^\d{1,10}(\.\d{1,4})?$/.test(texto.trim());

const esquemaGasto = z
  .object({
    tipo: z.enum(TIPOS_GASTO_DIA),
    personaId: z.string(),
    perfilId: z.string(),
    materialId: z.string(),
    tipoOtroId: z.string(),
    descripcion: z.string().trim().max(300, 'Máximo 300 caracteres'),
    unidad: z.string().trim().max(20, 'Máximo 20 caracteres'),
    cantidad: z.string().trim(),
    costoUnitario: z.string().trim(),
    moneda: z.enum(['PEN', 'USD']),
    cobrable: z.boolean(),
    sustento: esquemaAdjunto,
  })
  .superRefine((v, ctx) => {
    const error = (path: string, message: string) =>
      ctx.addIssue({ code: 'custom', path: [path], message });
    if (!esDecimalPositivo(v.cantidad)) {
      error(
        'cantidad',
        v.tipo === 'HORAS_HOMBRE'
          ? 'Indica las horas (mayor que cero, hasta 4 decimales)'
          : 'La cantidad debe ser mayor que cero (hasta 4 decimales)',
      );
    }
    if (v.tipo === 'HORAS_HOMBRE') {
      if (v.perfilId === NINGUNO) error('perfilId', 'Elige el perfil de mano de obra');
      if (esDecimalPositivo(v.cantidad) && pasaDe24(v.cantidad)) {
        error('cantidad', 'Las horas de una persona no pasan de 24 por día');
      }
    }
    if (v.tipo === 'REPUESTO' && v.materialId === NINGUNO) error('materialId', 'Elige el material');
    const manual = v.tipo === 'MOVILIZACION' || v.tipo === 'GRUA' || v.tipo === 'OTRO';
    if (manual) {
      if (!v.descripcion) error('descripcion', 'Indica la descripción');
      if (!esDecimalPositivo(v.costoUnitario)) {
        error('costoUnitario', 'Indica el costo unitario (mayor que cero, hasta 4 decimales)');
      }
    } else if (v.costoUnitario && !esCostoValido(v.costoUnitario)) {
      error('costoUnitario', 'Costo no válido (hasta 4 decimales, con punto)');
    }
    validarAdjunto(v.sustento, ctx, {
      obligatorio: false,
      faltante: '',
      prefijo: 'sustento',
    });
  });
type ValoresGasto = z.infer<typeof esquemaGasto>;

const VACIO: ValoresGasto = {
  tipo: 'HORAS_HOMBRE',
  personaId: NINGUNO,
  perfilId: NINGUNO,
  materialId: NINGUNO,
  tipoOtroId: NINGUNO,
  descripcion: '',
  unidad: '',
  cantidad: '',
  costoUnitario: '',
  moneda: 'PEN',
  cobrable: true,
  sustento: ADJUNTO_VACIO,
};

/** Unidad sugerida para lo que se registra a mano. */
const UNIDAD_SUGERIDA: Partial<Record<TipoGastoDia, string>> = {
  MOVILIZACION: 'VIAJE',
  GRUA: 'SERVICIO',
  OTRO: 'GLB',
};

function FormularioGasto({
  servicioId,
  dia,
  onCerrar,
}: {
  servicioId: number;
  dia: DiaRegistro;
  onCerrar: () => void;
}) {
  const queryClient = useQueryClient();
  const resolverAdjunto = useResolverAdjunto(servicioId);
  const [error, setError] = useState<string | null>(null);
  const form = useForm<ValoresGasto>({ resolver: zodResolver(esquemaGasto), defaultValues: VACIO });
  const enviando = form.formState.isSubmitting;
  const tipo = useWatch({ control: form.control, name: 'tipo' });
  const personaId = useWatch({ control: form.control, name: 'personaId' });
  const materialId = useWatch({ control: form.control, name: 'materialId' });

  const perfiles = usePerfilesActivos(tipo === 'HORAS_HOMBRE');
  const personas = usePersonalActivo(tipo === 'HORAS_HOMBRE');
  const previstos = (useGastosAsociados(servicioId).data ?? []).filter((g) => g.previsto);
  const [previstoId, setPrevistoId] = useState(NINGUNO);
  const materiales = useMaterialesActivos(tipo === 'REPUESTO');
  const tiposOtro = useCatalogoItems('TIPO_OTRO');
  const archivos = useArchivosServicio(servicioId);
  const material = materiales.data?.find((m) => String(m.id) === materialId);
  const opcionesMaterial = useMemo(
    () =>
      (materiales.data ?? []).map((m) => ({
        valor: String(m.id),
        etiqueta: `${m.codigo} · ${m.descripcion}`,
      })),
    [materiales.data],
  );
  const manual = tipo === 'MOVILIZACION' || tipo === 'GRUA' || tipo === 'OTRO';

  // Al cambiar el tipo o el material se propone si se cobra (se puede cambiar).
  useEffect(() => {
    form.setValue('cobrable', cobrablePorDefecto(tipo, material?.facturable));
  }, [tipo, material?.facturable, form]);

  // La persona propone su perfil de mano de obra.
  useEffect(() => {
    const persona = personas.data?.find((p) => String(p.id) === personaId);
    if (persona?.perfilManoObraId) form.setValue('perfilId', String(persona.perfilManoObraId));
  }, [personaId, personas.data, form]);

  function cambiarTipo(nuevo: TipoGastoDia) {
    form.reset({ ...VACIO, tipo: nuevo, unidad: UNIDAD_SUGERIDA[nuevo] ?? '' });
    setPrevistoId(NINGUNO);
    setError(null);
  }

  /** REQ-140: propone los datos del gasto previsto; se corrige lo que haya cambiado. */
  function traerPrevisto(elegido: string) {
    const previsto = previstos.find((g) => String(g.id) === elegido);
    if (!previsto) return cambiarTipo(tipo);
    const nuevo = previsto.codigoTipo ?? 'OTRO';
    form.reset({
      ...VACIO,
      tipo: nuevo,
      descripcion: previsto.concepto,
      unidad: UNIDAD_SUGERIDA[nuevo] ?? '',
      cantidad: '1',
      costoUnitario: previsto.montoEstimado ?? '',
      moneda: previsto.moneda,
    });
    setPrevistoId(elegido);
    setError(null);
  }

  async function enviar(v: ValoresGasto) {
    setError(null);
    try {
      const sustento = await resolverAdjunto(v.sustento);
      const id = (valor: string) => (valor === NINGUNO ? undefined : Number(valor));
      const datos: DatosGasto = {
        tipo: v.tipo,
        cantidad: v.cantidad,
        cobrable: v.cobrable,
        archivoId: sustento?.id,
        previstoId: id(previstoId),
        descripcion: v.descripcion || undefined,
      };
      if (v.tipo === 'HORAS_HOMBRE') {
        datos.personaId = id(v.personaId);
        datos.perfilId = id(v.perfilId);
      } else if (v.tipo === 'REPUESTO') {
        datos.materialId = id(v.materialId);
        if (v.costoUnitario) {
          datos.costoUnitario = v.costoUnitario;
          datos.moneda = v.moneda;
        }
      } else {
        datos.tipoOtroId = id(v.tipoOtroId);
        datos.unidad = v.unidad || undefined;
        datos.costoUnitario = v.costoUnitario;
        datos.moneda = v.moneda;
      }
      const resultado = await registrarGasto(servicioId, dia.id, datos);
      toast.success('Gasto registrado', {
        description: textoCambioValorizacion(resultado.valorizacion) ?? undefined,
      });
      await Promise.all([
        refrescarServicio(queryClient, servicioId),
        queryClient.invalidateQueries({ queryKey: ['gastos'] }),
      ]);
      onCerrar();
    } catch (causa) {
      setError(mensajeDeError(causa));
    }
  }

  return (
    <PantallaFormulario
      titulo="Registrar gasto"
      descripcion={
        dia.estado === 'EJECUTADO'
          ? 'El día ya está cerrado: el gasto entra de inmediato a la valorización abierta.'
          : 'Entra a la valorización al cerrar el día.'
      }
      datos={
        <p className="text-sm">
          Día {dia.numero} · <strong className="cifras">{textoFecha(dia.fecha)}</strong>
        </p>
      }
      onCerrar={onCerrar}
      bloqueado={enviando}
    >
      <Form {...form}>
        <form
          onSubmit={(evento) => void form.handleSubmit(enviar)(evento)}
          noValidate
          className={FORMULARIO_PANTALLA}
        >
          <div className="grid w-full max-w-6xl items-start gap-5 xl:grid-cols-2">
            <div className="flex min-w-0 flex-col gap-5">
              <SeccionFormulario titulo="Qué se gastó">
                {previstos.length > 0 ? (
                  <div className="grid gap-2">
                    <Label htmlFor="gasto-previsto">Traer de un gasto previsto</Label>
                    <Select value={previstoId} onValueChange={traerPrevisto} disabled={enviando}>
                      <SelectTrigger
                        id="gasto-previsto"
                        aria-describedby="gasto-previsto-ayuda"
                        className="w-full"
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={NINGUNO}>Ninguno: es un gasto nuevo</SelectItem>
                        {previstos.map((g) => (
                          <SelectItem key={g.id} value={String(g.id)}>
                            {g.concepto} · {simbolo(g.moneda)} {formatearMonto(g.montoEstimado)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <p id="gasto-previsto-ayuda" className="text-sm text-muted-foreground">
                      Corrige lo que haya cambiado. El previsto pasa a ser este gasto y conserva su
                      depósito.
                    </p>
                  </div>
                ) : null}

                <fieldset className="flex min-w-0 flex-col gap-2">
                  <legend className="mb-1 text-sm font-medium">Tipo de gasto</legend>
                  <div className="flex flex-wrap gap-x-5 gap-y-2">
                    {TIPOS_GASTO_DIA.map((t) => (
                      <label key={t} className="flex items-center gap-2 text-sm">
                        <input
                          type="radio"
                          name="tipo"
                          value={t}
                          checked={tipo === t}
                          disabled={enviando}
                          onChange={() => cambiarTipo(t)}
                          className="size-4 accent-primary"
                        />
                        {NOMBRE_TIPO_GASTO[t]}
                      </label>
                    ))}
                  </div>
                </fieldset>

                {tipo === 'HORAS_HOMBRE' ? (
                  <>
                    <FormField
                      control={form.control}
                      name="personaId"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Persona</FormLabel>
                          <Select
                            value={field.value}
                            onValueChange={field.onChange}
                            disabled={enviando}
                          >
                            <FormControl>
                              <SelectTrigger className="w-full">
                                <SelectValue />
                              </SelectTrigger>
                            </FormControl>
                            <SelectContent>
                              <SelectItem value={NINGUNO}>Sin indicar</SelectItem>
                              {(personas.data ?? []).map((p) => (
                                <SelectItem key={p.id} value={String(p.id)}>
                                  {p.nombres} {p.apellidos}
                                  {p.base ? ` · ${p.base.codigo}` : ''}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          <FormDescription>Opcional. Si tiene perfil, se propone.</FormDescription>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="perfilId"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Perfil de mano de obra</FormLabel>
                          <Select
                            value={field.value}
                            onValueChange={field.onChange}
                            disabled={enviando}
                          >
                            <FormControl>
                              <SelectTrigger ref={field.ref} className="w-full">
                                <SelectValue placeholder="Elige el perfil" />
                              </SelectTrigger>
                            </FormControl>
                            <SelectContent>
                              <SelectItem value={NINGUNO} disabled>
                                Elige el perfil
                              </SelectItem>
                              {(perfiles.data ?? []).map((p) => (
                                <SelectItem key={p.id} value={String(p.id)}>
                                  {p.nombre} · {simbolo(p.moneda)} {formatearMonto(p.costo)} por{' '}
                                  {p.unidad}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          <FormDescription>
                            El costo del perfil queda congelado en el gasto.
                          </FormDescription>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </>
                ) : null}

                {tipo === 'REPUESTO' ? (
                  <FormField
                    control={form.control}
                    name="materialId"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Material</FormLabel>
                        {/* REQ-095: se escribe y la lista se acota al código o la descripción. */}
                        <FormControl>
                          <BuscadorOpciones
                            ref={field.ref}
                            opciones={opcionesMaterial}
                            valor={field.value === NINGUNO ? null : field.value}
                            onCambiar={(valor) => field.onChange(valor ?? NINGUNO)}
                            onBlur={field.onBlur}
                            disabled={enviando}
                            placeholder={
                              materiales.isLoading
                                ? 'Cargando materiales…'
                                : 'Busca por código o descripción'
                            }
                            textoVacio="Ningún material coincide con lo escrito."
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                ) : null}

                {manual ? (
                  <FormField
                    control={form.control}
                    name="descripcion"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Descripción</FormLabel>
                        <FormControl>
                          <Input
                            maxLength={300}
                            required
                            disabled={enviando}
                            list={tipo === 'OTRO' ? 'gasto-conceptos-sugeridos' : undefined}
                            {...field}
                          />
                        </FormControl>
                        {tipo === 'OTRO' ? (
                          <>
                            <datalist id="gasto-conceptos-sugeridos">
                              {CONCEPTOS_GASTO_SUGERIDOS.map((concepto) => (
                                <option key={concepto} value={concepto} />
                              ))}
                            </datalist>
                            <FormDescription>Elige uno de la lista o escribe otro.</FormDescription>
                          </>
                        ) : null}
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                ) : null}

                {tipo === 'GRUA' || tipo === 'OTRO' ? (
                  <FormField
                    control={form.control}
                    name="tipoOtroId"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Tipo de «otro»</FormLabel>
                        <Select
                          value={field.value}
                          onValueChange={field.onChange}
                          disabled={enviando}
                        >
                          <FormControl>
                            <SelectTrigger className="w-full">
                              <SelectValue />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            <SelectItem value={NINGUNO}>Sin indicar</SelectItem>
                            {(tiposOtro.data ?? []).map((t) => (
                              <SelectItem key={t.id} value={String(t.id)}>
                                {t.nombre}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                ) : null}
              </SeccionFormulario>

              <SeccionFormulario
                titulo={tipo === 'HORAS_HOMBRE' ? 'Tiempo trabajado' : 'Cantidad y costo'}
              >
                <div className="grid gap-4 sm:grid-cols-2">
                  <FormField
                    control={form.control}
                    name="cantidad"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{tipo === 'HORAS_HOMBRE' ? 'Horas' : 'Cantidad'}</FormLabel>
                        <FormControl>
                          <Input
                            inputMode="decimal"
                            autoComplete="off"
                            required
                            className="cifras"
                            disabled={enviando}
                            {...field}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  {manual ? (
                    <FormField
                      control={form.control}
                      name="unidad"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Unidad</FormLabel>
                          <FormControl>
                            <Input
                              maxLength={20}
                              autoComplete="off"
                              disabled={enviando}
                              {...field}
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  ) : null}
                  {tipo !== 'HORAS_HOMBRE' ? (
                    <FormField
                      control={form.control}
                      name="moneda"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Moneda</FormLabel>
                          <Select
                            value={field.value}
                            onValueChange={field.onChange}
                            disabled={enviando || previstoId !== NINGUNO}
                          >
                            <FormControl>
                              <SelectTrigger className="w-full">
                                <SelectValue />
                              </SelectTrigger>
                            </FormControl>
                            <SelectContent>
                              <SelectItem value="PEN">Soles (S/)</SelectItem>
                              <SelectItem value="USD">Dólares (USD)</SelectItem>
                            </SelectContent>
                          </Select>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  ) : null}

                  {tipo !== 'HORAS_HOMBRE' ? (
                    <FormField
                      control={form.control}
                      name="costoUnitario"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Costo unitario</FormLabel>
                          <FormControl>
                            <Input
                              inputMode="decimal"
                              autoComplete="off"
                              className="cifras"
                              required={manual}
                              disabled={enviando}
                              {...field}
                            />
                          </FormControl>
                          <FormDescription>
                            {tipo === 'REPUESTO'
                              ? 'Opcional. Vacío: el precio vigente del material en la fecha del día.'
                              : 'Costo para CITEC. El precio al cliente es costo × factor de la versión.'}
                          </FormDescription>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  ) : null}
                </div>
              </SeccionFormulario>
            </div>

            <div className="flex min-w-0 flex-col gap-5">
              <SeccionFormulario titulo="Cobro">
                <FormField
                  control={form.control}
                  name="cobrable"
                  render={({ field }) => (
                    <FormItem>
                      <Casilla
                        etiqueta="Se cobra a Solgas"
                        marcada={field.value}
                        onCambiar={field.onChange}
                        disabled={enviando}
                      />
                      <FormDescription>
                        Horas-hombre y movilización se cobran; la grúa y los otros requieren la
                        aprobación de Solgas.
                      </FormDescription>
                    </FormItem>
                  )}
                />
              </SeccionFormulario>

              <CamposAdjunto
                enPantalla
                prefijo="sustento"
                leyenda="Sustento (opcional)"
                ayuda="Boleta, guía o foto. Queda en los documentos del servicio."
                disponibles={archivosDisponibles(archivos.data)}
                disabled={enviando}
              />
            </div>
          </div>

          <ErrorRaiz enPantalla>{error}</ErrorRaiz>
          <BarraAcciones enviando={enviando} textoConfirmar="Registrar gasto" />
        </form>
      </Form>
    </PantallaFormulario>
  );
}
