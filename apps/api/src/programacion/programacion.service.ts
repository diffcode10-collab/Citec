import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { BitacoraService } from '../bitacora/bitacora.service.js';
import { exigirBase, filtroBase, UsuarioSesion } from '../comun/sesion.js';
import { Prisma } from '../generated/prisma/client.js';
import { exigirHomologacionConcluida } from '../homologacion/regla-programacion.js';
import { ParametrosService } from '../parametros/parametros.module.js';
import { PrismaService, Tx } from '../prisma/prisma.service.js';
import { aDia } from '../tarifario/utiles.js';
import { Desprogramar, FiltroAgenda, Programar } from './esquemas.js';

const seleccionServicio = {
  id: true,
  baseId: true,
  codigoActa: true,
  estado: true,
  fechaLimite: true,
  fechaProgramada: true,
  horaProgramada: true,
  duracionHoras: true,
  prioridad: true,
  coordinadoConCliente: true,
  requiereHomologacion: true,
  estadoHomologacion: true,
  cuadrillaId: true,
  // REQ-036: ejecución real para el Gantt proyectado vs. real (solo lectura).
  inicioReal: true,
  culminadoEn: true,
  instalacion: { select: { id: true, numero: true, razonSocial: true } },
  base: { select: { codigo: true, nombre: true } },
  actividad: { select: { codigo: true, nombre: true } },
  cuadrilla: { select: { id: true, codigo: true, nombre: true } },
} as const satisfies Prisma.ServicioSelect;

