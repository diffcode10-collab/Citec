/**
 * Informe largo del acta de liquidación (REQ-153): las 13 secciones del informe de inspección y
 * mantenimiento que CITEC envía a Solgas. El informe corto (REQ-099) tiene 6 secciones; cuál usa
 * cada acta lo dice la plantilla de su actividad y se puede cambiar en el acta.
 */

// ───────────── Formato ─────────────

export const FORMATOS_INFORME = ['CORTO', 'LARGO'] as const;
export type FormatoInforme = (typeof FORMATOS_INFORME)[number];

export const NOMBRE_FORMATO_INFORME: Record<FormatoInforme, string> = {
  CORTO: 'Corto (6 secciones)',
  LARGO: 'Largo (13 secciones)',
};

// ───────────── Accesorios en redes y equipos ─────────────

export interface DatoElemento {
  clave: string;
  nombre: string;
  maximo: number;
  ayuda?: string;
}

const MARCA: DatoElemento = { clave: 'marca', nombre: 'Marca', maximo: 40 };
const MODELO: DatoElemento = { clave: 'modelo', nombre: 'Modelo', maximo: 40 };
const TIPO: DatoElemento = { clave: 'tipo', nombre: 'Tipo', maximo: 40 };
const SERIE: DatoElemento = { clave: 'serie', nombre: 'Serie', maximo: 40 };
const CODIGO: DatoElemento = { clave: 'codigo', nombre: 'Código', maximo: 40 };
const FABRICACION: DatoElemento = {
  clave: 'fabricacion',
  nombre: 'Mes/año de fabricación',
  maximo: 10,
  ayuda: 'MM/AAAA',
};
const ANIO: DatoElemento = { clave: 'anio', nombre: 'Año de fabricación', maximo: 10 };

const DATOS_RED = [MARCA, SERIE, CODIGO, FABRICACION];

export const PARTES_ELEMENTO = ['RED', 'EQUIPO'] as const;
/** «5. Accesorios en redes» o «6. Equipos de la instalación». */
export type ParteElemento = (typeof PARTES_ELEMENTO)[number];

export interface TipoElemento {
  clave: string;
  nombre: string;
  parte: ParteElemento;
  /** Columnas de su tabla. */
  datos: readonly DatoElemento[];
}

/** Secciones 5 (redes) y 6 (equipos) del informe, en el orden del formato. */
export const ELEMENTOS_INSTALACION = [
  {
    clave: 'LLENADO_TOMA',
    nombre: 'Válvula de llenado (toma desplazada)',
    parte: 'RED',
    datos: DATOS_RED,
  },
  {
    clave: 'RETORNO_TOMA',
    nombre: 'Válvula de retorno (toma desplazada)',
    parte: 'RED',
    datos: DATOS_RED,
  },
  {
    clave: 'ALIVIO_HIDROSTATICO',
    nombre: 'Válvula de alivio hidrostático',
    parte: 'RED',
    datos: DATOS_RED,
  },
  {
    clave: 'REGULADOR_PRIMERA',
    nombre: 'Regulador de primera etapa',
    parte: 'RED',
    datos: DATOS_RED,
  },
  { clave: 'ALIVIO', nombre: 'Válvula de alivio', parte: 'RED', datos: DATOS_RED },
  {
    clave: 'REGULADOR_SEGUNDA',
    nombre: 'Regulador de segunda etapa',
    parte: 'RED',
    datos: DATOS_RED,
  },
  { clave: 'PULL_AWAY', nombre: 'Válvula Pull Away', parte: 'RED', datos: DATOS_RED },
  {
    clave: 'VAPORIZADOR',
    nombre: 'Vaporizador',
    parte: 'EQUIPO',
    datos: [MARCA, TIPO, SERIE, ANIO, { clave: 'capacidad', nombre: 'Capacidad', maximo: 20 }],
  },
  {
    clave: 'QUEMADOR',
    nombre: 'Quemador',
    parte: 'EQUIPO',
    datos: [
      MARCA,
      MODELO,
      TIPO,
      SERIE,
      ANIO,
      { clave: 'capacidad', nombre: 'Capacidad (kW)', maximo: 20 },
    ],
  },
  {
    clave: 'DECANTADOR',
    nombre: 'Decantador',
    parte: 'EQUIPO',
    datos: [
      { clave: 'fabricante', nombre: 'Fabricante', maximo: 40 },
      MODELO,
      TIPO,
      SERIE,
      ANIO,
      { clave: 'capacidad', nombre: 'Capacidad (gal)', maximo: 20 },
    ],
  },
  {
    clave: 'DISPENSADOR',
    nombre: 'Dispensador de gas',
    parte: 'EQUIPO',
    datos: [MARCA, MODELO, SERIE],
  },
  { clave: 'BOMBA', nombre: 'Bomba', parte: 'EQUIPO', datos: [MARCA, MODELO, SERIE] },
  {
    clave: 'TABLERO',
    nombre: 'Tablero',
    parte: 'EQUIPO',
    datos: [{ clave: 'tag', nombre: 'TAG', maximo: 40 }],
  },
  {
    clave: 'ESTABILIZADOR',
    nombre: 'Estabilizador',
    parte: 'EQUIPO',
    datos: [MARCA, MODELO, SERIE],
  },
  { clave: 'DETECTOR', nombre: 'Detector', parte: 'EQUIPO', datos: [MARCA, MODELO, SERIE] },
  {
    clave: 'EXTINTOR',
    nombre: 'Extintor',
    parte: 'EQUIPO',
    datos: [
      MARCA,
      SERIE,
      ANIO,
      {
        clave: 'proximaPrueba',
        nombre: 'Próxima prueba hidrostática',
        maximo: 10,
        ayuda: 'MM/AAAA',
      },
      { clave: 'proximaRecarga', nombre: 'Próxima recarga', maximo: 10, ayuda: 'MM/AAAA' },
    ],
  },
] as const satisfies readonly TipoElemento[];

