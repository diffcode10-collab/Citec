import { ETIQUETA_MOVIMIENTO_STOCK, type TipoMovimientoStock } from '@citec/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CircleAlertIcon, Trash2Icon } from 'lucide-react';
import { type FormEvent, useId, useRef, useState } from 'react';
import { toast } from 'sonner';
import { BuscadorOpciones } from '@/components/buscador-opciones';
import {
  BarraAcciones,
  FORMULARIO_PANTALLA,
  PantallaFormulario,
  SeccionFormulario,
} from '@/components/pantalla-formulario';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import {
  type MaterialDelServicio,
  type MovimientoStock,
  refrescarAlmacen,
  useMaterialDelServicio,
  useStockDeBase,
} from '@/lib/almacen';
import { api, mensajeDeError } from '@/lib/api';
import { formatearCantidad, hoyISO } from '@/lib/formato';

/**
 * Registro de un movimiento de almacén (REQ-116). La salida se arma sola con lo que al servicio le
 * falta llevar; la devolución, con lo que se llevó; el ingreso empieza vacío.
 */

interface MaterialOpcion {
  id: number;
  codigo: string;
  descripcion: string;
  unidad: string;
}

interface Linea {
  materialId: number;
  descripcion: string;
  unidad: string | null;
  /** «Falta llevar 5» o «Se llevó 3»: de dónde sale la cantidad. */
  detalle: string | null;
  /** Tope de la devolución: lo que el servicio se llevó. */
  maximo: number | null;
  cantidad: string;
}

const CANTIDAD = /^\d{1,10}(\.\d{1,4})?$/;

const TEXTOS: Record<TipoMovimientoStock, { titulo: string; boton: string; hecho: string }> = {
  INGRESO: {
    titulo: 'Registrar ingreso',
    boton: 'Registrar ingreso',
    hecho: 'Ingreso registrado',
  },
  SALIDA: { titulo: 'Entregar material', boton: 'Registrar salida', hecho: 'Salida registrada' },
  DEVOLUCION: {
    titulo: 'Devolver material',
    boton: 'Registrar devolución',
    hecho: 'Devolución registrada',
  },
};

function lineasIniciales(tipo: TipoMovimientoStock, datos: MaterialDelServicio | null): Linea[] {
  if (!datos || tipo === 'INGRESO') return [];
  return datos.lineas.flatMap((l): Linea[] => {
    const comun = { materialId: l.materialId, descripcion: l.descripcion, unidad: l.unidad };
    const entregado = Number(l.entregado);
    if (tipo === 'DEVOLUCION') {
      return entregado > 0
        ? [
            {
              ...comun,
              detalle: `Se llevó ${formatearCantidad(l.entregado)}`,
              maximo: entregado,
              cantidad: '',
            },
          ]
        : [];
    }
    const pendiente = Number(l.pendiente);
    if (pendiente <= 0) return [];
    // Se propone lo que falta, sin pasar lo que hay; el resto queda pendiente.
    const hay = Math.max(0, Number(l.stock ?? 0));
    return [
      {
        ...comun,
        detalle: `Falta llevar ${formatearCantidad(l.pendiente)}`,
        maximo: null,
        cantidad: hay >= pendiente ? l.pendiente : hay > 0 ? String(hay) : '',
      },
    ];
  });
}

