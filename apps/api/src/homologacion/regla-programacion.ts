import { ConflictException } from '@nestjs/common';
import { bloqueaProgramacionPorHomologacion, MENSAJE_HOMOLOGACION_PENDIENTE } from '@citec/shared';
import { Tx } from '../prisma/prisma.service.js';

/**
 * Regla de programación (REQ-056): un servicio que requiere homologación no se programa,
 * reprograma ni reasigna a cuadrilla o día hasta que la homologación esté concluida.
 * Igual que la regla R1, se valida en el servidor.
 */
export async function exigirHomologacionConcluida(tx: Tx, servicioId: number): Promise<void> {
  const servicio = await tx.servicio.findUnique({
    where: { id: servicioId },
    select: { requiereHomologacion: true, estadoHomologacion: true },
  });
  if (servicio && bloqueaProgramacionPorHomologacion(servicio)) {
    throw new ConflictException(MENSAJE_HOMOLOGACION_PENDIENTE);
  }
}
