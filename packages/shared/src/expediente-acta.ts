/**
 * Expediente del acta de liquidación que CITEC envía a Solgas (REQ-099).
 *
 * El expediente tiene tres partes que arma el sistema (carátula, cotización e informe técnico) y
 * dos que se adjuntan (anexos escaneados y legajo del profesional). Cada dato se llena solo con lo
 * que el sistema ya sabe y se puede corregir a mano; lo que queda vacío se sombrea.
 */

// ───────────── Campos de texto ─────────────

export type ParteExpediente = 'CARATULA' | 'COTIZACION' | 'INFORME';

export interface CampoExpediente {
  clave: string;
  etiqueta: string;
  parte: ParteExpediente;
  maximo: number;
  /** Los opcionales no se sombrean cuando están vacíos (los llena Solgas o no siempre aplican). */
  opcional?: boolean;
  ayuda?: string;
}

export const CAMPOS_EXPEDIENTE = [
  // Carátula
  {
    clave: 'fechaEmision',
    etiqueta: 'Fecha de emisión',
    parte: 'CARATULA',
    maximo: 10,
    ayuda: 'DD/MM/AAAA',
  },
  { clave: 'ingSolicitante', etiqueta: 'Ing. solicitante', parte: 'CARATULA', maximo: 120 },
  {
    clave: 'tipoInstalacion',
    etiqueta: 'Tipo de instalación (DC, SI o CA)',
    parte: 'CARATULA',
    maximo: 2,
  },
  { clave: 'numeroInstalacion', etiqueta: 'N.° de instalación', parte: 'CARATULA', maximo: 40 },
  { clave: 'ot', etiqueta: 'OT', parte: 'CARATULA', maximo: 40 },
  {
    clave: 'centroCosto',
    etiqueta: 'Centro de costo',
    parte: 'CARATULA',
    maximo: 40,
    opcional: true,
  },
  { clave: 'clienteFacturar', etiqueta: 'Cliente a facturar', parte: 'CARATULA', maximo: 160 },
  { clave: 'clienteAtendido', etiqueta: 'Cliente atendido', parte: 'CARATULA', maximo: 200 },
  { clave: 'direccionDistrito', etiqueta: 'Dirección / distrito', parte: 'CARATULA', maximo: 400 },
  { clave: 'contactoNombre', etiqueta: 'Persona de contacto', parte: 'CARATULA', maximo: 120 },
  {
    clave: 'contactoCorreo',
    etiqueta: 'Correo del contacto',
    parte: 'CARATULA',
    maximo: 120,
    opcional: true,
  },
  {
    clave: 'contactoTelefono',
    etiqueta: 'Teléfono del contacto',
    parte: 'CARATULA',
    maximo: 60,
    opcional: true,
  },
  { clave: 'descripcionItem', etiqueta: 'Descripción del trabajo', parte: 'CARATULA', maximo: 300 },
  {
    clave: 'otrosDocumentos',
    etiqueta: 'Otros documentos de sustento',
    parte: 'CARATULA',
    maximo: 80,
    opcional: true,
  },
  {
    clave: 'numeroAfiGasto',
    etiqueta: 'N.° de AFI / gasto',
    parte: 'CARATULA',
    maximo: 40,
    opcional: true,
  },
  {
    clave: 'tipoTrabajo',
    etiqueta: 'Tipo de trabajo',
    parte: 'CARATULA',
    maximo: 120,
    opcional: true,
  },
  { clave: 'solped', etiqueta: 'Solped', parte: 'CARATULA', maximo: 40, opcional: true },
  {
    clave: 'ordenCompra',
    etiqueta: 'Orden de compra',
    parte: 'CARATULA',
    maximo: 40,
    opcional: true,
  },
  {
    clave: 'hojaEntrada',
    etiqueta: 'Hoja de entrada',
    parte: 'CARATULA',
    maximo: 40,
    opcional: true,
  },
  // Cotización
  { clave: 'cotCliente', etiqueta: 'Cliente', parte: 'COTIZACION', maximo: 120 },
  { clave: 'cotArea', etiqueta: 'Área', parte: 'COTIZACION', maximo: 60 },
  { clave: 'cotContacto', etiqueta: 'Contacto', parte: 'COTIZACION', maximo: 120 },
  { clave: 'cotTelefono', etiqueta: 'Teléfono', parte: 'COTIZACION', maximo: 60, opcional: true },
  { clave: 'cotCorreo', etiqueta: 'Correo', parte: 'COTIZACION', maximo: 120, opcional: true },
  { clave: 'numeroCotizacion', etiqueta: 'N.° de cotización', parte: 'COTIZACION', maximo: 40 },
  {
    clave: 'fechaCotizacion',
    etiqueta: 'Fecha de la cotización',
    parte: 'COTIZACION',
    maximo: 10,
    ayuda: 'DD/MM/AAAA',
  },
  {
    clave: 'notaCotizacion',
    etiqueta: 'Nota al pie',
    parte: 'COTIZACION',
    maximo: 400,
    opcional: true,
  },
  // Informe
  { clave: 'tituloInforme', etiqueta: 'Título del informe', parte: 'INFORME', maximo: 200 },
  { clave: 'fechaEjecucion', etiqueta: 'Fecha de ejecución', parte: 'INFORME', maximo: 40 },
  { clave: 'direccion', etiqueta: 'Dirección', parte: 'INFORME', maximo: 300 },
  { clave: 'ruc', etiqueta: 'RUC o DNI del cliente', parte: 'INFORME', maximo: 15 },
  { clave: 'distrito', etiqueta: 'Distrito', parte: 'INFORME', maximo: 80 },
  { clave: 'departamento', etiqueta: 'Departamento', parte: 'INFORME', maximo: 80 },
  { clave: 'coordenadas', etiqueta: 'Coordenadas', parte: 'INFORME', maximo: 80 },
  {
    clave: 'tipoInstalacionInforme',
    etiqueta: 'Tipo de instalación',
    parte: 'INFORME',
    maximo: 40,
  },
] as const satisfies readonly CampoExpediente[];

