import { BadRequestException, Injectable } from '@nestjs/common';
import { ESTADOS_ABIERTOS, tramoDeSeguimiento, tramoEnRango } from '@citec/shared';
import { filtroBase, UsuarioSesion } from '../comun/sesion.js';
import { EstadoServicio, Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { hoyEnLima } from '../tipo-cambio/tipo-cambio.module.js';
import type { FiltroSeguimiento } from './esquemas.js';
import { presentarPersonal, seleccionPersonalDia } from './personal.js';
import { DIAS_VIGENTES } from './resumen.js';

/** Tope de servicios por consulta (una semana de una base queda muy por debajo). */
const MAX_SEGUIMIENTO = 5000;

const seleccion = {
  id: true,
  baseId: true,
  codigoActa: true,
  estado: true,
  fechaLimite: true,
  inicioTentativo: true,
  finTentativo: true,
  reprogramaciones: true,
  prioridad: true,
  coordinadoConCliente: true,
  requiereHomologacion: true,
  estadoHomologacion: true,
  cuadrillaId: true,
  cuadrillaArmada: true,
  inicioReal: true,
  culminadoEn: true,
  instalacion: { select: { id: true, numero: true, razonSocial: true } },
  base: { select: { id: true, codigo: true, nombre: true } },
  actividad: { select: { codigo: true, nombre: true } },
  cuadrilla: {
    select: {
      id: true,
      codigo: true,
      nombre: true,
      vehiculo: { select: { id: true, placa: true, marca: true, modelo: true } },
    },
  },
  dias: {
    where: { estado: { in: DIAS_VIGENTES } },
    select: {
      fecha: true,
      estado: true,
      armada: true,
      vehiculo: { select: { id: true, placa: true, marca: true, modelo: true } },
      personal: seleccionPersonalDia,
    },
    orderBy: [{ fecha: 'asc' }, { id: 'asc' }],
  },
} as const satisfies Prisma.ServicioSelect;

const iso = (fecha: Date) => fecha.toISOString().slice(0, 10);
/** Medianoche de Lima (UTC−5) de un día `AAAA-MM-DD`, para comparar con instantes. */
const inicioDeDiaLima = (dia: string) => new Date(`${dia}T00:00:00.000-05:00`);
const sumarDia = (dia: string, dias: number) =>
  new Date(Date.parse(`${dia}T00:00:00.000Z`) + dias * 86_400_000).toISOString().slice(0, 10);

/**
 * Servicios para el Gantt de seguimiento (REQ-089): los de **cualquier estado** cuyo rango (del
 * inicio al fin tentativos, o su fecha límite si no tienen plan) toca las fechas pedidas, y los
 * abiertos que siguen vencidos en ellas. El rango y el vencido se calculan en `@citec/shared`
 * (`seguimiento-gantt.ts`). Sin `baseId`, todas las bases del usuario.
 */
@Injectable()
export class SeguimientoService {
  constructor(private readonly prisma: PrismaService) {}

  async listar(filtro: FiltroSeguimiento, usuario: UsuarioSesion) {
    if (filtro.desde > filtro.hasta) {
      throw new BadRequestException('«desde» no puede ser posterior a «hasta»');
    }
    const hoy = hoyEnLima();
    const desde = iso(filtro.desde);
    const hasta = iso(filtro.hasta);
    // Prefiltro amplio en la base de datos; la regla exacta se aplica después.
    const enFechas = { gte: filtro.desde, lte: filtro.hasta };
    const candidatos = await this.prisma.servicio.findMany({
      where: {
        AND: [filtroBase(usuario), { baseId: filtro.baseId }, { anuladoEn: null }],
        OR: [
          { dias: { some: { estado: { in: DIAS_VIGENTES }, fecha: enFechas } } },
          {
            inicioTentativo: { lt: inicioDeDiaLima(sumarDia(hasta, 1)) },
            finTentativo: { gte: inicioDeDiaLima(desde) },
          },
          { fechaLimite: enFechas },
          // Abiertos con algo pasado: pueden seguir vencidos en el rango.
          ...(desde <= hoy
            ? [
                {
                  estado: { in: [...ESTADOS_ABIERTOS] as EstadoServicio[] },
                  OR: [
                    { fechaLimite: { lt: new Date(`${hoy}T00:00:00.000Z`) } },
                    { finTentativo: { lt: inicioDeDiaLima(hoy) } },
                    {
                      dias: {
                        some: {
                          estado: { in: DIAS_VIGENTES },
                          fecha: { lt: new Date(`${hoy}T00:00:00.000Z`) },
                        },
                      },
                    },
                  ],
                },
              ]
            : []),
        ],
      },
      select: seleccion,
      orderBy: [{ fechaLimite: { sort: 'asc', nulls: 'last' } }, { id: 'asc' }],
      take: MAX_SEGUIMIENTO,
    });

    return candidatos.flatMap(({ dias, cuadrilla, ...servicio }) => {
      const tramo = tramoDeSeguimiento(
        {
          estado: servicio.estado,
          inicioTentativo: servicio.inicioTentativo,
          finTentativo: servicio.finTentativo,
          diasDelPlan: dias.map((d) => d.fecha),
          fechaLimite: servicio.fechaLimite,
        },
        hoy,
      );
      if (tramo === null || !tramoEnRango(tramo, desde, hasta, hoy)) return [];
      // El día que representa al servicio: el primero que falta trabajar o, si no, el último.
      const referencia =
        dias.find((d) => d.estado === 'PROGRAMADO' || d.estado === 'EN_CURSO') ??
        dias[dias.length - 1] ??
        null;
      const armada = servicio.cuadrillaArmada || Boolean(referencia?.armada);
      return [
        {
          ...servicio,
          cuadrillaId: armada ? null : servicio.cuadrillaId,
          cuadrilla:
            armada || !cuadrilla
              ? null
              : { id: cuadrilla.id, codigo: cuadrilla.codigo, nombre: cuadrilla.nombre },
          armada,
          // Solo para ubicar la fila de una cuadrilla armada (el mismo personal, la misma fila).
          personal: armada && referencia ? presentarPersonal(referencia.personal) : [],
          vehiculo: referencia?.vehiculo ?? (armada ? null : (cuadrilla?.vehiculo ?? null)),
          diasProgramados: dias.map((d) => iso(d.fecha)),
          tramo,
        },
      ];
    });
  }
}
