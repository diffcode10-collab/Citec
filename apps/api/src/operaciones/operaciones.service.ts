import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { leerCodigoActa, tanquePorIdentificador } from '@citec/shared';
import { BitacoraService } from '../bitacora/bitacora.service.js';
import { exigirBase, filtroBase, UsuarioSesion } from '../comun/sesion.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService, Tx } from '../prisma/prisma.service.js';
import { ServiciosService } from '../servicios/servicios.service.js';
import { ValorizacionService } from '../valorizacion/valorizacion.service.js';
import {
  ConsultaAyudaMemoria,
  CrearFichas,
  esFichaExistente,
  FichaExistente,
  FichaNueva,
} from './esquemas.js';

const ref = { select: { id: true, codigo: true, nombre: true } } as const;
const seleccionTanque = { select: { id: true, serie: true, capacidadGal: true } } as const;

/** Un servicio «sin ficha» no está anulado ni cancelado y aún no tiene ninguna versión. */
const SIN_FICHA = {
  anuladoEn: null,
  estado: { not: 'CANCELADO' },
  versiones: { none: {} },
} as const satisfies Prisma.ServicioWhereInput;

/**
 * Módulo Operaciones (REQ-052): alta guiada del servicio.
 * Instalación → actividades principales → códigos de acta (los importados sin ficha o uno pegado
 * a mano) → actividades secundarias de la ayuda memoria → una ficha (prevalorización en
 * BORRADOR) por acta. Todo el cálculo se reutiliza de `ServiciosService` y `ValorizacionService`.
 */