export type ClaveCampoExpediente = (typeof CAMPOS_EXPEDIENTE)[number]['clave'];

export const CLAVES_CAMPO_EXPEDIENTE: readonly string[] = CAMPOS_EXPEDIENTE.map((c) => c.clave);

/** Valor de un campo: el corregido a mano manda sobre el que llena el sistema. */
export function valorDelCampo(
  automatico: string | null | undefined,
  manual: string | null | undefined,
): string {
  if (manual !== undefined && manual !== null) return manual.trim();
  return (automatico ?? '').trim();
}

// ───────────── Tipos de instalación ─────────────

/** Siglas de la carátula: doméstico-comercial, sistema industrial y canalizado. */
export const TIPOS_INSTALACION_ACTA = ['DC', 'SI', 'CA'] as const;

/** Casillas del punto 2 del informe, agrupadas como en el formato. */
export const TIPOS_INSTALACION_INFORME = [
  { grupo: 'DOMÉSTICO', opciones: ['Doméstico', 'Comercio'] },
  { grupo: 'INDUSTRIAL', opciones: ['Industrial', 'Agroindustrial', 'Minera', 'Avícola'] },
  { grupo: 'CANALIZADO', opciones: ['Residencial', 'Comercial'] },
] as const;

const sinTildes = (texto: string) =>
  texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

/** Opción del informe que corresponde a un texto libre (el rubro de la instalación), o `null`. */
export function opcionTipoInstalacion(texto: string | null | undefined): string | null {
  if (!texto) return null;
  const buscado = sinTildes(texto);
  for (const { opciones } of TIPOS_INSTALACION_INFORME) {
    for (const opcion of opciones) if (sinTildes(opcion) === buscado) return opcion;
  }
  return null;
}

// ───────────── Documentos de sustento ─────────────

