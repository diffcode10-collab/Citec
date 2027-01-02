import {
  ACCESORIOS_TANQUE,
  DATOS_ACCESORIO,
  ELEMENTOS_INSTALACION,
  normalizarAccesorios,
  normalizarElementos,
  ZONAS_OBSERVACION,
  type AccesoriosTanque,
  type ClaveElemento,
  type Elemento,
  type ElementosInstalacion,
  type FormatoInforme,
  type GrupoCotizacion,
  type Observaciones,
  type ObservacionesEquipos,
  type ZonaObservacion,
} from '@citec/shared';
import {
  DATOS_TANQUE,
  TANQUE_POR_ESCRIBIR,
  type DatoTanque,
  type Expediente,
  type GuardarExpediente,
  type TanqueExpediente,
} from '@/lib/expediente-acta';

/**
 * Lo que el usuario tiene en pantalla mientras arma el acta (REQ-099). Los textos guardan el
 * valor que se ve; al guardar solo viaja lo que difiere de lo que el sistema llena solo.
 */
export interface Borrador {
  campos: Record<string, string>;
  /** Solo las marcas que el usuario cambió frente a lo que el sistema marca. */
  documentos: Record<string, boolean>;
  /** Una conclusión por línea. */
  conclusiones: string;
  tanques: Record<string, { valores: Record<DatoTanque, string>; accesorios: AccesoriosTanque }>;
  gruposLinea: Record<string, GrupoCotizacion>;
  /** Líneas de la cotización con la marca «( * )» de la nota al pie. */
  lineasConNota: string[];
  /** Rotación: tanque nuevo elegido del maestro; `null` si se escribe en el acta. */
  tanqueNuevoId: number | null;
  /** Informe corto o largo; `null` si es el de la plantilla (REQ-153). */
  formatoInforme: FormatoInforme | null;
  /** Accesorios en redes y equipos, tal como se ven. */
  elementos: Record<ClaveElemento, Elemento[]>;
  /** Una por línea, como las conclusiones. */
  recomendaciones: string;
  observaciones: Record<ZonaObservacion, string>;
  observacionesEquipos: ObservacionesEquipos;
  responsableId: number | null;
  cotizadorId: number | null;
  ingenieroId: number | null;
  incluirLegajo: boolean;
}

/** Tanques cuyos datos se pueden escribir: los del acta y, en una rotación, los elegibles. */
function tanquesEditables(expediente: Expediente): TanqueExpediente[] {
  const candidatos = expediente.rotacion?.candidatos ?? [];
  return [
    ...expediente.tanques.filter((t) => !candidatos.some((c) => c.id === t.id)),
    ...candidatos,
  ];
}

/** Tanques que muestra el acta según lo elegido en pantalla (REQ-149). */
export function tanquesEnPantalla(
  expediente: Expediente,
  tanqueNuevoId: number | null,
): TanqueExpediente[] {
  if (!expediente.rotacion) return expediente.tanques;
  return [
    ...expediente.tanques.filter((t) => t.rol === 'RETIRADO'),
    ...expediente.rotacion.candidatos.filter(
      (t) => t.id === (tanqueNuevoId ?? TANQUE_POR_ESCRIBIR),
    ),
  ];
}

export function aBorrador(expediente: Expediente): Borrador {
  return {
    campos: Object.fromEntries(expediente.campos.map((c) => [c.clave, c.valor])),
    documentos: Object.fromEntries(
      expediente.documentos
        .filter((d) => d.marcado !== d.automatico)
        .map((d) => [String(d.numero), d.marcado]),
    ),
    conclusiones: (expediente.conclusiones ?? []).join('\n'),
    tanques: Object.fromEntries(
      tanquesEditables(expediente).map((t) => [
        String(t.id),
        { valores: { ...t.valores }, accesorios: structuredClone(t.accesorios) },
      ]),
    ),
    gruposLinea: Object.fromEntries(
      expediente.cotizacion.grupos.flatMap((g) =>
        g.lineas
          .filter((l) => l.id !== null && l.grupo !== l.grupoAutomatico)
          .map((l) => [String(l.id), l.grupo]),
      ),
    ),
    lineasConNota: expediente.cotizacion.grupos.flatMap((g) =>
      g.lineas.filter((l) => l.id !== null && l.conNota).map((l) => String(l.id)),
    ),
    tanqueNuevoId: expediente.rotacion?.tanqueNuevoId ?? null,
    formatoInforme: expediente.formato === expediente.formatoAutomatico ? null : expediente.formato,
    elementos: structuredClone(expediente.elementos),
    recomendaciones: expediente.recomendaciones.join('\n'),
    observaciones: Object.fromEntries(
      ZONAS_OBSERVACION.map(({ clave }) => [
        clave,
        (expediente.observaciones[clave] ?? []).join('\n'),
      ]),
    ) as Record<ZonaObservacion, string>,
    observacionesEquipos: { ...expediente.observacionesEquipos },
    responsableId: expediente.responsable?.id ?? null,
    cotizadorId: expediente.cotizador?.id ?? null,
    ingenieroId: expediente.ingeniero?.id ?? null,
    incluirLegajo: expediente.incluirLegajo,
  };
}

