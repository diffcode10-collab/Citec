import {
  ACCESORIOS_TANQUE,
  DATOS_ACCESORIO,
  DISTANCIA_MAXIMA_FOTO_M,
  GRUPOS_COTIZACION,
  MARCA_NOTA_COTIZACION,
  MAXIMO_DESCRIPCION_FOTO,
  NOMBRE_MODO_ITEM,
  NOMBRE_MOTIVO_SIN_FOTO,
  NOMBRE_SECCION_FOTO,
  NOMBRE_TIPO_ANEXO,
  TIPOS_ANEXO,
  TIPOS_INSTALACION_ACTA,
  TIPOS_INSTALACION_INFORME,
  TITULO_GRUPO_COTIZACION,
  type FormatoInforme,
  type GrupoCotizacion,
  type ParteExpediente,
  type TipoAnexo,
  vaTrasLaCotizacion,
} from '@citec/shared';
import { Link } from '@tanstack/react-router';
import {
  CheckIcon,
  ImagePlusIcon,
  ListChecksIcon,
  LoaderCircleIcon,
  PlusIcon,
  RotateCcwIcon,
  SparklesIcon,
  TriangleAlertIcon,
  UploadIcon,
  XIcon,
} from 'lucide-react';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/confirm-dialog';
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
import { Textarea } from '@/components/ui/textarea';
import { api, mensajeDeError } from '@/lib/api';
import { obtenerArchivo } from '@/lib/archivos';
import {
  DATOS_TANQUE,
  reducirFoto,
  subirConCampos,
  TANQUE_POR_ESCRIBIR,
  type CampoExpedienteApi,
  type ConclusionPropuesta,
  type Expediente,
  type Firmante,
} from '@/lib/expediente-acta';
import { formatearFechaHora } from '@/lib/formato';
import { cn } from '@/lib/utils';
import { conAccesorio, lineasDeConclusiones, tanquesEnPantalla, type Borrador } from './borrador';
import { CLASE_FALTA } from './comun';
import { ElementosSinFoto, porSecciones, UbicacionDelGrupo } from './informe-largo';

export type Cambiar = (cambio: (anterior: Borrador) => Borrador) => void;
/** `enLote`: viene otro cambio enseguida, todavía no se regenera la vista previa (REQ-149). */
export type AlCambiarExpediente = (expediente: Expediente, opciones?: { enLote?: boolean }) => void;

const NINGUNO = '__ninguno__';

const OPCIONES_CAMPO: Record<string, readonly string[]> = {
  tipoInstalacion: TIPOS_INSTALACION_ACTA,
  tipoInstalacionInforme: TIPOS_INSTALACION_INFORME.flatMap((g) => g.opciones),
};

/** Campos que se escriben en varias líneas. */
const CAMPOS_LARGOS: readonly string[] = ['notaCotizacion'];

export function Seccion({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <section className="grid min-w-0 gap-3 sombra-tarjeta rounded-lg border bg-card p-4 text-card-foreground md:p-5 *:min-w-0">
      <h2 className="text-base font-semibold">{titulo}</h2>
      {children}
    </section>
  );
}

