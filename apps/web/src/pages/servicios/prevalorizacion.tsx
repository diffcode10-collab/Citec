import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { LoaderCircleIcon, PlusIcon } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { PageHeader } from '@/components/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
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
import { useAuth } from '@/lib/auth';
import { formatearFecha, formatearFechaHora } from '@/lib/formato';
import { puedeOperar } from '@/lib/permisos';

// ───────────── Tipos (reflejan el contrato de /api/valorizaciones) ─────────────

type Seccion = 'SUMINISTRO' | 'MANO_OBRA' | 'FACILIDAD' | 'ACTIVIDAD_SECUNDARIA' | 'GRUA' | 'OTRO';
type EstadoVersion =
  'BORRADOR' | 'PRELIMINAR' | 'EN_ACTUALIZACION' | 'POR_VALIDAR' | 'OBSERVADA' | 'FINAL';
type Moneda = 'USD' | 'PEN';

interface Linea {
  id: number;
  seccion: Seccion;
  origen: string;
  orden: number;
  partidaId: number | null;
  materialId: number | null;
  perfilId: number | null;
  tipoOtroId: number | null;
  descripcion: string;
  unidad: string | null;
  cantidad: string;
  moneda: Moneda;
  costoUnitario: string;
  precioUnitario: string;
  montoPropuesto: string | null;
  cobrable: boolean;
  aplicaRecargo: boolean;
  costoUsd: string;
  ingresoUsd: string;
}

interface Version {
  id: number;
  servicioId: number;
  numero: number;
  estado: EstadoVersion;
  numeroCotizacion: string | null;
  tipoCambio: string;
  fechaTipoCambio: string;
  factorRentabilidad: string;
  recargoPorcentaje: string;
  igvPorcentaje: string;
  ingresoUsd: string;
  costoUsd: string;
  margenUsd: string;
  igvUsd: string;
  totalUsd: string;
  creadoEn: string;
  cerradoEn: string | null;
  lineas: Linea[];
}

interface RefCorta {
  id: number;
  codigo: string;
  nombre: string;
}

interface Servicio {
  id: number;
  ot: string;
  baseId: number;
  codigoActa: string;
  estado: string;
  fechaLimite: string;
  anuladoEn: string | null;
  instalacion: { id: number; numero: string; razonSocial: string };
  base: RefCorta;
  actividad: RefCorta;
  tanque: { id: number; serie: string; capacidadGal: string } | null;
}

interface TarifaVigente {
  monto: string;
  moneda: Moneda;
}

interface PartidaOpcion {
  id: number;
  codigo: string;
  descripcion: string;
  unidad: string;
  tarifaVigente?: TarifaVigente | null;
}

interface MaterialOpcion {
  id: number;
  codigo: string;
  descripcion: string;
  unidad: string;
  precioVigente: { costo: string; moneda: Moneda } | null;
}

interface SugerenciaPartida {
  id: number;
  partidaId: number;
  cantidadSugerida: string;
  partida: PartidaOpcion;
}

// ───────────── Constantes ─────────────

const SIN = '__sin__';
const DECIMAL = /^\d{1,10}(\.\d{1,4})?$/;

const ORDEN_SECCIONES: readonly Seccion[] = [
  'SUMINISTRO',
  'MANO_OBRA',
  'FACILIDAD',
  'ACTIVIDAD_SECUNDARIA',
  'GRUA',
  'OTRO',
];

const SECCIONES: Record<Seccion, { titulo: string; descripcion: string }> = {
  SUMINISTRO: {
    titulo: 'A. Suministros',
    descripcion: 'Materiales y repuestos que CITEC compra para el servicio.',
  },
  MANO_OBRA: {
    titulo: 'B.1 Mano de obra',
    descripcion: 'Personal propio. El recargo horario se aplica según la condición del servicio.',
  },
  FACILIDAD: {
    titulo: 'B.2 Transporte y facilidades',
    descripcion: 'Movilidad, viáticos y facilidades para ejecutar el servicio.',
  },
  ACTIVIDAD_SECUNDARIA: {
    titulo: 'B.3 Actividades secundarias',
    descripcion: 'Partidas del contrato. El precio toma la tarifa vigente del tarifario.',
  },
  GRUA: {
    titulo: 'B.4 Grúa y maniobras',
    descripcion: 'Grúa y maniobras. Registra su costo; el supervisor puede proponer un monto.',
  },
  OTRO: {
    titulo: 'B.5 Otros adicionales',
    descripcion: 'Andamios, obra civil u otros adicionales. Siempre con su costo.',
  },
};

const ETIQUETA_ESTADO_VERSION: Record<EstadoVersion, string> = {
  BORRADOR: 'Borrador',
  PRELIMINAR: 'Preliminar',
  EN_ACTUALIZACION: 'En actualización',
  POR_VALIDAR: 'Por validar',
  OBSERVADA: 'Observada',
  FINAL: 'Final',
};

