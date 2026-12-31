import type { Prisma } from '../generated/prisma/client.js';
import { DIAS_VIGENTES } from '../programacion/resumen.js';

/**
 * Informe de campo que espera respuesta (REQ-151). Si el día se movió de fecha o el servicio se
 * canceló, ya no hay qué aprobar.
 */
export const INFORME_POR_RESOLVER = {
  estado: 'ENVIADO',
  dia: { estado: { in: DIAS_VIGENTES } },
  servicio: { anuladoEn: null, estado: { not: 'CANCELADO' } },
} as const satisfies Prisma.InformeCampoWhereInput;
