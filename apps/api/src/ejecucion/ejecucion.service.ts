import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { horasEntreInstantes } from '@citec/shared';
import { EvidenciaPendiente, evidenciasPendientes } from '../acta-liquidacion/evidencias.js';
import { BitacoraService } from '../bitacora/bitacora.service.js';
import { exigirBase, filtroBase, UsuarioSesion } from '../comun/sesion.js';
import { Prisma } from '../generated/prisma/client.js';
import { EstadoServicio } from '../generated/prisma/enums.js';
import { ParametrosService } from '../parametros/parametros.module.js';
import { PrismaService, Tx } from '../prisma/prisma.service.js';
import { DIAS_PENDIENTES, DIAS_VIGENTES, sincronizarResumen } from '../programacion/resumen.js';
import { ValorizacionService } from '../valorizacion/valorizacion.service.js';
import { registrarLecturaEnTx } from '../vehiculos/vehiculos.service.js';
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

/** «Faltan 5 evidencias obligatorias: Fachada, Placa y 3 más.» */
function textoSinFotos(pendientes: EvidenciaPendiente[]): string {
  const nombres = pendientes.slice(0, 2).map((p) => p.descripcion);
  const mas = pendientes.length - nombres.length;
  return `${
    pendientes.length === 1
      ? 'Falta 1 evidencia obligatoria'
      : `Faltan ${pendientes.length} evidencias obligatorias`
  }: ${nombres.join(', ')}${mas > 0 ? ` y ${mas} más` : ''}`;
}

