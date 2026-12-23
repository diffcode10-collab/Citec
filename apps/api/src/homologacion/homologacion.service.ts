import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  errorCambioHomologacion,
  errorCambioRequisito,
  estadoHomologacionDesdeRequisitos,
  estadoRequisitoAlMoverHomologacion,
  NOMBRE_ESTADO_HOMOLOGACION,
} from '@citec/shared';
import { ArchivoRecibido } from '../archivos/almacenamiento.js';
import { ArchivosService } from '../archivos/archivos.service.js';
import { BitacoraService } from '../bitacora/bitacora.service.js';
import {
  exigirBase,
  filtroBase,
  ROLES_REABRIR_HOMOLOGACION,
  ROLES_REQUISITOS_HOMOLOGACION,
  UsuarioSesion,
} from '../comun/sesion.js';
import { Prisma } from '../generated/prisma/client.js';
import { EstadoHomologacion } from '../generated/prisma/enums.js';
import { PrismaService, Tx } from '../prisma/prisma.service.js';
import {
  AnularRequisito,
  CambiarEstado,
  CambiarEstadoRequisito,
  Comentar,
  CrearRequisito,
  EditarRequisito,
  FiltroHomologacion,
} from './esquemas.js';

const catalogo = { select: { id: true, codigo: true, nombre: true } } as const;

/** Datos del servicio que muestra el módulo. Sin montos: el SOMA no los ve. */
const seleccionServicio = {
  id: true,
  baseId: true,
  codigoActa: true,
  estado: true,
  fechaAsignacion: true,
  fechaLimite: true,
  fechaProgramada: true,
  requiereHomologacion: true,
  estadoHomologacion: true,
  anuladoEn: true,
  instalacion: { select: { id: true, numero: true, razonSocial: true } },
  base: catalogo,
  actividad: catalogo,
} as const satisfies Prisma.ServicioSelect;

const seleccionRequisito = {
  id: true,
  servicioId: true,
  descripcion: true,
  observacion: true,
  estado: true,
  subsanado: true,
  subsanadoEn: true,
  creadoEn: true,
  actualizadoEn: true,
  anuladoEn: true,
  motivoAnulacion: true,
  creadoPor: { select: { id: true, nombre: true } },
  subsanadoPor: { select: { id: true, nombre: true } },
  sustento: {
    select: { id: true, nombreOriginal: true, mime: true, tamanoBytes: true, anuladoEn: true },
  },
} as const satisfies Prisma.RequisitoHomologacionSelect;

type ServicioHomologacion = Prisma.ServicioGetPayload<{ select: typeof seleccionServicio }>;