export type ClaveElemento = (typeof ELEMENTOS_INSTALACION)[number]['clave'];
/** Un accesorio o equipo: el texto de cada columna de su tabla. */
export type Elemento = Record<string, string>;
/** Accesorios en redes y equipos de una instalación, por tipo. */
export type ElementosInstalacion = Partial<Record<ClaveElemento, Elemento[]>>;

export const MAXIMO_ELEMENTOS_POR_TIPO = 30;

export const elementosDeParte = (parte: ParteElemento): readonly TipoElemento[] =>
  ELEMENTOS_INSTALACION.filter((tipo) => tipo.parte === parte);

/**
 * Limpia los elementos venidos de la base o del formulario: solo tipos y datos conocidos, textos
 * recortados y sin filas vacías. Un tipo que llega con la lista vacía se conserva así («no tiene»).
 */
export function normalizarElementos(valor: unknown): ElementosInstalacion {
  const limpio: ElementosInstalacion = {};
  if (!valor || typeof valor !== 'object') return limpio;
  const origen = valor as Record<string, unknown>;
  for (const { clave, datos } of ELEMENTOS_INSTALACION as readonly TipoElemento[]) {
    const filas = origen[clave];
    if (!Array.isArray(filas)) continue;
    limpio[clave as ClaveElemento] = filas
      .map((fila: unknown) => {
        const elemento: Elemento = {};
        if (!fila || typeof fila !== 'object') return elemento;
        for (const { clave: dato, maximo } of datos) {
          const texto = (fila as Record<string, unknown>)[dato];
          if (typeof texto === 'string' && texto.trim()) {
            elemento[dato] = texto.trim().slice(0, maximo);
          }
        }
        return elemento;
      })
      .filter((elemento) => Object.keys(elemento).length > 0)
      .slice(0, MAXIMO_ELEMENTOS_POR_TIPO);
  }
  return limpio;
}

/**
 * Elementos que imprime el acta: los de la instalación, salvo los tipos que el acta corrigió, que
 * mandan completos. Cada tipo sale siempre, aunque sea vacío.
 */
export function elementosDelActa(
  deInstalacion: ElementosInstalacion,
  delActa: ElementosInstalacion,
): Record<ClaveElemento, Elemento[]> {
  return Object.fromEntries(
    ELEMENTOS_INSTALACION.map(({ clave }) => [clave, delActa[clave] ?? deInstalacion[clave] ?? []]),
  ) as Record<ClaveElemento, Elemento[]>;
}

// ───────────── Recomendaciones y observaciones ─────────────

/** Puntos 13.1 a 13.4 del informe; el 13.5 es la tabla de equipos. */
export const ZONAS_OBSERVACION = [
  { clave: 'CLIENTE', nombre: 'Observaciones al cliente' },
  { clave: 'LLENADO_RETORNO', nombre: 'Observaciones en red de llenado y retorno' },
  { clave: 'TANQUES', nombre: 'Observaciones en zona de tanque' },
  { clave: 'CONSUMO', nombre: 'Observaciones en red de consumo' },
] as const;
export type ZonaObservacion = (typeof ZONAS_OBSERVACION)[number]['clave'];

export type Observaciones = Partial<Record<ZonaObservacion, string[]>>;
export type ObservacionesEquipos = Partial<Record<ClaveElemento, string>>;

export const MAXIMO_LINEAS_INFORME = 40;
export const LARGO_LINEA_INFORME = 600;
export const LARGO_OBSERVACION_EQUIPO = 300;

/** Lo que se imprime cuando no hay nada que recomendar u observar. */
export const SIN_OBSERVACIONES = 'NINGUNA';

/** Observación de un equipo: sin texto, «NINGUNA» si la instalación lo tiene y si no «NO APLICA». */
export function observacionDeEquipo(texto: string | undefined, hayEquipo: boolean): string {
  return texto?.trim() || (hayEquipo ? SIN_OBSERVACIONES : 'NO APLICA');
}

