import {
  Controller,
  Get,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Query,
} from '@nestjs/common';
import {
  enTarjeta,
  ESTADOS_DIA_VIGENTES,
  ESTADOS_SERVICIO,
  ESTADOS_DEL_MES,
  type EstadoServicio,
  esMes,
  INDICADORES_CUMPLIMIENTO,
  type IndicadorCumplimiento,
  mesDe,
  mesesHasta,
  resumirHoras,
  resumirProduccion,
  resumirTarjetas,
  type ServicioHoras,
  type ServicioProduccion,
  TARJETAS_PANEL,
  type TarjetaPanel,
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
import { whereEstadoLiquidacion } from '../control-solgas/estado.js';
import { Prisma } from '../generated/prisma/client.js';
import { ParametrosModule, ParametrosService } from '../parametros/parametros.module.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { DIAS_PENDIENTES } from '../programacion/resumen.js';
import { hoyEnLima } from '../tipo-cambio/tipo-cambio.module.js';
import { CumplimientoService } from './cumplimiento.service.js';

/** Meses que muestra la tendencia de prevalorizado frente a valorizado (REQ-046). */
const MESES_TENDENCIA = 6;
/** Tope de servicios que devuelve la lista de una tarjeta. */
const MAX_LISTA_TARJETA = 500;

const filtroTablero = z.object({
  baseId: z.coerce.number().int().positive().optional(),
  /** Lote de importación de Solgas (REQ-042). Sin él, todos los lotes. */
  loteId: z.coerce.number().int().positive().optional(),
  /** Mes de asignación `AAAA-MM`, filtro secundario. Sin él, todos los meses. */
  mes: z.string().refine(esMes, 'El mes debe tener la forma AAAA-MM').optional(),
});
type FiltroTablero = z.infer<typeof filtroTablero>;

/** Parte de un gráfico de «Gestión del mes» (REQ-109) a la que se limita la lista. */
const filtroLista = filtroTablero.extend({
  semana: z.iso.date().optional(),
  actividadId: z.coerce.number().int().positive().optional(),
  cuadrilla: z
    .union([z.enum(['ARMADA', 'SIN_ASIGNAR']), z.coerce.number().int().positive()])
    .optional(),
  estadoMes: z.enum(ESTADOS_DEL_MES).optional(),
});
type FiltroLista = z.infer<typeof filtroLista>;

/** Lo que el panel necesita de cada servicio para tarjetas, indicadores y tendencia. */
const seleccionPanel = {
  id: true,
  baseId: true,
  loteId: true,
  estado: true,
  fechaAsignacion: true,
  fechaProgramada: true,
  fechaLimite: true,
  culminadoEn: true,
  // REQ-057: «Programados para hoy» mira los días por trabajar, no solo el primero.
  dias: { where: { estado: { in: DIAS_PENDIENTES } }, select: { fecha: true } },
  montoPreliminar: true,
  montoFinal: true,
} as const satisfies Prisma.ServicioSelect;
type FilaPanel = Omit<Prisma.ServicioGetPayload<{ select: typeof seleccionPanel }>, 'dias'> & {
  diasPendientes?: Date[];
};

/**
 * Horas trabajadas (REQ-047): los días del plan vigente con sus horas estimadas y ejecutadas, y
 * las horas-hombre registradas en ellos (REQ-058).
 */
const seleccionHoras = {
  estado: true,
  actividad: { select: { id: true, codigo: true, nombre: true } },
  dias: {
    where: { estado: { in: [...ESTADOS_DIA_VIGENTES] }, anuladoEn: null },
    select: {
      estado: true,
      horasEstimadas: true,
      horasEjecutadas: true,
      gastos: { where: { tipo: 'HORAS_HOMBRE', anuladoEn: null }, select: { cantidad: true } },
    },
  },
} as const satisfies Prisma.ServicioSelect;

function aHoras(fila: Prisma.ServicioGetPayload<{ select: typeof seleccionHoras }>): ServicioHoras {
  return {
    estado: fila.estado,
    actividad: fila.actividad,
    dias: fila.dias.map((d) => ({
      estado: d.estado,
      horasEstimadas: d.horasEstimadas?.toString() ?? null,
      horasEjecutadas: d.horasEjecutadas?.toString() ?? null,
    })),
    horasHombre: fila.dias.flatMap((d) => d.gastos.map((g) => g.cantidad.toString())),
  };
}

/** Servicio de la lista de una tarjeta (REQ-043). */
const seleccionLista = {
  id: true,
  codigoActa: true,
  estado: true,
  fechaAsignacion: true,
  fechaLimite: true,
  fechaProgramada: true,
  culminadoEn: true,
  instalacion: { select: { id: true, numero: true, razonSocial: true } },
  base: { select: { id: true, codigo: true, nombre: true } },
  actividad: { select: { codigo: true, nombre: true } },
  lote: { select: { id: true, codigo: true } },
} as const satisfies Prisma.ServicioSelect;

/** Fila de Prisma a los datos que usa el cálculo compartido (montos como texto decimal). */
function aProduccion(fila: FilaPanel): ServicioProduccion {
  return {
    baseId: fila.baseId,
    estado: fila.estado,
    fechaAsignacion: fila.fechaAsignacion.toISOString().slice(0, 10),
    importado: fila.loteId !== null,
    montoPreliminar: fila.montoPreliminar?.toString() ?? null,
    montoFinal: fila.montoFinal?.toString() ?? null,
  };
}

const delMes = (fila: FilaPanel, mes: string | null) =>
  mes === null || mesDe(fila.fechaAsignacion.toISOString()) === mes;

@Injectable()
export class TableroService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly parametros: ParametrosService,
  ) {}

  /**
   * Servicios del ámbito del panel: las bases del usuario (un analista solo ve las suyas), la base
   * y el lote elegidos, sin anulados. El mes no se aplica aquí: cada indicador decide si lo usa.
   */
  private async ambito(filtro: FiltroTablero, usuario: UsuarioSesion) {
    if (filtro.baseId !== undefined) exigirBase(usuario, filtro.baseId);
    if (filtro.loteId !== undefined) {
      const lote = await this.prisma.loteImportacion.findUnique({
        where: { id: filtro.loteId },
        select: { id: true },
      });
      if (!lote) throw new NotFoundException('No se encontró el lote de importación');
    }
    const where: Prisma.ServicioWhereInput = {
      AND: [filtroBase(usuario), { baseId: filtro.baseId, loteId: filtro.loteId, anuladoEn: null }],
    };
    const filas = await this.prisma.servicio.findMany({ where, select: seleccionPanel });
    return filas.map(({ dias, ...fila }) => ({
      ...fila,
      // Un servicio sin días (anterior a REQ-057) se lee por su fecha programada.
      diasPendientes: dias.length ? dias.map((d) => d.fecha) : undefined,
    }));
  }

  /**
   * Indicadores del panel de inicio. Todo respeta las bases del usuario, la base y el lote
   * elegidos (REQ-042). El mes (de asignación) es un filtro secundario:
   *
   * - `tarjetas` (REQ-043): Pendientes respeta el mes; Programados para hoy, Vencen hoy, Vencido
   *   acumulado y Ejecutados hoy son del día (Lima) y no dependen del mes.
   * - `porEstado` y `produccion` (REQ-044 y REQ-045): del mes, o de todos los meses sin él.
   * - `tendencia` (REQ-046): los 6 meses que terminan en el mes elegido (o en el actual).
   * - `horas` (REQ-047): horas ejecutadas, estimadas y horas-hombre de los servicios del período,
   *   y por actividad principal el promedio real frente al estimado por servicio.
   * - `lotes`: los lotes con servicios visibles para el usuario, para el selector.
   * - `liquidacion` (REQ-068): actas por enviar a Solgas y su monto final (el monto por liquidar),
   *   acumulados como el vencido: respetan la base y el lote, no el mes.
   */
  async resumen(filtro: FiltroTablero, usuario: UsuarioSesion) {
    const servicios = await this.ambito(filtro, usuario);
    const tolerancia = await this.parametros.numero('TOLERANCIA');
    const hoy = hoyEnLima();
    const mes = filtro.mes ?? null;

    const basesVisibles = await this.prisma.base.findMany({
      where: esGlobal(usuario) ? { activo: true } : { id: { in: usuario.baseIds } },
      select: { id: true, codigo: true, nombre: true },
      orderBy: { codigo: 'asc' },
    });
    const lotes = await this.prisma.loteImportacion.findMany({
      where: { servicios: { some: { AND: [filtroBase(usuario), { anuladoEn: null }] } } },
      select: { id: true, codigo: true, creadoEn: true },
      orderBy: { creadoEn: 'desc' },
    });

    const { tarjetas, abiertosSinFechaLimite } = resumirTarjetas(servicios, { hoy, mes });

    const delPeriodo = servicios.filter((fila) => delMes(fila, mes));
    const porEstado = Object.fromEntries(ESTADOS_SERVICIO.map((e) => [e, 0])) as Record<
      EstadoServicio,
      number
    >;
    for (const fila of delPeriodo) porEstado[fila.estado] += 1;

    // Producción del período: una columna por base (comparativa) y el total.
    const produccionDelPeriodo = delPeriodo.map(aProduccion);
    const basesDelPanel =
      filtro.baseId === undefined
        ? basesVisibles
        : basesVisibles.filter((base) => base.id === filtro.baseId);
    const produccion = {
      porBase: basesDelPanel.map((base) => ({
        base,
        ...resumirProduccion(produccionDelPeriodo.filter((s) => s.baseId === base.id)),
      })),
      total: resumirProduccion(produccionDelPeriodo),
    };

    // Horas trabajadas del período (REQ-047), con el registro diario de cada servicio.
    const filasHoras = await this.prisma.servicio.findMany({
      where: { id: { in: delPeriodo.map((fila) => fila.id) } },
      select: seleccionHoras,
    });

    // Tendencia: los últimos meses hasta el elegido (o el actual), con el mismo lote y base.
    const meses = mesesHasta(mes ?? mesDe(hoy), MESES_TENDENCIA);

    // REQ-068: actas por enviar a Solgas (acumulado de la base y el lote, sin el mes).
    const porEnviar = await this.prisma.servicio.aggregate({
      where: {
        AND: [
          filtroBase(usuario),
          { baseId: filtro.baseId, loteId: filtro.loteId, anuladoEn: null },
          whereEstadoLiquidacion('POR_ENVIAR'),
        ],
      },
      _count: { _all: true },
      _sum: { montoFinal: true },
    });

    return {
      fecha: hoy,
      mes,
      loteId: filtro.loteId ?? null,
      bases: basesVisibles,
      lotes,
      total: delPeriodo.length,
      porEstado,
      tarjetas,
      abiertosSinFechaLimite,
      produccion,
      tendencia: tendenciaMensual(servicios.map(aProduccion), meses),
      horas: resumirHoras(filasHoras.map(aHoras)),
      toleranciaPorcentaje: tolerancia.toString(),
      liquidacion: {
        actasPorEnviar: porEnviar._count._all,
        /** Suma del monto final (USD sin IGV) de las actas por enviar. */
        montoPorLiquidarUsd: (porEnviar._sum.montoFinal ?? new Prisma.Decimal(0)).toFixed(2),
      },
    };
  }

  /**
   * Servicios que cuenta una tarjeta del panel (REQ-043), con el mismo filtro que `resumen`.
   * Ordenados por fecha límite (los sin fecha al final) y código de acta.
   */
  async listaDeTarjeta(tarjeta: TarjetaPanel, filtro: FiltroTablero, usuario: UsuarioSesion) {
    const servicios = await this.ambito(filtro, usuario);
    const contexto = { hoy: hoyEnLima(), mes: filtro.mes ?? null };
    const ids = servicios.filter((s) => enTarjeta(tarjeta, s, contexto)).map((s) => s.id);
    const lista = await this.prisma.servicio.findMany({
      where: { id: { in: ids } },
      select: seleccionLista,
      orderBy: [{ fechaLimite: { sort: 'asc', nulls: 'last' } }, { codigoActa: 'asc' }],
      take: MAX_LISTA_TARJETA,
    });
    return { tarjeta, total: ids.length, servicios: lista };
  }
}

