import { ESTADOS_DIA_PENDIENTES, ESTADOS_DIA_VIGENTES } from '@citec/shared';
import { Prisma } from '../generated/prisma/client.js';
import { EstadoDia } from '../generated/prisma/enums.js';
import { Tx } from '../prisma/prisma.service.js';

/** Días del plan vigente (los reprogramados y anulados quedan como historial). REQ-057. */
export const DIAS_VIGENTES = ESTADOS_DIA_VIGENTES as EstadoDia[];
/** Días que faltan trabajar: mientras haya alguno, el servicio no se culmina. */
export const DIAS_PENDIENTES = ESTADOS_DIA_PENDIENTES as EstadoDia[];

/**
 * Mantiene el resumen del servicio a partir de sus días vigentes (una sola función para todo):
 * - renumera los días vigentes por fecha (1, 2, 3…);
 * - `fechaProgramada` y `horaProgramada`: el primer día por trabajar (o el primero del plan si
 *   ya se trabajaron todos); `fechaFinProgramada`: el último día;
 * - `duracionHoras`: total de horas estimadas; `diasRequeridos`: cantidad de días del plan.
 *
 * Así la bolsa, las alertas, los reportes, el tablero y la ficha siguen leyendo el servicio.
 */
export async function sincronizarResumen(tx: Tx, servicioId: number) {
  const dias = await tx.servicioDia.findMany({
    where: { servicioId, estado: { in: DIAS_VIGENTES } },
    orderBy: [{ fecha: 'asc' }, { horaInicio: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      numero: true,
      fecha: true,
      horaInicio: true,
      horasEstimadas: true,
      estado: true,
    },
  });
  for (const [indice, dia] of dias.entries()) {
    if (dia.numero !== indice + 1) {
      await tx.servicioDia.update({ where: { id: dia.id }, data: { numero: indice + 1 } });
    }
  }
  const primero = dias.find((d) => DIAS_PENDIENTES.includes(d.estado)) ?? dias[0] ?? null;
  const conHoras = dias.filter((d) => d.horasEstimadas !== null);
  const total = conHoras.length
    ? conHoras.reduce((suma, d) => suma.add(d.horasEstimadas!), new Prisma.Decimal(0))
    : null;
  await tx.servicio.update({
    where: { id: servicioId },
    data: {
      fechaProgramada: primero?.fecha ?? null,
      horaProgramada: primero?.horaInicio ?? null,
      // Decimal(5,2): un plan de muchos días no debe romper el resumen.
      duracionHoras: total && total.lte(999.99) ? total : null,
      diasRequeridos: dias.length || null,
      fechaFinProgramada: dias.at(-1)?.fecha ?? null,
    },
  });
}

/**
 * Anula los días que aún no terminan (programados o en curso), con el motivo. Se usa al quitar o
 * reemplazar la programación y al cancelar o anular el servicio. Nada se borra.
 */
export async function anularDiasPendientes(tx: Tx, servicioId: number, motivo: string) {
  await tx.servicioDia.updateMany({
    where: { servicioId, estado: { in: DIAS_PENDIENTES } },
    data: { estado: 'ANULADO', anuladoEn: new Date(), motivoAnulacion: motivo },
  });
}
