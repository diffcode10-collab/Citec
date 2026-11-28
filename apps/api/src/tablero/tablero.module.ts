import { Controller, Get, Injectable, Module, Query } from '@nestjs/common';
import { ESTADOS_SERVICIO, type EstadoServicio, semaforoFechaLimite } from '@citec/shared';
import { z } from 'zod';
import { esGlobal, exigirBase, filtroBase, UsuarioActual, UsuarioSesion } from '../comun/sesion.js';
import { ZodPipe } from '../comun/zod.pipe.js';
import { ParametrosModule, ParametrosService } from '../parametros/parametros.module.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { aFecha, hoyEnLima } from '../tipo-cambio/tipo-cambio.module.js';

// Estados con el trabajo aún sin concluir: la fecha límite sigue en juego.
const ESTADOS_ABIERTOS: EstadoServicio[] = ['PENDIENTE', 'PROGRAMADO', 'REPROGRAMADO', 'OBSERVADO'];
// Programados para una fecha y aún sin ejecutar.
const ESTADOS_POR_EJECUTAR: EstadoServicio[] = ['PROGRAMADO', 'REPROGRAMADO'];

const filtroTablero = z.object({
  baseId: z.coerce.number().int().positive().optional(),
});
type FiltroTablero = z.infer<typeof filtroTablero>;

@Injectable()
export class TableroService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly parametros: ParametrosService,
  ) {}

  /**
   * Indicadores del día para el panel de inicio: servicios por estado, servicios del día
   * (`serviciosHoy`: programados para hoy en Lima, sin cancelados), los que de ellos faltan
   * ejecutar (`programadosHoy`) y alertas de fecha límite. Respeta las bases del usuario (un analista solo ve las suyas) y
   * admite filtrar por una base. Devuelve también las bases disponibles para el filtro.
   */
  async resumen(filtro: FiltroTablero, usuario: UsuarioSesion) {
    if (filtro.baseId !== undefined) exigirBase(usuario, filtro.baseId);

    const umbrales = await this.parametros.listaNumeros('DIAS_ALERTA_FECHA_LIMITE');
    const hoy = hoyEnLima();
    const ambito = { AND: [filtroBase(usuario), { baseId: filtro.baseId, anuladoEn: null }] };

    const bases = await this.prisma.base.findMany({
      where: esGlobal(usuario) ? { activo: true } : { id: { in: usuario.baseIds } },
      select: { id: true, codigo: true, nombre: true },
      orderBy: { codigo: 'asc' },
    });

    const grupos = await this.prisma.servicio.groupBy({
      by: ['estado'],
      where: ambito,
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
    let vencidos = 0;
    let porVencer = 0;
    for (const servicio of abiertos) {
      const nivel = semaforoFechaLimite(servicio.fechaLimite, hoy, umbrales).nivel;
      if (nivel === 'VENCIDO') vencidos += 1;
      else if (nivel === 'ALERTA') porVencer += 1;
    }

    return {
      fecha: hoy,
      bases,
      total,
      porEstado,
      serviciosHoy,
      programadosHoy,
      alertas: { vencidos, porVencer },
    };
  }
}

@Controller('tablero')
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
