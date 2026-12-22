import { enlaceGoogleMaps } from './datos-solgas';

/**
 * Datos de un servicio para la nota diaria de WhatsApp (REQ-086). Se arman en el servidor, con el
 * maestro de instalaciones de CITEC y, donde falte, con los datos de Solgas (REQ-073).
 */
export interface DatosNotaServicio {
  numeroInstalacion: string;
  nombreInstalacion: string;
  direccion: string | null;
  /** Enlace a Google Maps: el registrado en el maestro o el de las coordenadas. */
  mapa: string | null;
  /** «DISTRITO - PROVINCIA - DEPARTAMENTO» con lo que se conozca. */
  ubigeo: string | null;
  /** «NOMBRE - TELÉFONO / correo» con lo que se conozca. */
  contacto: string | null;
  /** «SERIE - capacidad en galones» del tanque del servicio. */
  serie: string | null;
  servicio: string;
  comentario: string | null;
}

type Texto = string | null | undefined;
type Coordenada = string | number | { toString(): string } | null | undefined;

export interface FuenteNotaServicio {
  instalacion: {
    numero: string;
    razonSocial: string;
    direccion?: Texto;
    distrito?: Texto;
    provincia?: Texto;
    departamento?: Texto;
    latitud?: Coordenada;
    longitud?: Coordenada;
    enlaceMapa?: Texto;
    contactoNombre?: Texto;
    contactoTelefono?: Texto;
    contactoCorreo?: Texto;
  };
  /** Datos de Solgas de la instalación, si se cargaron. */
  solgas?: {
    nombreInstalacion?: Texto;
    direccionOsinergmin?: Texto;
    distritoOsinergmin?: Texto;
    provinciaOsinergmin?: Texto;
    departamentoOsinergmin?: Texto;
    latitud?: Coordenada;
    longitud?: Coordenada;
  } | null;
  tanque?: { serie: string; capacidadGal?: Coordenada } | null;
  actividad: string;
  indicaciones?: Texto;
}

const limpio = (texto: Texto): string | null => {
  const valor = texto?.trim();
  return valor ? valor : null;
};

function enlaceDe(latitud: Coordenada, longitud: Coordenada): string | null {
  if (latitud == null || longitud == null) return null;
  return enlaceGoogleMaps(latitud.toString(), longitud.toString());
}

/** Capacidad sin ceros de más: «1000.00» → «1000». */
function capacidad(valor: Coordenada): string | null {
  if (valor == null) return null;
  const numero = Number(valor.toString());
  return Number.isFinite(numero) ? String(numero) : null;
}

/** Reúne los datos de la nota: primero el maestro de CITEC y, si falta, lo de Solgas. */
export function armarDatosNota(fuente: FuenteNotaServicio): DatosNotaServicio {
  const { instalacion, solgas, tanque } = fuente;
  // El ubigeo sale completo de una sola fuente: no se mezclan distrito de una y provincia de otra.
  const propio = [instalacion.distrito, instalacion.provincia, instalacion.departamento].map(
    limpio,
  );
  const deSolgas = [
    solgas?.distritoOsinergmin,
    solgas?.provinciaOsinergmin,
    solgas?.departamentoOsinergmin,
  ].map(limpio);
  const partesUbigeo = (propio.some(Boolean) ? propio : deSolgas).filter(Boolean);

  const telefonoCorreo = [limpio(instalacion.contactoTelefono), limpio(instalacion.contactoCorreo)]
    .filter(Boolean)
    .join(' / ');
  const contacto = [limpio(instalacion.contactoNombre), telefonoCorreo || null]
    .filter(Boolean)
    .join(' - ');

  return {
    numeroInstalacion: instalacion.numero,
    nombreInstalacion: limpio(solgas?.nombreInstalacion) ?? instalacion.razonSocial,
    direccion: limpio(instalacion.direccion) ?? limpio(solgas?.direccionOsinergmin),
    mapa:
      limpio(instalacion.enlaceMapa) ??
      enlaceDe(instalacion.latitud, instalacion.longitud) ??
      enlaceDe(solgas?.latitud, solgas?.longitud),
    ubigeo: partesUbigeo.length > 0 ? partesUbigeo.join(' - ') : null,
    contacto: contacto || null,
    serie: tanque
      ? [tanque.serie, capacidad(tanque.capacidadGal)].filter(Boolean).join(' - ')
      : null,
    servicio: fuente.actividad,
    comentario: limpio(fuente.indicaciones),
  };
}

/**
 * Líneas del servicio en la nota: los datos de la instalación, una línea «---» y el servicio con
 * su comentario. Un dato que no existe se omite: no queda la etiqueta vacía.
 */
export function lineasNotaServicio(datos: DatosNotaServicio): string[] {
  const dato = (etiqueta: string, valor: string | null) => (valor ? [`${etiqueta}: ${valor}`] : []);
  return [
    `N° Instalación: ${datos.numeroInstalacion}`,
    `Nombre de Instalación: ${datos.nombreInstalacion}`,
    ...dato('Dirección', datos.direccion),
    ...dato('Maps', datos.mapa),
    ...dato('Ubigeo', datos.ubigeo),
    ...dato('Contacto', datos.contacto),
    ...dato('Serie', datos.serie),
    '---',
    `Servicio: ${datos.servicio}`,
    ...dato('Comentario', datos.comentario),
  ];
}
