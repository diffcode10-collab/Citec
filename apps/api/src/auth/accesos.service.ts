import { Injectable, NotFoundException } from '@nestjs/common';
import { BitacoraService } from '../bitacora/bitacora.service.js';
import type { ResultadoAcceso } from '../generated/prisma/enums.js';
import { PrismaService } from '../prisma/prisma.service.js';

/** Desde dónde llega una petición de acceso. */
export interface Origen {
  ip?: string;
  agente?: string;
}

const MAX_REGISTROS = 50;

/** Historial de ingresos y sesiones abiertas (REQ-128). */
@Injectable()
export class AccesosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly bitacora: BitacoraService,
  ) {}

  async registrar(usuarioId: number, resultado: ResultadoAcceso, origen: Origen) {
    await this.prisma.registroAcceso.create({
      data: {
        usuarioId,
        resultado,
        ip: origen.ip?.slice(0, 45),
        agente: origen.agente?.slice(0, 300),
      },
    });
  }

  async sesiones(usuarioId: number, sesionActual?: string) {
    const filas = await this.prisma.sesion.findMany({
      where: { usuarioId, revocadaEn: null, expiraEn: { gt: new Date() } },
      select: { id: true, ip: true, agente: true, creadaEn: true, ultimoUsoEn: true },
      orderBy: { ultimoUsoEn: 'desc' },
    });
    return filas.map((fila) => ({ ...fila, actual: fila.id === sesionActual }));
  }

  /** Sesiones abiertas y últimos ingresos de un usuario, para quien administra. */
  async deUsuario(usuarioId: number, sesionActual?: string) {
    await this.prisma.usuario.findUniqueOrThrow({
      where: { id: usuarioId },
      select: { id: true },
    });
    const [sesiones, registros] = await Promise.all([
      this.sesiones(usuarioId, sesionActual),
      this.prisma.registroAcceso.findMany({
        where: { usuarioId },
        select: { id: true, resultado: true, ip: true, agente: true, fecha: true },
        orderBy: { id: 'desc' },
        take: MAX_REGISTROS,
      }),
    ]);
    return { sesiones, registros };
  }

  /** Cierra una sesión del propio usuario. */
  async cerrarUna(usuarioId: number, sesionId: string) {
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.sesion.updateMany({
        where: { id: sesionId, usuarioId, revocadaEn: null },
        data: { revocadaEn: new Date() },
      });
      if (count === 0) throw new NotFoundException('Esa sesión ya está cerrada');
      await this.bitacora.registrar(
        {
          entidad: 'Usuario',
          entidadId: usuarioId,
          accion: 'CERRAR_SESIONES',
          despues: { cerradas: 1 },
          usuarioId,
        },
        tx,
      );
    });
  }

  /** Cierra todas las sesiones del usuario, menos `conservar`. Devuelve cuántas cerró. */
  async cerrarTodas(usuarioId: number, autorId: number, conservar?: string) {
    return this.prisma.$transaction(async (tx) => {
      const { count } = await tx.sesion.updateMany({
        where: {
          usuarioId,
          revocadaEn: null,
          expiraEn: { gt: new Date() },
          ...(conservar && { id: { not: conservar } }),
        },
        data: { revocadaEn: new Date() },
      });
      if (count > 0) {
        await this.bitacora.registrar(
          {
            entidad: 'Usuario',
            entidadId: usuarioId,
            accion: 'CERRAR_SESIONES',
            despues: { cerradas: count },
            usuarioId: autorId,
          },
          tx,
        );
      }
      return { cerradas: count };
    });
  }
}
