import {
  accesoriosDelActa,
  CAMPOS_EXPEDIENTE,
  entraEnActa,
  casilleroCompleto,
  casillerosDePlantilla,
  claveCasillero,
  CODIGO_SERVICIO_ROTACION,
  conSeriesDeRotacion,
  elementosDelActa,
  elementosDeParte,
  estadoExpediente,
  faltaEnCasillero,
  grupoCotizacion,
  GRUPOS_COTIZACION,
  leerCodigoActa,
  MARCA_NOTA_COTIZACION,
  marcasDeSustento,
  normalizarAccesorios,
  normalizarElementos,
  opcionTipoInstalacion,
  proponerConclusiones,
  TITULO_GRUPO_COTIZACION,
  valorDelCampo,
  type AccesoriosTanque,
  type CampoExpediente,
  type ClaveCampoExpediente,
  type ClaveElemento,
  type Elemento,
  type FormatoInforme,
  type ItemDePlantilla,
  type ModoCasillero,
  type ModoItemInforme,
  type MotivoSinFoto,
  type Observaciones,
  type ObservacionesEquipos,
  type SeccionFoto,
  type ConclusionPropuesta,
  type EstadoExpediente,
  type GrupoCotizacion,
  type ParteExpediente,
  type RolTanque,
  type TipoAnexo,
  ubicacionDeFoto,
  type UbicacionDeFoto,
} from '@citec/shared';
import { cantidad, D, dia, diaLima, numero, redondear, sumar } from '../documentos/formato.js';
import { Prisma } from '../generated/prisma/client.js';
import { leerDatos, TANQUE_POR_ESCRIBIR, type DatosExpediente } from './esquemas.js';

/**
 * Modelo del expediente del acta de liquidación (REQ-099).
 *
 * Cada dato tiene un valor automático (lo que el sistema sabe del servicio, la instalación, el
 * tanque y la valorización FINAL) y, si el usuario lo corrigió en el acta, un valor manual que
 * manda. Los montos no se corrigen aquí: salen congelados de la valorización FINAL.
 */

const seleccionTanque = {
  id: true,
  serie: true,
  capacidadGal: true,
  anioFabricacion: true,
  fabricante: true,
  accesorios: true,
  tipo: { select: { nombre: true } },
} as const satisfies Prisma.TanqueSelect;

export const seleccionFirmante = {
  id: true,
  nombre: true,
  cargo: true,
  documento: true,
  colegiatura: true,
  telefono: true,
  correo: true,
  activo: true,
  firmaArchivoId: true,
} as const satisfies Prisma.FirmanteSelect;

const seleccionArchivo = { id: true, nombreOriginal: true, mime: true } as const;

