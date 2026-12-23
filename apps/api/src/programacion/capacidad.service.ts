import { Injectable } from '@nestjs/common';
import { capacidadEfectiva, cargaSemanal, diasDeSemana, ESTADOS_ABIERTOS } from '@citec/shared';
import { exigirBase, UsuarioSesion } from '../comun/sesion.js';
import { EstadoServicio } from '../generated/prisma/enums.js';
import { ParametrosService } from '../parametros/parametros.module.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { hoyEnLima } from '../tipo-cambio/tipo-cambio.module.js';
import { aDia } from '../tarifario/utiles.js';
import { FiltroCapacidad } from './esquemas.js';
import { DIAS_VIGENTES } from './resumen.js';

const aFecha = (dia: string) => new Date(`${dia}T00:00:00.000Z`);

/**
 * Capacidad semanal de las cuadrillas (REQ-065, fuera del contrato): servicios por día frente a
 * la capacidad de cada cuadrilla, total y % de uso de la semana, y los servicios programados sin
 * cuadrilla («por asignar»). Las cuentas viven en `@citec/shared` (`cargaSemanal`).
 */
@Injectable()
export class CapacidadService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly parametros: ParametrosService,
  ) {}

  async semanal(filtro: FiltroCapacidad, usuario: UsuarioSesion) {
    exigirBase(usuario, filtro.baseId);
    const dias = diasDeSemana(filtro.semana ?? hoyEnLima());
    const desde = aFecha(dias[0]!);
    const hasta = aFecha(dias[6]!);
    const [porDefecto, laborables] = await Promise.all([
      this.parametros.numero('CAPACIDAD_CUADRILLA_DIA'),
      this.parametros.numero('DIAS_LABORABLES_SEMANA'),
    ]);
    const capacidadPorDefecto = porDefecto.toNumber();
    const diasLaborables = Math.min(Math.max(Math.floor(laborables.toNumber()), 0), 7);

    // Un servicio cuenta en cada día programado, en curso o ejecutado (como el aviso al programar).
    const [diasServicio, cuadrillasActivas, porAsignar] = await Promise.all([
      this.prisma.servicioDia.findMany({
        where: {
          fecha: { gte: desde, lte: hasta },
          estado: { in: DIAS_VIGENTES },
          // REQ-080: cuenta para la cuadrilla del día; un día sin ella toma la del servicio.
          // REQ-087: una cuadrilla armada no cuenta en la capacidad de ninguna cuadrilla.
          OR: [
            { cuadrillaId: { not: null } },
            { armada: false, servicio: { cuadrillaId: { not: null } } },
          ],
          servicio: {
            baseId: filtro.baseId,
            anuladoEn: null,
            estado: { not: 'CANCELADO' },
          },
        },
        select: {
          fecha: true,
          servicioId: true,
          cuadrilla: {
            select: { id: true, codigo: true, nombre: true, capacidadDia: true, activo: true },
          },
          servicio: {
            select: {
              cuadrilla: {
                select: { id: true, codigo: true, nombre: true, capacidadDia: true, activo: true },
              },
            },
          },
        },
      }),
      this.prisma.cuadrilla.findMany({
        where: { baseId: filtro.baseId, activo: true },
        select: { id: true, codigo: true, nombre: true, capacidadDia: true, activo: true },
      }),
      this.serviciosPorAsignar(filtro.baseId, desde, hasta),
    ]);

    // Cuadrillas activas y las inactivas que aún tienen servicios en la semana.
    const cuadrillas = new Map(cuadrillasActivas.map((c) => [c.id, c]));
    const servicios = new Map<number, Map<string, Set<number>>>();
    for (const dia of diasServicio) {
      const cuadrilla = (dia.cuadrilla ?? dia.servicio.cuadrilla)!;
      if (!cuadrillas.has(cuadrilla.id)) cuadrillas.set(cuadrilla.id, cuadrilla);
      const porDia = servicios.get(cuadrilla.id) ?? new Map<string, Set<number>>();
      servicios.set(cuadrilla.id, porDia);
      const fecha = aDia(dia.fecha);
      const set = porDia.get(fecha) ?? new Set<number>();
      porDia.set(fecha, set.add(dia.servicioId));
    }

    const filas = [...cuadrillas.values()]
      .sort((a, b) => a.codigo.localeCompare(b.codigo))
      .map((cuadrilla) => {
        const capacidad = capacidadEfectiva(cuadrilla.capacidadDia, capacidadPorDefecto);
        const serviciosPorDia = Object.fromEntries(
          [...(servicios.get(cuadrilla.id) ?? new Map<string, Set<number>>())].map(
            ([fecha, set]) => [fecha, set.size],
          ),
        );
        return {
          ...cuadrilla,
          capacidad,
          ...cargaSemanal({ dias, serviciosPorDia, capacidadDia: capacidad, diasLaborables }),
        };
      });

    const total = filas.reduce((suma, f) => suma + f.total, 0);
    const capacidadSemana = filas.reduce((suma, f) => suma + f.capacidadSemana, 0);
    return {
      semana: { desde: dias[0]!, hasta: dias[6]!, dias },
      capacidadPorDefecto,
      diasLaborables,
      cuadrillas: filas,
      totales: {
        total,
        capacidadSemana,
        utilizacion: capacidadSemana > 0 ? Math.round((total / capacidadSemana) * 1000) / 10 : null,
        cuadrillasConSobrecarga: filas.filter((f) => f.sobrecarga).length,
        porAsignar: porAsignar.length,
      },
      porAsignar,
    };
  }

  /**
   * Servicios abiertos con fecha en la semana y sin cuadrilla: quedan «por asignar» (regla de la
   * sección 6). Se cuentan aparte, no en la capacidad de ninguna cuadrilla.
   */
  private async serviciosPorAsignar(baseId: number, desde: Date, hasta: Date) {
    const rango = { gte: desde, lte: hasta };
    const filas = await this.prisma.servicio.findMany({
      where: {
        baseId,
        cuadrillaId: null,
        anuladoEn: null,
        estado: { in: ESTADOS_ABIERTOS as EstadoServicio[] },
        // REQ-087: con cuadrilla armada el servicio ya está asignado (a su personal).
        cuadrillaArmada: false,
        OR: [
          { fechaProgramada: rango },
          { dias: { some: { fecha: rango, estado: { in: DIAS_VIGENTES } } } },
        ],
      },
      select: {
        id: true,
        codigoActa: true,
        estado: true,
        prioridad: true,
        fechaLimite: true,
        fechaProgramada: true,
        instalacion: { select: { id: true, numero: true, razonSocial: true } },
        actividad: { select: { codigo: true, nombre: true } },
        dias: {
          where: { fecha: rango, estado: { in: DIAS_VIGENTES } },
          select: { fecha: true },
          orderBy: { fecha: 'asc' },
        },
      },
      orderBy: [{ fechaProgramada: 'asc' }, { codigoActa: 'asc' }],
    });
    return filas.map(({ dias, ...servicio }) => ({
      ...servicio,
      fechas:
        dias.length > 0
          ? dias.map((d) => aDia(d.fecha))
          : servicio.fechaProgramada
            ? [aDia(servicio.fechaProgramada)]
            : [],
    }));
  }
}
