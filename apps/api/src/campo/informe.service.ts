import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { faltaEnCasillero } from '@citec/shared';
import {
  casillerosConRecibido,
  evidenciasPendientes,
  seleccionPlantilla,
  seleccionRecibido,
  textoSinFotos,
  trabajosAgregados,
} from '../acta-liquidacion/evidencias.js';
import { ExpedienteService } from '../acta-liquidacion/expediente.service.js';
import { BitacoraService } from '../bitacora/bitacora.service.js';
import { exigirBase, UsuarioSesion } from '../comun/sesion.js';
import { Prisma } from '../generated/prisma/client.js';
import { Rol } from '../generated/prisma/enums.js';
import { NotificacionesService } from '../notificaciones/notificaciones.module.js';
import { PrismaService, Tx } from '../prisma/prisma.service.js';
import { DIAS_PENDIENTES, DIAS_VIGENTES } from '../programacion/resumen.js';

/** Quiénes dan el OK al informe: el analista de la base y Coordinación (REQ-151). */
export const ROLES_OK_INFORME: Rol[] = [Rol.ANALISTA, Rol.COORDINACION];

/** Espera respuesta. Si el día se movió de fecha o el servicio se canceló, ya no hay qué aprobar. */
export const INFORME_POR_RESOLVER = {
  estado: 'ENVIADO',
  dia: { estado: { in: DIAS_VIGENTES } },
  servicio: { anuladoEn: null, estado: { not: 'CANCELADO' } },
} as const satisfies Prisma.InformeCampoWhereInput;

export type EstadoInforme = 'ENVIADO' | 'APROBADO' | 'DEVUELTO';

const persona = { select: { id: true, nombre: true } } as const;

const seleccionInforme = {
  id: true,
  servicioDiaId: true,
  estado: true,
  enviadoEn: true,
  enviadoPor: persona,
  okInternoDe: true,
  okInternoEn: true,
  okInternoPor: persona,
  resueltoEn: true,
  resueltoPor: persona,
  nota: true,
} as const satisfies Prisma.InformeCampoSelect;

type InformeLeido = Prisma.InformeCampoGetPayload<{ select: typeof seleccionInforme }>;

/** Envío del informe, como lo ve la cuadrilla en la app. */
export interface InformeDeCampo {
  estado: EstadoInforme;
  enviadoPor: string;
  enviadoEn: Date;
  /** Analista que dio el OK por teléfono, sin señal; `null` si no hizo falta. */
  okInternoDe: string | null;
  resueltoPor: string | null;
  resueltoEn: Date | null;
  /** Qué hay que corregir, si lo devolvieron. */
  nota: string | null;
}

const paraLaApp = (informe: InformeLeido): InformeDeCampo => ({
  estado: informe.estado as EstadoInforme,
  enviadoPor: informe.enviadoPor.nombre,
  enviadoEn: informe.enviadoEn,
  okInternoDe: informe.okInternoDe,
  resueltoPor: informe.resueltoPor?.nombre ?? null,
  resueltoEn: informe.resueltoEn,
  nota: informe.nota,
});

const devuelto = (nota: string | null) =>
  `El analista devolvió el informe${nota ? `: ${nota}` : ''}. Corrígelo y envíalo de nuevo`;

/**
 * El OK del analista (REQ-151). Al terminar el servicio, un técnico envía el informe y el analista
 * de la base o Coordinación lo aprueban o lo devuelven. Sin ese OK la app no cierra el último día.
 * Sin señal, el técnico registra quién se lo dio por teléfono y el analista lo confirma después.
 * Cada envío queda guardado: uno devuelto no se reescribe, se envía otro.
 */
@Injectable()
export class InformeCampoService {
  private readonly log = new Logger(InformeCampoService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly bitacora: BitacoraService,
    private readonly notificaciones: NotificacionesService,
    private readonly expediente: ExpedienteService,
  ) {}

  // ───────────── Lo que ve la app ─────────────

  /** El último envío de cada día. */
  async vigentesDe(diaIds: number[]): Promise<Map<number, InformeDeCampo>> {
    const informes = await this.prisma.informeCampo.findMany({
      where: { servicioDiaId: { in: diaIds } },
      orderBy: { id: 'asc' },
      select: seleccionInforme,
    });
    return new Map(informes.map((i) => [i.servicioDiaId, paraLaApp(i)]));
  }

