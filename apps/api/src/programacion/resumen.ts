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
 * - `duracionHoras`: total de horas estimadas; `diasRequeridos`: cantidad de días del plan;
 * - `cuadrillaId`: la cuadrilla del primer día por trabajar (REQ-080: cada día tiene la suya).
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
      cuadrillaId: true,
      armada: true,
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
      // REQ-080: la cuadrilla del servicio es la del primer día por trabajar. REQ-087: si ese día
      // va con una cuadrilla armada, el servicio queda sin cuadrilla del maestro.
      ...(primero &&
        (primero.cuadrillaId !== null || primero.armada) && { cuadrillaId: primero.cuadrillaId }),
      cuadrillaArmada: Boolean(primero && primero.cuadrillaId === null && primero.armada),
    },
  });
}

/** Motivo con que se anulan los días al cancelar el servicio (REQ-109 los reconoce por él). */
export const MOTIVO_SERVICIO_CANCELADO = 'Servicio cancelado';

/**
 * Anula los días que aún no terminan (programados o en curso) y su personal, con el motivo. Se
 * usa al quitar o reemplazar la programación y al cancelar o anular el servicio. Nada se borra.
 */
export async function anularDiasPendientes(tx: Tx, servicioId: number, motivo: string) {
  const dias = await tx.servicioDia.findMany({
    where: { servicioId, estado: { in: DIAS_PENDIENTES } },
    select: { id: true },
  });
  if (dias.length === 0) return;
  const ids = dias.map((d) => d.id);
  const anuladoEn = new Date();
  await tx.servicioDia.updateMany({
    where: { id: { in: ids } },
    data: { estado: 'ANULADO', anuladoEn, motivoAnulacion: motivo },
  });
  // REQ-059: el personal de esos días queda libre (sus asignaciones se anulan con el motivo).
  await tx.asignacionPersonal.updateMany({
    where: { servicioDiaId: { in: ids }, anuladoEn: null },
    data: { anuladoEn, motivoAnulacion: motivo },
  });
}
