import { zodResolver } from '@hookform/resolvers/zod';
import {
  BLOQUES_FICHA,
  bloqueDeSeccion,
  TEXTO_SIN_FECHA_LIMITE,
  type BloqueFicha,
  margenLinea,
  NOMBRE_TIPO_CONTRATACION,
} from '@citec/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import {
  EyeIcon,
  HandshakeIcon,
  InfoIcon,
  LoaderCircleIcon,
  PlusIcon,
  SendIcon,
  SparklesIcon,
} from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import {
  BarraAcciones,
  FORMULARIO_PANTALLA,
  PantallaFormulario,
  SeccionFormulario,
} from '@/components/pantalla-formulario';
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
import {
  formatearCantidad,
  formatearDinero,
  formatearFecha,
  formatearFechaHora,
  formatearMonto,
} from '@/lib/formato';
import { puedeAdministrar, puedeOperar } from '@/lib/permisos';
import { cn } from '@/lib/utils';
import {
  accionesValorizacion,
  claveSugerencias,
  claveSugerenciasMateriales,
  claveValorizacion,
  DECIMAL_4,
  esCeroDecimal,
  ESTADOS_ACTUALIZACION,
  ESTADOS_EDITABLES,
  ETIQUETA_ESTADO_VERSION,
  guardarVersionEnCache,
  refrescarValorizacion,
  useSugerencias,
  useSugerenciasMateriales,
  useValorizacion,
  useVersionValorizacion,
  type ItemResolucion,
  type LineaValorizacion,
  type Moneda,
  type ResumenVersion,
  type SeccionLinea,
  type SugerenciaMaterial,
  type SugerenciaPartida,
  type VersionValorizacion,
} from '@/lib/valorizacion';
import { SelectorMultiple, type OpcionSelector } from '@/components/selector-multiple';
import { DialogoContratacion } from './detalle/valorizacion/contratacion';
import { GruaContratada } from './detalle/valorizacion/grua-contratada';
import { BotonEliminarVersion, DialogoEnviarValidacion } from './detalle/valorizacion/dialogos';
import {
  DialogoNuevoItem,
  type MaterialCreado,
  type PartidaCreada,
  type PerfilCreado,
} from './dialogo-nuevo-item';
import { DialogoVistaPrevia } from './dialogo-vista-previa';
import {
  BotonesDescarga,
  ErrorRaiz,
  EstadoVersionBadge,
  OrigenBadge,
} from './detalle/valorizacion/piezas';

// ───────────── Tipos (el contrato de la valorización está en `@/lib/valorizacion`) ─────────────

type Seccion = SeccionLinea;
type Linea = LineaValorizacion;
type Version = VersionValorizacion;

interface RefCorta {
  id: number;
  codigo: string;
  nombre: string;
}

