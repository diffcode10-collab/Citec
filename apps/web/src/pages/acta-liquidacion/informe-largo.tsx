import {
  elementosDeParte,
  FORMATOS_INFORME,
  LARGO_OBSERVACION_EQUIPO,
  MAXIMO_ELEMENTOS_POR_TIPO,
  MOTIVOS_SIN_FOTO,
  NOMBRE_FORMATO_INFORME,
  NOMBRE_MOTIVO_SIN_FOTO,
  NOMBRE_SECCION_FOTO,
  observacionDeEquipo,
  SECCIONES_FOTO,
  SIN_OBSERVACIONES,
  ZONAS_OBSERVACION,
  type ClaveElemento,
  type Elemento,
  type FormatoInforme,
  type SeccionFoto,
  type TipoElemento,
} from '@citec/shared';
import { LoaderCircleIcon, PlusIcon, XIcon } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { api, mensajeDeError } from '@/lib/api';
import type { Expediente, GrupoDeFotosApi } from '@/lib/expediente-acta';
import { cn } from '@/lib/utils';
import { elementosCambiados, lineasDeConclusiones, type Borrador } from './borrador';
import { CLASE_FALTA, CLASE_SELECT_NATIVO } from './comun';
import type { AlCambiarExpediente, Cambiar } from './secciones';

/** Lo propio del informe largo de 13 secciones (REQ-153): el corto no usa nada de este archivo. */

interface PropsDeSeccion {
  expediente: Expediente;
  borrador: Borrador;
  cambiar: Cambiar;
}

// ───────────── Formato ─────────────