/** Los 16 documentos de sustento de la carátula, en el orden del formato de Solgas. */
export const DOCUMENTOS_SUSTENTO_ACTA = [
  { numero: 1, nombre: 'O/S de Solgas / código de atención' },
  { numero: 2, nombre: 'Presupuesto / Cotización' },
  { numero: 3, nombre: 'Informe de Inspección' },
  { numero: 4, nombre: 'Inf. de consideraciones Normativas' },
  { numero: 5, nombre: 'Memoria fotográfica' },
  { numero: 6, nombre: 'Fotografías acceso de la grúa' },
  { numero: 7, nombre: 'Isométrico' },
  { numero: 8, nombre: 'Constancia de Capacitación' },
  { numero: 9, nombre: 'Acta de entrega operativa' },
  { numero: 10, nombre: 'Declaración Jurada' },
  { numero: 11, nombre: 'Acta de Pruebas de hermeticidad' },
  { numero: 12, nombre: 'Ficha de Registro' },
  { numero: 13, nombre: 'Guía de Remisión' },
  { numero: 14, nombre: 'Pantalla de Osinergmin (Reg. Hidrocarb.)' },
  { numero: 15, nombre: 'Excel de actualización de datos' },
  { numero: 16, nombre: 'Otros' },
] as const;

export const TIPOS_ANEXO = [
  'ENTREGA_OPERATIVA',
  'PSSR',
  'SUSTENTO_ECONOMICO',
  'INFORME_INSPECCION',
  'CONSIDERACIONES_NORMATIVAS',
  'HERMETICIDAD',
  'SEGURIDAD',
  'OTRO',
] as const;
export type TipoAnexo = (typeof TIPOS_ANEXO)[number];

export const NOMBRE_TIPO_ANEXO: Record<TipoAnexo, string> = {
  ENTREGA_OPERATIVA: 'Acta de entrega operativa',
  PSSR: 'PSSR: revisión de seguridad previa al arranque',
  SUSTENTO_ECONOMICO: 'Sustento económico de la cotización',
  INFORME_INSPECCION: 'Informe de inspección',
  CONSIDERACIONES_NORMATIVAS: 'Informe de consideraciones normativas',
  HERMETICIDAD: 'Acta de prueba de hermeticidad',
  SEGURIDAD: 'Documentos de seguridad (AUM, charla, permiso de trabajo)',
  OTRO: 'Otro documento',
};

/** Casilla de la carátula que marca cada anexo (número de `DOCUMENTOS_SUSTENTO_ACTA`). */
export const SUSTENTO_DE_ANEXO: Record<TipoAnexo, number> = {
  ENTREGA_OPERATIVA: 9,
  PSSR: 16,
  SUSTENTO_ECONOMICO: 2, // es parte de la cotización
  INFORME_INSPECCION: 3,
  CONSIDERACIONES_NORMATIVAS: 4,
  HERMETICIDAD: 11,
  SEGURIDAD: 16,
  OTRO: 16,
};

/** El sustento económico acompaña a la cotización; los demás anexos van después del informe. */
export function vaTrasLaCotizacion(tipo: TipoAnexo): boolean {
  return tipo === 'SUSTENTO_ECONOMICO';
}

export interface ContenidoParaSustentos {
  fotos: number;
  anexos: readonly TipoAnexo[];
}

/**
 * Marcas («X») de los documentos de sustento. El sistema marca lo que el expediente ya trae: la
 * cotización (siempre), la memoria fotográfica (si hay fotos) y la casilla de cada anexo subido
 * (`SUSTENTO_DE_ANEXO`). Lo que el usuario marque o desmarque a mano manda.
 */
export function marcasDeSustento(
  contenido: ContenidoParaSustentos,
  manual: Readonly<Record<string, boolean>> = {},
): { numero: number; nombre: string; automatico: boolean; marcado: boolean }[] {
  const automaticos = new Set<number>([2]);
  if (contenido.fotos > 0) automaticos.add(5);
  for (const tipo of contenido.anexos) automaticos.add(SUSTENTO_DE_ANEXO[tipo]);
  return DOCUMENTOS_SUSTENTO_ACTA.map(({ numero, nombre }) => {
    const automatico = automaticos.has(numero);
    const elegido = manual[String(numero)];
    return { numero, nombre, automatico, marcado: elegido ?? automatico };
  });
}