@Injectable()
export class HomologacionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly bitacora: BitacoraService,
    private readonly archivos: ArchivosService,
  ) {}

  // ───────────── Consultas ─────────────

  /** Servicios que requieren homologación, con su estado y el avance de sus requisitos. */
  async listar(filtro: FiltroHomologacion, usuario: UsuarioSesion) {
    const where: Prisma.ServicioWhereInput = {
      AND: [
        filtroBase(usuario),
        { requiereHomologacion: true, anuladoEn: null },
        { baseId: filtro.baseId, estadoHomologacion: filtro.estado },
        filtro.q
          ? {
              OR: [
                { codigoActa: { contains: filtro.q, mode: 'insensitive' } },
                { instalacion: { numero: { contains: filtro.q, mode: 'insensitive' } } },
                { instalacion: { razonSocial: { contains: filtro.q, mode: 'insensitive' } } },
              ],
            }
          : {},
      ],
    };
    const [total, filas] = await Promise.all([
      this.prisma.servicio.count({ where }),
      this.prisma.servicio.findMany({
        where,
        select: {
          ...seleccionServicio,
          requisitosHomologacion: { where: { anuladoEn: null }, select: { subsanado: true } },
        },
        orderBy: [{ fechaLimite: { sort: 'asc', nulls: 'last' } }, { id: 'asc' }],
        skip: (filtro.pagina - 1) * filtro.porPagina,
        take: filtro.porPagina,
      }),
    ]);
    const datos = filas.map(({ requisitosHomologacion, ...servicio }) => ({
      ...servicio,
      requisitos: {
        total: requisitosHomologacion.length,
        subsanados: requisitosHomologacion.filter((r) => r.subsanado).length,
      },
    }));
    return { total, pagina: filtro.pagina, porPagina: filtro.porPagina, datos };
  }

  /** Un servicio con sus requisitos (también los anulados) y el historial de la homologación. */
  async obtener(servicioId: number, usuario: UsuarioSesion) {
    const servicio = await this.prisma.servicio.findFirst({
      where: { id: servicioId, ...filtroBase(usuario) },
      select: {
        ...seleccionServicio,
        requisitosHomologacion: {
          select: seleccionRequisito,
          orderBy: [{ creadoEn: 'asc' }, { id: 'asc' }],
        },
        historial: {
          where: { tipo: 'HOMOLOGACION' },
          orderBy: [{ fecha: 'desc' }, { id: 'desc' }],
          select: {
            id: true,
            comentario: true,
            antes: true,
            despues: true,
            fecha: true,
            // REQ-079: el rol dice de qué área viene cada mensaje del historial.
            usuario: { select: { id: true, nombre: true, rol: true } },
          },
        },
      },
    });
    if (!servicio) throw new NotFoundException('No se encontró el servicio');
    const { requisitosHomologacion, ...resto } = servicio;
    return { ...resto, requisitos: requisitosHomologacion };
  }

  // ───────────── Requisitos (los registra el analista) ─────────────

  async crearRequisito(servicioId: number, datos: CrearRequisito, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      await this.paraCambio(tx, servicioId, autor);
      const creado = await tx.requisitoHomologacion.create({
        data: {
          servicioId,
          descripcion: datos.descripcion,
          observacion: datos.observacion ?? null,
          creadoPorId: autor.id,
        },
        select: seleccionRequisito,
      });
      await this.registrar(tx, autor, {
        servicioId,
        entidad: 'RequisitoHomologacion',
        entidadId: creado.id,
        accion: 'CREAR',
        comentario: `Requisito registrado: ${creado.descripcion}`,
        despues: { requisitoId: creado.id, descripcion: creado.descripcion },
      });
      await this.recalcular(tx, servicioId, autor, 'Se registró un requisito');
      return creado;
    });
  }

  async editarRequisito(id: number, datos: EditarRequisito, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      const antes = await this.requisitoParaCambio(tx, id, autor);
      if (
        datos.descripcion !== undefined &&
        datos.descripcion !== antes.descripcion &&
        !ROLES_REQUISITOS_HOMOLOGACION.includes(autor.rol)
      ) {
        throw new ForbiddenException(
          'Solo quien registra los requisitos (analista, supervisor, Gerencia o Coordinación) puede cambiar su descripción',
        );
      }
      const despues = await tx.requisitoHomologacion.update({
        where: { id },
        data: { descripcion: datos.descripcion, observacion: datos.observacion },
        select: seleccionRequisito,
      });
      const campos = (['descripcion', 'observacion'] as const).filter(
        (c) => antes[c] !== despues[c],
      );
      if (campos.length > 0) {
        await this.registrar(tx, autor, {
          servicioId: antes.servicioId,
          entidad: 'RequisitoHomologacion',
          entidadId: id,
          accion: 'EDITAR',
          comentario: `Requisito corregido: ${despues.descripcion}`,
          antes: Object.fromEntries(campos.map((c) => [c, antes[c]])),
          despues: Object.fromEntries(campos.map((c) => [c, despues[c]])),
        });
      }
      return despues;
    });
  }

  /**
   * El SOMA cambia el estado de un requisito. Al concluir queda como subsanado. Después se
   * recalcula el estado de la homologación: si todos quedan concluidos, concluye sola.
   */
  async cambiarEstadoRequisito(id: number, datos: CambiarEstadoRequisito, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      const antes = await this.requisitoParaCambio(tx, id, autor, { permitirConcluida: true });
      const error = errorCambioRequisito({
        desde: antes.estado,
        hacia: datos.estado,
        comentario: datos.comentario,
        puedeReabrir: ROLES_REABRIR_HOMOLOGACION.includes(autor.rol),
      });
      if (error) throw new ConflictException(error);
      const concluye = datos.estado === 'CONCLUIDO';
      const despues = await tx.requisitoHomologacion.update({
        where: { id },
        data: {
          estado: datos.estado,
          subsanado: concluye,
          subsanadoEn: concluye ? new Date() : null,
          subsanadoPorId: concluye ? autor.id : null,
          observacion: datos.comentario ?? undefined,
        },
        select: seleccionRequisito,
      });
      await this.registrar(tx, autor, {
        servicioId: antes.servicioId,
        entidad: 'RequisitoHomologacion',
        entidadId: id,
        accion: 'REQUISITO_ESTADO',
        comentario:
          `Requisito «${despues.descripcion}»: ${NOMBRE_ESTADO_HOMOLOGACION[antes.estado]} → ` +
          `${NOMBRE_ESTADO_HOMOLOGACION[despues.estado]}` +
          (datos.comentario ? ` · ${datos.comentario}` : ''),
        motivo: datos.comentario ?? null,
        antes: { estado: antes.estado, observacion: antes.observacion },
        despues: { estado: despues.estado, observacion: despues.observacion },
      });
      await this.recalcular(tx, antes.servicioId, autor, 'Calculado según los requisitos');
      return despues;
    });
  }

  /**
   * Adjunta el archivo de sustento del requisito. Se guarda en los archivos del servicio
   * (mismas validaciones de tipo y tamaño). Si ya tenía uno, el anterior queda en los archivos
   * del servicio y en el historial.
   */
  async adjuntarSustento(id: number, archivo: ArchivoRecibido | undefined, autor: UsuarioSesion) {
    const requisito = await this.prisma.$transaction((tx) =>
      this.requisitoParaCambio(tx, id, autor),
    );
    const subido = await this.archivos.subir(requisito.servicioId, archivo, undefined, autor);
    return this.prisma.$transaction(async (tx) => {
      // Se vuelve a validar: el estado pudo cambiar mientras se subía el archivo.
      await this.requisitoParaCambio(tx, id, autor);
      const despues = await tx.requisitoHomologacion.update({
        where: { id },
        data: { sustentoId: subido.id },
        select: seleccionRequisito,
      });
      await this.registrar(tx, autor, {
        servicioId: requisito.servicioId,
        entidad: 'RequisitoHomologacion',
        entidadId: id,
        accion: 'SUSTENTO',
        comentario: `Sustento adjunto al requisito «${despues.descripcion}»: ${subido.nombreOriginal}`,
        antes: { sustentoId: requisito.sustento?.id ?? null },
        despues: { sustentoId: subido.id, archivo: subido.nombreOriginal },
      });
      return despues;
    });
  }

  /** Nada se borra: el requisito se anula con motivo y deja de contar para concluir. */
  async anularRequisito(id: number, datos: AnularRequisito, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      const antes = await this.requisitoParaCambio(tx, id, autor);
      const despues = await tx.requisitoHomologacion.update({
        where: { id },
        data: { anuladoEn: new Date(), motivoAnulacion: datos.motivo },
        select: seleccionRequisito,
      });
      await this.registrar(tx, autor, {
        servicioId: antes.servicioId,
        entidad: 'RequisitoHomologacion',
        entidadId: id,
        accion: 'ANULAR',
        comentario: `Requisito anulado: ${antes.descripcion} · ${datos.motivo}`,
        motivo: datos.motivo,
        despues: { anuladoEn: despues.anuladoEn },
      });
      await this.recalcular(tx, antes.servicioId, autor, 'Calculado según los requisitos');
      return despues;
    });
  }

  // ───────────── Estado y comentarios (los mueve el SOMA) ─────────────

  /**
   * Cambio manual del estado de la homologación, con las mismas reglas. Se aplica a los
   * requisitos que corresponden (p. ej. «Enviar a homologación» pasa los elaborados a
   * pendientes) y el estado queda como lo calculan los requisitos. No se concluye a mano: la
   * homologación concluye sola cuando todos sus requisitos están concluidos.
   */
  async cambiarEstado(servicioId: number, datos: CambiarEstado, autor: UsuarioSesion) {
    await this.prisma.$transaction(async (tx) => {
      const servicio = await this.paraCambio(tx, servicioId, autor, { permitirConcluida: true });
      const desde = servicio.estadoHomologacion ?? 'ELABORADO';
      const requisitos = await tx.requisitoHomologacion.findMany({
        where: { servicioId, anuladoEn: null },
        select: { id: true, estado: true },
        orderBy: { id: 'asc' },
      });
      const error = errorCambioHomologacion({
        desde,
        hacia: datos.estado,
        comentario: datos.comentario,
        requisitos: {
          total: requisitos.length,
          subsanados: requisitos.filter((r) => r.estado === 'CONCLUIDO').length,
        },
        puedeReabrir: ROLES_REABRIR_HOMOLOGACION.includes(autor.rol),
      });
      if (error) throw new ConflictException(error);

      const estados = new Map(requisitos.map((r) => [r.id, r.estado]));
      const movidos: number[] = [];
      for (const r of requisitos) {
        const nuevo = estadoRequisitoAlMoverHomologacion(r.estado, desde, datos.estado);
        if (!nuevo) continue;
        await tx.requisitoHomologacion.update({
          where: { id: r.id },
          data: { estado: nuevo, subsanado: false, subsanadoEn: null, subsanadoPorId: null },
        });
        estados.set(r.id, nuevo);
        movidos.push(r.id);
      }
      if (movidos.length === 0) {
        throw new ConflictException('Ningún requisito puede pasar a ese estado');
      }
      const nuevo = estadoHomologacionDesdeRequisitos([...estados.values()]);
      await tx.servicio.update({ where: { id: servicioId }, data: { estadoHomologacion: nuevo } });
      await this.registrar(tx, autor, {
        servicioId,
        entidad: 'Servicio',
        entidadId: servicioId,
        accion: 'HOMOLOGACION_ESTADO',
        comentario: datos.comentario ?? null,
        motivo: datos.comentario ?? `Homologación: ${NOMBRE_ESTADO_HOMOLOGACION[nuevo]}`,
        antes: { estadoHomologacion: desde },
        despues: { estadoHomologacion: nuevo, requisitos: movidos },
      });
    });
    return this.obtener(servicioId, autor);
  }

  /** Comentario suelto en la homologación (queda en el historial del servicio). */
  async comentar(servicioId: number, datos: Comentar, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      await this.paraCambio(tx, servicioId, autor, { permitirConcluida: true });
      await this.registrar(tx, autor, {
        servicioId,
        entidad: 'Servicio',
        entidadId: servicioId,
        accion: 'HOMOLOGACION_COMENTARIO',
        comentario: datos.comentario,
        motivo: datos.comentario,
      });
      return { ok: true };
    });
  }

  // ───────────── Apoyo ─────────────

  /**
   * Servicio sobre el que se puede actuar: visible para el usuario, vigente, que requiere
   * homologación y (salvo para comentar) con la homologación aún abierta.
   */
  private async paraCambio(
    tx: Tx,
    servicioId: number,
    autor: UsuarioSesion,
    { permitirConcluida = false } = {},
  ): Promise<ServicioHomologacion> {
    const servicio = await tx.servicio.findUnique({
      where: { id: servicioId },
      select: seleccionServicio,
    });
    if (!servicio) throw new NotFoundException('No se encontró el servicio');
    exigirBase(autor, servicio.baseId);
    if (servicio.anuladoEn) throw new ConflictException('El servicio está anulado');
    if (!servicio.requiereHomologacion) {
      throw new ConflictException('El servicio no requiere homologación');
    }
    if (!permitirConcluida && servicio.estadoHomologacion === EstadoHomologacion.CONCLUIDO) {
      throw new ConflictException('La homologación ya está concluida: no admite cambios');
    }
    return servicio;
  }

  private async requisitoParaCambio(
    tx: Tx,
    id: number,
    autor: UsuarioSesion,
    opciones: { permitirConcluida?: boolean } = {},
  ) {
    const requisito = await tx.requisitoHomologacion.findUnique({
      where: { id },
      select: seleccionRequisito,
    });
    if (!requisito) throw new NotFoundException('No se encontró el requisito');
    await this.paraCambio(tx, requisito.servicioId, autor, opciones);
    if (requisito.anuladoEn) throw new ConflictException('El requisito está anulado');
    return requisito;
  }

  /**
   * Deja el estado de la homologación como lo calculan sus requisitos vigentes (REQ-072).
   * Si cambia, queda en el historial y en la bitácora.
   */
  private async recalcular(tx: Tx, servicioId: number, autor: UsuarioSesion, motivo: string) {
    const [servicio, requisitos] = await Promise.all([
      tx.servicio.findUniqueOrThrow({
        where: { id: servicioId },
        select: { estadoHomologacion: true },
      }),
      tx.requisitoHomologacion.findMany({
        where: { servicioId, anuladoEn: null },
        select: { estado: true },
      }),
    ]);
    const desde = servicio.estadoHomologacion ?? 'ELABORADO';
    const nuevo = estadoHomologacionDesdeRequisitos(requisitos.map((r) => r.estado));
    if (nuevo === desde) return;
    await tx.servicio.update({ where: { id: servicioId }, data: { estadoHomologacion: nuevo } });
    await this.registrar(tx, autor, {
      servicioId,
      entidad: 'Servicio',
      entidadId: servicioId,
      accion: 'HOMOLOGACION_ESTADO',
      comentario: motivo,
      motivo,
      antes: { estadoHomologacion: desde },
      despues: { estadoHomologacion: nuevo },
    });
  }

  /** Deja el cambio en el historial del servicio y en la bitácora. */
  private async registrar(
    tx: Tx,
    autor: UsuarioSesion,
    entrada: {
      servicioId: number;
      entidad: 'Servicio' | 'RequisitoHomologacion';
      entidadId: number;
      accion: string;
      comentario?: string | null;
      motivo?: string | null;
      antes?: Prisma.InputJsonValue;
      despues?: Prisma.InputJsonValue;
    },
  ) {
    await tx.historialServicio.create({
      data: {
        servicioId: entrada.servicioId,
        tipo: 'HOMOLOGACION',
        comentario: entrada.comentario ?? null,
        antes: entrada.antes,
        despues: entrada.despues,
        usuarioId: autor.id,
      },
    });
    await this.bitacora.registrar(
      {
        entidad: entrada.entidad,
        entidadId: entrada.entidadId,
        accion: entrada.accion,
        antes: entrada.antes,
        despues: entrada.despues,
        motivo: entrada.motivo ?? null,
        usuarioId: autor.id,
      },
      tx,
    );
  }
}
