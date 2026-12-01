import { Controller, Get, Injectable, Module, Query } from '@nestjs/common';
import {
  ESTADOS_SERVICIO,
  type EstadoServicio,
  esMes,
  mesDe,
  mesesHasta,
  rangoDeMes,
  resumirProduccion,
  resumirVencimientos,
  type ServicioProduccion,
  tendenciaMensual,
} from '@citec/shared';
import { z } from 'zod';
import {
  esGlobal,
  exigirBase,
  filtroBase,
  Roles,
  ROLES_CON_MONTOS,
  UsuarioActual,
  UsuarioSesion,
} from '../comun/sesion.js';
import { ZodPipe } from '../comun/zod.pipe.js';
import { ParametrosModule, ParametrosService } from '../parametros/parametros.module.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { aFecha, hoyEnLima } from '../tipo-cambio/tipo-cambio.module.js';

// Estados con el trabajo aún sin concluir: la fecha límite sigue en juego.
const ESTADOS_ABIERTOS: EstadoServicio[] = ['PENDIENTE', 'PROGRAMADO', 'REPROGRAMADO', 'OBSERVADO'];
// Programados para una fecha y aún sin ejecutar.
const ESTADOS_POR_EJECUTAR: EstadoServicio[] = ['PROGRAMADO', 'REPROGRAMADO'];
/** Meses que muestra la tendencia de prevalorizado frente a valorizado (REQ-046). */
const MESES_TENDENCIA = 6;

const filtroTablero = z.object({
  baseId: z.coerce.number().int().positive().optional(),
  /** Mes de asignación `AAAA-MM` (REQ-042). Sin él, todo el histórico. */
  mes: z.string().refine(esMes, 'El mes debe tener la forma AAAA-MM').optional(),
});
type FiltroTablero = z.infer<typeof filtroTablero>;

const seleccionProduccion = {
  baseId: true,
  estado: true,
  fechaAsignacion: true,
  montoPreliminar: true,
  montoPresentado: true,
} as const;

/** Fila de Prisma a los datos que usa el cálculo compartido (montos como texto decimal). */
function aProduccion(fila: {
  baseId: number;
  estado: EstadoServicio;
  fechaAsignacion: Date;
  montoPreliminar: { toString(): string } | null;
  montoPresentado: { toString(): string } | null;
}): ServicioProduccion {
  return {
    baseId: fila.baseId,
    estado: fila.estado,
    fechaAsignacion: fila.fechaAsignacion.toISOString().slice(0, 10),
    montoPreliminar: fila.montoPreliminar?.toString() ?? null,
    montoPresentado: fila.montoPresentado?.toString() ?? null,
  };
}

/** Condición de Prisma para la fecha de asignación dentro de `[desde, hasta)`. */
const entreFechas = (desde: string, hasta: string) => ({
  fechaAsignacion: { gte: aFecha(desde), lt: aFecha(hasta) },
});