  /** Nombres de quienes pueden dar el OK en cada base, para elegirlos sin señal. */
  async analistasDe(baseIds: number[]): Promise<Map<number, string[]>> {
    const usuarios = await this.prisma.usuario.findMany({
      where: {
        activo: true,
        OR: [
          { rol: Rol.ANALISTA, bases: { some: { baseId: { in: baseIds } } } },
          { rol: Rol.COORDINACION },
        ],
      },
      orderBy: { nombre: 'asc' },
      select: { nombre: true, rol: true, bases: { select: { baseId: true } } },
    });
    // Primero los analistas de la base: son a quienes se llama.
    const nombres = (baseId: number) => [
      ...usuarios.filter((u) => u.rol === Rol.ANALISTA && u.bases.some((b) => b.baseId === baseId)),
      ...usuarios.filter((u) => u.rol === Rol.COORDINACION),
    ];
    return new Map(baseIds.map((id) => [id, [...new Set(nombres(id).map((u) => u.nombre))]]));
  }

  // ───────────── Lo que envía la app ─────────────

  /**
   * Envía el informe para el OK. Si un compañero ya lo envió, o ya está aprobado, no se repite.
   * Las fotos llegan antes: la app espera a que suban.
   */
  async enviar(
    datos: { operacionId: string; servicioId: number; diaId: number; momento: Date },
    autor: UsuarioSesion,
  ): Promise<Prisma.InputJsonObject> {
    if (!(await this.esElUltimo(this.prisma, datos.servicioId, datos.diaId))) {
      throw new ConflictException('El informe se envía el último día del servicio');
    }
    const faltan = await evidenciasPendientes(this.prisma, datos.servicioId);
    if (faltan.length > 0) throw new ConflictException(textoSinFotos(faltan));
    const fotos = await this.prisma.expedienteAdjunto.count({
      where: {
        clase: 'FOTO',
        retiradoEn: null,
        grupo: { retiradoEn: null },
        expediente: { servicioId: datos.servicioId },
      },
    });
    if (fotos === 0) throw new ConflictException('Agrega al menos una foto antes de enviarlo');

    const { informeId, nuevo } = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "servicio" WHERE "id" = ${datos.servicioId} FOR UPDATE`;
      const servicio = await tx.servicio.findUniqueOrThrow({
        where: { id: datos.servicioId },
        select: { anuladoEn: true, estado: true },
      });
      if (servicio.anuladoEn) throw new ConflictException('El servicio está anulado');
      if (servicio.estado === 'CANCELADO') throw new ConflictException('El servicio fue cancelado');
      const vigente = await this.vigente(tx, datos.diaId);
      if (vigente && vigente.estado !== 'DEVUELTO') return { informeId: vigente.id, nuevo: false };
      const previo = await tx.informeCampo.findUnique({
        where: { operacionCampoId: datos.operacionId },
        select: { id: true },
      });
      if (previo) return { informeId: previo.id, nuevo: false };
      const creado = await tx.informeCampo.create({
        data: {
          operacionCampoId: datos.operacionId,
          servicioId: datos.servicioId,
          servicioDiaId: datos.diaId,
          enviadoPorId: autor.id,
          enviadoEn: datos.momento,
        },
        select: { id: true },
      });
      await this.anotar(tx, {
        servicioId: datos.servicioId,
        informeId: creado.id,
        accion: 'ENVIAR_INFORME',
        comentario: `App de campo: ${autor.nombre} envió el informe${vigente ? ' corregido' : ''} para el OK del analista`,
        cambio: { estado: 'ENVIADO', enviadoEn: datos.momento.toISOString() },
        usuarioId: autor.id,
      });
      return { informeId: creado.id, nuevo: true };
    });
    if (nuevo) {
      // El correo no debe impedir que el envío quede registrado: la campana ya lo muestra.
      await this.notificaciones
        .avisarInformeDeCampo(informeId)
        .catch((error: unknown) =>
          this.log.error(`Informe ${informeId}: no se pudo avisar por correo`, error as Error),
        );
    }
    return { informeId };
  }

  /**
   * Sin señal, el técnico llamó al analista y recibió el OK. Queda con el nombre del analista y la
   * hora del teléfono, y permite cerrar; el analista lo confirma cuando le llega.
   */
  async validarInternamente(
    datos: { servicioId: number; diaId: number; analista: string; momento: Date },
    autor: UsuarioSesion,
  ): Promise<Prisma.InputJsonObject> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "servicio" WHERE "id" = ${datos.servicioId} FOR UPDATE`;
      const vigente = await this.vigente(tx, datos.diaId);
      if (!vigente) throw new ConflictException('Primero envía el informe');
      if (vigente.estado === 'DEVUELTO') throw new ConflictException(devuelto(vigente.nota));
      if (vigente.estado === 'APROBADO' || vigente.okInternoDe) return { informeId: vigente.id };
      await tx.informeCampo.update({
        where: { id: vigente.id },
        data: {
          okInternoDe: datos.analista,
          okInternoEn: datos.momento,
          okInternoPorId: autor.id,
        },
      });
      await this.anotar(tx, {
        servicioId: datos.servicioId,
        informeId: vigente.id,
        accion: 'VALIDAR_INTERNAMENTE',
        comentario:
          `App de campo: validado internamente. Por falta de señal, ${autor.nombre} se comunicó ` +
          `con ${datos.analista}, que le dio el OK del informe. Falta que el analista lo confirme`,
        cambio: { okInternoDe: datos.analista, okInternoEn: datos.momento.toISOString() },
        usuarioId: autor.id,
      });
      return { informeId: vigente.id };
    });
  }

  /** Lanza 409 si el último día del servicio se quiere cerrar desde la app sin el OK. */
  async exigirOk(servicioId: number, diaId: number): Promise<void> {
    if (!(await this.esElUltimo(this.prisma, servicioId, diaId))) return;
    const vigente = await this.vigente(this.prisma, diaId);
    if (!vigente) {
      throw new ConflictException('Primero envía el informe y espera el OK del analista');
    }
    if (vigente.estado === 'DEVUELTO') throw new ConflictException(devuelto(vigente.nota));
    if (vigente.estado === 'ENVIADO' && !vigente.okInternoDe) {
      throw new ConflictException('El informe todavía no tiene el OK del analista');
    }
  }

  // ───────────── Lo que decide la oficina ─────────────

  /** El informe con sus fotos y todos sus envíos, para revisarlo desde el servicio. Sin montos. */
  async delServicio(servicioId: number, usuario: UsuarioSesion) {
    const servicio = await this.prisma.servicio.findUnique({
      where: { id: servicioId },
      select: {
        baseId: true,
        tanqueId: true,
        actividad: { select: { plantillaInforme: { select: seleccionPlantilla } } },
        expedienteActa: { select: seleccionRecibido },
        instalacion: {
          select: {
            tanques: {
              where: { activo: true },
              orderBy: { serie: 'asc' },
              select: { id: true, serie: true },
            },
          },
        },
        informesCampo: { orderBy: { id: 'desc' }, select: seleccionInforme },
      },
    });
    if (!servicio) throw new NotFoundException('No se encontró el servicio');
    exigirBase(usuario, servicio.baseId);
    const porResolver = await this.prisma.informeCampo.count({
      where: { AND: [INFORME_POR_RESOLVER, { id: servicio.informesCampo[0]?.id ?? 0 }] },
    });
    const series = new Map(servicio.instalacion.tanques.map((t) => [t.id, t.serie]));
    const varios = new Set(casillerosConRecibido(servicio).map((c) => c.tanqueId)).size > 1;
    return {
      envios: servicio.informesCampo,
      puedeResolver: porResolver > 0 && ROLES_OK_INFORME.includes(usuario.rol),
      puntos: [
        ...casillerosConRecibido(servicio).map((c) => ({
          clave: c.clave,
          descripcion:
            varios && c.tanqueId ? `${c.descripcion} · ${series.get(c.tanqueId)}` : c.descripcion,
          agregado: false,
          verificado: c.modo === 'VIDEO' ? c.verificado : null,
          falta: faltaEnCasillero(c),
          fotos: c.tomas,
        })),
        ...trabajosAgregados(servicio).map((t) => ({
          clave: t.operacionId,
          descripcion: t.descripcion,
          agregado: true,
          verificado: null,
          falta: null,
          fotos: t.tomas,
        })),
      ],
    };
  }

  /** Una foto del informe. No exige el módulo «Acta de liquidación»: basta con ver el servicio. */
  async abrirFoto(servicioId: number, adjuntoId: number, usuario: UsuarioSesion) {
    const foto = await this.prisma.expedienteAdjunto.findFirst({
      where: { id: adjuntoId, clase: 'FOTO', expediente: { servicioId } },
      select: { id: true },
    });
    if (!foto) throw new NotFoundException('No se encontró la foto');
    return this.expediente.abrirAdjunto(adjuntoId, usuario);
  }

  aprobar(id: number, autor: UsuarioSesion) {
    return this.resolver(id, 'APROBADO', null, autor);
  }

  /** Lo devuelve con lo que falta corregir: la cuadrilla lo ve en la app. */
  devolver(id: number, nota: string, autor: UsuarioSesion) {
    return this.resolver(id, 'DEVUELTO', nota, autor);
  }

  private async resolver(
    id: number,
    estado: 'APROBADO' | 'DEVUELTO',
    nota: string | null,
    autor: UsuarioSesion,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const informe = await tx.informeCampo.findUnique({
        where: { id },
        select: {
          ...seleccionInforme,
          servicioId: true,
          servicio: { select: { baseId: true, anuladoEn: true } },
        },
      });
      if (!informe) throw new NotFoundException('No se encontró el informe de campo');
      exigirBase(autor, informe.servicio.baseId);
      if (informe.servicio.anuladoEn) throw new BadRequestException('El servicio está anulado');
      const resueltoEn = new Date();
      const { count } = await tx.informeCampo.updateMany({
        where: { id, estado: 'ENVIADO' },
        data: { estado, nota, resueltoPorId: autor.id, resueltoEn },
      });
      if (count === 0) {
        throw new ConflictException(
          `${informe.resueltoPor?.nombre ?? 'Otra persona'} ya ${
            informe.estado === 'DEVUELTO' ? 'devolvió' : 'aprobó'
          } este informe`,
        );
      }
      const confirma = informe.okInternoDe
        ? ` (confirma el OK dado sin señal, registrado a nombre de ${informe.okInternoDe})`
        : '';
      await this.anotar(tx, {
        servicioId: informe.servicioId,
        informeId: id,
        accion: estado === 'APROBADO' ? 'APROBAR_INFORME' : 'DEVOLVER_INFORME',
        comentario:
          estado === 'APROBADO'
            ? `${autor.nombre} dio el OK al informe de campo${confirma}`
            : `${autor.nombre} devolvió el informe de campo: ${nota}`,
        cambio: { estado, resueltoEn: resueltoEn.toISOString() },
        motivo: nota,
        usuarioId: autor.id,
      });
      return tx.informeCampo.findUniqueOrThrow({ where: { id }, select: seleccionInforme });
    });
  }

  // ───────────── Apoyo ─────────────

  /** Último envío del día: los devueltos se conservan debajo. */
  private vigente(db: PrismaService | Tx, diaId: number) {
    return db.informeCampo.findFirst({
      where: { servicioDiaId: diaId },
      orderBy: { id: 'desc' },
      select: { id: true, estado: true, okInternoDe: true, nota: true },
    });
  }

  /** Al servicio no le queda otro día por trabajar. */
  private async esElUltimo(db: PrismaService | Tx, servicioId: number, diaId: number) {
    const otros = await db.servicioDia.count({
      where: { servicioId, id: { not: diaId }, estado: { in: DIAS_PENDIENTES } },
    });
    return otros === 0;
  }

  /** Cada paso queda en el historial del servicio y en la bitácora. */
  private async anotar(
    tx: Tx,
    paso: {
      servicioId: number;
      informeId: number;
      accion: string;
      comentario: string;
      cambio: Prisma.InputJsonObject;
      motivo?: string | null;
      usuarioId: number;
    },
  ) {
    const { servicioId, usuarioId } = paso;
    const despues = { informeId: paso.informeId, ...paso.cambio };
    await tx.historialServicio.create({
      data: { servicioId, tipo: 'CAMPO', comentario: paso.comentario, despues, usuarioId },
    });
    await this.bitacora.registrar(
      {
        entidad: 'Servicio',
        entidadId: servicioId,
        accion: paso.accion,
        despues: { ...despues, detalle: paso.comentario },
        motivo: paso.motivo ?? null,
        usuarioId,
      },
      tx,
    );
  }
}