export const seleccionExpediente = {
  id: true,
  baseId: true,
  codigoActa: true,
  estado: true,
  anuladoEn: true,
  inicioReal: true,
  culminadoEn: true,
  fechaProgramada: true,
  ingenieroSolgas: true,
  base: { select: { codigo: true, nombre: true } },
  actividad: {
    select: {
      nombre: true,
      codigoServicio: { select: { codigo: true } },
      plantillaInforme: {
        select: {
          id: true,
          nombre: true,
          titulo: true,
          formato: true,
          conclusiones: true,
          activo: true,
          items: {
            where: { retiradoEn: null },
            orderBy: [{ orden: 'asc' }, { id: 'asc' }],
            select: {
              id: true,
              descripcion: true,
              modo: true,
              fotosMinimas: true,
              porTanque: true,
              obligatorio: true,
              seccion: true,
            },
          },
        },
      },
    },
  },
  tanque: { select: seleccionTanque },
  instalacion: {
    select: {
      id: true,
      numero: true,
      razonSocial: true,
      direccion: true,
      distrito: true,
      departamento: true,
      latitud: true,
      longitud: true,
      contactoNombre: true,
      contactoTelefono: true,
      contactoCorreo: true,
      ruc: true,
      elementos: true,
      tipo: { select: { codigo: true } },
      rubro: { select: { nombre: true } },
      tanques: { where: { activo: true }, select: seleccionTanque, orderBy: { serie: 'asc' } },
    },
  },
  controlSolgas: {
    select: {
      fechaEnvio: true,
      numeroAfiGasto: true,
      tipoTrabajo: true,
      solped: true,
      ordenCompra: true,
      hes: true,
    },
  },
  versiones: {
    where: { estado: 'FINAL' },
    orderBy: { numero: 'desc' },
    take: 1,
    select: {
      id: true,
      numero: true,
      numeroCotizacion: true,
      tipoCambio: true,
      fechaTipoCambio: true,
      recargoPorcentaje: true,
      ingresoUsd: true,
      validadoEn: true,
      lineas: {
        orderBy: [{ orden: 'asc' }, { id: 'asc' }],
        select: {
          id: true,
          seccion: true,
          descripcion: true,
          unidad: true,
          cantidad: true,
          moneda: true,
          precioUnitario: true,
          cobrable: true,
          realizada: true,
          aplicaRecargo: true,
          ingresoUsd: true,
          partida: { select: { id: true, codigo: true, contractual: true, fraseConclusion: true } },
          material: { select: { codigo: true } },
        },
      },
    },
  },
  expedienteActa: {
    select: {
      id: true,
      datos: true,
      incluirLegajo: true,
      creadoEn: true,
      actualizadoEn: true,
      responsable: { select: seleccionFirmante },
      cotizador: { select: seleccionFirmante },
      ingeniero: {
        select: {
          ...seleccionFirmante,
          documentos: {
            where: { retiradoEn: null },
            orderBy: [{ orden: 'asc' }, { id: 'asc' }],
            select: { id: true, titulo: true, vence: true, archivo: { select: seleccionArchivo } },
          },
        },
      },
      // También los retirados: un casillero de plantilla retirado no se vuelve a crear.
      grupos: {
        orderBy: [{ orden: 'asc' }, { id: 'asc' }],
        select: {
          id: true,
          descripcion: true,
          retiradoEn: true,
          tanqueId: true,
          plantillaItemId: true,
          modo: true,
          fotosMinimas: true,
          obligatorio: true,
          verificado: true,
          operacionCampoId: true,
          seccion: true,
          sinFoto: true,
          fotos: {
            where: { retiradoEn: null },
            orderBy: [{ orden: 'asc' }, { id: 'asc' }],
            select: {
              id: true,
              titulo: true,
              descripcion: true,
              archivo: {
                select: { ...seleccionArchivo, subidoPor: { select: { nombre: true } } },
              },
              operacionCampoId: true,
              tomadaEn: true,
              latitud: true,
              longitud: true,
            },
          },
        },
      },
      adjuntos: {
        where: { clase: 'ANEXO', retiradoEn: null },
        orderBy: [{ orden: 'asc' }, { id: 'asc' }],
        select: { id: true, tipo: true, titulo: true, archivo: { select: seleccionArchivo } },
      },
      versiones: {
        orderBy: { numero: 'desc' },
        select: {
          id: true,
          numero: true,
          paginas: true,
          creadoEn: true,
          generadoPor: { select: { nombre: true } },
        },
      },
    },
  },
} as const satisfies Prisma.ServicioSelect;

export type RegistroExpediente = Prisma.ServicioGetPayload<{ select: typeof seleccionExpediente }>;
type RegistroTanque = Prisma.TanqueGetPayload<{ select: typeof seleccionTanque }>;
type RegistroFirmante = Prisma.FirmanteGetPayload<{ select: typeof seleccionFirmante }>;

export const CLIENTE_A_FACTURAR = 'SOLGAS S. A.';

export interface CampoArmado {
  clave: ClaveCampoExpediente;
  etiqueta: string;
  parte: ParteExpediente;
  maximo: number;
  opcional: boolean;
  ayuda: string | null;
  /** Lo que el sistema llena solo. */
  automatico: string;
  /** Lo corregido en el acta; `null` si se usa lo automático. */
  manual: string | null;
  valor: string;
  /** Obligatorio y vacío: se sombrea. */
  falta: boolean;
}

export const DATOS_TANQUE = [
  { clave: 'capacidad', nombre: 'Capacidad (gal)' },
  { clave: 'serie', nombre: 'N.° de serie' },
  { clave: 'anio', nombre: 'Año de fabricación' },
  { clave: 'tipo', nombre: 'Tipo de tanque' },
  { clave: 'fabricante', nombre: 'Fabricante' },
  { clave: 'porcentaje', nombre: '% actual' },
] as const;
export type DatoTanque = (typeof DATOS_TANQUE)[number]['clave'];

export interface TanqueArmado {
  /** Id en el maestro; `TANQUE_POR_ESCRIBIR` si sus datos se escriben en el acta (REQ-149). */
  id: number;
  /** En una rotación, si es el que se retira o el que se instala; `null` en lo demás. */
  rol: RolTanque | null;
  automatico: Record<DatoTanque, string>;
  valores: Record<DatoTanque, string>;
  faltan: DatoTanque[];
  /** Accesorios guardados en el maestro del tanque. */
  accesoriosTanque: AccesoriosTanque;
  /** Accesorios que imprime el acta (los del tanque más lo corregido en el acta). */
  accesorios: AccesoriosTanque;
  /** `true` si el acta tiene accesorios o fabricante distintos de los del maestro. */
  difiereDelTanque: boolean;
}

