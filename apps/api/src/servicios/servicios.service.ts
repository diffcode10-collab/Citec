import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  CATEGORIAS_SEMAFORO,
  categoriaSemaforo,
  type CategoriaSemaforo,
  ESTADO_INICIAL_HOMOLOGACION,
  ESTADOS_ABIERTOS,
  leerCodigoActa,
  nivelEscalamiento,
  ordenSemaforo,
  tanquePorIdentificador,
} from '@citec/shared';
import { BitacoraService } from '../bitacora/bitacora.service.js';
import { whereEstadoLiquidacion } from '../control-solgas/estado.js';
import { noSePuedeEliminar, textoUsos, traducirErrorDeReferencia } from '../comun/eliminar.js';
import { exigirBase, filtroBase, ROLES_ADMIN, UsuarioSesion } from '../comun/sesion.js';
import { VERSION_CERRADA } from '../ejecucion/ejecucion.service.js';
import { Prisma } from '../generated/prisma/client.js';
import {
  EstadoDia,
  EstadoHomologacion,
  EstadoServicio,
  Rol,
  TipoCatalogo,
} from '../generated/prisma/enums.js';
import { GruaService } from '../grua/grua.service.js';
import { conCoordenadas } from '../instalaciones/coordenadas.js';
import { DatosSolgasService } from '../instalaciones/datos-solgas.service.js';
import { PrismaService, Tx } from '../prisma/prisma.service.js';
import { OPCIONES_PERSONAL, ProgramacionService } from '../programacion/programacion.service.js';
import { avisosDeCapacidad, exigirCuadrilla, validarProgramable } from '../programacion/reglas.js';
import {
  anularDiasPendientes,
  MOTIVO_SERVICIO_CANCELADO,
  sincronizarResumen,
} from '../programacion/resumen.js';
import { aDia, hoy } from '../tarifario/utiles.js';
import { hoyEnLima } from '../tipo-cambio/tipo-cambio.module.js';
import {
  Anular,
  Cancelar,
  ConfirmarBase,
  CrearServicio,
  EditarServicio,
  FiltroBolsa,
  Reactivar,
  Reasignar,
  Reprogramar,
} from './esquemas.js';

const catalogo = { select: { id: true, codigo: true, nombre: true } } as const;

const seleccionLista = {
  id: true,
  instalacionId: true,
  actividadId: true,
  baseId: true,
  codigoActa: true,
  estado: true,
  fechaAsignacion: true,
  fechaLimite: true,
  requiereHomologacion: true,
  estadoHomologacion: true,
  reprogramaciones: true,
  cuadrillaId: true,
  cuadrillaArmada: true,
  fechaProgramada: true,
  // La bolsa no ofrece «Quitar programación» a un servicio ya iniciado.
  inicioReal: true,
  anuladoEn: true,
  motivoAnulacion: true,
  // REQ-050: marcas de la importación de Solgas.
  baseConfirmada: true,
  revisarImportacion: true,
  lote: { select: { id: true, codigo: true } },
  instalacion: { select: { id: true, numero: true, razonSocial: true } },
  base: catalogo,
  actividad: catalogo,
} as const satisfies Prisma.ServicioSelect;

const seleccionDetalle = {
  ...seleccionLista,
  tanqueId: true,
  codigoServicioId: true,
  activoActaId: true,
  condicionHorariaId: true,
  ingenieroSolgas: true,
  indicaciones: true,
  observaciones: true,
  motivoAnulacion: true,
  horaProgramada: true,
  duracionHoras: true,
  // REQ-057: plan por días (los días se consultan en GET /servicios/:id/dias).
  inicioTentativo: true,
  finTentativo: true,
  diasRequeridos: true,
  fechaFinProgramada: true,
  prioridad: true,
  coordinadoConCliente: true,
  culminadoEn: true,
  valorizadoEn: true,
  fueraDePlazo: true,
  creadoEn: true,
  actualizadoEn: true,
  tanque: { select: { id: true, serie: true, capacidadGal: true } },
  codigoServicio: catalogo,
  activoActa: catalogo,
  condicionHoraria: { select: { id: true, codigo: true, nombre: true, recargoPorcentaje: true } },
  cuadrilla: { select: { id: true, codigo: true, nombre: true } },
  culminadoPor: { select: { id: true, nombre: true } },
  servicioSolgas: catalogo,
  clasificacion: catalogo,
  alcance: catalogo,
} as const satisfies Prisma.ServicioSelect;

/** Estados en los que el servicio ya no admite cambios de programación. */
const ESTADOS_CERRADOS: EstadoServicio[] = [EstadoServicio.EJECUTADO, EstadoServicio.CANCELADO];

/** Mensaje del 409 cuando el código de acta ya pertenece a otro servicio. */
export function mensajeActaRepetida(codigoActa: string): string {
  return `Ya existe un servicio con el código de acta ${codigoActa}`;
}

/** Minúsculas y sin tildes (la ñ se conserva), para comparar nombres. */
function sinTildes(texto: string): string {
  return texto.toLowerCase().replace(/[áéíóúü]/g, (letra) => 'aeiouu'['áéíóúü'.indexOf(letra)]!);
}

/** Días que ya no valen: el reprogramado se movió a otra fecha y el anulado se quitó. */
const DIAS_MOVIDOS: EstadoDia[] = [EstadoDia.REPROGRAMADO, EstadoDia.ANULADO];

/** Lo mismo que exige `validarProgramable` a un pendiente sin cuadrilla (REQ-156). */
const LISTOS_PARA_PROGRAMAR: Prisma.ServicioWhereInput = {
  estado: EstadoServicio.PENDIENTE,
  cuadrillaId: null,
  cuadrillaArmada: false,
  versiones: { some: VERSION_CERRADA },
  OR: [{ requiereHomologacion: false }, { estadoHomologacion: EstadoHomologacion.CONCLUIDO }],
};

