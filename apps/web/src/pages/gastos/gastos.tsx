import {
  ACCION_A_FAVOR_DE,
  calcularRendicion,
  CONCEPTOS_GASTO_SUGERIDOS,
  DESCRIPCION_MODALIDAD_GASTO,
  ESTADOS_RENDICION,
  LARGO_RENDICION_GASTO,
  MODALIDADES_GASTO,
  NOMBRE_A_FAVOR_DE,
  NOMBRE_ESTADO_RENDICION,
  NOMBRE_MODALIDAD_GASTO,
  NOMBRE_TIPO_GASTO,
  TIPOS_GASTO_PREVISTO,
  type AFavorDe,
  type EstadoRendicion,
  type ModalidadGasto,
} from '@citec/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { DownloadIcon, LoaderCircleIcon, PlusIcon, Trash2Icon } from 'lucide-react';
import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { toast } from 'sonner';
import { BuscadorOpciones } from '@/components/buscador-opciones';
import { BuscadorServicio, type ServicioElegido } from '@/components/buscador-servicio';
import { MotivoDialog } from '@/components/motivo-dialog';
import { PageHeader } from '@/components/page-header';
import {
  BarraAcciones,
  FORMULARIO_PANTALLA,
  PantallaFormulario,
  SeccionFormulario,
} from '@/components/pantalla-formulario';
import { Badge } from '@/components/ui/badge';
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
import { Textarea } from '@/components/ui/textarea';
import { api, mensajeDeError } from '@/lib/api';
import { useBasesVisibles } from '@/lib/bases';
import { descargarArchivo } from '@/lib/archivos';
import {
  ACCEPT_ARCHIVOS,
  AYUDA_ARCHIVOS,
  descargarArchivoServicio,
  descargarComprobanteGasto,
  subirComprobanteGasto,
  validarArchivoCliente,
  type ComprobanteGasto,
} from '@/lib/ejecucion';
import { formatearDinero, formatearFecha, formatearMonto, hoyISO } from '@/lib/formato';
import { usePersonalActivo } from '@/lib/registro-diario';
import { cn } from '@/lib/utils';

interface ArchivoRef {
  id: number;
  nombreOriginal: string;
}

export interface Gasto {
  id: number;
  /** Viene del registro diario: el concepto y el monto se corrigen en el servicio. */
  deServicio: boolean;
  /** REQ-140: se anticipó y aún no se registra en un día del servicio. */
  previsto?: boolean;
  /** Lo que se había previsto, si el gasto del día viene de un previsto. */
  montoPrevisto?: string | null;
  /** Lo registró el líder desde la app de campo. */
  desdeCampo?: boolean;
  fecha: string;
  creadoEn: string;
  registradoPor: string | null;
  base: { id: number; codigo: string; nombre: string };
  servicio: {
    id: number;
    codigoActa: string;
    instalacion: string;
    cliente: string;
    /** Día del registro diario; null si se registró en el módulo. */
    dia: number | null;
  } | null;
  placa: string | null;
  tipo: string;
  concepto: string;
  detalle: string | null;
  cantidad: string | null;
  moneda: string;
  montoEstimado: string | null;
  responsable: { id: number; nombre: string } | null;
  modalidad: ModalidadGasto | null;
  montoDepositado: string | null;
  fechaDeposito: string | null;
  nombreAbonado: string | null;
  montoReal: string | null;
  diferencia: string | null;
  saldo: string | null;
  aFavorDe: AFavorDe | null;
  estado: EstadoRendicion;
  saldadoEn: string | null;
  observaciones: string | null;
  abono: ArchivoRef | null;
  sustento: ArchivoRef | null;
  saldoArchivo: ArchivoRef | null;
  sustentoDelServicio: ArchivoRef | null;
}

export interface TotalGastos {
  moneda: string;
  cantidad: number;
  estimado: string;
  depositado: string;
  gastado: string;
  porRendir: string;
  aFavorDelTrabajador: string;
  aFavorDeCitec: string;
}

interface PaginaGastos {
  total: number;
  pagina: number;
  porPagina: number;
  totales: TotalGastos[];
  datos: Gasto[];
}

const TODOS = '__todos__';
const SIN_VALOR = '__ninguno__';
const POR_PAGINA = 50;
const MONTO_VALIDO = /^\d{1,12}(\.\d{1,2})?$/;
const LISTA_CONCEPTOS = 'gastos-conceptos-sugeridos';

const CAMPOS = [
  'servicioId',
  'responsableId',
  'modalidad',
  'montoDepositado',
  'fechaDeposito',
  'nombreAbonado',
  'montoReal',
  'saldadoEn',
  'observaciones',
  'concepto',
  'detalle',
  'montoEstimado',
] as const;
type Campo = (typeof CAMPOS)[number];
type Valores = Record<Campo, string>;

function valoresDe(gasto: Gasto): Valores {
  return {
    servicioId: gasto.servicio ? String(gasto.servicio.id) : '',
    responsableId: gasto.responsable ? String(gasto.responsable.id) : '',
    modalidad: gasto.modalidad ?? '',
    montoDepositado: gasto.montoDepositado ?? '',
    fechaDeposito: gasto.fechaDeposito ?? '',
    nombreAbonado: gasto.nombreAbonado ?? '',
    montoReal: gasto.montoReal ?? '',
    saldadoEn: gasto.saldadoEn ?? '',
    observaciones: gasto.observaciones ?? '',
    concepto: gasto.deServicio ? '' : gasto.concepto,
    detalle: gasto.detalle ?? '',
    montoEstimado: gasto.deServicio ? '' : (gasto.montoEstimado ?? ''),
  };
}

/** Solo lo que cambió: el vacío viaja como `null` para borrar el dato. */
export function cambiosDe(antes: Valores, ahora: Valores): Record<string, string | number | null> {
  const cambios: Record<string, string | number | null> = {};
  for (const campo of CAMPOS) {
    const valor = ahora[campo].trim();
    if (valor === antes[campo].trim()) continue;
    cambios[campo] =
      valor === ''
        ? null
        : campo === 'responsableId' || campo === 'servicioId'
          ? Number(valor)
          : valor;
  }
  return cambios;
}

function MarcaPrevisto({ className }: { className?: string }) {
  return (
    <Badge variant="outline" className={cn('font-normal', className)}>
      Previsto
    </Badge>
  );
}

