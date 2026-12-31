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
  type TomaRecibida,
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
import { INFORME_POR_RESOLVER } from './por-resolver.js';

/** Quiénes dan el OK al informe: el analista de la base y Coordinación (REQ-151). */
export const ROLES_OK_INFORME: Rol[] = [Rol.ANALISTA, Rol.COORDINACION];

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

/** De qué día es algo del informe, y si el analista ya le dio el OK a ese día. */
export interface OrigenDeCampo {
  diaId: number | null;
  aprobado: boolean;
}

const devuelto = (nota: string | null) =>
  `El analista devolvió el informe${nota ? `: ${nota}` : ''}. Corrígelo y envíalo de nuevo`;

/**
 * El OK del analista (REQ-151), por cada día trabajado (REQ-158). Al terminar el día, un técnico
 * envía el informe y el analista de la base o Coordinación lo aprueban o lo devuelven. Sin ese OK la
 * app no cierra el día. Sin señal, el técnico registra quién se lo dio por teléfono y el analista lo
 * confirma después. Cada envío queda guardado: uno devuelto no se reescribe, se envía otro.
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

  /**
   * De qué día es cada foto y cada trabajo agregado, por la operación que lo subió. Lo que subió la
   * oficina no tiene día.
   */
  async origenDe(servicioIds: number[]): Promise<Map<string, OrigenDeCampo>> {
    const [operaciones, informes] = await Promise.all([
      this.prisma.operacionCampo.findMany({
        where: {
          servicioId: { in: servicioIds },
          tipo: { in: ['FOTO', 'PUNTO'] },
          estado: 'APLICADA',
        },
        select: { id: true, diaId: true },
      }),
      this.prisma.informeCampo.findMany({
        where: { servicioId: { in: servicioIds } },
        orderBy: { id: 'asc' },
        select: { servicioDiaId: true, estado: true },
      }),
    ]);
    // El último envío de cada día es el que vale.
    const estados = new Map(informes.map((i) => [i.servicioDiaId, i.estado]));
    return new Map(
      operaciones.map(({ id, diaId }) => [
        id,
        { diaId, aprobado: diaId !== null && estados.get(diaId) === 'APROBADO' },
      ]),
    );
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
   * Envía el informe del día para el OK. Si un compañero ya lo envió, o ya está aprobado, no se
   * repite. Las fotos llegan antes: la app espera a que suban. Cada día lleva al menos una foto
   * suya; las que la plantilla obliga se completan en el último (las de «después» no existen antes).
   */
  async enviar(
    datos: { operacionId: string; servicioId: number; diaId: number; momento: Date },
    autor: UsuarioSesion,
  ): Promise<Prisma.InputJsonObject> {
    if (await this.esElUltimo(this.prisma, datos.servicioId, datos.diaId)) {
      const faltan = await evidenciasPendientes(this.prisma, datos.servicioId);
      if (faltan.length > 0) throw new ConflictException(textoSinFotos(faltan));
    }
    if (!(await this.tieneFotos(datos.servicioId, datos.diaId))) {
      throw new ConflictException('Agrega al menos una foto de este día antes de enviarlo');
    }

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
        comentario: `App de campo: ${autor.nombre} envió el informe${vigente ? ' corregido' : ''}${await this.delDia(tx, datos)} para el OK del analista`,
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
          `con ${datos.analista}, que le dio el OK del informe${await this.delDia(tx, datos)}. ` +
          'Falta que el analista lo confirme',
        cambio: { okInternoDe: datos.analista, okInternoEn: datos.momento.toISOString() },
        usuarioId: autor.id,
      });
      return { informeId: vigente.id };
    });
  }

  /** Lanza 409 si el día se quiere cerrar desde la app sin su OK (REQ-158). */
  async exigirOk(diaId: number): Promise<void> {
    const vigente = await this.vigente(this.prisma, diaId);
    if (!vigente) {
      throw new ConflictException('Primero envía el informe del día y espera el OK del analista');
    }
    if (vigente.estado === 'DEVUELTO') throw new ConflictException(devuelto(vigente.nota));
    if (vigente.estado === 'ENVIADO' && !vigente.okInternoDe) {
      throw new ConflictException('El informe del día todavía no tiene el OK del analista');
    }
  }

  /** Lo que el analista ya aprobó no se cambia desde la app, ni desde otro día del servicio. */
  async exigirSinOk(operacionId: string): Promise<void> {
    const original = await this.prisma.operacionCampo.findUnique({
      where: { id: operacionId },
      select: { diaId: true },
    });
    if (!original?.diaId) return;
    const vigente = await this.vigente(this.prisma, original.diaId);
    if (vigente?.estado === 'APROBADO') {
      throw new ConflictException('El analista ya dio el OK a ese día: lo aprobado no se cambia');
    }
  }

  // ───────────── Lo que decide la oficina ─────────────

  /**
   * El informe con sus fotos, y cada día con sus envíos, para revisarlo mientras el servicio avanza
   * (REQ-158). Sin montos. Un día que se reprogramó solo sale si ya tenía algo.
   */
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
      },
    });
    if (!servicio) throw new NotFoundException('No se encontró el servicio');
    exigirBase(usuario, servicio.baseId);

    const origen = await this.origenDe([servicioId]);
    const casilleros = casillerosConRecibido(servicio);
    const agregados = trabajosAgregados(servicio);
    const fotosDe = (tomas: TomaRecibida[]) =>
      tomas.map((t) => ({ ...t, diaId: origen.get(t.operacionId ?? '')?.diaId ?? null }));
    const conFotos = [...casilleros, ...agregados]
      .flatMap((punto) => fotosDe(punto.tomas))
      .flatMap((foto) => foto.diaId ?? []);
    const [dias, porResolver] = await Promise.all([
      this.prisma.servicioDia.findMany({
        where: {
          servicioId,
          OR: [
            { estado: { in: DIAS_VIGENTES } },
            { informesCampo: { some: {} } },
            { id: { in: conFotos } },
          ],
        },
        orderBy: [{ fecha: 'asc' }, { horaInicio: 'asc' }, { id: 'asc' }],
        select: {
          id: true,
          numero: true,
          fecha: true,
          estado: true,
          informesCampo: { orderBy: { id: 'desc' }, select: seleccionInforme },
        },
      }),
      this.prisma.informeCampo.findMany({
        where: { AND: [INFORME_POR_RESOLVER, { servicioId }] },
        select: { id: true },
      }),
    ]);
    const esperan = new Set(porResolver.map((i) => i.id));
    const series = new Map(servicio.instalacion.tanques.map((t) => [t.id, t.serie]));
    const varios = new Set(casilleros.map((c) => c.tanqueId)).size > 1;
    return {
      totalDias: dias.filter((d) => DIAS_VIGENTES.includes(d.estado)).length,
      dias: dias.map(({ informesCampo: envios, ...dia }) => ({
        ...dia,
        fecha: dia.fecha.toISOString().slice(0, 10),
        /** Falso: se movió de fecha o se anuló después de haber informado. */
        vigente: DIAS_VIGENTES.includes(dia.estado),
        /** El vigente primero. */
        envios,
        puedeResolver:
          envios[0] !== undefined &&
          esperan.has(envios[0].id) &&
          ROLES_OK_INFORME.includes(usuario.rol),
      })),
      puntos: [
        ...casilleros.map((c) => ({
          clave: c.clave,
          descripcion:
            varios && c.tanqueId ? `${c.descripcion} · ${series.get(c.tanqueId)}` : c.descripcion,
          agregado: false,
          verificado: c.modo === 'VIDEO' ? c.verificado : null,
          falta: faltaEnCasillero(c),
          fotos: fotosDe(c.tomas),
        })),
        ...agregados.map((t) => ({
          clave: t.operacionId,
          descripcion: t.descripcion,
          agregado: true,
          verificado: null,
          falta: null,
          fotos: fotosDe(t.tomas),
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
      const delDia = await this.delDia(tx, {
        servicioId: informe.servicioId,
        diaId: informe.servicioDiaId,
      });
      const confirma = informe.okInternoDe
        ? ` (confirma el OK dado sin señal, registrado a nombre de ${informe.okInternoDe})`
        : '';
      await this.anotar(tx, {
        servicioId: informe.servicioId,
        informeId: id,
        accion: estado === 'APROBADO' ? 'APROBAR_INFORME' : 'DEVOLVER_INFORME',
        comentario:
          estado === 'APROBADO'
            ? `${autor.nombre} dio el OK al informe de campo${delDia}${confirma}`
            : `${autor.nombre} devolvió el informe de campo${delDia}: ${nota}`,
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

  /** El día ya tiene una foto suya en el informe. Las que subió la oficina valen para cualquiera. */
  private async tieneFotos(servicioId: number, diaId: number): Promise<boolean> {
    const delDia = await this.prisma.operacionCampo.findMany({
      where: { servicioId, diaId, tipo: 'FOTO', estado: 'APLICADA' },
      select: { id: true },
    });
    const foto = await this.prisma.expedienteAdjunto.findFirst({
      where: {
        clase: 'FOTO',
        retiradoEn: null,
        grupo: { retiradoEn: null },
        expediente: { servicioId },
        OR: [{ operacionCampoId: null }, { operacionCampoId: { in: delDia.map((o) => o.id) } }],
      },
      select: { id: true },
    });
    return foto !== null;
  }

  /** « del día 1 de 2» para el historial; vacío si el servicio es de un solo día. */
  private async delDia(tx: Tx, de: { servicioId: number; diaId: number }): Promise<string> {
    const [dia, total] = await Promise.all([
      tx.servicioDia.findUniqueOrThrow({ where: { id: de.diaId }, select: { numero: true } }),
      tx.servicioDia.count({
        where: { servicioId: de.servicioId, estado: { in: DIAS_VIGENTES } },
      }),
    ]);
    return total > 1 ? ` del día ${dia.numero} de ${total}` : '';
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
