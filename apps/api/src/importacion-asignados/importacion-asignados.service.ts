import { createHash } from 'node:crypto';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import {
  clasificarFila,
  codigoCatalogo,
  codigoLote,
  coincideEncabezado,
  COLUMNAS_ASIGNADOS,
  HOJA_ASIGNADOS,
  leerCodigoActa,
  leerFilaAsignado,
  normalizarNombre,
  tanquePorIdentificador,
  VALORES_VACIOS,
  type CambioImportacion,
  type ColumnaAsignados,
  type FilaAsignado,
  type MotivoOmision,
  type ValoresFila,
  separarContacto,
} from '@citec/shared';
import { z } from 'zod';
import { BitacoraService, EntradaBitacora } from '../bitacora/bitacora.service.js';
import { ArchivoSubido, leerExcel } from '../comun/excel.js';
import { UsuarioSesion } from '../comun/sesion.js';
import { Prisma } from '../generated/prisma/client.js';
import { TipoCatalogo } from '../generated/prisma/enums.js';
import { PrismaService, Tx } from '../prisma/prisma.service.js';
import { aDia, aFecha } from '../tarifario/utiles.js';
import { hoyEnLima } from '../tipo-cambio/tipo-cambio.module.js';
import { FiltroLotes } from './esquemas.js';

// ───────────── Resultado (vista previa y carga) ─────────────

export interface FilaNueva {
  fila: number;
  codigoActa: string;
  instalacion: string;
  razonSocial: string;
  instalacionNueva: boolean;
  servicioSolgas: string;
  actividad: string;
  base: string;
  tanque: string | null;
  fechaAsignacion: string;
  fechaLimite: string | null;
  /** Solo después de cargar. */
  servicioId?: number;
}

export interface FilaActualizada {
  fila: number;
  codigoActa: string;
  servicioId: number;
  instalacion: string;
  cambios: CambioImportacion[];
}

export interface FilaOmitida {
  fila: number;
  codigoActa: string;
  instalacion: string;
  motivo: MotivoOmision;
  servicioId: number | null;
}

export interface FilaConError {
  fila: number;
  codigoActa: string | null;
  motivos: string[];
}

export interface CatalogoNuevo {
  tipo: TipoCatalogo;
  nombre: string;
}

export interface DetalleLote {
  nuevos: FilaNueva[];
  actualizados: FilaActualizada[];
  omitidos: FilaOmitida[];
  errores: FilaConError[];
  /** N.° de las instalaciones que se crean. */
  instalacionesNuevas: string[];
  /** Valores que se agregan a los catálogos. */
  catalogosNuevos: CatalogoNuevo[];
}

export interface ResultadoImportacionAsignados extends DetalleLote {
  simulado: boolean;
  cargado: boolean;
  lote: { id: number; codigo: string } | null;
  archivo: { nombre: string; sha256: string };
  /** Un lote anterior con el mismo archivo (mismo contenido). */
  yaImportado: { id: number; codigo: string; creadoEn: Date } | null;
  resumen: {
    filas: number;
    nuevos: number;
    actualizados: number;
    omitidos: number;
    conError: number;
  };
}

/** Catálogos que se alimentan con cada importación, con la columna de la que salen. */
const CATALOGOS_IMPORTACION = {
  SERVICIO_SOLGAS: 'servicio',
  ALCANCE: 'alcance',
  RUBRO: 'rubro',
  CLASIFICACION: 'clasificacion',
} as const satisfies Partial<Record<TipoCatalogo, keyof FilaAsignado>>;

type TipoCatalogoImportacion = keyof typeof CATALOGOS_IMPORTACION;

interface ItemCatalogo {
  id: number;
  tipo: TipoCatalogo;
  codigo: string;
  nombre: string;
  actividadId: number | null;
}

