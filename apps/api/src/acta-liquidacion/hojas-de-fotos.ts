import {
  hojasDeFotos,
  NOMBRE_MOTIVO_SIN_FOTO,
  repartirEnHojas,
  SECCIONES_FOTO,
  TITULO_SECCION_FOTO,
  type BloqueDeHoja,
  type ElementoDeFotos,
  type SeccionFoto,
} from '@citec/shared';
import type { ExpedienteArmado, GrupoArmado, TanqueArmado } from './expediente.js';

/** Foto del informe con el texto de su pie (REQ-148). */
export interface FotoDelInforme {
  id: number;
  texto: string | null;
}
export type HojaDelInforme = BloqueDeHoja<FotoDelInforme>[];

const fotosDe = (grupo: GrupoArmado): FotoDelInforme[] =>
  grupo.fotos.map((foto) => ({ id: foto.archivo.id, texto: foto.descripcion }));

/** «TANQUE 2 DE SERIE: X»; con un solo tanque no se numera y en una rotación dice cuál es. */
function nombreDelTanque(tanques: TanqueArmado[], tanqueId: number | null): string | null {
  const posicion = tanques.findIndex((t) => t.id === tanqueId);
  if (tanqueId === null || posicion < 0) return null;
  const { rol, valores } = tanques[posicion]!;
  const numero = rol ? ` ${rol}` : tanques.length > 1 ? ` ${posicion + 1}` : '';
  return `TANQUE${numero}${valores.serie ? ` DE SERIE: ${valores.serie}` : ''}`;
}

/** Informe corto: una hoja por grupo, con todas las fotos en la sección 5. */
function hojasDelCorto(e: ExpedienteArmado): HojaDelInforme[] {
  const hojas = hojasDeFotos(
    e.grupos.map((g) => ({ descripcion: g.descripcion, fotos: fotosDe(g) })),
  );
  return hojas.map((hoja, i) => [
    ...(i === 0
      ? [{ tipo: 'SECCION' as const, texto: '5. TRABAJOS REALIZADOS EN EL TANQUE' }]
      : []),
    ...(hoja.descripcion ? [{ tipo: 'TITULO' as const, texto: `(${hoja.descripcion})` }] : []),
    ...hoja.fotos.map((foto) => ({ tipo: 'FOTO' as const, foto })),
  ]);
}

/** Sección 8: cada elemento numerado, con su foto o con el motivo de no llevarla. */
function elementosNumerados(e: ExpedienteArmado, grupos: GrupoArmado[]): ElementoSuelto[] {
  return grupos.map((g, i) => {
    const tanque = nombreDelTanque(e.tanques, g.tanqueId);
    // La plantilla ya puso « · Tanque N°2»: se cambia por el nombre con su serie.
    const nombre = g.descripcion.replace(/ · Tanque N°\d+$/i, '');
    return {
      titulo: `8.${i + 1}. ${nombre}${tanque ? ` · ${tanque}` : ''}`.toUpperCase(),
      nota:
        g.fotos.length === 0 && g.sinFoto
          ? `*${NOMBRE_MOTIVO_SIN_FOTO[g.sinFoto].toUpperCase()}`
          : null,
      fotos: fotosDe(g),
    };
  });
}

type ElementoSuelto = Omit<ElementoDeFotos<FotoDelInforme>, 'encabezados'>;

function actividad(grupo: GrupoArmado, numero: number): ElementoSuelto {
  const momentos = new Set(grupo.fotos.map((f) => f.momento));
  const antesYDespues =
    grupo.modo === 'ANTES_DESPUES' || (momentos.has('Antes') && momentos.has('Después'));
  const nombre = grupo.descripcion.replace(/ · Tanque N°\d+$/i, '').toUpperCase();
  return {
    titulo: `(ACTIVIDAD ${numero}: ${antesYDespues ? 'FOTO ANTES Y FOTO DESPUÉS; ' : ''}${nombre})`,
    nota: null,
    fotos: fotosDe(grupo),
  };
}

/** Sección 9: un punto por tanque, en el orden del acta, y al final lo de toda la instalación. */
function trabajosPorTanque(
  e: ExpedienteArmado,
  grupos: GrupoArmado[],
): ElementoDeFotos<FotoDelInforme>[] {
  const delActa = new Set(e.tanques.map((t) => t.id));
  const puntos = [
    ...e.tanques.map((t) => ({
      donde: `EN EL ${nombreDelTanque(e.tanques, t.id)}`,
      grupos: grupos.filter((g) => g.tanqueId === t.id),
    })),
    {
      donde: 'EN LA INSTALACIÓN',
      grupos: grupos.filter((g) => g.tanqueId === null || !delActa.has(g.tanqueId)),
    },
  ].filter((punto) => punto.grupos.length > 0);
  return puntos.flatMap(({ donde, grupos: delPunto }, n) =>
    delPunto.map((grupo, i) => ({
      ...actividad(grupo, i + 1),
      encabezados:
        i === 0
          ? [{ tipo: 'SUBSECCION' as const, texto: `9.${n + 1}. TRABAJOS REALIZADOS ${donde}` }]
          : [],
    })),
  );
}

/**
 * Informe largo (REQ-153): las fotos van en su sección (7 a 10) y no en una hoja por grupo. La
 * sección sin fotos no sale, como en los informes de CITEC: las demás conservan su número.
 */
function hojasDelLargo(e: ExpedienteArmado): HojaDelInforme[] {
  const elementos = SECCIONES_FOTO.flatMap((seccion): ElementoDeFotos<FotoDelInforme>[] => {
    const grupos = e.grupos.filter(
      (g) =>
        g.seccion === seccion &&
        (g.fotos.length > 0 || (seccion === 'ELEMENTOS' && g.sinFoto !== null)),
    );
    const deLaSeccion = porSeccion(e, seccion, grupos);
    return deLaSeccion.map((elemento, i) =>
      i === 0
        ? {
            ...elemento,
            encabezados: [
              { tipo: 'SECCION' as const, texto: TITULO_SECCION_FOTO[seccion] },
              ...elemento.encabezados,
            ],
          }
        : elemento,
    );
  });
  return repartirEnHojas(elementos);
}

function porSeccion(
  e: ExpedienteArmado,
  seccion: SeccionFoto,
  grupos: GrupoArmado[],
): ElementoDeFotos<FotoDelInforme>[] {
  if (seccion === 'TRABAJOS') return trabajosPorTanque(e, grupos);
  const sueltos =
    seccion === 'ELEMENTOS'
      ? elementosNumerados(e, grupos)
      : grupos.map((g) => ({
          titulo: `(${g.descripcion.toUpperCase()})`,
          nota: null,
          fotos: fotosDe(g),
        }));
  return sueltos.map((suelto) => ({ ...suelto, encabezados: [] }));
}

/** Hojas de fotos del informe, según su formato. Vacío si todavía no hay ninguna. */
export function hojasDelInforme(e: ExpedienteArmado): HojaDelInforme[] {
  return e.formato === 'LARGO' ? hojasDelLargo(e) : hojasDelCorto(e);
}