/** Conclusiones del cuadro de texto: una por línea, sin viñetas ni líneas vacías. */
export function lineasDeConclusiones(texto: string): string[] {
  return texto
    .split('\n')
    .map((linea) => linea.replace(/^\s*[•\-*·]\s*/, '').trim())
    .filter(Boolean);
}

/** Tipos de accesorios y equipos cuyos datos en pantalla difieren de los de la instalación. */
export function elementosCambiados(
  expediente: Expediente,
  borrador: Borrador,
): ElementosInstalacion {
  const enPantalla = normalizarElementos(borrador.elementos);
  const guardados = normalizarElementos(expediente.elementosInstalacion);
  return Object.fromEntries(
    ELEMENTOS_INSTALACION.flatMap(({ clave }) => {
      const filas = enPantalla[clave] ?? [];
      return JSON.stringify(filas) === JSON.stringify(guardados[clave] ?? [])
        ? []
        : [[clave, filas]];
    }),
  );
}

/** Cuerpo de `PUT /expedientes-acta/:id`: solo lo que difiere de lo automático. */
export function aCuerpo(expediente: Expediente, borrador: Borrador): GuardarExpediente {
  const campos: Record<string, string> = {};
  for (const campo of expediente.campos) {
    const valor = (borrador.campos[campo.clave] ?? '').trim();
    if (valor !== campo.automatico) campos[campo.clave] = valor;
  }

  const tanques: GuardarExpediente['datos']['tanques'] = {};
  for (const tanque of tanquesEditables(expediente)) {
    const enPantalla = borrador.tanques[String(tanque.id)];
    if (!enPantalla) continue;
    const cambio: GuardarExpediente['datos']['tanques'][string] = {};
    for (const { clave } of DATOS_TANQUE) {
      const valor = (enPantalla.valores[clave] ?? '').trim();
      if (valor !== tanque.automatico[clave]) cambio[clave] = valor;
    }
    const accesorios = normalizarAccesorios(enPantalla.accesorios);
    if (
      JSON.stringify(accesorios) !== JSON.stringify(normalizarAccesorios(tanque.accesoriosTanque))
    ) {
      cambio.accesorios = accesorios;
    }
    if (Object.keys(cambio).length > 0) tanques[String(tanque.id)] = cambio;
  }

  const conclusiones = lineasDeConclusiones(borrador.conclusiones);
  const observaciones: Observaciones = {};
  for (const { clave } of ZONAS_OBSERVACION) {
    const lineas = lineasDeConclusiones(borrador.observaciones[clave]);
    if (lineas.length) observaciones[clave] = lineas;
  }
  const observacionesEquipos: ObservacionesEquipos = {};
  for (const { clave } of ELEMENTOS_INSTALACION) {
    const observacion = borrador.observacionesEquipos[clave]?.trim();
    if (observacion) observacionesEquipos[clave] = observacion;
  }
  return {
    datos: {
      campos,
      documentos: { ...borrador.documentos },
      conclusiones: conclusiones.length ? conclusiones : null,
      tanques,
      gruposLinea: { ...borrador.gruposLinea },
      // En orden, para que marcar y desmarcar no cuente como un cambio.
      lineasConNota: [...borrador.lineasConNota].sort((a, b) => Number(a) - Number(b)),
      tanqueNuevoId: borrador.tanqueNuevoId,
      formatoInforme:
        borrador.formatoInforme === expediente.formatoAutomatico ? null : borrador.formatoInforme,
      elementos: elementosCambiados(expediente, borrador),
      recomendaciones: lineasDeConclusiones(borrador.recomendaciones),
      observaciones,
      observacionesEquipos,
    },
    responsableId: borrador.responsableId,
    cotizadorId: borrador.cotizadorId,
    ingenieroId: borrador.ingenieroId,
    incluirLegajo: borrador.incluirLegajo,
  };
}

/** `true` si hay algo en pantalla que todavía no se guardó. */
export function hayCambios(expediente: Expediente, borrador: Borrador): boolean {
  return (
    JSON.stringify(aCuerpo(expediente, borrador)) !==
    JSON.stringify(aCuerpo(expediente, aBorrador(expediente)))
  );
}

/** Cambia un dato de un accesorio sin mutar el borrador. */
export function conAccesorio(
  accesorios: AccesoriosTanque,
  accesorio: (typeof ACCESORIOS_TANQUE)[number]['clave'],
  dato: (typeof DATOS_ACCESORIO)[number]['clave'],
  valor: string,
): AccesoriosTanque {
  return { ...accesorios, [accesorio]: { ...accesorios[accesorio], [dato]: valor } };
}