/** Fila leída y clasificada, con lo necesario para escribirla. */
type FilaAnalizada =
  | {
      tipo: 'ERROR';
      numero: number;
      /** `null` si la fila no se pudo leer. */
      fila: FilaAsignado | null;
      codigoActa: string | null;
      motivos: string[];
    }
  | { tipo: 'OMITIDO'; numero: number; fila: FilaAsignado; salida: FilaOmitida }
  | {
      tipo: 'ACTUALIZADO';
      numero: number;
      fila: FilaAsignado;
      servicioId: number;
      cambios: CambioImportacion[];
    }
  | {
      tipo: 'NUEVO';
      numero: number;
      fila: FilaAsignado;
      baseId: number;
      actividadId: number;
      actividadNombre: string;
      baseCodigo: string;
      tanque: { id: number; serie: string } | null;
      codigoServicio: string;
      activoActa: string;
    };

const TITULOS = Object.values(COLUMNAS_ASIGNADOS).map((columna) => columna.titulo);
const OPCIONALES = Object.values(COLUMNAS_ASIGNADOS)
  .filter((columna) => !columna.requerida)
  .map((columna) => columna.titulo);

/** Hasta ~2000 filas en una sola transacción. */
const OPCIONES_TRANSACCION = { timeout: 180_000, maxWait: 10_000 };

interface ContactoInstalacion {
  contactoNombre: string | null;
  contactoTelefono: string | null;
  contactoCorreo: string | null;
}

/**
 * REQ-130: Solgas a veces escribe el nombre, el teléfono y el correo en una sola celda. Si la
 * instalación ya tiene contacto no se agrega nada: el teléfono podría ser de otra persona. Lo que
 * no entra en su campo se deja junto en el nombre, para corregirlo en la ficha del servicio.
 */
function contactoDelArchivo(
  celda: string | null,
  existente: ContactoInstalacion | undefined,
): ContactoInstalacion {
  const junto = {
    contactoNombre: recortar(celda, 120),
    contactoTelefono: null,
    contactoCorreo: null,
  };
  if (!celda || existente?.contactoNombre) return junto;
  const { nombre, telefono, correo } = separarContacto({
    nombre: celda,
    telefono: existente?.contactoTelefono ?? '',
    correo: existente?.contactoCorreo ?? '',
  });
  const cabe =
    telefono.length <= 60 &&
    (correo === '' || (correo.length <= 120 && z.email().safeParse(correo).success));
  if (!cabe) return junto;
  return {
    contactoNombre: recortar(nombre || null, 120),
    contactoTelefono: telefono || null,
    contactoCorreo: correo || null,
  };
}

const recortar = (texto: string | null, max: number) =>
  texto === null ? null : texto.length > max ? texto.slice(0, max) : texto;

const seleccionExistente = {
  id: true,
  codigoActa: true,
  anuladoEn: true,
  fechaAsignacion: true,
  fechaLimite: true,
  ingenieroSolgas: true,
  servicioSolgas: { select: { nombre: true } },
  clasificacion: { select: { nombre: true } },
  alcance: { select: { nombre: true } },
} as const satisfies Prisma.ServicioSelect;

type ServicioExistente = Prisma.ServicioGetPayload<{ select: typeof seleccionExistente }>;

