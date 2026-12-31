import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { ArchivoRecibido } from '../archivos/almacenamiento.js';
import { ArchivosService } from '../archivos/archivos.service.js';
import { BitacoraService } from '../bitacora/bitacora.service.js';
import { ROLES_OPERACION, exigirBase, filtroBase, UsuarioSesion } from '../comun/sesion.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService, Tx } from '../prisma/prisma.service.js';

/** Partida cotizada con la marca del líder (`null` si aún no la marcó). Sin montos. */
export interface TrabajoCotizado {
  lineaId: number;
  descripcion: string;
  cantidad: string;
  unidad: string | null;
  realizado: boolean | null;
  marcadoEn: Date | null;
  marcadoPor: string | null;
}

/** Adicional informado desde campo, como lo ve la cuadrilla en la app. */
export interface AdicionalDeCampo {
  operacionId: string;
  /** Quién lo informó. */
  por: string;
  descripcion: string;
  cantidad: string;
  conFoto: boolean;
  estado: 'PENDIENTE' | 'AUTORIZADO' | 'RECHAZADO';
  /** Motivo de la oficina si no procedió. */
  respuesta: string | null;
}

/** Incidente reportado desde campo, como lo ve la cuadrilla en la app. */
export interface IncidenteDeCampo {
  operacionId: string;
  por: string;
  descripcion: string;
  ocurridoEn: Date;
}

export type TipoReporte = 'ADICIONAL' | 'INCIDENTE' | 'NO_EJECUTADO' | 'REPROGRAMAR';

/** Horas para enviar a Solgas el informe escrito de un incidente (Contrato 351, docs/03 §7). */
export const HORAS_INFORME_INCIDENTE = 12;

/** El día quedó sin ejecutar: el reporte espera mientras el día siga programado. */
const SIN_EJECUTAR = ['NO_EJECUTADO', 'REPROGRAMAR'];

const FRASE_REPORTE: Record<TipoReporte, string> = {
  ADICIONAL: 'se informó un adicional',
  INCIDENTE: 'se reportó un incidente',
  NO_EJECUTADO: 'el líder informó que el día no se ejecutó',
  REPROGRAMAR: 'el líder pidió reprogramar el día',
};

const persona = { select: { id: true, nombre: true } } as const;

const seleccionReporte = {
  id: true,
  servicioId: true,
  tipo: true,
  descripcion: true,
  cantidad: true,
  estado: true,
  respuesta: true,
  ocurridoEn: true,
  creadoEn: true,
  atendidoEn: true,
  dia: { select: { id: true, numero: true, fecha: true, estado: true } },
  archivo: {
    select: { id: true, nombreOriginal: true, mime: true, tamanoBytes: true, anuladoEn: true },
  },
  adicional: {
    select: {
      id: true,
      estado: true,
      comentario: true,
      anuladoEn: true,
      motivoAnulacion: true,
    },
  },
  creadoPor: persona,
  atendidoPor: persona,
} as const satisfies Prisma.ReporteCampoSelect;

type ReporteLeido = Prisma.ReporteCampoGetPayload<{ select: typeof seleccionReporte }>;

function presentar<T extends ReporteLeido>(reporte: T) {
  // Si la oficina ya movió o anuló el día (o el líder lo volvió a iniciar), no queda qué resolver.
  const resuelto =
    reporte.estado === 'PENDIENTE' &&
    SIN_EJECUTAR.includes(reporte.tipo) &&
    reporte.dia.estado !== 'PROGRAMADO';
  return {
    ...reporte,
    estado: resuelto ? 'ATENDIDO' : reporte.estado,
    // La foto anulada ya no sirve de sustento.
    archivo: reporte.archivo?.anuladoEn ? null : reporte.archivo,
    limiteInforme:
      reporte.tipo === 'INCIDENTE'
        ? new Date(reporte.ocurridoEn.getTime() + HORAS_INFORME_INCIDENTE * 3_600_000)
        : null,
  };
}

