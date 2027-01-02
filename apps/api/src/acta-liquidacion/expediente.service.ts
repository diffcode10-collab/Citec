import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  RequestTimeoutException,
} from '@nestjs/common';
import {
  claveCasillero,
  MAXIMO_FOTOS_EXPEDIENTE,
  MAXIMO_GRUPOS_EXPEDIENTE,
  NOMBRE_TIPO_ANEXO,
  normalizarAccesorios,
  normalizarElementos,
  estadoExpediente,
  plazoCierre,
  type TipoAnexo,
  vaTrasLaCotizacion,
  type AvisoActa,
} from '@citec/shared';
import { extname } from 'node:path';
import { ArchivoRecibido } from '../archivos/almacenamiento.js';
import { ArchivosService } from '../archivos/archivos.service.js';
import { BitacoraService } from '../bitacora/bitacora.service.js';
import { INFORME_POR_RESOLVER } from '../campo/por-resolver.js';
import { exigirBase, filtroBase, UsuarioSesion } from '../comun/sesion.js';
import { nombreArchivo } from '../documentos/formato.js';
import { PdfService } from '../documentos/pdf.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { ParametrosService } from '../parametros/parametros.module.js';
import { conCoordenadas } from '../instalaciones/coordenadas.js';
import { PrismaService, Tx } from '../prisma/prisma.service.js';
import { DIAS_VIGENTES } from '../programacion/resumen.js';
import { hoy } from '../tarifario/utiles.js';
import { hoyEnLima } from '../tipo-cambio/tipo-cambio.module.js';
import { leerImagen, wordExpediente, type ImagenWord } from './expediente.docx.js';
import {
  ActualizarElementos,
  ActualizarTanque,
  ConsultaLista,
  GrupoFoto,
  GuardarExpediente,
  leerDatos,
  Ordenar,
  TANQUE_POR_ESCRIBIR,
} from './esquemas.js';
import { avisosDelActa } from './avisos.js';
import {
  armarExpediente,
  candidatosATanqueNuevo,
  casillerosDelServicio,
  clavesDeCasilleros,
  conclusionesPropuestas,
  esRotacion,
  plantillaDelServicio,
  seleccionExpediente,
  tanquesDelServicio,
  type ExpedienteArmado,
} from './expediente.js';
import { ajustesCierre, EJECUTADOS, EN_EJECUCION_CON_FOTOS } from './cierre.js';
import { htmlDeTanda, tandasDelExpediente, type Tanda } from './expediente.html.js';
import { MIMES_UNIBLES, unirPdf, type ParteDelExpediente } from './unir-pdf.js';

const MENSAJE_SIN_FINAL =
  'El PDF definitivo se genera cuando el servicio tiene valorización FINAL. Mientras tanto puedes armar el expediente y ver la vista previa';

/** Peso máximo de una foto del informe (la web la reduce antes de subirla). */
export const MAX_BYTES_FOTO = 8 * 1024 * 1024;
const MAXIMO_ANEXOS = 20;
/**
 * Peso máximo del PDF definitivo (REQ-149). No pasa por el tope de los archivos que sube el
 * usuario: un preventivo de 8 tanques, con sus 230 fotos y el legajo, ronda los 100 MB.
 */
export const MAX_BYTES_EXPEDIENTE = 200 * 1024 * 1024;

/** Punto del informe al que va una foto de campo: un casillero de la plantilla o un trabajo. */
export type PuntoDelInforme =
  | { plantillaItemId: number; tanqueId: number | null }
  /** Trabajo agregado desde la app: el id de la operación que lo creó. */
  | { trabajo: string };

const EXTENSIONES_FOTO = ['.jpg', '.jpeg', '.png', '.webp'];
export const EXTENSIONES_UNIBLES = ['.pdf', '.jpg', '.jpeg', '.png'];

/** Rechaza con un mensaje claro un archivo cuya extensión no sirve para ese uso. */
export function exigirExtension(
  archivo: ArchivoRecibido | undefined,
  permitidas: string[],
  mensaje: string,
): void {
  if (!archivo?.buffer?.length) return; // `validarArchivo` avisa que falta el archivo
  if (!permitidas.includes(extname(archivo.originalname).toLowerCase())) {
    throw new BadRequestException(mensaje);
  }
}

const seleccionFila = {
  id: true,
  codigoActa: true,
  culminadoEn: true,
  montoFinal: true,
  base: { select: { codigo: true } },
  actividad: { select: { nombre: true } },
  instalacion: { select: { numero: true, razonSocial: true } },
  controlSolgas: { select: { fechaEnvio: true } },
  versiones: { where: { estado: 'FINAL' }, select: { id: true }, take: 1 },
  dias: { where: { estado: { in: DIAS_VIGENTES } }, select: { estado: true } },
  _count: { select: { informesCampo: { where: INFORME_POR_RESOLVER } } },
  expedienteActa: {
    select: {
      actualizadoEn: true,
      versiones: {
        orderBy: { numero: 'desc' },
        take: 1,
        select: { numero: true, creadoEn: true },
      },
      _count: {
        select: {
          adjuntos: { where: { clase: 'FOTO', retiradoEn: null, grupo: { retiradoEn: null } } },
        },
      },
    },
  },
} as const satisfies Prisma.ServicioSelect;

/** El expediente con lo que conviene revisar antes de enviarlo (REQ-154). */
export type ExpedienteConAvisos = ExpedienteArmado & { avisos: AvisoActa[] };