// ───────────── Cotización ─────────────

/** Grupos de la cotización, con el modelo que usa el cliente. */
export const GRUPOS_COTIZACION = ['MATERIALES', 'MANO_OBRA', 'FACILIDADES', 'ACTIVIDADES'] as const;
export type GrupoCotizacion = (typeof GRUPOS_COTIZACION)[number];

export const TITULO_GRUPO_COTIZACION: Record<GrupoCotizacion, string> = {
  MATERIALES: 'MATERIALES',
  MANO_OBRA: 'MANO DE OBRA',
  FACILIDADES: 'FACILIDADES',
  ACTIVIDADES: 'ACTIVIDADES RECURRENTES',
};

export function esGrupoCotizacion(valor: unknown): valor is GrupoCotizacion {
  return GRUPOS_COTIZACION.includes(valor as GrupoCotizacion);
}

/**
 * Grupo de la cotización al que va una línea de la valorización según su sección: suministros a
 * materiales, B.1 a mano de obra, la movilización y los otros de B.3 a facilidades, y las partidas
 * del contrato (B.2) y la grúa a actividades recurrentes.
 */
export function grupoCotizacion(seccion: string): GrupoCotizacion {
  switch (seccion) {
    case 'SUMINISTRO':
      return 'MATERIALES';
    case 'MANO_OBRA':
      return 'MANO_OBRA';
    case 'FACILIDAD':
    case 'OTRO':
      return 'FACILIDADES';
    default:
      return 'ACTIVIDADES';
  }
}

/** Marca que lleva la línea de la cotización a la que se refiere la nota al pie. */
export const MARCA_NOTA_COTIZACION = '( * )';

// ───────────── Rotación ─────────────

/** Código de servicio de Solgas de la rotación de tanque. */
export const CODIGO_SERVICIO_ROTACION = 'ROT';

/** En una rotación el acta lleva dos tanques: el que se retira y el que se instala. */
export type RolTanque = 'RETIRADO' | 'NUEVO';

export const NOMBRE_ROL_TANQUE: Record<RolTanque, string> = {
  RETIRADO: 'Retirado',
  NUEVO: 'Nuevo',
};

/** Textos que una conclusión reemplaza por la serie de cada tanque. */
export const COMODINES_ROTACION = { RETIRADO: '{retirado}', NUEVO: '{nuevo}' } as const;

/**
 * Pone la serie de los tanques en una conclusión de rotación: «del tanque {retirado}» queda «del
 * tanque de serie T-001». Sin serie todavía, queda «del tanque retirado».
 */
export function conSeriesDeRotacion(
  texto: string,
  series: Partial<Record<RolTanque, string | null>>,
): string {
  const palabra = (rol: RolTanque) => {
    const serie = series[rol]?.trim();
    return serie ? `de serie ${serie}` : NOMBRE_ROL_TANQUE[rol].toLowerCase();
  };
  return texto
    .replaceAll(COMODINES_ROTACION.RETIRADO, palabra('RETIRADO'))
    .replaceAll(COMODINES_ROTACION.NUEVO, palabra('NUEVO'));
}

// ───────────── Accesorios del tanque ─────────────

/** Columnas del punto 4 del informe («Accesorios de los tanques»). */
export const ACCESORIOS_TANQUE = [
  { clave: 'LLENADO', nombre: 'Válvula de llenado' },
  { clave: 'MEDIDOR', nombre: 'Medidor de porcentaje' },
  { clave: 'SEGURIDAD', nombre: 'Válvula de seguridad' },
  { clave: 'DRENAJE', nombre: 'Válvula de drenaje' },
  { clave: 'MULTIVALVULA', nombre: 'Multiválvula' },
  { clave: 'EXCESO_RETORNO', nombre: 'Válvula exceso de flujo (retorno)' },
  { clave: 'EXCESO_BYPASS', nombre: 'Válvula exceso de flujo (bypass)' },
  { clave: 'VAL_3', nombre: 'Val 3' },
] as const;
export type ClaveAccesorio = (typeof ACCESORIOS_TANQUE)[number]['clave'];

