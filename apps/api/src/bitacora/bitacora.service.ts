import { Injectable } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService, Tx } from '../prisma/prisma.service.js';

export interface EntradaBitacora {
  entidad: string;
  entidadId: string | number;
  /** CREAR, EDITAR, ANULAR, INACTIVAR, ACTIVAR, ESTADO, ACCESO… */
  accion: string;
  antes?: unknown;
  despues?: unknown;
  motivo?: string | null;
  usuarioId?: number | null;
}

/** Convierte a JSON plano (Decimal y fechas pasan a texto) para guardar el antes y el después. */
function aJson(valor: unknown): Prisma.InputJsonValue | undefined {
  if (valor === undefined || valor === null) return undefined;
  return JSON.parse(
    JSON.stringify(valor, (_clave, v) => (typeof v === 'bigint' ? v.toString() : v)),
  ) as Prisma.InputJsonValue;
}

@Injectable()
export class BitacoraService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Registra un cambio. Pasa `tx` para que quede en la misma transacción que el cambio.
   * Nunca guardes contraseñas ni tokens en `antes` o `despues`.
   */
  async registrar(entrada: EntradaBitacora, tx?: Tx): Promise<void> {
    await (tx ?? this.prisma).bitacora.create({
      data: {
        entidad: entrada.entidad,
        entidadId: String(entrada.entidadId),
        accion: entrada.accion,
        antes: aJson(entrada.antes),
        despues: aJson(entrada.despues),
        motivo: entrada.motivo ?? null,
        usuarioId: entrada.usuarioId ?? null,
      },
    });
  }

  /** Registra varios cambios en una sola escritura (por ejemplo, los de una importación). */
  async registrarVarios(entradas: EntradaBitacora[], tx?: Tx): Promise<void> {
    if (entradas.length === 0) return;
    await (tx ?? this.prisma).bitacora.createMany({
      data: entradas.map((entrada) => ({
        entidad: entrada.entidad,
        entidadId: String(entrada.entidadId),
        accion: entrada.accion,
        antes: aJson(entrada.antes),
        despues: aJson(entrada.despues),
        motivo: entrada.motivo ?? null,
        usuarioId: entrada.usuarioId ?? null,
      })),
    });
  }

  async listar(filtro: {
    entidad?: string;
    entidadId?: string;
    usuarioId?: number;
    desde?: Date;
    hasta?: Date;
    pagina: number;
    porPagina: number;
  }) {
    const where: Prisma.BitacoraWhereInput = {
      entidad: filtro.entidad,
      entidadId: filtro.entidadId,
      usuarioId: filtro.usuarioId,
      fecha: filtro.desde || filtro.hasta ? { gte: filtro.desde, lte: filtro.hasta } : undefined,
    };
    const [total, filas] = await Promise.all([
      this.prisma.bitacora.count({ where }),
      this.prisma.bitacora.findMany({
        where,
        orderBy: { id: 'desc' },
        skip: (filtro.pagina - 1) * filtro.porPagina,
        take: filtro.porPagina,
        include: { usuario: { select: { id: true, usuario: true, nombre: true } } },
      }),
    ]);
    return {
      total,
      pagina: filtro.pagina,
      porPagina: filtro.porPagina,
      datos: filas.map((fila) => ({ ...fila, id: fila.id.toString() })),
    };
  }
}