function EstadoGasto({ estado }: { estado: EstadoRendicion }) {
  return (
    <Badge
      variant={estado === 'SALDADO' ? 'secondary' : 'outline'}
      className={cn(
        'font-normal',
        estado === 'POR_SALDAR' && 'border-advertencia text-foreground',
        estado === 'SIN_SUSTENTO' && 'text-muted-foreground',
      )}
    >
      {NOMBRE_ESTADO_RENDICION[estado]}
    </Badge>
  );
}

/** «A favor de…» con lo que toca hacer; nunca solo color. */
function TextoSaldo({ aFavorDe, saldado }: { aFavorDe: AFavorDe | null; saldado: boolean }) {
  if (!aFavorDe) return <>—</>;
  return (
    <>
      {NOMBRE_A_FAVOR_DE[aFavorDe]}
      {saldado ? null : (
        <span className="block text-xs text-muted-foreground">{ACCION_A_FAVOR_DE[aFavorDe]}</span>
      )}
    </>
  );
}

function Dato({ etiqueta, children }: { etiqueta: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{etiqueta}</dt>
      <dd className="text-sm break-words">{children || '—'}</dd>
    </div>
  );
}

function Campo({
  etiqueta,
  ayuda,
  children,
  id,
}: {
  etiqueta: string;
  ayuda?: string;
  id: string;
  children: ReactNode;
}) {
  return (
    <div className="grid content-start gap-1.5">
      <Label htmlFor={id}>{etiqueta}</Label>
      {children}
      {ayuda ? <p className="text-xs text-muted-foreground">{ayuda}</p> : null}
    </div>
  );
}