@Injectable()
export class ProgramacionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly bitacora: BitacoraService,
    private readonly parametros: ParametrosService,
  ) {}

  /**
   * Asigna el servicio a una cuadrilla, día y hora. Exige prevalorización (regla R1),
   * avisa si la cuadrilla supera su capacidad diaria y marca el trabajo fuera del horario
   * contractual como coordinado con el cliente.
   */
  async programar(servicioId: number, datos: Programar, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      const servicio = await tx.servicio.findUnique({
        where: { id: servicioId },
        select: {
          id: true,
          baseId: true,
          estado: true,
          anuladoEn: true,
          montoPreliminar: true,
          cuadrillaId: true,
          fechaProgramada: true,
        },
      });
      if (!servicio) throw new NotFoundException('No se encontró el servicio');
      exigirBase(autor, servicio.baseId);
      if (servicio.anuladoEn) throw new ConflictException('El servicio está anulado');
      if (servicio.estado === 'CANCELADO') {
        throw new ConflictException('No se puede programar un servicio cancelado');
      }
      // Regla R1: ningún servicio se programa sin su versión PRELIMINAR.
      if (servicio.montoPreliminar === null) {
        throw new ConflictException(
          'No se puede programar sin la prevalorización cerrada (versión PRELIMINAR)',
        );
      }
      // REQ-056: si requiere homologación, debe estar concluida.
      await exigirHomologacionConcluida(tx, servicioId);

      const cuadrilla = await tx.cuadrilla.findFirst({
        where: { id: datos.cuadrillaId, activo: true },
        select: { id: true, baseId: true },
      });
      if (!cuadrilla)
        throw new BadRequestException('La cuadrilla indicada no existe o está inactiva');
      if (cuadrilla.baseId !== servicio.baseId) {
        throw new BadRequestException('La cuadrilla pertenece a otra base');
      }

      const advertencias: string[] = [];
      const fueraDeHorario = await this.fueraDeHorario(datos.horaProgramada ?? null);
      const coordinadoConCliente = datos.coordinadoConCliente ?? fueraDeHorario;
      if (fueraDeHorario && !datos.coordinadoConCliente) {
        advertencias.push(
          'La hora está fuera del horario contractual: se marcó como coordinada con el cliente',
        );
      }

      const capacidad = await this.parametros.numero('CAPACIDAD_CUADRILLA_DIA', tx);
      const ocupados = await tx.servicio.count({
        where: {
          cuadrillaId: datos.cuadrillaId,
          fechaProgramada: datos.fechaProgramada,
          anuladoEn: null,
          estado: { not: 'CANCELADO' },
          id: { not: servicioId },
        },
      });
      if (capacidad.gt(0) && capacidad.lte(ocupados)) {
        advertencias.push(
          `La cuadrilla ya tiene ${ocupados} servicio(s) ese día y supera su capacidad de ${capacidad.toString()}`,
        );
      }

      const despues = await tx.servicio.update({
        where: { id: servicioId },
        data: {
          cuadrillaId: datos.cuadrillaId,
          fechaProgramada: datos.fechaProgramada,
          horaProgramada: datos.horaProgramada ?? null,
          duracionHoras: datos.duracionHoras ?? null,
          prioridad: datos.prioridad ?? null,
          coordinadoConCliente,
          estado: 'PROGRAMADO',
        },
        select: seleccionServicio,
      });
      await tx.historialServicio.create({
        data: {
          servicioId,
          tipo: 'PROGRAMACION',
          antes: {
            estado: servicio.estado,
            cuadrillaId: servicio.cuadrillaId,
            fechaProgramada: servicio.fechaProgramada ? aDia(servicio.fechaProgramada) : null,
          },
          despues: {
            estado: 'PROGRAMADO',
            cuadrillaId: datos.cuadrillaId,
            fechaProgramada: aDia(datos.fechaProgramada),
          },
          usuarioId: autor.id,
        },
      });
      await this.bitacora.registrar(
        {
          entidad: 'Servicio',
          entidadId: servicioId,
          accion: 'PROGRAMACION',
          despues: { cuadrillaId: datos.cuadrillaId, fechaProgramada: aDia(datos.fechaProgramada) },
          usuarioId: autor.id,
        },
        tx,
      );
      return { servicio: despues, advertencias };
    });
  }

  /** Quita la cuadrilla y la fecha: el servicio vuelve a estar «por asignar» (PENDIENTE). */
  async desprogramar(servicioId: number, datos: Desprogramar, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      const servicio = await tx.servicio.findUnique({
        where: { id: servicioId },
        select: {
          id: true,
          baseId: true,
          estado: true,
          anuladoEn: true,
          cuadrillaId: true,
          fechaProgramada: true,
          inicioReal: true,
        },
      });
      if (!servicio) throw new NotFoundException('No se encontró el servicio');
      exigirBase(autor, servicio.baseId);
      if (servicio.anuladoEn) throw new ConflictException('El servicio está anulado');
      if (servicio.estado === 'EJECUTADO' || servicio.estado === 'CANCELADO') {
        throw new ConflictException(
          'No se puede quitar la programación de un servicio ejecutado o cancelado',
        );
      }
      if (servicio.inicioReal) {
        throw new ConflictException('El servicio ya inició: no se puede quitar su programación');
      }
      const despues = await tx.servicio.update({
        where: { id: servicioId },
        data: {
          cuadrillaId: null,
          fechaProgramada: null,
          horaProgramada: null,
          estado: 'PENDIENTE',
        },
        select: seleccionServicio,
      });
      await tx.historialServicio.create({
        data: {
          servicioId,
          tipo: 'PROGRAMACION',
          comentario: datos.motivo ?? null,
          antes: {
            estado: servicio.estado,
            cuadrillaId: servicio.cuadrillaId,
            fechaProgramada: servicio.fechaProgramada ? aDia(servicio.fechaProgramada) : null,
          },
          despues: { estado: 'PENDIENTE', cuadrillaId: null, fechaProgramada: null },
          usuarioId: autor.id,
        },
      });
      await this.bitacora.registrar(
        {
          entidad: 'Servicio',
          entidadId: servicioId,
          accion: 'DESPROGRAMACION',
          motivo: datos.motivo ?? null,
          usuarioId: autor.id,
        },
        tx,
      );
      return despues;
    });
  }

  /** Servicios programados en el rango, para el Gantt por base y cuadrilla. */
  async agenda(filtro: FiltroAgenda, usuario: UsuarioSesion) {
    if (filtro.desde > filtro.hasta) {
      throw new BadRequestException('«desde» no puede ser posterior a «hasta»');
    }
    const servicios = await this.prisma.servicio.findMany({
      where: {
        AND: [
          filtroBase(usuario),
          { baseId: filtro.baseId, cuadrillaId: filtro.cuadrillaId ?? { not: null } },
          { anuladoEn: null },
          { fechaProgramada: { gte: filtro.desde, lte: filtro.hasta } },
        ],
      },
      select: seleccionServicio,
      // A igual hora, Alta primero (el enum va de Baja a Alta) y los que no tienen prioridad al final.
      orderBy: [
        { fechaProgramada: 'asc' },
        { cuadrillaId: 'asc' },
        { horaProgramada: 'asc' },
        { prioridad: { sort: 'desc', nulls: 'last' } },
      ],
    });
    return servicios;
  }

  /** `true` si la hora cae fuera del horario contractual configurado (parámetros). */
  private async fueraDeHorario(hora: string | null, tx?: Tx): Promise<boolean> {
    if (!hora) return false;
    const inicio = await this.parametros.texto('HORA_INICIO_CONTRACTUAL', tx);
    const fin = await this.parametros.texto('HORA_FIN_CONTRACTUAL', tx);
    return hora < inicio || hora > fin;
  }
}