// ───────────── Secciones de fotos ─────────────

export const SECCIONES_FOTO = ['ESTABLECIMIENTO', 'ELEMENTOS', 'TRABAJOS', 'INSTALACION'] as const;
export type SeccionFoto = (typeof SECCIONES_FOTO)[number];
/** Donde va un grupo de fotos si nadie dice otra cosa (los trabajos de la app, los hechos a mano). */
export const SECCION_FOTO_POR_DEFECTO: SeccionFoto = 'TRABAJOS';

export const NOMBRE_SECCION_FOTO: Record<SeccionFoto, string> = {
  ESTABLECIMIENTO: '7. Establecimiento',
  ELEMENTOS: '8. Elementos',
  TRABAJOS: '9. Trabajos realizados',
  INSTALACION: '10. Instalación',
};

/** Títulos con que salen impresas. */
export const TITULO_SECCION_FOTO: Record<SeccionFoto, string> = {
  ESTABLECIMIENTO: '7. EVIDENCIA FOTOGRÁFICA (DEL ESTABLECIMIENTO)',
  ELEMENTOS: '8. EVIDENCIA FOTOGRÁFICA DE ELEMENTOS DE LA INSTALACIÓN',
  TRABAJOS: '9. EVIDENCIA FOTOGRÁFICA (MANTENIMIENTO REALIZADO)',
  INSTALACION: '10. EVIDENCIA FOTOGRÁFICA DE LA INSTALACIÓN',
};

/** Por qué un elemento no lleva foto. */
export const MOTIVOS_SIN_FOTO = ['NO_CUENTA', 'INACCESIBLE'] as const;
export type MotivoSinFoto = (typeof MOTIVOS_SIN_FOTO)[number];

export const NOMBRE_MOTIVO_SIN_FOTO: Record<MotivoSinFoto, string> = {
  NO_CUENTA: 'No cuenta con dicho elemento',
  INACCESIBLE: 'Elemento inaccesible',
};

// ───────────── Reparto en hojas ─────────────

/** Lo que se imprime en una hoja de fotos, de arriba abajo. */
export type BloqueDeHoja<T> =
  { tipo: 'SECCION' | 'SUBSECCION' | 'TITULO' | 'NOTA'; texto: string } | { tipo: 'FOTO'; foto: T };

export interface ElementoDeFotos<T> {
  /** Títulos de sección que se abren justo antes de este elemento. */
  encabezados: readonly { tipo: 'SECCION' | 'SUBSECCION'; texto: string }[];
  titulo: string | null;
  /** «*NO CUENTA CON DICHO ELEMENTO», en vez de la foto. */
  nota: string | null;
  fotos: readonly T[];
}

/** Alto útil de una hoja A4 bajo el logo, en milímetros, con un margen por los textos largos. */
const ALTO_HOJA = 256;
const ALTO_FOTO = 109;
const LETRAS_POR_LINEA = 85;
const ALTO_LINEA = 4;

function altoDeBloque(bloque: BloqueDeHoja<unknown>): number {
  if (bloque.tipo === 'FOTO') return ALTO_FOTO;
  const lineas = Math.max(Math.ceil(bloque.texto.length / LETRAS_POR_LINEA), 1) * ALTO_LINEA;
  return lineas + (bloque.tipo === 'SECCION' || bloque.tipo === 'SUBSECCION' ? 7 : 3);
}

/**
 * Reparte los elementos en hojas de a lo más dos fotos. Un elemento no se parte entre dos hojas
 * (el antes y el después quedan juntos), salvo que tenga más de dos fotos; los que no llevan foto
 * comparten hoja mientras quepan.
 */
export function repartirEnHojas<T>(elementos: readonly ElementoDeFotos<T>[]): BloqueDeHoja<T>[][] {
  const hojas: BloqueDeHoja<T>[][] = [];
  let libre = 0;
  const poner = (bloques: BloqueDeHoja<T>[]) => {
    const alto = bloques.reduce((suma, bloque) => suma + altoDeBloque(bloque), 0);
    if (hojas.length === 0 || alto > libre) {
      hojas.push([]);
      libre = ALTO_HOJA;
    }
    hojas.at(-1)!.push(...bloques);
    libre -= alto;
  };
  for (const { encabezados, titulo, nota, fotos } of elementos) {
    const cabecera: BloqueDeHoja<T>[] = [
      ...encabezados,
      ...(titulo ? [{ tipo: 'TITULO' as const, texto: titulo }] : []),
    ];
    const deFotos = (desde: number) =>
      fotos.slice(desde, desde + 2).map((foto) => ({ tipo: 'FOTO' as const, foto }));
    poner([...cabecera, ...deFotos(0), ...(nota ? [{ tipo: 'NOTA' as const, texto: nota }] : [])]);
    for (let desde = 2; desde < fotos.length; desde += 2) poner(deFotos(desde));
  }
  return hojas;
}
