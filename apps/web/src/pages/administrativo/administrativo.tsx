import {
  ESTADOS_DETRACCION,
  LARGO_CONTROL_ADMINISTRATIVO,
  NOMBRE_ESTADO_DETRACCION,
  NOMBRE_ESTADO_FACTURACION,
  NOMBRE_ESTADO_PAGO,
  NOMBRE_ESTADO_SERVICIO_ADMINISTRATIVO,
  NOMBRE_STATUS_DOCUMENTO,
  NOMBRE_STATUS_INFORME,
  STATUS_INFORME,
  type EstadoDetraccion,
  type EstadoFacturacion,
  type EstadoPago,
  type EstadoServicioAdministrativo,
  type StatusDocumentoSolgas,
  type StatusInforme,
} from '@citec/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { DownloadIcon, LoaderCircleIcon } from 'lucide-react';
import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { toast } from 'sonner';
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
import { useCatalogoItems } from '@/lib/datos';
import { formatearDinero, formatearFecha, formatearMonto, hoyISO } from '@/lib/formato';

interface Ref {
  id: number;
  nombre: string;
}

/** Registro del control administrativo, de `GET /api/administrativo` (REQ-097). */
export interface RegistroAdministrativo {
  servicioId: number;
  instalacion: string;
  codigoActa: string;
  cliente: string;
  tipoTrabajo: string;
  correo: string | null;
  contacto: string | null;
  estadoServicio: EstadoServicioAdministrativo;
  fechaAsignacion: string;
  fechaLimite: string | null;
  vencido: boolean;
  fechaInicio: string | null;
  fechaCulminacion: string | null;
  fechaEntregaActa: string | null;
  ingeniero: string | null;
  base: { codigo: string; nombre: string };
  montoSinIgv: string | null;
  montoConIgv: string | null;
  detraccionSugerida: string | null;
  detraccionPorcentaje: string;
  detraccion: string | null;
  totalSinDetraccion: string | null;
  statusOrdenCompra: StatusDocumentoSolgas;
  ordenCompra: string | null;
  statusHes: StatusDocumentoSolgas;
  hes: string | null;
  estadoFacturacion: EstadoFacturacion;
  estadoPago: EstadoPago;
  ot: string | null;
  estadoManttone: Ref | null;
  estadoPagoManttone: Ref | null;
  statusInforme: StatusInforme | null;
  statusActa: Ref | null;
  fechaFirmaActa: string | null;
  detraccionEstado: EstadoDetraccion | null;
  detraccionFechaPago: string | null;
  detraccionMonto: string | null;
  fechaOrdenCompra: string | null;
  fechaHes: string | null;
  numeroFactura: string | null;
  fechaFacturacion: string | null;
  fechaVencimiento: string | null;
  pagoReal: string | null;
  fechaPago: string | null;
  ordenTelebanking: string | null;
  observaciones: string | null;
}

interface PaginaRegistros {
  total: number;
  pagina: number;
  porPagina: number;
  datos: RegistroAdministrativo[];
}

const TODOS = '__todos__';
const SIN_VALOR = '__ninguno__';
const POR_PAGINA = 50;

/** Campos que se escriben a mano, como texto de formulario (vacío = sin dato). */
const CAMPOS = [
  'ot',
  'estadoManttoneId',
  'estadoPagoManttoneId',
  'statusInforme',
  'statusActaId',
  'fechaFirmaActa',
  'detraccionEstado',
  'detraccionFechaPago',
  'detraccionMonto',
  'fechaOrdenCompra',
  'fechaHes',
  'numeroFactura',
  'fechaFacturacion',
  'fechaVencimiento',
  'pagoReal',
  'fechaPago',
  'ordenTelebanking',
  'observaciones',
] as const;
type Campo = (typeof CAMPOS)[number];
type Valores = Record<Campo, string>;

const CAMPOS_ID: readonly Campo[] = ['estadoManttoneId', 'estadoPagoManttoneId', 'statusActaId'];

