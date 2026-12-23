import { errorCodigoActa, normalizarCodigoActa } from './servicio';

/**
 * Reglas puras de la importación del Excel de asignados de Solgas (REQ-050): lectura de la fila,
 * clasificación (nuevo, actualizado, omitido o con error), diferencias con el servicio existente
 * y código del lote. La API las usa para la vista previa y para la carga.
 */

// ───────────── Columnas del archivo ─────────────

/** Columnas que se leen. Las demás (Coordenadas, Programación, Inicio/Fin Ejec., Comentario…) se ignoran. */
export const COLUMNAS_ASIGNADOS = {
  instalacion: { titulo: 'Instalación', requerida: true },
  razonSocial: { titulo: 'Razón social', requerida: true },
  servicio: { titulo: 'Servicio', requerida: true },
  clasificacion: { titulo: 'Clasificación', requerida: false },
  activo: { titulo: 'Activo', requerida: false },
  alcance: { titulo: 'Alcance', requerida: false },
  codigoActa: { titulo: 'Cod. Acta', requerida: true },
  contacto: { titulo: 'Contacto', requerida: false },
  direccion: { titulo: 'Dirección', requerida: false },
  departamento: { titulo: 'Departamento', requerida: false },
  provincia: { titulo: 'Provincia', requerida: false },
  rubro: { titulo: 'Rubro', requerida: false },
  ingeniero: { titulo: 'Ingeniero', requerida: false },
  estado: { titulo: 'Estado', requerida: true },
  fechaLimite: { titulo: 'Fecha Límite', requerida: false },
  fechaAsignacion: { titulo: 'Fecha de asignación', requerida: true },
} as const;

export type ColumnaAsignados = keyof typeof COLUMNAS_ASIGNADOS;

/** Hoja que exporta la plataforma de Solgas. Si no existe, se lee la primera hoja. */
export const HOJA_ASIGNADOS = 'Exportado';

/** Textos que el archivo usa para «sin dato». */
export const VALORES_VACIOS = ['—', '–', '-', '--'] as const;

/** Minúsculas, sin tildes y con un solo espacio entre palabras. */
export function normalizarNombre(texto: string): string {
  return texto.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
}

const escaparRegex = (texto: string) => texto.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * `true` si el encabezado del archivo corresponde a la columna. Tolera mayúsculas, tildes y la
 * codificación rota con que a veces llegan («InstalaciÃ³n», «Instalaci�n»): cada letra con tilde
 * del título admite hasta dos caracteres cualesquiera en el encabezado.
 */
export function coincideEncabezado(titulo: string, encabezado: string): boolean {
  if (normalizarNombre(titulo) === normalizarNombre(encabezado)) return true;
  const patron = [...titulo.replace(/\s+/g, ' ').trim().toLowerCase()]
    .map((letra) => (/[\u0080-￿]/.test(letra) ? '.{0,2}' : escaparRegex(letra)))
    .join('');
  const texto = encabezado.normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();
  return new RegExp(`^${patron}$`, 'u').test(texto);
}

// ───────────── Valores ─────────────

/** Recorta y colapsa espacios. «—», «-» y el vacío son `null`. */
export function limpiarTexto(valor: string | null | undefined): string | null {
  if (valor === null || valor === undefined) return null;
  const texto = String(valor).replace(/\s+/g, ' ').trim();
  if (texto === '' || (VALORES_VACIOS as readonly string[]).includes(texto)) return null;
  return texto;
}

/**
 * Fecha del archivo (`dd/mm/aaaa` o `aaaa-mm-dd`, con hora opcional que se descarta) a
 * `AAAA-MM-DD`. Devuelve `null` si está vacía y `undefined` si no es una fecha válida.
 */
export function leerFechaArchivo(valor: string | null | undefined): string | null | undefined {
  const texto = limpiarTexto(valor);
  if (texto === null) return null;
  const latino = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[ T].*)?$/.exec(texto);
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T].*)?$/.exec(texto);
  let anio: string, mes: string, dia: string;
  if (latino) [, dia, mes, anio] = latino as unknown as [string, string, string, string];
  else if (iso) [, anio, mes, dia] = iso as unknown as [string, string, string, string];
  else return undefined;
  const resultado = `${anio}-${mes.padStart(2, '0')}-${dia.padStart(2, '0')}`;
  const fecha = new Date(`${resultado}T00:00:00.000Z`);
  if (Number.isNaN(fecha.getTime()) || fecha.toISOString().slice(0, 10) !== resultado) {
    return undefined;
  }
  return resultado;
}

/** Estados de Solgas que se reconocen. STAND_BY no se carga. */
export type EstadoSolgas = 'PENDIENTE' | 'STAND_BY';

export function leerEstadoSolgas(valor: string | null | undefined): EstadoSolgas | null {
  const texto = limpiarTexto(valor);
  if (texto === null) return null;
  const clave = normalizarNombre(texto)
    .toUpperCase()
    .replace(/[\s-]+/g, '_');
  if (clave === 'PENDIENTE') return 'PENDIENTE';
  if (clave === 'STAND_BY' || clave === 'STANDBY') return 'STAND_BY';
  return null;
}