function Formulario({
  tipo,
  baseId,
  datos,
  enviando,
  onEnviando,
  onCerrar,
}: {
  tipo: TipoMovimientoStock;
  baseId: number;
  datos: MaterialDelServicio | null;
  enviando: boolean;
  onEnviando: (enviando: boolean) => void;
  onCerrar: () => void;
}) {
  const id = useId();
  const queryClient = useQueryClient();
  const formulario = useRef<HTMLFormElement>(null);
  const [lineas, setLineas] = useState(() => lineasIniciales(tipo, datos));
  const [fecha, setFecha] = useState(hoyISO());
  const [referencia, setReferencia] = useState('');
  const [motivo, setMotivo] = useState('');
  const [validado, setValidado] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const existencias = useStockDeBase(baseId);
  const stock = new Map((existencias.data ?? []).map((e) => [e.materialId, e.stock]));
  const materiales = useQuery({
    queryKey: ['materiales', { activo: true }],
    queryFn: () => api.get<MaterialOpcion[]>('/materiales', { query: { activo: true } }),
    enabled: tipo !== 'DEVOLUCION',
  });
  const elegidos = new Set(lineas.map((l) => l.materialId));
  const opciones = (materiales.data ?? [])
    .filter((m) => !elegidos.has(m.id))
    .map((m) => ({ valor: String(m.id), etiqueta: `${m.codigo} · ${m.descripcion}` }));

  const conCantidad = lineas.filter((l) => l.cantidad.trim() !== '' && Number(l.cantidad) !== 0);
  const hay = (l: Linea) => Math.max(0, Number(stock.get(l.materialId) ?? 0));
  const excedidas =
    tipo === 'SALIDA' && existencias.isSuccess
      ? conCantidad.filter((l) => Number(l.cantidad) > hay(l))
      : [];
  const pideMotivo = excedidas.length > 0;

  function errorDe(linea: Linea): string | null {
    const texto = linea.cantidad.trim();
    if (texto === '') return null;
    if (!CANTIDAD.test(texto)) return 'Número con hasta 4 decimales';
    if (linea.maximo !== null && Number(texto) > linea.maximo) {
      return `No puede pasar de ${formatearCantidad(linea.maximo)}`;
    }
    return null;
  }

  async function enviar(evento: FormEvent) {
    evento.preventDefault();
    setValidado(true);
    setError(null);
    const conError = lineas.some((l) => errorDe(l) !== null);
    if (conError || fecha === '' || fecha > hoyISO() || (pideMotivo && motivo.trim().length < 3)) {
      requestAnimationFrame(() =>
        formulario.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(),
      );
      return;
    }
    if (conCantidad.length === 0) {
      setError('Indica la cantidad de al menos un material');
      return;
    }
    onEnviando(true);
    try {
      const { advertencias } = await api.post<{
        movimientos: MovimientoStock[];
        advertencias: string[];
      }>('/stock-materiales/movimientos', {
        tipo,
        ...(datos ? { servicioId: datos.servicio.id } : { baseId }),
        fecha,
        referencia: referencia.trim() || null,
        motivo: pideMotivo ? motivo.trim() : null,
        lineas: conCantidad.map((l) => ({
          materialId: l.materialId,
          cantidad: l.cantidad.trim(),
        })),
      });
      toast.success(TEXTOS[tipo].hecho);
      for (const texto of advertencias) toast.warning(texto);
      await refrescarAlmacen(queryClient);
      onCerrar();
    } catch (causa) {
      setError(mensajeDeError(causa));
      onEnviando(false);
    }
  }

  const fechaMala = validado && (fecha === '' || fecha > hoyISO());
  const motivoMalo = validado && pideMotivo && motivo.trim().length < 3;
  return (
    <form
      ref={formulario}
      onSubmit={(evento) => void enviar(evento)}
      noValidate
      className={FORMULARIO_PANTALLA}
    >
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_26rem]">
        <SeccionFormulario titulo="Materiales">
          {datos && datos.porVerificar.length > 0 ? (
            <p className="rounded-md bg-muted px-3 py-2 text-sm text-muted-foreground">
              Escritos a mano en la ficha, no se descuentan del stock:{' '}
              {datos.porVerificar.join(', ')}.
            </p>
          ) : null}
          {lineas.length > 0 ? (
            <ul className="flex flex-col divide-y">
              {lineas.map((linea, indice) => {
                const campo = `${id}-linea-${linea.materialId}`;
                const problema = errorDe(linea);
                const pasa = excedidas.includes(linea);
                return (
                  <li
                    key={linea.materialId}
                    className="flex flex-wrap items-start gap-3 py-3 first:pt-0 last:pb-0"
                  >
                    <div className="min-w-48 flex-1">
                      <Label htmlFor={campo} className="text-sm leading-snug font-medium">
                        {linea.descripcion}
                      </Label>
                      <p id={`${campo}-ayuda`} className="mt-0.5 text-xs text-muted-foreground">
                        {[
                          linea.detalle,
                          existencias.isSuccess
                            ? `hay ${formatearCantidad(stock.get(linea.materialId) ?? 0)} en almacén`
                            : null,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                      {problema || pasa ? (
                        <p
                          id={`${campo}-error`}
                          className={
                            problema
                              ? 'mt-0.5 text-xs text-error'
                              : 'mt-0.5 text-xs text-advertencia'
                          }
                        >
                          {problema ?? 'Sale más de lo que hay: indica el motivo'}
                        </p>
                      ) : null}
                    </div>
                    <div className="flex items-center gap-2">
                      <Input
                        id={campo}
                        inputMode="decimal"
                        autoComplete="off"
                        disabled={enviando}
                        value={linea.cantidad}
                        aria-invalid={problema !== null || undefined}
                        aria-describedby={`${campo}-ayuda${problema || pasa ? ` ${campo}-error` : ''}`}
                        onChange={(evento) => {
                          const cantidad = evento.target.value;
                          setLineas((actual) =>
                            actual.map((l, i) => (i === indice ? { ...l, cantidad } : l)),
                          );
                        }}
                        className="cifras h-8 w-24 text-right"
                      />
                      <span className="w-12 text-xs text-muted-foreground">{linea.unidad}</span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        disabled={enviando}
                        aria-label={`Quitar ${linea.descripcion}`}
                        onClick={() => setLineas((actual) => actual.filter((_, i) => i !== indice))}
                      >
                        <Trash2Icon aria-hidden="true" />
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">
              {tipo === 'DEVOLUCION'
                ? 'El servicio no tiene material por devolver.'
                : tipo === 'SALIDA'
                  ? 'El servicio no tiene material pendiente en su lista. Puedes agregar otro.'
                  : 'Agrega los materiales que ingresan.'}
            </p>
          )}
          {tipo === 'DEVOLUCION' ? null : (
            <div className="grid gap-1.5">
              <Label htmlFor={`${id}-agregar`}>Agregar material</Label>
              <BuscadorOpciones
                // Al agregar uno, el campo vuelve a quedar vacío para buscar el siguiente.
                key={lineas.length}
                id={`${id}-agregar`}
                opciones={opciones}
                valor={null}
                disabled={enviando}
                placeholder={materiales.isLoading ? 'Cargando…' : 'Código o nombre'}
                onCambiar={(valor) => {
                  const material = materiales.data?.find((m) => String(m.id) === valor);
                  if (!material) return;
                  setLineas((actual) => [
                    ...actual,
                    {
                      materialId: material.id,
                      descripcion: material.descripcion,
                      unidad: material.unidad,
                      detalle: tipo === 'SALIDA' ? 'Fuera de su lista' : null,
                      maximo: null,
                      cantidad: '',
                    },
                  ]);
                }}
              />
            </div>
          )}
        </SeccionFormulario>

        <SeccionFormulario titulo="Datos del movimiento">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-1">
            <div className="grid content-start gap-1.5">
              <Label htmlFor={`${id}-fecha`}>Fecha</Label>
              <Input
                id={`${id}-fecha`}
                type="date"
                max={hoyISO()}
                disabled={enviando}
                value={fecha}
                aria-invalid={fechaMala || undefined}
                aria-describedby={fechaMala ? `${id}-fecha-error` : undefined}
                onChange={(evento) => setFecha(evento.target.value)}
              />
              {fechaMala ? (
                <p id={`${id}-fecha-error`} className="text-xs text-error">
                  Indica una fecha que no sea posterior a hoy
                </p>
              ) : null}
            </div>
            <div className="grid content-start gap-1.5">
              <Label htmlFor={`${id}-referencia`}>Guía o factura (opcional)</Label>
              <Input
                id={`${id}-referencia`}
                autoComplete="off"
                maxLength={120}
                disabled={enviando}
                value={referencia}
                onChange={(evento) => setReferencia(evento.target.value)}
              />
            </div>
          </div>
          {pideMotivo ? (
            <div className="grid gap-1.5">
              <Label htmlFor={`${id}-motivo`}>Por qué sale más de lo que hay</Label>
              <Input
                id={`${id}-motivo`}
                autoComplete="off"
                maxLength={300}
                disabled={enviando}
                value={motivo}
                aria-invalid={motivoMalo || undefined}
                aria-describedby={motivoMalo ? `${id}-motivo-error` : undefined}
                onChange={(evento) => setMotivo(evento.target.value)}
              />
              {motivoMalo ? (
                <p id={`${id}-motivo-error`} className="text-xs text-error">
                  Indica el motivo (al menos 3 caracteres)
                </p>
              ) : null}
            </div>
          ) : null}
        </SeccionFormulario>
      </div>
      {/* Pegado a la barra: con muchas líneas, el aviso se ve desde cualquier parte. */}
      <div className="sticky bottom-0 z-10 mt-auto">
        {error ? (
          <p
            role="alert"
            className="mb-2 flex items-start gap-2 rounded-md bg-error-fondo px-3 py-2 text-sm text-error"
          >
            <CircleAlertIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            {error}
          </p>
        ) : null}
        <BarraAcciones
          textoConfirmar={TEXTOS[tipo].boton}
          enviando={enviando}
          resumen={
            <span aria-live="polite">
              {conCantidad.length === 0 ? (
                'Aún no hay materiales con cantidad'
              ) : (
                <>
                  <strong className="cifras">{conCantidad.length}</strong>{' '}
                  {conCantidad.length === 1 ? 'material' : 'materiales'} con cantidad
                </>
              )}
            </span>
          }
        />
      </div>
    </form>
  );
}

export interface MovimientoAbierto {
  tipo: TipoMovimientoStock;
  /** El servicio que se lleva o devuelve; `null` en un ingreso. */
  servicio: { id: number; codigoActa: string } | null;
}

export function DialogoMovimiento({
  abierto,
  base,
  onCerrar,
}: {
  abierto: MovimientoAbierto;
  base: { id: number; nombre: string };
  onCerrar: () => void;
}) {
  const { tipo, servicio } = abierto;
  const consulta = useMaterialDelServicio(servicio?.id ?? null);
  const [enviando, setEnviando] = useState(false);
  // Datos del momento en que se abrió: si llega una actualización, no pisa lo que se escribe.
  return (
    <PantallaFormulario
      titulo={TEXTOS[tipo].titulo}
      descripcion={
        servicio
          ? `${ETIQUETA_MOVIMIENTO_STOCK[tipo]} del servicio ${servicio.codigoActa}, base ${base.nombre}.`
          : `Material que llega a la base ${base.nombre}.`
      }
      onCerrar={onCerrar}
      bloqueado={enviando}
    >
      {servicio && consulta.isError ? (
        <p role="alert" className="rounded-md bg-error-fondo px-4 py-3 text-sm text-error">
          {mensajeDeError(consulta.error)}
        </p>
      ) : servicio && (!consulta.data || (consulta.isFetching && !enviando)) ? (
        <Skeleton className="h-40 w-full" />
      ) : (
        <Formulario
          tipo={tipo}
          baseId={consulta.data?.servicio.base.id ?? base.id}
          datos={servicio ? consulta.data! : null}
          enviando={enviando}
          onEnviando={setEnviando}
          onCerrar={onCerrar}
        />
      )}
    </PantallaFormulario>
  );
}
