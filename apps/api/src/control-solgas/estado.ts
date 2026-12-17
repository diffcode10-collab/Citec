import type { EstadoLiquidacion } from '@citec/shared';
import { Prisma } from '../generated/prisma/client.js';

/**
 * Filtro de Prisma por estado de liquidación (REQ-068): la misma regla que `estadoLiquidacion`
 * de `@citec/shared`. Cada servicio cae en la etapa más avanzada que alcanzó. Los datos de Solgas
 * se guardan sin textos vacíos (el vacío se guarda como `null`).
 */
export function whereEstadoLiquidacion(estado: EstadoLiquidacion): Prisma.ServicioWhereInput {
  switch (estado) {
    case 'CON_HES':
      return { controlSolgas: { is: { hes: { not: null } } } };
    case 'CON_ORDEN_COMPRA':
      return { controlSolgas: { is: { ordenCompra: { not: null }, hes: null } } };
    case 'ENVIADO':
      return {
        controlSolgas: { is: { fechaEnvio: { not: null }, ordenCompra: null, hes: null } },
      };
    case 'POR_ENVIAR':
      return {
        montoFinal: { not: null },
        estado: { not: 'CANCELADO' },
        OR: [
          { controlSolgas: { is: null } },
          { controlSolgas: { is: { fechaEnvio: null, ordenCompra: null, hes: null } } },
        ],
      };
  }
}