export interface LineaCotizacion {
  /** Id de la línea de valorización; `null` en la fila del recargo horario. */
  id: number | null;
  codigo: string | null;
  descripcion: string;
  unidad: string | null;
  cantidad: string;
  precioUnitario: string;
  total: string;
  grupo: GrupoCotizacion;
  grupoAutomatico: GrupoCotizacion;
  /** Lleva la marca «( * )» de la nota al pie (REQ-149). */
  conNota: boolean;
}

export interface FirmanteArmado {
  id: number;
  nombre: string;
  cargo: string | null;
  documento: string | null;
  colegiatura: string | null;
  telefono: string | null;
  correo: string | null;
  activo: boolean;
  tieneFirma: boolean;
  firmaArchivoId: number | null;
}

export interface ArchivoArmado {
  id: number;
  nombre: string;
  mime: string;
}

/** Grupo de fotos del informe. Si viene de una plantilla es un casillero con su exigencia. */
export interface GrupoArmado {
  id: number;
  descripcion: string;
  modo: ModoCasillero;
  fotosMinimas: number;
  obligatorio: boolean;
  verificado: boolean;
  completo: boolean;
  /** Lo que le falta si es obligatorio («faltan 2 fotos»); `null` si nada. */
  falta: string | null;
  /** Lo agregó un técnico desde la app de campo, aparte de la plantilla (REQ-148). */
  deCampo: boolean;
  /** Sección del informe largo donde sale (REQ-153). */
  seccion: SeccionFoto;
  /** Tanque del casillero o del trabajo; `null` si es de toda la instalación. */
  tanqueId: number | null;
  /** Por qué no lleva foto; `null` si la lleva o si falta. */
  sinFoto: MotivoSinFoto | null;
  fotos: {
    id: number;
    archivo: ArchivoArmado;
    /** «Antes» o «Después»; `null` si no aplica. */
    momento: string | null;
    /** Lo que escribió el técnico, corregido por el analista. Sale al pie de la foto. */
    descripcion: string | null;
    /** Quién, cuándo y dónde la tomó, si vino de la app de campo; `null` si se subió en la web. */
    campo: ({ tomadaEn: Date | null; por: string | null } & UbicacionDeFoto) | null;
  }[];
}

type RegistroPlantilla = NonNullable<RegistroExpediente['actividad']['plantillaInforme']>;

/** Plantilla de la actividad del servicio, si tiene una activa. */
export function plantillaDelServicio(servicio: RegistroExpediente): RegistroPlantilla | null {
  const plantilla = servicio.actividad.plantillaInforme;
  return plantilla?.activo ? plantilla : null;
}

/** Tanques que cubre el acta: el del servicio o, si no tiene, los activos de la instalación. */
export function tanquesDelServicio(servicio: RegistroExpediente) {
  return servicio.tanque ? [servicio.tanque] : servicio.instalacion.tanques;
}

/** Claves de los casilleros de plantilla que el expediente ya tiene (vigentes o retirados). */
export function clavesDeCasilleros(
  grupos: readonly { plantillaItemId: number | null; tanqueId: number | null }[],
): Set<string> {
  return new Set(
    grupos
      .filter((g) => g.plantillaItemId !== null)
      .map((g) => claveCasillero(g.plantillaItemId!, g.tanqueId)),
  );
}

/** Casilleros que la plantilla pide para este servicio, en el orden del informe. */
export function casillerosDelServicio(servicio: RegistroExpediente) {
  const plantilla = plantillaDelServicio(servicio);
  if (!plantilla) return [];
  const items: ItemDePlantilla[] = plantilla.items.map((i) => ({
    ...i,
    modo: i.modo as ModoItemInforme,
    seccion: i.seccion as SeccionFoto,
  }));
  return casillerosDePlantilla(
    items,
    tanquesDelServicio(servicio).map((t) => t.id),
  );
}