function CampoTexto({
  campo,
  valor,
  onCambio,
}: {
  campo: CampoExpedienteApi;
  valor: string;
  onCambio: (valor: string) => void;
}) {
  const id = useId();
  const falta = !campo.opcional && !valor.trim();
  const corregido = valor.trim() !== campo.automatico;
  const opciones = OPCIONES_CAMPO[campo.clave];
  return (
    <div className={cn('grid content-start gap-1.5', campo.maximo > 160 && 'sm:col-span-2')}>
      <Label htmlFor={id}>
        {campo.etiqueta}
        {campo.opcional ? (
          <span className="font-normal text-muted-foreground"> (opcional)</span>
        ) : null}
      </Label>
      {opciones ? (
        <Select
          value={opciones.includes(valor) ? valor : NINGUNO}
          onValueChange={(elegido) => onCambio(elegido === NINGUNO ? '' : elegido)}
        >
          <SelectTrigger id={id} className={cn('w-full', falta && CLASE_FALTA)}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NINGUNO}>Sin elegir</SelectItem>
            {opciones.map((opcion) => (
              <SelectItem key={opcion} value={opcion}>
                {opcion}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : CAMPOS_LARGOS.includes(campo.clave) ? (
        <Textarea
          id={id}
          value={valor}
          rows={2}
          maxLength={campo.maximo}
          className={cn('text-sm', falta && CLASE_FALTA)}
          onChange={(e) => onCambio(e.target.value)}
        />
      ) : (
        <Input
          id={id}
          value={valor}
          maxLength={campo.maximo}
          placeholder={campo.ayuda ?? undefined}
          autoComplete="off"
          aria-describedby={falta ? `${id}-falta` : undefined}
          className={cn(falta && CLASE_FALTA)}
          onChange={(e) => onCambio(e.target.value)}
        />
      )}
      {falta ? (
        <p id={`${id}-falta`} className="text-xs text-advertencia">
          Falta llenar
        </p>
      ) : corregido && campo.automatico ? (
        <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
          <span className="min-w-0 break-words">Dato del sistema: {campo.automatico}</span>
          <button
            type="button"
            className="inline-flex items-center gap-1 font-medium text-primary underline-offset-2 hover:underline"
            onClick={() => onCambio(campo.automatico)}
          >
            <RotateCcwIcon className="size-3" aria-hidden="true" />
            Restablecer
          </button>
        </p>
      ) : null}
    </div>
  );
}

export function CamposDeParte({
  expediente,
  borrador,
  cambiar,
  parte,
  claves,
}: {
  expediente: Expediente;
  borrador: Borrador;
  cambiar: Cambiar;
  parte: ParteExpediente;
  /** Si se indica, solo estos campos y en este orden. */
  claves?: readonly string[];
}) {
  const campos = claves
    ? claves.flatMap((clave) => expediente.campos.filter((c) => c.clave === clave))
    : expediente.campos.filter((c) => c.parte === parte);
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {campos.map((campo) => (
        <CampoTexto
          key={campo.clave}
          campo={campo}
          valor={borrador.campos[campo.clave] ?? ''}
          onCambio={(valor) =>
            cambiar((b) => ({ ...b, campos: { ...b.campos, [campo.clave]: valor } }))
          }
        />
      ))}
    </div>
  );
}

export function DocumentosDeSustento({
  expediente,
  borrador,
  cambiar,
}: {
  expediente: Expediente;
  borrador: Borrador;
  cambiar: Cambiar;
}) {
  return (
    <fieldset className="grid gap-x-6 gap-y-1.5 sm:grid-cols-2">
      <legend className="sr-only">Documentos de sustento adjuntos</legend>
      {expediente.documentos.map((documento) => {
        const clave = String(documento.numero);
        const marcado = borrador.documentos[clave] ?? documento.automatico;
        return (
          <label key={clave} className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="mt-0.5 size-4 accent-primary"
              checked={marcado}
              onChange={(e) =>
                cambiar((b) => {
                  const documentos = { ...b.documentos };
                  if (e.target.checked === documento.automatico) delete documentos[clave];
                  else documentos[clave] = e.target.checked;
                  return { ...b, documentos };
                })
              }
            />
            <span>
              <span className="cifras text-muted-foreground">{documento.numero}.</span>{' '}
              {documento.nombre}
            </span>
          </label>
        );
      })}
    </fieldset>
  );
}

export function Cotizacion({
  expediente,
  borrador,
  cambiar,
}: {
  expediente: Expediente;
  borrador: Borrador;
  cambiar: Cambiar;
}) {
  const lineas = expediente.cotizacion.grupos.flatMap((g) => g.lineas);
  const marcadas = borrador.lineasConNota.length;
  const faltaNota = marcadas > 0 && !(borrador.campos.notaCotizacion ?? '').trim();
  if (!expediente.tieneFinal) {
    return (
      <p className={cn('rounded-md border bg-card px-3 py-2 text-sm', CLASE_FALTA)}>
        La cotización se llena sola con la valorización FINAL del servicio. Mientras tanto puedes
        avanzar con el resto del expediente.
      </p>
    );
  }
  return (
    <div className="grid gap-2">
      <p className="text-sm text-muted-foreground">
        Líneas de la valorización FINAL v{expediente.cotizacion.numeroVersion}. Los montos no se
        cambian aquí; sí puedes mover una línea a otro grupo o marcarla con {MARCA_NOTA_COTIZACION}{' '}
        para explicarla en la nota al pie.
      </p>
      <div
        role="region"
        aria-label="Líneas de la cotización"
        tabIndex={0}
        className="overflow-x-auto rounded-md border bg-card outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
      >
        <table className="w-full min-w-[34rem] text-sm">
          <thead className="text-xs">
            <tr>
              <th scope="col" className="px-3 py-2 text-left font-semibold">
                Descripción
              </th>
              <th scope="col" className="px-3 py-2 text-right font-semibold">
                Cant.
              </th>
              <th scope="col" className="px-3 py-2 text-right font-semibold">
                Total (USD)
              </th>
              <th scope="col" className="px-3 py-2 text-left font-semibold">
                Grupo
              </th>
              <th scope="col" className="px-3 py-2 text-center font-semibold whitespace-nowrap">
                Nota {MARCA_NOTA_COTIZACION}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {lineas.map((linea, i) => {
              const clave = String(linea.id);
              const grupo = borrador.gruposLinea[clave] ?? linea.grupoAutomatico;
              return (
                <tr key={linea.id ?? `recargo-${i}`}>
                  <td className="px-3 py-1.5">
                    {linea.descripcion}
                    {linea.unidad ? (
                      <span className="text-xs text-muted-foreground"> · {linea.unidad}</span>
                    ) : null}
                  </td>
                  <td className="cifras px-3 py-1.5 text-right">{linea.cantidad}</td>
                  <td className="cifras px-3 py-1.5 text-right">{linea.total}</td>
                  <td className="px-3 py-1.5">
                    {linea.id === null ? (
                      TITULO_GRUPO_COTIZACION[linea.grupo]
                    ) : (
                      <Select
                        value={grupo}
                        onValueChange={(elegido) =>
                          cambiar((b) => {
                            const gruposLinea = { ...b.gruposLinea };
                            if (elegido === linea.grupoAutomatico) delete gruposLinea[clave];
                            else gruposLinea[clave] = elegido as GrupoCotizacion;
                            return { ...b, gruposLinea };
                          })
                        }
                      >
                        <SelectTrigger
                          className="w-52"
                          aria-label={`Grupo de ${linea.descripcion}`}
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {GRUPOS_COTIZACION.map((g) => (
                            <SelectItem key={g} value={g}>
                              {TITULO_GRUPO_COTIZACION[g]}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  </td>
                  <td className="p-0 text-center">
                    {linea.id === null ? null : (
                      <label className="inline-flex cursor-pointer items-center justify-center p-3">
                        <input
                          type="checkbox"
                          className="size-4 accent-primary"
                          aria-label={`Marcar con nota: ${linea.descripcion}`}
                          checked={borrador.lineasConNota.includes(clave)}
                          onChange={(e) =>
                            cambiar((b) => ({
                              ...b,
                              lineasConNota: e.target.checked
                                ? [...b.lineasConNota, clave]
                                : b.lineasConNota.filter((id) => id !== clave),
                            }))
                          }
                        />
                      </label>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="border-t bg-muted/50 font-semibold">
              <td className="px-3 py-2" colSpan={2}>
                Total final en dólares (sin IGV)
              </td>
              <td className="cifras px-3 py-2 text-right">{expediente.cotizacion.total}</td>
              <td colSpan={2} />
            </tr>
          </tfoot>
        </table>
      </div>
      {faltaNota ? (
        <p role="status" className="text-sm text-advertencia">
          {marcadas === 1
            ? `Marcaste 1 línea con ${MARCA_NOTA_COTIZACION}: escribe la nota al pie.`
            : `Marcaste ${marcadas} líneas con ${MARCA_NOTA_COTIZACION}: escribe la nota al pie.`}
        </p>
      ) : null}
    </div>
  );
}

/** Rotación (REQ-149): de dónde salen los datos del tanque que se instala. */
function ElegirTanqueNuevo({
  candidatos,
  elegido,
  onElegir,
}: {
  candidatos: Expediente['tanques'];
  elegido: number | null;
  onElegir: (tanqueId: number | null) => void;
}) {
  const id = useId();
  const delMaestro = candidatos.filter((t) => t.id !== TANQUE_POR_ESCRIBIR);
  if (delMaestro.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        El tanque nuevo todavía no está en la instalación. Escribe aquí sus datos, o regístralo en
        Maestros → Instalaciones para elegirlo y que las próximas actas lo traigan.
      </p>
    );
  }
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>Tanque que se instaló</Label>
      <Select
        value={elegido === null ? NINGUNO : String(elegido)}
        onValueChange={(valor) => onElegir(valor === NINGUNO ? null : Number(valor))}
      >
        <SelectTrigger id={id} className="w-full sm:w-80">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={NINGUNO}>No está en la lista: escribir sus datos</SelectItem>
          {delMaestro.map((t) => (
            <SelectItem key={t.id} value={String(t.id)}>
              {t.automatico.serie} · {t.automatico.capacidad} gal
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

export function Tanques({
  expediente,
  borrador,
  cambiar,
}: {
  expediente: Expediente;
  borrador: Borrador;
  cambiar: Cambiar;
}) {
  const [guardando, setGuardando] = useState<number | null>(null);
  const [guardados, setGuardados] = useState<Record<number, string>>({});

  const { rotacion } = expediente;
  const tanques = tanquesEnPantalla(expediente, borrador.tanqueNuevoId);

  if (tanques.length === 0) {
    return (
      <p className={cn('rounded-md border bg-card px-3 py-2 text-sm', CLASE_FALTA)}>
        La instalación no tiene tanques registrados. Regístralos en Maestros → Instalaciones.
      </p>
    );
  }

  return (
    <div className="grid gap-5">
      {rotacion && !tanques.some((t) => t.rol === 'RETIRADO') ? (
        <p className={cn('rounded-md border bg-card px-3 py-2 text-sm', CLASE_FALTA)}>
          Falta el tanque retirado: elígelo en la ficha del servicio, en el campo «Tanque».
        </p>
      ) : null}
      {tanques.map((tanque, indice) => {
        const clave = String(tanque.id);
        const enPantalla = borrador.tanques[clave];
        if (!enPantalla) return null;
        const nombre =
          tanque.rol === null
            ? `Tanque ${indice + 1}`
            : tanque.rol === 'RETIRADO'
              ? 'Tanque retirado'
              : 'Tanque nuevo';
        const firma = JSON.stringify([enPantalla.valores.fabricante, enPantalla.accesorios]);
        const cambiarTanque = (parte: Partial<typeof enPantalla>) =>
          cambiar((b) => ({
            ...b,
            tanques: { ...b.tanques, [clave]: { ...enPantalla, ...parte } },
          }));

        async function actualizarMaestro() {
          setGuardando(tanque.id);
          try {
            await api.put(`/expedientes-acta/tanques/${tanque.id}`, {
              fabricante: enPantalla!.valores.fabricante.trim() || null,
              accesorios: Object.fromEntries(
                Object.entries(enPantalla!.accesorios).map(([accesorio, datos]) => [
                  accesorio,
                  Object.fromEntries(
                    Object.entries(datos ?? {}).filter(([, texto]) => (texto ?? '').trim()),
                  ),
                ]),
              ),
            });
            setGuardados((g) => ({ ...g, [tanque.id]: firma }));
            toast.success('Accesorios guardados en el tanque');
          } catch (e) {
            toast.error(mensajeDeError(e));
          } finally {
            setGuardando(null);
          }
        }

        return (
          <div key={tanque.id} className="grid gap-3 rounded-md border bg-card p-3">
            <h3 className="text-sm font-semibold">
              {nombre}
              {tanque.automatico.serie ? (
                <span className="cifras font-normal text-muted-foreground">
                  {' · '}
                  {tanque.automatico.serie}
                </span>
              ) : null}
            </h3>
            {rotacion && tanque.rol === 'NUEVO' ? (
              <ElegirTanqueNuevo
                candidatos={rotacion.candidatos}
                elegido={borrador.tanqueNuevoId}
                onElegir={(tanqueNuevoId) => cambiar((b) => ({ ...b, tanqueNuevoId }))}
              />
            ) : null}
            <div className="grid gap-3 sm:grid-cols-3">
              {DATOS_TANQUE.map((dato) => {
                const valor = enPantalla.valores[dato.clave];
                return (
                  <div key={dato.clave} className="grid gap-1.5">
                    <Label htmlFor={`tq-${clave}-${dato.clave}`}>{dato.nombre}</Label>
                    <Input
                      id={`tq-${clave}-${dato.clave}`}
                      value={valor}
                      maxLength={dato.clave === 'fabricante' ? 80 : 40}
                      autoComplete="off"
                      inputMode={dato.clave === 'porcentaje' ? 'decimal' : undefined}
                      // Del retirado basta lo que ya se sabe: no se marca lo vacío.
                      className={cn(!valor.trim() && tanque.rol !== 'RETIRADO' && CLASE_FALTA)}
                      onChange={(e) =>
                        cambiarTanque({
                          valores: { ...enPantalla.valores, [dato.clave]: e.target.value },
                        })
                      }
                    />
                  </div>
                );
              })}
            </div>

            {tanque.rol === 'RETIRADO' ? (
              <p className="text-xs text-muted-foreground">
                Sus accesorios no van en el informe: solo los del tanque nuevo.
              </p>
            ) : (
              <div
                role="region"
                aria-label={`Accesorios del ${nombre.toLowerCase()}`}
                tabIndex={0}
                className="overflow-x-auto rounded-md border bg-card outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
              >
                <table className="w-full min-w-[56rem] text-xs">
                  <thead>
                    <tr>
                      <th scope="col" className="w-24 px-2 py-1.5 text-left font-semibold">
                        Accesorio
                      </th>
                      {ACCESORIOS_TANQUE.map((accesorio) => (
                        <th key={accesorio.clave} scope="col" className="px-1 py-1.5 font-semibold">
                          {accesorio.nombre}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {DATOS_ACCESORIO.map((dato) => (
                      <tr key={dato.clave} className="border-t">
                        <th scope="row" className="px-2 py-1 text-left font-medium">
                          {dato.nombre}
                        </th>
                        {ACCESORIOS_TANQUE.map((accesorio) => (
                          <td key={accesorio.clave} className="p-1">
                            <Input
                              value={enPantalla.accesorios[accesorio.clave]?.[dato.clave] ?? ''}
                              maxLength={dato.maximo}
                              autoComplete="off"
                              placeholder={dato.clave === 'fabricacion' ? 'MM/AAAA' : undefined}
                              aria-label={`${dato.nombre} de ${accesorio.nombre}`}
                              className="h-8 px-2 text-xs"
                              onChange={(e) =>
                                cambiarTanque({
                                  accesorios: conAccesorio(
                                    enPantalla.accesorios,
                                    accesorio.clave,
                                    dato.clave,
                                    e.target.value,
                                  ),
                                })
                              }
                            />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {tanque.rol === 'RETIRADO' || tanque.id === TANQUE_POR_ESCRIBIR ? null : (
              <div className="flex flex-wrap items-center gap-3">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={guardando !== null || guardados[tanque.id] === firma}
                  onClick={() => void actualizarMaestro()}
                >
                  {guardando === tanque.id ? (
                    <LoaderCircleIcon className="animate-spin" aria-hidden="true" />
                  ) : null}
                  Actualizar en el tanque
                </Button>
                <p className="text-xs text-muted-foreground">
                  {guardados[tanque.id] === firma
                    ? 'El tanque ya tiene estos accesorios.'
                    : 'Guarda el fabricante y los accesorios en el maestro: las próximas actas de este tanque los traerán.'}
                </p>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

export function Conclusiones({
  expediente,
  borrador,
  cambiar,
}: {
  expediente: Expediente;
  borrador: Borrador;
  cambiar: Cambiar;
}) {
  const id = useId();
  const [cargando, setCargando] = useState(false);
  const [pendientes, setPendientes] = useState<string[]>([]);
  const [confirmar, setConfirmar] = useState(false);
  const lineas = lineasDeConclusiones(borrador.conclusiones);

  async function proponer() {
    setCargando(true);
    try {
      const propuesta = await api.get<ConclusionPropuesta[]>(
        `/expedientes-acta/${expediente.servicioId}/conclusiones-propuestas`,
      );
      cambiar((b) => ({ ...b, conclusiones: propuesta.map((p) => p.texto).join('\n') }));
      setPendientes(propuesta.filter((p) => p.pendiente).map((p) => p.texto));
    } catch (e) {
      toast.error(mensajeDeError(e));
    } finally {
      setCargando(false);
    }
  }

  const sinRedactar = pendientes.filter((texto) => lineas.includes(texto));
  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Label htmlFor={id}>Una conclusión por línea</Label>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={cargando}
          onClick={() => (lineas.length ? setConfirmar(true) : void proponer())}
        >
          {cargando ? (
            <LoaderCircleIcon className="animate-spin" aria-hidden="true" />
          ) : (
            <SparklesIcon aria-hidden="true" />
          )}
          Proponer conclusiones
        </Button>
      </div>
      <Textarea
        id={id}
        value={borrador.conclusiones}
        rows={Math.min(Math.max(lineas.length + 2, 6), 16)}
        className={cn('text-sm', lineas.length === 0 && CLASE_FALTA)}
        placeholder="Se realizó la inspección visual de la instalación…"
        onChange={(e) => cambiar((b) => ({ ...b, conclusiones: e.target.value }))}
      />
      {sinRedactar.length > 0 ? (
        <div className="rounded-md bg-advertencia-fondo px-3 py-2 text-sm text-advertencia">
          <p className="font-medium">
            {sinRedactar.length === 1
              ? 'Esta línea no tiene frase en el maestro: redáctala.'
              : 'Estas líneas no tienen frase en el maestro: redáctalas.'}
          </p>
          <ul className="mt-1 list-disc pl-5">
            {sinRedactar.map((texto) => (
              <li key={texto}>{texto}</li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">
          {expediente.plantilla
            ? `«Proponer conclusiones» trae las de la plantilla «${expediente.plantilla.nombre}»; si la plantilla no tiene, junta la frase de cada actividad valorizada.`
            : '«Proponer conclusiones» junta la frase de cada actividad valorizada. Las frases se escriben una vez en Maestros → Actividades y partidas.'}
          {expediente.rotacion
            ? ' Lleva las series guardadas: si acabas de escribir la del tanque nuevo, guarda antes de proponer.'
            : null}
        </p>
      )}
      <ConfirmDialog
        abierto={confirmar}
        onAbiertoChange={setConfirmar}
        titulo="¿Reemplazar las conclusiones?"
        descripcion="La propuesta reemplaza lo que está escrito. Nada se guarda hasta que pulses «Guardar»."
        textoConfirmar="Reemplazar"
        onConfirmar={proponer}
      />
    </div>
  );
}

/** Miniatura de una foto del expediente (archivo protegido: se trae con el token). */
function Miniatura({ adjuntoId, nombre }: { adjuntoId: number; nombre: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let vigente = true;
    let creada: string | null = null;
    obtenerArchivo(`/expedientes-acta/adjuntos/${adjuntoId}/archivo`)
      .then((blob) => {
        if (!vigente) return;
        creada = URL.createObjectURL(blob);
        setUrl(creada);
      })
      .catch(() => undefined);
    return () => {
      vigente = false;
      if (creada) URL.revokeObjectURL(creada);
    };
  }, [adjuntoId]);
  return url ? (
    <img src={url} alt={nombre} className="size-full object-cover" />
  ) : (
    <Skeleton className="size-full" />
  );
}

/** Pie de una foto: lo que el técnico escribió o dictó, que el analista corrige (REQ-148). */
function PieDeFoto({
  foto,
  etiqueta,
  alCambiar,
}: {
  foto: Expediente['grupos'][number]['fotos'][number];
  etiqueta: string;
  alCambiar: AlCambiarExpediente;
}) {
  const guardado = foto.descripcion ?? '';
  const [texto, setTexto] = useState(guardado);
  useEffect(() => setTexto(guardado), [guardado]);

  async function guardar() {
    const limpio = texto.trim();
    if (limpio === guardado) return;
    try {
      alCambiar(
        await api.put<Expediente>(`/expedientes-acta/adjuntos/${foto.id}`, {
          descripcion: limpio || null,
        }),
      );
    } catch (e) {
      toast.error(mensajeDeError(e));
    }
  }

  return (
    <Textarea
      value={texto}
      rows={2}
      maxLength={MAXIMO_DESCRIPCION_FOTO}
      aria-label={etiqueta}
      placeholder="Texto al pie de la foto (opcional)"
      className="mt-1.5 min-h-14 resize-none px-2 py-1.5 text-sm"
      onChange={(e) => setTexto(e.target.value)}
      onBlur={() => void guardar()}
    />
  );
}

function GrupoDeFotos({
  expediente,
  formato,
  grupo,
  numero,
  alCambiar,
  alTerminarLote,
}: {
  expediente: Expediente;
  formato: FormatoInforme;
  grupo: Expediente['grupos'][number];
  numero: number;
  alCambiar: AlCambiarExpediente;
  alTerminarLote: () => void;
}) {
  const id = useId();
  const entrada = useRef<HTMLInputElement>(null);
  const [descripcion, setDescripcion] = useState(grupo.descripcion);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [retirar, setRetirar] = useState(false);
  useEffect(() => setDescripcion(grupo.descripcion), [grupo.descripcion]);

  async function guardarDescripcion() {
    const texto = descripcion.trim();
    if (texto === grupo.descripcion) return;
    if (texto.length < 3) {
      setDescripcion(grupo.descripcion);
      return;
    }
    try {
      alCambiar(
        await api.put<Expediente>(`/expedientes-acta/grupos/${grupo.id}`, { descripcion: texto }),
      );
    } catch (e) {
      toast.error(mensajeDeError(e));
    }
  }

  async function subir(archivos: FileList | null) {
    if (!archivos?.length) return;
    const lista = Array.from(archivos);
    let subidas = 0;
    try {
      for (const [i, archivo] of lista.entries()) {
        setOcupado(`Subiendo ${i + 1} de ${lista.length}…`);
        const { blob, nombre } = await reducirFoto(archivo);
        alCambiar(
          await subirConCampos<Expediente>(
            `/expedientes-acta/grupos/${grupo.id}/fotos`,
            blob,
            nombre,
          ),
          { enLote: true },
        );
        subidas++;
      }
    } catch (e) {
      toast.error(
        lista.length > 1
          ? `Se subieron ${subidas} de ${lista.length} fotos. ${mensajeDeError(e)}`
          : mensajeDeError(e),
      );
    } finally {
      if (subidas > 0) alTerminarLote();
      setOcupado(null);
      if (entrada.current) entrada.current.value = '';
    }
  }

  async function retirarFoto(fotoId: number) {
    try {
      alCambiar(await api.post<Expediente>(`/expedientes-acta/adjuntos/${fotoId}/retirar`));
    } catch (e) {
      toast.error(mensajeDeError(e));
    }
  }

  async function verificar(verificado: boolean) {
    try {
      alCambiar(
        await api.put<Expediente>(`/expedientes-acta/grupos/${grupo.id}`, {
          descripcion: grupo.descripcion,
          verificado,
        }),
      );
    } catch (e) {
      toast.error(mensajeDeError(e));
    }
  }

  const hojas = Math.ceil(grupo.fotos.length / 2);
  const cuantas = `${grupo.fotos.length} foto${grupo.fotos.length === 1 ? '' : 's'}`;
  const esCasillero = grupo.modo !== 'LIBRE';
  const esVideo = grupo.modo === 'VIDEO';
  return (
    <div
      className={cn(
        'grid gap-3 rounded-md border bg-card p-3',
        grupo.falta && 'border-advertencia',
      )}
    >
      {esCasillero ? (
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
          <span className="rounded-full bg-muted px-2 py-0.5 font-medium text-muted-foreground">
            {NOMBRE_MODO_ITEM[grupo.modo as keyof typeof NOMBRE_MODO_ITEM]}
            {!esVideo && grupo.fotosMinimas > 2 ? ` · mínimo ${grupo.fotosMinimas}` : ''}
          </span>
          {grupo.falta ? (
            <span className="rounded-full bg-advertencia-fondo px-2 py-0.5 font-medium text-advertencia">
              {grupo.falta.charAt(0).toUpperCase() + grupo.falta.slice(1)}
            </span>
          ) : grupo.completo ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-exito-fondo px-2 py-0.5 font-medium text-exito">
              <CheckIcon className="size-3" aria-hidden="true" />
              {grupo.sinFoto ? NOMBRE_MOTIVO_SIN_FOTO[grupo.sinFoto] : 'Completo'}
            </span>
          ) : (
            <span className="text-muted-foreground">Si aplica</span>
          )}
        </p>
      ) : grupo.deCampo ? (
        <p className="text-xs">
          <span className="rounded-full bg-muted px-2 py-0.5 font-medium text-muted-foreground">
            Agregado desde campo
          </span>
        </p>
      ) : null}
      <div className="flex items-end gap-2">
        <div className="grid min-w-0 flex-1 gap-1.5">
          <Label htmlFor={`${id}-descripcion`}>Descripción del grupo {numero}</Label>
          <Input
            id={`${id}-descripcion`}
            value={descripcion}
            maxLength={300}
            autoComplete="off"
            onChange={(e) => setDescripcion(e.target.value)}
            onBlur={() => void guardarDescripcion()}
          />
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-label={`Quitar el grupo ${numero}`}
          onClick={() => setRetirar(true)}
        >
          <XIcon aria-hidden="true" />
        </Button>
      </div>
      {formato === 'LARGO' ? (
        <UbicacionDelGrupo
          expediente={expediente}
          grupo={grupo}
          numero={numero}
          alCambiar={alCambiar}
        />
      ) : null}
      {grupo.fotos.length > 0 ? (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(12rem,100%),1fr))] gap-3">
          {grupo.fotos.map((foto, i) => (
            <li key={foto.id}>
              <div className="relative aspect-[4/3] overflow-hidden rounded-md border bg-muted">
                <Miniatura
                  adjuntoId={foto.id}
                  nombre={foto.descripcion || `Foto ${i + 1} del grupo ${numero}`}
                />
                {foto.momento ? (
                  <span className="absolute bottom-1 left-1 rounded-sm bg-background/90 px-2 py-1 text-xs leading-none font-semibold">
                    {foto.momento}
                  </span>
                ) : null}
                <button
                  type="button"
                  className="absolute top-1 right-1 inline-flex size-6 items-center justify-center rounded-full bg-background/90 text-foreground shadow-sm hover:bg-background focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
                  aria-label={`Quitar la foto ${i + 1} del grupo ${numero}`}
                  onClick={() => void retirarFoto(foto.id)}
                >
                  <XIcon className="size-3.5" aria-hidden="true" />
                </button>
              </div>
              <PieDeFoto
                foto={foto}
                etiqueta={`Texto de la foto ${i + 1} del grupo ${numero}`}
                alCambiar={alCambiar}
              />
              {foto.campo ? (
                <p className="mt-1 text-xs text-muted-foreground">
                  {foto.campo.por ? <span className="block">{foto.campo.por}</span> : null}
                  {/* Solo se parte entre la fecha y la hora: «a. m.» no queda suelto. */}
                  <span className="cifras block">
                    {formatearFechaHora(foto.campo.tomadaEn).replace(/(?<!,)\s/g, '\u00a0')}
                  </span>
                  <span
                    className={cn(
                      'flex items-start gap-1',
                      foto.campo.revisar && 'font-medium text-advertencia',
                    )}
                  >
                    {foto.campo.revisar ? (
                      <TriangleAlertIcon aria-hidden="true" className="mt-0.5 size-3 shrink-0" />
                    ) : null}
                    {foto.campo.texto}
                  </span>
                </p>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {esVideo ? (
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-0.5 size-4 accent-primary"
            checked={grupo.verificado}
            onChange={(e) => void verificar(e.target.checked)}
          />
          <span>
            Video verificado
            <span className="block text-xs text-muted-foreground">
              El video no se sube al sistema: marca que lo tienes y envíalo aparte.
            </span>
          </span>
        </label>
      ) : null}
      <div className="flex flex-wrap items-center gap-3">
        <input
          ref={entrada}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          multiple
          className="sr-only"
          aria-label={`Fotos del grupo ${numero}`}
          onChange={(e) => void subir(e.target.files)}
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={ocupado !== null}
          onClick={() => entrada.current?.click()}
        >
          {ocupado ? (
            <LoaderCircleIcon className="animate-spin" aria-hidden="true" />
          ) : (
            <ImagePlusIcon aria-hidden="true" />
          )}
          Agregar fotos
        </Button>
        <p role="status" className="text-xs text-muted-foreground">
          {ocupado ??
            (grupo.fotos.length === 0
              ? esVideo
                ? 'Opcional: fotos de la prueba para el informe.'
                : grupo.sinFoto && formato === 'LARGO' && grupo.seccion === 'ELEMENTOS'
                  ? 'Saldrá en el informe con ese texto en vez de la foto.'
                  : 'Sin fotos: este grupo no saldrá en el informe.'
              : // En el largo comparte hoja con otros grupos.
                formato === 'LARGO'
                ? cuantas
                : `${cuantas} · ${hojas} hoja${hojas === 1 ? '' : 's'} (2 por hoja)`)}
        </p>
      </div>
      <ConfirmDialog
        abierto={retirar}
        onAbiertoChange={setRetirar}
        titulo={`¿Quitar el grupo ${numero}?`}
        descripcion="El grupo y sus fotos salen del informe. Los PDF ya generados no cambian."
        textoConfirmar="Quitar"
        destructivo
        onConfirmar={async () => {
          try {
            alCambiar(await api.post<Expediente>(`/expedientes-acta/grupos/${grupo.id}/retirar`));
          } catch (e) {
            toast.error(mensajeDeError(e));
            throw e;
          }
        }}
      />
    </div>
  );
}

export function Fotos({
  expediente,
  formato,
  alCambiar,
  alTerminarLote,
}: {
  expediente: Expediente;
  /** En el largo, los grupos van por sección (REQ-153). */
  formato: FormatoInforme;
  alCambiar: AlCambiarExpediente;
  /** Ya se subieron todas las fotos elegidas: toca regenerar la vista previa. */
  alTerminarLote: () => void;
}) {
  const id = useId();
  const [descripcion, setDescripcion] = useState('');
  const [creando, setCreando] = useState(false);
  const [aplicando, setAplicando] = useState(false);
  const [soloPendientes, setSoloPendientes] = useState(false);
  const siguiente = expediente.grupos.length + 1;
  const { plantilla } = expediente;
  const casilleros = expediente.grupos.filter((g) => g.modo !== 'LIBRE');
  const completos = casilleros.filter((g) => g.completo).length;
  const conFalta = expediente.grupos.filter((g) => g.falta).length;
  // REQ-125: tomadas lejos de la instalación o sin que el teléfono diera su ubicación.
  const porRevisar = expediente.grupos
    .flatMap((g) => g.fotos)
    .filter((f) => f.campo?.revisar).length;
  const visibles = expediente.grupos
    .map((grupo, i) => ({ grupo, numero: i + 1 }))
    .filter(({ grupo }) => !soloPendientes || grupo.falta !== null);

  async function aplicarPlantilla() {
    setAplicando(true);
    try {
      alCambiar(
        await api.post<Expediente>(`/expedientes-acta/${expediente.servicioId}/aplicar-plantilla`),
      );
      toast.success('Casilleros de fotos creados');
    } catch (e) {
      toast.error(mensajeDeError(e));
    } finally {
      setAplicando(false);
    }
  }

  async function crear(evento: FormEvent) {
    evento.preventDefault();
    setCreando(true);
    try {
      alCambiar(
        await api.post<Expediente>(`/expedientes-acta/${expediente.servicioId}/grupos`, {
          descripcion: descripcion.trim(),
        }),
      );
      setDescripcion('');
    } catch (e) {
      toast.error(mensajeDeError(e));
    } finally {
      setCreando(false);
    }
  }

  return (
    <div className="grid gap-3">
      <p className="text-sm text-muted-foreground">
        Cada grupo lleva su descripción y sus fotos; el informe pone dos por hoja, normalmente el
        antes y el después. Lo que los técnicos fotografían y describen en la app llega aquí solo
        {formato === 'LARGO'
          ? ', como trabajo realizado: cámbialo de sección si corresponde.'
          : '.'}
      </p>
      {plantilla && plantilla.porAplicar > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border bg-muted/40 px-3 py-2.5">
          <p className="min-w-0 text-sm">
            <span className="font-medium">Plantilla «{plantilla.nombre}»</span>
            <span className="block text-muted-foreground">
              {casilleros.length === 0
                ? `Crea los ${plantilla.porAplicar} casilleros de foto de esta actividad, ya descritos y en orden.`
                : plantilla.porAplicar === 1
                  ? 'La plantilla tiene 1 casillero nuevo que este expediente no tiene.'
                  : `La plantilla tiene ${plantilla.porAplicar} casilleros nuevos que este expediente no tiene.`}
            </span>
          </p>
          <Button type="button" disabled={aplicando} onClick={() => void aplicarPlantilla()}>
            {aplicando ? (
              <LoaderCircleIcon className="animate-spin" aria-hidden="true" />
            ) : (
              <ListChecksIcon aria-hidden="true" />
            )}
            {casilleros.length === 0 ? 'Aplicar plantilla' : 'Agregar lo nuevo'}
          </Button>
        </div>
      ) : null}
      {porRevisar > 0 ? (
        <p className="flex items-start gap-2 rounded-md bg-advertencia-fondo px-3 py-2 text-sm text-advertencia">
          <TriangleAlertIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span>
            {porRevisar === 1
              ? 'Revisa 1 foto de la app: se tomó'
              : `Revisa ${porRevisar} fotos de la app: se tomaron`}{' '}
            a más de {DISTANCIA_MAXIMA_FOTO_M} m de la instalación o sin ubicación.
          </span>
        </p>
      ) : null}
      {casilleros.length > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-sm">
          <p role="status">
            <span className="font-medium tabular-nums">
              {completos} de {casilleros.length}
            </span>{' '}
            casilleros completos
            {conFalta > 0 ? (
              <span className="text-advertencia">
                {' '}
                · {conFalta === 1 ? 'falta 1 obligatorio' : `faltan ${conFalta} obligatorios`}
              </span>
            ) : null}
          </p>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              className="size-4 accent-primary"
              checked={soloPendientes}
              onChange={(e) => setSoloPendientes(e.target.checked)}
            />
            Ver solo lo que falta
          </label>
        </div>
      ) : null}
      {formato === 'LARGO' ? (
        <ElementosSinFoto expediente={expediente} alCambiar={alCambiar} />
      ) : null}
      {expediente.grupos.length === 0 ? (
        <p className={cn('rounded-md border bg-card px-3 py-2 text-sm', CLASE_FALTA)}>
          {plantilla
            ? 'Todavía no hay fotos. Aplica la plantilla o crea un grupo a mano.'
            : 'Todavía no hay fotos. Crea el primer grupo y agrégalas.'}
        </p>
      ) : visibles.length === 0 ? (
        <p className="rounded-md border bg-card px-3 py-2 text-sm text-muted-foreground">
          No falta ninguna foto obligatoria.
        </p>
      ) : (
        porSecciones(formato, visibles).map(({ seccion, grupos }) => (
          <div key={seccion ?? 'todos'} className="grid gap-3">
            {seccion ? (
              <h3 className="mt-2 text-sm font-medium">
                {NOMBRE_SECCION_FOTO[seccion]}{' '}
                <span className="cifras font-normal text-muted-foreground">({grupos.length})</span>
              </h3>
            ) : null}
            {grupos.map(({ grupo, numero }) => (
              <GrupoDeFotos
                key={grupo.id}
                expediente={expediente}
                formato={formato}
                grupo={grupo}
                numero={numero}
                alCambiar={alCambiar}
                alTerminarLote={alTerminarLote}
              />
            ))}
          </div>
        ))
      )}
      <form onSubmit={crear} className="flex flex-wrap items-end gap-2">
        <div className="grid min-w-56 flex-1 gap-1.5">
          <Label htmlFor={`${id}-nuevo`}>Nuevo grupo de fotos</Label>
          <Input
            id={`${id}-nuevo`}
            value={descripcion}
            maxLength={300}
            minLength={3}
            required
            autoComplete="off"
            placeholder={`Actividad ${siguiente}: foto antes y foto después; …`}
            onChange={(e) => setDescripcion(e.target.value)}
          />
        </div>
        <Button type="submit" variant="outline" disabled={creando}>
          {creando ? (
            <LoaderCircleIcon className="animate-spin" aria-hidden="true" />
          ) : (
            <PlusIcon aria-hidden="true" />
          )}
          Crear grupo
        </Button>
      </form>
    </div>
  );
}

export function Anexos({
  expediente,
  alCambiar,
  onSubido,
}: {
  expediente: Expediente;
  alCambiar: AlCambiarExpediente;
  /** El anexo ya se guardó: la vista previa pasa a mostrarlo. */
  onSubido?: (tipo: TipoAnexo) => void;
}) {
  const id = useId();
  const entrada = useRef<HTMLInputElement>(null);
  const [tipo, setTipo] = useState<TipoAnexo>('ENTREGA_OPERATIVA');
  const [titulo, setTitulo] = useState('');
  const [aviso, setAviso] = useState<{ tipo: 'subiendo' | 'listo' | 'error'; texto: string }>();
  const subiendo = aviso?.tipo === 'subiendo';

  /** REQ-146: el archivo se sube apenas se elige; antes quedaba elegido y parecía subido. */
  async function subir(archivo: File | undefined) {
    if (!archivo) return;
    // Sin nombre escrito, un documento «Otro» se llama como su archivo.
    const nombre = titulo.trim() || archivo.name.replace(/\.[^.]+$/, '').slice(0, 160);
    setAviso({ tipo: 'subiendo', texto: `Subiendo ${archivo.name}…` });
    try {
      alCambiar(
        await subirConCampos<Expediente>(
          `/expedientes-acta/${expediente.servicioId}/anexos`,
          archivo,
          archivo.name,
          { tipo, ...(tipo === 'OTRO' ? { titulo: nombre } : {}) },
        ),
      );
      setTitulo('');
      setAviso({ tipo: 'listo', texto: `Anexo subido: ${archivo.name}` });
      toast.success(`Anexo subido: ${archivo.name}`);
      onSubido?.(tipo);
    } catch (e) {
      const motivo = mensajeDeError(e);
      setAviso({ tipo: 'error', texto: `No se subió ${archivo.name}. ${motivo}` });
      toast.error(motivo);
    } finally {
      if (entrada.current) entrada.current.value = '';
    }
  }

  async function retirar(anexoId: number) {
    try {
      alCambiar(await api.post<Expediente>(`/expedientes-acta/adjuntos/${anexoId}/retirar`));
      setAviso(undefined);
    } catch (e) {
      toast.error(mensajeDeError(e));
    }
  }

  return (
    <div className="grid gap-3 *:min-w-0">
      <p className="text-sm text-muted-foreground">
        Documentos llenados a mano y firmados (acta de entrega operativa, PSSR, hermeticidad…). Se
        suben escaneados y van tal cual después del informe, en este orden; el sustento económico va
        después de la cotización. Cada uno marca su casilla en la carátula.
      </p>
      {expediente.anexos.length > 0 ? (
        <ol className="divide-y rounded-md border bg-card" aria-label="Anexos subidos">
          {expediente.anexos.map((anexo, i) => (
            <li key={anexo.id} className="flex items-center gap-3 px-3 py-2 text-sm">
              <span className="cifras text-muted-foreground">{i + 1}.</span>
              <span className="min-w-0 flex-1">
                <span className="font-medium">{anexo.titulo}</span>
                <span className="block truncate text-xs text-muted-foreground">
                  {anexo.archivo.nombre}
                </span>
                {vaTrasLaCotizacion(anexo.tipo) ? (
                  <span className="block text-xs text-muted-foreground">
                    Va después de la cotización
                  </span>
                ) : null}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-label={`Quitar ${anexo.titulo}`}
                onClick={() => void retirar(anexo.id)}
              >
                <XIcon aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ol>
      ) : null}
      <div className="flex flex-wrap items-end gap-3">
        <div className="grid gap-1.5">
          <Label htmlFor={`${id}-tipo`}>Documento</Label>
          <Select value={tipo} onValueChange={(valor) => setTipo(valor as TipoAnexo)}>
            <SelectTrigger id={`${id}-tipo`} className="w-full max-w-96 sm:w-96">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {TIPOS_ANEXO.map((t) => (
                <SelectItem key={t} value={t}>
                  {NOMBRE_TIPO_ANEXO[t]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {tipo === 'OTRO' ? (
          <div className="grid gap-1.5">
            <Label htmlFor={`${id}-titulo`}>Nombre del documento (opcional)</Label>
            <Input
              id={`${id}-titulo`}
              value={titulo}
              maxLength={160}
              autoComplete="off"
              className="w-56"
              onChange={(e) => setTitulo(e.target.value)}
            />
          </div>
        ) : null}
        <input
          ref={entrada}
          type="file"
          accept="application/pdf,image/jpeg,image/png"
          className="sr-only"
          tabIndex={-1}
          aria-label="Archivo del anexo"
          onChange={(e) => void subir(e.target.files?.[0])}
        />
        <Button
          type="button"
          variant="outline"
          disabled={subiendo}
          onClick={() => entrada.current?.click()}
        >
          {subiendo ? (
            <LoaderCircleIcon className="animate-spin" aria-hidden="true" />
          ) : (
            <UploadIcon aria-hidden="true" />
          )}
          Elegir y subir anexo
        </Button>
      </div>
      <p
        role={aviso?.tipo === 'error' ? 'alert' : 'status'}
        className={cn(
          'text-xs break-words',
          aviso?.tipo === 'error'
            ? 'text-error'
            : aviso?.tipo === 'listo'
              ? 'font-medium text-exito'
              : 'text-muted-foreground',
        )}
      >
        {aviso?.texto ?? 'PDF, JPG o PNG de hasta 20 MB. Se sube apenas lo eliges.'}
      </p>
    </div>
  );
}

/** Selector del ingeniero: la vista previa lleva aquí cuando el acta va sin legajo (REQ-160). */
export const ID_INGENIERO = 'firma-ingeniero';

const ROLES_FIRMA = [
  {
    clave: 'responsableId',
    etiqueta: 'Responsable de la EECC',
    ayuda: 'Firma la carátula del acta: se imprimen su nombre, DNI, cargo y firma.',
    conFirma: true,
  },
  {
    clave: 'cotizadorId',
    etiqueta: 'Responsable de la cotización',
    ayuda: 'Se imprimen su nombre, cargo, teléfono y correo al pie de la cotización.',
    conFirma: false,
  },
  {
    clave: 'ingenieroId',
    etiqueta: 'Ingeniero que firma el informe',
    ayuda: 'Firma las conclusiones; su legajo se adjunta al final del expediente.',
    conFirma: true,
  },
] as const;

export function Firmas({
  firmantes,
  borrador,
  cambiar,
}: {
  firmantes: Firmante[];
  borrador: Borrador;
  cambiar: Cambiar;
}) {
  const id = useId();
  const ingeniero = firmantes.find((f) => f.id === borrador.ingenieroId);
  return (
    <div className="grid gap-4">
      {firmantes.length === 0 ? (
        <p className={cn('rounded-md border bg-card px-3 py-2 text-sm', CLASE_FALTA)}>
          Todavía no hay firmantes registrados.{' '}
          <Link to="/acta-liquidacion/firmantes" className="font-medium text-primary underline">
            Registra el primero
          </Link>
          .
        </p>
      ) : null}
      <div className="grid gap-3 sm:grid-cols-2">
        {ROLES_FIRMA.map((rol) => {
          const elegidoId = borrador[rol.clave];
          const elegido = firmantes.find((f) => f.id === elegidoId);
          // Un firmante inactivo sigue visible si ya estaba elegido en esta acta.
          const opciones = firmantes.filter((f) => f.activo || f.id === elegidoId);
          const idCampo = rol.clave === 'ingenieroId' ? ID_INGENIERO : `${id}-${rol.clave}`;
          return (
            <div key={rol.clave} className="grid content-start gap-1.5">
              <Label htmlFor={idCampo}>{rol.etiqueta}</Label>
              <Select
                value={elegidoId === null ? NINGUNO : String(elegidoId)}
                onValueChange={(valor) =>
                  cambiar((b) => ({ ...b, [rol.clave]: valor === NINGUNO ? null : Number(valor) }))
                }
              >
                <SelectTrigger
                  id={idCampo}
                  className={cn('w-full', elegidoId === null && CLASE_FALTA)}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NINGUNO}>Sin elegir</SelectItem>
                  {opciones.map((f) => (
                    <SelectItem key={f.id} value={String(f.id)}>
                      {f.nombre}
                      {f.cargo ? ` · ${f.cargo}` : ''}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p
                className={cn(
                  'text-xs',
                  rol.conFirma && elegido && !elegido.tieneFirma
                    ? 'text-advertencia'
                    : 'text-muted-foreground',
                )}
              >
                {rol.conFirma && elegido && !elegido.tieneFirma
                  ? 'Todavía no tiene firma escaneada: súbela en Firmantes.'
                  : rol.ayuda}
              </p>
            </div>
          );
        })}
      </div>
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          className="mt-0.5 size-4 accent-primary"
          checked={borrador.incluirLegajo}
          onChange={(e) => cambiar((b) => ({ ...b, incluirLegajo: e.target.checked }))}
        />
        <span>
          Adjuntar el legajo del ingeniero al final del expediente
          <span className="block text-xs text-muted-foreground">
            {ingeniero
              ? `${ingeniero.documentos.length} documento${ingeniero.documentos.length === 1 ? '' : 's'} en el legajo de ${ingeniero.nombre}.`
              : 'Elige al ingeniero para ver su legajo.'}
            {ingeniero?.documentos.some((d) => d.vencido)
              ? ' Hay documentos vencidos: revísalos en Firmantes.'
              : ''}
          </span>
        </span>
      </label>
      <p className="text-sm">
        <Link
          to="/acta-liquidacion/firmantes"
          className="font-medium text-primary underline-offset-2 hover:underline"
        >
          Administrar firmantes, firmas y legajos
        </Link>
      </p>
    </div>
  );
}
