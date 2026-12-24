import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { ArchivoRecibido } from '../archivos/almacenamiento.js';
import { ArchivosService } from '../archivos/archivos.service.js';
import { BitacoraService } from '../bitacora/bitacora.service.js';
import { exigirBase, UsuarioSesion } from '../comun/sesion.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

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

/** Adicional informado por el líder, como lo ve en la app. */
export interface AdicionalDeCampo {
  operacionId: string;
  descripcion: string;
  cantidad: string;
  conFoto: boolean;
  estado: 'PENDIENTE' | 'AUTORIZADO' | 'RECHAZADO';
  /** Motivo de la oficina si no procedió. */
  respuesta: string | null;
}

export type TipoReporte = 'ADICIONAL';

const NOMBRE_REPORTE: Record<TipoReporte, string> = {
  ADICIONAL: 'adicional',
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
  dia: { select: { id: true, numero: true, fecha: true } },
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
 * Lo que el líder informa desde la app sin cambiar los datos de la oficina (REQ-104): qué partidas
 * cotizadas se hicieron y qué adicionales aparecieron. La oficina decide con las reglas de la web.
 */
@Injectable()
export class ReportesCampoService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly bitacora: BitacoraService,
    private readonly archivos: ArchivosService,
  ) {}

  // ───────────── Lectura ─────────────

  /** Partidas del contrato (B.3) de la prevalorización cerrada de cada servicio. */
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

  /** Los adicionales que este líder informó en cada servicio, con lo que decidió la oficina. */
  async adicionalesParaApp(
    servicioIds: number[],
    usuarioId: number,
  ): Promise<Map<number, AdicionalDeCampo[]>> {
    const reportes = await this.prisma.reporteCampo.findMany({
      where: { servicioId: { in: servicioIds }, creadoPorId: usuarioId, tipo: 'ADICIONAL' },
      orderBy: { id: 'asc' },
      select: { ...seleccionReporte, operacionCampoId: true },
    });
    const porServicio = new Map<number, AdicionalDeCampo[]>();
    for (const reporte of reportes) {
      const lista = porServicio.get(reporte.servicioId) ?? [];
      lista.push({
        operacionId: reporte.operacionCampoId,
        descripcion: reporte.descripcion,
        cantidad: (reporte.cantidad ?? new Prisma.Decimal(1)).toString(),
        conFoto: reporte.archivo !== null,
        ...estadoAdicional(reporte),
      });
      porServicio.set(reporte.servicioId, lista);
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
      reportes: reportes.map((r) => ({
        ...r,
        // La foto anulada ya no sirve de sustento.
        archivo: r.archivo?.anuladoEn ? null : r.archivo,
      })),
    };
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
          comentario: `App de campo: el líder informó un ${NOMBRE_REPORTE[datos.tipo]}. ${datos.descripcion}`,
          despues: { reporteId: creado.id, tipo: datos.tipo },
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

  async descartar(id: number, motivo: string, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      const reporte = await tx.reporteCampo.findUnique({
        where: { id },
        select: { estado: true, servicio: { select: { baseId: true } } },
      });
      if (!reporte) throw new NotFoundException('No se encontró el reporte de campo');
      exigirBase(autor, reporte.servicio.baseId);
      const { count } = await tx.reporteCampo.updateMany({
        where: { id, estado: 'PENDIENTE' },
        data: {
          estado: 'DESCARTADO',
          respuesta: motivo,
          atendidoPorId: autor.id,
          atendidoEn: new Date(),
        },
      });
      if (count === 0) throw new ConflictException('El reporte de campo ya fue atendido');
      await this.bitacora.registrar(
        {
          entidad: 'ReporteCampo',
          entidadId: id,
          accion: 'DESCARTAR',
          antes: { estado: 'PENDIENTE' },
          despues: { estado: 'DESCARTADO' },
          motivo,
          usuarioId: autor.id,
        },
        tx,
      );
      return tx.reporteCampo.findUniqueOrThrow({ where: { id }, select: seleccionReporte });
    });
  }
}
