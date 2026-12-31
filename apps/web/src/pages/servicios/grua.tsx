import { CERTIFICADOS_GRUA, type CertificadoGrua, type NecesidadGrua } from '@citec/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CircleAlertIcon, LoaderCircleIcon, PlusIcon } from 'lucide-react';
import { type FormEvent, useId, useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { MotivoDialog } from '@/components/motivo-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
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
import { Textarea } from '@/components/ui/textarea';
import { api, mensajeDeError } from '@/lib/api';
import { formatearCantidad, formatearDinero, formatearFechaHora } from '@/lib/formato';
import { cn } from '@/lib/utils';
import type { ServicioDetalle } from './servicio-comun';

/** Grúa del servicio (REQ-118): marca según la regla, corrección y cuadro comparativo. */

export interface Cotizacion extends Record<CertificadoGrua, boolean> {
  id: number;
  proveedor: string;
  moneda: 'USD' | 'PEN';
  /** Decimales como texto. */
  precioHora: string;
  horasMinimas: string;
  movilizacion: string;
  observaciones: string | null;
  elegidaEn: string | null;
  motivoEleccion: string | null;
  elegidaPor: { id: number; nombre: string } | null;
  anuladoEn: string | null;
  motivoAnulacion: string | null;
  comparacion: {
    horasCobradas: string;
    total: string;
    totalUsd: string | null;
    faltan: string[];
    masEconomica: boolean;
    masEconomicaCompleta: boolean;
  } | null;
}

export interface GruaDelServicio {
  /** REQ-147: lo que pide la última ficha, si pide grúa. */
  pedida: { descripciones: string[]; detalle: string | null } | null;
  contratacion: {
    en: string;
    por: { id: number; nombre: string } | null;
    proveedor: string | null;
    nota: string | null;
  } | null;
  necesidad: NecesidadGrua;
  segunRegla: NecesidadGrua;
  corregida: boolean;
  motivo: string | null;
  horas: string | null;
  horasIndicadas: boolean;
  tipoCambio: string | null;
  cotizaciones: Cotizacion[];
}

const TEXTO_NECESIDAD: Record<NecesidadGrua, string> = {
  SI: 'Necesita grúa',
  NO: 'No necesita grúa',
  FALTA_DATO: 'No se sabe: falta el tanque del servicio o su tipo',
  SIN_REGLA: 'Sin regla: se define en Maestros → Actividades y partidas → Grúa',
};

const DECIMAL = /^\d{1,10}(\.\d{1,4})?$/;
const HORAS = /^\d{1,4}(\.\d{1,2})?$/;

const esquema = z.object({
  proveedor: z.string().trim().min(2, 'Indica el proveedor').max(160),
  moneda: z.enum(['USD', 'PEN']),
  precioHora: z
    .string()
    .trim()
    .refine((v) => DECIMAL.test(v) && Number(v) > 0, 'Un número mayor que cero'),
  horasMinimas: z
    .string()
    .trim()
    .refine((v) => v === '' || HORAS.test(v), 'Número con hasta 2 decimales'),
  movilizacion: z
    .string()
    .trim()
    .refine((v) => v === '' || DECIMAL.test(v), 'Número con hasta 4 decimales'),
  certificados: z.array(z.string()),
  observaciones: z.string().trim().max(500),
});
type Valores = z.infer<typeof esquema>;

export const claveGrua = (id: number) => ['servicio', id, 'grua'] as const;

function DialogoCotizacion({ servicioId, onCerrar }: { servicioId: number; onCerrar: () => void }) {
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const form = useForm<Valores>({
    resolver: zodResolver(esquema),
    defaultValues: {
      proveedor: '',
      moneda: 'PEN',
      precioHora: '',
      horasMinimas: '',
      movilizacion: '',
      certificados: [],
      observaciones: '',
    },
  });
  const enviando = form.formState.isSubmitting;

  async function enviar({ certificados, ...valores }: Valores) {
    setError(null);
    try {
      const grua = await api.post<GruaDelServicio>(`/servicios/${servicioId}/grua/cotizaciones`, {
        ...valores,
        horasMinimas: valores.horasMinimas || '0',
        movilizacion: valores.movilizacion || '0',
        ...Object.fromEntries(
          CERTIFICADOS_GRUA.map(({ clave }) => [clave, certificados.includes(clave)]),
        ),
      });
      queryClient.setQueryData(claveGrua(servicioId), grua);
      toast.success('Cotización registrada');
      onCerrar();
    } catch (causa) {
      setError(mensajeDeError(causa));
    }
  }

  const texto = (
    nombre: 'proveedor' | 'precioHora' | 'horasMinimas' | 'movilizacion',
    etiqueta: string,
    decimal = true,
  ) => (
    <FormField
      control={form.control}
      name={nombre}
      render={({ field }) => (
        <FormItem className="content-start">
          <FormLabel>{etiqueta}</FormLabel>
          <FormControl>
            <Input
              inputMode={decimal ? 'decimal' : undefined}
              autoComplete="off"
              disabled={enviando}
              {...field}
            />
          </FormControl>
          <FormMessage />
        </FormItem>
      )}
    />
  );

  return (
    <Dialog open onOpenChange={(abierto) => (abierto || enviando ? undefined : onCerrar())}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Registrar cotización de grúa</DialogTitle>
          <DialogDescription>
            Montos sin IGV. El total se calcula para las horas del trabajo o las mínimas del
            proveedor, las que sean más.
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form
            onSubmit={(evento) => void form.handleSubmit(enviar)(evento)}
            noValidate
            className="flex flex-col gap-4"
          >
            {texto('proveedor', 'Proveedor', false)}
            <div className="grid grid-cols-2 gap-3">
              <FormField
                control={form.control}
                name="moneda"
                render={({ field }) => (
                  <FormItem className="content-start">
                    <FormLabel>Moneda</FormLabel>
                    <Select value={field.value} onValueChange={field.onChange} disabled={enviando}>
                      <FormControl>
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="PEN">Soles (S/)</SelectItem>
                        <SelectItem value="USD">Dólares (US$)</SelectItem>
                      </SelectContent>
                    </Select>
                  </FormItem>
                )}
              />
              {texto('precioHora', 'Precio por hora')}
              {texto('horasMinimas', 'Horas mínimas (opcional)')}
              {texto('movilizacion', 'Movilización (opcional)')}
            </div>
            <FormField
              control={form.control}
              name="certificados"
              render={({ field }) => (
                <fieldset disabled={enviando}>
                  <legend className="mb-2 text-sm font-medium">Certificados que ofrece</legend>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {CERTIFICADOS_GRUA.map(({ clave, nombre }) => (
                      <label key={clave} className="flex items-center gap-2 text-sm">
                        <input
                          type="checkbox"
                          className="size-4 accent-primary"
                          checked={field.value.includes(clave)}
                          onChange={(evento) =>
                            field.onChange(
                              evento.target.checked
                                ? [...field.value, clave]
                                : field.value.filter((c) => c !== clave),
                            )
                          }
                        />
                        {nombre}
                      </label>
                    ))}
                  </div>
                </fieldset>
              )}
            />
            <FormField
              control={form.control}
              name="observaciones"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Observaciones (opcional)</FormLabel>
                  <FormControl>
                    <Textarea rows={2} maxLength={500} disabled={enviando} {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            {error ? (
              <p role="alert" className="flex items-start gap-2 text-sm text-error">
                <CircleAlertIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                {error}
              </p>
            ) : null}
            <DialogFooter>
              <Button type="button" variant="outline" disabled={enviando} onClick={onCerrar}>
                Cancelar
              </Button>
              <Button type="submit" disabled={enviando}>
                {enviando ? <LoaderCircleIcon aria-hidden="true" className="animate-spin" /> : null}
                Registrar
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

/** Horas del trabajo con grúa: cambian el total de todas las cotizaciones. */
function HorasDelTrabajo({
  grua,
  operar,
  guardando,
  onGuardar,
}: {
  grua: GruaDelServicio;
  operar: boolean;
  guardando: boolean;
  onGuardar: (horas: string | null) => void;
}) {
  const id = useId();
  const [horas, setHoras] = useState(grua.horas ?? '');
  const [validado, setValidado] = useState(false);
  const mala = horas.trim() !== '' && !(HORAS.test(horas.trim()) && Number(horas) > 0);
  const cambio = horas.trim() !== (grua.horas ?? '');
  if (!operar) {
    return (
      <p className="text-sm">
        Horas del trabajo con grúa:{' '}
        <span className="cifras font-medium">
          {grua.horas ? `${formatearCantidad(grua.horas)} h` : 'sin indicar'}
        </span>
      </p>
    );
  }
  function guardar(evento: FormEvent) {
    evento.preventDefault();
    setValidado(true);
    if (!mala && cambio) onGuardar(horas.trim() || null);
  }
  return (
    <form onSubmit={guardar} noValidate className="flex flex-wrap items-end gap-2">
      <div className="grid gap-1.5">
        <Label htmlFor={id}>Horas del trabajo con grúa</Label>
        <Input
          id={id}
          inputMode="decimal"
          autoComplete="off"
          disabled={guardando}
          value={horas}
          aria-invalid={(validado && mala) || undefined}
          aria-describedby={`${id}-ayuda`}
          onChange={(evento) => setHoras(evento.target.value)}
          className="cifras h-8 w-28"
        />
      </div>
      <Button type="submit" variant="outline" size="sm" disabled={guardando || !cambio}>
        Calcular
      </Button>
      <p
        id={`${id}-ayuda`}
        className={cn(
          'basis-full text-xs',
          validado && mala ? 'text-error' : 'text-muted-foreground',
        )}
      >
        {validado && mala
          ? 'Un número mayor que cero, con hasta 2 decimales'
          : grua.horasIndicadas
            ? 'Vacío: usa las horas estimadas del servicio.'
            : grua.horas
              ? 'Son las horas estimadas del servicio; cámbialas si la grúa trabaja menos.'
              : 'Indícalas para calcular el total de cada cotización.'}
      </p>
    </form>
  );
}

function Comparativo({
  cotizaciones,
  operar,
  onElegir,
  onAnular,
}: {
  cotizaciones: Cotizacion[];
  operar: boolean;
  onElegir: (cotizacion: Cotizacion) => void;
  onAnular: (cotizacion: Cotizacion) => void;
}) {
  const cabecera = 'h-9 px-3 text-xs font-semibold';
  return (
    <div
      role="region"
      aria-label="Cuadro comparativo de grúas"
      tabIndex={0}
      className="overflow-x-auto rounded-md border outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
    >
      <Table>
        <caption className="sr-only">Cotizaciones de grúa del servicio</caption>
        <TableHeader className="bg-primary-50">
          <TableRow className="hover:bg-transparent">
            <TableHead className={cabecera}>Proveedor</TableHead>
            <TableHead className={cn(cabecera, 'text-right')}>Por hora</TableHead>
            <TableHead className={cn(cabecera, 'text-right')}>Horas mín.</TableHead>
            <TableHead className={cn(cabecera, 'text-right')}>Movilización</TableHead>
            <TableHead className={cn(cabecera, 'text-right')}>Total</TableHead>
            <TableHead className={cabecera}>Certificados</TableHead>
            {operar ? (
              <TableHead className={cabecera}>
                <span className="sr-only">Acciones</span>
              </TableHead>
            ) : null}
          </TableRow>
        </TableHeader>
        <TableBody>
          {cotizaciones.map((c) => {
            const faltan = CERTIFICADOS_GRUA.filter(({ clave }) => !c[clave]);
            const anulada = c.anuladoEn !== null;
            return (
              <TableRow key={c.id} className={cn(anulada && 'text-muted-foreground')}>
                <TableHead scope="row" className="h-auto px-3 py-2 align-top whitespace-normal">
                  <span className={cn('block', anulada && 'line-through')}>{c.proveedor}</span>
                  <span className="mt-1 flex flex-wrap gap-1 font-normal">
                    {c.elegidaEn ? <Badge>Elegida</Badge> : null}
                    {c.comparacion?.masEconomica ? (
                      <Badge variant="secondary">Más económica</Badge>
                    ) : null}
                    {c.comparacion?.masEconomicaCompleta && !c.comparacion.masEconomica ? (
                      <Badge variant="secondary">Más económica con certificados</Badge>
                    ) : null}
                    {anulada ? <Badge variant="outline">Anulada</Badge> : null}
                  </span>
                  {c.motivoEleccion || c.motivoAnulacion || c.observaciones ? (
                    <span className="mt-1 block max-w-64 text-xs font-normal text-muted-foreground">
                      {c.motivoAnulacion ?? c.motivoEleccion ?? c.observaciones}
                      {c.elegidaPor ? ` (${c.elegidaPor.nombre})` : ''}
                    </span>
                  ) : null}
                </TableHead>
                <TableCell className="cifras px-3 py-2 text-right align-top">
                  {formatearDinero(c.precioHora, c.moneda)}
                </TableCell>
                <TableCell className="cifras px-3 py-2 text-right align-top">
                  {Number(c.horasMinimas) > 0 ? formatearCantidad(c.horasMinimas) : '—'}
                </TableCell>
                <TableCell className="cifras px-3 py-2 text-right align-top">
                  {Number(c.movilizacion) > 0 ? formatearDinero(c.movilizacion, c.moneda) : '—'}
                </TableCell>
                <TableCell className="cifras px-3 py-2 text-right align-top">
                  {c.comparacion ? (
                    <>
                      <span className="block font-semibold">
                        {formatearDinero(c.comparacion.total, c.moneda)}
                      </span>
                      <span className="block text-xs text-muted-foreground">
                        {formatearCantidad(c.comparacion.horasCobradas)} h
                        {c.moneda === 'PEN' && c.comparacion.totalUsd
                          ? ` · ${formatearDinero(c.comparacion.totalUsd)}`
                          : ''}
                      </span>
                    </>
                  ) : (
                    '—'
                  )}
                </TableCell>
                <TableCell className="max-w-56 px-3 py-2 align-top text-xs whitespace-normal">
                  {faltan.length === 0 ? (
                    'Completos'
                  ) : (
                    <span className={cn(!anulada && 'text-advertencia')}>
                      Faltan: {faltan.map(({ nombre }) => nombre.toLowerCase()).join(', ')}
                    </span>
                  )}
                </TableCell>
                {operar ? (
                  <TableCell className="px-3 py-1.5 text-right align-top whitespace-nowrap">
                    {anulada ? null : (
                      <>
                        {c.elegidaEn ? null : (
                          <Button
                            variant="outline"
                            size="sm"
                            aria-label={`Elegir a ${c.proveedor}`}
                            onClick={() => onElegir(c)}
                          >
                            Elegir
                          </Button>
                        )}
                        <Button
                          variant="ghost"
                          size="sm"
                          className="text-destructive hover:text-destructive"
                          aria-label={`Anular la cotización de ${c.proveedor}`}
                          onClick={() => onAnular(c)}
                        >
                          Anular
                        </Button>
                      </>
                    )}
                  </TableCell>
                ) : null}
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}

type Confirmacion =
  | { tipo: 'marca'; necesita: boolean | null }
  | { tipo: 'quitar-contratacion' }
  | { tipo: 'elegir' | 'anular'; cotizacion: Cotizacion };

function tituloDe(confirmar: Confirmacion): string {
  if (confirmar.tipo === 'quitar-contratacion') return 'Quitar la marca de contratada';
  if (confirmar.tipo !== 'marca') {
    const { proveedor } = confirmar.cotizacion;
    return confirmar.tipo === 'elegir'
      ? `Elegir a ${proveedor}`
      : `Anular la cotización de ${proveedor}`;
  }
  if (confirmar.necesita === null) return 'Volver a la regla';
  return confirmar.necesita ? 'Marcar que necesita grúa' : 'Marcar que no necesita grúa';
}

/** Marca la grúa como contratada, con quién y una nota (REQ-147). */
function DialogoContratada({
  proveedorSugerido,
  guardando,
  onGuardar,
  onCerrar,
}: {
  proveedorSugerido: string;
  guardando: boolean;
  onGuardar: (datos: { proveedor: string | null; nota: string | null }) => void;
  onCerrar: () => void;
}) {
  const id = useId();
  const [proveedor, setProveedor] = useState(proveedorSugerido);
  const [nota, setNota] = useState('');
  function guardar(evento: FormEvent) {
    evento.preventDefault();
    onGuardar({ proveedor: proveedor.trim() || null, nota: nota.trim() || null });
  }
  return (
    <Dialog open onOpenChange={(abierto) => (abierto || guardando ? undefined : onCerrar())}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Marcar la grúa como contratada</DialogTitle>
          <DialogDescription>
            Queda registrado con tu nombre y deja de aparecer como pendiente para Gerencia.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={guardar} noValidate className="flex flex-col gap-4">
          <div className="grid gap-1.5">
            <Label htmlFor={`${id}-proveedor`}>Proveedor (opcional)</Label>
            <Input
              id={`${id}-proveedor`}
              autoComplete="off"
              maxLength={160}
              disabled={guardando}
              value={proveedor}
              onChange={(evento) => setProveedor(evento.target.value)}
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor={`${id}-nota`}>Nota (opcional)</Label>
            <Textarea
              id={`${id}-nota`}
              rows={2}
              maxLength={300}
              placeholder="Hora de llegada, condiciones, contacto…"
              disabled={guardando}
              value={nota}
              onChange={(evento) => setNota(evento.target.value)}
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={guardando} onClick={onCerrar}>
              Cancelar
            </Button>
            <Button type="submit" disabled={guardando}>
              {guardando ? <LoaderCircleIcon aria-hidden="true" className="animate-spin" /> : null}
              Marcar como contratada
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Qué grúa pide la ficha y si ya se contrató (REQ-147). */
function GruaPedida({
  grua,
  puede,
  onContratar,
  onQuitar,
}: {
  grua: GruaDelServicio;
  puede: boolean;
  onContratar: () => void;
  onQuitar: () => void;
}) {
  const { pedida, contratacion } = grua;
  if (!pedida && !contratacion) return null;
  return (
    <div
      className={cn(
        'flex flex-wrap items-start justify-between gap-3 rounded-md px-3 py-2.5 text-sm',
        contratacion ? 'bg-exito-fondo' : 'bg-advertencia-fondo',
      )}
    >
      <div className="min-w-0 flex-1 basis-60">
        <p className={cn('font-medium', contratacion ? 'text-exito' : 'text-advertencia')}>
          {contratacion
            ? `Contratada${contratacion.proveedor ? ` con ${contratacion.proveedor}` : ''}`
            : 'Por contratar'}
        </p>
        {pedida ? (
          <p className="mt-0.5 break-words">
            {pedida.descripciones.join('; ')}
            {pedida.detalle ? (
              <span className="block text-muted-foreground">{pedida.detalle}</span>
            ) : null}
          </p>
        ) : (
          <p className="mt-0.5">La ficha ya no pide grúa.</p>
        )}
        {contratacion ? (
          <p className="mt-1 text-xs text-muted-foreground">
            {contratacion.por?.nombre ? `${contratacion.por.nombre}, ` : ''}
            {formatearFechaHora(contratacion.en)}
            {contratacion.nota ? ` · ${contratacion.nota}` : ''}
          </p>
        ) : null}
      </div>
      {!puede ? null : contratacion ? (
        <Button variant="ghost" size="sm" onClick={onQuitar}>
          Quitar marca
        </Button>
      ) : (
        <Button size="sm" onClick={onContratar}>
          Marcar como contratada
        </Button>
      )}
    </div>
  );
}

export function GruaDelServicioSeccion({
  servicio,
  operar,
  contratar: puedeMarcar = false,
}: {
  servicio: ServicioDetalle;
  operar: boolean;
  /** Gerencia, Coordinación y Analista dejan contratada la grúa (REQ-147). */
  contratar?: boolean;
}) {
  const idTitulo = useId();
  const queryClient = useQueryClient();
  const puede = operar && servicio.anuladoEn === null;
  const puedeContratar = puedeMarcar && servicio.anuladoEn === null;
  const [contratar, setContratar] = useState(false);
  const [cotizar, setCotizar] = useState(false);
  const [confirmar, setConfirmar] = useState<Confirmacion | null>(null);
  const consulta = useQuery({
    queryKey: claveGrua(servicio.id),
    queryFn: () => api.get<GruaDelServicio>(`/servicios/${servicio.id}/grua`),
  });
  const cambiar = useMutation({
    mutationFn: ({
      ruta,
      metodo,
      cuerpo,
    }: {
      ruta: string;
      metodo: 'put' | 'post';
      cuerpo: object;
    }) => api[metodo]<GruaDelServicio>(`/servicios/${servicio.id}/grua${ruta}`, cuerpo),
    onSuccess: async (grua) => {
      queryClient.setQueryData(claveGrua(servicio.id), grua);
      setConfirmar(null);
      setContratar(false);
      toast.success('Guardado');
      void queryClient.invalidateQueries({ queryKey: ['avisos'] });
      // La marca también se ve en la bolsa y en el encabezado de la ficha.
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['servicios'] }),
        queryClient.invalidateQueries({ queryKey: ['servicio', servicio.id], exact: true }),
      ]);
    },
    onError: (error) => toast.error(mensajeDeError(error)),
  });
  const grua = consulta.data;
  const hayCotizaciones = (grua?.cotizaciones.length ?? 0) > 0;
  const sinTipoCambio = grua?.cotizaciones.some(
    (c) => c.comparacion && c.comparacion.totalUsd === null,
  );

  return (
    <section aria-labelledby={idTitulo} className="rounded-lg border bg-card p-4">
      <h2 id={idTitulo} className="text-sm font-semibold">
        Grúa
      </h2>
      {consulta.isError ? (
        <p role="alert" className="mt-2 text-sm text-error">
          {mensajeDeError(consulta.error)}
        </p>
      ) : !grua ? (
        <Skeleton className="mt-3 h-10 w-full" />
      ) : (
        <div className="mt-2 flex flex-col gap-4">
          <GruaPedida
            grua={grua}
            puede={puedeContratar}
            onContratar={() => setContratar(true)}
            onQuitar={() => setConfirmar({ tipo: 'quitar-contratacion' })}
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-sm">
              <p className={cn(grua.necesidad === 'SI' && 'font-medium')}>
                {TEXTO_NECESIDAD[grua.necesidad]}
              </p>
              {grua.corregida ? (
                <p className="text-xs text-muted-foreground">Corregido a mano: {grua.motivo}</p>
              ) : grua.necesidad === 'SI' || grua.necesidad === 'NO' ? (
                <p className="text-xs text-muted-foreground">Según la regla</p>
              ) : null}
            </div>
            {puede ? (
              <div className="flex flex-wrap gap-2">
                {grua.corregida ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setConfirmar({ tipo: 'marca', necesita: null })}
                  >
                    Volver a la regla
                  </Button>
                ) : (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      setConfirmar({ tipo: 'marca', necesita: grua.necesidad !== 'SI' })
                    }
                  >
                    {grua.necesidad === 'SI' ? 'No necesita' : 'Sí necesita'}
                  </Button>
                )}
                {grua.necesidad === 'SI' || grua.pedida || hayCotizaciones ? (
                  <Button variant="outline" size="sm" onClick={() => setCotizar(true)}>
                    <PlusIcon aria-hidden="true" />
                    Cotización
                  </Button>
                ) : null}
              </div>
            ) : null}
          </div>
          {hayCotizaciones ? (
            <>
              <HorasDelTrabajo
                key={grua.horas ?? ''}
                grua={grua}
                operar={puede}
                guardando={cambiar.isPending}
                onGuardar={(horas) =>
                  cambiar.mutate({ ruta: '/horas', metodo: 'put', cuerpo: { horas } })
                }
              />
              <Comparativo
                cotizaciones={grua.cotizaciones}
                operar={puede}
                onElegir={(cotizacion) => setConfirmar({ tipo: 'elegir', cotizacion })}
                onAnular={(cotizacion) => setConfirmar({ tipo: 'anular', cotizacion })}
              />
              {sinTipoCambio ? (
                <p className="text-xs text-advertencia">
                  Falta el tipo de cambio para comparar las cotizaciones en soles y en dólares.
                </p>
              ) : null}
            </>
          ) : null}
        </div>
      )}
      {cotizar ? (
        <DialogoCotizacion servicioId={servicio.id} onCerrar={() => setCotizar(false)} />
      ) : null}
      {contratar && grua ? (
        <DialogoContratada
          proveedorSugerido={grua.cotizaciones.find((c) => c.elegidaEn)?.proveedor ?? ''}
          guardando={cambiar.isPending}
          onGuardar={(datos) =>
            cambiar.mutate({
              ruta: '/contratacion',
              metodo: 'put',
              cuerpo: { contratada: true, ...datos },
            })
          }
          onCerrar={() => setContratar(false)}
        />
      ) : null}
      <MotivoDialog
        abierto={confirmar !== null}
        onAbiertoChange={(abierto) => (abierto ? undefined : setConfirmar(null))}
        titulo={confirmar ? tituloDe(confirmar) : ''}
        descripcion="El motivo queda registrado con tu nombre."
        textoConfirmar={
          confirmar?.tipo === 'elegir'
            ? 'Elegir'
            : confirmar?.tipo === 'anular'
              ? 'Anular'
              : 'Guardar'
        }
        destructivo={confirmar?.tipo === 'anular'}
        onConfirmar={async (motivo) => {
          if (!confirmar) return;
          await cambiar.mutateAsync(
            confirmar.tipo === 'marca'
              ? { ruta: '', metodo: 'put', cuerpo: { necesita: confirmar.necesita, motivo } }
              : confirmar.tipo === 'quitar-contratacion'
                ? {
                    ruta: '/contratacion',
                    metodo: 'put',
                    cuerpo: { contratada: false, nota: motivo },
                  }
                : {
                    ruta: `/cotizaciones/${confirmar.cotizacion.id}/${confirmar.tipo}`,
                    metodo: 'post',
                    cuerpo: { motivo },
                  },
          );
        }}
      />
    </section>
  );
}