interface Servicio {
  id: number;
  baseId: number;
  codigoActa: string;
  estado: string;
  fechaLimite: string | null;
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

/** `GET /servicios/:id/recomendaciones-tanque` (REQ-076). */
interface RecomendacionesTanque {
  tanque: { serie: string; capacidadGal: string } | null;
  partidaIds: number[];
  materialIds: number[];
}

/** `GET /servicios/:id/historial-otros` (REQ-077). */
interface AdicionalHistorial {
  descripcion: string;
  unidad: string | null;
  veces: number;
  ultimoCosto: string;
  moneda: Moneda;
}

interface MaterialOpcion {
  id: number;
  codigo: string;
  descripcion: string;
  unidad: string;
  precioVigente: { costo: string; moneda: Moneda } | null;
}

/** `GET /perfiles-mano-obra`: técnico, ayudante, ingeniero de seguridad… con su costo. */
interface PerfilOpcion {
  id: number;
  codigo: string;
  nombre: string;
  tipo: 'DIRECTA' | 'INDIRECTA';
  unidad: string;
  costo: string;
  moneda: Moneda;
}

// ───────────── Constantes ─────────────

const SIN = '__sin__';
const DECIMAL = /^\d{1,10}(\.\d{1,4})?$/;

/** Qué va en cada bloque (REQ-135). */
const DESCRIPCION_BLOQUE: Record<BloqueFicha['codigo'], string> = {
  A: 'Materiales y repuestos que CITEC compra para el servicio.',
  'B.1': 'Personal propio. El recargo horario se aplica según la condición del servicio.',
  'B.2': 'Partidas del contrato. El precio toma la tarifa vigente del tarifario.',
  'B.3':
    'Transporte, andamios, obra civil u otros. Lo que hace un tercero (cuarta, otra empresa o grúa) va en «Contratar servicio».',
};

/** «A. Suministros», «B.2 Actividades». */
const tituloBloque = ({ codigo, nombre }: BloqueFicha) =>
  codigo === 'A' ? `${codigo}. ${nombre}` : `${codigo} ${nombre}`;

// ───────────── Encabezado del servicio ─────────────

function Dato({ etiqueta, valor }: { etiqueta: string; valor: string | null }) {
  return (
    <div className="min-w-0">
      <p className="text-xs text-muted-foreground">{etiqueta}</p>
      <p className="text-sm wrap-anywhere">{valor || '—'}</p>
    </div>
  );
}

// ───────────── Formulario de línea (alta y edición) ─────────────

const esquemaLinea = z.object({
  descripcion: z.string().trim().max(400, 'Máximo 400 caracteres'),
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
  perfilId: z.string(),
  /** Alta: ids marcados en el selector (materiales, perfiles o partidas). Varios = varias líneas. */
  seleccion: z.array(z.string()),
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
    const varias = v.seleccion.length > 1;
    if (!varias && v.descripcion === '') {
      ctx.addIssue({ path: ['descripcion'], code: 'custom', message: 'Indica la descripción' });
    }
    if (!editando && seccion === 'ACTIVIDAD_SECUNDARIA' && v.seleccion.length === 0) {
      ctx.addIssue({ path: ['seleccion'], code: 'custom', message: 'Elige al menos una partida' });
    }
    const costoManual =
      seccion === 'MANO_OBRA' ||
      seccion === 'FACILIDAD' ||
      seccion === 'GRUA' ||
      seccion === 'OTRO' ||
      (seccion === 'SUMINISTRO' && v.materialId === SIN);
    if (!editando && !varias && costoManual && v.costoUnitario === '') {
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
  perfiles,
  recomendaciones,
  puedeCrear = false,
  onContratar,
  onCerrar,
}: {
  versionId: number;
  servicioId: number;
  seccion: Seccion;
  /** Línea existente para editar, o `null` para agregar. */
  linea: Linea | null;
  partidas: PartidaOpcion[];
  materiales: MaterialOpcion[];
  perfiles: PerfilOpcion[];
  /** REQ-076: lo que aplica al tanque del servicio va primero y marcado. */
  recomendaciones?: RecomendacionesTanque;
  /** REQ-075: quien administra maestros puede crear un material o un perfil desde la lista. */
  puedeCrear?: boolean;
  /** REQ-147: pasa la línea de B.3 al formulario de servicio contratado. */
  onContratar?: () => void;
  onCerrar: () => void;
}) {
  const queryClient = useQueryClient();
  const editando = linea !== null;
  /** Texto del buscador con el que se abre «Nuevo material» o «Nuevo perfil»; `null` = cerrado. */
  const [nuevoItem, setNuevoItem] = useState<string | null>(null);
  // REQ-077: adicionales que llevaron otros servicios de la misma actividad.
  const historialOtros = useQuery({
    queryKey: ['servicio', servicioId, 'historial-otros'],
    queryFn: () => api.get<AdicionalHistorial[]>(`/servicios/${servicioId}/historial-otros`),
    enabled: seccion === 'OTRO' && !editando,
    staleTime: 60_000,
  });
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
      perfilId: SIN,
      seleccion: [],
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

  /** El perfil propone descripción, unidad, moneda y costo; todo sigue siendo editable. */
  function elegirPerfil(valor: string) {
    form.setValue('perfilId', valor);
    const perfil = perfiles.find((p) => String(p.id) === valor);
    if (perfil) {
      const validar = { shouldValidate: form.formState.isSubmitted };
      form.setValue('descripcion', perfil.nombre, validar);
      form.setValue('unidad', perfil.unidad);
      form.setValue('moneda', perfil.moneda);
      form.setValue('costoUnitario', perfil.costo, validar);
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

  /** Opciones del selector con búsqueda según la sección (solo al agregar). */
  const opcionesSelector: OpcionSelector[] =
    seccion === 'SUMINISTRO'
      ? materiales.map((m) => ({
          id: String(m.id),
          etiqueta: `${m.codigo} · ${m.descripcion}`,
          detalle: m.precioVigente
            ? formatearDinero(m.precioVigente.costo, m.precioVigente.moneda)
            : undefined,
          recomendada: recomendaciones?.materialIds.includes(m.id),
        }))
      : seccion === 'MANO_OBRA'
        ? perfiles.map((p) => ({
            id: String(p.id),
            etiqueta: p.nombre,
            detalle: `${formatearDinero(p.costo, p.moneda)} / ${p.unidad}`,
          }))
        : partidas.map((p) => ({
            id: String(p.id),
            etiqueta: `${p.codigo} · ${p.descripcion}`,
            detalle: p.tarifaVigente
              ? formatearDinero(p.tarifaVigente.monto, p.tarifaVigente.moneda)
              : undefined,
            recomendada: recomendaciones?.partidaIds.includes(p.id),
          }));

  const hayRecomendadas = opcionesSelector.some((o) => o.recomendada);
  const tanqueRecomendado = recomendaciones?.tanque
    ? `${recomendaciones.tanque.serie} (${Number(recomendaciones.tanque.capacidadGal)} gal)`
    : null;
  // Una actividad nueva entra al tarifario como partida no contractual (REQ-090).
  const tipoNuevo =
    puedeCrear && !editando
      ? seccion === 'SUMINISTRO'
        ? ('material' as const)
        : seccion === 'MANO_OBRA'
          ? ('perfil' as const)
          : seccion === 'ACTIVIDAD_SECUNDARIA'
            ? ('partida' as const)
            : null
      : null;

  /**
   * El ítem recién creado queda marcado y propone sus datos, sin esperar a que la lista se
   * vuelva a cargar del maestro.
   */
  async function alCrearItem(item: MaterialCreado | PerfilCreado | PartidaCreada) {
    const id = String(item.id);
    form.setValue('seleccion', [...form.getValues('seleccion'), id]);
    const esPartida = seccion === 'ACTIVIDAD_SECUNDARIA';
    if (form.getValues('seleccion').length === 1) {
      if (esPartida && 'tarifaVigente' in item) {
        form.setValue('partidaId', id, { shouldValidate: true });
        form.setValue('descripcion', `${item.codigo} · ${item.descripcion}`);
        form.setValue('unidad', item.unidad);
        if (item.tarifaVigente) form.setValue('moneda', item.tarifaVigente.moneda);
      } else if ('nombre' in item) {
        form.setValue('perfilId', id);
        form.setValue('descripcion', item.nombre);
        form.setValue('unidad', item.unidad);
        form.setValue('moneda', item.moneda);
        form.setValue('costoUnitario', item.costo);
      } else if ('precioVigente' in item) {
        form.setValue('materialId', id);
        form.setValue('descripcion', `${item.codigo} · ${item.descripcion}`);
        form.setValue('unidad', item.unidad);
        if (item.precioVigente) form.setValue('moneda', item.precioVigente.moneda);
      }
    }
    toast.success(
      esPartida
        ? 'Actividad creada en el tarifario'
        : 'nombre' in item
          ? 'Perfil creado en el maestro'
          : 'Material creado en el maestro',
    );
    await queryClient.invalidateQueries({
      queryKey: [esPartida ? 'partidas' : 'nombre' in item ? 'perfiles-mano-obra' : 'materiales'],
    });
  }

  /** Con uno solo se propone todo (como antes); con varios, cada línea toma lo suyo. */
  function cambiarSeleccion(ids: string[]) {
    form.setValue('seleccion', ids, { shouldValidate: form.formState.isSubmitted });
    const unico = ids.length === 1 ? (ids[0] ?? SIN) : null;
    if (seccion === 'SUMINISTRO') {
      if (unico) elegirMaterial(unico);
      else form.setValue('materialId', SIN);
    } else if (seccion === 'MANO_OBRA') {
      if (unico) elegirPerfil(unico);
      else form.setValue('perfilId', SIN);
    } else if (seccion === 'ACTIVIDAD_SECUNDARIA') {
      if (unico) elegirPartida(unico);
      else form.setValue('partidaId', '');
    }
  }

  /** Valores de una línea para un elemento del selector, con la cantidad y opciones comunes. */
  function valoresDe(id: string, comunes: ValoresLinea): ValoresLinea {
    const base = { ...comunes, seleccion: [id], precioUnitario: '', costoUnitario: '' };
    if (seccion === 'SUMINISTRO') {
      const m = materiales.find((x) => String(x.id) === id);
      return {
        ...base,
        materialId: id,
        descripcion: m ? `${m.codigo} · ${m.descripcion}` : '',
        unidad: m?.unidad ?? '',
        moneda: m?.precioVigente?.moneda ?? comunes.moneda,
      };
    }
    if (seccion === 'MANO_OBRA') {
      const p = perfiles.find((x) => String(x.id) === id);
      return {
        ...base,
        perfilId: id,
        descripcion: p?.nombre ?? '',
        unidad: p?.unidad ?? '',
        moneda: p?.moneda ?? comunes.moneda,
        costoUnitario: p?.costo ?? '',
      };
    }
    const partida = partidas.find((x) => String(x.id) === id);
    return {
      ...base,
      partidaId: id,
      descripcion: partida ? `${partida.codigo} · ${partida.descripcion}` : '',
      unidad: partida?.unidad ?? '',
      moneda: partida?.tarifaVigente?.moneda ?? comunes.moneda,
    };
  }

  async function agregarVarias(valores: ValoresLinea) {
    let version: Version | null = null;
    let agregadas = 0;
    try {
      for (const id of valores.seleccion) {
        version = await api.post<Version>(
          `/valorizaciones/${versionId}/lineas`,
          cuerpoAgregar(seccion, valoresDe(id, valores)),
        );
        agregadas += 1;
      }
    } catch (error) {
      if (version) guardarVersionEnCache(queryClient, servicioId, version);
      void refrescarValorizacion(queryClient, servicioId);
      toast.error(
        `Se agregaron ${agregadas} de ${valores.seleccion.length} líneas. ${mensajeDeError(error)}`,
      );
      if (agregadas > 0) onCerrar();
      return;
    }
    if (version) guardarVersionEnCache(queryClient, servicioId, version);
    void refrescarValorizacion(queryClient, servicioId);
    toast.success(`${agregadas} líneas agregadas`);
    onCerrar();
  }

  async function enviar(valores: ValoresLinea) {
    if (!editando && valores.seleccion.length > 1) {
      await agregarVarias(valores);
      return;
    }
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
      guardarVersionEnCache(queryClient, servicioId, version);
      void refrescarValorizacion(queryClient, servicioId);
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
  const seleccionadas = form.watch('seleccion');
  const varias = !editando && seleccionadas.length > 1;
  const deHistorial = seccion === 'OTRO' && !editando && (historialOtros.data?.length ?? 0) > 0;
  /** Al agregar, lo que se puede elegir va a la izquierda y los datos de la línea a la derecha. */
  const conCatalogo =
    deHistorial ||
    (!editando && (esActividad || seccion === 'SUMINISTRO' || seccion === 'MANO_OBRA'));

  return (
    <PantallaFormulario
      titulo={`${editando ? 'Editar línea' : 'Agregar línea'} · ${tituloBloque(bloqueDeSeccion(seccion))}`}
      descripcion={DESCRIPCION_BLOQUE[bloqueDeSeccion(seccion).codigo]}
      onCerrar={onCerrar}
      bloqueado={enviando}
    >
      <Form {...form}>
        <form
          onSubmit={(evento) => void form.handleSubmit(enviar)(evento)}
          noValidate
          className={FORMULARIO_PANTALLA}
        >
          <div
            className={cn(
              'grid items-start gap-5',
              conCatalogo ? 'xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]' : 'max-w-4xl',
            )}
          >
            {conCatalogo ? (
              <SeccionFormulario
                titulo={deHistorial ? 'Lo que se usó antes' : 'Elige del catálogo'}
              >
                {!editando &&
                (esActividad || seccion === 'SUMINISTRO' || seccion === 'MANO_OBRA') ? (
                  <FormField
                    control={form.control}
                    name="seleccion"
                    render={() => (
                      <FormItem>
                        <FormLabel>
                          {esActividad
                            ? 'Partidas del contrato'
                            : seccion === 'SUMINISTRO'
                              ? 'Materiales del catálogo'
                              : seccion === 'MANO_OBRA'
                                ? 'Perfiles de mano de obra'
                                : ''}
                        </FormLabel>
                        <SelectorMultiple
                          etiqueta={
                            esActividad
                              ? 'Partidas'
                              : seccion === 'SUMINISTRO'
                                ? 'Materiales'
                                : 'Perfiles'
                          }
                          placeholder={
                            esActividad
                              ? 'Buscar por código o descripción'
                              : seccion === 'SUMINISTRO'
                                ? 'Buscar por código, descripción o marca'
                                : 'Buscar perfil'
                          }
                          opciones={opcionesSelector}
                          seleccion={seleccionadas}
                          onCambiar={cambiarSeleccion}
                          disabled={enviando}
                          onCrear={tipoNuevo ? setNuevoItem : undefined}
                          textoCrear={
                            tipoNuevo === 'perfil'
                              ? 'Agregar nuevo perfil'
                              : tipoNuevo === 'partida'
                                ? 'Agregar nueva actividad'
                                : 'Agregar nuevo material'
                          }
                        />
                        {hayRecomendadas && tanqueRecomendado ? (
                          <p className="text-xs text-muted-foreground">
                            «Recomendado» es lo que aplica al tanque {tanqueRecomendado}. Puedes
                            agregar cualquier otro.
                          </p>
                        ) : null}
                        <FormDescription>
                          {varias
                            ? 'Se agrega una línea por cada elemento, con su precio vigente y la misma cantidad.'
                            : esActividad
                              ? 'El precio toma la tarifa vigente del contrato. Puedes marcar varias.'
                              : seccion === 'SUMINISTRO'
                                ? 'Marca uno o varios; con uno se toma su precio vigente como costo. Sin marcar, el costo es manual.'
                                : 'Marca uno o varios; con uno propone la unidad y el costo del perfil. Sin marcar, el costo es manual.'}
                        </FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                ) : null}

                {deHistorial ? (
                  <section aria-labelledby="otros-historial" className="flex flex-col gap-2">
                    <h3 id="otros-historial" className="text-sm font-medium">
                      Usados en servicios de esta actividad
                    </h3>
                    <ul className="max-h-[28rem] overflow-y-auto rounded-md border bg-background">
                      {historialOtros.data?.map((adicional) => (
                        <li key={adicional.descripcion} className="border-b last:border-b-0">
                          <button
                            type="button"
                            disabled={enviando}
                            onClick={() => {
                              form.setValue('descripcion', adicional.descripcion, {
                                shouldValidate: form.formState.isSubmitted,
                              });
                              form.setValue('unidad', adicional.unidad ?? '');
                            }}
                            className="flex w-full items-start gap-2.5 px-3 py-2 text-left text-sm hover:bg-primary-50 focus-visible:bg-primary-50 focus-visible:outline-none"
                          >
                            <span className="min-w-0 flex-1 break-words">
                              {adicional.descripcion}
                              {adicional.unidad ? (
                                <span className="text-muted-foreground"> · {adicional.unidad}</span>
                              ) : null}
                            </span>
                            <span className="cifras shrink-0 text-right text-xs whitespace-nowrap text-muted-foreground">
                              {adicional.veces === 1 ? '1 vez' : `${adicional.veces} veces`}
                              <br />
                              Último: {formatearDinero(adicional.ultimoCosto, adicional.moneda)}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                    <p className="text-xs text-muted-foreground">
                      Elegir uno llena la descripción y la unidad. El costo es solo referencia:
                      regístralo de nuevo.
                    </p>
                  </section>
                ) : null}
              </SeccionFormulario>
            ) : null}
            <SeccionFormulario titulo="Datos de la línea">
              {varias ? null : (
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
              )}

              <div className="grid items-start gap-4 sm:grid-cols-3">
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
                {varias ? null : (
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
                )}
                {varias ? null : (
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
                )}
              </div>

              {(muestraCosto || editando) && !varias ? (
                <div className="grid items-start gap-4 sm:grid-cols-2">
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

              <div className="grid items-start gap-4 sm:grid-cols-2">
                <FormField
                  control={form.control}
                  name="cobrable"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>¿Cobrable al cliente?</FormLabel>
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

              {onContratar ? (
                <p className="text-sm text-muted-foreground">
                  ¿Lo hace un tercero?{' '}
                  <Button
                    type="button"
                    variant="link"
                    className="h-auto p-0"
                    disabled={enviando}
                    onClick={onContratar}
                  >
                    Registrarlo como servicio contratado
                  </Button>
                </p>
              ) : null}
            </SeccionFormulario>
          </div>

          <BarraAcciones
            textoConfirmar={editando ? 'Guardar cambios' : 'Agregar línea'}
            enviando={enviando}
            resumen={
              seleccionadas.length > 0 ? (
                <span>
                  <strong className="cifras">{seleccionadas.length}</strong>{' '}
                  {seleccionadas.length === 1 ? 'elegido' : 'elegidos'}
                </span>
              ) : null
            }
          />
        </form>
      </Form>
      {nuevoItem !== null && tipoNuevo ? (
        <DialogoNuevoItem
          tipo={tipoNuevo}
          textoInicial={nuevoItem}
          onCreado={alCrearItem}
          onCerrar={() => setNuevoItem(null)}
        />
      ) : null}
    </PantallaFormulario>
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
  if (seccion === 'MANO_OBRA') {
    cuerpo.aplicaRecargo = v.aplicaRecargo === 'true';
    if (v.perfilId !== SIN) cuerpo.perfilId = Number(v.perfilId);
  }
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
      guardarVersionEnCache(queryClient, servicioId, version);
      await refrescarValorizacion(queryClient, servicioId);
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

// ───────────── Sugerencia de partidas (REQ-035) ─────────────

type Decision = 'aceptar' | 'descartar';

/**
 * Propone partidas según la actividad y la capacidad de los tanques. Cada propuesta se acepta
 * (con la cantidad corregida) o se descarta; «Aplicar» registra la decisión y vuelve líneas
 * SUGERIDA las aceptadas. Las que quedan sin decidir siguen pendientes.
 * Si la actividad no tiene ayuda memoria (p. ej. «Otros», REQ-053), no hay nada que sugerir:
 * se avisa que las líneas se agregan a mano.
 */
function PanelSugerencias({
  servicioId,
  versionId,
  actividadId,
}: {
  servicioId: number;
  versionId: number;
  actividadId: number;
}) {
  const queryClient = useQueryClient();
  const consulta = useSugerencias(servicioId, versionId, true);
  // Ayuda memoria completa de la actividad (sin filtrar por capacidad): solo importa si está vacía.
  const ayudaMemoria = useQuery({
    queryKey: ['actividad', actividadId, 'ayuda-memoria'],
    queryFn: () => api.get<unknown[]>(`/actividades/${actividadId}/sugerencias`),
  });
  const [generando, setGenerando] = useState(false);
  const [aplicando, setAplicando] = useState(false);
  const [generado, setGenerado] = useState(false);
  const [decisiones, setDecisiones] = useState<Record<number, Decision>>({});
  const [cantidades, setCantidades] = useState<Record<number, string>>({});
  const [error, setError] = useState<string | undefined>();

  const pendientes = (consulta.data ?? []).filter((s) => s.aceptada === null);
  const sinAyudaMemoria = ayudaMemoria.data?.length === 0 && pendientes.length === 0;
  const cantidadDe = (s: SugerenciaPartida) => cantidades[s.id] ?? s.cantidadPropuesta;

  function alternar(id: number, decision: Decision) {
    setError(undefined);
    setDecisiones((previas) => {
      const nuevas = { ...previas };
      if (nuevas[id] === decision) delete nuevas[id];
      else nuevas[id] = decision;
      return nuevas;
    });
  }

  async function sugerir() {
    setGenerando(true);
    setError(undefined);
    try {
      const lista = await accionesValorizacion.generarSugerencias(versionId);
      queryClient.setQueryData(claveSugerencias(servicioId, versionId), lista);
      setGenerado(true);
    } catch (fallo) {
      toast.error(mensajeDeError(fallo));
    } finally {
      setGenerando(false);
    }
  }

  async function aplicar() {
    const items: ItemResolucion[] = [];
    for (const sugerencia of pendientes) {
      const decision = decisiones[sugerencia.id];
      if (decision === 'aceptar') {
        const cantidad = cantidadDe(sugerencia).trim();
        if (!DECIMAL_4.test(cantidad) || esCeroDecimal(cantidad)) {
          setError(
            `Indica una cantidad mayor que cero (hasta 4 decimales) para ${sugerencia.partida.codigo}.`,
          );
          return;
        }
        items.push({ sugerenciaId: sugerencia.id, aceptada: true, cantidad });
      } else if (decision === 'descartar') {
        items.push({ sugerenciaId: sugerencia.id, aceptada: false });
      }
    }
    if (items.length === 0) {
      setError('Acepta o descarta al menos una sugerencia antes de aplicar.');
      return;
    }
    setAplicando(true);
    setError(undefined);
    try {
      const resultado = await accionesValorizacion.resolverSugerencias(versionId, items);
      queryClient.setQueryData(claveSugerencias(servicioId, versionId), resultado.sugerencias);
      guardarVersionEnCache(queryClient, servicioId, resultado.version);
      setDecisiones({});
      setCantidades({});
      const aceptadas = items.filter((item) => item.aceptada).length;
      toast.success(aceptadas === 1 ? '1 partida agregada' : `${aceptadas} partidas agregadas`);
      await refrescarValorizacion(queryClient, servicioId);
    } catch (fallo) {
      setError(mensajeDeError(fallo));
    } finally {
      setAplicando(false);
    }
  }

  return (
    <div className="flex flex-col gap-3 p-1">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-medium">Sugerencia de partidas</p>
          <p className="text-xs text-muted-foreground">
            Según la actividad y la capacidad de los tanques. Revisa la cantidad y acepta o descarta
            cada partida.
          </p>
        </div>
        {sinAyudaMemoria ? null : (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={generando || aplicando || consulta.isLoading || ayudaMemoria.isLoading}
            onClick={() => void sugerir()}
          >
            {generando ? (
              <LoaderCircleIcon className="animate-spin" aria-hidden="true" />
            ) : (
              <SparklesIcon aria-hidden="true" />
            )}
            Sugerir partidas
          </Button>
        )}
      </div>

      {sinAyudaMemoria ? (
        <p
          role="status"
          className="flex gap-1.5 rounded-md bg-info-fondo px-3 py-2 text-sm text-info"
        >
          <InfoIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span>
            Esta actividad principal no tiene actividades predeterminadas: agrégalas manualmente con
            «Agregar línea».
          </span>
        </p>
      ) : null}

      {consulta.isError ? (
        <p className="text-xs text-error">
          No se pudieron cargar las sugerencias: {mensajeDeError(consulta.error)}
        </p>
      ) : null}

      {pendientes.length === 0 ? (
        generado ? (
          <p className="text-sm text-muted-foreground">
            No hay partidas por sugerir: las de la ayuda memoria ya están en la versión o no aplican
            a la capacidad de los tanques.
          </p>
        ) : null
      ) : (
        <>
          <ul
            aria-label="Partidas sugeridas"
            className="flex flex-col divide-y rounded-md border bg-card"
          >
            {pendientes.map((sugerencia) => {
              const decision = decisiones[sugerencia.id];
              const codigo = sugerencia.partida.codigo;
              return (
                <li
                  key={sugerencia.id}
                  className={cn(
                    'grid gap-2 px-3 py-2 sm:grid-cols-[minmax(0,1fr)_9rem_auto] sm:items-center',
                    decision === 'descartar' && 'text-muted-foreground',
                  )}
                >
                  <p className={cn('min-w-0 text-sm', decision === 'descartar' && 'line-through')}>
                    <span className="cifras font-medium">{codigo}</span> ·{' '}
                    {sugerencia.partida.descripcion}
                  </p>
                  <div className="flex items-center gap-1.5">
                    <Input
                      aria-label={`Cantidad de ${codigo}`}
                      inputMode="decimal"
                      autoComplete="off"
                      className="h-8"
                      value={cantidadDe(sugerencia)}
                      disabled={aplicando || decision === 'descartar'}
                      onChange={(evento) =>
                        setCantidades((previas) => ({
                          ...previas,
                          [sugerencia.id]: evento.target.value,
                        }))
                      }
                    />
                    <span className="text-xs text-muted-foreground">
                      {sugerencia.partida.unidad ?? ''}
                    </span>
                  </div>
                  <div role="group" aria-label={`Decisión sobre ${codigo}`} className="flex gap-1">
                    <Button
                      type="button"
                      size="xs"
                      variant={decision === 'aceptar' ? 'default' : 'outline'}
                      aria-pressed={decision === 'aceptar'}
                      disabled={aplicando}
                      onClick={() => alternar(sugerencia.id, 'aceptar')}
                    >
                      Aceptar
                    </Button>
                    <Button
                      type="button"
                      size="xs"
                      variant={decision === 'descartar' ? 'secondary' : 'outline'}
                      aria-pressed={decision === 'descartar'}
                      disabled={aplicando}
                      onClick={() => alternar(sugerencia.id, 'descartar')}
                    >
                      Descartar
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
          <ErrorRaiz mensaje={error} />
          <div className="flex justify-end">
            <Button type="button" size="sm" disabled={aplicando} onClick={() => void aplicar()}>
              {aplicando ? <LoaderCircleIcon className="animate-spin" aria-hidden="true" /> : null}
              Aplicar
            </Button>
          </div>
        </>
      )}
    </div>
  );
}

// ───────────── Materiales del kit (REQ-063) ─────────────

/**
 * Propone en A. Suministros los materiales del kit de la actividad según los tanques del servicio
 * (cantidad por tanque × tanques de cada rango). Igual que las partidas: cada material se acepta
 * (con la cantidad corregida) o se descarta, y «Aplicar» vuelve líneas SUGERIDA los aceptados.
 * Un material no facturable entra como costo de CITEC, sin ingreso. Sin precio vigente no se
 * puede aceptar: se registra el precio en Materiales o se descarta.
 */
function PanelKit({
  servicioId,
  versionId,
  actividadId,
}: {
  servicioId: number;
  versionId: number;
  actividadId: number;
}) {
  const queryClient = useQueryClient();
  const consulta = useSugerenciasMateriales(servicioId, versionId, true);
  // Kit de la actividad (activo, sin filtrar por capacidad): solo importa si está vacío.
  const kit = useQuery({
    queryKey: ['actividad', actividadId, 'kit-materiales', { activo: true }],
    queryFn: () =>
      api.get<unknown[]>(`/actividades/${actividadId}/kit-materiales`, {
        query: { activo: true },
      }),
  });
  const [generando, setGenerando] = useState(false);
  const [aplicando, setAplicando] = useState(false);
  const [generado, setGenerado] = useState(false);
  const [decisiones, setDecisiones] = useState<Record<number, Decision>>({});
  const [cantidades, setCantidades] = useState<Record<number, string>>({});
  const [error, setError] = useState<string | undefined>();

  const pendientes = (consulta.data ?? []).filter((s) => s.aceptada === null);
  const sinKit = kit.data?.length === 0 && pendientes.length === 0;
  const cantidadDe = (s: SugerenciaMaterial) => cantidades[s.id] ?? s.cantidadPropuesta;

  function alternar(id: number, decision: Decision) {
    setError(undefined);
    setDecisiones((previas) => {
      const nuevas = { ...previas };
      if (nuevas[id] === decision) delete nuevas[id];
      else nuevas[id] = decision;
      return nuevas;
    });
  }

  async function sugerir() {
    setGenerando(true);
    setError(undefined);
    try {
      const lista = await accionesValorizacion.generarSugerenciasMateriales(versionId);
      queryClient.setQueryData(claveSugerenciasMateriales(servicioId, versionId), lista);
      setGenerado(true);
    } catch (fallo) {
      toast.error(mensajeDeError(fallo));
    } finally {
      setGenerando(false);
    }
  }

  async function aplicar() {
    const items: ItemResolucion[] = [];
    for (const sugerencia of pendientes) {
      const decision = decisiones[sugerencia.id];
      if (decision === 'aceptar') {
        const cantidad = cantidadDe(sugerencia).trim();
        if (!DECIMAL_4.test(cantidad) || esCeroDecimal(cantidad)) {
          setError(
            `Indica una cantidad mayor que cero (hasta 4 decimales) para ${sugerencia.material.codigo}.`,
          );
          return;
        }
        items.push({ sugerenciaId: sugerencia.id, aceptada: true, cantidad });
      } else if (decision === 'descartar') {
        items.push({ sugerenciaId: sugerencia.id, aceptada: false });
      }
    }
    if (items.length === 0) {
      setError('Acepta o descarta al menos un material antes de aplicar.');
      return;
    }
    setAplicando(true);
    setError(undefined);
    try {
      const resultado = await accionesValorizacion.resolverSugerenciasMateriales(versionId, items);
      queryClient.setQueryData(
        claveSugerenciasMateriales(servicioId, versionId),
        resultado.sugerencias,
      );
      guardarVersionEnCache(queryClient, servicioId, resultado.version);
      setDecisiones({});
      setCantidades({});
      const aceptadas = items.filter((item) => item.aceptada).length;
      toast.success(aceptadas === 1 ? '1 material agregado' : `${aceptadas} materiales agregados`);
      await refrescarValorizacion(queryClient, servicioId);
    } catch (fallo) {
      setError(mensajeDeError(fallo));
    } finally {
      setAplicando(false);
    }
  }

  return (
    <div className="flex flex-col gap-3 p-1">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-medium">Materiales del kit</p>
          <p className="text-xs text-muted-foreground">
            Según la actividad y los tanques del servicio: cantidad por tanque × tanques. Lo que no
            se factura a Solgas entra como costo de CITEC, sin precio de venta.
          </p>
        </div>
        {sinKit ? null : (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={generando || aplicando || consulta.isLoading || kit.isLoading}
            onClick={() => void sugerir()}
          >
            {generando ? (
              <LoaderCircleIcon className="animate-spin" aria-hidden="true" />
            ) : (
              <SparklesIcon aria-hidden="true" />
            )}
            Sugerir materiales
          </Button>
        )}
      </div>

      {sinKit ? (
        <p
          role="status"
          className="flex gap-1.5 rounded-md bg-info-fondo px-3 py-2 text-sm text-info"
        >
          <InfoIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span>
            Esta actividad no tiene kit de materiales: agrega los suministros con «Agregar línea».
          </span>
        </p>
      ) : null}

      {consulta.isError ? (
        <p className="text-xs text-error">
          No se pudieron cargar los materiales del kit: {mensajeDeError(consulta.error)}
        </p>
      ) : null}

      {pendientes.length === 0 ? (
        generado ? (
          <p className="text-sm text-muted-foreground">
            No hay materiales por sugerir: los del kit ya están en la versión o no aplican a la
            capacidad de los tanques.
          </p>
        ) : null
      ) : (
        <>
          <ul
            aria-label="Materiales del kit sugeridos"
            className="flex flex-col divide-y rounded-md border bg-card"
          >
            {pendientes.map((sugerencia) => {
              const decision = decisiones[sugerencia.id];
              const codigo = sugerencia.material.codigo;
              return (
                <li
                  key={sugerencia.id}
                  className={cn(
                    'grid gap-2 px-3 py-2 sm:grid-cols-[minmax(0,1fr)_9rem_auto] sm:items-center',
                    decision === 'descartar' && 'text-muted-foreground',
                  )}
                >
                  <div className="min-w-0">
                    <p className={cn('text-sm', decision === 'descartar' && 'line-through')}>
                      <span className="cifras font-medium">{codigo}</span> ·{' '}
                      {sugerencia.material.descripcion}
                    </p>
                    <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs">
                      {sugerencia.facturable ? (
                        <Badge variant="outline">Facturable</Badge>
                      ) : (
                        <Badge variant="secondary">Costo CITEC (no facturable)</Badge>
                      )}
                      {sugerencia.sinPrecio ? (
                        <span className="text-error">
                          Sin precio vigente: regístralo en Materiales o descártalo.
                        </span>
                      ) : null}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Input
                      aria-label={`Cantidad de ${codigo}`}
                      inputMode="decimal"
                      autoComplete="off"
                      className="h-8"
                      value={cantidadDe(sugerencia)}
                      disabled={aplicando || decision === 'descartar'}
                      onChange={(evento) =>
                        setCantidades((previas) => ({
                          ...previas,
                          [sugerencia.id]: evento.target.value,
                        }))
                      }
                    />
                    <span className="text-xs text-muted-foreground">
                      {sugerencia.material.unidad}
                    </span>
                  </div>
                  <div role="group" aria-label={`Decisión sobre ${codigo}`} className="flex gap-1">
                    <Button
                      type="button"
                      size="xs"
                      variant={decision === 'aceptar' ? 'default' : 'outline'}
                      aria-pressed={decision === 'aceptar'}
                      disabled={aplicando || sugerencia.sinPrecio}
                      onClick={() => alternar(sugerencia.id, 'aceptar')}
                    >
                      Aceptar
                    </Button>
                    <Button
                      type="button"
                      size="xs"
                      variant={decision === 'descartar' ? 'secondary' : 'outline'}
                      aria-pressed={decision === 'descartar'}
                      disabled={aplicando}
                      onClick={() => alternar(sugerencia.id, 'descartar')}
                    >
                      Descartar
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
          <ErrorRaiz mensaje={error} />
          <div className="flex justify-end">
            <Button type="button" size="sm" disabled={aplicando} onClick={() => void aplicar()}>
              {aplicando ? <LoaderCircleIcon className="animate-spin" aria-hidden="true" /> : null}
              Aplicar
            </Button>
          </div>
        </>
      )}
    </div>
  );
}

// ───────────── Panel de una sección ─────────────

/** «B.3» → `b3`: los avisos de grúa abren la ficha en su bloque (`#b3`). */
const anclaDeBloque = (bloque: BloqueFicha) => bloque.codigo.replace('.', '').toLowerCase();

function SeccionPanel({
  bloque,
  lineas,
  editable,
  conRealizada,
  puedeMarcar,
  marcando,
  onMarcar,
  onAgregar,
  onContratar,
  onEditar,
  onQuitar,
  children,
}: {
  bloque: BloqueFicha;
  lineas: Linea[];
  editable: boolean;
  /** Muestra la columna «Realizada» (versiones de actualización o con partidas no realizadas). */
  conRealizada: boolean;
  /** Se puede marcar realizada / no realizada (versión de actualización abierta). */
  puedeMarcar: boolean;
  marcando: number | null;
  onMarcar: (linea: Linea, realizada: boolean) => void;
  onAgregar: () => void;
  /** Solo en B.3: contratar a un tercero (REQ-147). */
  onContratar?: () => void;
  onEditar: (linea: Linea) => void;
  onQuitar: (linea: Linea) => void;
  children?: ReactNode;
}) {
  const titulo = tituloBloque(bloque);
  const descripcion = DESCRIPCION_BLOQUE[bloque.codigo];
  // REQ-147: en B.3 interesa cuánto queda de lo que se contrata.
  const conMargen = bloque.codigo === 'B.3';
  return (
    <section
      id={anclaDeBloque(bloque)}
      tabIndex={-1}
      className="overflow-hidden sombra-tarjeta scroll-mt-4 rounded-lg border bg-card outline-none"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 bg-primary-900 px-4 py-2.5 text-white">
        <div className="min-w-0">
          <h3 className="font-semibold">{titulo}</h3>
          <p className="text-xs text-primary-100">{descripcion}</p>
        </div>
        {editable ? (
          <div className="flex flex-wrap gap-2">
            {onContratar ? (
              <Button variant="sobre-azul" size="sm" onClick={onContratar}>
                <HandshakeIcon aria-hidden="true" />
                Contratar servicio
              </Button>
            ) : null}
            <Button variant="sobre-azul" size="sm" onClick={onAgregar}>
              <PlusIcon aria-hidden="true" />
              Agregar línea
            </Button>
          </div>
        ) : null}
      </div>

      {children ? <div className="border-b p-3 empty:hidden">{children}</div> : null}

      {lineas.length === 0 ? (
        <p className="px-3 py-6 text-center text-sm text-muted-foreground">
          Sin líneas en esta sección.
        </p>
      ) : (
        <div
          role="region"
          aria-label={titulo}
          tabIndex={0}
          className="overflow-x-auto outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset"
        >
          <Table>
            <caption className="sr-only">{titulo}</caption>
            <TableHeader className="cabecera-clara">
              <TableRow className="hover:bg-transparent">
                {conRealizada ? <TableHead className="px-3">Realizada</TableHead> : null}
                <TableHead className="px-3">Descripción</TableHead>
                <TableHead className="px-3">Unidad</TableHead>
                <TableHead className="px-3 text-right">Cantidad</TableHead>
                <TableHead className="px-3 text-right">Costo unit.</TableHead>
                <TableHead className="px-3 text-right">Precio unit.</TableHead>
                <TableHead className="px-3">Cobrable</TableHead>
                <TableHead className="px-3 text-right">Costo USD</TableHead>
                <TableHead className="px-3 text-right">Ingreso USD</TableHead>
                {conMargen ? <TableHead className="px-3 text-right">Margen USD</TableHead> : null}
                {editable ? <TableHead className="px-3" /> : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {lineas.map((linea) => {
                const noRealizada = linea.realizada === false;
                const tachado = noRealizada ? 'text-muted-foreground line-through' : '';
                const porNegociar = linea.seccion === 'GRUA' && Number(linea.costoUnitario) === 0;
                const margen = margenLinea(linea.ingresoUsd, linea.costoUsd);
                return (
                  <TableRow key={linea.id} data-realizada={noRealizada ? 'no' : 'si'}>
                    {conRealizada ? (
                      <TableCell className="px-3">
                        {puedeMarcar ? (
                          <input
                            type="checkbox"
                            className="size-4 accent-primary"
                            checked={!noRealizada}
                            disabled={marcando !== null}
                            aria-label={`Realizada: ${linea.descripcion}`}
                            onChange={(evento) => onMarcar(linea, evento.target.checked)}
                          />
                        ) : noRealizada ? (
                          <span className="text-xs text-muted-foreground">No</span>
                        ) : (
                          <span className="text-xs">Sí</span>
                        )}
                      </TableCell>
                    ) : null}
                    <TableCell className="px-3">
                      <span className={tachado}>{linea.descripcion}</span>
                      {noRealizada ? <span className="sr-only"> (no realizada)</span> : null}
                      <OrigenBadge origen={linea.origen} dia={linea.gastoDia?.dia.numero} />
                      {linea.tipoContratacion || linea.proveedor || linea.detalle ? (
                        <span className="mt-0.5 block max-w-[60ch] text-xs whitespace-normal text-muted-foreground">
                          {[
                            linea.tipoContratacion &&
                              NOMBRE_TIPO_CONTRATACION[linea.tipoContratacion],
                            linea.proveedor,
                            linea.detalle,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      ) : null}
                    </TableCell>
                    <TableCell className={cn('px-3 text-muted-foreground', tachado)}>
                      {linea.unidad || '—'}
                    </TableCell>
                    <TableCell className={cn('cifras px-3 text-right', tachado)}>
                      {formatearCantidad(linea.cantidad)}
                    </TableCell>
                    <TableCell className={cn('cifras px-3 text-right whitespace-nowrap', tachado)}>
                      {porNegociar ? (
                        <span className="text-advertencia">Por negociar</span>
                      ) : (
                        formatearDinero(linea.costoUnitario, linea.monedaCosto ?? linea.moneda)
                      )}
                    </TableCell>
                    <TableCell className={cn('cifras px-3 text-right whitespace-nowrap', tachado)}>
                      {formatearDinero(linea.precioUnitario, linea.moneda)}
                    </TableCell>
                    <TableCell className="px-3">
                      {linea.cobrable ? (
                        <Badge variant="outline">Sí</Badge>
                      ) : (
                        <Badge variant="secondary">No</Badge>
                      )}
                    </TableCell>
                    <TableCell className={cn('cifras px-3 text-right whitespace-nowrap', tachado)}>
                      {formatearMonto(linea.costoUsd)}
                    </TableCell>
                    <TableCell className={cn('cifras px-3 text-right whitespace-nowrap', tachado)}>
                      {formatearMonto(linea.ingresoUsd)}
                    </TableCell>
                    {conMargen ? (
                      <TableCell
                        className={cn(
                          'cifras px-3 text-right whitespace-nowrap',
                          !porNegociar && margen.usd.isNegative() && 'text-error',
                          tachado,
                        )}
                      >
                        {porNegociar || noRealizada ? (
                          '—'
                        ) : (
                          <>
                            {formatearMonto(margen.usd.toString())}
                            {margen.porcentaje ? (
                              <span className="block text-xs text-muted-foreground">
                                {margen.porcentaje.toString()} %
                              </span>
                            ) : null}
                          </>
                        )}
                      </TableCell>
                    ) : null}
                    {editable ? (
                      <TableCell className="px-3 text-right whitespace-nowrap">
                        <Button variant="ghost" size="sm" onClick={() => onEditar(linea)}>
                          Editar
                        </Button>
                        {/* REQ-058: lo del registro diario se anula en su día, no se quita. */}
                        {linea.gastoDiaId ? null : (
                          <Button
                            variant="ghost"
                            size="sm"
                            className="text-destructive hover:text-destructive"
                            onClick={() => onQuitar(linea)}
                          >
                            Quitar
                          </Button>
                        )}
                      </TableCell>
                    ) : null}
                  </TableRow>
                );
              })}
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
    <div
      className={cn(
        'flex items-baseline justify-between gap-4',
        // El total va en una franja azul: es la cifra que se busca primero.
        fuerte && '-mx-1.5 mt-1 rounded-md bg-primary px-3 py-2.5 text-primary-foreground',
      )}
    >
      <span className={fuerte ? 'font-semibold' : 'text-muted-foreground'}>{etiqueta}</span>
      <span
        className={cn(
          'cifras text-right whitespace-nowrap',
          fuerte && 'font-display text-xl font-semibold',
        )}
      >
        {formatearDinero(valor, 'USD')}
      </span>
    </div>
  );
}

function PanelTotales({ version }: { version: Version }) {
  const conNoRealizadas = version.lineas.some((l) => l.realizada === false);
  return (
    <Card className="gap-4 py-4">
      <CardHeader className="px-4">
        <CardTitle className="text-base">Totales (USD)</CardTitle>
        <CardDescription>
          Los calcula el servidor. No se recalculan en pantalla
          {conNoRealizadas ? '; las partidas no realizadas no suman.' : '.'}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-2 px-4 text-sm">
        <FilaTotal etiqueta="Ingreso" valor={version.ingresoUsd} />
        <FilaTotal etiqueta="Costo" valor={version.costoUsd} />
        <FilaTotal etiqueta="Margen" valor={version.margenUsd} />
        <FilaTotal etiqueta="IGV" valor={version.igvUsd} />
        <FilaTotal etiqueta="Total" valor={version.totalUsd} fuerte />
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

// ───────────── Editor (versiones abiertas) y lectura (cerradas) ─────────────

function EditorVersion({
  servicio,
  version,
  editable,
  esActual,
}: {
  servicio: Servicio;
  version: Version;
  editable: boolean;
  /** Es la última versión: la grúa se contrata para el servicio, no para una versión pasada. */
  esActual: boolean;
}) {
  const queryClient = useQueryClient();
  const [alta, setAlta] = useState<Seccion | null>(null);
  const [edicion, setEdicion] = useState<Linea | null>(null);
  const [quitar, setQuitar] = useState<Linea | null>(null);
  const [quitando, setQuitando] = useState(false);
  /** Servicio contratado que se agrega (`linea: null`) o se edita (REQ-147). */
  const [contratacion, setContratacion] = useState<{ linea: Linea | null } | null>(null);
  const [cerrar, setCerrar] = useState(false);
  const [vistaPrevia, setVistaPrevia] = useState(false);
  const [enviar, setEnviar] = useState(false);
  const [marcando, setMarcando] = useState<number | null>(null);

  // El bloque del enlace recién existe cuando la ficha termina de cargar. También recibe el foco,
  // para seguir desde ahí con el teclado.
  useEffect(() => {
    const destino = document.getElementById(window.location.hash.slice(1));
    destino?.scrollIntoView();
    destino?.focus({ preventScroll: true });
  }, []);

  const actualizacion = ESTADOS_ACTUALIZACION.includes(version.estado);
  const puedeMarcar = editable && actualizacion;
  const conRealizada = actualizacion || version.lineas.some((l) => l.realizada === false);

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

  const perfiles = useQuery({
    queryKey: ['perfiles-mano-obra', { activo: true }],
    queryFn: () => api.get<PerfilOpcion[]>('/perfiles-mano-obra', { query: { activo: true } }),
    enabled: editable,
    staleTime: 60_000,
  });

  // REQ-076: partidas y materiales que aplican al tanque del servicio.
  const recomendaciones = useQuery({
    queryKey: ['servicio', servicio.id, 'recomendaciones-tanque'],
    queryFn: () =>
      api.get<RecomendacionesTanque>(`/servicios/${servicio.id}/recomendaciones-tanque`),
    enabled: editable,
    staleTime: 60_000,
  });
  const { usuario } = useAuth();
  const puedeCrear = puedeAdministrar(usuario?.rol);

  async function actualizar(nueva: Version) {
    guardarVersionEnCache(queryClient, servicio.id, nueva);
    await refrescarValorizacion(queryClient, servicio.id);
  }

  async function confirmarQuitar() {
    if (!quitar) return;
    setQuitando(true);
    try {
      const nueva = await api.post<Version>(
        `/valorizaciones/${version.id}/lineas/${quitar.id}/quitar`,
      );
      toast.success('Línea quitada');
      setQuitar(null);
      await actualizar(nueva);
    } catch (error) {
      toast.error(mensajeDeError(error));
    } finally {
      setQuitando(false);
    }
  }

  async function marcar(linea: Linea, realizada: boolean) {
    setMarcando(linea.id);
    try {
      const nueva = await accionesValorizacion.marcarRealizada(version.id, linea.id, realizada);
      toast.success(
        realizada ? 'Partida marcada como realizada' : 'Partida marcada como no realizada',
      );
      await actualizar(nueva);
    } catch (error) {
      toast.error(mensajeDeError(error));
    } finally {
      setMarcando(null);
    }
  }

  // `minmax(0,1fr)`: con `1fr` la columna crece hasta el ancho de la tabla más ancha y empuja el
  // panel de totales fuera de la pantalla; así cada tabla desplaza dentro de su propia región.
  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="flex min-w-0 flex-col gap-4">
        {BLOQUES_FICHA.map((bloque) => (
          <SeccionPanel
            key={bloque.codigo}
            bloque={bloque}
            lineas={version.lineas.filter((l) => bloqueDeSeccion(l.seccion) === bloque)}
            editable={editable}
            conRealizada={conRealizada}
            puedeMarcar={puedeMarcar}
            marcando={marcando}
            onMarcar={(linea, realizada) => void marcar(linea, realizada)}
            onAgregar={() => setAlta(bloque.principal)}
            onContratar={
              bloque.codigo === 'B.3' ? () => setContratacion({ linea: null }) : undefined
            }
            onEditar={(linea) =>
              linea.tipoContratacion ? setContratacion({ linea }) : setEdicion(linea)
            }
            onQuitar={(linea) => setQuitar(linea)}
          >
            {editable && bloque.principal === 'ACTIVIDAD_SECUNDARIA' ? (
              <PanelSugerencias
                servicioId={servicio.id}
                versionId={version.id}
                actividadId={servicio.actividad.id}
              />
            ) : null}
            {esActual && bloque.codigo === 'B.3' ? (
              <GruaContratada
                servicioId={servicio.id}
                anulado={servicio.anuladoEn !== null}
                lineas={version.lineas}
              />
            ) : null}
            {editable && bloque.principal === 'SUMINISTRO' ? (
              <PanelKit
                servicioId={servicio.id}
                versionId={version.id}
                actividadId={servicio.actividad.id}
              />
            ) : null}
          </SeccionPanel>
        ))}
      </div>

      <aside className="flex min-w-0 flex-col gap-4 lg:sticky lg:top-4 lg:self-start">
        <PanelTotales version={version} />
        <Button
          variant="outline"
          onClick={() => setVistaPrevia(true)}
          disabled={version.lineas.length === 0}
        >
          <EyeIcon aria-hidden="true" />
          Vista previa
        </Button>
        {editable && version.estado === 'BORRADOR' ? (
          <Button
            variant="principal"
            onClick={() => setCerrar(true)}
            disabled={version.lineas.length === 0}
          >
            Cerrar como preliminar
          </Button>
        ) : null}
        {editable && actualizacion ? (
          <Button
            variant="principal"
            onClick={() => setEnviar(true)}
            disabled={version.lineas.length === 0}
          >
            <SendIcon aria-hidden="true" />
            Enviar a validación
          </Button>
        ) : null}
        <BotonesDescarga version={version} codigoActa={servicio.codigoActa} />
      </aside>

      {alta ? (
        <DialogoLinea
          versionId={version.id}
          servicioId={servicio.id}
          seccion={alta}
          linea={null}
          partidas={partidas.data ?? []}
          materiales={materiales.data ?? []}
          perfiles={perfiles.data ?? []}
          recomendaciones={recomendaciones.data}
          puedeCrear={puedeCrear}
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
          perfiles={perfiles.data ?? []}
          onContratar={
            bloqueDeSeccion(edicion.seccion).codigo === 'B.3' && !edicion.gastoDiaId
              ? () => {
                  setContratacion({ linea: edicion });
                  setEdicion(null);
                }
              : undefined
          }
          onCerrar={() => setEdicion(null)}
        />
      ) : null}

      {contratacion ? (
        <DialogoContratacion
          version={version}
          linea={contratacion.linea}
          partidas={partidas.data ?? []}
          onCerrar={() => setContratacion(null)}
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
              {quitar
                ? `Se quitará «${quitar.descripcion}» de la versión ${version.numero}. Queda en la bitácora.`
                : ''}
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

      {vistaPrevia ? (
        <DialogoVistaPrevia
          version={version}
          codigoActa={servicio.codigoActa}
          editable={editable && (version.estado === 'BORRADOR' || actualizacion)}
          onCerrar={() => setVistaPrevia(false)}
          onCerrarPreliminar={
            editable && version.estado === 'BORRADOR'
              ? () => {
                  setVistaPrevia(false);
                  setCerrar(true);
                }
              : undefined
          }
        />
      ) : null}

      {cerrar ? (
        <DialogoCerrar
          versionId={version.id}
          servicioId={servicio.id}
          onCerrado={() => setCerrar(false)}
          onAbiertoChange={(abierto) => (abierto ? undefined : setCerrar(false))}
        />
      ) : null}

      {enviar ? (
        <DialogoEnviarValidacion
          servicioId={servicio.id}
          version={version}
          onCerrar={() => setEnviar(false)}
        />
      ) : null}
    </div>
  );
}

// ───────────── Selector de versión ─────────────

function SelectorVersion({
  versiones,
  valor,
  onCambiar,
}: {
  versiones: ResumenVersion[];
  valor: number;
  onCambiar: (id: number) => void;
}) {
  return (
    <div className="flex items-center gap-2">
      <label htmlFor="prevalorizacion-version" className="text-sm text-muted-foreground">
        Versión
      </label>
      <Select value={String(valor)} onValueChange={(v) => onCambiar(Number(v))}>
        <SelectTrigger id="prevalorizacion-version" size="sm" className="w-52">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {versiones.map((version) => (
            <SelectItem key={version.id} value={String(version.id)}>
              v{version.numero} · {ETIQUETA_ESTADO_VERSION[version.estado]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

// ───────────── Página ─────────────

export function PaginaPrevalorizacion({ servicioId }: { servicioId: number }) {
  const { usuario } = useAuth();
  const operar = puedeOperar(usuario?.rol);
  const queryClient = useQueryClient();
  const [iniciando, setIniciando] = useState(false);
  const [vista, setVista] = useState<number | null>(null);

  const servicio = useQuery({
    queryKey: ['servicio', servicioId],
    queryFn: () => api.get<Servicio>(`/servicios/${servicioId}`),
    enabled: Number.isFinite(servicioId),
  });

  const version = useValorizacion(servicioId);
  const actual = version.data ?? null;
  const verOtra = vista !== null && actual !== null && vista !== actual.id;
  const otra = useVersionValorizacion(servicioId, verOtra ? vista : null);

  async function iniciar() {
    setIniciando(true);
    try {
      const nueva = await api.post<Version>(`/servicios/${servicioId}/valorizacion`, {});
      queryClient.setQueryData(claveValorizacion(servicioId), nueva);
      toast.success('Prevalorización iniciada');
      await refrescarValorizacion(queryClient, servicioId);
    } catch (error) {
      toast.error(mensajeDeError(error));
    } finally {
      setIniciando(false);
    }
  }

  const datos = servicio.data;
  const v: Version | null = verOtra ? (otra.data ?? null) : actual;
  const editable =
    operar && !verOtra && actual !== null && ESTADOS_EDITABLES.includes(actual.estado);
  const actualizacion = v !== null && ESTADOS_ACTUALIZACION.includes(v.estado);
  const versiones = actual?.versiones ?? [];
  const enVista = versiones.find((x) => x.id === v?.id);

  return (
    <>
      <PageHeader
        titulo={datos ? `Prevalorización · Acta ${datos.codigoActa}` : 'Prevalorización'}
        descripcion={
          <>
            Ficha de prevalorización y versiones de actualización del servicio.{' '}
            <Link to="/servicios" className="underline underline-offset-2 hover:text-foreground">
              Volver a la bolsa
            </Link>
            {actual ? (
              <>
                {' · '}
                <Link
                  to="/servicios/$servicioId"
                  params={{ servicioId: String(servicioId) }}
                  search={{ pestana: 'valorizacion' }}
                  className="underline underline-offset-2 hover:text-foreground"
                >
                  Ver valorización
                </Link>
              </>
            ) : null}
          </>
        }
        acciones={
          v ? (
            <div className="flex flex-wrap items-center gap-2">
              {versiones.length > 1 && actual ? (
                <SelectorVersion
                  versiones={versiones}
                  valor={v.id}
                  onCambiar={(id) => setVista(id === actual.id ? null : id)}
                />
              ) : (
                <span className="text-sm font-medium">Versión {v.numero}</span>
              )}
              <EstadoVersionBadge estado={v.estado} />
              {v.numeroCotizacion ? (
                <Badge variant="outline" className="cifras">
                  {v.numeroCotizacion}
                </Badge>
              ) : null}
              {operar && enVista && datos?.anuladoEn === null ? (
                <BotonEliminarVersion
                  key={enVista.id}
                  servicioId={servicioId}
                  version={enVista}
                  tamano="sm"
                  onEliminada={() => setVista(null)}
                />
              ) : null}
            </div>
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
              <Dato
                etiqueta="Fecha límite"
                valor={
                  datos.fechaLimite ? formatearFecha(datos.fechaLimite) : TEXTO_SIN_FECHA_LIMITE
                }
              />
            </CardContent>
          </Card>

          {version.isLoading || (verOtra && otra.isLoading) ? (
            <div className="h-40 animate-pulse rounded-md bg-muted" />
          ) : version.isError ? (
            <div role="alert" className="rounded-md bg-error-fondo px-4 py-3 text-sm text-error">
              {mensajeDeError(version.error)}
            </div>
          ) : verOtra && otra.isError ? (
            <div role="alert" className="rounded-md bg-error-fondo px-4 py-3 text-sm text-error">
              {mensajeDeError(otra.error)}
            </div>
          ) : v === null ? (
            <Card className="items-center gap-3 py-10 text-center">
              <CardContent className="flex flex-col items-center gap-3">
                <p className="font-medium">Este servicio aún no tiene prevalorización.</p>
                <p className="max-w-[50ch] text-sm text-muted-foreground">
                  Inicia la ficha para capturar suministros, mano de obra, actividades, y
                  facilidades y otras actividades. El servidor toma el tipo de cambio y el factor
                  del día.
                </p>
                {operar ? (
                  <Button
                    variant="principal"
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
              {verOtra ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-muted px-4 py-3 text-sm">
                  <p>
                    Estás viendo la versión {v.numero} («{ETIQUETA_ESTADO_VERSION[v.estado]}»). Es
                    de solo lectura.
                  </p>
                  <Button variant="outline" size="sm" onClick={() => setVista(null)}>
                    Volver a la versión actual
                  </Button>
                </div>
              ) : !editable && v.estado !== 'BORRADOR' ? (
                <div className="rounded-md border bg-muted px-4 py-3 text-sm">
                  Versión {v.numero} en «{ETIQUETA_ESTADO_VERSION[v.estado]}»
                  {v.numeroCotizacion ? ` · cotización ${v.numeroCotizacion}` : ''}
                  {v.cerradoEn ? ` · cerrada el ${formatearFechaHora(v.cerradoEn)}` : '.'} Es de
                  solo lectura.
                  {v.estado === 'PRELIMINAR' || v.estado === 'FINAL'
                    ? ' Para cambiarla, abre una versión nueva desde la pestaña Valorización.'
                    : ''}
                </div>
              ) : null}
              {editable && actualizacion ? (
                <div role="status" className="rounded-md bg-info-fondo px-4 py-3 text-sm text-info">
                  Versión {v.numero} de actualización: marca cada partida como realizada o no
                  realizada. Las no realizadas se ven tachadas y no suman. Las líneas nuevas entran
                  como ajuste.
                </div>
              ) : null}
              {v.estado === 'OBSERVADA' && v.comentario ? (
                <div
                  role="status"
                  className="rounded-md bg-error-fondo px-4 py-3 text-sm text-error"
                >
                  <p className="font-medium">Observación de Coordinación</p>
                  <p className="break-words whitespace-pre-line">{v.comentario}</p>
                </div>
              ) : null}
              <EditorVersion
                key={v.id}
                servicio={datos}
                version={v}
                editable={editable}
                esActual={!verOtra}
              />
            </>
          )}
        </div>
      ) : null}
    </>
  );
}