/** Largo máximo del código de un valor de catálogo. */
export const LARGO_CODIGO_CATALOGO = 30;

/**
 * Código de catálogo generado desde el nombre: mayúsculas sin tildes, con guion bajo en lugar
 * de espacios y signos, hasta 30 caracteres. Si choca con uno de `ocupados`, se le agrega un
 * sufijo (`_2`, `_3`…) sin pasar de 30.
 */
export function codigoCatalogo(nombre: string, ocupados: ReadonlySet<string> = new Set()): string {
  const base =
    normalizarNombre(nombre)
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, LARGO_CODIGO_CATALOGO)
      .replace(/_+$/, '') || 'VALOR';
  if (!ocupados.has(base)) return base;
  for (let n = 2; ; n++) {
    const sufijo = `_${n}`;
    const codigo = `${base.slice(0, LARGO_CODIGO_CATALOGO - sufijo.length).replace(/_+$/, '')}${sufijo}`;
    if (!ocupados.has(codigo)) return codigo;
  }
}

/** Código del lote: `L-AAAAMMDD-NN` (día de la subida en Lima y correlativo del día). */
export function codigoLote(dia: string, correlativo: number): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dia)) throw new Error(`Día no válido: ${dia}`);
  return `L-${dia.replaceAll('-', '')}-${String(correlativo).padStart(2, '0')}`;
}

// ───────────── Fila ─────────────

/** Fila del archivo ya leída y normalizada. Los textos vacíos son `null`. */
export interface FilaAsignado {
  numeroInstalacion: string;
  razonSocial: string;
  servicio: string;
  clasificacion: string | null;
  activo: string | null;
  alcance: string | null;
  codigoActa: string;
  contacto: string | null;
  direccion: string | null;
  departamento: string | null;
  provincia: string | null;
  rubro: string | null;
  ingeniero: string | null;
  estado: EstadoSolgas;
  /** `AAAA-MM-DD`; `null` si el archivo no la trae (el analista la completa después). */
  fechaLimite: string | null;
  /** `AAAA-MM-DD`. */
  fechaAsignacion: string;
}

export type ValoresFila = Partial<Record<ColumnaAsignados, string | null | undefined>>;

/**
 * Lee una fila con los textos crudos de cada columna. Devuelve la fila normalizada o la lista de
 * problemas (cada uno con la columna).
 */
export function leerFilaAsignado(
  valores: ValoresFila,
): { fila: FilaAsignado; errores: [] } | { fila: null; errores: string[] } {
  const errores: string[] = [];
  const texto = (columna: ColumnaAsignados) => limpiarTexto(valores[columna]);
  const obligatorio = (columna: ColumnaAsignados) => {
    const valor = texto(columna);
    if (valor === null) errores.push(`${COLUMNAS_ASIGNADOS[columna].titulo}: dato obligatorio`);
    return valor;
  };

  const numeroInstalacion = obligatorio('instalacion');
  if (numeroInstalacion !== null) {
    if (/\s/.test(numeroInstalacion) || numeroInstalacion.length > 20) {
      errores.push('Instalación: debe ser un número sin espacios de hasta 20 caracteres');
    }
  }
  const razonSocial = obligatorio('razonSocial');
  const servicio = obligatorio('servicio');

  const actaCruda = texto('codigoActa');
  let codigoActa: string | null = null;
  if (actaCruda === null) {
    errores.push('Cod. Acta: dato obligatorio');
  } else {
    codigoActa = normalizarCodigoActa(actaCruda);
    const error = errorCodigoActa(codigoActa);
    if (error) errores.push(`Cod. Acta: ${error}`);
  }

  const estadoCrudo = texto('estado');
  const estado = leerEstadoSolgas(estadoCrudo);
  if (estadoCrudo === null) errores.push('Estado: dato obligatorio');
  else if (estado === null) {
    errores.push(`Estado: «${estadoCrudo}» no se reconoce (se espera PENDIENTE o STAND_BY)`);
  }

  const fechaAsignacion = leerFechaArchivo(valores.fechaAsignacion);
  if (fechaAsignacion === null) errores.push('Fecha de asignación: dato obligatorio');
  else if (fechaAsignacion === undefined) {
    errores.push('Fecha de asignación: no es una fecha válida (dd/mm/aaaa)');
  }
  const fechaLimite = leerFechaArchivo(valores.fechaLimite);
  if (fechaLimite === undefined) errores.push('Fecha límite: no es una fecha válida (dd/mm/aaaa)');

  if (errores.length > 0) return { fila: null, errores };
  return {
    fila: {
      numeroInstalacion: numeroInstalacion!,
      razonSocial: razonSocial!,
      servicio: servicio!,
      clasificacion: texto('clasificacion'),
      activo: texto('activo'),
      alcance: texto('alcance'),
      codigoActa: codigoActa!,
      contacto: texto('contacto'),
      direccion: texto('direccion'),
      departamento: texto('departamento'),
      provincia: texto('provincia'),
      rubro: texto('rubro'),
      ingeniero: texto('ingeniero'),
      estado: estado!,
      fechaLimite: fechaLimite ?? null,
      fechaAsignacion: fechaAsignacion!,
    },
    errores: [],
  };
}