/** Un adicional sigue pendiente hasta que la oficina lo autoriza, lo rechaza o lo descarta. */
function estadoAdicional(
  reporte: Pick<ReporteLeido, 'estado' | 'respuesta' | 'adicional'>,
): Pick<AdicionalDeCampo, 'estado' | 'respuesta'> {
  const { adicional } = reporte;
  if (reporte.estado === 'DESCARTADO') return { estado: 'RECHAZADO', respuesta: reporte.respuesta };
  if (!adicional) return { estado: 'PENDIENTE', respuesta: null };
  if (adicional.anuladoEn) return { estado: 'RECHAZADO', respuesta: adicional.motivoAnulacion };
  if (adicional.estado === 'RECHAZADO') {
    return { estado: 'RECHAZADO', respuesta: adicional.comentario };
  }
  return { estado: adicional.estado, respuesta: null };
}

/**
 * Lo que la cuadrilla informa desde la app (REQ-104, REQ-105): qué partidas cotizadas se hicieron, qué
 * adicionales e incidentes hubo y qué días no se pudieron ejecutar. La oficina decide con las reglas de la web.
 */
@Injectable()
export class ReportesCampoService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly bitacora: BitacoraService,
    private readonly archivos: ArchivosService,
  ) {}

  // ───────────── Lectura ─────────────

  /** Partidas del contrato (B.2) de la prevalorización cerrada de cada servicio. */
  async trabajosDe(servicioIds: number[]): Promise<Map<number, TrabajoCotizado[]>> {
    const lineas = await this.prisma.lineaValorizacion.findMany({
      where: {
        seccion: 'ACTIVIDAD_SECUNDARIA',
        version: { servicioId: { in: servicioIds }, estado: 'PRELIMINAR' },
      },
      orderBy: [{ orden: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        descripcion: true,
        cantidad: true,
        unidad: true,
        version: { select: { servicioId: true } },
        trabajoCampo: {
          select: { realizado: true, marcadoEn: true, marcadoPor: { select: { nombre: true } } },
        },
      },
    });
    const porServicio = new Map<number, TrabajoCotizado[]>();
    for (const { version, trabajoCampo, ...linea } of lineas) {
      const lista = porServicio.get(version.servicioId) ?? [];
      lista.push({
        lineaId: linea.id,
        descripcion: linea.descripcion,
        cantidad: linea.cantidad.toString(),
        unidad: linea.unidad,
        realizado: trabajoCampo?.realizado ?? null,
        marcadoEn: trabajoCampo?.marcadoEn ?? null,
        marcadoPor: trabajoCampo?.marcadoPor.nombre ?? null,
      });
      porServicio.set(version.servicioId, lista);
    }
    return porServicio;
  }

  /**
   * Adicionales (con lo que decidió la oficina) e incidentes de cada servicio, los haya informado
   * quien los haya informado: así dos compañeros no informan lo mismo (REQ-148).
   */
  async informadosEn(
    servicioIds: number[],
  ): Promise<Map<number, { adicionales: AdicionalDeCampo[]; incidentes: IncidenteDeCampo[] }>> {
    const reportes = await this.prisma.reporteCampo.findMany({
      where: {
        servicioId: { in: servicioIds },
        tipo: { in: ['ADICIONAL', 'INCIDENTE'] },
      },
      orderBy: { id: 'asc' },
      select: { ...seleccionReporte, operacionCampoId: true },
    });
    const porServicio = new Map<
      number,
      { adicionales: AdicionalDeCampo[]; incidentes: IncidenteDeCampo[] }
    >();
    for (const reporte of reportes) {
      const suyos = porServicio.get(reporte.servicioId) ?? { adicionales: [], incidentes: [] };
      const comun = {
        operacionId: reporte.operacionCampoId,
        por: reporte.creadoPor.nombre,
        descripcion: reporte.descripcion,
      };
      if (reporte.tipo === 'INCIDENTE') {
        suyos.incidentes.push({ ...comun, ocurridoEn: reporte.ocurridoEn });
      } else {
        suyos.adicionales.push({
          ...comun,
          cantidad: (reporte.cantidad ?? new Prisma.Decimal(1)).toString(),
          conFoto: reporte.archivo !== null,
          ...estadoAdicional(reporte),
        });
      }
      porServicio.set(reporte.servicioId, suyos);
    }
    return porServicio;
  }

  async delServicio(servicioId: number, usuario: UsuarioSesion) {
    const servicio = await this.prisma.servicio.findUnique({
      where: { id: servicioId },
      select: { baseId: true },
    });
    if (!servicio) throw new NotFoundException('No se encontró el servicio');
    exigirBase(usuario, servicio.baseId);
    const [trabajos, reportes] = await Promise.all([
      this.trabajosDe([servicioId]),
      this.prisma.reporteCampo.findMany({
        where: { servicioId },
        orderBy: [{ ocurridoEn: 'desc' }, { id: 'desc' }],
        select: seleccionReporte,
      }),
    ]);
    return {
      trabajos: trabajos.get(servicioId) ?? [],
      reportes: reportes.map(presentar),
    };
  }

  /** Lo que espera a la oficina: primero los incidentes (tienen plazo) y luego lo más antiguo. */
  async pendientes(usuario: UsuarioSesion) {
    const reportes = await this.prisma.reporteCampo.findMany({
      where: {
        estado: 'PENDIENTE',
        servicio: { AND: [filtroBase(usuario), { anuladoEn: null }] },
        OR: [{ tipo: { notIn: SIN_EJECUTAR } }, { dia: { estado: 'PROGRAMADO' } }],
      },
      orderBy: [{ ocurridoEn: 'asc' }, { id: 'asc' }],
      select: {
        ...seleccionReporte,
        servicio: {
          select: { id: true, codigoActa: true, instalacion: { select: { razonSocial: true } } },
        },
      },
    });
    return reportes
      .map(presentar)
      .sort((a, b) => Number(b.tipo === 'INCIDENTE') - Number(a.tipo === 'INCIDENTE'));
  }

  // ───────────── Lo que envía la app ─────────────

  async marcarTrabajo(
    datos: {
      servicioId: number;
      diaId: number;
      lineaId: number;
      realizado: boolean;
      momento: Date;
    },
    usuario: UsuarioSesion,
  ): Promise<Prisma.InputJsonObject> {
    const linea = await this.prisma.lineaValorizacion.findFirst({
      where: {
        id: datos.lineaId,
        seccion: 'ACTIVIDAD_SECUNDARIA',
        version: { servicioId: datos.servicioId, estado: 'PRELIMINAR' },
      },
      select: { id: true },
    });
    if (!linea) throw new ConflictException('Esa partida ya no está en lo cotizado del servicio');
    const marca = {
      servicioDiaId: datos.diaId,
      realizado: datos.realizado,
      marcadoPorId: usuario.id,
      marcadoEn: datos.momento,
    };
    await this.prisma.trabajoCampo.upsert({
      where: { lineaId: linea.id },
      update: marca,
      create: { ...marca, lineaId: linea.id, servicioId: datos.servicioId },
    });
    return { lineaId: linea.id, realizado: datos.realizado };
  }

  /** Registra el reporte una sola vez y lo anota en el historial del servicio. */
  async crear(
    datos: {
      tipo: TipoReporte;
      operacionId: string;
      servicioId: number;
      diaId: number;
      descripcion: string;
      cantidad?: Prisma.Decimal | null;
      momento: Date;
    },
    usuario: UsuarioSesion,
    /** Lo que el reporte cambia en el servicio, en la misma transacción. */
    aplicar?: (tx: Tx) => Promise<{ inicioReal: Date | null }>,
  ): Promise<Prisma.InputJsonObject> {
    const existente = await this.prisma.reporteCampo.findUnique({
      where: { operacionCampoId: datos.operacionId },
      select: { id: true },
    });
    if (existente) return { reporteId: existente.id };
    return this.prisma.$transaction(async (tx) => {
      const servicio = await tx.servicio.findUniqueOrThrow({
        where: { id: datos.servicioId },
        select: { anuladoEn: true, estado: true },
      });
      if (servicio.anuladoEn) throw new ConflictException('El servicio está anulado');
      if (servicio.estado === 'CANCELADO') throw new ConflictException('El servicio fue cancelado');
      const cambio = await aplicar?.(tx);
      const detalle = cambio?.inicioReal ? { inicioReal: cambio.inicioReal.toISOString() } : {};
      const creado = await tx.reporteCampo.create({
        data: {
          operacionCampoId: datos.operacionId,
          servicioId: datos.servicioId,
          servicioDiaId: datos.diaId,
          tipo: datos.tipo,
          descripcion: datos.descripcion,
          cantidad: datos.cantidad ?? null,
          creadoPorId: usuario.id,
          ocurridoEn: datos.momento,
        },
        select: { id: true },
      });
      await tx.historialServicio.create({
        data: {
          servicioId: datos.servicioId,
          tipo: 'CAMPO',
          comentario: `App de campo: ${FRASE_REPORTE[datos.tipo]}. ${datos.descripcion}`,
          despues: { reporteId: creado.id, tipo: datos.tipo, ...detalle },
          usuarioId: usuario.id,
        },
      });
      return { reporteId: creado.id };
    });
  }

  /** Foto de un reporte ya recibido (las fotos suben al final). Queda en los archivos del servicio. */
  async adjuntarFoto(
    datos: { referencia: unknown; servicioId: number; diaId: number },
    archivo: ArchivoRecibido | undefined,
    autor: UsuarioSesion,
  ): Promise<Prisma.InputJsonObject> {
    const reporte =
      typeof datos.referencia === 'string'
        ? await this.prisma.reporteCampo.findUnique({
            where: { operacionCampoId: datos.referencia },
            select: { id: true, servicioDiaId: true, archivoId: true },
          })
        : null;
    if (!reporte || reporte.servicioDiaId !== datos.diaId) {
      throw new ConflictException('El registro de esta foto no llegó al sistema');
    }
    // Reenvío tras un corte: ya tiene su foto.
    if (reporte.archivoId) return { reporteId: reporte.id, archivoId: reporte.archivoId };
    const subido = await this.archivos.subir(datos.servicioId, archivo, undefined, autor);
    await this.prisma.reporteCampo.update({
      where: { id: reporte.id },
      data: { archivoId: subido.id },
    });
    return { reporteId: reporte.id, archivoId: subido.id };
  }

  // ───────────── Lo que decide la oficina ─────────────

  /** El líder volvió a iniciar el día: lo que informó antes ya no espera a la oficina. */
  async cerrarPorReinicio(diaId: number, usuario: UsuarioSesion) {
    await this.prisma.reporteCampo.updateMany({
      where: { servicioDiaId: diaId, estado: 'PENDIENTE', tipo: { in: SIN_EJECUTAR } },
      data: {
        estado: 'ATENDIDO',
        respuesta: 'El líder volvió a iniciar el día',
        atendidoPorId: usuario.id,
        atendidoEn: new Date(),
      },
    });
  }

  /** Incidentes y días sin ejecutar: la oficina anota qué hizo. */
  atender(id: number, nota: string, autor: UsuarioSesion) {
    return this.resolver(id, 'ATENDIDO', nota, autor);
  }

  /** Adicional que no procede, con el motivo que verá el líder. */
  descartar(id: number, motivo: string, autor: UsuarioSesion) {
    return this.resolver(id, 'DESCARTADO', motivo, autor);
  }

  private async resolver(
    id: number,
    estado: 'ATENDIDO' | 'DESCARTADO',
    respuesta: string,
    autor: UsuarioSesion,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const reporte = await tx.reporteCampo.findUnique({
        where: { id },
        select: { tipo: true, servicio: { select: { baseId: true } } },
      });
      if (!reporte) throw new NotFoundException('No se encontró el reporte de campo');
      exigirBase(autor, reporte.servicio.baseId);
      if ((reporte.tipo === 'ADICIONAL') !== (estado === 'DESCARTADO')) {
        throw new ConflictException(
          reporte.tipo === 'ADICIONAL'
            ? 'Registra el adicional o descártalo con su motivo'
            : 'Este reporte no se descarta: anota qué se hizo',
        );
      }
      if (reporte.tipo !== 'INCIDENTE' && !ROLES_OPERACION.includes(autor.rol)) {
        throw new ForbiddenException('Solo la oficina de operaciones atiende este reporte');
      }
      const { count } = await tx.reporteCampo.updateMany({
        where: { id, estado: 'PENDIENTE' },
        data: {
          estado,
          respuesta,
          atendidoPorId: autor.id,
          atendidoEn: new Date(),
        },
      });
      if (count === 0) throw new ConflictException('El reporte de campo ya fue atendido');
      await this.bitacora.registrar(
        {
          entidad: 'ReporteCampo',
          entidadId: id,
          accion: estado === 'DESCARTADO' ? 'DESCARTAR' : 'ATENDER',
          antes: { estado: 'PENDIENTE' },
          despues: { estado },
          motivo: respuesta,
          usuarioId: autor.id,
        },
        tx,
      );
      return presentar(
        await tx.reporteCampo.findUniqueOrThrow({ where: { id }, select: seleccionReporte }),
      );
    });
  }
}