function claveVersion(servicioId: number) {
  return ['valorizacion', servicioId] as const;
}

// ───────────── Encabezado del servicio ─────────────

function Dato({ etiqueta, valor }: { etiqueta: string; valor: string | null }) {
  return (
    <div>
      <p className="text-xs text-muted-foreground">{etiqueta}</p>
      <p className="text-sm">{valor || '—'}</p>
    </div>
  );
}

// ───────────── Formulario de línea (alta y edición) ─────────────

const esquemaLinea = z.object({
  descripcion: z.string().trim().min(1, 'Indica la descripción').max(400, 'Máximo 400 caracteres'),
  unidad: z.string().trim().max(20, 'Máximo 20 caracteres'),
  cantidad: z.string().trim(),
  moneda: z.enum(['USD', 'PEN']),
  costoUnitario: z.string().trim(),
  precioUnitario: z.string().trim(),
  montoPropuesto: z.string().trim(),
  cobrable: z.enum(['true', 'false']),
  aplicaRecargo: z.enum(['true', 'false']),
  materialId: z.string(),
  partidaId: z.string(),
});
type ValoresLinea = z.infer<typeof esquemaLinea>;

function validarLinea(seccion: Seccion, editando: boolean) {
  return esquemaLinea.superRefine((v, ctx) => {
    if (!DECIMAL.test(v.cantidad) || Number(v.cantidad) <= 0) {
      ctx.addIssue({
        path: ['cantidad'],
        code: 'custom',
        message: 'Indica una cantidad mayor que cero',
      });
    }
    if (!editando && seccion === 'ACTIVIDAD_SECUNDARIA' && v.partidaId === '') {
      ctx.addIssue({ path: ['partidaId'], code: 'custom', message: 'Elige la partida' });
    }
    const costoManual =
      seccion === 'MANO_OBRA' ||
      seccion === 'FACILIDAD' ||
      seccion === 'GRUA' ||
      seccion === 'OTRO' ||
      (seccion === 'SUMINISTRO' && v.materialId === SIN);
    if (!editando && costoManual && v.costoUnitario === '') {
      ctx.addIssue({
        path: ['costoUnitario'],
        code: 'custom',
        message: 'Indica el costo unitario',
      });
    }
    for (const campo of ['costoUnitario', 'precioUnitario', 'montoPropuesto'] as const) {
      if (v[campo] !== '' && !DECIMAL.test(v[campo])) {
        ctx.addIssue({
          path: [campo],
          code: 'custom',
          message: 'Número no válido (hasta 4 decimales)',
        });
      }
    }
    if (
      (seccion === 'GRUA' || seccion === 'OTRO') &&
      DECIMAL.test(v.costoUnitario) &&
      Number(v.costoUnitario) <= 0
    ) {
      ctx.addIssue({
        path: ['costoUnitario'],
        code: 'custom',
        message: 'El costo debe ser mayor que cero',
      });
    }
  });
}