export interface ExpedienteArmado {
  servicioId: number;
  baseId: number;
  codigoActa: string;
  base: string;
  actividad: string;
  anulado: boolean;
  /** Hay valorización FINAL: se puede generar el PDF definitivo. */
  tieneFinal: boolean;
  /** Falso mientras la cuadrilla todavía trabaja: las fotos siguen llegando (REQ-158). */
  culminado: boolean;
  estado: EstadoExpediente;
  campos: CampoArmado[];
  cotizacion: {
    versionId: number | null;
    numeroVersion: number | null;
    grupos: { grupo: GrupoCotizacion; titulo: string; lineas: LineaCotizacion[] }[];
    total: string;
    /** Nota al pie como se imprime; vacía si no hay (REQ-149). */
    nota: string;
  };
  tanques: TanqueArmado[];
  /** Solo en una rotación (REQ-149): el tanque nuevo elegido y los que se pueden elegir. */
  rotacion: {
    /** `null`: los datos del tanque nuevo se escriben en el acta. */
    tanqueNuevoId: number | null;
    /** El que se escribe a mano (primero) y los demás tanques activos de la instalación. */
    candidatos: TanqueArmado[];
  } | null;
  documentos: ReturnType<typeof marcasDeSustento>;
  /** Informe corto o largo (REQ-153). */
  formato: FormatoInforme;
  /** El de la plantilla de la actividad: rige si el acta no elige otro. */
  formatoAutomatico: FormatoInforme;
  /** Accesorios en redes y equipos que imprime el informe largo. */
  elementos: Record<ClaveElemento, Elemento[]>;
  /** Los guardados en la instalación, para saber qué corrige el acta. */
  elementosInstalacion: Record<ClaveElemento, Elemento[]>;
  recomendaciones: string[];
  observaciones: Observaciones;
  observacionesEquipos: ObservacionesEquipos;
  /** `null` si todavía no se escribieron. */
  conclusiones: string[] | null;
  grupos: GrupoArmado[];
  /** Plantilla de informe de la actividad (REQ-100); `null` si la actividad no tiene una activa. */
  plantilla: {
    id: number;
    nombre: string;
    /** Casilleros de la plantilla que este expediente todavía no tiene. */
    porAplicar: number;
  } | null;
  anexos: { id: number; tipo: TipoAnexo; titulo: string; archivo: ArchivoArmado }[];
  responsable: FirmanteArmado | null;
  cotizador: FirmanteArmado | null;
  ingeniero: FirmanteArmado | null;
  incluirLegajo: boolean;
  legajo: {
    id: number;
    titulo: string;
    vence: string | null;
    vencido: boolean;
    archivo: ArchivoArmado;
  }[];
  versiones: {
    id: number;
    numero: number;
    paginas: number;
    creadoEn: Date;
    generadoPor: string | null;
  }[];
  /** Lo que falta, en palabras, para la lista del formulario. */
  faltantes: string[];
}

const punto = ({
  latitud,
  longitud,
}: {
  latitud: Prisma.Decimal | null;
  longitud: Prisma.Decimal | null;
}) =>
  latitud !== null && longitud !== null
    ? { latitud: latitud.toNumber(), longitud: longitud.toNumber() }
    : null;

const aTexto = (valor: string | null | undefined) => (valor ?? '').trim();

function firmante(registro: RegistroFirmante | null | undefined): FirmanteArmado | null {
  if (!registro) return null;
  const { firmaArchivoId, ...datos } = registro;
  return { ...datos, firmaArchivoId, tieneFirma: firmaArchivoId !== null };
}

const archivo = (a: { id: number; nombreOriginal: string; mime: string }): ArchivoArmado => ({
  id: a.id,
  nombre: a.nombreOriginal,
  mime: a.mime,
});

/** Días de ejecución: `DD/MM/AAAA` o `DD/MM/AAAA AL DD/MM/AAAA` (hora del Perú). */
function fechaEjecucion(servicio: RegistroExpediente): string {
  const desde = servicio.inicioReal ? diaLima(servicio.inicioReal) : dia(servicio.fechaProgramada);
  const hasta = servicio.culminadoEn ? diaLima(servicio.culminadoEn) : '';
  return desde && hasta && hasta !== desde ? `${desde} AL ${hasta}` : desde || hasta;
}

function valoresAutomaticos(
  servicio: RegistroExpediente,
  hoy: Date,
): Record<ClaveCampoExpediente, string> {
  const inst = servicio.instalacion;
  const control = servicio.controlSolgas;
  const version = servicio.versiones[0];
  const coordenadas =
    inst.latitud !== null && inst.longitud !== null ? `${inst.latitud}, ${inst.longitud}` : '';
  return {
    fechaEmision: dia(control?.fechaEnvio ?? hoy),
    ingSolicitante: aTexto(servicio.ingenieroSolgas).toUpperCase(),
    tipoInstalacion: aTexto(inst.tipo?.codigo).toUpperCase(),
    numeroInstalacion: inst.numero,
    ot: leerCodigoActa(servicio.codigoActa)?.ot ?? '',
    centroCosto: '',
    clienteFacturar: CLIENTE_A_FACTURAR,
    clienteAtendido: inst.razonSocial,
    direccionDistrito: [aTexto(inst.direccion), aTexto(inst.distrito)].filter(Boolean).join(' / '),
    contactoNombre: aTexto(inst.contactoNombre),
    contactoCorreo: aTexto(inst.contactoCorreo),
    contactoTelefono: aTexto(inst.contactoTelefono),
    descripcionItem: servicio.actividad.nombre.toUpperCase(),
    otrosDocumentos: '',
    numeroAfiGasto: aTexto(control?.numeroAfiGasto),
    tipoTrabajo: aTexto(control?.tipoTrabajo),
    solped: aTexto(control?.solped),
    ordenCompra: aTexto(control?.ordenCompra),
    hojaEntrada: aTexto(control?.hes),
    cotCliente: 'SOLGAS',
    cotArea: 'MTTO',
    cotContacto: aTexto(servicio.ingenieroSolgas).toUpperCase(),
    cotTelefono: '',
    cotCorreo: '',
    notaCotizacion: '',
    numeroCotizacion: aTexto(version?.numeroCotizacion),
    fechaCotizacion: version?.validadoEn ? diaLima(version.validadoEn) : dia(hoy),
    tituloInforme:
      plantillaDelServicio(servicio)?.titulo ??
      `INFORME DE ${servicio.actividad.nombre.toUpperCase()}`,
    fechaEjecucion: fechaEjecucion(servicio),
    direccion: aTexto(inst.direccion),
    ruc: aTexto(inst.ruc),
    distrito: aTexto(inst.distrito),
    departamento: aTexto(inst.departamento),
    coordenadas,
    tipoInstalacionInforme: opcionTipoInstalacion(inst.rubro?.nombre) ?? '',
  };
}