@Injectable()
export class OperacionesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly bitacora: BitacoraService,
    private readonly servicios: ServiciosService,
    private readonly valorizacion: ValorizacionService,
  ) {}

  /**
   * Servicios de la instalación que aún no tienen ficha, agrupados por actividad principal.
   * De cada acta se devuelven la base del servicio, la base y el identificador leídos del código
   * y el tanque: el del servicio o, si no lo tiene, el que coincide con el identificador.
   */
  async actasSinFicha(instalacionId: number, usuario: UsuarioSesion) {
    const instalacion = await this.instalacionVisible(this.prisma, instalacionId, usuario);
    const [servicios, bases] = await Promise.all([
      this.prisma.servicio.findMany({
        where: { instalacionId, ...SIN_FICHA, ...filtroBase(usuario) },
        select: {
          id: true,
          codigoActa: true,
          estado: true,
          fechaLimite: true,
          base: ref,
          actividad: { select: { id: true, codigo: true, nombre: true, usaSerieTanque: true } },
          tanque: seleccionTanque,
        },
        // Sin fecha límite (REQ-054) van al final de cada actividad.
        orderBy: [
          { actividad: { orden: 'asc' } },
          { fechaLimite: { sort: 'asc', nulls: 'last' } },
          { id: 'asc' },
        ],
      }),
      this.prisma.base.findMany({ where: { activo: true }, select: ref.select }),
    ]);

    const grupos = new Map<
      number,
      { actividad: (typeof servicios)[number]['actividad']; actas: unknown[] }
    >();
    for (const servicio of servicios) {
      const lectura = leerCodigoActa(servicio.codigoActa);
      const tanqueDelActa = lectura
        ? tanquePorIdentificador(lectura.identificador, instalacion.tanques)
        : null;
      const grupo = grupos.get(servicio.actividad.id) ?? {
        actividad: servicio.actividad,
        actas: [],
      };
      grupo.actas.push({
        servicioId: servicio.id,
        codigoActa: servicio.codigoActa,
        estado: servicio.estado,
        fechaLimite: servicio.fechaLimite,
        base: servicio.base,
        baseSugerida: lectura ? (bases.find((b) => b.codigo === lectura.base) ?? null) : null,
        identificador: lectura?.identificador ?? null,
        tanque: servicio.tanque ?? tanqueDelActa,
        /** `true` si el tanque se dedujo del acta y aún no está guardado en el servicio. */
        tanqueSugerido: servicio.tanque === null && tanqueDelActa !== null,
      });
      grupos.set(servicio.actividad.id, grupo);
    }
    return [...grupos.values()];
  }

  /** Ayuda memoria de la actividad para la instalación o el tanque del acta, sin grabar nada. */
  async ayudaMemoria(consulta: ConsultaAyudaMemoria, usuario: UsuarioSesion) {
    const instalacion = await this.instalacionVisible(this.prisma, consulta.instalacionId, usuario);
    if (
      consulta.tanqueId !== undefined &&
      !instalacion.tanques.some((t) => t.id === consulta.tanqueId)
    ) {
      throw new BadRequestException('El tanque indicado no es de la instalación o está inactivo');
    }
    const { grupos, partidas } = await this.valorizacion.proponerPartidas(this.prisma, {
      actividadId: consulta.actividadId,
      instalacionId: instalacion.id,
      tanqueId: consulta.tanqueId,
    });
    return {
      grupos: grupos.map((g) => ({ capacidadGal: g.capacidad ?? null, tanques: g.tanques })),
      partidas,
    };
  }

  /**
   * Arma una ficha por acta en una sola transacción: si algo falla, no queda ninguna.
   * Por cada acta: registra el servicio si se pegó a mano, abre la prevalorización en BORRADOR,
   * registra la propuesta de la ayuda memoria (`SugerenciaPartida`) y la resuelve con lo que el
   * usuario marcó: lo marcado pasa a líneas de B.3 con la tarifa vigente; lo no marcado queda
   * como sugerencia descartada.
   */
  async crearFichas(datos: CrearFichas, autor: UsuarioSesion) {
    return this.prisma.$transaction(
      async (tx) => {
        const instalacion = await tx.instalacion.findUnique({
          where: { id: datos.instalacionId },
          select: { id: true },
        });
        if (!instalacion) throw new NotFoundException('No se encontró la instalación');

        const creadas: { servicioId: number; versionId: number; codigoActa: string }[] = [];
        for (const ficha of datos.fichas) {
          // Sin código aún (servicio por id): `servicioSinFicha` ya antepone el suyo.
          let acta = esFichaExistente(ficha) ? null : ficha.codigoActa;
          try {
            const servicio = esFichaExistente(ficha)
              ? await this.servicioSinFicha(tx, datos.instalacionId, ficha, autor)
              : await this.registrarActa(tx, datos.instalacionId, ficha, autor);
            acta = servicio.codigoActa;
            creadas.push(await this.abrirFicha(tx, servicio, ficha.partidas, autor));
          } catch (error) {
            throw acta ? conActa(error, acta) : error;
          }
        }
        return creadas;
      },
      // Varias actas con sus líneas pueden pasar los 5 s por defecto de Prisma.
      { timeout: 60_000, maxWait: 10_000 },
    );
  }

  // ───────────── Apoyo ─────────────

  /** Instalación visible para el usuario (por base), con sus tanques activos. */
  private async instalacionVisible(
    db: Tx | PrismaService,
    instalacionId: number,
    usuario: UsuarioSesion,
  ) {
    const instalacion = await db.instalacion.findFirst({
      where: { id: instalacionId, ...filtroBase(usuario) },
      select: {
        id: true,
        tanques: { where: { activo: true }, ...seleccionTanque, orderBy: { serie: 'asc' } },
      },
    });
    if (!instalacion) throw new NotFoundException('No se encontró la instalación');
    return instalacion;
  }

  /**
   * Servicio existente que puede recibir su ficha: de la instalación del asistente, de una base
   * del usuario, no anulado ni cancelado y sin versiones (409 si ya tiene ficha). Si aún no
   * tiene tanque y se indica uno de la instalación, se le asigna (queda en el historial).
   */
  private async servicioSinFicha(
    tx: Tx,
    instalacionId: number,
    ficha: FichaExistente,
    autor: UsuarioSesion,
  ) {
    const servicio = await tx.servicio.findUnique({
      where: { id: ficha.servicioId },
      select: {
        id: true,
        codigoActa: true,
        instalacionId: true,
        actividadId: true,
        baseId: true,
        estado: true,
        anuladoEn: true,
        tanqueId: true,
        actividad: { select: { usaSerieTanque: true } },
        _count: { select: { versiones: true } },
      },
    });
    if (!servicio) throw new NotFoundException('No se encontró el servicio');
    const acta = servicio.codigoActa;
    try {
      exigirBase(autor, servicio.baseId);
      if (servicio.instalacionId !== instalacionId) {
        throw new BadRequestException('el acta no es de la instalación elegida');
      }
      if (servicio.anuladoEn) throw new ConflictException('el servicio está anulado');
      if (servicio.estado === 'CANCELADO') {
        throw new ConflictException('el servicio está cancelado');
      }
      if (servicio._count.versiones > 0) {
        throw new ConflictException('ya tiene ficha; ábrela desde la bolsa de servicios');
      }

      let tanqueId = servicio.tanqueId;
      if (ficha.tanqueId != null && ficha.tanqueId !== servicio.tanqueId) {
        if (servicio.tanqueId !== null) {
          throw new BadRequestException('el servicio ya tiene otro tanque');
        }
        const tanque = await tx.tanque.findFirst({
          where: { id: ficha.tanqueId, instalacionId, activo: true },
          select: { id: true, serie: true },
        });
        if (!tanque) {
          throw new BadRequestException('el tanque indicado no es de la instalación');
        }
        await tx.servicio.update({ where: { id: servicio.id }, data: { tanqueId: tanque.id } });
        await tx.historialServicio.create({
          data: {
            servicioId: servicio.id,
            tipo: 'EDICION',
            antes: { tanqueId: null },
            despues: { tanqueId: tanque.id, serie: tanque.serie },
            comentario: 'Tanque asignado en el alta guiada (Operaciones)',
            usuarioId: autor.id,
          },
        });
        await this.bitacora.registrar(
          {
            entidad: 'Servicio',
            entidadId: servicio.id,
            accion: 'EDITAR',
            antes: { tanqueId: null },
            despues: { tanqueId: tanque.id },
            usuarioId: autor.id,
          },
          tx,
        );
        tanqueId = tanque.id;
      }
      if (tanqueId === null && servicio.actividad.usaSerieTanque) {
        throw new BadRequestException(
          'esta actividad se hace sobre un tanque: elígelo o regístralo en la instalación',
        );
      }
      return {
        id: servicio.id,
        codigoActa: acta,
        actividadId: servicio.actividadId,
        instalacionId,
        tanqueId,
      };
    } catch (error) {
      throw conActa(error, acta);
    }
  }

  /** Acta pegada a mano: se registra el servicio con la lógica de «Nuevo servicio». */
  private async registrarActa(
    tx: Tx,
    instalacionId: number,
    ficha: FichaNueva,
    autor: UsuarioSesion,
  ) {
    const creado = await this.servicios.crearEnTx(
      tx,
      {
        codigoActa: ficha.codigoActa,
        instalacionId,
        baseId: ficha.baseId,
        actividadId: ficha.actividadId,
        tanqueId: ficha.tanqueId,
        fechaLimite: ficha.fechaLimite,
        requiereHomologacion: false,
      },
      autor,
    );
    return {
      id: creado.id,
      codigoActa: creado.codigoActa,
      actividadId: creado.actividad.id,
      instalacionId,
      tanqueId: creado.tanqueId,
    };
  }

  /**
   * Abre la prevalorización en BORRADOR, registra la propuesta de la ayuda memoria y la resuelve
   * con lo marcado. Una partida marcada que no está en la propuesta se rechaza: las demás
   * líneas se agregan después en la ficha.
   */
  private async abrirFicha(
    tx: Tx,
    servicio: { id: number; codigoActa: string },
    partidas: { partidaId: number; cantidad: Prisma.Decimal }[],
    autor: UsuarioSesion,
  ) {
    const version = await this.valorizacion.crearVersionEnTx(tx, servicio.id, {}, autor);
    const sugerencias = await this.valorizacion.generarSugerenciasEnTx(tx, version.id, autor);
    const propuestas = new Set(sugerencias.map((s) => s.partidaId));
    const ajena = partidas.find((p) => !propuestas.has(p.partidaId));
    if (ajena) {
      throw new BadRequestException(
        'una actividad secundaria marcada no está en la ayuda memoria de la actividad',
      );
    }
    if (sugerencias.length > 0) {
      const marcadas = new Map(partidas.map((p) => [p.partidaId, p.cantidad]));
      await this.valorizacion.resolverSugerenciasEnTx(
        tx,
        version.id,
        {
          items: sugerencias.map((s) => ({
            sugerenciaId: s.id,
            aceptada: marcadas.has(s.partidaId),
            cantidad: marcadas.get(s.partidaId),
          })),
        },
        autor,
      );
    }
    return { servicioId: servicio.id, versionId: version.id, codigoActa: servicio.codigoActa };
  }
}

/** Antepone el código de acta al mensaje de error, para saber qué ficha falló del lote. */
function conActa(error: unknown, codigoActa: string): unknown {
  if (!(error instanceof HttpException)) return error;
  const respuesta = error.getResponse();
  const mensaje =
    typeof respuesta === 'object' && respuesta !== null && 'message' in respuesta
      ? String((respuesta as { message: unknown }).message)
      : error.message;
  // Ya nombra el acta (p. ej. «Ya existe un servicio con el código de acta …»).
  if (mensaje.includes(codigoActa)) return error;
  const texto = `Acta ${codigoActa}: ${mensaje.charAt(0).toLowerCase()}${mensaje.slice(1)}`;
  const estado = error.getStatus();
  if (error instanceof ForbiddenException) return new ForbiddenException(texto);
  return new HttpException({ statusCode: estado, message: texto }, estado);
}