/** Filas del punto 4: lo que se anota de cada accesorio. */
export const DATOS_ACCESORIO = [
  { clave: 'marca', nombre: 'Marca', maximo: 40 },
  { clave: 'codigo', nombre: 'Código', maximo: 40 },
  { clave: 'serie', nombre: 'Serie', maximo: 40 },
  { clave: 'fabricacion', nombre: 'Mes/año de fabricación', maximo: 10 },
] as const;
export type DatoAccesorio = (typeof DATOS_ACCESORIO)[number]['clave'];

export type Accesorio = Partial<Record<DatoAccesorio, string>>;
export type AccesoriosTanque = Partial<Record<ClaveAccesorio, Accesorio>>;

/**
 * Limpia un mapa de accesorios venido de la base o del formulario: solo claves conocidas, textos
 * recortados y sin entradas vacías.
 */
export function normalizarAccesorios(valor: unknown): AccesoriosTanque {
  const limpio: AccesoriosTanque = {};
  if (!valor || typeof valor !== 'object') return limpio;
  const origen = valor as Record<string, unknown>;
  for (const { clave } of ACCESORIOS_TANQUE) {
    const accesorio = origen[clave];
    if (!accesorio || typeof accesorio !== 'object') continue;
    const datos: Accesorio = {};
    for (const { clave: dato, maximo } of DATOS_ACCESORIO) {
      const texto = (accesorio as Record<string, unknown>)[dato];
      if (typeof texto === 'string' && texto.trim()) datos[dato] = texto.trim().slice(0, maximo);
    }
    if (Object.keys(datos).length > 0) limpio[clave] = datos;
  }
  return limpio;
}

/** Accesorios que imprime el acta: los corregidos en el acta mandan, dato por dato. */
export function accesoriosDelActa(
  delTanque: AccesoriosTanque,
  delActa: AccesoriosTanque | undefined,
): AccesoriosTanque {
  if (!delActa) return delTanque;
  const resultado: AccesoriosTanque = {};
  for (const { clave } of ACCESORIOS_TANQUE) {
    const mezcla = { ...delTanque[clave], ...delActa[clave] };
    if (Object.keys(mezcla).length > 0) resultado[clave] = mezcla;
  }
  return resultado;
}

// ───────────── Fotos ─────────────

/** Fotos por hoja del informe: normalmente el antes y el después. */
export const FOTOS_POR_HOJA = 2;
/**
 * Topes del expediente (REQ-149). Un preventivo de 8 tanques lleva unas 230 fotos y la plantilla de
 * mantenimiento pide 21 por tanque más 34 generales: 400 fotos alcanzan para 17 tanques.
 */
export const MAXIMO_FOTOS_EXPEDIENTE = 400;
/** Grupos de fotos (casilleros de la plantilla y grupos a mano) por expediente. */
export const MAXIMO_GRUPOS_EXPEDIENTE = 300;
/** Largo de lo que se escribe al pie de una foto: unas cuatro líneas en el informe. */
export const MAXIMO_DESCRIPCION_FOTO = 500;

export interface GrupoDeFotos<T> {
  descripcion: string;
  fotos: readonly T[];
}

export interface HojaDeFotos<T> {
  /** Descripción del grupo; solo en la primera hoja de cada grupo. */
  descripcion: string | null;
  fotos: T[];
}

/** Reparte las fotos de cada grupo en hojas de a lo más dos. Un grupo sin fotos no ocupa hoja. */
export function hojasDeFotos<T>(grupos: readonly GrupoDeFotos<T>[]): HojaDeFotos<T>[] {
  const hojas: HojaDeFotos<T>[] = [];
  for (const grupo of grupos) {
    for (let i = 0; i < grupo.fotos.length; i += FOTOS_POR_HOJA) {
      hojas.push({
        descripcion: i === 0 ? grupo.descripcion : null,
        fotos: grupo.fotos.slice(i, i + FOTOS_POR_HOJA),
      });
    }
  }
  return hojas;
}

// ───────────── Conclusiones ─────────────