const parametroTarjeta = z.enum(TARJETAS_PANEL, 'La tarjeta no existe');
const parametroIndicador = z.enum(INDICADORES_CUMPLIMIENTO, 'El indicador no existe');

// El SOMA no ve montos ni el panel (REQ-056): aplica a `GET /tablero` y a sus tarjetas.
@Controller('tablero')
@Roles(...ROLES_CON_MONTOS)
export class TableroController {
  constructor(
    private readonly tablero: TableroService,
    private readonly cumplimiento: CumplimientoService,
  ) {}

  @Get()
  resumen(
    @Query(new ZodPipe(filtroTablero)) filtro: FiltroTablero,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    return this.tablero.resumen(filtro, usuario);
  }

  /**
   * Indicadores de cumplimiento del mes (REQ-066): programados, ejecutados, % de cumplimiento,
   * % a tiempo, pendientes, reprogramaciones y vencido acumulado, por base y en total; curva S,
   * reprogramaciones por causa y los gráficos de «Gestión del mes» (REQ-109). `mes` es el de la programación (sin él, el actual).
   */
  @Get('cumplimiento')
  resumenCumplimiento(
    @Query(new ZodPipe(filtroTablero)) filtro: FiltroTablero,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    return this.cumplimiento.resumen(filtro, usuario);
  }

  /** Servicios con que se calcula un indicador de cumplimiento, con el mismo filtro. */
  @Get('cumplimiento/:indicador')
  listaDeCumplimiento(
    @Param('indicador', new ZodPipe(parametroIndicador)) indicador: IndicadorCumplimiento,
    @Query(new ZodPipe(filtroLista)) { baseId, loteId, mes, ...segmento }: FiltroLista,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    return this.cumplimiento.lista(indicador, { baseId, loteId, mes }, usuario, segmento);
  }

  @Get('tarjetas/:tarjeta')
  listaDeTarjeta(
    @Param('tarjeta', new ZodPipe(parametroTarjeta)) tarjeta: TarjetaPanel,
    @Query(new ZodPipe(filtroTablero)) filtro: FiltroTablero,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    return this.tablero.listaDeTarjeta(tarjeta, filtro, usuario);
  }
}

@Module({
  imports: [ParametrosModule],
  controllers: [TableroController],
  providers: [TableroService, CumplimientoService],
  exports: [TableroService],
})
export class TableroModule {}