function SelectorModalidad({
  id,
  valor,
  onCambio,
}: {
  id: string;
  valor: string;
  onCambio: (valor: string) => void;
}) {
  return (
    <Select
      value={valor === '' ? SIN_VALOR : valor}
      onValueChange={(nuevo) => onCambio(nuevo === SIN_VALOR ? '' : nuevo)}
    >
      <SelectTrigger id={id} className="w-full">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={SIN_VALOR}>Sin registrar</SelectItem>
        {MODALIDADES_GASTO.map((modalidad) => (
          <SelectItem key={modalidad} value={modalidad}>
            {NOMBRE_MODALIDAD_GASTO[modalidad]}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function ConceptosSugeridos() {
  return (
    <datalist id={LISTA_CONCEPTOS}>
      {CONCEPTOS_GASTO_SUGERIDOS.map((concepto) => (
        <option key={concepto} value={concepto} />
      ))}
    </datalist>
  );
}

function useOpcionesPersonal(actual?: { id: number; nombre: string } | null) {
  const personal = usePersonalActivo();
  const opciones = (personal.data ?? []).map((p) => ({
    valor: String(p.id),
    etiqueta: `${p.nombres} ${p.apellidos}`.trim(),
  }));
  if (actual && !opciones.some((o) => o.valor === String(actual.id))) {
    opciones.push({ valor: String(actual.id), etiqueta: actual.nombre });
  }
  return opciones;
}

/** Comprobante de la rendición: se sube al elegirlo; el anterior queda anulado, no borrado. */
function CampoComprobante({
  gasto,
  tipo,
  etiqueta,
  actual,
  onSubido,
}: {
  gasto: Gasto;
  tipo: ComprobanteGasto;
  etiqueta: string;
  actual: ArchivoRef | null;
  onSubido: (gasto: Gasto) => void;
}) {
  const id = useId();
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const [subiendo, setSubiendo] = useState(false);

  async function subir(archivo: File | null, limpiar: () => void) {
    if (!archivo) return;
    const invalido = validarArchivoCliente(archivo);
    if (invalido) {
      setError(invalido);
      limpiar();
      return;
    }
    setError(null);
    setSubiendo(true);
    try {
      const actualizado = await subirComprobanteGasto<Gasto>(gasto.id, tipo, archivo);
      toast.success('Archivo adjuntado');
      await queryClient.invalidateQueries({ queryKey: ['gastos'] });
      onSubido(actualizado);
    } catch (fallo) {
      setError(mensajeDeError(fallo));
    } finally {
      setSubiendo(false);
      limpiar();
    }
  }

  return (
    <div className="grid content-start gap-1.5 sm:col-span-2">
      <Label htmlFor={id}>{etiqueta}</Label>
      {actual ? (
        <p className="text-sm break-words">
          <Button
            type="button"
            variant="link"
            className="h-auto p-0 text-left whitespace-normal"
            onClick={() =>
              descargarComprobanteGasto(gasto.id, tipo, actual.nombreOriginal).catch((fallo) =>
                toast.error(mensajeDeError(fallo)),
              )
            }
          >
            {actual.nombreOriginal}
          </Button>
        </p>
      ) : null}
      <Input
        id={id}
        type="file"
        accept={ACCEPT_ARCHIVOS}
        disabled={subiendo}
        aria-invalid={error ? true : undefined}
        aria-describedby={`${id}-ayuda`}
        onChange={(evento) => {
          const entrada = evento.target;
          void subir(entrada.files?.[0] ?? null, () => {
            entrada.value = '';
          });
        }}
      />
      <p
        id={`${id}-ayuda`}
        role={error ? 'alert' : undefined}
        className={cn('text-xs break-words', error ? 'text-error' : 'text-muted-foreground')}
      >
        {error ??
          (subiendo
            ? 'Subiendo…'
            : actual
              ? `Elige otro archivo para reemplazarlo. ${AYUDA_ARCHIVOS}`
              : AYUDA_ARCHIVOS)}
      </p>
    </div>
  );
}

/** Rendición de un gasto. Sigue abierta después de guardar, con los datos ya guardados. */
function PantallaRendicion({
  gasto,
  onGuardado,
  onEliminar,
  onCerrar,
}: {
  gasto: Gasto;
  onGuardado: (gasto: Gasto) => void;
  onEliminar: () => void;
  onCerrar: () => void;
}) {
  const id = useId();
  const queryClient = useQueryClient();
  const iniciales = valoresDe(gasto);
  const [valores, setValores] = useState<Valores>(iniciales);
  const [error, setError] = useState<string | null>(null);
  const [servicio, setServicio] = useState<ServicioElegido | null>(gasto.servicio);
  const personal = useOpcionesPersonal(gasto.responsable);

  const restablecer = () => {
    setValores(iniciales);
    setServicio(gasto.servicio);
    setError(null);
  };
  // Al guardar, los campos parten de lo guardado; adjuntar un archivo no toca lo que se escribe.
  const guardados = JSON.stringify(iniciales);
  const [partida, setPartida] = useState(guardados);
  if (partida !== guardados) {
    setPartida(guardados);
    restablecer();
  }

  const cambiar = (campo: Campo) => (valor: string) =>
    setValores((v) => ({ ...v, [campo]: valor }));
  const entrada = (campo: Campo) => ({
    id: `${id}-${campo}`,
    value: valores[campo],
    onChange: (evento: { target: { value: string } }) => cambiar(campo)(evento.target.value),
  });

  const cambios = cambiosDe(iniciales, valores);
  const hayCambios = Object.keys(cambios).length > 0;

  const mutacion = useMutation({
    mutationFn: () => api.patch<Gasto>(`/gastos/${gasto.id}`, cambios),
    onSuccess: async (guardado) => {
      toast.success('Gasto guardado');
      await queryClient.invalidateQueries({ queryKey: ['gastos'] });
      onGuardado(guardado);
      // «60» se guarda como «60.00»: se muestra lo guardado y no queda como un cambio pendiente.
      setValores(valoresDe(guardado));
    },
    onError: (fallo) => setError(mensajeDeError(fallo)),
  });

  const montos: [Campo, string][] = [
    ['montoEstimado', 'El monto estimado'],
    ['montoDepositado', 'El monto depositado'],
    ['montoReal', 'El monto gastado'],
  ];

  function fallar(campo: Campo, mensaje: string) {
    setError(mensaje);
    document.getElementById(`${id}-${campo}`)?.focus();
  }

  function enviar(evento: FormEvent) {
    evento.preventDefault();
    setError(null);
    for (const [campo, nombre] of montos) {
      const valor = valores[campo].trim();
      if (valor !== '' && !MONTO_VALIDO.test(valor)) {
        fallar(campo, `${nombre} debe ser un número con hasta 2 decimales, por ejemplo 125.50`);
        return;
      }
    }
    if (!gasto.deServicio) {
      if (valores.concepto.trim().length < 2) return fallar('concepto', 'Indica el concepto');
      if (valores.montoEstimado.trim() === '') {
        return fallar('montoEstimado', 'Indica el monto estimado');
      }
      if (gasto.previsto && valores.servicioId === '') {
        return fallar('servicioId', 'Un gasto previsto necesita su servicio');
      }
      if (valores.responsableId === '' && !gasto.previsto) {
        return fallar('responsableId', 'El gasto necesita un responsable');
      }
    }
    if (valores.saldadoEn !== '' && valores.montoReal.trim() === '') {
      return fallar(
        'montoReal',
        'Registra primero el monto realmente gastado: sin él no hay diferencia que saldar',
      );
    }
    mutacion.mutate();
  }

  // La diferencia se recalcula mientras se escribe, con la misma regla del servidor.
  const montoValido = (valor: string) => (MONTO_VALIDO.test(valor.trim()) ? valor.trim() : null);
  const rendicion = calcularRendicion({
    montoDepositado: montoValido(valores.montoDepositado),
    montoReal: montoValido(valores.montoReal),
    saldadoEn: valores.saldadoEn || null,
  });
  const hoy = hoyISO();

  const enviando = mutacion.isPending;

  return (
    <PantallaFormulario
      titulo={gasto.concepto}
      descripcion={`${formatearFecha(gasto.fecha)} · ${gasto.responsable?.nombre ?? 'Sin responsable'}`}
      datos={
        <>
          <EstadoGasto estado={gasto.estado} />
          <Button
            type="button"
            variant="outline"
            className="text-error hover:border-error hover:bg-error-fondo hover:text-error"
            disabled={enviando}
            onClick={onEliminar}
          >
            <Trash2Icon aria-hidden="true" />
            Eliminar gasto
          </Button>
        </>
      }
      onCerrar={onCerrar}
      bloqueado={enviando}
      hayCambios={hayCambios}
    >
      <form onSubmit={enviar} noValidate className={FORMULARIO_PANTALLA}>
        <div className="grid items-start gap-5 xl:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-5">
            <SeccionFormulario titulo="Gasto">
              <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3">
                <Dato etiqueta={gasto.previsto ? 'Fecha prevista' : 'Fecha'}>
                  {formatearFecha(gasto.fecha)}
                  {gasto.previsto ? <MarcaPrevisto className="ml-2" /> : null}
                </Dato>
                <Dato etiqueta="Base">{gasto.base.nombre}</Dato>
                <Dato etiqueta="Tipo">{gasto.tipo}</Dato>
                {gasto.servicio ? (
                  <>
                    <Dato etiqueta="N.° de instalación">{gasto.servicio.instalacion}</Dato>
                    <Dato etiqueta="Código de acta">
                      <Link
                        to="/servicios/$servicioId"
                        params={{ servicioId: String(gasto.servicio.id) }}
                        className="text-primary underline-offset-4 hover:underline"
                      >
                        {gasto.servicio.codigoActa}
                      </Link>
                    </Dato>
                    <Dato etiqueta="Cliente">{gasto.servicio.cliente}</Dato>
                  </>
                ) : null}
                {gasto.deServicio ? (
                  <>
                    <Dato etiqueta="Día del servicio">Día {gasto.servicio?.dia}</Dato>
                    <Dato etiqueta="Placa">{gasto.placa}</Dato>
                    <Dato etiqueta="Concepto">{gasto.concepto}</Dato>
                    <Dato etiqueta="Cantidad">{gasto.cantidad}</Dato>
                    <Dato etiqueta="Monto estimado">
                      <span className="cifras">
                        {formatearDinero(gasto.montoEstimado, gasto.moneda)}
                      </span>
                    </Dato>
                    {gasto.montoPrevisto ? (
                      <Dato etiqueta="Monto previsto">
                        <span className="cifras">
                          {formatearDinero(gasto.montoPrevisto, gasto.moneda)}
                        </span>
                      </Dato>
                    ) : null}
                  </>
                ) : null}
                <Dato etiqueta="Registrado por">
                  {gasto.registradoPor}
                  {gasto.desdeCampo ? (
                    <Badge variant="secondary" className="ml-2">
                      Desde campo
                    </Badge>
                  ) : null}
                </Dato>
              </dl>
              {gasto.deServicio ? (
                <p className="text-xs text-muted-foreground">
                  El concepto y el monto estimado se corrigen en el registro diario del servicio. La
                  valorización conserva ese monto.
                </p>
              ) : (
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="sm:col-span-2">
                    <Campo
                      etiqueta={gasto.previsto ? 'Servicio' : 'Servicio (opcional)'}
                      id={`${id}-servicioId`}
                      ayuda={
                        gasto.previsto
                          ? 'Al ejecutarlo, tráelo desde «Registrar gasto» en el día del servicio.'
                          : 'Asocia el gasto a un servicio, abierto o ya ejecutado. No entra a su valorización.'
                      }
                    >
                      <BuscadorServicio
                        id={`${id}-servicioId`}
                        valor={servicio}
                        onCambiar={(elegido) => {
                          setServicio(elegido);
                          cambiar('servicioId')(elegido ? String(elegido.id) : '');
                        }}
                      />
                    </Campo>
                  </div>
                  <Campo etiqueta="Concepto" id={`${id}-concepto`}>
                    <Input
                      list={LISTA_CONCEPTOS}
                      maxLength={LARGO_RENDICION_GASTO.concepto}
                      {...entrada('concepto')}
                    />
                  </Campo>
                  <Campo etiqueta={`Monto estimado (${gasto.moneda})`} id={`${id}-montoEstimado`}>
                    <Input inputMode="decimal" className="cifras" {...entrada('montoEstimado')} />
                  </Campo>
                  <div className="sm:col-span-2">
                    <Campo etiqueta="Detalle" id={`${id}-detalle`}>
                      <Input maxLength={LARGO_RENDICION_GASTO.detalle} {...entrada('detalle')} />
                    </Campo>
                  </div>
                </div>
              )}
              <Campo
                etiqueta="Responsable"
                id={`${id}-responsableId`}
                ayuda="Quien recibe el dinero y sustenta el gasto."
              >
                <BuscadorOpciones
                  id={`${id}-responsableId`}
                  opciones={personal}
                  valor={valores.responsableId || null}
                  onCambiar={(valor) => cambiar('responsableId')(valor ?? '')}
                  placeholder="Escribe un nombre"
                />
              </Campo>
            </SeccionFormulario>

            <SeccionFormulario titulo="Depósito">
              <div className="grid gap-4 sm:grid-cols-2">
                <Campo
                  etiqueta="Modalidad"
                  id={`${id}-modalidad`}
                  ayuda={
                    valores.modalidad
                      ? DESCRIPCION_MODALIDAD_GASTO[valores.modalidad as ModalidadGasto]
                      : 'Adelanto o reembolso.'
                  }
                >
                  <SelectorModalidad
                    id={`${id}-modalidad`}
                    valor={valores.modalidad}
                    onCambio={cambiar('modalidad')}
                  />
                </Campo>
                <Campo
                  etiqueta={`Monto depositado (${gasto.moneda})`}
                  id={`${id}-montoDepositado`}
                  ayuda="Lo entregado al trabajador. Vacío si aún no se le depositó."
                >
                  <Input inputMode="decimal" className="cifras" {...entrada('montoDepositado')} />
                </Campo>
                <Campo etiqueta="Fecha de depósito" id={`${id}-fechaDeposito`}>
                  <Input type="date" max={hoy} {...entrada('fechaDeposito')} />
                </Campo>
                <Campo etiqueta="Nombre abonado" id={`${id}-nombreAbonado`}>
                  <Input
                    maxLength={LARGO_RENDICION_GASTO.nombreAbonado}
                    {...entrada('nombreAbonado')}
                  />
                </Campo>
                <CampoComprobante
                  gasto={gasto}
                  tipo="abono"
                  etiqueta="Comprobante del depósito"
                  actual={gasto.abono}
                  onSubido={onGuardado}
                />
              </div>
            </SeccionFormulario>
          </div>

          <div className="flex min-w-0 flex-col gap-5">
            <SeccionFormulario titulo="Rendición">
              <div className="grid gap-4 sm:grid-cols-2">
                <Campo
                  etiqueta={`Monto gastado (${gasto.moneda})`}
                  id={`${id}-montoReal`}
                  ayuda="Lo que realmente se gastó, según el sustento."
                >
                  <Input inputMode="decimal" className="cifras" {...entrada('montoReal')} />
                </Campo>
                <div className="grid content-start gap-1.5" aria-live="polite">
                  <p className="text-sm leading-none font-medium">Diferencia</p>
                  {rendicion.saldo === null ? (
                    <p className="text-sm text-muted-foreground">
                      Se calcula al registrar el monto gastado.
                    </p>
                  ) : rendicion.aFavorDe === null ? (
                    <p className="text-sm">Sin diferencia: el gasto queda saldado.</p>
                  ) : (
                    <p className="text-sm">
                      <span className="cifras font-semibold">
                        {formatearDinero(rendicion.saldo.toFixed(2), gasto.moneda)}
                      </span>{' '}
                      a favor {rendicion.aFavorDe === 'CITEC' ? 'de CITEC' : 'del trabajador'}.
                      <span className="block text-xs text-muted-foreground">
                        {ACCION_A_FAVOR_DE[rendicion.aFavorDe]}.
                      </span>
                    </p>
                  )}
                </div>
                <CampoComprobante
                  gasto={gasto}
                  tipo="sustento"
                  etiqueta="Sustento del gasto"
                  actual={gasto.sustento}
                  onSubido={onGuardado}
                />
                {gasto.sustentoDelServicio ? (
                  <p className="text-xs text-muted-foreground sm:col-span-2">
                    En el servicio ya se adjuntó:{' '}
                    <Button
                      type="button"
                      variant="link"
                      className="h-auto p-0 text-xs"
                      onClick={() =>
                        descargarArchivoServicio(gasto.sustentoDelServicio!).catch((fallo) =>
                          toast.error(mensajeDeError(fallo)),
                        )
                      }
                    >
                      {gasto.sustentoDelServicio.nombreOriginal}
                    </Button>
                  </p>
                ) : null}
              </div>
            </SeccionFormulario>

            <SeccionFormulario titulo="Saldo de la diferencia">
              <div className="grid gap-4 sm:grid-cols-2">
                <Campo
                  etiqueta="Fecha de saldo"
                  id={`${id}-saldadoEn`}
                  ayuda="El día en que se devolvió o se repuso la diferencia. Con fecha, el gasto queda saldado."
                >
                  <Input type="date" max={hoy} {...entrada('saldadoEn')} />
                </Campo>
                <CampoComprobante
                  gasto={gasto}
                  tipo="saldo"
                  etiqueta="Comprobante del saldo"
                  actual={gasto.saldoArchivo}
                  onSubido={onGuardado}
                />
              </div>
            </SeccionFormulario>

            <SeccionFormulario titulo="Observaciones">
              <Label htmlFor={`${id}-observaciones`} className="sr-only">
                Observaciones
              </Label>
              <Textarea
                rows={3}
                maxLength={LARGO_RENDICION_GASTO.observaciones}
                {...entrada('observaciones')}
              />
            </SeccionFormulario>
          </div>
        </div>

        {/* Pegado a la barra: el formulario es largo y el aviso se ve desde cualquier parte. */}
        <div className="sticky bottom-0 z-10 mt-auto">
          {error ? (
            <p role="alert" className="mb-2 rounded-md bg-error-fondo px-3 py-2 text-sm text-error">
              {error}
            </p>
          ) : null}
          <BarraAcciones
            textoConfirmar="Guardar"
            textoCancelar="Cerrar"
            enviando={enviando}
            deshabilitado={!hayCambios}
            resumen={
              <>
                {(
                  [
                    ['Depositado', montoValido(valores.montoDepositado)],
                    ['Gastado', montoValido(valores.montoReal)],
                    ['Diferencia', rendicion.saldo?.toFixed(2) ?? null],
                  ] as const
                ).map(([etiqueta, monto]) => (
                  <span key={etiqueta}>
                    {etiqueta}{' '}
                    <strong className="cifras">{formatearDinero(monto, gasto.moneda)}</strong>
                  </span>
                ))}
              </>
            }
          >
            <Button
              type="button"
              variant="sobre-azul"
              disabled={!hayCambios || enviando}
              onClick={restablecer}
            >
              Descartar cambios
            </Button>
          </BarraAcciones>
        </div>
      </form>
    </PantallaFormulario>
  );
}

/** Confirma con motivo la eliminación de un gasto (REQ-139) y dice qué más cambia. */
function DialogoEliminarGasto({
  gasto,
  onCerrar,
  onEliminado,
}: {
  gasto: Gasto | null;
  onCerrar: () => void;
  onEliminado: () => void;
}) {
  const queryClient = useQueryClient();
  return (
    <MotivoDialog
      abierto={gasto !== null}
      onAbiertoChange={(abierto) => (abierto ? undefined : onCerrar())}
      titulo="Eliminar gasto"
      descripcion={
        gasto ? (
          <>
            «{gasto.concepto}» del {formatearFecha(gasto.fecha)}, por{' '}
            {formatearDinero(gasto.montoEstimado, gasto.moneda)}. Sale de la lista y de los totales.
            {gasto.deServicio
              ? ' También queda anulado en el registro diario del servicio y deja de sumar en su valorización abierta.'
              : ''}
            {gasto.montoDepositado
              ? ` Ojo: tiene un depósito registrado de ${formatearDinero(gasto.montoDepositado, gasto.moneda)}.`
              : ''}{' '}
            Quién lo eliminó, el motivo y sus datos quedan en la bitácora.
          </>
        ) : undefined
      }
      etiqueta="Motivo de la eliminación"
      textoConfirmar="Eliminar gasto"
      onConfirmar={async (motivo) => {
        if (!gasto) return;
        try {
          await api.post(`/gastos/${gasto.id}/eliminar`, { motivo });
        } catch (fallo) {
          toast.error(mensajeDeError(fallo));
          throw fallo;
        }
        toast.success('Gasto eliminado');
        onEliminado();
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ['gastos'] }),
          gasto.servicio
            ? queryClient.invalidateQueries({ queryKey: ['servicio', gasto.servicio.id] })
            : undefined,
        ]);
      }}
    />
  );
}

const NUEVO_INICIAL = {
  fecha: '',
  baseId: '',
  responsableId: '',
  concepto: '',
  detalle: '',
  montoEstimado: '',
  moneda: 'PEN',
  modalidad: '',
  tipo: 'OTRO',
};

/** Gasto registrado en el módulo, a cargo de un responsable y con un servicio opcional. */
function PantallaNuevoGasto({
  onCerrar,
  onCreado,
}: {
  onCerrar: () => void;
  onCreado: (gasto: Gasto) => void;
}) {
  const id = useId();
  const queryClient = useQueryClient();
  const bases = useBasesVisibles();
  const personal = useOpcionesPersonal();
  const [valores, setValores] = useState({ ...NUEVO_INICIAL, fecha: hoyISO() });
  const [servicio, setServicio] = useState<ServicioElegido | null>(null);
  const [marcado, setMarcado] = useState(false);
  // Solo se prevé mientras el servicio no se inicia (REQ-140).
  const previsto = marcado && servicio?.admitePrevisto === true;
  const [error, setError] = useState<string | null>(null);
  const cambiar = (campo: keyof typeof NUEVO_INICIAL) => (valor: string) =>
    setValores((v) => ({ ...v, [campo]: valor }));

  const mutacion = useMutation({
    mutationFn: () =>
      api.post<Gasto>('/gastos', {
        fecha: valores.fecha,
        servicioId: servicio?.id ?? null,
        // Con servicio, la base es la suya.
        baseId: servicio ? null : Number(valores.baseId),
        previsto,
        tipo: previsto ? valores.tipo : null,
        responsableId: valores.responsableId ? Number(valores.responsableId) : null,
        concepto: valores.concepto.trim(),
        detalle: valores.detalle.trim() || null,
        montoEstimado: valores.montoEstimado.trim(),
        moneda: valores.moneda,
        modalidad: valores.modalidad || null,
      }),
    onSuccess: async (creado) => {
      toast.success(previsto ? 'Gasto previsto registrado' : 'Gasto registrado');
      await queryClient.invalidateQueries({ queryKey: ['gastos'] });
      onCerrar();
      onCreado(creado);
    },
    onError: (fallo) => setError(mensajeDeError(fallo)),
  });

  function enviar(evento: FormEvent) {
    evento.preventDefault();
    const faltas: [boolean, string, string][] = [
      [valores.fecha === '', 'fecha', 'Indica la fecha del gasto'],
      [!servicio && valores.baseId === '', 'baseId', 'Elige la base'],
      [!previsto && valores.responsableId === '', 'responsableId', 'Elige al responsable'],
      [valores.concepto.trim().length < 2, 'concepto', 'Indica el concepto'],
      [
        !MONTO_VALIDO.test(valores.montoEstimado.trim()),
        'montoEstimado',
        'El monto estimado debe ser un número con hasta 2 decimales, por ejemplo 125.50',
      ],
    ];
    const falta = faltas.find(([falla]) => falla);
    if (falta) {
      setError(falta[2]);
      document.getElementById(`${id}-${falta[1]}`)?.focus();
      return;
    }
    setError(null);
    mutacion.mutate();
  }

  return (
    <PantallaFormulario
      titulo="Registrar gasto"
      descripcion="Puedes asociarlo a un servicio o dejarlo sin servicio. Lo que registras aquí se rinde en este módulo y no entra a la valorización: para eso se registra en el día del servicio."
      onCerrar={onCerrar}
      bloqueado={mutacion.isPending}
    >
      <form onSubmit={enviar} noValidate className={FORMULARIO_PANTALLA}>
        <div className="grid items-start gap-5 xl:grid-cols-2">
          <SeccionFormulario titulo="Servicio y responsable">
            <Campo
              etiqueta="Servicio (opcional)"
              id={`${id}-servicioId`}
              ayuda="Abierto o ya ejecutado. Déjalo vacío si el gasto no es de un servicio."
            >
              <BuscadorServicio id={`${id}-servicioId`} valor={servicio} onCambiar={setServicio} />
            </Campo>
            {servicio?.admitePrevisto ? (
              <div className="grid gap-3">
                <label className="flex items-start gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={marcado}
                    onChange={(evento) => setMarcado(evento.target.checked)}
                    className="mt-0.5 size-4 accent-primary"
                  />
                  <span>
                    Es un gasto previsto
                    <span className="block text-xs text-muted-foreground">
                      El servicio aún no se inicia: la fecha puede ser futura y el responsable,
                      quedar pendiente.
                    </span>
                  </span>
                </label>
                {previsto ? (
                  <Campo etiqueta="Tipo de gasto" id={`${id}-tipo`}>
                    <Select value={valores.tipo} onValueChange={cambiar('tipo')}>
                      <SelectTrigger id={`${id}-tipo`} className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {TIPOS_GASTO_PREVISTO.map((tipo) => (
                          <SelectItem key={tipo} value={tipo}>
                            {NOMBRE_TIPO_GASTO[tipo]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Campo>
                ) : null}
              </div>
            ) : null}
            <div className="grid gap-4 sm:grid-cols-2">
              <Campo etiqueta={previsto ? 'Fecha prevista' : 'Fecha'} id={`${id}-fecha`}>
                <Input
                  id={`${id}-fecha`}
                  type="date"
                  max={previsto ? undefined : hoyISO()}
                  value={valores.fecha}
                  onChange={(evento) => cambiar('fecha')(evento.target.value)}
                />
              </Campo>
              <Campo
                etiqueta="Base"
                id={`${id}-baseId`}
                ayuda={servicio ? 'La del servicio elegido.' : undefined}
              >
                <Select
                  value={servicio?.base ? String(servicio.base.id) : valores.baseId}
                  onValueChange={cambiar('baseId')}
                  disabled={servicio !== null}
                >
                  <SelectTrigger id={`${id}-baseId`} className="w-full">
                    <SelectValue placeholder="Elige la base" />
                  </SelectTrigger>
                  <SelectContent>
                    {bases.lista.map((base) => (
                      <SelectItem key={base.id} value={String(base.id)}>
                        {base.nombre}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Campo>
            </div>
            <Campo
              etiqueta={previsto ? 'Responsable (opcional)' : 'Responsable'}
              id={`${id}-responsableId`}
              ayuda="Quien recibe el dinero y sustenta el gasto."
            >
              <BuscadorOpciones
                id={`${id}-responsableId`}
                opciones={personal}
                valor={valores.responsableId || null}
                onCambiar={(valor) => cambiar('responsableId')(valor ?? '')}
                placeholder="Escribe un nombre"
              />
            </Campo>
          </SeccionFormulario>

          <SeccionFormulario titulo="Concepto y monto">
            <Campo
              etiqueta="Concepto"
              id={`${id}-concepto`}
              ayuda="Elige uno de la lista o escribe otro."
            >
              <Input
                id={`${id}-concepto`}
                list={LISTA_CONCEPTOS}
                maxLength={LARGO_RENDICION_GASTO.concepto}
                value={valores.concepto}
                onChange={(evento) => cambiar('concepto')(evento.target.value)}
              />
            </Campo>
            <Campo etiqueta="Detalle (opcional)" id={`${id}-detalle`}>
              <Input
                id={`${id}-detalle`}
                maxLength={LARGO_RENDICION_GASTO.detalle}
                value={valores.detalle}
                onChange={(evento) => cambiar('detalle')(evento.target.value)}
              />
            </Campo>
            <div className="grid gap-4 sm:grid-cols-3">
              <Campo etiqueta="Monto estimado" id={`${id}-montoEstimado`}>
                <Input
                  id={`${id}-montoEstimado`}
                  inputMode="decimal"
                  className="cifras"
                  value={valores.montoEstimado}
                  onChange={(evento) => cambiar('montoEstimado')(evento.target.value)}
                />
              </Campo>
              <Campo etiqueta="Moneda" id={`${id}-moneda`}>
                <Select value={valores.moneda} onValueChange={cambiar('moneda')}>
                  <SelectTrigger id={`${id}-moneda`} className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="PEN">Soles (PEN)</SelectItem>
                    <SelectItem value="USD">Dólares (USD)</SelectItem>
                  </SelectContent>
                </Select>
              </Campo>
              <Campo etiqueta="Modalidad" id={`${id}-modalidad`}>
                <SelectorModalidad
                  id={`${id}-modalidad`}
                  valor={valores.modalidad}
                  onCambio={cambiar('modalidad')}
                />
              </Campo>
            </div>
          </SeccionFormulario>
        </div>

        <div className="sticky bottom-0 z-10 mt-auto">
          {error ? (
            <p role="alert" className="mb-2 rounded-md bg-error-fondo px-3 py-2 text-sm text-error">
              {error}
            </p>
          ) : null}
          <BarraAcciones textoConfirmar="Registrar gasto" enviando={mutacion.isPending} />
        </div>
      </form>
    </PantallaFormulario>
  );
}

function FiltroLista({
  etiqueta,
  valor,
  onCambio,
  todos,
  opciones,
  ancho = 'w-40',
}: {
  etiqueta: string;
  valor: string;
  onCambio: (valor: string) => void;
  todos: string;
  opciones: { valor: string; nombre: string }[];
  ancho?: string;
}) {
  const id = useId();
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{etiqueta}</Label>
      <Select value={valor} onValueChange={onCambio}>
        <SelectTrigger id={id} className={ancho}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={TODOS}>{todos}</SelectItem>
          {opciones.map((opcion) => (
            <SelectItem key={opcion.valor} value={opcion.valor}>
              {opcion.nombre}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

/** Totales del filtro, por moneda: cuánto se depositó, cuánto se gastó y qué queda pendiente. */
function Totales({ totales, cargando }: { totales: TotalGastos[]; cargando: boolean }) {
  if (cargando) return <Skeleton className="mb-4 h-20 w-full" />;
  if (totales.length === 0) return null;
  return (
    <div className="mb-4 flex flex-col gap-2">
      {totales.map((total) => {
        const cifras: [string, string, string?][] = [
          ['Estimado', total.estimado],
          ['Depositado', total.depositado],
          ['Gastado', total.gastado],
          ['Por rendir', total.porRendir, 'Depositado sin sustento'],
          ['A favor del trabajador', total.aFavorDelTrabajador, 'CITEC le repone'],
          ['A favor de CITEC', total.aFavorDeCitec, 'El trabajador devuelve'],
        ];
        return (
          <section
            key={total.moneda}
            aria-label={`Totales en ${total.moneda}`}
            className="rounded-md border bg-card px-4 py-3"
          >
            <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3 xl:grid-cols-6">
              {cifras.map(([etiqueta, valor, nota]) => (
                <div key={etiqueta} className="min-w-0">
                  <dt className="text-xs text-muted-foreground">{etiqueta}</dt>
                  <dd className="cifras text-base font-semibold">
                    {formatearDinero(valor, total.moneda)}
                  </dd>
                  {nota ? <dd className="text-xs text-muted-foreground">{nota}</dd> : null}
                </div>
              ))}
            </dl>
          </section>
        );
      })}
    </div>
  );
}

const FILTRO_INICIAL = {
  q: '',
  desde: '',
  hasta: '',
  baseId: TODOS,
  responsableId: TODOS,
  estado: TODOS,
  origen: TODOS,
};

export function PaginaGastos() {
  const [filtro, setFiltro] = useState(FILTRO_INICIAL);
  const [pagina, setPagina] = useState(1);
  const [abierto, setAbierto] = useState<Gasto | null>(null);
  const [nuevo, setNuevo] = useState(false);
  const [eliminando, setEliminando] = useState<Gasto | null>(null);
  const [descargando, setDescargando] = useState(false);
  const idBuscar = useId();
  const idDesde = useId();
  const idHasta = useId();

  const bases = useBasesVisibles();
  const personal = useOpcionesPersonal();

  const opcion = (valor: string) => (valor === TODOS || valor === '' ? undefined : valor);
  const rangoInvalido = filtro.desde !== '' && filtro.hasta !== '' && filtro.desde > filtro.hasta;
  const consultaFiltro = {
    q: filtro.q.trim() || undefined,
    desde: opcion(filtro.desde),
    hasta: opcion(filtro.hasta),
    baseId: opcion(filtro.baseId),
    responsableId: opcion(filtro.responsableId),
    estado: opcion(filtro.estado),
    origen: opcion(filtro.origen),
  };

  const consulta = useQuery({
    queryKey: ['gastos', consultaFiltro, pagina],
    queryFn: () =>
      api.get<PaginaGastos>('/gastos', {
        query: { ...consultaFiltro, pagina, porPagina: POR_PAGINA },
      }),
    placeholderData: keepPreviousData,
    enabled: !rangoInvalido,
  });

  const total = consulta.data?.total ?? 0;
  const paginas = Math.max(Math.ceil(total / POR_PAGINA), 1);
  const datos = consulta.data?.datos ?? [];
  const hayFiltros = JSON.stringify(filtro) !== JSON.stringify(FILTRO_INICIAL);

  function filtrar(cambio: Partial<typeof FILTRO_INICIAL>) {
    setFiltro((actual) => ({ ...actual, ...cambio }));
    setPagina(1);
  }

  async function descargar() {
    setDescargando(true);
    try {
      const parametros = new URLSearchParams();
      for (const [clave, valor] of Object.entries(consultaFiltro)) {
        if (valor !== undefined) parametros.set(clave, valor);
      }
      const consultaTexto = parametros.toString();
      await descargarArchivo(
        `/gastos/exportar.xlsx${consultaTexto ? `?${consultaTexto}` : ''}`,
        `gastos-${hoyISO()}.xlsx`,
      );
    } catch (error) {
      toast.error(mensajeDeError(error));
    } finally {
      setDescargando(false);
    }
  }

  const COLUMNAS = 11;

  return (
    <>
      <ConceptosSugeridos />
      <PageHeader
        titulo="Gastos"
        descripcion="Rendición de viáticos y gastos: lo depositado, lo realmente gastado y a favor de quién queda la diferencia."
        acciones={
          <>
            <Button variant="outline" onClick={descargar} disabled={descargando || rangoInvalido}>
              {descargando ? (
                <LoaderCircleIcon className="animate-spin" aria-hidden="true" />
              ) : (
                <DownloadIcon aria-hidden="true" />
              )}
              Descargar Excel
            </Button>
            <Button variant="principal" onClick={() => setNuevo(true)}>
              <PlusIcon aria-hidden="true" />
              Registrar gasto
            </Button>
          </>
        }
      />

      <div className="mb-4 panel-filtros">
        <div className="grid gap-1.5">
          <Label htmlFor={idBuscar}>Buscar</Label>
          <Input
            id={idBuscar}
            type="search"
            value={filtro.q}
            onChange={(evento) => filtrar({ q: evento.target.value })}
            placeholder="Concepto, acta o instalación"
            className="w-64"
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor={idDesde}>Desde</Label>
          <Input
            id={idDesde}
            type="date"
            value={filtro.desde}
            max={filtro.hasta || undefined}
            aria-invalid={rangoInvalido || undefined}
            onChange={(evento) => filtrar({ desde: evento.target.value })}
            className="w-40"
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor={idHasta}>Hasta</Label>
          <Input
            id={idHasta}
            type="date"
            value={filtro.hasta}
            min={filtro.desde || undefined}
            aria-invalid={rangoInvalido || undefined}
            onChange={(evento) => filtrar({ hasta: evento.target.value })}
            className="w-40"
          />
        </div>
        <FiltroLista
          etiqueta="Base"
          valor={filtro.baseId}
          onCambio={(baseId) => filtrar({ baseId })}
          todos="Todas"
          opciones={bases.lista.map((b) => ({ valor: String(b.id), nombre: b.nombre }))}
          ancho="w-32"
        />
        <FiltroLista
          etiqueta="Responsable"
          valor={filtro.responsableId}
          onCambio={(responsableId) => filtrar({ responsableId })}
          todos="Todos"
          opciones={personal.map((p) => ({ valor: p.valor, nombre: p.etiqueta }))}
          ancho="w-52"
        />
        <FiltroLista
          etiqueta="Estado"
          valor={filtro.estado}
          onCambio={(estado) => filtrar({ estado })}
          todos="Todos"
          opciones={ESTADOS_RENDICION.map((estado) => ({
            valor: estado,
            nombre: NOMBRE_ESTADO_RENDICION[estado],
          }))}
          ancho="w-48"
        />
        <FiltroLista
          etiqueta="Origen"
          valor={filtro.origen}
          onCambio={(origen) => filtrar({ origen })}
          todos="Todos"
          opciones={[
            { valor: 'servicio', nombre: 'De un servicio' },
            { valor: 'sin-servicio', nombre: 'Sin servicio' },
            { valor: 'previsto', nombre: 'Previstos' },
          ]}
          ancho="w-40"
        />
        {hayFiltros ? (
          <Button
            variant="outline"
            onClick={() => {
              setFiltro(FILTRO_INICIAL);
              setPagina(1);
            }}
          >
            Limpiar filtros
          </Button>
        ) : null}
      </div>

      {rangoInvalido ? (
        <div role="alert" className="rounded-md bg-error-fondo px-4 py-3 text-sm text-error">
          «Desde» no puede ser posterior a «hasta». Corrige el rango de fechas.
        </div>
      ) : consulta.isError ? (
        <div role="alert" className="rounded-md bg-error-fondo px-4 py-3 text-sm text-error">
          {mensajeDeError(consulta.error)}
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <Totales totales={consulta.data?.totales ?? []} cargando={consulta.isLoading} />
          <div className="overflow-x-auto rounded-md border bg-card">
            <Table className="min-w-[1120px]">
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  {['Fecha', 'Concepto', 'Responsable', 'Servicio'].map((titulo) => (
                    <TableHead key={titulo} className="px-3">
                      {titulo}
                    </TableHead>
                  ))}
                  {['Estimado', 'Depositado', 'Gastado', 'Diferencia'].map((titulo) => (
                    <TableHead key={titulo} className="px-3 text-right">
                      {titulo}
                    </TableHead>
                  ))}
                  {['A favor de', 'Estado'].map((titulo) => (
                    <TableHead key={titulo} className="px-3">
                      {titulo}
                    </TableHead>
                  ))}
                  <TableHead className="w-12 px-3">
                    <span className="sr-only">Acciones</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {consulta.isLoading ? (
                  Array.from({ length: 8 }, (_, fila) => (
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
                      className="px-3 py-10 text-center text-muted-foreground"
                    >
                      {hayFiltros
                        ? 'No hay gastos con estos filtros.'
                        : 'Aún no hay gastos. Los de cada servicio aparecen aquí al registrarlos en su registro diario.'}
                    </TableCell>
                  </TableRow>
                ) : (
                  datos.map((fila) => (
                    <TableRow key={fila.id}>
                      <TableCell className="cifras px-3 whitespace-nowrap">
                        {formatearFecha(fila.fecha)}
                      </TableCell>
                      <TableCell className="max-w-64 min-w-44 px-3 whitespace-normal">
                        <Button
                          variant="link"
                          className="h-auto justify-start p-0 text-left font-medium whitespace-normal"
                          aria-label={`Abrir el gasto «${fila.concepto}» del ${formatearFecha(fila.fecha)}`}
                          onClick={() => setAbierto(fila)}
                        >
                          <span className="line-clamp-2">{fila.concepto}</span>
                        </Button>
                        <span className="block text-xs text-muted-foreground">{fila.tipo}</span>
                        {fila.previsto ? <MarcaPrevisto className="mt-1" /> : null}
                      </TableCell>
                      <TableCell className="max-w-48 min-w-36 px-3 whitespace-normal">
                        {fila.responsable?.nombre ?? (
                          <span className="text-muted-foreground">Sin responsable</span>
                        )}
                      </TableCell>
                      <TableCell className="px-3 whitespace-nowrap">
                        {fila.servicio ? (
                          <>
                            <span className="cifras">{fila.servicio.instalacion}</span>
                            <span className="block text-xs text-muted-foreground">
                              {fila.servicio.codigoActa}
                            </span>
                          </>
                        ) : (
                          <span className="text-muted-foreground">Sin servicio</span>
                        )}
                        <span className="block text-xs text-muted-foreground">
                          {fila.base.codigo}
                        </span>
                      </TableCell>
                      <TableCell className="cifras px-3 text-right whitespace-nowrap">
                        {formatearDinero(fila.montoEstimado, fila.moneda)}
                      </TableCell>
                      <TableCell className="cifras px-3 text-right">
                        {formatearMonto(fila.montoDepositado)}
                      </TableCell>
                      <TableCell className="cifras px-3 text-right">
                        {formatearMonto(fila.montoReal)}
                      </TableCell>
                      <TableCell className="cifras px-3 text-right">
                        {formatearMonto(fila.saldo)}
                      </TableCell>
                      <TableCell className="px-3 whitespace-nowrap">
                        <TextoSaldo aFavorDe={fila.aFavorDe} saldado={fila.estado === 'SALDADO'} />
                      </TableCell>
                      <TableCell className="px-3">
                        <EstadoGasto estado={fila.estado} />
                      </TableCell>
                      <TableCell className="px-3">
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          className="text-muted-foreground hover:text-error"
                          aria-label={`Eliminar el gasto «${fila.concepto}» del ${formatearFecha(fila.fecha)}`}
                          onClick={() => setEliminando(fila)}
                        >
                          <Trash2Icon aria-hidden="true" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <p role="status" className="cifras text-sm text-muted-foreground">
              {consulta.isLoading
                ? 'Cargando…'
                : `${total.toLocaleString('es-PE')} gasto${total === 1 ? '' : 's'}`}
            </p>
            <nav aria-label="Paginación de gastos" className="flex items-center gap-2">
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

      {nuevo ? <PantallaNuevoGasto onCerrar={() => setNuevo(false)} onCreado={setAbierto} /> : null}

      {abierto ? (
        <PantallaRendicion
          key={abierto.id}
          gasto={abierto}
          onGuardado={setAbierto}
          onEliminar={() => setEliminando(abierto)}
          onCerrar={() => setAbierto(null)}
        />
      ) : null}

      <DialogoEliminarGasto
        gasto={eliminando}
        onCerrar={() => setEliminando(null)}
        onEliminado={() => {
          setEliminando(null);
          setAbierto(null);
        }}
      />
    </>
  );
}