function valoresDe(registro: RegistroAdministrativo): Valores {
  return {
    ot: registro.ot ?? '',
    estadoManttoneId: registro.estadoManttone ? String(registro.estadoManttone.id) : '',
    estadoPagoManttoneId: registro.estadoPagoManttone ? String(registro.estadoPagoManttone.id) : '',
    statusInforme: registro.statusInforme ?? '',
    statusActaId: registro.statusActa ? String(registro.statusActa.id) : '',
    fechaFirmaActa: registro.fechaFirmaActa ?? '',
    detraccionEstado: registro.detraccionEstado ?? '',
    detraccionFechaPago: registro.detraccionFechaPago ?? '',
    detraccionMonto: registro.detraccionMonto ?? '',
    fechaOrdenCompra: registro.fechaOrdenCompra ?? '',
    fechaHes: registro.fechaHes ?? '',
    numeroFactura: registro.numeroFactura ?? '',
    fechaFacturacion: registro.fechaFacturacion ?? '',
    fechaVencimiento: registro.fechaVencimiento ?? '',
    pagoReal: registro.pagoReal ?? '',
    fechaPago: registro.fechaPago ?? '',
    ordenTelebanking: registro.ordenTelebanking ?? '',
    observaciones: registro.observaciones ?? '',
  };
}

/** Solo lo que cambió: el vacío viaja como `null` (borra el dato) y los ids, como número. */
export function cambiosDe(antes: Valores, ahora: Valores): Record<string, string | number | null> {
  const cambios: Record<string, string | number | null> = {};
  for (const campo of CAMPOS) {
    const valor = ahora[campo].trim();
    if (valor === antes[campo].trim()) continue;
    cambios[campo] = valor === '' ? null : CAMPOS_ID.includes(campo) ? Number(valor) : valor;
  }
  return cambios;
}

const MONTO_VALIDO = /^\d{1,12}(\.\d{1,2})?$/;