/** `tanque` es `null` si todavía no está en el maestro: todos sus datos se escriben en el acta. */
function armarTanque(
  tanque: RegistroTanque | null,
  delActa: DatosExpediente['tanques'][string] | undefined,
  rol: RolTanque | null = null,
): TanqueArmado {
  const automatico: Record<DatoTanque, string> = {
    capacidad: tanque ? cantidad(D(tanque.capacidadGal)) : '',
    serie: tanque?.serie ?? '',
    anio: tanque?.anioFabricacion ? String(tanque.anioFabricacion) : '',
    tipo: aTexto(tanque?.tipo?.nombre).toUpperCase(),
    fabricante: aTexto(tanque?.fabricante),
    porcentaje: '',
  };
  const valores = { ...automatico };
  for (const { clave } of DATOS_TANQUE) {
    valores[clave] = valorDelCampo(automatico[clave], delActa?.[clave]);
  }
  const accesoriosTanque = normalizarAccesorios(tanque?.accesorios);
  const accesorios = accesoriosDelActa(
    accesoriosTanque,
    delActa?.accesorios ? normalizarAccesorios(delActa.accesorios) : undefined,
  );
  return {
    id: tanque?.id ?? TANQUE_POR_ESCRIBIR,
    rol,
    automatico,
    valores,
    // Del tanque retirado basta lo que ya se sabe: el informe describe el que queda instalado.
    faltan:
      rol === 'RETIRADO' ? [] : DATOS_TANQUE.map((d) => d.clave).filter((clave) => !valores[clave]),
    accesoriosTanque,
    accesorios,
    difiereDelTanque:
      JSON.stringify(accesorios) !== JSON.stringify(accesoriosTanque) ||
      valores.fabricante !== automatico.fabricante,
  };
}

/** `true` si el servicio es una rotación: por su actividad o por su código de acta. */
export function esRotacion(servicio: RegistroExpediente): boolean {
  return (
    servicio.actividad.codigoServicio?.codigo === CODIGO_SERVICIO_ROTACION ||
    leerCodigoActa(servicio.codigoActa)?.codigoServicio === CODIGO_SERVICIO_ROTACION
  );
}

/** Tanques de la instalación que pueden ser el nuevo de una rotación. */
export function candidatosATanqueNuevo(servicio: RegistroExpediente): RegistroTanque[] {
  return servicio.instalacion.tanques.filter((t) => t.id !== servicio.tanque?.id);
}

/**
 * Tanques del acta. En una rotación son dos (REQ-149): el retirado, que es el del servicio (el
 * código de acta lleva su serie), y el nuevo, elegido del maestro o escrito a mano.
 */
function armarTanques(
  servicio: RegistroExpediente,
  datos: DatosExpediente,
): Pick<ExpedienteArmado, 'tanques' | 'rotacion'> {
  const armar = (tanque: RegistroTanque | null, rol: RolTanque | null) =>
    armarTanque(tanque, datos.tanques[String(tanque?.id ?? TANQUE_POR_ESCRIBIR)], rol);
  if (!esRotacion(servicio)) {
    return { tanques: tanquesDelServicio(servicio).map((t) => armar(t, null)), rotacion: null };
  }
  const candidatos = [null, ...candidatosATanqueNuevo(servicio)].map((t) => armar(t, 'NUEVO'));
  // Si el elegido salió del maestro (o se anuló), vuelve a escribirse a mano.
  const nuevo = candidatos.find((t) => t.id === datos.tanqueNuevoId) ?? candidatos[0]!;
  return {
    tanques: [...(servicio.tanque ? [armar(servicio.tanque, 'RETIRADO')] : []), nuevo],
    rotacion: {
      tanqueNuevoId: nuevo.id === TANQUE_POR_ESCRIBIR ? null : nuevo.id,
      candidatos,
    },
  };
}