/** Servicios con la fecha límite, o con algún día programado, dentro del rango (REQ-156). */
function whereRangoDeFechas({
  desde,
  hasta,
  porFecha,
}: Pick<FiltroBolsa, 'desde' | 'hasta' | 'porFecha'>): Prisma.ServicioWhereInput {
  const rango = { gte: desde, lte: hasta };
  if (porFecha === 'LIMITE') return { fechaLimite: rango };
  const vigentes = { estado: { notIn: DIAS_MOVIDOS } };
  return {
    OR: [
      { dias: { some: { ...vigentes, fecha: rango } } },
      // Los programados antes del plan por días solo tienen la fecha del servicio.
      { dias: { none: vigentes }, fechaProgramada: rango },
    ],
  };
}

@Injectable()
export class ServiciosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly bitacora: BitacoraService,
    private readonly programacion: ProgramacionService,
    private readonly datosSolgas: DatosSolgasService,
    private readonly grua: GruaService,
  ) {}

  // ───────────── Registro ─────────────

  async crear(datos: CrearServicio, autor: UsuarioSesion) {
    return this.prisma.$transaction((tx) => this.crearEnTx(tx, datos, autor));
  }

  /** Igual que `crear`, dentro de una transacción ya abierta (alta guiada de Operaciones, REQ-052). */
  async crearEnTx(tx: Tx, datos: CrearServicio, autor: UsuarioSesion) {
    const instalacion = await tx.instalacion.findUnique({
      where: { id: datos.instalacionId },
      select: { id: true, baseId: true, activo: true },
    });
    if (!instalacion) throw new BadRequestException('La instalación indicada no existe');
    if (!instalacion.activo) {
      throw new BadRequestException(
        'La instalación está inactiva: actívala antes de registrar servicios',
      );
    }
    const acta = leerCodigoActa(datos.codigoActa);
    const baseId = await this.baseDelServicio(tx, datos.baseId, acta?.base, instalacion.baseId);
    exigirBase(autor, baseId);

    const actividad = await tx.actividadPrincipal.findUnique({
      where: { id: datos.actividadId },
      select: {
        id: true,
        activo: true,
        usaSerieTanque: true,
        codigoServicioId: true,
        activoActaId: true,
      },
    });
    if (!actividad || !actividad.activo) {
      throw new BadRequestException('La actividad indicada no existe o está inactiva');
    }

    let tanqueId: number | null = null;
    if (datos.tanqueId != null) {
      const encontrado = await tx.tanque.findUnique({
        where: { id: datos.tanqueId },
        select: { id: true, instalacionId: true },
      });
      if (!encontrado || encontrado.instalacionId !== instalacion.id) {
        throw new BadRequestException('El tanque indicado no pertenece a la instalación');
      }
      tanqueId = encontrado.id;
    } else if (acta) {
      // Si el identificador del acta es la serie de un tanque de la instalación, se toma ese.
      const tanques = await tx.tanque.findMany({
        where: { instalacionId: instalacion.id, activo: true },
        select: { id: true, serie: true },
      });
      tanqueId = tanquePorIdentificador(acta.identificador, tanques)?.id ?? null;
    }
    if (tanqueId == null && actividad.usaSerieTanque) {
      throw new BadRequestException('Esta actividad se hace sobre un tanque: indica el tanque');
    }

    // Código de servicio y activo: los indicados, los que se leen del acta o los de la actividad.
    const [codigoServicioId, activoActaId] = await Promise.all([
      this.itemCatalogo(
        tx,
        'CODIGO_SERVICIO',
        datos.codigoServicioId,
        acta?.codigoServicio,
        actividad.codigoServicioId,
      ),
      this.itemCatalogo(
        tx,
        'ACTIVO_ACTA',
        datos.activoActaId,
        acta?.activo,
        actividad.activoActaId,
      ),
    ]);
    if (datos.condicionHorariaId != null) {
      const condicion = await tx.condicionHoraria.findFirst({
        where: { id: datos.condicionHorariaId, activo: true },
      });
      if (!condicion) {
        throw new BadRequestException('La condición horaria indicada no existe o está inactiva');
      }
    }

    await this.exigirActaLibre(tx, datos.codigoActa);

    const creado = await tx.servicio.create({
      data: {
        instalacionId: instalacion.id,
        baseId,
        actividadId: actividad.id,
        tanqueId,
        codigoServicioId,
        activoActaId,
        codigoActa: datos.codigoActa,
        fechaAsignacion: datos.fechaAsignacion ?? hoy(),
        fechaLimite: datos.fechaLimite ?? null,
        condicionHorariaId: datos.condicionHorariaId ?? null,
        ingenieroSolgas: datos.ingenieroSolgas ?? null,
        requiereHomologacion: datos.requiereHomologacion,
        estadoHomologacion: datos.requiereHomologacion ? ESTADO_INICIAL_HOMOLOGACION : null,
        indicaciones: datos.indicaciones ?? null,
        observaciones: datos.observaciones ?? null,
      },
      select: seleccionDetalle,
    });
    await tx.historialServicio.create({
      data: {
        servicioId: creado.id,
        tipo: 'CREACION',
        despues: { estado: creado.estado, codigoActa: creado.codigoActa },
        usuarioId: autor.id,
      },
    });
    await this.bitacora.registrar(
      {
        entidad: 'Servicio',
        entidadId: creado.id,
        accion: 'CREAR',
        despues: creado,
        usuarioId: autor.id,
      },
      tx,
    );
    return creado;
  }

  async editar(id: number, datos: EditarServicio, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      const antes = await tx.servicio.findUnique({ where: { id }, select: seleccionDetalle });
      if (!antes) throw new NotFoundException('No se encontró el servicio');
      exigirBase(autor, antes.baseId);
      if (antes.anuladoEn) throw new ConflictException('El servicio está anulado');
      if (datos.codigoActa !== undefined && datos.codigoActa !== antes.codigoActa) {
        await this.exigirActaLibre(tx, datos.codigoActa);
      }
      if (datos.condicionHorariaId != null) {
        const condicion = await tx.condicionHoraria.findFirst({
          where: { id: datos.condicionHorariaId, activo: true },
        });
        if (!condicion) {
          throw new BadRequestException('La condición horaria indicada no existe o está inactiva');
        }
      }
      const vinculo = await this.validarVinculo(tx, antes, datos, autor);
      const requiereHomologacion = datos.requiereHomologacion ?? antes.requiereHomologacion;
      const cambiaHomologacion = requiereHomologacion !== antes.requiereHomologacion;
      // REQ-056: con la homologación ya en curso, solo Gerencia o Coordinación quitan la marca
      // (si no, bastaría desmarcarla para saltarse el bloqueo de programación).
      if (
        cambiaHomologacion &&
        !requiereHomologacion &&
        antes.estadoHomologacion !== null &&
        antes.estadoHomologacion !== ESTADO_INICIAL_HOMOLOGACION &&
        !ROLES_ADMIN.includes(autor.rol)
      ) {
        throw new ForbiddenException(
          'La homologación ya está en curso: solo Gerencia o Coordinación pueden quitar la marca «requiere homologación»',
        );
      }
      const estadoHomologacion: EstadoHomologacion | null = !requiereHomologacion
        ? null
        : cambiaHomologacion
          ? ESTADO_INICIAL_HOMOLOGACION
          : antes.estadoHomologacion;
      const despues = await tx.servicio.update({
        where: { id },
        data: {
          ...vinculo,
          fechaLimite: datos.fechaLimite,
          codigoActa: datos.codigoActa,
          ingenieroSolgas: datos.ingenieroSolgas,
          indicaciones: datos.indicaciones,
          observaciones: datos.observaciones,
          ...(datos.condicionHorariaId !== undefined && {
            condicionHorariaId: datos.condicionHorariaId ?? null,
          }),
          ...(cambiaHomologacion && { requiereHomologacion, estadoHomologacion }),
        },
        select: seleccionDetalle,
      });
      // Solo los campos que cambiaron quedan en el historial de la ficha.
      const camposEditables = [
        'instalacionId',
        'baseId',
        'actividadId',
        'tanqueId',
        'fechaAsignacion',
        'fechaLimite',
        'codigoActa',
        'ingenieroSolgas',
        'indicaciones',
        'observaciones',
        'condicionHorariaId',
        'requiereHomologacion',
        'estadoHomologacion',
      ] as const;
      const valor = (v: unknown) => (v instanceof Date ? v.toISOString() : (v ?? null));
      const cambiados = camposEditables.filter(
        (campo) => JSON.stringify(valor(antes[campo])) !== JSON.stringify(valor(despues[campo])),
      );
      if (cambiados.length > 0) {
        await tx.historialServicio.create({
          data: {
            servicioId: id,
            tipo: 'EDICION',
            antes: Object.fromEntries(cambiados.map((c) => [c, valor(antes[c])])),
            despues: Object.fromEntries(cambiados.map((c) => [c, valor(despues[c])])),
            usuarioId: autor.id,
          },
        });
      }
      await this.bitacora.registrar(
        {
          entidad: 'Servicio',
          entidadId: id,
          accion: 'EDITAR',
          antes,
          despues,
          usuarioId: autor.id,
        },
        tx,
      );
      return despues;
    });
  }

  /**
   * REQ-071: valida el cambio de instalación, base, actividad, tanque o fecha de asignación al
   * editar y devuelve solo lo que cambia. El tanque debe ser de la instalación final y, si la
   * actividad se hace sobre un tanque, no puede quedar vacío.
   */
  private async validarVinculo(
    tx: Tx,
    antes: { instalacionId: number; baseId: number; actividadId: number; tanqueId: number | null },
    datos: EditarServicio,
    autor: UsuarioSesion,
  ) {
    const instalacionId = datos.instalacionId ?? antes.instalacionId;
    const actividadId = datos.actividadId ?? antes.actividadId;
    const baseId = datos.baseId ?? antes.baseId;
    // Si cambia la instalación y no se indica tanque, el anterior deja de valer.
    const tanqueId =
      datos.tanqueId !== undefined
        ? datos.tanqueId
        : instalacionId !== antes.instalacionId
          ? null
          : antes.tanqueId;
    const cambia =
      instalacionId !== antes.instalacionId ||
      actividadId !== antes.actividadId ||
      baseId !== antes.baseId ||
      tanqueId !== antes.tanqueId;
    if (cambia) {
      const instalacion = await tx.instalacion.findUnique({
        where: { id: instalacionId },
        select: { id: true, activo: true },
      });
      if (!instalacion) throw new BadRequestException('La instalación indicada no existe');
      if (instalacionId !== antes.instalacionId && !instalacion.activo) {
        throw new BadRequestException('La instalación está inactiva: actívala antes de usarla');
      }
      if (baseId !== antes.baseId) {
        const base = await tx.base.findFirst({ where: { id: baseId, activo: true } });
        if (!base) throw new BadRequestException('La base indicada no existe o está inactiva');
        exigirBase(autor, baseId);
      }
      const actividad = await tx.actividadPrincipal.findUnique({
        where: { id: actividadId },
        select: { activo: true, usaSerieTanque: true },
      });
      if (!actividad || (!actividad.activo && actividadId !== antes.actividadId)) {
        throw new BadRequestException('La actividad indicada no existe o está inactiva');
      }
      if (tanqueId != null) {
        const tanque = await tx.tanque.findUnique({
          where: { id: tanqueId },
          select: { instalacionId: true },
        });
        if (!tanque || tanque.instalacionId !== instalacionId) {
          throw new BadRequestException('El tanque indicado no pertenece a la instalación');
        }
      } else if (actividad.usaSerieTanque) {
        throw new BadRequestException('Esta actividad se hace sobre un tanque: indica el tanque');
      }
    }
    return {
      ...(instalacionId !== antes.instalacionId && { instalacionId }),
      ...(baseId !== antes.baseId && { baseId }),
      ...(actividadId !== antes.actividadId && { actividadId }),
      ...(tanqueId !== antes.tanqueId && { tanqueId }),
      ...(datos.fechaAsignacion !== undefined && { fechaAsignacion: datos.fechaAsignacion }),
    };
  }

  // ───────────── Cambios de estado (con motivo del catálogo e historial) ─────────────

  /**
   * Reprogramación del servicio: mueve los días pendientes que se indiquen (REQ-161) o, sin ellos,
   * el primero que aún no empieza. Es una sola reprogramación (motivo del catálogo, +1 al
   * contador, estado REPROGRAMADO y las fechas anteriores en el historial).
   */
  async reprogramar(id: number, datos: Reprogramar, autor: UsuarioSesion) {
    const { respuesta, escalamiento } = await this.prisma.$transaction(async (tx) => {
      const { advertencias, escalamiento } = await this.programacion.reprogramarServicio(
        tx,
        id,
        {
          dias: datos.dias,
          fecha: datos.fechaProgramada && aDia(datos.fechaProgramada),
          motivoId: datos.motivoId,
          accionTomada: datos.accionTomada,
          comentario: datos.comentario,
        },
        autor,
      );
      const despues = await tx.servicio.findUniqueOrThrow({
        where: { id },
        select: seleccionDetalle,
      });
      return { respuesta: { ...despues, advertencias, escalamiento }, escalamiento };
    }, OPCIONES_PERSONAL);
    // REQ-064: el aviso por correo sale después de confirmar la reprogramación.
    await this.programacion.avisarEscalamiento(id, escalamiento);
    return respuesta;
  }

  async cancelar(id: number, datos: Cancelar, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      const servicio = await this.paraCambio(tx, id, autor, 'cancelar');
      await this.exigirMotivo(tx, datos.motivoId, 'MOTIVO_CANCELACION');
      await anularDiasPendientes(tx, id, MOTIVO_SERVICIO_CANCELADO);
      const despues = await tx.servicio.update({
        where: { id },
        data: { estado: 'CANCELADO' },
        select: seleccionDetalle,
      });
      await this.registrarHistorial(tx, {
        servicioId: id,
        tipo: 'CANCELACION',
        motivoId: datos.motivoId,
        comentario: datos.comentario,
        antes: { estado: servicio.estado },
        despues: { estado: 'CANCELADO' },
        autor,
      });
      return despues;
    });
  }

  /**
   * Cambia la cuadrilla del servicio y de sus días por trabajar (las fechas no cambian). Mismas
   * reglas que programar.
   */
  async reasignar(id: number, datos: Reasignar, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      const servicio = await validarProgramable(tx, id, autor, 'reasignar');
      await this.exigirMotivo(tx, datos.motivoId, 'MOTIVO_REASIGNACION');
      await exigirCuadrilla(tx, datos.cuadrillaId, servicio.baseId);
      // REQ-065: igual que al programar, avisa (sin bloquear) si la nueva cuadrilla ya está llena
      // en alguno de los días que quedan por ejecutar.
      const pendientes = await tx.servicioDia.findMany({
        where: { servicioId: id, estado: 'PROGRAMADO' },
        select: { fecha: true },
      });
      const advertencias = await avisosDeCapacidad(tx, {
        cuadrillaId: datos.cuadrillaId,
        servicioId: id,
        fechas: pendientes.map((d) => d.fecha),
        capacidad: await this.programacion.capacidadDe(tx, datos.cuadrillaId),
      });
      const despues = await tx.servicio.update({
        where: { id },
        // REQ-087: al reasignar a una cuadrilla del maestro deja de ser una cuadrilla armada.
        data: { cuadrillaId: datos.cuadrillaId, cuadrillaArmada: false },
        select: seleccionDetalle,
      });
      // REQ-080: los días que faltan trabajar pasan a la nueva cuadrilla.
      await tx.servicioDia.updateMany({
        where: { servicioId: id, estado: 'PROGRAMADO' },
        data: { cuadrillaId: datos.cuadrillaId, armada: false },
      });
      await this.registrarHistorial(tx, {
        servicioId: id,
        tipo: 'REASIGNACION',
        motivoId: datos.motivoId,
        comentario: [datos.comentario, ...advertencias].filter(Boolean).join('. ') || undefined,
        antes: { cuadrillaId: servicio.cuadrillaId },
        despues: { cuadrillaId: datos.cuadrillaId },
        autor,
      });
      return { ...despues, advertencias };
    });
  }

  /** Anulación lógica: el servicio no se borra, queda consultable con su motivo. */
  async anular(id: number, datos: Anular, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      const servicio = await tx.servicio.findUnique({
        where: { id },
        select: { id: true, baseId: true, anuladoEn: true },
      });
      if (!servicio) throw new NotFoundException('No se encontró el servicio');
      exigirBase(autor, servicio.baseId);
      if (servicio.anuladoEn) throw new ConflictException('El servicio ya está anulado');
      await anularDiasPendientes(tx, id, 'Servicio anulado');
      const despues = await tx.servicio.update({
        where: { id },
        data: { anuladoEn: new Date(), motivoAnulacion: datos.motivo },
        select: seleccionDetalle,
      });
      await this.registrarHistorial(tx, {
        servicioId: id,
        tipo: 'ANULACION',
        comentario: datos.motivo,
        despues: { anuladoEn: despues.anuladoEn },
        autor,
      });
      await this.bitacora.registrar(
        {
          entidad: 'Servicio',
          entidadId: id,
          accion: 'ANULAR',
          motivo: datos.motivo,
          usuarioId: autor.id,
        },
        tx,
      );
      return despues;
    });
  }

  /**
   * Reactiva un servicio anulado (REQ-137). Al anularlo se liberaron sus días por trabajar y su
   * personal: si nunca se inició, vuelve sin programación (pendiente, u observado si lo estaba).
   * El iniciado, el ejecutado y el cancelado conservan su estado y lo ya trabajado.
   */
  async reactivar(id: number, datos: Reactivar, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      const antes = await tx.servicio.findUnique({
        where: { id },
        select: {
          baseId: true,
          estado: true,
          anuladoEn: true,
          motivoAnulacion: true,
          inicioReal: true,
          _count: { select: { dias: { where: { estado: 'EJECUTADO' } } } },
        },
      });
      if (!antes) throw new NotFoundException('No se encontró el servicio');
      exigirBase(autor, antes.baseId);
      if (!antes.anuladoEn) throw new ConflictException('El servicio no está anulado');
      const sinIniciar =
        ESTADOS_ABIERTOS.includes(antes.estado) && !antes.inicioReal && antes._count.dias === 0;
      await tx.servicio.update({
        where: { id },
        data: {
          anuladoEn: null,
          motivoAnulacion: null,
          ...(sinIniciar && {
            estado: antes.estado === 'OBSERVADO' ? 'OBSERVADO' : 'PENDIENTE',
            cuadrillaId: null,
            inicioTentativo: null,
            finTentativo: null,
          }),
        },
      });
      await sincronizarResumen(tx, id);
      const despues = await tx.servicio.findUniqueOrThrow({
        where: { id },
        select: seleccionDetalle,
      });
      const cambio = {
        antes: {
          estado: antes.estado,
          anuladoEn: antes.anuladoEn.toISOString(),
          motivoAnulacion: antes.motivoAnulacion,
        },
        despues: { estado: despues.estado, anuladoEn: null },
      };
      await tx.historialServicio.create({
        data: {
          servicioId: id,
          tipo: 'CAMBIO_ESTADO',
          comentario: `Servicio reactivado: ${datos.motivo}`,
          ...cambio,
          usuarioId: autor.id,
        },
      });
      await this.bitacora.registrar(
        {
          entidad: 'Servicio',
          entidadId: id,
          accion: 'REACTIVAR',
          motivo: datos.motivo,
          ...cambio,
          usuarioId: autor.id,
        },
        tx,
      );
      return despues;
    });
  }

  /**
   * Elimina un servicio que nunca se trabajó (REQ-094): sin programación, ejecución,
   * valorización, adicionales, archivos, homologación ni control de Solgas. Lo que tiene historia
   * se anula. Su historial se va con él y el servicio completo queda en la bitácora.
   */
  async eliminar(id: number, motivo: string, autor: UsuarioSesion) {
    const alternativa = 'Anúlalo con su motivo: queda consultable.';
    try {
      return await this.prisma.$transaction(async (tx) => {
        const servicio = await tx.servicio.findUnique({
          where: { id },
          include: {
            controlSolgas: { select: { id: true } },
            _count: {
              select: {
                dias: true,
                versiones: true,
                adicionales: true,
                archivos: true,
                requisitosHomologacion: true,
                diferencias: true,
                lecturasOdometro: true,
                movimientosStock: true,
                contactos: true,
                cotizacionesGrua: true,
                rendiciones: true,
                historial: true,
              },
            },
          },
        });
        if (!servicio) throw new NotFoundException('No se encontró el servicio');
        exigirBase(autor, servicio.baseId);
        const { _count: usos, controlSolgas, ...datos } = servicio;
        const texto = textoUsos([
          [usos.dias, 'día programado', 'días programados'],
          [usos.versiones, 'valorización', 'valorizaciones'],
          [usos.adicionales, 'adicional', 'adicionales'],
          [usos.archivos, 'archivo adjunto', 'archivos adjuntos'],
          [usos.requisitosHomologacion, 'requisito de homologación', 'requisitos de homologación'],
          [usos.diferencias, 'diferencia registrada', 'diferencias registradas'],
          [usos.lecturasOdometro, 'lectura de odómetro', 'lecturas de odómetro'],
          [usos.movimientosStock, 'movimiento de almacén', 'movimientos de almacén'],
          [usos.contactos, 'contacto con el cliente', 'contactos con el cliente'],
          [usos.cotizacionesGrua, 'cotización de grúa', 'cotizaciones de grúa'],
          [usos.rendiciones, 'gasto asociado', 'gastos asociados'],
          [controlSolgas ? 1 : 0, 'registro en el control de Solgas', 'registros en el control'],
        ]);
        if (texto) noSePuedeEliminar(`el servicio ${servicio.codigoActa}`, texto, alternativa);
        await tx.historialServicio.deleteMany({ where: { servicioId: id } });
        await tx.servicio.delete({ where: { id } });
        await this.bitacora.registrar(
          {
            entidad: 'Servicio',
            entidadId: id,
            accion: 'ELIMINAR',
            antes: { ...datos, movimientosDeHistorial: usos.historial },
            motivo,
            usuarioId: autor.id,
          },
          tx,
        );
        return { id, eliminado: true };
      });
    } catch (error) {
      return traducirErrorDeReferencia(error, 'el servicio', alternativa);
    }
  }

  // ───────────── Marcas de la importación de Solgas (REQ-050) ─────────────

  /** El analista revisó los cambios que trajo un lote: se quita la marca (queda en el historial). */
  async marcarRevisado(id: number, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      const servicio = await tx.servicio.findUnique({
        where: { id },
        select: { baseId: true, revisarImportacion: true, anuladoEn: true },
      });
      if (!servicio) throw new NotFoundException('No se encontró el servicio');
      exigirBase(autor, servicio.baseId);
      if (!servicio.revisarImportacion) {
        throw new ConflictException('El servicio no tiene cambios de importación por revisar');
      }
      const despues = await tx.servicio.update({
        where: { id },
        data: { revisarImportacion: false },
        select: seleccionDetalle,
      });
      await tx.historialServicio.create({
        data: {
          servicioId: id,
          tipo: 'EDICION',
          comentario: 'Cambios de la importación de Solgas revisados',
          antes: { revisarImportacion: true },
          despues: { revisarImportacion: false },
          usuarioId: autor.id,
        },
      });
      await this.bitacora.registrar(
        {
          entidad: 'Servicio',
          entidadId: id,
          accion: 'REVISAR_IMPORTACION',
          antes: { revisarImportacion: true },
          despues: { revisarImportacion: false },
          usuarioId: autor.id,
        },
        tx,
      );
      return despues;
    });
  }

  /**
   * Confirma la base que se sugirió desde el código de acta. Se puede corregir al confirmarla si
   * el servicio aún no tiene cuadrilla (la cuadrilla es de una base).
   */
  async confirmarBase(id: number, datos: ConfirmarBase, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      const servicio = await tx.servicio.findUnique({
        where: { id },
        select: {
          baseId: true,
          baseConfirmada: true,
          cuadrillaId: true,
          cuadrillaArmada: true,
          anuladoEn: true,
          base: { select: { codigo: true } },
        },
      });
      if (!servicio) throw new NotFoundException('No se encontró el servicio');
      exigirBase(autor, servicio.baseId);
      if (servicio.anuladoEn) throw new ConflictException('El servicio está anulado');
      const baseId = datos.baseId ?? servicio.baseId;
      const cambiaBase = baseId !== servicio.baseId;
      if (servicio.baseConfirmada && !cambiaBase) {
        throw new ConflictException('La base del servicio ya está confirmada');
      }
      let codigoBase = servicio.base.codigo;
      if (cambiaBase) {
        exigirBase(autor, baseId);
        const base = await tx.base.findFirst({ where: { id: baseId, activo: true } });
        if (!base) throw new BadRequestException('La base indicada no existe o está inactiva');
        if (servicio.cuadrillaId !== null || servicio.cuadrillaArmada) {
          throw new ConflictException(
            'El servicio ya tiene cuadrilla: quita la programación antes de cambiar la base',
          );
        }
        codigoBase = base.codigo;
      }
      const despues = await tx.servicio.update({
        where: { id },
        data: { baseId, baseConfirmada: true },
        select: seleccionDetalle,
      });
      const antes = { base: servicio.base.codigo, baseConfirmada: servicio.baseConfirmada };
      const nuevo = { base: codigoBase, baseConfirmada: true };
      await tx.historialServicio.create({
        data: { servicioId: id, tipo: 'EDICION', antes, despues: nuevo, usuarioId: autor.id },
      });
      await this.bitacora.registrar(
        {
          entidad: 'Servicio',
          entidadId: id,
          accion: 'CONFIRMAR_BASE',
          antes,
          despues: nuevo,
          usuarioId: autor.id,
        },
        tx,
      );
      return despues;
    });
  }

  // ───────────── Bolsa de servicios ─────────────

  async listar(filtro: FiltroBolsa, usuario: UsuarioSesion) {
    // SOMA no ve los datos de Solgas (docs/03 §4.2): tampoco puede filtrar por ellos.
    if (filtro.liquidacion && usuario.rol === Rol.SOMA) {
      throw new ForbiddenException('Tu rol no puede filtrar por el estado de liquidación');
    }
    // REQ-082: la búsqueda también encuentra por el nombre de la instalación.
    const porNombre = filtro.q ? await this.instalacionesPorNombre(filtro.q) : [];
    const where: Prisma.ServicioWhereInput = {
      AND: [
        filtroBase(usuario),
        { baseId: filtro.baseId, actividadId: filtro.actividadId, estado: filtro.estado },
        filtro.soloAnulados
          ? { anuladoEn: { not: null } }
          : filtro.incluirAnulados
            ? {}
            : { anuladoEn: null },
        filtro.listos ? LISTOS_PARA_PROGRAMAR : {},
        filtro.sinFechaLimite === undefined
          ? {}
          : { fechaLimite: filtro.sinFechaLimite ? null : { not: null } },
        { loteId: filtro.loteId },
        filtro.revisarImportacion === undefined
          ? {}
          : { revisarImportacion: filtro.revisarImportacion },
        filtro.baseSinConfirmar === undefined ? {} : { baseConfirmada: !filtro.baseSinConfirmar },
        filtro.sinFicha === undefined
          ? {}
          : { versiones: filtro.sinFicha ? { none: {} } : { some: {} } },
        // REQ-056: «requiere homologación» y su estado.
        filtro.requiereHomologacion === undefined
          ? {}
          : { requiereHomologacion: filtro.requiereHomologacion },
        filtro.estadoHomologacion
          ? { requiereHomologacion: true, estadoHomologacion: filtro.estadoHomologacion }
          : {},
        // REQ-068: estado de liquidación con Solgas.
        filtro.liquidacion ? whereEstadoLiquidacion(filtro.liquidacion) : {},
        filtro.desde || filtro.hasta ? whereRangoDeFechas(filtro) : {},
        filtro.q
          ? {
              OR: [
                { codigoActa: { contains: filtro.q, mode: 'insensitive' } },
                { instalacion: { numero: { contains: filtro.q, mode: 'insensitive' } } },
                ...(porNombre.length > 0 ? [{ instalacionId: { in: porNombre } }] : []),
              ],
            }
          : {},
      ],
    };
    // REQ-112: la categoría se calcula con el último día del plan, así que se clasifica aquí y
    // solo se leen completos los servicios de la página.
    const hoy = hoyEnLima();
    const clasificados = (
      await this.prisma.servicio.findMany({
        where,
        select: {
          id: true,
          estado: true,
          anuladoEn: true,
          fechaLimite: true,
          fechaProgramada: true,
          baseConfirmada: true,
          revisarImportacion: true,
          _count: { select: { versiones: true } },
          dias: {
            // Un día reprogramado se movió a otra fecha: vale el nuevo.
            where: { estado: { notIn: DIAS_MOVIDOS } },
            orderBy: { fecha: 'desc' },
            take: 1,
            select: { fecha: true },
          },
        },
        // Los que no tienen fecha límite van al final (REQ-054).
        orderBy: [{ fechaLimite: { sort: 'asc', nulls: 'last' } }, { id: 'asc' }],
      })
    ).map((s) => ({
      id: s.id,
      sinFicha: s._count.versiones === 0,
      baseSinConfirmar: !s.baseConfirmada,
      revisarImportacion: s.revisarImportacion,
      categoria: s.anuladoEn
        ? null
        : categoriaSemaforo(
            { ...s, ultimoDiaProgramado: s.dias[0]?.fecha ?? s.fechaProgramada },
            hoy,
          ),
    }));
    const semaforo = Object.fromEntries(
      CATEGORIAS_SEMAFORO.map((c) => [c, clasificados.filter((s) => s.categoria === c).length]),
    ) as Record<CategoriaSemaforo, number>;
    const elegidos = clasificados
      .filter((s) => !filtro.semaforo || s.categoria === filtro.semaforo)
      // Orden estable: dentro de cada categoría se conserva el de la fecha límite.
      .sort((a, b) => ordenSemaforo(a.categoria) - ordenSemaforo(b.categoria));
    const pagina = elegidos.slice(
      (filtro.pagina - 1) * filtro.porPagina,
      filtro.pagina * filtro.porPagina,
    );
    const porId = new Map(
      (
        await this.prisma.servicio.findMany({
          where: { id: { in: pagina.map((s) => s.id) } },
          select: seleccionLista,
        })
      ).map((s) => [s.id, s]),
    );
    // REQ-114: solo importa en los servicios abiertos, que todavía se van a programar.
    const riesgos = await this.programacion.riesgosDeReprogramacion(
      pagina.flatMap(({ id, categoria }) =>
        categoria === null ? [] : [porId.get(id)?.instalacion.id ?? 0],
      ),
    );
    // REQ-118: igual, la grúa se prevé antes de ejecutar.
    const gruas = await this.grua.necesidades(
      pagina.flatMap(({ id, categoria }) => (categoria === null ? [] : [id])),
    );
    return {
      total: elegidos.length,
      pagina: filtro.pagina,
      porPagina: filtro.porPagina,
      /** Servicios abiertos por categoría, con los demás filtros aplicados. */
      semaforo,
      /** Datos por completar de los servicios filtrados (REQ-156). */
      porCompletar: {
        sinFicha: elegidos.filter((s) => s.sinFicha).length,
        baseSinConfirmar: elegidos.filter((s) => s.baseSinConfirmar).length,
        revisarImportacion: elegidos.filter((s) => s.revisarImportacion).length,
      },
      datos: pagina.flatMap(({ id, categoria }) => {
        const servicio = porId.get(id);
        if (!servicio) return [];
        const riesgo = categoria === null ? null : (riesgos.get(servicio.instalacion.id) ?? null);
        const necesitaGrua = gruas.get(id)?.necesidad === 'SI';
        return [{ ...servicio, semaforo: categoria, riesgo, necesitaGrua }];
      }),
    };
  }

  /**
   * Instalaciones cuya razón social o cuyo nombre según Solgas contiene el texto, sin distinguir
   * mayúsculas ni tildes. Prisma no compara sin tildes: se hace en SQL.
   */
  private async instalacionesPorNombre(texto: string): Promise<number[]> {
    const patron = `%${sinTildes(texto).replace(/[\\%_]/g, '\\$&')}%`;
    const filas = await this.prisma.$queryRaw<{ id: number }[]>`
      SELECT i.id
      FROM instalacion i
      LEFT JOIN instalacion_solgas s ON s.numero = i.numero
      WHERE translate(lower(i."razonSocial"), 'áéíóúü', 'aeiouu') LIKE ${patron}
         OR translate(lower(coalesce(s."nombreInstalacion", '')), 'áéíóúü', 'aeiouu') LIKE ${patron}
      LIMIT 2000`;
    return filas.map((fila) => fila.id);
  }

  async obtener(id: number, usuario: UsuarioSesion) {
    const servicio = await this.prisma.servicio.findFirst({
      where: { id, ...filtroBase(usuario) },
      select: {
        ...seleccionDetalle,
        instalacion: {
          select: { ...seleccionDetalle.instalacion.select, latitud: true, longitud: true },
        },
        historial: {
          orderBy: { fecha: 'desc' },
          select: {
            id: true,
            tipo: true,
            comentario: true,
            antes: true,
            despues: true,
            fecha: true,
            motivo: catalogo,
            usuario: { select: { id: true, nombre: true } },
          },
        },
      },
    });
    if (!servicio) throw new NotFoundException('No se encontró el servicio');
    // REQ-064: nivel de escalamiento según los umbrales vigentes (parámetros).
    const umbrales = await this.programacion.umbralesEscalamiento();
    // REQ-073: datos de referencia de Solgas de la instalación (base B2B), si los hay.
    const solgas = await this.datosSolgas.porNumero(servicio.instalacion.numero);
    // REQ-131: la ubicación registrada en la instalación o, si le falta, la de Solgas.
    const [instalacion] = await conCoordenadas(this.prisma, [servicio.instalacion]);
    return {
      ...servicio,
      instalacion: { ...instalacion!, solgas },
      escalamiento: nivelEscalamiento(servicio.reprogramaciones, umbrales),
      // REQ-114: solo en un servicio abierto; en uno cerrado ya no hay nada que prevenir.
      riesgo:
        ESTADOS_ABIERTOS.includes(servicio.estado) && !servicio.anuladoEn
          ? ((await this.programacion.riesgosDeReprogramacion([servicio.instalacion.id])).get(
              servicio.instalacion.id,
            ) ?? null)
          : null,
      necesitaGrua:
        (await this.grua.necesidades([servicio.id])).get(servicio.id)?.necesidad === 'SI',
    };
  }

  // ───────────── Apoyo ─────────────

  private async paraCambio(
    tx: Tx,
    id: number,
    autor: UsuarioSesion,
    accion: string,
  ): Promise<{
    baseId: number;
    estado: EstadoServicio;
    fechaProgramada: Date | null;
    cuadrillaId: number | null;
  }> {
    const servicio = await tx.servicio.findUnique({
      where: { id },
      select: {
        baseId: true,
        estado: true,
        fechaProgramada: true,
        cuadrillaId: true,
        anuladoEn: true,
      },
    });
    if (!servicio) throw new NotFoundException('No se encontró el servicio');
    exigirBase(autor, servicio.baseId);
    if (servicio.anuladoEn) throw new ConflictException('El servicio está anulado');
    if (ESTADOS_CERRADOS.includes(servicio.estado)) {
      throw new ConflictException(
        `No se puede ${accion} un servicio ${servicio.estado.toLowerCase()}`,
      );
    }
    return servicio;
  }

  private async exigirMotivo(tx: Tx, motivoId: number, tipo: TipoCatalogo) {
    const motivo = await tx.catalogoItem.findFirst({ where: { id: motivoId, tipo, activo: true } });
    if (!motivo) {
      throw new BadRequestException('El motivo indicado no existe en el catálogo o está inactivo');
    }
  }

  /** El código de acta es único: si ya lo tiene otro servicio (incluso anulado), 409. */
  private async exigirActaLibre(tx: Tx, codigoActa: string) {
    const repetido = await tx.servicio.findUnique({
      where: { codigoActa },
      select: { anuladoEn: true },
    });
    if (!repetido) return;
    const mensaje = mensajeActaRepetida(codigoActa);
    throw new ConflictException(
      repetido.anuladoEn
        ? `${mensaje}. Está anulado: reactívalo desde Servicios, con el filtro «Anulados»`
        : mensaje,
    );
  }

  /**
   * Base del servicio: la indicada por el usuario (que confirma la sugerida), la que se lee del
   * código de acta o, si el código no se puede leer, la de la instalación.
   */
  private async baseDelServicio(
    tx: Tx,
    baseId: number | undefined,
    codigoLeido: string | undefined,
    baseInstalacion: number,
  ): Promise<number> {
    if (baseId != null) {
      const base = await tx.base.findFirst({ where: { id: baseId, activo: true } });
      if (!base) throw new BadRequestException('La base indicada no existe o está inactiva');
      return base.id;
    }
    if (codigoLeido) {
      const base = await tx.base.findFirst({ where: { codigo: codigoLeido, activo: true } });
      if (base) return base.id;
    }
    return baseInstalacion;
  }

  /**
   * Ítem del catálogo para el servicio: el indicado (debe existir y estar activo), el que
   * coincide con el código leído del acta o el sugerido por la actividad.
   */
  private async itemCatalogo(
    tx: Tx,
    tipo: TipoCatalogo,
    indicado: number | null | undefined,
    codigoLeido: string | undefined,
    deLaActividad: number | null,
  ): Promise<number | null> {
    if (indicado != null) {
      const item = await tx.catalogoItem.findFirst({ where: { id: indicado, tipo, activo: true } });
      if (!item) {
        throw new BadRequestException(
          `El valor indicado no existe en el catálogo ${tipo} o está inactivo`,
        );
      }
      return item.id;
    }
    if (codigoLeido) {
      const item = await tx.catalogoItem.findFirst({
        where: { tipo, codigo: codigoLeido, activo: true },
        select: { id: true },
      });
      if (item) return item.id;
    }
    return deLaActividad;
  }

  private async registrarHistorial(
    tx: Tx,
    entrada: {
      servicioId: number;
      tipo: 'REPROGRAMACION' | 'CANCELACION' | 'REASIGNACION' | 'ANULACION';
      motivoId?: number;
      comentario?: string | null;
      antes?: Prisma.InputJsonValue;
      despues?: Prisma.InputJsonValue;
      autor: UsuarioSesion;
    },
  ) {
    await tx.historialServicio.create({
      data: {
        servicioId: entrada.servicioId,
        tipo: entrada.tipo,
        motivoId: entrada.motivoId ?? null,
        comentario: entrada.comentario ?? null,
        antes: entrada.antes,
        despues: entrada.despues,
        usuarioId: entrada.autor.id,
      },
    });
    await this.bitacora.registrar(
      {
        entidad: 'Servicio',
        entidadId: entrada.servicioId,
        accion: entrada.tipo,
        antes: entrada.antes,
        despues: entrada.despues,
        motivo: entrada.comentario ?? null,
        usuarioId: entrada.autor.id,
      },
      tx,
    );
  }
}