export const CONCLUSION_APERTURA =
  'Se realizó la inspección visual de la instalación de GLP a intervenir, verificando las condiciones iniciales del tanque, accesorios y conexiones.';
export const CONCLUSION_CIERRE =
  'Finalmente, se verificaron las condiciones de la instalación y se dejó el área ordenada y operativa.';

export interface ActividadParaConclusion {
  descripcion: string;
  /** «Frase para la conclusión» de la partida en el maestro; vacía si aún no se escribió. */
  frase: string | null | undefined;
}

export interface ConclusionPropuesta {
  texto: string;
  /** `true` si la actividad no tiene frase: el texto es provisional y hay que redactarlo. */
  pendiente: boolean;
}

const conPunto = (texto: string) => (/[.!?]$/.test(texto) ? texto : `${texto}.`);

/**
 * Propone las conclusiones del informe sin IA: la frase de apertura, la frase de cada actividad
 * valorizada (en el orden de la valorización y sin repetir) y la frase de cierre. La actividad sin
 * frase entra como «Se realizó: …» y queda marcada como pendiente.
 */
export function proponerConclusiones(
  actividades: readonly ActividadParaConclusion[],
): ConclusionPropuesta[] {
  const propuesta: ConclusionPropuesta[] = [{ texto: CONCLUSION_APERTURA, pendiente: false }];
  const vistas = new Set<string>();
  for (const actividad of actividades) {
    const frase = actividad.frase?.trim();
    const descripcion = actividad.descripcion.trim();
    if (!frase && !descripcion) continue;
    const texto = frase ? conPunto(frase) : conPunto(`Se realizó: ${descripcion.toLowerCase()}`);
    const clave = sinTildes(texto);
    if (vistas.has(clave)) continue;
    vistas.add(clave);
    propuesta.push({ texto, pendiente: !frase });
  }
  propuesta.push({ texto: CONCLUSION_CIERRE, pendiente: false });
  return propuesta;
}

// ───────────── Estado y faltantes ─────────────

export const ESTADOS_EXPEDIENTE = ['SIN_EMPEZAR', 'EN_ARMADO', 'GENERADO', 'ENVIADO'] as const;
export type EstadoExpediente = (typeof ESTADOS_EXPEDIENTE)[number];

export const NOMBRE_ESTADO_EXPEDIENTE: Record<EstadoExpediente, string> = {
  SIN_EMPEZAR: 'Sin empezar',
  EN_ARMADO: 'En armado',
  GENERADO: 'Generado',
  ENVIADO: 'Enviado',
};

/**
 * Estado del expediente: enviado si ya se registró la fecha de envío a Solgas; generado si el
 * último PDF es posterior al último cambio; en armado si se empezó; si no, sin empezar.
 */
export function estadoExpediente(expediente: {
  existe: boolean;
  actualizadoEn?: Date | null;
  ultimaVersionEn?: Date | null;
  enviadoEn?: Date | null;
}): EstadoExpediente {
  if (expediente.enviadoEn) return 'ENVIADO';
  if (!expediente.existe) return 'SIN_EMPEZAR';
  const { ultimaVersionEn, actualizadoEn } = expediente;
  if (ultimaVersionEn && (!actualizadoEn || ultimaVersionEn >= actualizadoEn)) return 'GENERADO';
  return 'EN_ARMADO';
}

const FORMATO_DIA = /^(\d{2})\/(\d{2})\/(\d{4})$/;

/** Separa `DD/MM/AAAA` en día, mes y año para las casillas de la carátula; `null` si no es fecha. */
export function partesDeFecha(texto: string): { dia: string; mes: string; anio: string } | null {
  const partes = FORMATO_DIA.exec(texto.trim());
  if (!partes) return null;
  const [, dia, mes, anio] = partes as unknown as [string, string, string, string];
  const fecha = new Date(Date.UTC(Number(anio), Number(mes) - 1, Number(dia)));
  if (fecha.getUTCDate() !== Number(dia) || fecha.getUTCMonth() !== Number(mes) - 1) return null;
  return { dia, mes, anio };
}