function DialogoLinea({
  versionId,
  servicioId,
  seccion,
  linea,
  partidas,
  materiales,
  onCerrar,
}: {
  versionId: number;
  servicioId: number;
  seccion: Seccion;
  /** Línea existente para editar, o `null` para agregar. */
  linea: Linea | null;
  partidas: PartidaOpcion[];
  materiales: MaterialOpcion[];
  onCerrar: () => void;
}) {
  const queryClient = useQueryClient();
  const editando = linea !== null;
  const resolver = useMemo(() => zodResolver(validarLinea(seccion, editando)), [seccion, editando]);

  const form = useForm<ValoresLinea>({
    resolver,
    defaultValues: {
      descripcion: linea?.descripcion ?? '',
      unidad: linea?.unidad ?? '',
      cantidad: linea?.cantidad ?? '1',
      moneda: linea?.moneda ?? 'USD',
      costoUnitario: linea?.costoUnitario ?? '',
      precioUnitario: linea?.precioUnitario ?? '',
      montoPropuesto: linea?.montoPropuesto ?? '',
      cobrable: linea ? (linea.cobrable ? 'true' : 'false') : 'true',
      aplicaRecargo: linea
        ? linea.aplicaRecargo
          ? 'true'
          : 'false'
        : seccion === 'MANO_OBRA'
          ? 'true'
          : 'false',
      materialId: SIN,
      partidaId: '',
    },
  });

  function elegirMaterial(valor: string) {
    form.setValue('materialId', valor);
    const material = materiales.find((m) => String(m.id) === valor);
    if (material) {
      form.setValue('descripcion', `${material.codigo} · ${material.descripcion}`);
      form.setValue('unidad', material.unidad);
      if (material.precioVigente) form.setValue('moneda', material.precioVigente.moneda);
    }
  }

  function elegirPartida(valor: string) {
    form.setValue('partidaId', valor, { shouldValidate: true });
    const partida = partidas.find((p) => String(p.id) === valor);
    if (partida) {
      form.setValue('descripcion', `${partida.codigo} · ${partida.descripcion}`);
      form.setValue('unidad', partida.unidad);
      if (partida.tarifaVigente) form.setValue('moneda', partida.tarifaVigente.moneda);
    }
  }

  async function enviar(valores: ValoresLinea) {
    try {
      let version: Version;
      if (editando) {
        version = await api.post<Version>(
          `/valorizaciones/${versionId}/lineas/${linea.id}/editar`,
          {
            descripcion: valores.descripcion,
            unidad: valores.unidad || null,
            cantidad: valores.cantidad,
            moneda: valores.moneda,
            cobrable: valores.cobrable === 'true',
            costoUnitario: valores.costoUnitario || undefined,
            precioUnitario: valores.precioUnitario || undefined,
            montoPropuesto: seccion === 'GRUA' ? valores.montoPropuesto || null : undefined,
            aplicaRecargo: seccion === 'MANO_OBRA' ? valores.aplicaRecargo === 'true' : undefined,
          },
        );
      } else {
        version = await api.post<Version>(
          `/valorizaciones/${versionId}/lineas`,
          cuerpoAgregar(seccion, valores),
        );
      }
      queryClient.setQueryData(claveVersion(servicioId), version);
      toast.success(editando ? 'Línea actualizada' : 'Línea agregada');
      onCerrar();
    } catch (error) {
      toast.error(mensajeDeError(error));
    }
  }

  const enviando = form.formState.isSubmitting;
  const materialId = form.watch('materialId');
  const conMaterial = seccion === 'SUMINISTRO' && materialId !== SIN;
  const esActividad = seccion === 'ACTIVIDAD_SECUNDARIA';
  const muestraCosto = !esActividad && !conMaterial;

  return (
    <Dialog open onOpenChange={(abierto) => (abierto || enviando ? undefined : onCerrar())}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {editando ? 'Editar línea' : 'Agregar línea'} · {SECCIONES[seccion].titulo}
          </DialogTitle>
          <DialogDescription>{SECCIONES[seccion].descripcion}</DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form
            onSubmit={(evento) => void form.handleSubmit(enviar)(evento)}
            noValidate
            className="flex flex-col gap-4"
          >
            {!editando && esActividad ? (
              <FormField
                control={form.control}
                name="partidaId"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Partida del contrato</FormLabel>
                    <Select value={field.value} onValueChange={elegirPartida} disabled={enviando}>
                      <FormControl>
                        <SelectTrigger className="w-full">
                          <SelectValue placeholder="Elige la partida" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {partidas.map((partida) => (
                          <SelectItem key={partida.id} value={String(partida.id)}>
                            {partida.codigo} · {partida.descripcion}
                            {partida.tarifaVigente
                              ? ` — ${partida.tarifaVigente.moneda} ${partida.tarifaVigente.monto}`
                              : ''}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormDescription>
                      El precio toma la tarifa vigente del contrato.
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
            ) : null}

            {!editando && seccion === 'SUMINISTRO' ? (
              <FormField
                control={form.control}
                name="materialId"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Material del catálogo</FormLabel>
                    <Select value={field.value} onValueChange={elegirMaterial} disabled={enviando}>
                      <FormControl>
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value={SIN}>Sin material (costo manual)</SelectItem>
                        {materiales.map((material) => (
                          <SelectItem key={material.id} value={String(material.id)}>
                            {material.codigo} · {material.descripcion}
                            {material.precioVigente
                              ? ` — ${material.precioVigente.moneda} ${material.precioVigente.costo}`
                              : ''}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormDescription>
                      Al elegir un material se toma su precio vigente como costo.
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
            ) : null}

            <FormField
              control={form.control}
              name="descripcion"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Descripción</FormLabel>
                  <FormControl>
                    <Textarea
                      rows={2}
                      maxLength={400}
                      autoComplete="off"
                      disabled={enviando}
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <div className="grid gap-4 sm:grid-cols-3">
              <FormField
                control={form.control}
                name="cantidad"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Cantidad</FormLabel>
                    <FormControl>
                      <Input
                        inputMode="decimal"
                        autoComplete="off"
                        disabled={enviando}
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="unidad"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Unidad</FormLabel>
                    <FormControl>
                      <Input
                        autoComplete="off"
                        placeholder="UND, HH…"
                        disabled={enviando}
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="moneda"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Moneda</FormLabel>
                    <Select
                      value={field.value}
                      onValueChange={field.onChange}
                      disabled={enviando || (esActividad && !editando)}
                    >
                      <FormControl>
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="USD">USD</SelectItem>
                        <SelectItem value="PEN">PEN</SelectItem>
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>

            {muestraCosto || editando ? (
              <div className="grid gap-4 sm:grid-cols-2">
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
                          disabled={enviando}
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="precioUnitario"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Precio unitario</FormLabel>
                      <FormControl>
                        <Input
                          inputMode="decimal"
                          autoComplete="off"
                          placeholder={esActividad ? 'Tarifa del contrato' : 'Costo × factor'}
                          disabled={enviando}
                          {...field}
                        />
                      </FormControl>
                      <FormDescription>
                        Opcional. Si lo dejas vacío, lo calcula el servidor.
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
            ) : null}

            {seccion === 'GRUA' ? (
              <FormField
                control={form.control}
                name="montoPropuesto"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Monto propuesto</FormLabel>
                    <FormControl>
                      <Input
                        inputMode="decimal"
                        autoComplete="off"
                        disabled={enviando}
                        {...field}
                      />
                    </FormControl>
                    <FormDescription>
                      Opcional. Monto que propone el supervisor del cliente.
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
            ) : null}

            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                control={form.control}
                name="cobrable"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>¿Cobrable al cliente?</FormLabel>
                    <Select value={field.value} onValueChange={field.onChange} disabled={enviando}>
                      <FormControl>
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="true">Sí</SelectItem>
                        <SelectItem value="false">No</SelectItem>
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
              {seccion === 'MANO_OBRA' ? (
                <FormField
                  control={form.control}
                  name="aplicaRecargo"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>¿Aplica recargo horario?</FormLabel>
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
                          <SelectItem value="true">Sí</SelectItem>
                          <SelectItem value="false">No</SelectItem>
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              ) : null}
            </div>

            <DialogFooter className="mt-1">
              <Button type="button" variant="outline" disabled={enviando} onClick={onCerrar}>
                Cancelar
              </Button>
              <Button type="submit" disabled={enviando}>
                {enviando ? <LoaderCircleIcon className="animate-spin" aria-hidden="true" /> : null}
                {editando ? 'Guardar cambios' : 'Agregar línea'}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

/** Arma el cuerpo de `POST .../lineas` según la sección. */
function cuerpoAgregar(seccion: Seccion, v: ValoresLinea): Record<string, unknown> {
  const base: Record<string, unknown> = {
    seccion,
    descripcion: v.descripcion,
    unidad: v.unidad || undefined,
    cantidad: v.cantidad,
    cobrable: v.cobrable === 'true',
    precioUnitario: v.precioUnitario || undefined,
  };
  if (seccion === 'ACTIVIDAD_SECUNDARIA') {
    return { ...base, partidaId: Number(v.partidaId) };
  }
  if (seccion === 'SUMINISTRO' && v.materialId !== SIN) {
    return { ...base, materialId: Number(v.materialId) };
  }
  const cuerpo: Record<string, unknown> = {
    ...base,
    moneda: v.moneda,
    costoUnitario: v.costoUnitario || undefined,
  };
  if (seccion === 'MANO_OBRA') cuerpo.aplicaRecargo = v.aplicaRecargo === 'true';
  if (seccion === 'GRUA') cuerpo.montoPropuesto = v.montoPropuesto || undefined;
  return cuerpo;
}

// ───────────── Cierre como PRELIMINAR ─────────────

function DialogoCerrar({
  versionId,
  servicioId,
  onCerrado,
  onAbiertoChange,
}: {
  versionId: number;
  servicioId: number;
  onCerrado: () => void;
  onAbiertoChange: (abierto: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const [numero, setNumero] = useState('');
  const [enviando, setEnviando] = useState(false);

  async function confirmar() {
    setEnviando(true);
    try {
      const version = await api.post<Version>(`/valorizaciones/${versionId}/cerrar`, {
        numeroCotizacion: numero.trim() || undefined,
      });
      queryClient.setQueryData(claveVersion(servicioId), version);
      await queryClient.invalidateQueries({ queryKey: ['servicios'] });
      toast.success(
        `Prevalorización cerrada · cotización ${version.numeroCotizacion ?? ''}`.trim(),
      );
      onCerrado();
    } catch (error) {
      toast.error(mensajeDeError(error));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Dialog open onOpenChange={(abierto) => (enviando ? undefined : onAbiertoChange(abierto))}>
      <DialogContent role="alertdialog" showCloseButton={false} className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Cerrar como preliminar</DialogTitle>
          <DialogDescription>
            La prevalorización queda en solo lectura y se le asigna el número de cotización. Para
            cambiarla después tendrás que abrir una versión nueva.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-1.5">
          <label htmlFor="cerrar-numero" className="text-sm font-medium">
            Número de cotización (opcional)
          </label>
          <Input
            id="cerrar-numero"
            value={numero}
            onChange={(evento) => setNumero(evento.target.value)}
            placeholder="Se genera automáticamente si lo dejas vacío"
            autoComplete="off"
            maxLength={40}
            disabled={enviando}
          />
        </div>
        <DialogFooter>
          <Button variant="outline" disabled={enviando} onClick={() => onAbiertoChange(false)}>
            Cancelar
          </Button>
          <Button disabled={enviando} onClick={() => void confirmar()}>
            {enviando ? <LoaderCircleIcon className="animate-spin" aria-hidden="true" /> : null}
            Cerrar como preliminar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ───────────── Sugerencias de actividades secundarias ─────────────

function Sugerencias({
  versionId,
  actividadId,
  capacidadGal,
  onActualizado,
  lineas,
}: {
  versionId: number;
  actividadId: number;
  capacidadGal: string | null;
  onActualizado: (version: Version) => void;
  lineas: Linea[];
}) {
  const [agregando, setAgregando] = useState<number | null>(null);

  const consulta = useQuery({
    queryKey: ['actividad', actividadId, 'sugerencias', capacidadGal],
    queryFn: () =>
      api.get<SugerenciaPartida[]>(`/actividades/${actividadId}/sugerencias`, {
        query: { capacidadGal: capacidadGal ?? undefined },
      }),
  });

  const yaAgregadas = new Set(
    lineas.map((l) => l.partidaId).filter((id): id is number => id !== null),
  );
  const sugerencias = consulta.data ?? [];

  async function agregar(sugerencia: SugerenciaPartida) {
    setAgregando(sugerencia.partidaId);
    try {
      const version = await api.post<Version>(`/valorizaciones/${versionId}/lineas`, {
        seccion: 'ACTIVIDAD_SECUNDARIA',
        descripcion: `${sugerencia.partida.codigo} · ${sugerencia.partida.descripcion}`,
        unidad: sugerencia.partida.unidad || undefined,
        cantidad: sugerencia.cantidadSugerida || '1',
        partidaId: sugerencia.partidaId,
      });
      onActualizado(version);
      toast.success('Partida agregada');
    } catch (error) {
      toast.error(mensajeDeError(error));
    } finally {
      setAgregando(null);
    }
  }

  if (consulta.isLoading || sugerencias.length === 0) return null;

  return (
    <div className="rounded-md border border-dashed p-3">
      <p className="mb-2 text-xs font-medium text-muted-foreground">
        Sugerencias según la actividad {capacidadGal ? `y el tanque (${capacidadGal} gal)` : ''}
      </p>
      <ul className="flex flex-wrap gap-2">
        {sugerencias.map((sugerencia) => {
          const puesta = yaAgregadas.has(sugerencia.partidaId);
          return (
            <li key={sugerencia.id}>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={puesta || agregando !== null}
                onClick={() => void agregar(sugerencia)}
              >
                {agregando === sugerencia.partidaId ? (
                  <LoaderCircleIcon className="animate-spin" aria-hidden="true" />
                ) : (
                  <PlusIcon aria-hidden="true" />
                )}
                <span className="cifras">{sugerencia.partida.codigo}</span>
                {sugerencia.partida.tarifaVigente ? (
                  <span className="text-muted-foreground">
                    {sugerencia.partida.tarifaVigente.moneda}{' '}
                    {sugerencia.partida.tarifaVigente.monto}
                  </span>
                ) : null}
                {puesta ? <span className="text-muted-foreground">· agregada</span> : null}
              </Button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// ───────────── Panel de una sección ─────────────

function SeccionPanel({
  seccion,
  lineas,
  editable,
  onAgregar,
  onEditar,
  onQuitar,
  children,
}: {
  seccion: Seccion;
  lineas: Linea[];
  editable: boolean;
  onAgregar: () => void;
  onEditar: (linea: Linea) => void;
  onQuitar: (linea: Linea) => void;
  children?: ReactNode;
}) {
  const { titulo, descripcion } = SECCIONES[seccion];
  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="font-semibold">{titulo}</h3>
          <p className="text-xs text-muted-foreground">{descripcion}</p>
        </div>
        {editable ? (
          <Button variant="outline" size="sm" onClick={onAgregar}>
            <PlusIcon aria-hidden="true" />
            Agregar línea
          </Button>
        ) : null}
      </div>

      {children}

      {lineas.length === 0 ? (
        <p className="rounded-md border border-dashed px-3 py-6 text-center text-sm text-muted-foreground">
          Sin líneas en esta sección.
        </p>
      ) : (
        <div
          role="region"
          aria-label={titulo}
          tabIndex={0}
          className="overflow-x-auto rounded-md border outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          <Table>
            <caption className="sr-only">{titulo}</caption>
            <TableHeader className="bg-muted">
              <TableRow className="hover:bg-transparent">
                <TableHead className="h-9 px-3 text-xs font-semibold">Descripción</TableHead>
                <TableHead className="h-9 px-3 text-xs font-semibold">Unidad</TableHead>
                <TableHead className="h-9 px-3 text-right text-xs font-semibold">
                  Cantidad
                </TableHead>
                <TableHead className="h-9 px-3 text-right text-xs font-semibold">
                  Costo unit.
                </TableHead>
                <TableHead className="h-9 px-3 text-right text-xs font-semibold">
                  Precio unit.
                </TableHead>
                <TableHead className="h-9 px-3 text-xs font-semibold">Cobrable</TableHead>
                <TableHead className="h-9 px-3 text-right text-xs font-semibold">
                  Costo USD
                </TableHead>
                <TableHead className="h-9 px-3 text-right text-xs font-semibold">
                  Ingreso USD
                </TableHead>
                {editable ? <TableHead className="h-9 px-3 text-xs font-semibold" /> : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {lineas.map((linea) => (
                <TableRow key={linea.id} className="hover:bg-accent/60">
                  <TableCell className="px-3">{linea.descripcion}</TableCell>
                  <TableCell className="px-3 text-muted-foreground">
                    {linea.unidad || '—'}
                  </TableCell>
                  <TableCell className="cifras px-3 text-right">{linea.cantidad}</TableCell>
                  <TableCell className="cifras px-3 text-right">
                    {linea.moneda} {linea.costoUnitario}
                  </TableCell>
                  <TableCell className="cifras px-3 text-right">
                    {linea.moneda} {linea.precioUnitario}
                  </TableCell>
                  <TableCell className="px-3">
                    {linea.cobrable ? (
                      <Badge variant="outline">Sí</Badge>
                    ) : (
                      <Badge variant="secondary">No</Badge>
                    )}
                  </TableCell>
                  <TableCell className="cifras px-3 text-right">{linea.costoUsd}</TableCell>
                  <TableCell className="cifras px-3 text-right">{linea.ingresoUsd}</TableCell>
                  {editable ? (
                    <TableCell className="px-3 text-right whitespace-nowrap">
                      <Button variant="ghost" size="sm" onClick={() => onEditar(linea)}>
                        Editar
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-destructive hover:text-destructive"
                        onClick={() => onQuitar(linea)}
                      >
                        Quitar
                      </Button>
                    </TableCell>
                  ) : null}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </section>
  );
}

// ───────────── Panel de totales ─────────────

function FilaTotal({
  etiqueta,
  valor,
  fuerte,
}: {
  etiqueta: string;
  valor: string;
  fuerte?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-4">
      <span className={fuerte ? 'font-medium' : 'text-muted-foreground'}>{etiqueta}</span>
      <span className={`cifras ${fuerte ? 'text-base font-semibold' : ''}`}>USD {valor}</span>
    </div>
  );
}

function PanelTotales({ version }: { version: Version }) {
  return (
    <Card className="gap-4 py-4">
      <CardHeader className="px-4">
        <CardTitle className="text-base">Totales (USD)</CardTitle>
        <CardDescription>Los calcula el servidor. No se recalculan en pantalla.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-2 px-4 text-sm">
        <FilaTotal etiqueta="Ingreso" valor={version.ingresoUsd} />
        <FilaTotal etiqueta="Costo" valor={version.costoUsd} />
        <FilaTotal etiqueta="Margen" valor={version.margenUsd} />
        <FilaTotal etiqueta="IGV" valor={version.igvUsd} />
        <Separator />
        <FilaTotal etiqueta="Total" valor={version.totalUsd} fuerte />
        <Separator />
        <dl className="mt-1 grid grid-cols-2 gap-x-4 gap-y-1 text-xs text-muted-foreground">
          <dt>Tipo de cambio</dt>
          <dd className="cifras text-right text-foreground">{version.tipoCambio}</dd>
          <dt>Factor de rentabilidad</dt>
          <dd className="cifras text-right text-foreground">{version.factorRentabilidad}</dd>
          <dt>Recargo</dt>
          <dd className="cifras text-right text-foreground">{version.recargoPorcentaje}%</dd>
          <dt>IGV</dt>
          <dd className="cifras text-right text-foreground">{version.igvPorcentaje}%</dd>
          <dt>Fecha del T.C.</dt>
          <dd className="text-right text-foreground">{formatearFecha(version.fechaTipoCambio)}</dd>
        </dl>
      </CardContent>
    </Card>
  );
}

// ───────────── Editor (BORRADOR) y lectura (PRELIMINAR) ─────────────

function EditorVersion({
  servicio,
  version,
  editable,
}: {
  servicio: Servicio;
  version: Version;
  editable: boolean;
}) {
  const queryClient = useQueryClient();
  const [alta, setAlta] = useState<Seccion | null>(null);
  const [edicion, setEdicion] = useState<Linea | null>(null);
  const [quitar, setQuitar] = useState<Linea | null>(null);
  const [quitando, setQuitando] = useState(false);
  const [cerrar, setCerrar] = useState(false);

  const partidas = useQuery({
    queryKey: ['partidas', { activo: true }],
    queryFn: () => api.get<PartidaOpcion[]>('/partidas', { query: { activo: true } }),
    enabled: editable,
    staleTime: 60_000,
  });

  const materiales = useQuery({
    queryKey: ['materiales', { activo: true }],
    queryFn: () => api.get<MaterialOpcion[]>('/materiales', { query: { activo: true } }),
    enabled: editable,
    staleTime: 60_000,
  });

  function actualizar(nueva: Version) {
    queryClient.setQueryData(claveVersion(servicio.id), nueva);
  }

  async function confirmarQuitar() {
    if (!quitar) return;
    setQuitando(true);
    try {
      const nueva = await api.post<Version>(
        `/valorizaciones/${version.id}/lineas/${quitar.id}/quitar`,
      );
      actualizar(nueva);
      toast.success('Línea quitada');
      setQuitar(null);
    } catch (error) {
      toast.error(mensajeDeError(error));
    } finally {
      setQuitando(false);
    }
  }

  const porSeccion = new Map<Seccion, Linea[]>();
  for (const seccion of ORDEN_SECCIONES) porSeccion.set(seccion, []);
  for (const linea of version.lineas) porSeccion.get(linea.seccion)?.push(linea);

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
      <div className="flex flex-col gap-8">
        {ORDEN_SECCIONES.map((seccion) => (
          <SeccionPanel
            key={seccion}
            seccion={seccion}
            lineas={porSeccion.get(seccion) ?? []}
            editable={editable}
            onAgregar={() => setAlta(seccion)}
            onEditar={(linea) => setEdicion(linea)}
            onQuitar={(linea) => setQuitar(linea)}
          >
            {editable && seccion === 'ACTIVIDAD_SECUNDARIA' ? (
              <Sugerencias
                versionId={version.id}
                actividadId={servicio.actividad.id}
                capacidadGal={servicio.tanque?.capacidadGal ?? null}
                onActualizado={actualizar}
                lineas={porSeccion.get('ACTIVIDAD_SECUNDARIA') ?? []}
              />
            ) : null}
          </SeccionPanel>
        ))}
      </div>

      <aside className="flex flex-col gap-4 lg:sticky lg:top-4 lg:self-start">
        <PanelTotales version={version} />
        {editable ? (
          <Button onClick={() => setCerrar(true)} disabled={version.lineas.length === 0}>
            Cerrar como preliminar
          </Button>
        ) : null}
      </aside>

      {alta ? (
        <DialogoLinea
          versionId={version.id}
          servicioId={servicio.id}
          seccion={alta}
          linea={null}
          partidas={partidas.data ?? []}
          materiales={materiales.data ?? []}
          onCerrar={() => setAlta(null)}
        />
      ) : null}

      {edicion ? (
        <DialogoLinea
          versionId={version.id}
          servicioId={servicio.id}
          seccion={edicion.seccion}
          linea={edicion}
          partidas={partidas.data ?? []}
          materiales={materiales.data ?? []}
          onCerrar={() => setEdicion(null)}
        />
      ) : null}

      <Dialog
        open={quitar !== null}
        onOpenChange={(abierto) => (abierto || quitando ? undefined : setQuitar(null))}
      >
        <DialogContent role="alertdialog" showCloseButton={false} className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Quitar línea</DialogTitle>
            <DialogDescription>
              {quitar ? `Se quitará «${quitar.descripcion}» de la prevalorización.` : ''}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" disabled={quitando} onClick={() => setQuitar(null)}>
              Cancelar
            </Button>
            <Button
              variant="destructive"
              disabled={quitando}
              onClick={() => void confirmarQuitar()}
            >
              {quitando ? <LoaderCircleIcon className="animate-spin" aria-hidden="true" /> : null}
              Quitar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {cerrar ? (
        <DialogoCerrar
          versionId={version.id}
          servicioId={servicio.id}
          onCerrado={() => setCerrar(false)}
          onAbiertoChange={(abierto) => (abierto ? undefined : setCerrar(false))}
        />
      ) : null}
    </div>
  );
}

// ───────────── Página ─────────────

export function PaginaPrevalorizacion({ servicioId }: { servicioId: number }) {
  const { usuario } = useAuth();
  const operar = puedeOperar(usuario?.rol);
  const queryClient = useQueryClient();
  const [iniciando, setIniciando] = useState(false);

  const servicio = useQuery({
    queryKey: ['servicio', servicioId],
    queryFn: () => api.get<Servicio>(`/servicios/${servicioId}`),
    enabled: Number.isFinite(servicioId),
  });

  const version = useQuery({
    queryKey: claveVersion(servicioId),
    queryFn: () => api.get<Version | null>(`/servicios/${servicioId}/valorizacion`),
    enabled: Number.isFinite(servicioId),
  });

  async function iniciar() {
    setIniciando(true);
    try {
      const nueva = await api.post<Version>(`/servicios/${servicioId}/valorizacion`, {});
      queryClient.setQueryData(claveVersion(servicioId), nueva);
      toast.success('Prevalorización iniciada');
    } catch (error) {
      toast.error(mensajeDeError(error));
    } finally {
      setIniciando(false);
    }
  }

  const datos = servicio.data;
  const v = version.data ?? null;
  const editable = operar && v?.estado === 'BORRADOR';

  return (
    <>
      <PageHeader
        titulo={datos ? `Prevalorización · OT ${datos.ot}` : 'Prevalorización'}
        descripcion={
          <>
            Ficha de prevalorización del servicio.{' '}
            <Link to="/servicios" className="underline underline-offset-2 hover:text-foreground">
              Volver a la bolsa
            </Link>
          </>
        }
        acciones={
          v ? (
            <Badge variant={v.estado === 'BORRADOR' ? 'secondary' : 'outline'}>
              {ETIQUETA_ESTADO_VERSION[v.estado]}
              {v.numeroCotizacion ? ` · ${v.numeroCotizacion}` : ''}
            </Badge>
          ) : null
        }
      />

      {servicio.isLoading ? (
        <div className="h-40 animate-pulse rounded-md bg-muted" />
      ) : servicio.isError ? (
        <div role="alert" className="rounded-md bg-error-fondo px-4 py-3 text-sm text-error">
          {mensajeDeError(servicio.error)}
        </div>
      ) : datos ? (
        <div className="flex flex-col gap-6">
          <Card className="gap-0 py-4">
            <CardContent className="grid grid-cols-2 gap-3 px-4 sm:grid-cols-3 lg:grid-cols-4">
              <Dato etiqueta="OT" valor={datos.ot} />
              <Dato etiqueta="Código de acta" valor={datos.codigoActa} />
              <Dato
                etiqueta="Instalación"
                valor={`${datos.instalacion.numero} · ${datos.instalacion.razonSocial}`}
              />
              <Dato
                etiqueta="Actividad"
                valor={`${datos.actividad.codigo} · ${datos.actividad.nombre}`}
              />
              <Dato etiqueta="Base" valor={datos.base.nombre} />
              <Dato
                etiqueta="Tanque"
                valor={
                  datos.tanque ? `${datos.tanque.serie} · ${datos.tanque.capacidadGal} gal` : null
                }
              />
              <Dato etiqueta="Fecha límite" valor={formatearFecha(datos.fechaLimite)} />
            </CardContent>
          </Card>

          {version.isLoading ? (
            <div className="h-40 animate-pulse rounded-md bg-muted" />
          ) : version.isError ? (
            <div role="alert" className="rounded-md bg-error-fondo px-4 py-3 text-sm text-error">
              {mensajeDeError(version.error)}
            </div>
          ) : v === null ? (
            <Card className="items-center gap-3 py-10 text-center">
              <CardContent className="flex flex-col items-center gap-3">
                <p className="font-medium">Este servicio aún no tiene prevalorización.</p>
                <p className="max-w-[50ch] text-sm text-muted-foreground">
                  Inicia la ficha para capturar suministros, mano de obra, actividades secundarias,
                  grúa y otros adicionales. El servidor toma el tipo de cambio y el factor del día.
                </p>
                {operar ? (
                  <Button
                    onClick={() => void iniciar()}
                    disabled={iniciando || datos.anuladoEn !== null}
                  >
                    {iniciando ? (
                      <LoaderCircleIcon className="animate-spin" aria-hidden="true" />
                    ) : (
                      <PlusIcon aria-hidden="true" />
                    )}
                    Iniciar prevalorización
                  </Button>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    Pide a un rol de operación que inicie la prevalorización.
                  </p>
                )}
                {datos.anuladoEn !== null ? (
                  <p className="text-sm text-error">El servicio está anulado.</p>
                ) : null}
              </CardContent>
            </Card>
          ) : (
            <>
              {!editable && v.estado !== 'BORRADOR' ? (
                <div className="rounded-md border bg-muted px-4 py-3 text-sm">
                  Versión {v.numero} en «{ETIQUETA_ESTADO_VERSION[v.estado]}»
                  {v.numeroCotizacion ? ` · cotización ${v.numeroCotizacion}` : ''}
                  {v.cerradoEn ? ` · cerrada el ${formatearFechaHora(v.cerradoEn)}` : ''}. Es de
                  solo lectura.
                </div>
              ) : null}
              <EditorVersion servicio={datos} version={v} editable={editable} />
            </>
          )}
        </div>
      ) : null}
    </>
  );
}