/** Nota al pie como se imprime: con la marca «( * )» si alguna línea la lleva. */
function notaAlPie(nota: string, hayMarcas: boolean): string {
  const texto = nota.replace(/^\(\s*\*\s*\)\s*/, '').trim();
  if (!texto) return '';
  return hayMarcas ? `NOTA: ${MARCA_NOTA_COTIZACION} ${texto}` : `NOTA: ${texto}`;
}

function armarCotizacion(
  servicio: RegistroExpediente,
  { gruposLinea, lineasConNota }: Pick<DatosExpediente, 'gruposLinea' | 'lineasConNota'>,
  nota: string,
): ExpedienteArmado['cotizacion'] {
  const version = servicio.versiones[0];
  const vacia = GRUPOS_COTIZACION.map((grupo) => ({
    grupo,
    titulo: TITULO_GRUPO_COTIZACION[grupo],
    lineas: [] as LineaCotizacion[],
  }));
  if (!version) {
    return {
      versionId: null,
      numeroVersion: null,
      grupos: vacia,
      total: '',
      nota: notaAlPie(nota, false),
    };
  }

  const tc = D(version.tipoCambio);
  const aUsd = (monto: Prisma.Decimal, moneda: string) =>
    moneda === 'PEN' ? redondear(D(monto).div(tc), 4) : D(monto);
  const lineas = version.lineas.filter(entraEnActa).map((l): LineaCotizacion => {
    const grupoAutomatico = grupoCotizacion(l.seccion);
    return {
      id: l.id,
      codigo: l.partida?.codigo ?? l.material?.codigo ?? null,
      descripcion: l.descripcion,
      unidad: l.unidad,
      cantidad: numero(D(l.cantidad)),
      precioUnitario: numero(aUsd(l.precioUnitario, l.moneda)),
      total: numero(D(l.ingresoUsd)),
      grupo: gruposLinea[String(l.id)] ?? grupoAutomatico,
      grupoAutomatico,
      conNota: lineasConNota.includes(String(l.id)),
    };
  });

  // Recargo horario: la misma regla que el motor de la valorización y que el acta de REQ-068.
  const porcentaje = D(version.recargoPorcentaje);
  const baseRecargo = sumar(
    version.lineas.filter((l) => l.aplicaRecargo).map((l) => D(l.ingresoUsd)),
  );
  const recargo = redondear(baseRecargo.times(porcentaje).div(100), 4);
  if (!recargo.isZero()) {
    lineas.push({
      id: null,
      codigo: null,
      descripcion: `TRABAJOS FUERA DEL HORARIO – RECARGO ${porcentaje.toFixed(2)} %`,
      unidad: '%',
      cantidad: '',
      precioUnitario: '',
      total: numero(recargo),
      grupo: 'ACTIVIDADES',
      grupoAutomatico: 'ACTIVIDADES',
      conNota: false,
    });
  }
  return {
    versionId: version.id,
    numeroVersion: version.numero,
    grupos: vacia.map((g) => ({ ...g, lineas: lineas.filter((l) => l.grupo === g.grupo) })),
    total: numero(D(version.ingresoUsd)),
    nota: notaAlPie(
      nota,
      lineas.some((l) => l.conNota),
    ),
  };
}

/** Conclusiones propuestas con las frases de las partidas de la valorización FINAL (sin IA). */
export function conclusionesPropuestas(servicio: RegistroExpediente): ConclusionPropuesta[] {
  // La plantilla de la actividad manda si trae sus conclusiones (REQ-100).
  const dePlantilla = plantillaDelServicio(servicio)?.conclusiones;
  if (Array.isArray(dePlantilla)) {
    const frases = dePlantilla.filter((f): f is string => typeof f === 'string' && f.trim() !== '');
    if (frases.length > 0) {
      const { tanques, rotacion } = armarTanques(
        servicio,
        leerDatos(servicio.expedienteActa?.datos),
      );
      if (!rotacion) return frases.map((texto) => ({ texto, pendiente: false }));
      const serie = (rol: RolTanque) => tanques.find((t) => t.rol === rol)?.valores.serie;
      const series = { RETIRADO: serie('RETIRADO'), NUEVO: serie('NUEVO') };
      return frases.map((texto) => ({
        texto: conSeriesDeRotacion(texto, series),
        pendiente: false,
      }));
    }
  }
  const lineas = servicio.versiones[0]?.lineas ?? [];
  return proponerConclusiones(
    lineas
      .filter((l) => entraEnActa(l) && l.seccion === 'ACTIVIDAD_SECUNDARIA')
      .map((l) => ({ descripcion: l.descripcion, frase: l.partida?.fraseConclusion })),
  );
}