@Injectable()
export class ImportacionAsignadosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly bitacora: BitacoraService,
  ) {}

  // ───────────── Importación ─────────────

  /**
   * Lee el Excel de asignados, lo clasifica fila por fila y, si no es simulación, lo carga como un
   * lote en una sola transacción. Las filas con error no detienen el lote: quedan en el detalle.
   */
  async importar(
    archivo: ArchivoSubido | undefined,
    simular: boolean,
    autor: UsuarioSesion,
  ): Promise<ResultadoImportacionAsignados> {
    const { filas: filasExcel, errores: erroresArchivo } = await leerExcel(archivo, TITULOS, {
      hoja: HOJA_ASIGNADOS,
      vacios: VALORES_VACIOS,
      opcionales: OPCIONALES,
      coincide: coincideEncabezado,
    });
    if (erroresArchivo.length > 0) {
      const faltan = erroresArchivo.filter((e) => e.fila === 1).map((e) => `«${e.columna}»`);
      throw new BadRequestException(
        faltan.length > 0 && erroresArchivo[0]!.mensaje.startsWith('Falta')
          ? `No es el Excel de asignados de Solgas: faltan las columnas ${faltan.join(', ')}`
          : erroresArchivo[0]!.mensaje,
      );
    }
    const sha256 = createHash('sha256').update(archivo!.buffer).digest('hex');
    const nombreArchivo = archivo!.originalname.slice(0, 260);

    const leidas = filasExcel.map((filaExcel) => {
      const valores: ValoresFila = {};
      for (const [clave, columna] of Object.entries(COLUMNAS_ASIGNADOS)) {
        valores[clave as ColumnaAsignados] = filaExcel.texto(columna.titulo, 100_000, false);
      }
      return { numero: filaExcel.fila, ...leerFilaAsignado(valores) };
    });

    return this.prisma.$transaction(async (tx) => {
      const yaImportado = await tx.loteImportacion.findFirst({
        where: { archivoSha256: sha256 },
        orderBy: { id: 'desc' },
        select: { id: true, codigo: true, creadoEn: true },
      });
      const contexto = await this.cargarContexto(tx, leidas);
      const analizadas = this.analizar(leidas, contexto);
      const detalle = this.detalle(analizadas, contexto);
      const resultado: ResultadoImportacionAsignados = {
        ...detalle,
        simulado: simular,
        cargado: false,
        lote: null,
        archivo: { nombre: nombreArchivo, sha256 },
        yaImportado,
        resumen: {
          filas: leidas.length,
          nuevos: detalle.nuevos.length,
          actualizados: detalle.actualizados.length,
          omitidos: detalle.omitidos.length,
          conError: detalle.errores.length,
        },
      };
      if (simular) return resultado;

      const lote = await this.crearLote(tx, resultado, autor);
      await this.escribir(tx, analizadas, contexto, detalle, lote, autor);
      await tx.loteImportacion.update({
        where: { id: lote.id },
        data: { detalle: detalle as unknown as Prisma.InputJsonValue },
      });
      return { ...resultado, ...detalle, cargado: true, lote };
    }, OPCIONES_TRANSACCION);
  }

  // ───────────── Lotes ─────────────

  async listarLotes(filtro: FiltroLotes) {
    const [total, datos] = await Promise.all([
      this.prisma.loteImportacion.count(),
      this.prisma.loteImportacion.findMany({
        orderBy: { id: 'desc' },
        skip: (filtro.pagina - 1) * filtro.porPagina,
        take: filtro.porPagina,
        select: {
          id: true,
          codigo: true,
          archivoNombre: true,
          creadoEn: true,
          filas: true,
          nuevos: true,
          actualizados: true,
          omitidos: true,
          conError: true,
          usuario: { select: { id: true, nombre: true } },
        },
      }),
    ]);
    return { total, pagina: filtro.pagina, porPagina: filtro.porPagina, datos };
  }

  async obtenerLote(id: number) {
    const lote = await this.prisma.loteImportacion.findUnique({
      where: { id },
      select: {
        id: true,
        codigo: true,
        archivoNombre: true,
        archivoSha256: true,
        creadoEn: true,
        filas: true,
        nuevos: true,
        actualizados: true,
        omitidos: true,
        conError: true,
        detalle: true,
        usuario: { select: { id: true, nombre: true } },
      },
    });
    if (!lote) throw new NotFoundException('No se encontró el lote de importación');
    return lote;
  }

  // ───────────── Análisis ─────────────

  private async cargarContexto(tx: Tx, leidas: { fila: FilaAsignado | null }[]) {
    const validas = leidas.flatMap((l) => (l.fila ? [l.fila] : []));
    const actas = [...new Set(validas.map((f) => f.codigoActa))];
    const numeros = [...new Set(validas.map((f) => f.numeroInstalacion))];

    // En secuencia: dentro de una transacción todas las consultas van por la misma conexión.
    const servicios = await tx.servicio.findMany({
      where: { codigoActa: { in: actas } },
      select: seleccionExistente,
    });
    const instalaciones = await tx.instalacion.findMany({
      where: { numero: { in: numeros } },
      select: {
        id: true,
        numero: true,
        baseId: true,
        activo: true,
        direccion: true,
        provincia: true,
        departamento: true,
        contactoNombre: true,
        contactoTelefono: true,
        contactoCorreo: true,
        rubroId: true,
        tanques: { where: { activo: true }, select: { id: true, serie: true } },
      },
    });
    const bases = await tx.base.findMany({
      where: { activo: true },
      select: { id: true, codigo: true },
    });
    const catalogos = await tx.catalogoItem.findMany({
      where: { tipo: { in: Object.keys(CATALOGOS_IMPORTACION) as TipoCatalogo[] } },
      select: { id: true, tipo: true, codigo: true, nombre: true, actividadId: true },
      orderBy: [{ activo: 'desc' }, { id: 'asc' }],
    });
    const actividades = await tx.actividadPrincipal.findMany({
      select: { id: true, nombre: true, activo: true, codigoServicioId: true, activoActaId: true },
    });
    const codigosActa = await tx.catalogoItem.findMany({
      where: { tipo: { in: ['CODIGO_SERVICIO', 'ACTIVO_ACTA'] }, activo: true },
      select: { id: true, tipo: true, codigo: true },
    });

    // Catálogos por nombre normalizado (el primero activo gana si hubiera dos parecidos).
    const porNombre = new Map<TipoCatalogo, Map<string, ItemCatalogo>>();
    const codigosOcupados = new Map<TipoCatalogo, Set<string>>();
    for (const item of catalogos) {
      const mapa = porNombre.get(item.tipo) ?? new Map<string, ItemCatalogo>();
      const clave = normalizarNombre(item.nombre);
      if (!mapa.has(clave)) mapa.set(clave, item);
      porNombre.set(item.tipo, mapa);
      const ocupados = codigosOcupados.get(item.tipo) ?? new Set<string>();
      ocupados.add(item.codigo);
      codigosOcupados.set(item.tipo, ocupados);
    }

    return {
      servicios: new Map<string, ServicioExistente>(servicios.map((s) => [s.codigoActa, s])),
      instalaciones: new Map(instalaciones.map((i) => [i.numero, i])),
      basePorCodigo: new Map(bases.map((b) => [b.codigo, b.id])),
      porNombre,
      codigosOcupados,
      actividades: new Map(actividades.map((a) => [a.id, a])),
      codigosActa: new Map(codigosActa.map((c) => [`${c.tipo}:${c.codigo}`, c.id])),
    };
  }

  private analizar(
    leidas: { numero: number; fila: FilaAsignado | null; errores: string[] }[],
    contexto: Awaited<ReturnType<ImportacionAsignadosService['cargarContexto']>>,
  ): FilaAnalizada[] {
    const vistas = new Map<string, number>();
    return leidas.map(({ numero, fila, errores }): FilaAnalizada => {
      if (!fila) return { tipo: 'ERROR', numero, fila: null, codigoActa: null, motivos: errores };
      const anterior = vistas.get(fila.codigoActa);
      if (anterior !== undefined) {
        return {
          tipo: 'ERROR',
          numero,
          fila,
          codigoActa: fila.codigoActa,
          motivos: [`Código de acta repetido en el archivo (fila ${anterior})`],
        };
      }
      vistas.set(fila.codigoActa, numero);

      const existente = contexto.servicios.get(fila.codigoActa) ?? null;
      const instalacion = contexto.instalaciones.get(fila.numeroInstalacion) ?? null;

      // Lo que se necesita para crear el servicio (solo cuenta si no existe).
      const erroresNuevo: string[] = [];
      const acta = leerCodigoActa(fila.codigoActa);
      const baseId = acta ? contexto.basePorCodigo.get(acta.base) : undefined;
      if (!acta || baseId === undefined) {
        erroresNuevo.push(
          'El código de acta no trae una base reconocible (CTL, CTN o CTS): regístralo a mano',
        );
      }
      const servicioSolgas = contexto.porNombre
        .get('SERVICIO_SOLGAS')
        ?.get(normalizarNombre(fila.servicio));
      const actividad = servicioSolgas?.actividadId
        ? contexto.actividades.get(servicioSolgas.actividadId)
        : undefined;
      if (!actividad) {
        erroresNuevo.push(
          `El servicio de Solgas «${fila.servicio}» no está mapeado a una actividad principal (Maestros → Catálogos → Servicios de Solgas)`,
        );
      } else if (!actividad.activo) {
        erroresNuevo.push(`La actividad «${actividad.nombre}» está inactiva`);
      }
      if (instalacion && !instalacion.activo) {
        erroresNuevo.push(`La instalación ${fila.numeroInstalacion} está inactiva`);
      }

      const clasificacion = clasificarFila({
        fila,
        existente: existente
          ? {
              anulado: existente.anuladoEn !== null,
              datos: {
                servicioSolgas: existente.servicioSolgas?.nombre ?? null,
                clasificacion: existente.clasificacion?.nombre ?? null,
                alcance: existente.alcance?.nombre ?? null,
                ingenieroSolgas: existente.ingenieroSolgas,
                fechaAsignacion: aDia(existente.fechaAsignacion),
                fechaLimite: existente.fechaLimite ? aDia(existente.fechaLimite) : null,
              },
            }
          : null,
        erroresNuevo,
      });

      switch (clasificacion.tipo) {
        case 'ERROR':
          return {
            tipo: 'ERROR',
            numero,
            fila,
            codigoActa: fila.codigoActa,
            motivos: clasificacion.motivos,
          };
        case 'OMITIDO':
          return {
            tipo: 'OMITIDO',
            numero,
            fila,
            salida: {
              fila: numero,
              codigoActa: fila.codigoActa,
              instalacion: fila.numeroInstalacion,
              motivo: clasificacion.motivo,
              servicioId: existente?.id ?? null,
            },
          };
        case 'ACTUALIZADO':
          return {
            tipo: 'ACTUALIZADO',
            numero,
            fila,
            servicioId: existente!.id,
            cambios: clasificacion.cambios,
          };
        case 'NUEVO': {
          const tanque = instalacion
            ? tanquePorIdentificador(acta!.identificador, instalacion.tanques)
            : null;
          return {
            tipo: 'NUEVO',
            numero,
            fila,
            baseId: baseId!,
            baseCodigo: acta!.base,
            actividadId: actividad!.id,
            actividadNombre: actividad!.nombre,
            tanque,
            codigoServicio: acta!.codigoServicio,
            activoActa: acta!.activo,
          };
        }
      }
    });
  }

  private detalle(
    analizadas: FilaAnalizada[],
    contexto: Awaited<ReturnType<ImportacionAsignadosService['cargarContexto']>>,
  ): DetalleLote {
    const detalle: DetalleLote = {
      nuevos: [],
      actualizados: [],
      omitidos: [],
      errores: [],
      instalacionesNuevas: [],
      catalogosNuevos: [],
    };
    const instalacionesNuevas = new Set<string>();
    for (const a of analizadas) {
      if (a.tipo === 'ERROR') {
        detalle.errores.push({ fila: a.numero, codigoActa: a.codigoActa, motivos: a.motivos });
      } else if (a.tipo === 'OMITIDO') {
        detalle.omitidos.push(a.salida);
      } else if (a.tipo === 'ACTUALIZADO') {
        detalle.actualizados.push({
          fila: a.numero,
          codigoActa: a.fila.codigoActa,
          servicioId: a.servicioId,
          instalacion: a.fila.numeroInstalacion,
          cambios: a.cambios,
        });
      } else {
        const nueva = !contexto.instalaciones.has(a.fila.numeroInstalacion);
        if (nueva) instalacionesNuevas.add(a.fila.numeroInstalacion);
        detalle.nuevos.push({
          fila: a.numero,
          codigoActa: a.fila.codigoActa,
          instalacion: a.fila.numeroInstalacion,
          razonSocial: a.fila.razonSocial,
          instalacionNueva: nueva,
          servicioSolgas: a.fila.servicio,
          actividad: a.actividadNombre,
          base: a.baseCodigo,
          tanque: a.tanque?.serie ?? null,
          fechaAsignacion: a.fila.fechaAsignacion,
          fechaLimite: a.fila.fechaLimite,
        });
      }
    }
    detalle.instalacionesNuevas = [...instalacionesNuevas];

    // Valores nuevos de catálogo: de toda fila legible, aunque tenga error o esté omitida, para
    // poder mapearlos en Maestros antes de la próxima importación.
    const vistos = new Set<string>();
    for (const a of analizadas) {
      if (!a.fila) continue;
      for (const [tipo, columna] of Object.entries(CATALOGOS_IMPORTACION) as [
        TipoCatalogoImportacion,
        keyof FilaAsignado,
      ][]) {
        const nombre = a.fila[columna] as string | null;
        if (!nombre) continue;
        const clave = `${tipo}:${normalizarNombre(nombre)}`;
        if (vistos.has(clave) || contexto.porNombre.get(tipo)?.has(normalizarNombre(nombre))) {
          continue;
        }
        vistos.add(clave);
        detalle.catalogosNuevos.push({ tipo, nombre: nombre.slice(0, 160) });
      }
    }
    return detalle;
  }

  // ───────────── Escritura ─────────────

  private async crearLote(
    tx: Tx,
    resultado: ResultadoImportacionAsignados,
    autor: UsuarioSesion,
  ): Promise<{ id: number; codigo: string }> {
    const dia = hoyEnLima();
    const clave = `LOTE_IMPORTACION:${dia.replaceAll('-', '')}`;
    const correlativo = await tx.correlativo.upsert({
      where: { clave },
      create: { clave, ultimo: 1 },
      update: { ultimo: { increment: 1 } },
      select: { ultimo: true },
    });
    const lote = await tx.loteImportacion.create({
      data: {
        codigo: codigoLote(dia, correlativo.ultimo),
        archivoNombre: resultado.archivo.nombre,
        archivoSha256: resultado.archivo.sha256,
        usuarioId: autor.id,
        ...resultado.resumen,
        detalle: {},
      },
      select: { id: true, codigo: true },
    });
    await this.bitacora.registrar(
      {
        entidad: 'LoteImportacion',
        entidadId: lote.id,
        accion: 'CREAR',
        despues: { codigo: lote.codigo, archivo: resultado.archivo, ...resultado.resumen },
        motivo: 'Importación del Excel de asignados de Solgas',
        usuarioId: autor.id,
      },
      tx,
    );
    return lote;
  }

  private async escribir(
    tx: Tx,
    analizadas: FilaAnalizada[],
    contexto: Awaited<ReturnType<ImportacionAsignadosService['cargarContexto']>>,
    detalle: DetalleLote,
    lote: { id: number; codigo: string },
    autor: UsuarioSesion,
  ) {
    const motivo = `Importación de Solgas, lote ${lote.codigo}`;
    const bitacora: EntradaBitacora[] = [];

    // 1. Catálogos nuevos.
    for (const nuevo of detalle.catalogosNuevos) {
      const ocupados = contexto.codigosOcupados.get(nuevo.tipo) ?? new Set<string>();
      const codigo = codigoCatalogo(nuevo.nombre, ocupados);
      ocupados.add(codigo);
      contexto.codigosOcupados.set(nuevo.tipo, ocupados);
      const ultimo = await tx.catalogoItem.aggregate({
        where: { tipo: nuevo.tipo },
        _max: { orden: true },
      });
      const creado = await tx.catalogoItem.create({
        data: {
          tipo: nuevo.tipo,
          codigo,
          nombre: nuevo.nombre,
          orden: (ultimo._max.orden ?? -1) + 1,
        },
        select: { id: true, tipo: true, codigo: true, nombre: true, actividadId: true },
      });
      const mapa = contexto.porNombre.get(nuevo.tipo) ?? new Map<string, ItemCatalogo>();
      mapa.set(normalizarNombre(nuevo.nombre), creado);
      contexto.porNombre.set(nuevo.tipo, mapa);
      bitacora.push({
        entidad: 'CatalogoItem',
        entidadId: creado.id,
        accion: 'CREAR',
        despues: creado,
        motivo,
        usuarioId: autor.id,
      });
    }
    const idCatalogo = (tipo: TipoCatalogoImportacion, nombre: string | null) =>
      nombre ? (contexto.porNombre.get(tipo)?.get(normalizarNombre(nombre))?.id ?? null) : null;

    // 2. Instalaciones: se crean las que faltan; de las existentes solo se completan datos vacíos.
    const instalacionId = new Map<string, number>();
    for (const a of analizadas) {
      if (a.tipo !== 'NUEVO') continue;
      const { fila } = a;
      if (instalacionId.has(fila.numeroInstalacion)) continue;
      const existente = contexto.instalaciones.get(fila.numeroInstalacion);
      const datosArchivo = {
        direccion: recortar(fila.direccion, 300),
        provincia: recortar(fila.provincia, 80),
        departamento: recortar(fila.departamento, 80),
        ...contactoDelArchivo(fila.contacto, existente),
        rubroId: idCatalogo('RUBRO', fila.rubro),
      };
      if (!existente) {
        const creada = await tx.instalacion.create({
          data: {
            numero: fila.numeroInstalacion,
            razonSocial: recortar(fila.razonSocial, 200)!,
            baseId: a.baseId,
            ...datosArchivo,
          },
          select: { id: true, numero: true, razonSocial: true, baseId: true },
        });
        instalacionId.set(fila.numeroInstalacion, creada.id);
        bitacora.push({
          entidad: 'Instalacion',
          entidadId: creada.id,
          accion: 'CREAR',
          despues: { ...creada, ...datosArchivo },
          motivo,
          usuarioId: autor.id,
        });
        continue;
      }
      instalacionId.set(fila.numeroInstalacion, existente.id);
      const completar = Object.fromEntries(
        Object.entries(datosArchivo).filter(
          ([campo, valor]) =>
            valor !== null && existente[campo as keyof typeof datosArchivo] === null,
        ),
      );
      if (Object.keys(completar).length > 0) {
        await tx.instalacion.update({ where: { id: existente.id }, data: completar });
        bitacora.push({
          entidad: 'Instalacion',
          entidadId: existente.id,
          accion: 'EDITAR',
          antes: Object.fromEntries(Object.keys(completar).map((campo) => [campo, null])),
          despues: completar,
          motivo: `${motivo} (se completan datos vacíos)`,
          usuarioId: autor.id,
        });
      }
    }

    // 3. Servicios nuevos: pendientes, sin ficha y con la base por confirmar.
    // Misma lógica que `ServiciosService.crearEnTx`: base leída del acta, tanque activo cuya serie
    // coincide con el identificador y código de servicio/activo del acta o, si no, los de la
    // actividad. No se llama a `crearEnTx` por fila porque la importación debe aceptar actividades
    // de tanque sin tanque identificado (se completa en Operaciones) y escribir hasta ~2000 filas
    // con el contexto ya cargado; quedan listos para el alta guiada (sin ficha).
    const servicioIdPorActa = new Map<string, number>();
    for (const a of analizadas) {
      if (a.tipo !== 'NUEVO') continue;
      const { fila } = a;
      const actividad = contexto.actividades.get(a.actividadId)!;
      const creado = await tx.servicio.create({
        data: {
          codigoActa: fila.codigoActa,
          instalacionId: instalacionId.get(fila.numeroInstalacion)!,
          baseId: a.baseId,
          baseConfirmada: false,
          actividadId: a.actividadId,
          tanqueId: a.tanque?.id ?? null,
          codigoServicioId:
            contexto.codigosActa.get(`CODIGO_SERVICIO:${a.codigoServicio}`) ??
            actividad.codigoServicioId,
          activoActaId:
            contexto.codigosActa.get(`ACTIVO_ACTA:${a.activoActa}`) ?? actividad.activoActaId,
          fechaAsignacion: aFecha(fila.fechaAsignacion)!,
          fechaLimite: fila.fechaLimite ? aFecha(fila.fechaLimite) : null,
          ingenieroSolgas: recortar(fila.ingeniero, 120),
          servicioSolgasId: idCatalogo('SERVICIO_SOLGAS', fila.servicio),
          clasificacionId: idCatalogo('CLASIFICACION', fila.clasificacion),
          alcanceId: idCatalogo('ALCANCE', fila.alcance),
          loteId: lote.id,
          historial: {
            create: {
              tipo: 'CREACION',
              comentario: `Importado de Solgas en el lote ${lote.codigo}`,
              despues: { estado: 'PENDIENTE', codigoActa: fila.codigoActa },
              usuarioId: autor.id,
            },
          },
        },
        select: { id: true, codigoActa: true, baseId: true, actividadId: true, estado: true },
      });
      servicioIdPorActa.set(creado.codigoActa, creado.id);
      bitacora.push({
        entidad: 'Servicio',
        entidadId: creado.id,
        accion: 'CREAR',
        despues: creado,
        motivo,
        usuarioId: autor.id,
      });
    }
    for (const nuevo of detalle.nuevos) nuevo.servicioId = servicioIdPorActa.get(nuevo.codigoActa);

    // 4. Servicios existentes con cambios: se actualizan los datos de Solgas y quedan marcados.
    for (const a of analizadas) {
      if (a.tipo !== 'ACTUALIZADO') continue;
      const datos: Prisma.ServicioUncheckedUpdateInput = { revisarImportacion: true };
      for (const cambio of a.cambios) {
        switch (cambio.campo) {
          case 'servicioSolgas':
            datos.servicioSolgasId = idCatalogo('SERVICIO_SOLGAS', cambio.despues);
            break;
          case 'clasificacion':
            datos.clasificacionId = idCatalogo('CLASIFICACION', cambio.despues);
            break;
          case 'alcance':
            datos.alcanceId = idCatalogo('ALCANCE', cambio.despues);
            break;
          case 'ingenieroSolgas':
            datos.ingenieroSolgas = recortar(cambio.despues, 120);
            break;
          case 'fechaAsignacion':
            datos.fechaAsignacion = aFecha(cambio.despues)!;
            break;
          case 'fechaLimite':
            datos.fechaLimite = aFecha(cambio.despues)!;
            break;
        }
      }
      await tx.servicio.update({ where: { id: a.servicioId }, data: datos });
      const cambios = a.cambios as unknown as Prisma.InputJsonValue;
      await tx.historialServicio.create({
        data: {
          servicioId: a.servicioId,
          tipo: 'IMPORTACION',
          comentario: `Lote ${lote.codigo}`,
          despues: cambios,
          usuarioId: autor.id,
        },
      });
      bitacora.push({
        entidad: 'Servicio',
        entidadId: a.servicioId,
        accion: 'IMPORTACION',
        antes: Object.fromEntries(a.cambios.map((c) => [c.campo, c.antes])),
        despues: Object.fromEntries(a.cambios.map((c) => [c.campo, c.despues])),
        motivo,
        usuarioId: autor.id,
      });
    }

    await this.bitacora.registrarVarios(bitacora, tx);
  }
}
