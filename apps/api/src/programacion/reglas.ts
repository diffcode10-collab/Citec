import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { exigirBase, UsuarioSesion } from '../comun/sesion.js';
import { MENSAJE_R1, tienePreliminar } from '../ejecucion/ejecucion.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { EstadoServicio } from '../generated/prisma/enums.js';
import { exigirHomologacionConcluida } from '../homologacion/regla-programacion.js';
import { Tx } from '../prisma/prisma.service.js';
import { aDia } from '../tarifario/utiles.js';
import { DIAS_VIGENTES } from './resumen.js';

/**
 * Reglas comunes de la programación por días (REQ-057). Las usan la programación (programar,
 * acciones de día) y los cambios del servicio (reprogramar, reasignar), para que todas las
 * entradas validen lo mismo en el servidor.
 */

/** Estados en los que el servicio ya no admite cambios de programación. */
const ESTADOS_CERRADOS: EstadoServicio[] = [EstadoServicio.EJECUTADO, EstadoServicio.CANCELADO];

const seleccionProgramable = {
  id: true,
  baseId: true,
  estado: true,
  cuadrillaId: true,
  cuadrillaArmada: true,
  fechaAsignacion: true,
  fechaLimite: true,
  fechaProgramada: true,
  inicioTentativo: true,
  finTentativo: true,
  inicioReal: true,
  reprogramaciones: true,
  coordinadoConCliente: true,
  anuladoEn: true,
} as const satisfies Prisma.ServicioSelect;

export type ServicioProgramable = Prisma.ServicioGetPayload<{
  select: typeof seleccionProgramable;
}>;

/**
 * Comprueba que el servicio admite programación, reprogramación o reasignación:
 * existe, es de una base del usuario, no está anulado, cancelado ni ejecutado, tiene la
 * prevalorización cerrada (regla R1, se informa primero) y, si requiere homologación, está
 * concluida (REQ-056).
 */
export async function validarProgramable(
  tx: Tx,
  servicioId: number,
  autor: UsuarioSesion,
  accion: string,
): Promise<ServicioProgramable> {
  const servicio = await tx.servicio.findUnique({
    where: { id: servicioId },
    select: seleccionProgramable,
  });
  if (!servicio) throw new NotFoundException('No se encontró el servicio');
  exigirBase(autor, servicio.baseId);
  if (servicio.anuladoEn) throw new ConflictException('El servicio está anulado');
  if (ESTADOS_CERRADOS.includes(servicio.estado)) {
    throw new ConflictException(
      `No se puede ${accion} un servicio ${servicio.estado.toLowerCase()}`,
    );
  }
  if (!(await tienePreliminar(tx, servicioId))) throw new ConflictException(MENSAJE_R1);
  await exigirHomologacionConcluida(tx, servicioId);
  return servicio;
}

/** La cuadrilla existe, está activa y es de la base del servicio. */
export async function exigirCuadrilla(tx: Tx, cuadrillaId: number, baseId: number) {
  const cuadrilla = await tx.cuadrilla.findFirst({
    where: { id: cuadrillaId, activo: true },
    select: { id: true, baseId: true },
  });
  if (!cuadrilla) throw new BadRequestException('La cuadrilla indicada no existe o está inactiva');
  if (cuadrilla.baseId !== baseId) {
    throw new BadRequestException('La cuadrilla pertenece a otra base');
  }
}

/**
 * REQ-087: el vehículo que se elige al programar existe y está activo. Puede ser de otra base,
 * igual que el personal.
 */
export async function exigirVehiculo(tx: Tx, vehiculoId: number) {
  const vehiculo = await tx.vehiculo.findFirst({
    where: { id: vehiculoId, activo: true },
    select: { id: true },
  });
  if (!vehiculo) throw new BadRequestException('El vehículo indicado no existe o está inactivo');
}

/** El motivo existe en el catálogo indicado y está activo. */
export async function exigirMotivo(
  tx: Tx,
  motivoId: number,
  tipo: Prisma.CatalogoItemWhereInput['tipo'],
) {
  const motivo = await tx.catalogoItem.findFirst({ where: { id: motivoId, tipo, activo: true } });
  if (!motivo) {
    throw new BadRequestException('El motivo indicado no existe en el catálogo o está inactivo');
  }
}

/**
 * Otros servicios que la cuadrilla ya tiene en cada fecha (días vigentes de servicios no
 * anulados ni cancelados). Devuelve un aviso por cada fecha que llega o pasa la capacidad.
 */
export async function avisosDeCapacidad(
  tx: Tx,
  datos: { cuadrillaId: number; servicioId: number; fechas: Date[]; capacidad: Prisma.Decimal },
): Promise<string[]> {
  if (datos.capacidad.lte(0) || datos.fechas.length === 0) return [];
  const ocupados = await tx.servicioDia.groupBy({
    by: ['fecha'],
    where: {
      fecha: { in: datos.fechas },
      estado: { in: DIAS_VIGENTES },
      servicioId: { not: datos.servicioId },
      // REQ-080: cuenta la cuadrilla del día; un día sin ella toma la del servicio.
      OR: [
        { cuadrillaId: datos.cuadrillaId },
        { cuadrillaId: null, armada: false, servicio: { cuadrillaId: datos.cuadrillaId } },
      ],
      servicio: { anuladoEn: null, estado: { not: 'CANCELADO' } },
    },
    _count: { _all: true },
  });
  return ocupados
    .filter((o) => datos.capacidad.lte(o._count._all))
    .sort((a, b) => a.fecha.getTime() - b.fecha.getTime())
    .map((o) => {
      const dia = aDia(o.fecha);
      return `La cuadrilla ya tiene ${o._count._all} servicio(s) el ${dia.slice(8, 10)}/${dia.slice(5, 7)} y supera su capacidad de ${datos.capacidad.toString()}`;
    });
}
