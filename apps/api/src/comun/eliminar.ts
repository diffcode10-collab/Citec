import { ConflictException } from '@nestjs/common';
import { z } from 'zod';
import { Prisma } from '../generated/prisma/client.js';

/**
 * Eliminación de registros que nunca se usaron (REQ-094). La regla del sistema sigue siendo que
 * nada con historia se borra: eso se inactiva o se anula. Solo lo que no dejó rastro en servicios,
 * valorizaciones, stock ni configuración se puede eliminar, con motivo y bitácora.
 */
export const eliminar = z.object({
  motivo: z
    .string('Indica el motivo')
    .trim()
    .min(3, 'Indica el motivo (al menos 3 caracteres)')
    .max(300, 'Máximo 300 caracteres'),
});
export type Eliminar = z.infer<typeof eliminar>;

/** «2 servicios y 1 valorización»: lo que impide eliminar, para el mensaje. */
export function textoUsos(usos: [cantidad: number, singular: string, plural: string][]): string {
  const partes = usos
    .filter(([cantidad]) => cantidad > 0)
    .map(([cantidad, singular, plural]) => `${cantidad} ${cantidad === 1 ? singular : plural}`);
  if (partes.length <= 1) return partes[0] ?? '';
  return `${partes.slice(0, -1).join(', ')} y ${partes.at(-1)}`;
}

/** 409 con el motivo por el que no se puede eliminar y qué hacer en su lugar. */
export function noSePuedeEliminar(que: string, usos: string, alternativa: string): never {
  throw new ConflictException(`No se puede eliminar ${que}: tiene ${usos}. ${alternativa}`);
}

/**
 * Red de seguridad: si la base rechaza el borrado por una referencia que la regla no contó, se
 * responde 409 en vez de un error interno.
 */
export function traducirErrorDeReferencia(error: unknown, que: string, alternativa: string): never {
  if (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    (error.code === 'P2003' || error.code === 'P2014')
  ) {
    throw new ConflictException(
      `No se puede eliminar ${que}: otros registros lo usan. ${alternativa}`,
    );
  }
  throw error;
}