function TextoBadge({
  tono,
  children,
}: {
  tono: 'ok' | 'pendiente' | 'neutro';
  children: ReactNode;
}) {
  return (
    <Badge variant={tono === 'ok' ? 'secondary' : 'outline'} className="font-normal">
      {tono === 'pendiente' ? <span className="text-muted-foreground">{children}</span> : children}
    </Badge>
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

function SelectorLista({
  id,
  valor,
  onCambio,
  opciones,
}: {
  id: string;
  valor: string;
  onCambio: (valor: string) => void;
  opciones: { valor: string; nombre: string }[];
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
        {opciones.map((opcion) => (
          <SelectItem key={opcion.valor} value={opcion.valor}>
            {opcion.nombre}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** Valores activos de un catálogo más el que ya tiene el registro, aunque esté inactivo. */
function useOpciones(tipo: string, actual: Ref | null) {
  const consulta = useCatalogoItems(tipo);
  const opciones = (consulta.data ?? []).map((i) => ({ valor: String(i.id), nombre: i.nombre }));
  if (actual && !opciones.some((o) => o.valor === String(actual.id))) {
    opciones.push({ valor: String(actual.id), nombre: actual.nombre });
  }
  return opciones;
}

/** Registro de cobro de un servicio. Sigue abierto después de guardar, con lo guardado. */
function PantallaRegistro({
  registro,
  onGuardado,
  onCerrar,
}: {
  registro: RegistroAdministrativo;
  onGuardado: (registro: RegistroAdministrativo) => void;
  onCerrar: () => void;
}) {
  const id = useId();
  const queryClient = useQueryClient();
  const iniciales = valoresDe(registro);
  const [valores, setValores] = useState<Valores>(iniciales);
  const [error, setError] = useState<string | null>(null);
  const cambiar = (campo: Campo) => (valor: string) =>
    setValores((v) => ({ ...v, [campo]: valor }));
  const entrada = (campo: Campo) => ({
    id: `${id}-${campo}`,
    value: valores[campo],
    onChange: (evento: { target: { value: string } }) => cambiar(campo)(evento.target.value),
  });

  const statusActa = useOpciones('STATUS_ACTA', registro.statusActa);
  const manttone = useOpciones('ESTADO_MANTTONE', registro.estadoManttone);
  const pagoManttone = useOpciones('ESTADO_PAGO_MANTTONE', registro.estadoPagoManttone);

  const cambios = cambiosDe(iniciales, valores);
  const hayCambios = Object.keys(cambios).length > 0;

  const mutacion = useMutation({
    mutationFn: () =>
      api.patch<RegistroAdministrativo>(`/administrativo/${registro.servicioId}`, cambios),
    onSuccess: async (guardado) => {
      toast.success('Registro guardado');
      await queryClient.invalidateQueries({ queryKey: ['administrativo'] });
      onGuardado(guardado);
      setValores(valoresDe(guardado));
    },
    onError: (fallo) => setError(mensajeDeError(fallo)),
  });

  function enviar(evento: FormEvent) {
    evento.preventDefault();
    setError(null);
    for (const [campo, nombre] of [
      ['detraccionMonto', 'El monto de la detracción'],
      ['pagoReal', 'El pago real'],
    ] as const) {
      const valor = valores[campo].trim();
      if (valor !== '' && !MONTO_VALIDO.test(valor)) {
        setError(`${nombre} debe ser un número con hasta 2 decimales, por ejemplo 1250.50`);
        document.getElementById(`${id}-${campo}`)?.focus();
        return;
      }
    }
    mutacion.mutate();
  }

  const hoy = hoyISO();
  const noAplica = valores.detraccionEstado === 'NO_APLICA';

  const enviando = mutacion.isPending;

  return (
    <PantallaFormulario
      titulo={`Instalación ${registro.instalacion}`}
      descripcion={registro.cliente}
      onCerrar={onCerrar}
      bloqueado={enviando}
      hayCambios={hayCambios}
    >
      <form onSubmit={enviar} noValidate className={FORMULARIO_PANTALLA}>
        <div className="grid items-start gap-5 xl:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-5">
            <SeccionFormulario className="@container" titulo="Servicio">
              <dl className="grid grid-cols-2 gap-x-4 gap-y-3 @sm:grid-cols-3">
                <Dato etiqueta="N.° de instalación">{registro.instalacion}</Dato>
                <Dato etiqueta="Codificación acta">{registro.codigoActa}</Dato>
                <Dato etiqueta="Base">{registro.base.nombre}</Dato>
                <Dato etiqueta="Tipo de trabajo">{registro.tipoTrabajo}</Dato>
                <Dato etiqueta="Estado del servicio">
                  {NOMBRE_ESTADO_SERVICIO_ADMINISTRATIVO[registro.estadoServicio]}
                </Dato>
                <Dato etiqueta="Ingeniero">{registro.ingeniero}</Dato>
                <Dato etiqueta="Fecha de asignación">
                  {formatearFecha(registro.fechaAsignacion)}
                </Dato>
                <Dato etiqueta="Fecha límite">
                  {registro.fechaLimite ? formatearFecha(registro.fechaLimite) : null}
                  {registro.vencido ? <span className="ml-1.5 text-error">Vencido</span> : null}
                </Dato>
                <Dato etiqueta="Inicio">
                  {registro.fechaInicio ? formatearFecha(registro.fechaInicio) : null}
                </Dato>
                <Dato etiqueta="Culminación">
                  {registro.fechaCulminacion ? formatearFecha(registro.fechaCulminacion) : null}
                </Dato>
                <Dato etiqueta="Contacto">{registro.contacto}</Dato>
                <Dato etiqueta="Correo">{registro.correo}</Dato>
              </dl>
              <div className="grid gap-4 @sm:grid-cols-2 @lg:grid-cols-3">
                <Campo etiqueta="OT" id={`${id}-ot`}>
                  <Input {...entrada('ot')} maxLength={LARGO_CONTROL_ADMINISTRATIVO.ot} />
                </Campo>
              </div>
            </SeccionFormulario>

            <SeccionFormulario className="@container" titulo="Acta e informe">
              <div className="grid gap-4 @sm:grid-cols-2 @lg:grid-cols-3">
                <Campo etiqueta="Status acta" id={`${id}-statusActaId`}>
                  <SelectorLista
                    id={`${id}-statusActaId`}
                    valor={valores.statusActaId}
                    onCambio={cambiar('statusActaId')}
                    opciones={statusActa}
                  />
                </Campo>
                <Campo etiqueta="Status informe" id={`${id}-statusInforme`}>
                  <SelectorLista
                    id={`${id}-statusInforme`}
                    valor={valores.statusInforme}
                    onCambio={cambiar('statusInforme')}
                    opciones={STATUS_INFORME.map((s) => ({
                      valor: s,
                      nombre: NOMBRE_STATUS_INFORME[s],
                    }))}
                  />
                </Campo>
                <Campo etiqueta="Fecha de firma de acta" id={`${id}-fechaFirmaActa`}>
                  <Input type="date" max={hoy} {...entrada('fechaFirmaActa')} />
                </Campo>
              </div>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-3 @sm:grid-cols-3">
                <Dato etiqueta="Fecha de entrega de acta">
                  {registro.fechaEntregaActa ? formatearFecha(registro.fechaEntregaActa) : null}
                </Dato>
              </dl>
            </SeccionFormulario>

            <SeccionFormulario className="@container" titulo="Manttone">
              <div className="grid gap-4 @sm:grid-cols-2">
                <Campo etiqueta="Estado de Manttone" id={`${id}-estadoManttoneId`}>
                  <SelectorLista
                    id={`${id}-estadoManttoneId`}
                    valor={valores.estadoManttoneId}
                    onCambio={cambiar('estadoManttoneId')}
                    opciones={manttone}
                  />
                </Campo>
                <Campo etiqueta="Estado de pago Manttone" id={`${id}-estadoPagoManttoneId`}>
                  <SelectorLista
                    id={`${id}-estadoPagoManttoneId`}
                    valor={valores.estadoPagoManttoneId}
                    onCambio={cambiar('estadoPagoManttoneId')}
                    opciones={pagoManttone}
                  />
                </Campo>
              </div>
            </SeccionFormulario>
          </div>

          <div className="flex min-w-0 flex-col gap-5">
            <SeccionFormulario className="@container" titulo="Montos y detracción (USD)">
              <dl className="grid grid-cols-2 gap-x-4 gap-y-3 @sm:grid-cols-3">
                <Dato etiqueta="Monto sin IGV">
                  <span className="cifras">{formatearMonto(registro.montoSinIgv)}</span>
                </Dato>
                <Dato etiqueta="Monto con IGV">
                  <span className="cifras">{formatearMonto(registro.montoConIgv)}</span>
                </Dato>
                <Dato etiqueta="Total sin detracción (aprox.)">
                  <span className="cifras">{formatearMonto(registro.totalSinDetraccion)}</span>
                </Dato>
              </dl>
              {registro.montoSinIgv === null ? (
                <p className="text-xs text-muted-foreground">
                  El servicio aún no tiene valorización final: los montos aparecerán cuando se
                  valide.
                </p>
              ) : null}
              <div className="grid gap-4 @sm:grid-cols-2 @lg:grid-cols-3">
                <Campo etiqueta="Status de pago" id={`${id}-detraccionEstado`}>
                  <SelectorLista
                    id={`${id}-detraccionEstado`}
                    valor={valores.detraccionEstado}
                    onCambio={cambiar('detraccionEstado')}
                    opciones={ESTADOS_DETRACCION.map((e) => ({
                      valor: e,
                      nombre: NOMBRE_ESTADO_DETRACCION[e],
                    }))}
                  />
                </Campo>
                <Campo
                  etiqueta="Monto de la detracción"
                  id={`${id}-detraccionMonto`}
                  ayuda={
                    noAplica
                      ? 'No aplica: no se resta del total.'
                      : registro.detraccionSugerida
                        ? `Sugerido: ${formatearMonto(registro.detraccionSugerida)} (${registro.detraccionPorcentaje} % del monto con IGV). Déjalo vacío para usarlo.`
                        : undefined
                  }
                >
                  <Input
                    inputMode="decimal"
                    className="cifras"
                    disabled={noAplica}
                    placeholder={registro.detraccionSugerida ?? undefined}
                    {...entrada('detraccionMonto')}
                  />
                </Campo>
                <Campo etiqueta="Fecha de pago" id={`${id}-detraccionFechaPago`}>
                  <Input
                    type="date"
                    max={hoy}
                    disabled={noAplica}
                    {...entrada('detraccionFechaPago')}
                  />
                </Campo>
              </div>
            </SeccionFormulario>

            <SeccionFormulario className="@container" titulo="Orden de compra y HES">
              <dl className="grid grid-cols-2 gap-x-4 gap-y-3 @sm:grid-cols-3">
                <Dato etiqueta="Orden de compra">
                  {registro.ordenCompra ?? NOMBRE_STATUS_DOCUMENTO[registro.statusOrdenCompra]}
                </Dato>
                <Dato etiqueta="HES">
                  {registro.hes ?? NOMBRE_STATUS_DOCUMENTO[registro.statusHes]}
                </Dato>
              </dl>
              <p className="text-xs text-muted-foreground">
                Los números de OC y HES se registran en la valorización del servicio (datos de
                Solgas).
              </p>
              <div className="grid gap-4 @sm:grid-cols-2 @lg:grid-cols-3">
                <Campo etiqueta="Fecha de OC" id={`${id}-fechaOrdenCompra`}>
                  <Input type="date" max={hoy} {...entrada('fechaOrdenCompra')} />
                </Campo>
                <Campo etiqueta="Fecha HES" id={`${id}-fechaHes`}>
                  <Input type="date" max={hoy} {...entrada('fechaHes')} />
                </Campo>
              </div>
            </SeccionFormulario>

            <SeccionFormulario className="@container" titulo="Facturación">
              <div className="grid gap-4 @sm:grid-cols-2 @lg:grid-cols-3">
                <Campo
                  etiqueta="N.° de factura"
                  id={`${id}-numeroFactura`}
                  ayuda="Con número, el servicio pasa a «Facturado»."
                >
                  <Input
                    {...entrada('numeroFactura')}
                    maxLength={LARGO_CONTROL_ADMINISTRATIVO.numeroFactura}
                  />
                </Campo>
                <Campo etiqueta="Fecha de facturación" id={`${id}-fechaFacturacion`}>
                  <Input type="date" max={hoy} {...entrada('fechaFacturacion')} />
                </Campo>
                <Campo etiqueta="Fecha de vencimiento" id={`${id}-fechaVencimiento`}>
                  <Input
                    type="date"
                    min={valores.fechaFacturacion || undefined}
                    {...entrada('fechaVencimiento')}
                  />
                </Campo>
              </div>
            </SeccionFormulario>

            <SeccionFormulario className="@container" titulo="Pago">
              <div className="grid gap-4 @sm:grid-cols-2 @lg:grid-cols-3">
                <Campo etiqueta="Pago real (USD)" id={`${id}-pagoReal`}>
                  <Input inputMode="decimal" className="cifras" {...entrada('pagoReal')} />
                </Campo>
                <Campo
                  etiqueta="Fecha de pago"
                  id={`${id}-fechaPago`}
                  ayuda="Con fecha, el servicio pasa a «Pagado»."
                >
                  <Input type="date" max={hoy} {...entrada('fechaPago')} />
                </Campo>
                <Campo etiqueta="Orden Telebanking" id={`${id}-ordenTelebanking`}>
                  <Input
                    {...entrada('ordenTelebanking')}
                    maxLength={LARGO_CONTROL_ADMINISTRATIVO.ordenTelebanking}
                  />
                </Campo>
              </div>
            </SeccionFormulario>
          </div>

          <SeccionFormulario className="xl:col-span-2" titulo="Observaciones">
            <Label htmlFor={`${id}-observaciones`} className="sr-only">
              Observaciones o comentarios
            </Label>
            <Textarea
              rows={3}
              maxLength={LARGO_CONTROL_ADMINISTRATIVO.observaciones}
              {...entrada('observaciones')}
            />
          </SeccionFormulario>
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
                <span>
                  Monto con IGV{' '}
                  <strong className="cifras">{formatearDinero(registro.montoConIgv, 'USD')}</strong>
                </span>
                <span>
                  Facturación{' '}
                  <strong>{NOMBRE_ESTADO_FACTURACION[registro.estadoFacturacion]}</strong>
                </span>
                <span>
                  Pago <strong>{NOMBRE_ESTADO_PAGO[registro.estadoPago]}</strong>
                </span>
              </>
            }
          >
            <Button
              type="button"
              variant="sobre-azul"
              disabled={!hayCambios || enviando}
              onClick={() => {
                setValores(iniciales);
                setError(null);
              }}
            >
              Descartar cambios
            </Button>
          </BarraAcciones>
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

const FILTRO_INICIAL = {
  q: '',
  baseId: TODOS,
  estado: TODOS,
  statusActaId: TODOS,
  facturacion: TODOS,
  pago: TODOS,
  mes: '',
};

export function PaginaAdministrativo() {
  const [filtro, setFiltro] = useState(FILTRO_INICIAL);
  const [pagina, setPagina] = useState(1);
  const [abierto, setAbierto] = useState<RegistroAdministrativo | null>(null);
  const [descargando, setDescargando] = useState(false);
  const idBuscar = useId();
  const idMes = useId();

  const bases = useBasesVisibles();
  const statusActa = useCatalogoItems('STATUS_ACTA');

  const opcion = (valor: string) => (valor === TODOS || valor === '' ? undefined : valor);
  const consultaFiltro = {
    q: filtro.q.trim() || undefined,
    baseId: opcion(filtro.baseId),
    estado: opcion(filtro.estado),
    statusActaId: opcion(filtro.statusActaId),
    facturacion: opcion(filtro.facturacion),
    pago: opcion(filtro.pago),
    mes: opcion(filtro.mes),
  };

  const consulta = useQuery({
    queryKey: ['administrativo', consultaFiltro, pagina],
    queryFn: () =>
      api.get<PaginaRegistros>('/administrativo', {
        query: { ...consultaFiltro, pagina, porPagina: POR_PAGINA },
      }),
    placeholderData: keepPreviousData,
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
        `/administrativo/exportar.xlsx${consultaTexto ? `?${consultaTexto}` : ''}`,
        `control-administrativo-${hoyISO()}.xlsx`,
      );
    } catch (error) {
      toast.error(mensajeDeError(error));
    } finally {
      setDescargando(false);
    }
  }

  const COLUMNAS = 12;

  return (
    <>
      <PageHeader
        titulo="Control de cobro"
        descripcion="Cobro de cada servicio. Los datos del servicio se llenan solos; el resto se registra al abrir cada fila."
        acciones={
          <Button variant="outline" onClick={descargar} disabled={descargando}>
            {descargando ? (
              <LoaderCircleIcon className="animate-spin" aria-hidden="true" />
            ) : (
              <DownloadIcon aria-hidden="true" />
            )}
            Descargar Excel
          </Button>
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
            placeholder="Instalación, acta, cliente, OT, factura u OC"
            className="w-72"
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
        <div className="grid gap-1.5">
          <Label htmlFor={idMes}>Mes de culminación</Label>
          <Input
            id={idMes}
            type="month"
            value={filtro.mes}
            onChange={(evento) => filtrar({ mes: evento.target.value })}
            className="w-44"
          />
        </div>
        <FiltroLista
          etiqueta="Estado del servicio"
          valor={filtro.estado}
          onCambio={(estado) => filtrar({ estado })}
          todos="Todos"
          opciones={Object.entries(NOMBRE_ESTADO_SERVICIO_ADMINISTRATIVO).map(
            ([valor, nombre]) => ({ valor, nombre }),
          )}
        />
        <FiltroLista
          etiqueta="Status acta"
          valor={filtro.statusActaId}
          onCambio={(statusActaId) => filtrar({ statusActaId })}
          todos="Todos"
          opciones={(statusActa.data ?? []).map((i) => ({ valor: String(i.id), nombre: i.nombre }))}
        />
        <FiltroLista
          etiqueta="Facturación"
          valor={filtro.facturacion}
          onCambio={(facturacion) => filtrar({ facturacion })}
          todos="Todas"
          opciones={Object.entries(NOMBRE_ESTADO_FACTURACION).map(([valor, nombre]) => ({
            valor,
            nombre,
          }))}
          ancho="w-36"
        />
        <FiltroLista
          etiqueta="Pago"
          valor={filtro.pago}
          onCambio={(pago) => filtrar({ pago })}
          todos="Todos"
          opciones={Object.entries(NOMBRE_ESTADO_PAGO).map(([valor, nombre]) => ({
            valor,
            nombre,
          }))}
          ancho="w-36"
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

      {consulta.isError ? (
        <div role="alert" className="rounded-md bg-error-fondo px-4 py-3 text-sm text-error">
          {mensajeDeError(consulta.error)}
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <div className="overflow-x-auto rounded-md border bg-card">
            <Table className="min-w-[1180px]">
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  {[
                    'N.° instalación',
                    'Codificación acta',
                    'Cliente',
                    'Tipo de trabajo',
                    'Base',
                    'Estado',
                  ].map((titulo) => (
                    <TableHead key={titulo} className="px-3">
                      {titulo}
                    </TableHead>
                  ))}
                  <TableHead className="px-3 text-right">Monto sin IGV</TableHead>
                  {['Status acta', 'OC', 'HES', 'Facturación', 'Pago'].map((titulo) => (
                    <TableHead key={titulo} className="px-3">
                      {titulo}
                    </TableHead>
                  ))}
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
                        ? 'No hay servicios con estos filtros.'
                        : 'Aún no hay servicios registrados.'}
                    </TableCell>
                  </TableRow>
                ) : (
                  datos.map((fila) => (
                    <TableRow key={fila.servicioId}>
                      <TableCell className="px-3">
                        <Button
                          variant="link"
                          className="cifras h-auto p-0 font-medium"
                          aria-label={`Abrir el registro de la instalación ${fila.instalacion}, acta ${fila.codigoActa}`}
                          onClick={() => setAbierto(fila)}
                        >
                          {fila.instalacion}
                        </Button>
                      </TableCell>
                      <TableCell className="px-3 text-xs">{fila.codigoActa}</TableCell>
                      <TableCell className="max-w-56 min-w-40 px-3 whitespace-normal">
                        <span className="line-clamp-2">{fila.cliente}</span>
                      </TableCell>
                      <TableCell className="max-w-44 min-w-36 px-3 whitespace-normal">
                        <span className="line-clamp-2">{fila.tipoTrabajo}</span>
                      </TableCell>
                      <TableCell className="px-3">{fila.base.codigo}</TableCell>
                      <TableCell className="px-3 whitespace-nowrap">
                        {NOMBRE_ESTADO_SERVICIO_ADMINISTRATIVO[fila.estadoServicio]}
                        {fila.vencido ? (
                          <span className="block text-xs text-error">Vencido</span>
                        ) : null}
                      </TableCell>
                      <TableCell className="cifras px-3 text-right">
                        {formatearMonto(fila.montoSinIgv)}
                      </TableCell>
                      <TableCell className="px-3">{fila.statusActa?.nombre ?? '—'}</TableCell>
                      <TableCell className="cifras px-3">
                        {fila.ordenCompra ?? NOMBRE_STATUS_DOCUMENTO[fila.statusOrdenCompra]}
                      </TableCell>
                      <TableCell className="cifras px-3">
                        {fila.hes ?? NOMBRE_STATUS_DOCUMENTO[fila.statusHes]}
                      </TableCell>
                      <TableCell className="px-3">
                        <TextoBadge
                          tono={fila.estadoFacturacion === 'FACTURADO' ? 'ok' : 'pendiente'}
                        >
                          {NOMBRE_ESTADO_FACTURACION[fila.estadoFacturacion]}
                        </TextoBadge>
                      </TableCell>
                      <TableCell className="px-3">
                        <TextoBadge tono={fila.estadoPago === 'PAGADO' ? 'ok' : 'pendiente'}>
                          {NOMBRE_ESTADO_PAGO[fila.estadoPago]}
                        </TextoBadge>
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
                : `${total.toLocaleString('es-PE')} servicio${total === 1 ? '' : 's'}`}
            </p>
            <nav
              aria-label="Paginación del control administrativo"
              className="flex items-center gap-2"
            >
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

      {abierto ? (
        <PantallaRegistro
          key={abierto.servicioId}
          registro={abierto}
          onGuardado={setAbierto}
          onCerrar={() => setAbierto(null)}
        />
      ) : null}
    </>
  );
}