/** Arma el expediente con lo que el sistema sabe y lo que el usuario corrigió. */
export function armarExpediente(servicio: RegistroExpediente, hoy: Date): ExpedienteArmado {
  const expediente = servicio.expedienteActa;
  const datos = leerDatos(expediente?.datos);
  const responsable = firmante(expediente?.responsable);
  const cotizador = firmante(expediente?.cotizador);
  const ingeniero = firmante(expediente?.ingeniero);

  const automaticos = valoresAutomaticos(servicio, hoy);
  const campos = CAMPOS_EXPEDIENTE.map((definicion): CampoArmado => {
    const campo: CampoExpediente = definicion;
    const manual = datos.campos[definicion.clave] ?? null;
    const valor = valorDelCampo(automaticos[definicion.clave], manual ?? undefined);
    const opcional = campo.opcional ?? false;
    return {
      clave: definicion.clave,
      etiqueta: definicion.etiqueta,
      parte: definicion.parte,
      maximo: definicion.maximo,
      opcional,
      ayuda: campo.ayuda ?? null,
      automatico: automaticos[definicion.clave],
      manual,
      valor,
      falta: !opcional && !valor,
    };
  });

  const { tanques, rotacion } = armarTanques(servicio, datos);
  const cotizacion = armarCotizacion(
    servicio,
    datos,
    campos.find((c) => c.clave === 'notaCotizacion')?.valor ?? '',
  );

  const todosLosGrupos = expediente?.grupos ?? [];
  const grupos: GrupoArmado[] = todosLosGrupos
    .filter((g) => g.retiradoEn === null)
    .map((g) => {
      const estado = {
        modo: g.modo as ModoCasillero,
        fotosMinimas: g.fotosMinimas,
        obligatorio: g.obligatorio,
        verificado: g.verificado,
        fotos: g.fotos.length,
        sinFoto: g.sinFoto as MotivoSinFoto | null,
      };
      return {
        id: g.id,
        descripcion: g.descripcion,
        modo: estado.modo,
        fotosMinimas: g.fotosMinimas,
        obligatorio: g.obligatorio,
        verificado: g.verificado,
        completo: casilleroCompleto(estado),
        falta: faltaEnCasillero(estado),
        deCampo: g.operacionCampoId !== null,
        seccion: g.seccion as SeccionFoto,
        tanqueId: g.tanqueId,
        sinFoto: estado.sinFoto,
        fotos: g.fotos.map((f) => ({
          id: f.id,
          archivo: archivo(f.archivo),
          momento: f.titulo,
          descripcion: f.descripcion,
          campo: f.operacionCampoId
            ? {
                tomadaEn: f.tomadaEn,
                por: f.archivo.subidoPor?.nombre ?? null,
                ...ubicacionDeFoto(punto(f), punto(servicio.instalacion)),
              }
            : null,
        })),
      };
    });
  const registroPlantilla = plantillaDelServicio(servicio);
  const creados = clavesDeCasilleros(todosLosGrupos);
  const plantilla = registroPlantilla
    ? {
        id: registroPlantilla.id,
        nombre: registroPlantilla.nombre,
        porAplicar: casillerosDelServicio(servicio).filter(
          (c) => !creados.has(claveCasillero(c.plantillaItemId, c.tanqueId)),
        ).length,
      }
    : null;
  const anexos = (expediente?.adjuntos ?? []).map((a) => ({
    id: a.id,
    tipo: (a.tipo ?? 'OTRO') as TipoAnexo,
    titulo: a.titulo ?? '',
    archivo: archivo(a.archivo),
  }));
  const fotos = grupos.reduce((total, g) => total + g.fotos.length, 0);
  const documentos = marcasDeSustento(
    { fotos, anexos: anexos.map((a) => a.tipo) },
    datos.documentos,
  );

  const legajo = (expediente?.ingeniero?.documentos ?? []).map((d) => ({
    id: d.id,
    titulo: d.titulo,
    vence: d.vence ? dia(d.vence) : null,
    vencido: d.vence !== null && d.vence < hoy,
    archivo: archivo(d.archivo),
  }));
  const versiones = (expediente?.versiones ?? []).map((v) => ({
    id: v.id,
    numero: v.numero,
    paginas: v.paginas,
    creadoEn: v.creadoEn,
    generadoPor: v.generadoPor?.nombre ?? null,
  }));
  const tieneFinal = servicio.versiones.length > 0;
  const formatoAutomatico = (registroPlantilla?.formato ?? 'CORTO') as FormatoInforme;
  const formato = datos.formatoInforme ?? formatoAutomatico;
  const deInstalacion = normalizarElementos(servicio.instalacion.elementos);
  const elementos = elementosDelActa(deInstalacion, normalizarElementos(datos.elementos));

  const faltantes: string[] = [];
  if (!tieneFinal) faltantes.push('La valorización FINAL (sin ella no hay cotización ni montos)');
  for (const campo of campos) if (campo.falta) faltantes.push(campo.etiqueta);
  if (!cotizacion.nota && cotizacion.grupos.some((g) => g.lineas.some((l) => l.conNota))) {
    faltantes.push(`Nota al pie de la cotización: hay líneas con ${MARCA_NOTA_COTIZACION}`);
  }
  if (rotacion && !servicio.tanque) {
    faltantes.push('Tanque retirado: elígelo en la ficha del servicio');
  }
  for (const tanque of tanques) {
    const nombre =
      tanque.rol === 'NUEVO' ? 'Tanque nuevo' : `Tanque ${tanque.valores.serie || tanque.id}`;
    const nombres = DATOS_TANQUE.filter((d) => tanque.faltan.includes(d.clave)).map(
      (d) => d.nombre,
    );
    if (nombres.length) faltantes.push(`${nombre}: ${nombres.join(', ')}`);
    if (tanque.rol !== 'RETIRADO' && Object.keys(tanque.accesorios).length === 0) {
      faltantes.push(`${nombre}: accesorios`);
    }
  }
  if (
    formato === 'LARGO' &&
    elementosDeParte('RED').every((tipo) => elementos[tipo.clave as ClaveElemento].length === 0)
  ) {
    faltantes.push('Accesorios en redes de la instalación: ninguno registrado');
  }
  if (plantilla && plantilla.porAplicar > 0 && !grupos.some((g) => g.modo !== 'LIBRE')) {
    faltantes.push(`Fotos del informe: aplica la plantilla «${plantilla.nombre}»`);
  } else if (fotos === 0 && !grupos.some((g) => g.falta)) {
    faltantes.push('Fotos de los trabajos realizados');
  }
  // Una sola línea: el detalle por casillero está en la sección de fotos.
  const incompletos = grupos.filter((g) => g.falta);
  if (incompletos.length === 1) {
    faltantes.push(`Fotos del informe: «${incompletos[0]!.descripcion}», ${incompletos[0]!.falta}`);
  } else if (incompletos.length > 1) {
    faltantes.push(`Fotos del informe: faltan ${incompletos.length} casilleros obligatorios`);
  }
  if (!datos.conclusiones?.length) faltantes.push('Conclusiones del informe');
  const firmas: [string, FirmanteArmado | null][] = [
    ['Responsable de la EECC', responsable],
    ['Responsable de la cotización', cotizador],
    ['Ingeniero que firma el informe', ingeniero],
  ];
  for (const [rol, persona] of firmas) {
    if (!persona) faltantes.push(rol);
    else if (!persona.tieneFirma && rol !== 'Responsable de la cotización') {
      faltantes.push(`${rol}: falta su firma escaneada`);
    }
  }
  for (const documento of legajo) {
    if (documento.vencido) faltantes.push(`Legajo: «${documento.titulo}» está vencido`);
  }

  return {
    servicioId: servicio.id,
    baseId: servicio.baseId,
    codigoActa: servicio.codigoActa,
    base: `${servicio.base.codigo} · ${servicio.base.nombre}`,
    actividad: servicio.actividad.nombre,
    anulado: servicio.anuladoEn !== null,
    tieneFinal,
    culminado: servicio.estado === 'EJECUTADO' || servicio.culminadoEn !== null,
    estado: estadoExpediente({
      existe: expediente !== null,
      actualizadoEn: expediente?.actualizadoEn,
      ultimaVersionEn: expediente?.versiones[0]?.creadoEn,
      enviadoEn: servicio.controlSolgas?.fechaEnvio,
    }),
    campos,
    cotizacion,
    tanques,
    rotacion,
    documentos,
    formato,
    formatoAutomatico,
    elementos,
    elementosInstalacion: elementosDelActa(deInstalacion, {}),
    recomendaciones: datos.recomendaciones,
    observaciones: datos.observaciones,
    observacionesEquipos: datos.observacionesEquipos,
    conclusiones: datos.conclusiones,
    grupos,
    plantilla,
    anexos,
    responsable,
    cotizador,
    ingeniero,
    incluirLegajo: expediente?.incluirLegajo ?? true,
    legajo,
    versiones,
    faltantes,
  };
}

/** Valor de un campo del expediente armado. */
export function campo(expediente: ExpedienteArmado, clave: ClaveCampoExpediente): CampoArmado {
  return expediente.campos.find((c) => c.clave === clave)!;
}
