import {
  fotosMinimasDelModo,
  FOTOS_POR_MODO,
  LARGO_PLANTILLA_INFORME,
  MAXIMO_CONCLUSIONES_PLANTILLA,
  MAXIMO_FOTOS_MINIMAS,
  MAXIMO_ITEMS_PLANTILLA,
  MODOS_ITEM_INFORME,
  NOMBRE_MODO_ITEM,
  NOMBRE_SECCION_FOTO,
  SECCION_FOTO_POR_DEFECTO,
  SECCIONES_FOTO,
  type FormatoInforme,
  type ModoItemInforme,
  type SeccionFoto,
} from '@citec/shared';
import { useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import {
  ArrowDownIcon,
  ArrowLeftIcon,
  ArrowUpIcon,
  LoaderCircleIcon,
  PencilIcon,
  PlusIcon,
  XIcon,
} from 'lucide-react';
import { useId, useRef, useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { PageHeader } from '@/components/page-header';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { api, mensajeDeError } from '@/lib/api';
import {
  CLAVE_EXPEDIENTES,
  CLAVE_PLANTILLAS_INFORME,
  usePlantillasInforme,
  type PlantillaInforme,
  type PlantillasInforme,
} from '@/lib/expediente-acta';
import { cn } from '@/lib/utils';
import { lineasDeConclusiones } from './borrador';
import { CLASE_SELECT_NATIVO } from './comun';
import { OpcionesDeFormato } from './informe-largo';

interface ItemBorrador {
  /** Identidad en pantalla; los ítems nuevos aún no tienen `id`. */
  clave: number;
  id?: number;
  descripcion: string;
  modo: ModoItemInforme;
  fotosMinimas: number;
  porTanque: boolean;
  obligatorio: boolean;
  seccion: SeccionFoto;
}

const ITEM_NUEVO: Omit<ItemBorrador, 'clave'> = {
  descripcion: '',
  modo: 'FOTO',
  fotosMinimas: 1,
  porTanque: false,
  obligatorio: true,
  seccion: SECCION_FOTO_POR_DEFECTO,
};

/** El largo suma la columna de la sección (REQ-153). */
const COLUMNAS: Record<FormatoInforme, string> = {
  CORTO: '@4xl:grid-cols-[1.75rem_minmax(0,1fr)_10rem_4.5rem_5rem_5.5rem_6.5rem] @4xl:items-center',
  LARGO:
    '@4xl:grid-cols-[1.75rem_minmax(0,1fr)_11rem_10rem_4.5rem_5rem_5.5rem_6.5rem] @4xl:items-center',
};

function resumenDeFotos(plantilla: PlantillaInforme): string {
  const fotos = plantilla.items.filter((i) => i.modo !== 'VIDEO').length;
  const videos = plantilla.items.length - fotos;
  const partes = [
    plantilla.formato === 'LARGO' ? 'Informe largo' : 'Informe corto',
    `${fotos} foto${fotos === 1 ? '' : 's'}`,
  ];
  if (videos > 0) partes.push(`${videos} video${videos === 1 ? '' : 's'}`);
  const conclusiones = plantilla.conclusiones.length;
  partes.push(
    conclusiones === 0
      ? 'sin conclusiones propias'
      : `${conclusiones} conclusi${conclusiones === 1 ? 'ón' : 'ones'}`,
  );
  return partes.join(' · ');
}

function EditorPlantilla({
  plantilla,
  actividades,
  plantillas,
  onCerrar,
}: {
  plantilla: PlantillaInforme | null;
  actividades: PlantillasInforme['actividades'];
  plantillas: PlantillaInforme[];
  onCerrar: () => void;
}) {
  const cliente = useQueryClient();
  const id = useId();
  const siguienteClave = useRef(0);
  const nuevaClave = () => (siguienteClave.current += 1);
  const [nombre, setNombre] = useState(plantilla?.nombre ?? '');
  const [titulo, setTitulo] = useState(plantilla?.titulo ?? '');
  const [formato, setFormato] = useState<FormatoInforme>(plantilla?.formato ?? 'CORTO');
  const [activo, setActivo] = useState(plantilla?.activo ?? true);
  const [conclusiones, setConclusiones] = useState((plantilla?.conclusiones ?? []).join('\n'));
  const [actividadIds, setActividadIds] = useState<number[]>(
    plantilla?.actividades.map((a) => a.id) ?? [],
  );
  const [items, setItems] = useState<ItemBorrador[]>(() =>
    plantilla
      ? plantilla.items.map((item) => ({ ...item, clave: nuevaClave() }))
      : [{ ...ITEM_NUEVO, clave: nuevaClave() }],
  );
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const enfocarNueva = useRef(false);

  const cambiarItem = (clave: number, cambio: Partial<ItemBorrador>) =>
    setItems((lista) => lista.map((i) => (i.clave === clave ? { ...i, ...cambio } : i)));
  const mover = (posicion: number, salto: -1 | 1) =>
    setItems((lista) => {
      const destino = posicion + salto;
      if (destino < 0 || destino >= lista.length) return lista;
      const copia = [...lista];
      [copia[posicion], copia[destino]] = [copia[destino]!, copia[posicion]!];
      return copia;
    });
  const agregar = () => {
    enfocarNueva.current = true;
    setItems((lista) => [
      ...lista,
      // Lo siguiente suele ir en la misma sección que lo anterior.
      {
        ...ITEM_NUEVO,
        seccion: lista.at(-1)?.seccion ?? ITEM_NUEVO.seccion,
        clave: nuevaClave(),
      },
    ]);
  };

  const lineas = lineasDeConclusiones(conclusiones);
  const nombreDe = (plantillaId: number | null) =>
    plantillas.find((p) => p.id === plantillaId)?.nombre ?? null;

  async function guardar(evento: FormEvent) {
    evento.preventDefault();
    if (lineas.length > MAXIMO_CONCLUSIONES_PLANTILLA) {
      setError(`Como máximo ${MAXIMO_CONCLUSIONES_PLANTILLA} conclusiones.`);
      return;
    }
    setEnviando(true);
    setError(null);
    try {
      const cuerpo = {
        nombre: nombre.trim(),
        titulo: titulo.trim(),
        formato,
        conclusiones: lineas,
        activo,
        actividadIds,
        items: items.map((item) => ({
          ...(item.id !== undefined && { id: item.id }),
          descripcion: item.descripcion.trim(),
          modo: item.modo,
          fotosMinimas: fotosMinimasDelModo(item.modo, item.fotosMinimas),
          porTanque: item.porTanque,
          obligatorio: item.obligatorio,
          seccion: item.seccion,
        })),
      };
      if (plantilla) await api.put(`/plantillas-informe/${plantilla.id}`, cuerpo);
      else await api.post('/plantillas-informe', cuerpo);
      await cliente.invalidateQueries({ queryKey: CLAVE_PLANTILLAS_INFORME });
      await cliente.invalidateQueries({ queryKey: CLAVE_EXPEDIENTES });
      toast.success(plantilla ? 'Plantilla actualizada' : 'Plantilla creada');
      onCerrar();
    } catch (e) {
      setError(mensajeDeError(e));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <form onSubmit={guardar} className="grid gap-6">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="grid gap-1.5">
          <Label htmlFor={`${id}-nombre`}>Nombre de la plantilla</Label>
          <Input
            id={`${id}-nombre`}
            value={nombre}
            required
            minLength={3}
            maxLength={LARGO_PLANTILLA_INFORME.nombre}
            autoComplete="off"
            disabled={enviando}
            onChange={(e) => setNombre(e.target.value)}
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor={`${id}-titulo`}>Título del informe</Label>
          <Input
            id={`${id}-titulo`}
            value={titulo}
            required
            minLength={3}
            maxLength={LARGO_PLANTILLA_INFORME.titulo}
            autoComplete="off"
            placeholder="INFORME DE …"
            disabled={enviando}
            onChange={(e) => setTitulo(e.target.value)}
          />
        </div>
      </div>

      <OpcionesDeFormato valor={formato} disabled={enviando} onCambio={setFormato} />

      <fieldset className="grid gap-2">
        <legend className="mb-1 text-sm font-medium">Actividades que usan esta plantilla</legend>
        <div className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
          {actividades.map((actividad) => {
            const marcada = actividadIds.includes(actividad.id);
            const otra =
              actividad.plantillaInformeId !== null &&
              actividad.plantillaInformeId !== plantilla?.id
                ? nombreDe(actividad.plantillaInformeId)
                : null;
            return (
              <label key={actividad.id} className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  className="mt-0.5 size-4 accent-primary"
                  checked={marcada}
                  disabled={enviando}
                  onChange={(e) =>
                    setActividadIds((ids) =>
                      e.target.checked
                        ? [...ids, actividad.id]
                        : ids.filter((x) => x !== actividad.id),
                    )
                  }
                />
                <span>
                  {actividad.nombre}
                  {otra ? (
                    <span className="block text-xs text-muted-foreground">
                      {marcada ? `Dejará de usar «${otra}»` : `Hoy usa «${otra}»`}
                    </span>
                  ) : null}
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>

      <section aria-labelledby={`${id}-fotos`} className="@container grid gap-2">
        <div>
          <h3 id={`${id}-fotos`} className="text-sm font-medium">
            Fotos del informe
          </h3>
          <p className="text-sm text-muted-foreground">
            En el orden en que salen. «Por tanque» repite la foto por cada tanque del servicio; lo
            que no es obligatorio se toma solo si aplica.
          </p>
        </div>
        <div
          aria-hidden="true"
          className={cn(
            'hidden gap-2 px-2 text-xs font-medium text-muted-foreground @4xl:grid',
            COLUMNAS[formato],
          )}
        >
          <span>N.°</span>
          <span>Qué se fotografía</span>
          {formato === 'LARGO' ? <span>Sección</span> : null}
          <span>Tipo</span>
          <span>Mínimo</span>
          <span>Por tanque</span>
          <span>Obligatoria</span>
          <span />
        </div>
        <ol className="grid gap-2">
          {items.map((item, posicion) => {
            const numero = posicion + 1;
            const esUltima = posicion === items.length - 1;
            return (
              <li
                key={item.clave}
                className={cn(
                  'grid gap-2 rounded-md border bg-card p-2 @max-4xl:grid-cols-2',
                  COLUMNAS[formato],
                )}
              >
                <span className="text-sm text-muted-foreground tabular-nums @max-4xl:col-span-2">
                  <span className="@4xl:hidden">Foto </span>
                  {numero}
                </span>
                <Input
                  ref={(nodo) => {
                    if (esUltima && nodo && enfocarNueva.current) {
                      enfocarNueva.current = false;
                      nodo.focus();
                    }
                  }}
                  aria-label={`Qué se fotografía en la foto ${numero}`}
                  className="@max-4xl:col-span-2"
                  value={item.descripcion}
                  required
                  minLength={3}
                  maxLength={LARGO_PLANTILLA_INFORME.item}
                  autoComplete="off"
                  disabled={enviando}
                  onChange={(e) => cambiarItem(item.clave, { descripcion: e.target.value })}
                />
                {formato === 'LARGO' ? (
                  <select
                    aria-label={`Sección de la foto ${numero}`}
                    className={cn(CLASE_SELECT_NATIVO, '@max-4xl:col-span-2')}
                    value={item.seccion}
                    disabled={enviando}
                    onChange={(e) =>
                      cambiarItem(item.clave, { seccion: e.target.value as SeccionFoto })
                    }
                  >
                    {SECCIONES_FOTO.map((seccion) => (
                      <option key={seccion} value={seccion}>
                        {NOMBRE_SECCION_FOTO[seccion]}
                      </option>
                    ))}
                  </select>
                ) : null}
                <select
                  aria-label={`Tipo de la foto ${numero}`}
                  className={CLASE_SELECT_NATIVO}
                  value={item.modo}
                  disabled={enviando}
                  onChange={(e) => {
                    const modo = e.target.value as ModoItemInforme;
                    cambiarItem(item.clave, { modo, fotosMinimas: FOTOS_POR_MODO[modo] });
                  }}
                >
                  {MODOS_ITEM_INFORME.map((modo) => (
                    <option key={modo} value={modo}>
                      {NOMBRE_MODO_ITEM[modo]}
                    </option>
                  ))}
                </select>
                <Input
                  aria-label={`Mínimo de fotos de la foto ${numero}`}
                  type="number"
                  inputMode="numeric"
                  className="tabular-nums"
                  min={FOTOS_POR_MODO[item.modo]}
                  max={item.modo === 'VIDEO' ? 0 : MAXIMO_FOTOS_MINIMAS}
                  value={item.fotosMinimas}
                  disabled={enviando || item.modo === 'VIDEO'}
                  onChange={(e) =>
                    cambiarItem(item.clave, { fotosMinimas: e.target.valueAsNumber || 0 })
                  }
                />
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="size-4 accent-primary"
                    checked={item.porTanque}
                    disabled={enviando}
                    aria-label={`La foto ${numero} se repite por tanque`}
                    onChange={(e) => cambiarItem(item.clave, { porTanque: e.target.checked })}
                  />
                  <span className="@4xl:hidden">Por tanque</span>
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="size-4 accent-primary"
                    checked={item.obligatorio}
                    disabled={enviando}
                    aria-label={`La foto ${numero} es obligatoria`}
                    onChange={(e) => cambiarItem(item.clave, { obligatorio: e.target.checked })}
                  />
                  <span className="@4xl:hidden">Obligatoria</span>
                </label>
                <div className="flex justify-end @max-4xl:col-span-2">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Subir la foto ${numero}`}
                    disabled={enviando || posicion === 0}
                    onClick={() => mover(posicion, -1)}
                  >
                    <ArrowUpIcon aria-hidden="true" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Bajar la foto ${numero}`}
                    disabled={enviando || esUltima}
                    onClick={() => mover(posicion, 1)}
                  >
                    <ArrowDownIcon aria-hidden="true" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Quitar la foto ${numero}`}
                    disabled={enviando || items.length === 1}
                    onClick={() => setItems((lista) => lista.filter((i) => i.clave !== item.clave))}
                  >
                    <XIcon aria-hidden="true" />
                  </Button>
                </div>
              </li>
            );
          })}
        </ol>
        <div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={enviando || items.length >= MAXIMO_ITEMS_PLANTILLA}
            onClick={agregar}
          >
            <PlusIcon aria-hidden="true" />
            Agregar foto
          </Button>
        </div>
      </section>

      <div className="grid gap-1.5">
        <Label htmlFor={`${id}-conclusiones`}>Conclusiones del informe (una por línea)</Label>
        <Textarea
          id={`${id}-conclusiones`}
          value={conclusiones}
          rows={Math.min(Math.max(lineas.length + 2, 4), 12)}
          className="text-sm"
          disabled={enviando}
          aria-describedby={`${id}-conclusiones-ayuda`}
          onChange={(e) => setConclusiones(e.target.value)}
        />
        <p id={`${id}-conclusiones-ayuda`} className="text-xs text-muted-foreground">
          Son las que trae «Proponer conclusiones» en el acta. Si la dejas vacía, el acta junta la
          frase de cada actividad valorizada. En Rotación, {'{retirado}'} y {'{nuevo}'} se cambian
          por la serie de cada tanque.
        </p>
      </div>

      {plantilla ? (
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-4 accent-primary"
            checked={activo}
            disabled={enviando}
            onChange={(e) => setActivo(e.target.checked)}
          />
          Activa (se ofrece en las actas de sus actividades)
        </label>
      ) : null}

      {error ? (
        <p role="alert" className="text-sm text-error">
          {error}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" disabled={enviando}>
          {enviando ? <LoaderCircleIcon className="animate-spin" aria-hidden="true" /> : null}
          Guardar plantilla
        </Button>
        <Button type="button" variant="outline" disabled={enviando} onClick={onCerrar}>
          Cancelar
        </Button>
        {plantilla ? (
          <p className="text-xs text-muted-foreground">
            Las actas que ya aplicaron la plantilla no cambian; lo nuevo se les ofrece con «Agregar
            lo nuevo».
          </p>
        ) : null}
      </div>
    </form>
  );
}

export function PaginaPlantillasInforme() {
  const consulta = usePlantillasInforme();
  const [edicion, setEdicion] = useState<{ plantilla: PlantillaInforme | null } | null>(null);
  const plantillas = consulta.data?.plantillas ?? [];
  const sinPlantilla = (consulta.data?.actividades ?? []).filter(
    (a) => a.plantillaInformeId === null,
  );

  return (
    <>
      <Link
        to="/acta-liquidacion"
        className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeftIcon className="size-4" aria-hidden="true" />
        Acta de liquidación
      </Link>
      <PageHeader
        titulo={
          edicion
            ? edicion.plantilla
              ? `Editar «${edicion.plantilla.nombre}»`
              : 'Nueva plantilla de informe'
            : 'Plantillas de informe'
        }
        descripcion={
          edicion
            ? undefined
            : 'Cada actividad tiene su informe: el título, las fotos que se deben tomar y las conclusiones. En el acta, la plantilla crea los casilleros de foto y avisa cuáles faltan.'
        }
        acciones={
          edicion ? undefined : (
            <Button variant="principal" onClick={() => setEdicion({ plantilla: null })}>
              <PlusIcon aria-hidden="true" />
              Nueva plantilla
            </Button>
          )
        }
      />

      {consulta.isError ? (
        <div role="alert" className="rounded-md bg-error-fondo px-4 py-3 text-sm text-error">
          {mensajeDeError(consulta.error)}
        </div>
      ) : consulta.isLoading ? (
        <div className="grid gap-3">
          <Skeleton className="h-20 w-full" />
          <Skeleton className="h-20 w-full" />
        </div>
      ) : edicion ? (
        <EditorPlantilla
          key={edicion.plantilla?.id ?? 'nueva'}
          plantilla={edicion.plantilla}
          actividades={consulta.data?.actividades ?? []}
          plantillas={plantillas}
          onCerrar={() => setEdicion(null)}
        />
      ) : (
        <div className="grid gap-4">
          {plantillas.length === 0 ? (
            <div className="rounded-md border bg-card border-dashed px-4 py-10 text-center">
              <p className="font-medium">Todavía no hay plantillas</p>
              <p className="mt-1 text-sm text-muted-foreground">
                Crea una por tipo de informe y asígnale sus actividades.
              </p>
            </div>
          ) : (
            <ul className="grid gap-3">
              {plantillas.map((plantilla) => (
                <li
                  key={plantilla.id}
                  className="flex flex-wrap items-start justify-between gap-3 rounded-md border bg-card p-4"
                >
                  <div className="min-w-0">
                    <p className="font-medium">
                      {plantilla.nombre}
                      {plantilla.activo ? null : (
                        <span className="ml-2 rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
                          Inactiva
                        </span>
                      )}
                    </p>
                    <p className="text-sm text-muted-foreground">{plantilla.titulo}</p>
                    <p className="mt-2 text-sm">
                      {plantilla.actividades.length > 0
                        ? plantilla.actividades.map((a) => a.nombre).join(' · ')
                        : 'Sin actividades asignadas'}
                    </p>
                    <p className="text-sm text-muted-foreground">{resumenDeFotos(plantilla)}</p>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    aria-label={`Editar la plantilla ${plantilla.nombre}`}
                    onClick={() => setEdicion({ plantilla })}
                  >
                    <PencilIcon aria-hidden="true" />
                    Editar
                  </Button>
                </li>
              ))}
            </ul>
          )}
          {sinPlantilla.length > 0 ? (
            <p className="text-sm text-muted-foreground">
              Sin plantilla: {sinPlantilla.map((a) => a.nombre).join(' · ')}. Sus actas siguen con
              grupos de fotos libres.
            </p>
          ) : null}
        </div>
      )}
    </>
  );
}