const seleccionEjecucion = {
  id: true,
  baseId: true,
  estado: true,
  cuadrillaId: true,
  cuadrillaArmada: true,
  fechaProgramada: true,
  diasRequeridos: true,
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
    private readonly valorizacion: ValorizacionService,
  ) {}

  /**
   * Registra el inicio real de la ejecución (REQ-057: del primer día por trabajar). El día pasa a
   * EN_CURSO; el servicio guarda su primer inicio real. El estado sigue PROGRAMADO / REPROGRAMADO.
   */
  async iniciar(servicioId: number, datos: Iniciar, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      const servicio = await this.paraEjecutar(tx, servicioId, autor, 'iniciar');
      const inicio = this.validarFecha(datos.fechaHora);
      const dias = await this.diasPendientes(tx, servicioId);

      let comentario = 'Inicio de la ejecución';
      if (dias === null) {
        // Servicio sin días (datos anteriores a REQ-057): se inicia una sola vez.
        if (servicio.inicioReal) {
          throw new ConflictException('El servicio ya tiene registrado su inicio');
        }
      } else {
        const enCurso = dias.find((d) => d.estado === 'EN_CURSO');
        if (enCurso) {
          throw new ConflictException(
            `El día ${enCurso.numero} ya está en curso: ciérralo antes de iniciar otro`,
          );
        }
        const dia = dias[0];
        if (!dia) throw new ConflictException('El servicio no tiene días por trabajar');
        const { count } = await tx.servicioDia.updateMany({
          where: { id: dia.id, estado: 'PROGRAMADO' },
          data: { estado: 'EN_CURSO', inicioReal: inicio },
        });
        if (count === 0) throw new ConflictException('El día cambió mientras se registraba');
        comentario = `Inicio del día ${dia.numero} de ${dia.total}`;
      }

      if (!servicio.inicioReal) {
        const { count } = await tx.servicio.updateMany({
          where: { id: servicioId, inicioReal: null, estado: { in: ESTADOS_EJECUTABLES } },
          data: { inicioReal: inicio },
        });
        if (count === 0) throw new ConflictException('El servicio cambió mientras se registraba');
      }
      if (dias !== null) await sincronizarResumen(tx, servicioId);

      await tx.historialServicio.create({
        data: {
          servicioId,
          tipo: 'CAMBIO_ESTADO',
          comentario,
          antes: { inicioReal: servicio.inicioReal?.toISOString() ?? null },
          despues: { inicioReal: inicio.toISOString() },
          usuarioId: autor.id,
        },
      });
      await this.bitacora.registrar(
        {
          entidad: 'Servicio',
          entidadId: servicioId,
          accion: 'INICIAR',
          antes: { inicioReal: servicio.inicioReal },
          despues: { inicioReal: inicio, comentario },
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
   * El líder informó desde campo que el día no se ejecutó o que hay que reprogramarlo (REQ-105): el
   * día vuelve a PROGRAMADO, sin inicio, para que la oficina lo reprograme o lo anule con las
   * reglas de siempre. La hora en que se inició queda en el historial y en la bitácora.
   */
  async devolverDiaEnTx(
    tx: Tx,
    datos: { servicioId: number; diaId: number; motivo: string },
    autor: UsuarioSesion,
  ) {
    const { servicioId, diaId } = datos;
    const dia = await tx.servicioDia.findFirstOrThrow({
      where: { id: diaId, servicioId },
      select: { numero: true, estado: true, inicioReal: true },
    });
    const { count } = await tx.servicioDia.updateMany({
      where: { id: diaId, estado: 'EN_CURSO' },
      data: { estado: 'PROGRAMADO', inicioReal: null },
    });
    if (count === 0) {
      throw new ConflictException(
        dia.estado === 'PROGRAMADO'
          ? `El día ${dia.numero} no tiene registrado su inicio`
          : `El día ${dia.numero} está ${dia.estado.toLowerCase()}: no se puede cambiar su resultado`,
      );
    }
    // Si era el único día empezado, el servicio tampoco empezó.
    const primero = await tx.servicioDia.findFirst({
      where: { servicioId, inicioReal: { not: null } },
      orderBy: { inicioReal: 'asc' },
      select: { inicioReal: true },
    });
    await tx.servicio.update({
      where: { id: servicioId },
      data: { inicioReal: primero?.inicioReal ?? null },
    });
    await sincronizarResumen(tx, servicioId);
    await this.bitacora.registrar(
      {
        entidad: 'ServicioDia',
        entidadId: diaId,
        accion: 'NO_EJECUTADO',
        antes: { estado: 'EN_CURSO', inicioReal: dia.inicioReal },
        despues: { estado: 'PROGRAMADO', inicioReal: null },
        motivo: datos.motivo,
        usuarioId: autor.id,
      },
      tx,
    );
    return { numero: dia.numero, inicioReal: dia.inicioReal };
  }

  /**
   * Cierra el día en curso (o, si ninguno empezó, el primer día por trabajar) con lo realizado y
   * las horas ejecutadas (REQ-058). Si ya no quedan días por trabajar, el servicio se culmina:
   * pasa a EJECUTADO, guarda quién y cuándo y **el reloj de valorización empieza al cerrar el
   * último día** (REQ-057). Devuelve el plazo `culminadoEn + HORAS_VALORIZACION`; si aún quedan
   * días, el servicio sigue en ejecución y el plazo es `null`.
   *
   * Lo gastado en el día se lleva a la valorización (versión abierta o la siguiente, ver
   * `ValorizacionService.alimentarRegistroDiarioEnTx`); `valorizacion` dice qué versión cambió.
   *
   * REQ-125: el último cierre exige las fotos obligatorias o un motivo, que queda en el historial.
   */
  async culminar(
    servicioId: number,
    datos: Culminar,
    autor: UsuarioSesion,
    { exigirFotos = true }: { exigirFotos?: boolean } = {},
  ) {
    return this.prisma.$transaction(async (tx) => {
      const servicio = await this.paraEjecutar(tx, servicioId, autor, 'culminar');
      const cierre = this.validarFecha(datos.fechaHora);
      const dias = await this.diasPendientes(tx, servicioId);

      let sinFotos: { motivo: string; faltan: EvidenciaPendiente[] } | null = null;
      if (exigirFotos && (dias === null || dias.length === 1)) {
        const faltan = await evidenciasPendientes(tx, servicioId);
        if (faltan.length > 0) {
          if (!datos.motivoSinFotos) {
            throw new BadRequestException({
              message: `${textoSinFotos(faltan)}. Espera a que la cuadrilla las envíe o indica por qué se culmina sin ellas`,
              errores: { motivoSinFotos: ['Indica por qué se culmina sin las fotos'] },
            });
          }
          sinFotos = { motivo: datos.motivoSinFotos, faltan };
        }
      }

      let diaCerrado: {
        numero: number;
        total: number;
        realizado: string | null;
        horasEjecutadas: Prisma.Decimal | null;
      } | null = null;
      let quedan = 0;
      let diaCerradoId: number | null = null;
      if (dias !== null) {
        const dia = dias.find((d) => d.estado === 'EN_CURSO') ?? dias[0];
        if (!dia) throw new ConflictException('El servicio no tiene días por trabajar');
        diaCerradoId = dia.id;
        if (dia.inicioReal && cierre < dia.inicioReal) {
          throw new BadRequestException(
            'La culminación no puede ser anterior al inicio registrado',
          );
        }
        // REQ-058: lo realizado y las horas ejecutadas (por defecto, de inicio a cierre).
        const propuestas = horasEntreInstantes(dia.inicioReal ?? cierre, cierre);
        const horasEjecutadas =
          datos.horasEjecutadas ??
          (propuestas && propuestas.gt(0) ? new Prisma.Decimal(propuestas.toString()) : null);
        const realizado = datos.realizado ?? null;
        const { count } = await tx.servicioDia.updateMany({
          where: { id: dia.id, estado: { in: ['PROGRAMADO', 'EN_CURSO'] } },
          data: {
            estado: 'EJECUTADO',
            inicioReal: dia.inicioReal ?? cierre,
            finReal: cierre,
            cerradoPorId: autor.id,
            realizado,
            horasEjecutadas,
          },
        });
        if (count === 0) throw new ConflictException('El día cambió mientras se registraba');
        diaCerrado = { numero: dia.numero, total: dia.total, realizado, horasEjecutadas };
        quedan = dias.length - 1;
      } else if (servicio.inicioReal && cierre < servicio.inicioReal) {
        throw new BadRequestException('La culminación no puede ser anterior al inicio registrado');
      }

      // REQ-083: odómetro del vehículo de la cuadrilla del día (o de la del servicio).
      if (datos.odometroKm != null) {
        const vehiculo = await this.vehiculoDelCierre(tx, servicioId, diaCerradoId);
        if (!vehiculo) {
          const mensaje =
            'La cuadrilla no tiene un vehículo asignado: asígnalo en Maestros → Cuadrillas';
          throw new BadRequestException({ message: mensaje, errores: { odometroKm: [mensaje] } });
        }
        await registrarLecturaEnTx(tx, this.bitacora, {
          vehiculoId: vehiculo.id,
          km: datos.odometroKm,
          origen: 'SERVICIO',
          servicioId,
          usuarioId: autor.id,
        });
      }

      const horas = await this.parametros.numero('HORAS_VALORIZACION', tx);
      if (diaCerrado && quedan > 0) {
        // Quedan días: el servicio sigue en ejecución y el reloj de 12 h aún no empieza.
        await tx.servicio.updateMany({
          where: { id: servicioId, inicioReal: null },
          data: { inicioReal: cierre },
        });
        await sincronizarResumen(tx, servicioId);
        const comentario = `Cierre del día ${diaCerrado.numero} de ${diaCerrado.total}`;
        await tx.historialServicio.create({
          data: {
            servicioId,
            tipo: 'CAMBIO_ESTADO',
            comentario: datos.comentario ? `${comentario}: ${datos.comentario}` : comentario,
            despues: {
              diaCerrado: diaCerrado.numero,
              finReal: cierre.toISOString(),
              quedan,
              realizado: diaCerrado.realizado,
              horasEjecutadas: diaCerrado.horasEjecutadas?.toString() ?? null,
            },
            usuarioId: autor.id,
          },
        });
        await this.bitacora.registrar(
          {
            entidad: 'Servicio',
            entidadId: servicioId,
            accion: 'CERRAR_DIA',
            despues: { diaCerrado, finReal: cierre, quedan },
            motivo: datos.comentario ?? null,
            usuarioId: autor.id,
          },
          tx,
        );
        const valorizacion = await this.valorizacion.alimentarRegistroDiarioEnTx(
          tx,
          servicioId,
          autor,
        );
        const actualizado = await tx.servicio.findUniqueOrThrow({
          where: { id: servicioId },
          select: seleccionEjecucion,
        });
        return {
          ...actualizado,
          horasValorizacion: horas,
          plazoValorizacion: null,
          diaCerrado,
          diasPorTrabajar: quedan,
          valorizacion,
        };
      }

      // Último día: el servicio se culmina con el cierre más tardío de sus días.
      let culminadoEn = cierre;
      if (dias !== null) {
        const { _max } = await tx.servicioDia.aggregate({
          where: { servicioId, estado: 'EJECUTADO' },
          _max: { finReal: true },
        });
        if (_max.finReal && _max.finReal > cierre) culminadoEn = _max.finReal;
      }
      const inicioReal = servicio.inicioReal ?? cierre;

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
      if (dias !== null) await sincronizarResumen(tx, servicioId);

      await tx.historialServicio.create({
        data: {
          servicioId,
          tipo: 'CULMINACION',
          comentario:
            [
              datos.comentario,
              sinFotos && `${textoSinFotos(sinFotos.faltan)}. Motivo: ${sinFotos.motivo}`,
            ]
              .filter(Boolean)
              .join('\n') || null,
          antes: { estado: servicio.estado },
          despues: {
            estado: 'EJECUTADO',
            culminadoEn: culminadoEn.toISOString(),
            inicioReal: inicioReal.toISOString(),
            ...(diaCerrado && {
              diaCerrado: diaCerrado.numero,
              realizado: diaCerrado.realizado,
              horasEjecutadas: diaCerrado.horasEjecutadas?.toString() ?? null,
            }),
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
          despues: {
            estado: 'EJECUTADO',
            culminadoEn,
            culminadoPorId: autor.id,
            inicioReal,
            ...(sinFotos && {
              motivoSinFotos: sinFotos.motivo,
              fotosFaltantes: sinFotos.faltan.map((f) => `${f.descripcion}: ${f.falta}`),
            }),
          },
          motivo: datos.comentario ?? null,
          usuarioId: autor.id,
        },
        tx,
      );

      const valorizacion =
        dias !== null
          ? await this.valorizacion.alimentarRegistroDiarioEnTx(tx, servicioId, autor)
          : null;
      const plazoValorizacion = new Date(
        culminadoEn.getTime() + horas.mul(3_600_000).toDecimalPlaces(0).toNumber(),
      );
      const actualizado = await tx.servicio.findUniqueOrThrow({
        where: { id: servicioId },
        select: seleccionEjecucion,
      });
      return {
        ...actualizado,
        horasValorizacion: horas,
        plazoValorizacion,
        diaCerrado,
        diasPorTrabajar: 0,
        valorizacion,
      };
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
        cuadrillaArmada: true,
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
    // REQ-087: con una cuadrilla armada el servicio no tiene cuadrilla del maestro, pero sí días.
    if (servicio.cuadrillaId === null && !servicio.cuadrillaArmada) {
      throw new ConflictException(`Asigna una cuadrilla antes de ${accion} el servicio`);
    }
    return servicio;
  }

  /**
   * REQ-083: vehículo cuyo odómetro se registra al cerrar. REQ-087: primero el que se eligió al
   * programar el día; si no, el de la cuadrilla del día (REQ-080) o el de la cuadrilla del
   * servicio. `null` si no hay vehículo activo.
   */
  private async vehiculoDelCierre(
    tx: Tx | PrismaService,
    servicioId: number,
    diaId: number | null,
  ) {
    const vehiculo = {
      select: { id: true, placa: true, marca: true, modelo: true, odometroKm: true, activo: true },
    } as const;
    const origen = await tx.servicio.findUnique({
      where: { id: servicioId },
      select: {
        cuadrilla: { select: { vehiculo } },
        dias: {
          where: { id: diaId ?? -1 },
          select: { armada: true, vehiculo, cuadrilla: { select: { vehiculo } } },
        },
      },
    });
    const dia = origen?.dias[0];
    const encontrado =
      dia?.vehiculo ??
      (dia?.cuadrilla ?? (dia?.armada ? null : origen?.cuadrilla))?.vehiculo ??
      null;
    return encontrado?.activo ? encontrado : null;
  }

  /** REQ-125: evidencias que faltan si el próximo cierre culmina el servicio; si no, ninguna. */
  async evidenciasPendientes(servicioId: number, usuario: UsuarioSesion) {
    const servicio = await this.prisma.servicio.findFirst({
      where: { id: servicioId, ...filtroBase(usuario) },
      select: { id: true },
    });
    if (!servicio) throw new NotFoundException('No se encontró el servicio');
    const dias = await this.diasPendientes(this.prisma, servicioId);
    const culmina = dias === null || dias.length === 1;
    return { faltan: culmina ? await evidenciasPendientes(this.prisma, servicioId) : [] };
  }

  /** REQ-083: vehículo del próximo cierre del servicio, para pedir su odómetro al culminar. */
  async vehiculo(servicioId: number, usuario: UsuarioSesion) {
    const servicio = await this.prisma.servicio.findFirst({
      where: { id: servicioId, ...filtroBase(usuario) },
      select: { id: true },
    });
    if (!servicio) throw new NotFoundException('No se encontró el servicio');
    const dias = await this.diasPendientes(this.prisma, servicioId);
    const dia = dias?.find((d) => d.estado === 'EN_CURSO') ?? dias?.[0] ?? null;
    const vehiculo = await this.vehiculoDelCierre(this.prisma, servicioId, dia?.id ?? null);
    return { vehiculo };
  }

  /**
   * Días por trabajar (programados o en curso) por fecha, con su número dentro del plan.
   * `null` si el servicio no tiene días (datos anteriores a REQ-057): se ejecuta como un todo.
   */
  private async diasPendientes(tx: Tx | PrismaService, servicioId: number) {
    const dias = await tx.servicioDia.findMany({
      where: { servicioId, estado: { in: DIAS_VIGENTES } },
      orderBy: [{ fecha: 'asc' }, { horaInicio: 'asc' }, { id: 'asc' }],
      select: { id: true, numero: true, estado: true, inicioReal: true },
    });
    if (dias.length === 0) return null;
    return dias
      .filter((d) => DIAS_PENDIENTES.includes(d.estado))
      .map((d) => ({ ...d, total: dias.length }));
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