// ───────────── Diferencias con el servicio existente ─────────────

/**
 * Datos de Solgas del servicio que la importación mantiene al día. Los de CITEC (estado,
 * actividad, programación, ficha…) nunca se tocan. Los catálogos van por su nombre.
 */
export interface DatosSolgasServicio {
  servicioSolgas: string | null;
  clasificacion: string | null;
  alcance: string | null;
  ingenieroSolgas: string | null;
  /** `AAAA-MM-DD`. */
  fechaAsignacion: string | null;
  /** `AAAA-MM-DD`. */
  fechaLimite: string | null;
}

export type CampoImportacion = keyof DatosSolgasServicio;

export const ETIQUETAS_CAMPO_IMPORTACION: Record<CampoImportacion, string> = {
  servicioSolgas: 'Servicio de Solgas',
  clasificacion: 'Clasificación',
  alcance: 'Alcance',
  ingenieroSolgas: 'Ingeniero de Solgas',
  fechaAsignacion: 'Fecha de asignación',
  fechaLimite: 'Fecha límite',
};

/** Un cambio que trae el archivo: se guarda tal cual en el historial (tipo IMPORTACION). */
export interface CambioImportacion {
  campo: CampoImportacion;
  antes: string | null;
  despues: string;
}

const CAMPOS_CATALOGO: readonly CampoImportacion[] = ['servicioSolgas', 'clasificacion', 'alcance'];

/**
 * Qué datos de Solgas cambian. Un dato vacío en el archivo nunca borra el existente (por ejemplo,
 * la fecha límite que completó el analista). Los catálogos se comparan por nombre normalizado.
 */
export function diferenciasServicio(
  actual: DatosSolgasServicio,
  entrante: DatosSolgasServicio,
): CambioImportacion[] {
  const cambios: CambioImportacion[] = [];
  for (const campo of Object.keys(ETIQUETAS_CAMPO_IMPORTACION) as CampoImportacion[]) {
    const nuevo = limpiarTexto(entrante[campo]);
    if (nuevo === null) continue;
    const anterior = limpiarTexto(actual[campo]);
    const iguales =
      anterior !== null &&
      (CAMPOS_CATALOGO.includes(campo)
        ? normalizarNombre(anterior) === normalizarNombre(nuevo)
        : anterior === nuevo);
    if (!iguales) cambios.push({ campo, antes: anterior, despues: nuevo });
  }
  return cambios;
}

/** Datos de Solgas que trae una fila, para comparar con el servicio existente. */
export function datosSolgasDeFila(fila: FilaAsignado): DatosSolgasServicio {
  return {
    servicioSolgas: fila.servicio,
    clasificacion: fila.clasificacion,
    alcance: fila.alcance,
    ingenieroSolgas: fila.ingeniero,
    fechaAsignacion: fila.fechaAsignacion,
    fechaLimite: fila.fechaLimite,
  };
}

// ───────────── Clasificación ─────────────

export type MotivoOmision = 'STAND_BY' | 'SIN_CAMBIOS' | 'ANULADO';

export const ETIQUETAS_OMISION: Record<MotivoOmision, string> = {
  STAND_BY: 'En STAND_BY: no se carga',
  SIN_CAMBIOS: 'Ya existe, sin cambios',
  ANULADO: 'El servicio está anulado: no se modifica',
};

export type ClasificacionFila =
  | { tipo: 'NUEVO' }
  | { tipo: 'ACTUALIZADO'; cambios: CambioImportacion[] }
  | { tipo: 'OMITIDO'; motivo: MotivoOmision }
  | { tipo: 'ERROR'; motivos: string[] };

/**
 * Clasifica una fila ya leída. `existente` es el servicio con el mismo código de acta (si hay);
 * `erroresNuevo` son los problemas que impedirían crearlo (base no reconocible, servicio de
 * Solgas sin mapear…), que solo cuentan si el servicio no existe.
 */
export function clasificarFila(entrada: {
  fila: FilaAsignado;
  existente: { anulado: boolean; datos: DatosSolgasServicio } | null;
  erroresNuevo: readonly string[];
}): ClasificacionFila {
  const { fila, existente, erroresNuevo } = entrada;
  if (fila.estado === 'STAND_BY') return { tipo: 'OMITIDO', motivo: 'STAND_BY' };
  if (existente) {
    if (existente.anulado) return { tipo: 'OMITIDO', motivo: 'ANULADO' };
    const cambios = diferenciasServicio(existente.datos, datosSolgasDeFila(fila));
    return cambios.length === 0
      ? { tipo: 'OMITIDO', motivo: 'SIN_CAMBIOS' }
      : { tipo: 'ACTUALIZADO', cambios };
  }
  if (erroresNuevo.length > 0) return { tipo: 'ERROR', motivos: [...erroresNuevo] };
  return { tipo: 'NUEVO' };
}