export function OpcionesDeFormato({
  valor,
  disabled,
  onCambio,
}: {
  valor: FormatoInforme;
  disabled?: boolean;
  onCambio: (formato: FormatoInforme) => void;
}) {
  const nombre = useId();
  return (
    <fieldset>
      <legend className="mb-1.5 text-sm font-medium">Formato del informe</legend>
      <div className="flex flex-wrap gap-x-5 gap-y-2">
        {FORMATOS_INFORME.map((formato) => (
          <label key={formato} className="flex items-center gap-2 text-sm">
            <input
              type="radio"
              name={nombre}
              className="size-4 accent-primary"
              checked={valor === formato}
              disabled={disabled}
              onChange={() => onCambio(formato)}
            />
            {NOMBRE_FORMATO_INFORME[formato]}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function FormatoDelInforme({ expediente, borrador, cambiar }: PropsDeSeccion) {
  const { formatoAutomatico, plantilla } = expediente;
  const formato = borrador.formatoInforme ?? formatoAutomatico;
  return (
    <div className="grid gap-1.5">
      <OpcionesDeFormato
        valor={formato}
        onCambio={(elegido) =>
          cambiar((b) => ({
            ...b,
            formatoInforme: elegido === formatoAutomatico ? null : elegido,
          }))
        }
      />
      <p className="text-xs text-muted-foreground">
        {formato !== formatoAutomatico
          ? 'Cambiado solo en esta acta: las demás siguen con el de su plantilla.'
          : plantilla
            ? `Es el de la plantilla «${plantilla.nombre}».`
            : 'La actividad no tiene plantilla: usa el corto, salvo que elijas el largo.'}
      </p>
    </div>
  );
}

// ───────────── 5 y 6. Accesorios en redes y equipos ─────────────

function TablaDeElementos({
  tipo,
  filas,
  onCambio,
}: {
  tipo: TipoElemento;
  filas: Elemento[];
  onCambio: (filas: Elemento[]) => void;
}) {
  const enfocarNueva = useRef(false);
  const cambiarDato = (fila: number, dato: string, valor: string) =>
    onCambio(filas.map((f, i) => (i === fila ? { ...f, [dato]: valor } : f)));
  return (
    <li className="grid min-w-0 gap-2 px-3 py-2">
      <div className="flex items-center justify-between gap-3">
        <p className="min-w-0 text-sm">
          <span className="font-medium">{tipo.nombre}</span>
          {filas.length === 0 ? (
            <span className="text-muted-foreground"> · sin registrar</span>
          ) : null}
        </p>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-label={`Agregar ${tipo.nombre.toLowerCase()}`}
          disabled={filas.length >= MAXIMO_ELEMENTOS_POR_TIPO}
          onClick={() => {
            enfocarNueva.current = true;
            onCambio([...filas, {}]);
          }}
        >
          <PlusIcon aria-hidden="true" />
          Agregar
        </Button>
      </div>
      {filas.length > 0 ? (
        <div
          role="region"
          aria-label={tipo.nombre}
          tabIndex={0}
          className="overflow-x-auto rounded-md border outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          <table
            className="w-full text-xs"
            // Cada columna conserva un ancho legible: si no caben, la tabla se desplaza.
            style={{ minWidth: `${tipo.datos.length * 6 + 4}rem` }}
          >
            <thead className="bg-primary-50">
              <tr>
                <th
                  scope="col"
                  className="w-10 px-2 py-1.5 text-left font-semibold whitespace-nowrap"
                >
                  N.°
                </th>
                {tipo.datos.map((dato) => (
                  <th key={dato.clave} scope="col" className="px-1 py-1.5 text-left font-semibold">
                    {dato.nombre}
                  </th>
                ))}
                <th scope="col" className="w-10">
                  <span className="sr-only">Quitar</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {filas.map((fila, i) => (
                <tr key={i} className="border-t">
                  <th scope="row" className="cifras px-2 py-1 text-left font-medium">
                    {i + 1}
                  </th>
                  {tipo.datos.map((dato, columna) => (
                    <td key={dato.clave} className="p-1">
                      <Input
                        ref={(nodo) => {
                          if (
                            nodo &&
                            columna === 0 &&
                            i === filas.length - 1 &&
                            enfocarNueva.current
                          ) {
                            enfocarNueva.current = false;
                            nodo.focus();
                          }
                        }}
                        value={fila[dato.clave] ?? ''}
                        maxLength={dato.maximo}
                        autoComplete="off"
                        placeholder={dato.ayuda}
                        aria-label={`${dato.nombre} de ${tipo.nombre.toLowerCase()} ${i + 1}`}
                        className="h-8 px-2 text-xs"
                        onChange={(e) => cambiarDato(i, dato.clave, e.target.value)}
                      />
                    </td>
                  ))}
                  <td className="p-1 text-center">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Quitar ${tipo.nombre.toLowerCase()} ${i + 1}`}
                      onClick={() => onCambio(filas.filter((_, n) => n !== i))}
                    >
                      <XIcon aria-hidden="true" />
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </li>
  );
}

export function ElementosDeLaInstalacion({
  expediente,
  borrador,
  cambiar,
  alCambiar,
}: PropsDeSeccion & { alCambiar: AlCambiarExpediente }) {
  const [guardando, setGuardando] = useState(false);
  const cambiados = elementosCambiados(expediente, borrador);
  const hayPorLlevar = Object.keys(cambiados).length > 0;
  const deRed = elementosDeParte('RED');
  const sinRed = deRed.every((t) => borrador.elementos[t.clave as ClaveElemento].length === 0);

  async function actualizarInstalacion() {
    setGuardando(true);
    try {
      alCambiar(
        await api.put<Expediente>(`/expedientes-acta/${expediente.servicioId}/elementos`, {
          elementos: cambiados,
        }),
      );
      toast.success('Accesorios y equipos guardados en la instalación');
    } catch (e) {
      toast.error(mensajeDeError(e));
    } finally {
      setGuardando(false);
    }
  }

  const lista = (titulo: string, tipos: readonly TipoElemento[], falta = false) => (
    <div className="grid min-w-0 gap-1.5">
      <h3 className="text-sm font-medium">{titulo}</h3>
      <ul className={cn('min-w-0 divide-y rounded-md border', falta && CLASE_FALTA)}>
        {tipos.map((tipo) => {
          const clave = tipo.clave as ClaveElemento;
          return (
            <TablaDeElementos
              key={clave}
              tipo={tipo}
              filas={borrador.elementos[clave]}
              onCambio={(filas) =>
                cambiar((b) => ({ ...b, elementos: { ...b.elementos, [clave]: filas } }))
              }
            />
          );
        })}
      </ul>
    </div>
  );

  return (
    <div className="grid gap-4">
      <p className="text-sm text-muted-foreground">
        Agrega uno por cada accesorio o equipo que tenga la instalación. Lo que no registres sale
        con un guion.
      </p>
      {lista('5. Accesorios en redes', deRed, sinRed)}
      {lista('6. Equipos de la instalación', elementosDeParte('EQUIPO'))}
      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={guardando || !hayPorLlevar}
          onClick={() => void actualizarInstalacion()}
        >
          {guardando ? <LoaderCircleIcon className="animate-spin" aria-hidden="true" /> : null}
          Actualizar en la instalación
        </Button>
        <p className="min-w-0 flex-1 text-xs text-muted-foreground">
          {hayPorLlevar
            ? 'Guarda los accesorios y equipos en el maestro: las próximas actas de esta instalación los traerán.'
            : 'La instalación ya tiene estos accesorios y equipos.'}
        </p>
      </div>
    </div>
  );
}

// ───────────── 12 y 13. Recomendaciones y observaciones ─────────────

/** Lo que se imprimirá si el campo queda vacío: en cursiva, para que no parezca escrito. */
const CLASE_VACIO = 'placeholder:italic';

function TextoPorLineas({
  etiqueta,
  valor,
  filas,
  onCambio,
}: {
  etiqueta: string;
  valor: string;
  filas: number;
  onCambio: (valor: string) => void;
}) {
  const id = useId();
  const lineas = lineasDeConclusiones(valor).length;
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{etiqueta}</Label>
      <Textarea
        id={id}
        value={valor}
        rows={Math.min(Math.max(lineas + 1, filas), 12)}
        className={cn('min-h-0 text-sm', CLASE_VACIO)}
        placeholder={SIN_OBSERVACIONES}
        onChange={(e) => onCambio(e.target.value)}
      />
    </div>
  );
}

export function Recomendaciones({ borrador, cambiar }: Omit<PropsDeSeccion, 'expediente'>) {
  return (
    <div className="grid gap-1.5">
      <TextoPorLineas
        etiqueta="Una recomendación por línea"
        valor={borrador.recomendaciones}
        filas={3}
        onCambio={(recomendaciones) => cambiar((b) => ({ ...b, recomendaciones }))}
      />
      <p className="text-xs text-muted-foreground">
        Si la dejas vacía, el informe dice «{SIN_OBSERVACIONES}».
      </p>
    </div>
  );
}

export function ObservacionesGenerales({ borrador, cambiar }: Omit<PropsDeSeccion, 'expediente'>) {
  const id = useId();
  return (
    <div className="grid gap-4">
      <p className="text-sm text-muted-foreground">
        Una observación por línea. Lo que dejes vacío sale como se ve en cursiva.
      </p>
      <div className="grid items-end gap-3 sm:grid-cols-2">
        {ZONAS_OBSERVACION.map(({ clave, nombre }, i) => (
          <TextoPorLineas
            key={clave}
            etiqueta={`13.${i + 1}. ${nombre}`}
            valor={borrador.observaciones[clave]}
            filas={2}
            onCambio={(texto) =>
              cambiar((b) => ({ ...b, observaciones: { ...b.observaciones, [clave]: texto } }))
            }
          />
        ))}
      </div>
      <fieldset className="grid gap-2">
        <legend className="mb-1 text-sm font-medium">
          13.{ZONAS_OBSERVACION.length + 1}. Observaciones en equipos varios
        </legend>
        {elementosDeParte('EQUIPO').map((tipo) => {
          const clave = tipo.clave as ClaveElemento;
          return (
            <div
              key={clave}
              className="grid items-center gap-x-3 gap-y-1 sm:grid-cols-[10rem_minmax(0,1fr)]"
            >
              <Label htmlFor={`${id}-${clave}`} className="font-normal">
                {tipo.nombre}
              </Label>
              <Input
                id={`${id}-${clave}`}
                value={borrador.observacionesEquipos[clave] ?? ''}
                maxLength={LARGO_OBSERVACION_EQUIPO}
                autoComplete="off"
                className={CLASE_VACIO}
                placeholder={observacionDeEquipo(undefined, borrador.elementos[clave].length > 0)}
                onChange={(e) =>
                  cambiar((b) => ({
                    ...b,
                    observacionesEquipos: { ...b.observacionesEquipos, [clave]: e.target.value },
                  }))
                }
              />
            </div>
          );
        })}
      </fieldset>
    </div>
  );
}

// ───────────── 7 a 10. Fotos por sección ─────────────

/** «Tanque 1 · serie», para elegir a cuál corresponde un trabajo. */
function nombresDeTanques(expediente: Expediente): { id: number; nombre: string }[] {
  return expediente.tanques
    .filter((t) => t.id > 0)
    .map((t, i) => ({
      id: t.id,
      nombre: [
        t.rol === null ? `Tanque ${i + 1}` : t.rol === 'NUEVO' ? 'Tanque nuevo' : 'Tanque retirado',
        t.valores.serie,
      ]
        .filter(Boolean)
        .join(' · '),
    }));
}

/** Sección, tanque y motivo de un grupo de fotos: dónde y cómo sale en el informe largo. */
export function UbicacionDelGrupo({
  expediente,
  grupo,
  numero,
  alCambiar,
}: {
  expediente: Expediente;
  grupo: GrupoDeFotosApi;
  numero: number;
  alCambiar: AlCambiarExpediente;
}) {
  const id = useId();
  const [guardando, setGuardando] = useState(false);
  const tanques = nombresDeTanques(expediente);
  const pideTanque = grupo.modo === 'LIBRE' && grupo.seccion !== 'ESTABLECIMIENTO';
  const pideMotivo =
    grupo.modo !== 'VIDEO' &&
    grupo.fotos.length === 0 &&
    (grupo.seccion === 'ELEMENTOS' || grupo.sinFoto !== null);

  async function guardar(cambio: object) {
    setGuardando(true);
    try {
      alCambiar(
        await api.put<Expediente>(`/expedientes-acta/grupos/${grupo.id}`, {
          descripcion: grupo.descripcion,
          ...cambio,
        }),
      );
    } catch (e) {
      toast.error(mensajeDeError(e));
    } finally {
      setGuardando(false);
    }
  }

  return (
    <div className="flex flex-wrap gap-3">
      <div className="grid gap-1">
        <Label htmlFor={`${id}-seccion`} className="text-xs">
          Sección
        </Label>
        <select
          id={`${id}-seccion`}
          aria-label={`Sección del grupo ${numero}`}
          className={cn(CLASE_SELECT_NATIVO, 'h-8')}
          value={grupo.seccion}
          disabled={guardando}
          onChange={(e) => void guardar({ seccion: e.target.value })}
        >
          {SECCIONES_FOTO.map((seccion) => (
            <option key={seccion} value={seccion}>
              {NOMBRE_SECCION_FOTO[seccion]}
            </option>
          ))}
        </select>
      </div>
      {pideTanque && tanques.length > 0 ? (
        <div className="grid gap-1">
          <Label htmlFor={`${id}-tanque`} className="text-xs">
            Tanque
          </Label>
          <select
            id={`${id}-tanque`}
            aria-label={`Tanque del grupo ${numero}`}
            className={cn(CLASE_SELECT_NATIVO, 'h-8')}
            value={grupo.tanqueId ?? ''}
            disabled={guardando}
            onChange={(e) => void guardar({ tanqueId: Number(e.target.value) || null })}
          >
            <option value="">Toda la instalación</option>
            {tanques.map((t) => (
              <option key={t.id} value={t.id}>
                {t.nombre}
              </option>
            ))}
          </select>
        </div>
      ) : null}
      {pideMotivo ? (
        <div className="grid gap-1">
          <Label htmlFor={`${id}-motivo`} className="text-xs">
            Si no lleva foto
          </Label>
          <select
            id={`${id}-motivo`}
            aria-label={`Por qué el grupo ${numero} no lleva foto`}
            className={cn(CLASE_SELECT_NATIVO, 'h-8')}
            value={grupo.sinFoto ?? ''}
            disabled={guardando}
            onChange={(e) => void guardar({ sinFoto: e.target.value || null })}
          >
            <option value="">Falta tomarla</option>
            {MOTIVOS_SIN_FOTO.map((motivo) => (
              <option key={motivo} value={motivo}>
                {NOMBRE_MOTIVO_SIN_FOTO[motivo]}
              </option>
            ))}
          </select>
        </div>
      ) : null}
    </div>
  );
}

/** Los elementos opcionales que siguen sin foto: lo normal es que la instalación no los tenga. */
export function ElementosSinFoto({
  expediente,
  alCambiar,
}: {
  expediente: Expediente;
  alCambiar: AlCambiarExpediente;
}) {
  const [confirmar, setConfirmar] = useState(false);
  const sinFoto = expediente.grupos.filter(
    (g) =>
      g.seccion === 'ELEMENTOS' &&
      (g.modo === 'FOTO' || g.modo === 'ANTES_DESPUES') &&
      !g.obligatorio &&
      g.sinFoto === null &&
      g.fotos.length === 0,
  );
  if (sinFoto.length === 0) return null;
  const cuantos =
    sinFoto.length === 1
      ? '1 elemento opcional sigue sin foto'
      : `${sinFoto.length} elementos opcionales siguen sin foto`;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border bg-muted/40 px-3 py-2.5">
      <p className="min-w-0 flex-1 text-sm">
        <span className="font-medium">{cuantos}</span>
        <span className="block text-muted-foreground">
          Si la instalación no los tiene, el informe debe decirlo.
        </span>
      </p>
      <Button type="button" variant="outline" size="sm" onClick={() => setConfirmar(true)}>
        Marcar que no cuenta con ellos
      </Button>
      <ConfirmDialog
        abierto={confirmar}
        onAbiertoChange={setConfirmar}
        titulo={
          sinFoto.length === 1
            ? '¿La instalación no cuenta con este elemento?'
            : `¿La instalación no cuenta con estos ${sinFoto.length} elementos?`
        }
        descripcion={
          <>
            Saldrán como «{NOMBRE_MOTIVO_SIN_FOTO.NO_CUENTA}»:{' '}
            {sinFoto.map((g) => g.descripcion).join(', ')}. Si después subes la foto de alguno,
            vuelve a contar.
          </>
        }
        textoConfirmar="Marcar que no cuenta"
        onConfirmar={async () => {
          try {
            alCambiar(
              await api.post<Expediente>(
                `/expedientes-acta/${expediente.servicioId}/grupos/no-cuenta`,
              ),
            );
          } catch (e) {
            toast.error(mensajeDeError(e));
            throw e;
          }
        }}
      />
    </div>
  );
}

/** Grupos en el orden del informe: por sección en el largo y todos seguidos en el corto. */
export function porSecciones<T extends { grupo: GrupoDeFotosApi }>(
  formato: FormatoInforme,
  grupos: T[],
): { seccion: SeccionFoto | null; grupos: T[] }[] {
  if (formato === 'CORTO') return [{ seccion: null, grupos }];
  return SECCIONES_FOTO.map((seccion) => ({
    seccion,
    grupos: grupos.filter(({ grupo }) => grupo.seccion === seccion),
  })).filter((s) => s.grupos.length > 0);
}