@Injectable()
export class ExpedienteService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly bitacora: BitacoraService,
    private readonly archivos: ArchivosService,
    private readonly pdf: PdfService,
    private readonly parametros: ParametrosService,
  ) {}

  /**
   * Servicios con el estado de su expediente. Primero los que la cuadrilla todavía trabaja y ya
   * mandan fotos (REQ-158), con su avance; después los ejecutados, del más reciente al más antiguo.
   * El filtro de fechas es por la de ejecución: con él solo salen los ejecutados.
   */
  async listar(consulta: ConsultaLista, usuario: UsuarioSesion) {
    const culminado: Prisma.DateTimeNullableFilter = {};
    // Los días del filtro son días del Perú (UTC−5).
    if (consulta.desde) culminado.gte = new Date(`${consulta.desde}T05:00:00Z`);
    if (consulta.hasta) {
      culminado.lt = new Date(new Date(`${consulta.hasta}T05:00:00Z`).getTime() + 86_400_000);
    }
    const q = consulta.q;
    const porFechas = Boolean(consulta.desde || consulta.hasta);
    const filtros: Prisma.ServicioWhereInput[] = [
      filtroBase(usuario),
      consulta.baseId ? { baseId: consulta.baseId } : {},
      q
        ? {
            OR: [
              { codigoActa: { contains: q, mode: 'insensitive' } },
              { instalacion: { numero: { contains: q, mode: 'insensitive' } } },
              { instalacion: { razonSocial: { contains: q, mode: 'insensitive' } } },
            ],
          }
        : {},
    ];
    const buscar = (
      where: Prisma.ServicioWhereInput,
      orderBy: Prisma.ServicioOrderByWithRelationInput[],
    ) =>
      this.prisma.servicio.findMany({
        where: { AND: [where, ...filtros] },
        orderBy,
        take: 500,
        select: seleccionFila,
      });
    const [enEjecucion, ejecutados] = await Promise.all([
      porFechas
        ? []
        : buscar(EN_EJECUCION_CON_FOTOS, [{ fechaProgramada: 'desc' }, { id: 'desc' }]),
      buscar({ AND: [EJECUTADOS, porFechas ? { culminadoEn: culminado } : {}] }, [
        { culminadoEn: { sort: 'desc', nulls: 'last' } },
        { id: 'desc' },
      ]),
    ]);
    const ajustes = { ...(await ajustesCierre(this.parametros)), hoy: hoyEnLima() };
    return [...enEjecucion, ...ejecutados].map((s, i) => ({
      servicioId: s.id,
      codigoActa: s.codigoActa,
      base: s.base.codigo,
      actividad: s.actividad.nombre,
      numeroInstalacion: s.instalacion.numero,
      cliente: s.instalacion.razonSocial,
      culminadoEn: s.culminadoEn,
      montoFinal: s.montoFinal,
      tieneFinal: s.versiones.length > 0,
      ultimaVersion: s.expedienteActa?.versiones[0]?.numero ?? null,
      estado: estadoExpediente({
        existe: s.expedienteActa !== null,
        actualizadoEn: s.expedienteActa?.actualizadoEn,
        ultimaVersionEn: s.expedienteActa?.versiones[0]?.creadoEn,
        enviadoEn: s.controlSolgas?.fechaEnvio,
      }),
      cierre: plazoCierre(
        {
          culminadoEn: s.culminadoEn,
          completo: Boolean(s.expedienteActa?.versiones.length || s.controlSolgas?.fechaEnvio),
        },
        ajustes,
      ),
      /** Informes de campo que esperan el OK. */
      porAprobar: s._count.informesCampo,
      /** Solo mientras se ejecuta: cuánto va y cuánto llegó. */
      avance:
        i < enEjecucion.length
          ? {
              diasCerrados: s.dias.filter((d) => d.estado === 'EJECUTADO').length,
              dias: s.dias.length,
              fotos: s.expedienteActa?._count.adjuntos ?? 0,
            }
          : null,
    }));
  }

  async obtener(servicioId: number, usuario: UsuarioSesion): Promise<ExpedienteConAvisos> {
    const servicio = await this.leer(this.prisma, servicioId, usuario);
    const expediente = armarExpediente(servicio, hoy());
    return {
      ...expediente,
      avisos: await avisosDelActa(this.prisma, servicio, expediente, usuario),
    };
  }

  /** Propuesta de conclusiones; no guarda nada. */
  async proponerConclusiones(servicioId: number, usuario: UsuarioSesion) {
    return conclusionesPropuestas(await this.leer(this.prisma, servicioId, usuario));
  }

  /** Guarda lo corregido en el acta, los firmantes elegidos y si se adjunta el legajo. */
  async guardar(servicioId: number, cambio: GuardarExpediente, autor: UsuarioSesion) {
    await this.prisma.$transaction(async (tx) => {
      const servicio = await this.leerEditable(tx, servicioId, autor);
      const elegidos = [cambio.responsableId, cambio.cotizadorId, cambio.ingenieroId].filter(
        (id): id is number => id !== null,
      );
      if (elegidos.length) {
        const existentes = await tx.firmante.findMany({
          where: { id: { in: elegidos } },
          select: { id: true },
        });
        if (existentes.length !== new Set(elegidos).size) {
          throw new BadRequestException('Uno de los firmantes elegidos ya no existe');
        }
      }
      const candidatos = esRotacion(servicio) ? candidatosATanqueNuevo(servicio) : [];
      if (
        cambio.datos.tanqueNuevoId !== null &&
        !candidatos.some((t) => t.id === cambio.datos.tanqueNuevoId)
      ) {
        throw new BadRequestException(
          'El tanque nuevo debe ser otro tanque activo de la misma instalación, en una rotación',
        );
      }
      const tanques = new Set(
        [
          ...tanquesDelServicio(servicio),
          ...candidatos,
          ...(esRotacion(servicio) ? [{ id: TANQUE_POR_ESCRIBIR }] : []),
        ].map((t) => String(t.id)),
      );
      if (Object.keys(cambio.datos.tanques).some((id) => !tanques.has(id))) {
        throw new BadRequestException('Uno de los tanques no pertenece a este servicio');
      }
      const lineas = new Set((servicio.versiones[0]?.lineas ?? []).map((l) => String(l.id)));
      // Lo marcado en una línea que ya no está en la valorización se descarta en silencio.
      const gruposLinea = Object.fromEntries(
        Object.entries(cambio.datos.gruposLinea).filter(([id]) => lineas.has(id)),
      );
      const lineasConNota = cambio.datos.lineasConNota.filter((id) => lineas.has(id));
      const elementos = normalizarElementos(cambio.datos.elementos);
      const datos = { ...cambio.datos, gruposLinea, lineasConNota, elementos };
      const antes = leerDatos(servicio.expedienteActa?.datos);
      const valores = {
        datos,
        responsableId: cambio.responsableId,
        cotizadorId: cambio.cotizadorId,
        ingenieroId: cambio.ingenieroId,
        incluirLegajo: cambio.incluirLegajo,
        actualizadoPorId: autor.id,
        actualizadoEn: new Date(),
      };
      const guardado = await tx.expedienteActa.upsert({
        where: { servicioId },
        create: { servicioId, ...valores },
        update: valores,
        select: { id: true },
      });
      // El RUC del cliente se aprende: si la instalación no lo tiene, queda para las siguientes actas.
      const ruc = datos.campos.ruc?.trim();
      if (ruc && !servicio.instalacion.ruc) {
        await tx.instalacion.update({ where: { id: servicio.instalacion.id }, data: { ruc } });
      }
      await this.bitacora.registrar(
        {
          entidad: 'ExpedienteActa',
          entidadId: guardado.id,
          accion: servicio.expedienteActa ? 'EDITAR' : 'CREAR',
          antes: servicio.expedienteActa
            ? { campos: antes.campos, formatoInforme: antes.formatoInforme }
            : undefined,
          despues: {
            servicioId,
            campos: datos.campos,
            formatoInforme: datos.formatoInforme,
            responsableId: cambio.responsableId,
            cotizadorId: cambio.cotizadorId,
            ingenieroId: cambio.ingenieroId,
            incluirLegajo: cambio.incluirLegajo,
          },
          usuarioId: autor.id,
        },
        tx,
      );
    });
    return this.obtener(servicioId, autor);
  }

  // ───────────── Fotos ─────────────

  async crearGrupo(servicioId: number, datos: GrupoFoto, autor: UsuarioSesion) {
    await this.prisma.$transaction(async (tx) => {
      const servicio = await this.leerEditable(tx, servicioId, autor);
      this.exigirTanqueDelActa(servicio, datos.tanqueId);
      const expedienteId = await this.asegurar(tx, servicioId, autor);
      const cuenta = await tx.expedienteGrupoFoto.aggregate({
        where: { expedienteId, retiradoEn: null },
        _count: true,
        _max: { orden: true },
      });
      if (cuenta._count >= MAXIMO_GRUPOS_EXPEDIENTE) {
        throw new ConflictException(
          `Máximo ${MAXIMO_GRUPOS_EXPEDIENTE} grupos de fotos por expediente`,
        );
      }
      await tx.expedienteGrupoFoto.create({
        data: {
          expedienteId,
          descripcion: datos.descripcion,
          seccion: datos.seccion,
          tanqueId: datos.tanqueId,
          orden: (cuenta._max.orden ?? 0) + 1,
        },
      });
    });
    return this.obtener(servicioId, autor);
  }

  /**
   * Crea los casilleros de foto que pide la plantilla de la actividad (REQ-100), en su orden y
   * antes de los grupos agregados a mano. Lo que ya existe (o se retiró) no se duplica.
   */
  async aplicarPlantilla(servicioId: number, autor: UsuarioSesion) {
    await this.prisma.$transaction(async (tx) => {
      const servicio = await this.leerEditable(tx, servicioId, autor);
      const plantilla = plantillaDelServicio(servicio);
      if (!plantilla) {
        throw new ConflictException(
          `La actividad «${servicio.actividad.nombre}» no tiene una plantilla de informe activa`,
        );
      }
      const expedienteId = await this.asegurar(tx, servicioId, autor);
      const nuevos = await this.crearCasilleros(tx, servicio, expedienteId);
      if (nuevos === 0) return;
      await this.tocar(tx, expedienteId, autor);
      await this.bitacora.registrar(
        {
          entidad: 'ExpedienteActa',
          entidadId: expedienteId,
          accion: 'APLICAR_PLANTILLA',
          despues: {
            plantillaId: plantilla.id,
            plantilla: plantilla.nombre,
            casilleros: nuevos,
          },
          usuarioId: autor.id,
        },
        tx,
      );
    });
    return this.obtener(servicioId, autor);
  }

  async editarGrupo(grupoId: number, datos: GrupoFoto, autor: UsuarioSesion) {
    const servicioId = await this.prisma.$transaction(async (tx) => {
      const grupo = await this.leerGrupo(tx, grupoId, autor);
      const { servicioId } = grupo.expediente;
      if (datos.tanqueId !== undefined && grupo.modo !== 'LIBRE') {
        throw new ConflictException('El tanque de un casillero lo pone la plantilla');
      }
      if (datos.tanqueId) {
        this.exigirTanqueDelActa(await this.leer(tx, servicioId, autor), datos.tanqueId);
      }
      if (datos.sinFoto && (grupo.modo === 'VIDEO' || grupo._count.fotos > 0)) {
        throw new ConflictException(
          grupo.modo === 'VIDEO'
            ? 'Un video no se marca así: verifícalo o quítalo del informe'
            : 'Ese elemento ya tiene fotos: quítalas antes de marcar que no las lleva',
        );
      }
      await tx.expedienteGrupoFoto.update({
        where: { id: grupoId },
        data: {
          descripcion: datos.descripcion,
          // Solo el casillero de video se verifica: su archivo no se sube.
          verificado: grupo.modo === 'VIDEO' ? (datos.verificado ?? undefined) : undefined,
          seccion: datos.seccion,
          tanqueId: datos.tanqueId,
          sinFoto: datos.sinFoto,
        },
      });
      await this.tocar(tx, grupo.expedienteId, autor);
      return servicioId;
    });
    return this.obtener(servicioId, autor);
  }

  /**
   * Marca «no cuenta con dicho elemento» en los elementos opcionales que siguen sin foto
   * (REQ-153): los equipos que la instalación no tiene, que de otro modo se marcan uno por uno.
   */
  async marcarQueNoCuenta(servicioId: number, autor: UsuarioSesion) {
    await this.prisma.$transaction(async (tx) => {
      await this.leerEditable(tx, servicioId, autor);
      const expedienteId = await this.asegurar(tx, servicioId, autor);
      const { count } = await tx.expedienteGrupoFoto.updateMany({
        where: {
          expedienteId,
          retiradoEn: null,
          seccion: 'ELEMENTOS',
          modo: { in: ['FOTO', 'ANTES_DESPUES'] },
          obligatorio: false,
          sinFoto: null,
          fotos: { none: { retiradoEn: null } },
        },
        data: { sinFoto: 'NO_CUENTA' },
      });
      if (count === 0) {
        throw new ConflictException('No hay elementos opcionales sin foto por marcar');
      }
      await this.tocar(tx, expedienteId, autor);
      await this.bitacora.registrar(
        {
          entidad: 'ExpedienteActa',
          entidadId: expedienteId,
          accion: 'MARCAR_SIN_ELEMENTO',
          despues: { servicioId, elementos: count },
          usuarioId: autor.id,
        },
        tx,
      );
    });
    return this.obtener(servicioId, autor);
  }

  /** Retira el grupo y sus fotos del expediente. Los archivos se conservan (nada se borra). */
  async retirarGrupo(grupoId: number, autor: UsuarioSesion) {
    const servicioId = await this.prisma.$transaction(async (tx) => {
      const grupo = await this.leerGrupo(tx, grupoId, autor);
      const ahora = new Date();
      await tx.expedienteAdjunto.updateMany({
        where: { grupoId, retiradoEn: null },
        data: { retiradoEn: ahora },
      });
      await tx.expedienteGrupoFoto.update({ where: { id: grupoId }, data: { retiradoEn: ahora } });
      await this.tocar(tx, grupo.expedienteId, autor);
      await this.bitacora.registrar(
        {
          entidad: 'ExpedienteActa',
          entidadId: grupo.expedienteId,
          accion: 'RETIRAR',
          antes: { grupoId, descripcion: grupo.descripcion },
          usuarioId: autor.id,
        },
        tx,
      );
      return grupo.expediente.servicioId;
    });
    return this.obtener(servicioId, autor);
  }

  /** Reordena los grupos de fotos: `ids` trae todos los grupos vigentes en el orden nuevo. */
  async ordenarGrupos(servicioId: number, orden: Ordenar, autor: UsuarioSesion) {
    await this.prisma.$transaction(async (tx) => {
      await this.leerEditable(tx, servicioId, autor);
      const expedienteId = await this.asegurar(tx, servicioId, autor);
      const vigentes = await tx.expedienteGrupoFoto.findMany({
        where: { expedienteId, retiradoEn: null },
        select: { id: true },
      });
      const ids = new Set(vigentes.map((g) => g.id));
      if (orden.ids.length !== ids.size || orden.ids.some((id) => !ids.has(id))) {
        throw new BadRequestException('El orden no coincide con los grupos del expediente');
      }
      for (const [posicion, id] of orden.ids.entries()) {
        await tx.expedienteGrupoFoto.update({ where: { id }, data: { orden: posicion + 1 } });
      }
      await this.tocar(tx, expedienteId, autor);
    });
    return this.obtener(servicioId, autor);
  }

  async subirFoto(grupoId: number, archivo: ArchivoRecibido | undefined, autor: UsuarioSesion) {
    exigirExtension(archivo, EXTENSIONES_FOTO, 'La foto debe ser JPG, PNG o WEBP');
    if (archivo && archivo.buffer.length > MAX_BYTES_FOTO) {
      throw new BadRequestException('La foto supera el máximo de 8 MB');
    }
    const grupo = await this.leerGrupo(this.prisma, grupoId, autor);
    const servicioId = grupo.expediente.servicioId;
    await this.archivos.subirSuelto(archivo, autor, async (tx, archivoId) => {
      const cuenta = await tx.expedienteAdjunto.aggregate({
        where: { expedienteId: grupo.expedienteId, clase: 'FOTO', retiradoEn: null },
        _count: true,
      });
      if (cuenta._count >= MAXIMO_FOTOS_EXPEDIENTE) {
        throw new ConflictException(`Máximo ${MAXIMO_FOTOS_EXPEDIENTE} fotos por expediente`);
      }
      const ultimo = await tx.expedienteAdjunto.aggregate({
        where: { grupoId, retiradoEn: null },
        _max: { orden: true },
      });
      await tx.expedienteAdjunto.create({
        data: {
          expedienteId: grupo.expedienteId,
          archivoId,
          clase: 'FOTO',
          grupoId,
          orden: (ultimo._max.orden ?? 0) + 1,
        },
      });
      await this.llevaFoto(tx, grupoId);
      await this.tocar(tx, grupo.expedienteId, autor);
    });
    return this.obtener(servicioId, autor);
  }

  /** Escribe o corrige lo que dice el pie de una foto del informe (REQ-148). */
  async describirFoto(adjuntoId: number, descripcion: string | null, autor: UsuarioSesion) {
    const servicioId = await this.prisma.$transaction(async (tx) => {
      const adjunto = await this.leerAdjunto(tx, adjuntoId, autor);
      if (adjunto.clase !== 'FOTO') throw new NotFoundException('No se encontró la foto');
      await tx.expedienteAdjunto.update({
        where: { id: adjuntoId },
        data: { descripcion: descripcion || null },
      });
      await this.tocar(tx, adjunto.expedienteId, autor);
      return adjunto.expediente.servicioId;
    });
    return this.obtener(servicioId, autor);
  }

  /**
   * Crea los casilleros de la plantilla que el expediente aún no tiene y los deja en el orden del
   * informe. Devuelve cuántos creó. La usan la web (REQ-100) y la app de campo (REQ-103).
   */
  private async crearCasilleros(
    tx: Tx,
    servicio: Prisma.ServicioGetPayload<{ select: typeof seleccionExpediente }>,
    expedienteId: number,
  ): Promise<number> {
    const existentes = await tx.expedienteGrupoFoto.findMany({
      where: { expedienteId },
      orderBy: [{ orden: 'asc' }, { id: 'asc' }],
      select: { id: true, plantillaItemId: true, tanqueId: true, retiradoEn: true },
    });
    const creados = clavesDeCasilleros(existentes);
    const pedidos = casillerosDelServicio(servicio);
    const nuevos = pedidos.filter(
      (c) => !creados.has(claveCasillero(c.plantillaItemId, c.tanqueId)),
    );
    if (nuevos.length === 0) return 0;
    const vigentes = existentes.filter((g) => g.retiradoEn === null);
    if (vigentes.length + nuevos.length > MAXIMO_GRUPOS_EXPEDIENTE) {
      throw new ConflictException(
        `Máximo ${MAXIMO_GRUPOS_EXPEDIENTE} grupos de fotos por expediente`,
      );
    }
    // Orden final: los casilleros de la plantilla en su orden; después, los grupos a mano.
    const porClave = new Map(
      vigentes
        .filter((g) => g.plantillaItemId !== null)
        .map((g) => [claveCasillero(g.plantillaItemId!, g.tanqueId), g.id]),
    );
    let orden = 0;
    for (const casillero of pedidos) {
      const clave = claveCasillero(casillero.plantillaItemId, casillero.tanqueId);
      orden += 1;
      const existente = porClave.get(clave);
      if (existente !== undefined) {
        await tx.expedienteGrupoFoto.update({ where: { id: existente }, data: { orden } });
        porClave.delete(clave);
      } else if (!creados.has(clave)) {
        await tx.expedienteGrupoFoto.create({ data: { expedienteId, orden, ...casillero } });
      }
    }
    // Casilleros de ítems que ya no están en la plantilla y grupos a mano: al final.
    const resto = vigentes.filter(
      (g) =>
        g.plantillaItemId === null || porClave.has(claveCasillero(g.plantillaItemId, g.tanqueId)),
    );
    for (const grupo of resto) {
      orden += 1;
      await tx.expedienteGrupoFoto.update({ where: { id: grupo.id }, data: { orden } });
    }
    return nuevos.length;
  }

  // ───────────── App de campo (REQ-103, REQ-148) ─────────────

  /**
   * Foto tomada con la app de campo: va al punto del informe que el técnico eligió, sea un
   * casillero de la plantilla o un trabajo que él agregó. A diferencia de la web, llega **durante**
   * la ejecución, así que no exige que el servicio esté culminado. `operacionId` la identifica:
   * reenviada, no se duplica. Con `reemplazaA`, la foto anterior sale del informe y esta ocupa su
   * lugar (el archivo anterior se conserva).
   */
  async fotoDeCampo(
    servicioId: number,
    foto: {
      operacionId: string;
      destino: PuntoDelInforme;
      descripcion: string | null;
      reemplazaA: string | null;
      momento: 'ANTES' | 'DESPUES' | null;
      tomadaEn: Date;
      latitud: number | null;
      longitud: number | null;
    },
    archivo: ArchivoRecibido | undefined,
    autor: UsuarioSesion,
  ): Promise<{ adjuntoId: number }> {
    const previa = await this.prisma.expedienteAdjunto.findUnique({
      where: { operacionCampoId: foto.operacionId },
      select: { id: true },
    });
    if (previa) return { adjuntoId: previa.id };
    exigirExtension(archivo, ['.jpg', '.jpeg'], 'La foto debe ser JPG');
    if (archivo && archivo.buffer.length > MAX_BYTES_FOTO) {
      throw new BadRequestException('La foto supera el máximo de 8 MB');
    }
    const servicio = await this.leer(this.prisma, servicioId, autor);
    if (servicio.anuladoEn) throw new ConflictException('El servicio está anulado');
    const { destino } = foto;
    const casillero =
      'trabajo' in destino
        ? null
        : casillerosDelServicio(servicio).find(
            (c) => c.plantillaItemId === destino.plantillaItemId && c.tanqueId === destino.tanqueId,
          );
    if (casillero === undefined) {
      throw new ConflictException('Esa foto ya no está en la lista de fotos del servicio');
    }
    if (casillero?.modo === 'VIDEO') {
      throw new ConflictException(`«${casillero.descripcion}» es un video: solo se marca`);
    }
    return this.archivos.subirSuelto(archivo, autor, async (tx, archivoId) => {
      const expedienteId = await this.asegurar(tx, servicioId, autor);
      await this.crearCasilleros(tx, servicio, expedienteId);
      const grupo = casillero
        ? await this.grupoDeCasillero(tx, expedienteId, casillero)
        : await this.grupoDeTrabajo(tx, expedienteId, destino);
      const anterior = foto.reemplazaA
        ? await this.sacarReemplazada(tx, expedienteId, foto.reemplazaA, foto.operacionId, autor)
        : null;
      const cuenta = await tx.expedienteAdjunto.count({
        where: { expedienteId, clase: 'FOTO', retiradoEn: null },
      });
      if (cuenta >= MAXIMO_FOTOS_EXPEDIENTE) {
        throw new ConflictException(`Máximo ${MAXIMO_FOTOS_EXPEDIENTE} fotos por expediente`);
      }
      const ultimo = await tx.expedienteAdjunto.aggregate({
        where: { grupoId: grupo.id, retiradoEn: null },
        _max: { orden: true },
      });
      const adjunto = await tx.expedienteAdjunto.create({
        data: {
          expedienteId,
          archivoId,
          clase: 'FOTO',
          grupoId: grupo.id,
          titulo:
            foto.momento === 'ANTES' ? 'Antes' : foto.momento === 'DESPUES' ? 'Después' : null,
          descripcion: foto.descripcion,
          orden: anterior?.grupoId === grupo.id ? anterior.orden : (ultimo._max.orden ?? 0) + 1,
          operacionCampoId: foto.operacionId,
          tomadaEn: foto.tomadaEn,
          latitud: foto.latitud,
          longitud: foto.longitud,
        },
        select: { id: true },
      });
      await this.llevaFoto(tx, grupo.id);
      await this.tocar(tx, expedienteId, autor);
      return { adjuntoId: adjunto.id };
    });
  }

  /**
   * Trabajo que el técnico agrega al informe porque la plantilla no lo pide (REQ-148). Es un grupo
   * de fotos más: el analista lo ve en el acta y lo corrige o lo quita como cualquier otro.
   */
  async trabajoDeCampo(
    servicioId: number,
    trabajo: { operacionId: string; descripcion: string },
    autor: UsuarioSesion,
  ): Promise<{ grupoId: number }> {
    return this.prisma.$transaction(async (tx) => {
      const previo = await tx.expedienteGrupoFoto.findUnique({
        where: { operacionCampoId: trabajo.operacionId },
        select: { id: true },
      });
      if (previo) return { grupoId: previo.id };
      const servicio = await this.leer(tx, servicioId, autor);
      if (servicio.anuladoEn) throw new ConflictException('El servicio está anulado');
      const expedienteId = await this.asegurar(tx, servicioId, autor);
      await this.crearCasilleros(tx, servicio, expedienteId);
      const cuenta = await tx.expedienteGrupoFoto.aggregate({
        where: { expedienteId, retiradoEn: null },
        _count: true,
        _max: { orden: true },
      });
      if (cuenta._count >= MAXIMO_GRUPOS_EXPEDIENTE) {
        throw new ConflictException(
          `Máximo ${MAXIMO_GRUPOS_EXPEDIENTE} grupos de fotos por expediente`,
        );
      }
      const grupo = await tx.expedienteGrupoFoto.create({
        data: {
          expedienteId,
          descripcion: trabajo.descripcion,
          operacionCampoId: trabajo.operacionId,
          orden: (cuenta._max.orden ?? 0) + 1,
        },
        select: { id: true },
      });
      await this.tocar(tx, expedienteId, autor);
      return { grupoId: grupo.id };
    });
  }

  /** El técnico corrige lo que escribió en una foto o en un trabajo que él agregó (REQ-148). */
  async describirDeCampo(
    servicioId: number,
    cambio: { foto: string; descripcion: string | null } | { trabajo: string; descripcion: string },
    autor: UsuarioSesion,
  ): Promise<{ adjuntoId: number } | { grupoId: number }> {
    return this.prisma.$transaction(async (tx) => {
      if ('trabajo' in cambio) {
        const grupo = await tx.expedienteGrupoFoto.findFirst({
          where: {
            operacionCampoId: cambio.trabajo,
            retiradoEn: null,
            expediente: { servicioId },
          },
          select: { id: true, expedienteId: true },
        });
        if (!grupo) throw new ConflictException('Ese trabajo ya no está en el informe');
        await tx.expedienteGrupoFoto.update({
          where: { id: grupo.id },
          data: { descripcion: cambio.descripcion },
        });
        await this.tocar(tx, grupo.expedienteId, autor);
        return { grupoId: grupo.id };
      }
      const foto = await tx.expedienteAdjunto.findFirst({
        where: { operacionCampoId: cambio.foto, retiradoEn: null, expediente: { servicioId } },
        select: { id: true, expedienteId: true },
      });
      if (!foto) throw new ConflictException('Esa foto ya no está en el informe');
      await tx.expedienteAdjunto.update({
        where: { id: foto.id },
        data: { descripcion: cambio.descripcion },
      });
      await this.tocar(tx, foto.expedienteId, autor);
      return { adjuntoId: foto.id };
    });
  }

  /** El técnico marca (o desmarca) que grabó el video de un casillero; el video no se sube. */
  async videoDeCampo(
    servicioId: number,
    video: { plantillaItemId: number; tanqueId: number | null; verificado: boolean },
    autor: UsuarioSesion,
  ): Promise<{ grupoId: number }> {
    return this.prisma.$transaction(async (tx) => {
      const servicio = await this.leer(tx, servicioId, autor);
      if (servicio.anuladoEn) throw new ConflictException('El servicio está anulado');
      const casillero = casillerosDelServicio(servicio).find(
        (c) => c.plantillaItemId === video.plantillaItemId && c.tanqueId === video.tanqueId,
      );
      if (!casillero || casillero.modo !== 'VIDEO') {
        throw new ConflictException('Ese video ya no está en la lista del servicio');
      }
      const expedienteId = await this.asegurar(tx, servicioId, autor);
      await this.crearCasilleros(tx, servicio, expedienteId);
      const grupo = await this.grupoDeCasillero(tx, expedienteId, casillero);
      await tx.expedienteGrupoFoto.update({
        where: { id: grupo.id },
        data: { verificado: video.verificado },
      });
      await this.tocar(tx, expedienteId, autor);
      return { grupoId: grupo.id };
    });
  }

  private async grupoDeCasillero(
    tx: Tx,
    expedienteId: number,
    casillero: { plantillaItemId: number; tanqueId: number | null; descripcion: string },
  ) {
    const grupo = await tx.expedienteGrupoFoto.findFirst({
      where: {
        expedienteId,
        plantillaItemId: casillero.plantillaItemId,
        tanqueId: casillero.tanqueId,
      },
      orderBy: { id: 'desc' },
      select: { id: true, retiradoEn: true },
    });
    if (!grupo || grupo.retiradoEn) {
      throw new ConflictException(
        `La oficina retiró «${casillero.descripcion}» del informe de este servicio`,
      );
    }
    return grupo;
  }

  private async grupoDeTrabajo(tx: Tx, expedienteId: number, destino: PuntoDelInforme) {
    const grupo =
      'trabajo' in destino
        ? await tx.expedienteGrupoFoto.findUnique({
            where: { operacionCampoId: destino.trabajo },
            select: { id: true, expedienteId: true, descripcion: true, retiradoEn: true },
          })
        : null;
    if (!grupo || grupo.expedienteId !== expedienteId) {
      throw new ConflictException('El trabajo de esta foto no llegó al sistema');
    }
    if (grupo.retiradoEn) {
      throw new ConflictException(
        `La oficina retiró «${grupo.descripcion}» del informe de este servicio`,
      );
    }
    return grupo;
  }

  /**
   * Saca del informe la foto que el técnico volvió a tomar. Si ya no estaba (otro compañero la
   * reemplazó antes, o nunca llegó), la nueva se agrega sin más.
   */
  private async sacarReemplazada(
    tx: Tx,
    expedienteId: number,
    operacionId: string,
    nuevaId: string,
    autor: UsuarioSesion,
  ): Promise<{ grupoId: number | null; orden: number } | null> {
    const anterior = await tx.expedienteAdjunto.findUnique({
      where: { operacionCampoId: operacionId },
      select: { id: true, expedienteId: true, grupoId: true, orden: true, retiradoEn: true },
    });
    if (!anterior || anterior.expedienteId !== expedienteId || anterior.retiradoEn) return null;
    await tx.expedienteAdjunto.update({
      where: { id: anterior.id },
      data: { retiradoEn: new Date() },
    });
    await this.bitacora.registrar(
      {
        entidad: 'ExpedienteActa',
        entidadId: expedienteId,
        accion: 'REEMPLAZAR_FOTO',
        antes: { adjuntoId: anterior.id, operacionId },
        despues: { operacionId: nuevaId },
        usuarioId: autor.id,
      },
      tx,
    );
    return { grupoId: anterior.grupoId, orden: anterior.orden };
  }

  // ───────────── Anexos ─────────────

  async subirAnexo(
    servicioId: number,
    tipo: TipoAnexo,
    titulo: string | undefined,
    archivo: ArchivoRecibido | undefined,
    autor: UsuarioSesion,
  ) {
    exigirExtension(archivo, EXTENSIONES_UNIBLES, 'El anexo debe ser PDF, JPG o PNG');
    await this.leerEditable(this.prisma, servicioId, autor);
    await this.archivos.subirSuelto(archivo, autor, async (tx, archivoId) => {
      const expedienteId = await this.asegurar(tx, servicioId, autor);
      const cuenta = await tx.expedienteAdjunto.aggregate({
        where: { expedienteId, clase: 'ANEXO', retiradoEn: null },
        _count: true,
        _max: { orden: true },
      });
      if (cuenta._count >= MAXIMO_ANEXOS) {
        throw new ConflictException(`Máximo ${MAXIMO_ANEXOS} anexos por expediente`);
      }
      await tx.expedienteAdjunto.create({
        data: {
          expedienteId,
          archivoId,
          clase: 'ANEXO',
          tipo,
          titulo: titulo?.trim() || NOMBRE_TIPO_ANEXO[tipo],
          orden: (cuenta._max.orden ?? 0) + 1,
        },
      });
      await this.tocar(tx, expedienteId, autor);
    });
    return this.obtener(servicioId, autor);
  }

  /** Retira una foto o un anexo del expediente. El archivo se conserva. */
  async retirarAdjunto(adjuntoId: number, autor: UsuarioSesion) {
    const servicioId = await this.prisma.$transaction(async (tx) => {
      const adjunto = await this.leerAdjunto(tx, adjuntoId, autor);
      await tx.expedienteAdjunto.update({
        where: { id: adjuntoId },
        data: { retiradoEn: new Date() },
      });
      await this.tocar(tx, adjunto.expedienteId, autor);
      await this.bitacora.registrar(
        {
          entidad: 'ExpedienteActa',
          entidadId: adjunto.expedienteId,
          accion: 'RETIRAR',
          antes: { adjuntoId, clase: adjunto.clase, archivo: adjunto.archivo.nombreOriginal },
          usuarioId: autor.id,
        },
        tx,
      );
      return adjunto.expediente.servicioId;
    });
    return this.obtener(servicioId, autor);
  }

  async abrirAdjunto(adjuntoId: number, usuario: UsuarioSesion) {
    const adjunto = await this.leerAdjunto(this.prisma, adjuntoId, usuario, true);
    return this.archivos.abrirSuelto(adjunto.archivoId);
  }

  // ───────────── Tanque ─────────────

  /** Lleva al maestro del tanque el fabricante y los accesorios (REQ-099). */
  async actualizarTanque(tanqueId: number, datos: ActualizarTanque, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      const tanque = await tx.tanque.findUnique({
        where: { id: tanqueId },
        select: {
          id: true,
          fabricante: true,
          accesorios: true,
          instalacion: { select: { baseId: true } },
        },
      });
      if (!tanque) throw new NotFoundException('No se encontró el tanque');
      exigirBase(autor, tanque.instalacion.baseId);
      const accesorios = normalizarAccesorios(datos.accesorios);
      const despues = { fabricante: datos.fabricante || null, accesorios };
      await tx.tanque.update({ where: { id: tanqueId }, data: despues });
      await this.bitacora.registrar(
        {
          entidad: 'Tanque',
          entidadId: tanqueId,
          accion: 'EDITAR',
          antes: {
            fabricante: tanque.fabricante,
            accesorios: normalizarAccesorios(tanque.accesorios),
          },
          despues,
          usuarioId: autor.id,
        },
        tx,
      );
      return { id: tanqueId, ...despues };
    });
  }

  /**
   * Lleva al maestro de la instalación los accesorios en redes y los equipos (REQ-153). Solo
   * cambian los tipos que llegan; devuelve el expediente, que ya los lee de ahí.
   */
  async actualizarElementos(servicioId: number, datos: ActualizarElementos, autor: UsuarioSesion) {
    await this.prisma.$transaction(async (tx) => {
      const { instalacion } = await this.leerEditable(tx, servicioId, autor);
      const antes = normalizarElementos(instalacion.elementos);
      const elementos = { ...antes, ...normalizarElementos(datos.elementos) };
      await tx.instalacion.update({ where: { id: instalacion.id }, data: { elementos } });
      await this.bitacora.registrar(
        {
          entidad: 'Instalacion',
          entidadId: instalacion.id,
          accion: 'EDITAR',
          antes: { elementos: antes },
          despues: { elementos },
          usuarioId: autor.id,
        },
        tx,
      );
    });
    return this.obtener(servicioId, autor);
  }

  // ───────────── PDF ─────────────

  /**
   * Vista previa: sombrea lo que falta y no guarda nada. Con `conAdjuntos` suma los anexos y, si el
   * expediente lo lleva, el legajo; `paginaSustento` y `paginaAdjuntos` dicen en qué página
   * empiezan (REQ-146).
   */
  async vistaPrevia(
    servicioId: number,
    conAdjuntos: boolean,
    usuario: UsuarioSesion,
    abandono?: AbortSignal,
  ) {
    const expediente = await this.obtener(servicioId, usuario);
    const { archivo, paginaSustento, paginaAdjuntos } = await this.armarPdf(expediente, {
      borrador: true,
      conAnexos: conAdjuntos,
      conLegajo: conAdjuntos && expediente.incluirLegajo,
      abandono,
    });
    return {
      archivo,
      paginaSustento,
      paginaAdjuntos,
      nombre: nombreArchivo(`vista-previa-${expediente.codigoActa}`, 'pdf'),
    };
  }

  /**
   * Word editable con lo que el sistema genera (carátula, cotización e informe). No guarda nada:
   * el documento oficial es el PDF.
   */
  async word(servicioId: number, usuario: UsuarioSesion) {
    const expediente = await this.obtener(servicioId, usuario);
    const ids = [
      ...expediente.grupos.flatMap((g) => g.fotos.map((f) => f.archivo.id)),
      expediente.responsable?.firmaArchivoId,
      expediente.ingeniero?.firmaArchivoId,
    ].filter((id): id is number => typeof id === 'number');
    const imagenes = new Map<number, ImagenWord>();
    for (const id of new Set(ids)) {
      const leido = await this.archivos.leerSuelto(id);
      const imagen = leido ? leerImagen(leido.contenido) : null;
      if (imagen) imagenes.set(id, imagen);
    }
    return {
      archivo: await wordExpediente(expediente, imagenes),
      nombre: nombreArchivo(expediente.codigoActa, 'docx'),
    };
  }

  /** Genera el PDF definitivo y lo guarda como una versión nueva del expediente. */
  async generar(servicioId: number, autor: UsuarioSesion) {
    const expediente = await this.obtener(servicioId, autor);
    if (expediente.anulado) throw new ConflictException('El servicio está anulado');
    if (!expediente.tieneFinal) throw new ConflictException(MENSAJE_SIN_FINAL);
    const { archivo, paginas } = await this.armarPdf(expediente, {
      borrador: false,
      conAnexos: true,
      conLegajo: expediente.incluirLegajo,
    });
    if (archivo.length > MAX_BYTES_EXPEDIENTE) {
      const enMb = (bytes: number) => Math.ceil(bytes / 1024 / 1024);
      throw new ConflictException(
        `El expediente pesa ${enMb(archivo.length)} MB y el máximo es ${enMb(MAX_BYTES_EXPEDIENTE)} MB. Quita fotos que no hagan falta o sube los anexos escaneados con menos resolución`,
      );
    }
    const nombre = `${nombreArchivo(expediente.codigoActa, 'pdf')}`;
    await this.archivos.subirSuelto(
      { originalname: nombre, mimetype: 'application/pdf', size: archivo.length, buffer: archivo },
      autor,
      async (tx, archivoId) => {
        const expedienteId = await this.asegurar(tx, servicioId, autor);
        const ultima = await tx.expedienteVersion.aggregate({
          where: { expedienteId },
          _max: { numero: true },
        });
        const numero = (ultima._max.numero ?? 0) + 1;
        await tx.expedienteVersion.create({
          data: { expedienteId, numero, archivoId, paginas, generadoPorId: autor.id },
        });
        await this.bitacora.registrar(
          {
            entidad: 'ExpedienteActa',
            entidadId: expedienteId,
            accion: 'GENERAR',
            despues: {
              servicioId,
              version: numero,
              paginas,
              // Se generó a pesar de estos avisos (REQ-154).
              ...(expediente.avisos.length > 0 && {
                avisos: expediente.avisos.map((a) => a.texto),
              }),
            },
            usuarioId: autor.id,
          },
          tx,
        );
      },
      MAX_BYTES_EXPEDIENTE,
    );
    return this.obtener(servicioId, autor);
  }

  async abrirVersion(versionId: number, usuario: UsuarioSesion) {
    const version = await this.prisma.expedienteVersion.findUnique({
      where: { id: versionId },
      select: {
        archivoId: true,
        numero: true,
        expediente: { select: { servicio: { select: { baseId: true, codigoActa: true } } } },
      },
    });
    if (!version) throw new NotFoundException('No se encontró la versión del expediente');
    exigirBase(usuario, version.expediente.servicio.baseId);
    const abierto = await this.archivos.abrirSuelto(version.archivoId);
    const base = `${version.expediente.servicio.codigoActa}-v${version.numero}`;
    return { ...abierto, nombre: nombreArchivo(base, 'pdf') };
  }

  /**
   * Arma el PDF por partes, en el orden en que se entrega: carátula y cotización, sustento
   * económico, informe, demás anexos y legajo. Cada tanda del informe se imprime por separado y
   * solo carga sus imágenes (REQ-149).
   */
  private async armarPdf(
    expediente: ExpedienteArmado,
    opciones: {
      borrador: boolean;
      conAnexos: boolean;
      conLegajo: boolean;
      /** Quien lo pidió ya no lo espera: no se imprimen las tandas que faltan. */
      abandono?: AbortSignal;
    },
  ): Promise<{
    archivo: Buffer;
    paginas: number;
    /** Página donde empieza el sustento económico, y donde empiezan los demás anexos y el legajo. */
    paginaSustento: number | null;
    paginaAdjuntos: number | null;
  }> {
    const anexos = opciones.conAnexos ? expediente.anexos : [];
    const sustento = anexos.filter((a) => vaTrasLaCotizacion(a.tipo));
    const adjuntos = [
      ...anexos.filter((a) => !vaTrasLaCotizacion(a.tipo)),
      ...(opciones.conLegajo ? expediente.legajo : []),
    ];
    const tandas = tandasDelExpediente(expediente, sustento.length > 0);

    const imprimir = async (tanda: Tanda): Promise<ParteDelExpediente> => {
      const imagenes = new Map<number, string>();
      for (const id of new Set(tanda.imagenes)) {
        const leido = await this.archivos.leerSuelto(id);
        if (leido) {
          imagenes.set(id, `data:${leido.mime};base64,${leido.contenido.toString('base64')}`);
        }
      }
      const html = htmlDeTanda(expediente, tanda, { imagenes, borrador: opciones.borrador });
      return {
        nombre: 'acta',
        mime: 'application/pdf',
        contenido: await this.pdf.generar(html, { sinPie: true }),
      };
    };
    /** `null` si es de un tipo que no se puede unir. */
    const leer = async (documento: {
      titulo: string;
      archivo: { id: number };
    }): Promise<ParteDelExpediente | null> => {
      const leido = await this.archivos.leerSuelto(documento.archivo.id);
      if (!leido) {
        throw new ConflictException(
          `No se encontró el archivo de «${documento.titulo}» en el almacenamiento; súbelo de nuevo`,
        );
      }
      if (!MIMES_UNIBLES.includes(leido.mime)) return null;
      return { nombre: documento.titulo, mime: leido.mime, contenido: leido.contenido };
    };

    type Clase = 'GENERADO' | 'SUSTENTO' | 'ADJUNTO';
    interface Paso {
      clase: Clase;
      obtener: () => Promise<ParteDelExpediente | null>;
    }
    const generadas = (lista: Tanda[]): Paso[] =>
      lista.map((tanda) => ({ clase: 'GENERADO', obtener: () => imprimir(tanda) }));
    const subidos = (clase: Clase, lista: typeof adjuntos): Paso[] =>
      lista.map((documento) => ({ clase, obtener: () => leer(documento) }));
    const pasos = [
      ...generadas(tandas.acta ? [tandas.acta] : []),
      ...subidos('SUSTENTO', sustento),
      ...generadas(tandas.informe),
      ...subidos('ADJUNTO', adjuntos),
    ];
    /** Qué es cada parte entregada, en el mismo orden que `inicios`. */
    const clases: Clase[] = [];
    async function* partes(): AsyncGenerator<ParteDelExpediente> {
      for (const { clase, obtener } of pasos) {
        if (opciones.abandono?.aborted)
          throw new RequestTimeoutException('Se canceló el documento');
        const parte = await obtener();
        if (!parte) continue;
        clases.push(clase);
        yield parte;
      }
    }
    const { archivo, paginas, inicios } = await unirPdf(partes());
    const inicio = (clase: Clase) => inicios[clases.indexOf(clase)] ?? null;
    return {
      archivo,
      paginas,
      paginaSustento: inicio('SUSTENTO'),
      paginaAdjuntos: inicio('ADJUNTO'),
    };
  }

  // ───────────── Lecturas y permisos ─────────────

  private async leer(db: Tx | PrismaService, servicioId: number, usuario: UsuarioSesion) {
    const servicio = await db.servicio.findUnique({
      where: { id: servicioId },
      select: seleccionExpediente,
    });
    if (!servicio) throw new NotFoundException('No se encontró el servicio');
    exigirBase(usuario, servicio.baseId);
    const [instalacion] = await conCoordenadas(db, [servicio.instalacion]);
    return { ...servicio, instalacion: instalacion! };
  }

  private async leerEditable(db: Tx | PrismaService, servicioId: number, usuario: UsuarioSesion) {
    const servicio = await this.leer(db, servicioId, usuario);
    if (servicio.anuladoEn) throw new ConflictException('El servicio está anulado');
    if (servicio.estado !== 'EJECUTADO' && !servicio.culminadoEn) {
      // REQ-158: con las primeras fotos de la cuadrilla ya se puede ir armando.
      const conFotos = await db.servicio.count({
        where: { AND: [EN_EJECUCION_CON_FOTOS, { id: servicioId }] },
      });
      if (conFotos === 0) {
        throw new ConflictException(
          'El acta se arma cuando llegan fotos de la cuadrilla o el servicio ya se ejecutó',
        );
      }
    }
    return servicio;
  }

  /** El tanque de un trabajo debe ser uno de los del acta. */
  private exigirTanqueDelActa(
    servicio: Prisma.ServicioGetPayload<{ select: typeof seleccionExpediente }>,
    tanqueId: number | null | undefined,
  ): void {
    if (!tanqueId) return;
    const delActa = [
      ...tanquesDelServicio(servicio),
      ...(esRotacion(servicio) ? candidatosATanqueNuevo(servicio) : []),
    ];
    if (!delActa.some((t) => t.id === tanqueId)) {
      throw new BadRequestException('El tanque no pertenece a este servicio');
    }
  }

  /** Llegó una foto: el elemento ya no se declara «no cuenta con él» o «inaccesible» (REQ-153). */
  private async llevaFoto(tx: Tx, grupoId: number): Promise<void> {
    await tx.expedienteGrupoFoto.updateMany({
      where: { id: grupoId, sinFoto: { not: null } },
      data: { sinFoto: null },
    });
  }

  /** Crea el expediente si aún no existe y devuelve su id. */
  private async asegurar(tx: Tx, servicioId: number, autor: UsuarioSesion): Promise<number> {
    const expediente = await tx.expedienteActa.upsert({
      where: { servicioId },
      create: { servicioId, actualizadoPorId: autor.id },
      update: {},
      select: { id: true },
    });
    return expediente.id;
  }

  /** Marca el expediente como cambiado: el último PDF generado deja de estar al día. */
  private async tocar(tx: Tx, expedienteId: number, autor: UsuarioSesion): Promise<void> {
    await tx.expedienteActa.update({
      where: { id: expedienteId },
      data: { actualizadoEn: new Date(), actualizadoPorId: autor.id },
    });
  }

  private async leerGrupo(db: Tx | PrismaService, grupoId: number, usuario: UsuarioSesion) {
    const grupo = await db.expedienteGrupoFoto.findUnique({
      where: { id: grupoId },
      select: {
        id: true,
        descripcion: true,
        modo: true,
        expedienteId: true,
        retiradoEn: true,
        _count: { select: { fotos: { where: { retiradoEn: null } } } },
        expediente: {
          select: { servicioId: true, servicio: { select: { baseId: true, anuladoEn: true } } },
        },
      },
    });
    if (!grupo || grupo.retiradoEn) throw new NotFoundException('No se encontró el grupo de fotos');
    exigirBase(usuario, grupo.expediente.servicio.baseId);
    if (grupo.expediente.servicio.anuladoEn)
      throw new ConflictException('El servicio está anulado');
    return grupo;
  }

  private async leerAdjunto(
    db: Tx | PrismaService,
    adjuntoId: number,
    usuario: UsuarioSesion,
    soloLectura = false,
  ) {
    const adjunto = await db.expedienteAdjunto.findUnique({
      where: { id: adjuntoId },
      select: {
        id: true,
        clase: true,
        archivoId: true,
        expedienteId: true,
        retiradoEn: true,
        archivo: { select: { nombreOriginal: true } },
        expediente: {
          select: { servicioId: true, servicio: { select: { baseId: true, anuladoEn: true } } },
        },
      },
    });
    if (!adjunto || adjunto.retiradoEn) throw new NotFoundException('No se encontró el archivo');
    exigirBase(usuario, adjunto.expediente.servicio.baseId);
    if (!soloLectura && adjunto.expediente.servicio.anuladoEn) {
      throw new ConflictException('El servicio está anulado');
    }
    return adjunto;
  }
}