@Injectable()
export class TableroService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly parametros: ParametrosService,
  ) {}

  /**
   * Indicadores del panel de inicio. Respeta las bases del usuario (un analista solo ve las suyas)
   * y admite filtrar por una base y por mes de asignación (REQ-042).
   *
   * - Del mes (o de todo el histórico, sin `mes`): servicios por estado, `pendientes` y la
   *   producción por base (REQ-043 a REQ-045).
   * - Del día (fecha de Lima), sin importar el mes: `serviciosHoy` (programados para hoy, sin
   *   cancelados) y `programadosHoy` (los que de ellos faltan ejecutar).
   * - De todos los servicios abiertos, sin importar el mes: alertas de vencidos y por vencer,
   *   para que un vencido de un mes anterior no se oculte.
   * - `tendencia`: prevalorizado y valorizado de los 6 meses que terminan en el mes elegido (o en el
   *   actual), REQ-046.
   */
  async resumen(filtro: FiltroTablero, usuario: UsuarioSesion) {
    if (filtro.baseId !== undefined) exigirBase(usuario, filtro.baseId);

    const umbrales = await this.parametros.listaNumeros('DIAS_ALERTA_FECHA_LIMITE');
    const tolerancia = await this.parametros.numero('TOLERANCIA');
    const hoy = hoyEnLima();
    const ambito = { AND: [filtroBase(usuario), { baseId: filtro.baseId, anuladoEn: null }] };
    const rango = filtro.mes ? rangoDeMes(filtro.mes) : null;
    const delPeriodo = rango ? [...ambito.AND, entreFechas(rango.desde, rango.hasta)] : ambito.AND;

    const basesVisibles = await this.prisma.base.findMany({
      where: esGlobal(usuario) ? { activo: true } : { id: { in: usuario.baseIds } },
      select: { id: true, codigo: true, nombre: true },
      orderBy: { codigo: 'asc' },
    });

    const grupos = await this.prisma.servicio.groupBy({
      by: ['estado'],
      where: { AND: delPeriodo },
      _count: { _all: true },
    });
    const porEstado = Object.fromEntries(ESTADOS_SERVICIO.map((e) => [e, 0])) as Record<
      EstadoServicio,
      number
    >;
    for (const grupo of grupos) porEstado[grupo.estado] = grupo._count._all;
    const total = Object.values(porEstado).reduce((suma, n) => suma + n, 0);

    // Agenda del día (fecha de Lima): todo lo programado para hoy salvo lo cancelado,
    // incluido lo que ya se ejecutó. `programadosHoy` es la parte que aún falta ejecutar.
    const deHoy = [...ambito.AND, { fechaProgramada: aFecha(hoy) }];
    const serviciosHoy = await this.prisma.servicio.count({
      where: { AND: [...deHoy, { estado: { not: 'CANCELADO' as const } }] },
    });
    const programadosHoy = await this.prisma.servicio.count({
      where: { AND: [...deHoy, { estado: { in: ESTADOS_POR_EJECUTAR } }] },
    });

    const abiertos = await this.prisma.servicio.findMany({
      where: { AND: [...ambito.AND, { estado: { in: ESTADOS_ABIERTOS } }] },
      select: { fechaLimite: true },
    });
    // Los que no tienen fecha límite (REQ-054) no cuentan como vencidos ni por vencer: se informan
    // aparte para que el analista la complete.
    const alertas = resumirVencimientos(
      abiertos.map((servicio) => servicio.fechaLimite),
      hoy,
      umbrales,
    );

    // Producción del período: una columna por base (comparativa) y el total.
    const delMes = (
      await this.prisma.servicio.findMany({
        where: { AND: delPeriodo },
        select: seleccionProduccion,
      })
    ).map(aProduccion);
    const basesDelPanel =
      filtro.baseId === undefined
        ? basesVisibles
        : basesVisibles.filter((base) => base.id === filtro.baseId);
    const produccion = {
      porBase: basesDelPanel.map((base) => ({
        base,
        ...resumirProduccion(delMes.filter((servicio) => servicio.baseId === base.id)),
      })),
      total: resumirProduccion(delMes),
    };

    // Tendencia: los últimos meses hasta el elegido (o el actual).
    const meses = mesesHasta(filtro.mes ?? mesDe(hoy), MESES_TENDENCIA);
    const desde = rangoDeMes(meses[0]!).desde;
    const hasta = rangoDeMes(meses[meses.length - 1]!).hasta;
    const deLaTendencia = (
      await this.prisma.servicio.findMany({
        where: { AND: [...ambito.AND, entreFechas(desde, hasta)] },
        select: seleccionProduccion,
      })
    ).map(aProduccion);

    return {
      fecha: hoy,
      mes: filtro.mes ?? null,
      bases: basesVisibles,
      total,
      porEstado,
      pendientes: porEstado.PENDIENTE,
      serviciosHoy,
      programadosHoy,
      alertas,
      produccion,
      tendencia: tendenciaMensual(deLaTendencia, meses),
      toleranciaPorcentaje: tolerancia.toString(),
    };
  }
}

// El SOMA no ve montos (REQ-056).
@Controller('tablero')
@Roles(...ROLES_CON_MONTOS)
export class TableroController {
  constructor(private readonly tablero: TableroService) {}

  @Get()
  resumen(
    @Query(new ZodPipe(filtroTablero)) filtro: FiltroTablero,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    return this.tablero.resumen(filtro, usuario);
  }
}

@Module({
  imports: [ParametrosModule],
  controllers: [TableroController],
  providers: [TableroService],
  exports: [TableroService],
})
export class TableroModule {}
