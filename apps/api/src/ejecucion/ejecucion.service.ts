import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { BitacoraService } from '../bitacora/bitacora.service.js';
import { exigirBase, UsuarioSesion } from '../comun/sesion.js';
import { Prisma } from '../generated/prisma/client.js';
import { EstadoServicio } from '../generated/prisma/enums.js';
import { ParametrosService } from '../parametros/parametros.module.js';
import { PrismaService, Tx } from '../prisma/prisma.service.js';
import { Culminar, Iniciar } from './esquemas.js';

/** Margen para relojes desfasados entre el navegador y el servidor. */
const TOLERANCIA_FUTURO_MS = 5 * 60 * 1000;

/** Estados desde los que un servicio puede iniciarse o culminarse. */
const ESTADOS_EJECUTABLES: EstadoServicio[] = [
  EstadoServicio.PROGRAMADO,
  EstadoServicio.REPROGRAMADO,
];

export const MENSAJE_R1 =
  'Regla R1: el servicio no tiene la prevalorización cerrada (versión PRELIMINAR). ' +
  'Ciérrala antes de programar, iniciar o culminar el servicio';

const seleccionEjecucion = {
  id: true,
  ot: true,
  baseId: true,
  estado: true,
  cuadrillaId: true,
  fechaProgramada: true,
  inicioReal: true,
  culminadoEn: true,
  culminadoPorId: true,
  valorizadoEn: true,
  fueraDePlazo: true,
  culminadoPor: { select: { id: true, nombre: true } },
} as const satisfies Prisma.ServicioSelect;

/**
 * Regla R1: ¿el servicio tiene una versión de valorización cerrada?
 * La v1 cerrada es la PRELIMINAR; las versiones posteriores también cuentan como cerradas.
 */
export async function tienePreliminar(db: Tx | PrismaService, servicioId: number) {
  const version = await db.versionValorizacion.findFirst({
    where: {
      servicioId,
      OR: [{ estado: 'PRELIMINAR' }, { cerradoEn: { not: null } }],
    },
    select: { id: true },
  });
  return version !== null;
}

@Injectable()
export class EjecucionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly bitacora: BitacoraService,
    private readonly parametros: ParametrosService,
  ) {}

  /** Registra el inicio real de la ejecución. El estado sigue PROGRAMADO / REPROGRAMADO. */
  async iniciar(servicioId: number, datos: Iniciar, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      const servicio = await this.paraEjecutar(tx, servicioId, autor, 'iniciar');
      if (servicio.inicioReal) {
        throw new ConflictException('El servicio ya tiene registrado su inicio');
      }
      const inicio = this.validarFecha(datos.fechaHora);

      const { count } = await tx.servicio.updateMany({
        where: { id: servicioId, inicioReal: null, estado: { in: ESTADOS_EJECUTABLES } },
        data: { inicioReal: inicio },
      });
      if (count === 0) throw new ConflictException('El servicio cambió mientras se registraba');

      await tx.historialServicio.create({
        data: {
          servicioId,
          tipo: 'CAMBIO_ESTADO',
          comentario: 'Inicio de la ejecución',
          antes: { inicioReal: null },
          despues: { inicioReal: inicio.toISOString() },
          usuarioId: autor.id,
        },
      });
      await this.bitacora.registrar(
        {
          entidad: 'Servicio',
          entidadId: servicioId,
          accion: 'INICIAR',
          antes: { inicioReal: null },
          despues: { inicioReal: inicio },
          usuarioId: autor.id,
        },
        tx,
      );
      return tx.servicio.findUniqueOrThrow({
        where: { id: servicioId },
        select: seleccionEjecucion,
      });
    });
  }

  /**
   * Culmina el servicio: pasa a EJECUTADO, guarda quién y cuándo (inicia el reloj de
   * valorización) y devuelve el plazo `culminadoEn + HORAS_VALORIZACION`.
   */
  async culminar(servicioId: number, datos: Culminar, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      const servicio = await this.paraEjecutar(tx, servicioId, autor, 'culminar');
      const culminadoEn = this.validarFecha(datos.fechaHora);
      if (servicio.inicioReal && culminadoEn < servicio.inicioReal) {
        throw new BadRequestException('La culminación no puede ser anterior al inicio registrado');
      }
      const inicioReal = servicio.inicioReal ?? culminadoEn;

      const { count } = await tx.servicio.updateMany({
        where: { id: servicioId, estado: { in: ESTADOS_EJECUTABLES }, anuladoEn: null },
        data: {
          estado: 'EJECUTADO',
          culminadoEn,
          culminadoPorId: autor.id,
          inicioReal,
        },
      });
      if (count === 0) throw new ConflictException('El servicio cambió mientras se registraba');

      await tx.historialServicio.create({
        data: {
          servicioId,
          tipo: 'CULMINACION',
          comentario: datos.comentario ?? null,
          antes: { estado: servicio.estado },
          despues: {
            estado: 'EJECUTADO',
            culminadoEn: culminadoEn.toISOString(),
            inicioReal: inicioReal.toISOString(),
          },
          usuarioId: autor.id,
        },
      });
      await this.bitacora.registrar(
        {
          entidad: 'Servicio',
          entidadId: servicioId,
          accion: 'CULMINAR',
          antes: { estado: servicio.estado, inicioReal: servicio.inicioReal },
          despues: { estado: 'EJECUTADO', culminadoEn, culminadoPorId: autor.id, inicioReal },
          motivo: datos.comentario ?? null,
          usuarioId: autor.id,
        },
        tx,
      );

      const horas = await this.parametros.numero('HORAS_VALORIZACION', tx);
      const plazoValorizacion = new Date(
        culminadoEn.getTime() + horas.mul(3_600_000).toDecimalPlaces(0).toNumber(),
      );
      const actualizado = await tx.servicio.findUniqueOrThrow({
        where: { id: servicioId },
        select: seleccionEjecucion,
      });
      return { ...actualizado, horasValorizacion: horas, plazoValorizacion };
    });
  }

  // ───────────── Apoyo ─────────────

  private async paraEjecutar(tx: Tx, servicioId: number, autor: UsuarioSesion, accion: string) {
    const servicio = await tx.servicio.findUnique({
      where: { id: servicioId },
      select: {
        id: true,
        baseId: true,
        estado: true,
        cuadrillaId: true,
        inicioReal: true,
        anuladoEn: true,
      },
    });
    if (!servicio) throw new NotFoundException('No se encontró el servicio');
    exigirBase(autor, servicio.baseId);
    if (servicio.anuladoEn) throw new ConflictException('El servicio está anulado');
    if (!(await tienePreliminar(tx, servicioId))) throw new ConflictException(MENSAJE_R1);
    if (!ESTADOS_EJECUTABLES.includes(servicio.estado)) {
      throw new ConflictException(
        `Solo se puede ${accion} un servicio programado o reprogramado (está ${servicio.estado.toLowerCase()})`,
      );
    }
    if (servicio.cuadrillaId === null) {
      throw new ConflictException(`Asigna una cuadrilla antes de ${accion} el servicio`);
    }
    return servicio;
  }

  private validarFecha(fecha: Date | undefined): Date {
    const ahora = new Date();
    if (!fecha) return ahora;
    if (fecha.getTime() > ahora.getTime() + TOLERANCIA_FUTURO_MS) {
      throw new BadRequestException('La fecha y hora no puede ser futura');
    }
    return fecha;
  }
}
