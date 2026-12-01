import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { horasEntre, validarCambioDeDia, validarPlan } from '@citec/shared';
import { BitacoraService } from '../bitacora/bitacora.service.js';
import { exigirBase, filtroBase, UsuarioSesion } from '../comun/sesion.js';
import { Prisma } from '../generated/prisma/client.js';
import { ParametrosService } from '../parametros/parametros.module.js';
import { PrismaService, Tx } from '../prisma/prisma.service.js';
import { aDia } from '../tarifario/utiles.js';
import {
  AgregarDia,
  AnularDia,
  Desprogramar,
  FiltroAgenda,
  Programar,
  ReprogramarDia,
} from './esquemas.js';
import {
  avisosDeCapacidad,
  exigirCuadrilla,
  exigirMotivo,
  ServicioProgramable,
  validarProgramable,
} from './reglas.js';
import {
  anularDiasPendientes,
  DIAS_PENDIENTES,
  DIAS_VIGENTES,
  sincronizarResumen,
} from './resumen.js';

const seleccionServicio = {
  id: true,
  baseId: true,
  codigoActa: true,
  estado: true,
  fechaLimite: true,
  fechaProgramada: true,
  horaProgramada: true,
  duracionHoras: true,
  inicioTentativo: true,
  finTentativo: true,
  diasRequeridos: true,
  fechaFinProgramada: true,
  reprogramaciones: true,
  prioridad: true,
  coordinadoConCliente: true,
  requiereHomologacion: true,
  estadoHomologacion: true,
  cuadrillaId: true,
  inicioReal: true,
  culminadoEn: true,
  instalacion: { select: { id: true, numero: true, razonSocial: true } },
  base: { select: { codigo: true, nombre: true } },
  actividad: { select: { codigo: true, nombre: true } },
  cuadrilla: { select: { id: true, codigo: true, nombre: true } },
} as const satisfies Prisma.ServicioSelect;

/** Día con lo que muestran la ficha y el historial de días. */
export const seleccionDia = {
  id: true,
  servicioId: true,
  numero: true,
  fecha: true,
  horaInicio: true,
  horaFin: true,
  horasEstimadas: true,
  estado: true,
  inicioReal: true,
  finReal: true,
  horasEjecutadas: true,
  realizado: true,
  reprogramadoDeId: true,
  anuladoEn: true,
  motivoAnulacion: true,
  creadoEn: true,
  motivo: { select: { id: true, codigo: true, nombre: true } },
  creadoPor: { select: { id: true, nombre: true } },
  cerradoPor: { select: { id: true, nombre: true } },
  reprogramadoA: { select: { id: true, fecha: true } },
} as const satisfies Prisma.ServicioDiaSelect;

/** `AAAA-MM-DD` → `Date` a medianoche UTC (columnas `date`). */
const aFechaDia = (texto: string) => new Date(`${texto}T00:00:00.000Z`);
/** `AAAA-MM-DDTHH:mm` de Lima → instante. Lima no tiene horario de verano: UTC−5. */
const aInstanteLima = (texto: string) => new Date(`${texto}:00-05:00`);
const diaCorto = (fecha: Date) => {
  const texto = aDia(fecha);
  return `${texto.slice(8, 10)}/${texto.slice(5, 7)}`;
};

function errorDeValidacion(errores: string[]): BadRequestException {
  return new BadRequestException({
    statusCode: 400,
    message: errores.join('. '),
    errores: errores.map((mensaje) => ({ campo: 'dias', mensaje })),
  });
}

@Injectable()
export class ProgramacionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly bitacora: BitacoraService,
    private readonly parametros: ParametrosService,
  ) {}

  // ───────────── Programar (REQ-057) ─────────────

  /**
   * Programa el servicio por días: cuadrilla, inicio y fin tentativos, cantidad de días y los
   * días elegidos dentro de asignación – fecha límite (estricto). Exige la prevalorización
   * (regla R1) y la homologación concluida (REQ-056), avisa si la cuadrilla supera su capacidad
   * diaria y marca como coordinado con el cliente el trabajo fuera del horario contractual.
   *
   * Si el servicio ya tenía días sin empezar, se reemplazan (se anulan con motivo); si alguno
   * ya empezó, se usa reprogramar o agregar día.
   */
  async programar(servicioId: number, datos: Programar, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      const servicio = await validarProgramable(tx, servicioId, autor, 'programar');
      await exigirCuadrilla(tx, datos.cuadrillaId, servicio.baseId);

      const { errores, advertencias } = validarPlan({
        fechaAsignacion: aDia(servicio.fechaAsignacion),
        fechaLimite: servicio.fechaLimite ? aDia(servicio.fechaLimite) : null,
        inicioTentativo: datos.inicioTentativo,
        finTentativo: datos.finTentativo,
        diasRequeridos: datos.diasRequeridos,
        dias: datos.dias,
      });
      if (errores.length > 0) throw errorDeValidacion(errores);

      const previos = await tx.servicioDia.findMany({
        where: { servicioId, estado: { in: DIAS_VIGENTES } },
        select: { id: true, estado: true, fecha: true },
      });
      if (previos.some((d) => d.estado !== 'PROGRAMADO')) {
        throw new ConflictException(
          'El servicio ya empezó a ejecutarse: reprograma o agrega días en lugar de programarlo de nuevo',
        );
      }
      if (previos.length > 0) {
        await anularDiasPendientes(tx, servicioId, 'Reemplazado por una nueva programación');
      }

      const dias = [...datos.dias].sort((a, b) => a.fecha.localeCompare(b.fecha));
      const fueraDeHorario = await this.algunoFueraDeHorario(dias, tx);
      const coordinadoConCliente = datos.coordinadoConCliente ?? fueraDeHorario;
      if (fueraDeHorario && !datos.coordinadoConCliente) {
        advertencias.push(
          'Hay horas fuera del horario contractual: se marcó como coordinado con el cliente',
        );
      }
      advertencias.push(
        ...(await avisosDeCapacidad(tx, {
          cuadrillaId: datos.cuadrillaId,
          servicioId,
          fechas: dias.map((d) => aFechaDia(d.fecha)),
          capacidad: await this.parametros.numero('CAPACIDAD_CUADRILLA_DIA', tx),
        })),
      );

      await tx.servicioDia.createMany({
        data: dias.map((dia, indice) => ({
          servicioId,
          numero: indice + 1,
          fecha: aFechaDia(dia.fecha),
          horaInicio: dia.horaInicio,
          horaFin: dia.horaFin,
          horasEstimadas: horasEntre(dia.horaInicio, dia.horaFin),
          creadoPorId: autor.id,
        })),
      });
      await tx.servicio.update({
        where: { id: servicioId },
        data: {
          cuadrillaId: datos.cuadrillaId,
          inicioTentativo: aInstanteLima(datos.inicioTentativo),
          finTentativo: aInstanteLima(datos.finTentativo),
          prioridad: datos.prioridad ?? null,
          coordinadoConCliente,
          estado: 'PROGRAMADO',
        },
      });
      await sincronizarResumen(tx, servicioId);

      const plan = {
        estado: 'PROGRAMADO',
        cuadrillaId: datos.cuadrillaId,
        fechaProgramada: dias[0]!.fecha,
        dias: dias.map((d) => d.fecha),
        inicioTentativo: datos.inicioTentativo,
        finTentativo: datos.finTentativo,
      };
      await tx.historialServicio.create({
        data: {
          servicioId,
          tipo: 'PROGRAMACION',
          comentario: advertencias.length ? advertencias.join('. ') : null,
          antes: {
            estado: servicio.estado,
            cuadrillaId: servicio.cuadrillaId,
            fechaProgramada: servicio.fechaProgramada ? aDia(servicio.fechaProgramada) : null,
            ...(previos.length && { dias: previos.map((d) => aDia(d.fecha)) }),
          },
          despues: plan,
          usuarioId: autor.id,
        },
      });
      await this.bitacora.registrar(
        {
          entidad: 'Servicio',
          entidadId: servicioId,
          accion: 'PROGRAMACION',
          despues: plan,
          usuarioId: autor.id,
        },
        tx,
      );
      const [actualizado, creados] = await Promise.all([
        tx.servicio.findUniqueOrThrow({ where: { id: servicioId }, select: seleccionServicio }),
        this.diasDelServicio(tx, servicioId),
      ]);
      return { servicio: actualizado, dias: creados, advertencias };
    });
  }

  /**
   * Quita la cuadrilla y los días: el servicio vuelve a estar «por asignar» (PENDIENTE). Los días
   * no se borran: se anulan con el motivo.
   */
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
      const empezados = await tx.servicioDia.count({
        where: { servicioId, estado: { in: ['EN_CURSO', 'EJECUTADO'] } },
      });
      if (servicio.inicioReal || empezados > 0) {
        throw new ConflictException('El servicio ya inició: no se puede quitar su programación');
      }
      await anularDiasPendientes(tx, servicioId, datos.motivo || 'Se quitó la programación');
      await tx.servicio.update({
        where: { id: servicioId },
        data: {
          cuadrillaId: null,
          inicioTentativo: null,
          finTentativo: null,
          estado: 'PENDIENTE',
        },
      });
      await sincronizarResumen(tx, servicioId);
      const despues = await tx.servicio.findUniqueOrThrow({
        where: { id: servicioId },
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

  // ───────────── Días del servicio (REQ-057) ─────────────

  /** Todos los días del servicio (vigentes, reprogramados y anulados), por fecha. */
  async listarDias(servicioId: number, usuario: UsuarioSesion) {
    const servicio = await this.prisma.servicio.findFirst({
      where: { id: servicioId, ...filtroBase(usuario) },
      select: { id: true },
    });
    if (!servicio) throw new NotFoundException('No se encontró el servicio');
    return this.prisma.servicioDia.findMany({
      where: { servicioId },
      select: seleccionDia,
      orderBy: [{ fecha: 'asc' }, { id: 'asc' }],
    });
  }

  /**
   * Agrega un día al plan de un servicio ya programado (por ejemplo, el trabajo necesita un día
   * más). Lleva motivo; no cuenta como reprogramación. Puede pasar la fecha límite con
   * advertencia, igual que reprogramar un día.
   */
  async agregarDia(servicioId: number, datos: AgregarDia, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      const servicio = await validarProgramable(tx, servicioId, autor, 'agregar días a');
      if (servicio.cuadrillaId === null) {
        throw new ConflictException('El servicio no está programado: prográmalo primero');
      }
      const horas = horasEntre(datos.horaInicio, datos.horaFin);
      if (horas === null) {
        throw errorDeValidacion(['La hora de fin debe ser posterior a la de inicio']);
      }
      const advertencias = await this.validarFechaNueva(tx, servicio, datos.fecha);
      advertencias.push(...(await this.avisosDeHorario([datos], tx)));
      advertencias.push(
        ...(await avisosDeCapacidad(tx, {
          cuadrillaId: servicio.cuadrillaId,
          servicioId,
          fechas: [aFechaDia(datos.fecha)],
          capacidad: await this.parametros.numero('CAPACIDAD_CUADRILLA_DIA', tx),
        })),
      );
      const dia = await tx.servicioDia.create({
        data: {
          servicioId,
          numero: 0, // lo fija sincronizarResumen
          fecha: aFechaDia(datos.fecha),
          horaInicio: datos.horaInicio,
          horaFin: datos.horaFin,
          horasEstimadas: horas,
          creadoPorId: autor.id,
        },
        select: { id: true },
      });
      await sincronizarResumen(tx, servicioId);
      const despues = { fecha: datos.fecha, horaInicio: datos.horaInicio, horaFin: datos.horaFin };
      await tx.historialServicio.create({
        data: {
          servicioId,
          tipo: 'PROGRAMACION',
          comentario: [`Día agregado: ${datos.motivo}`, ...advertencias].join('. '),
          despues: { diaAgregado: despues, ...(advertencias.length && { advertencias }) },
          usuarioId: autor.id,
        },
      });
      await this.bitacora.registrar(
        {
          entidad: 'ServicioDia',
          entidadId: dia.id,
          accion: 'AGREGAR_DIA',
          despues: { servicioId, ...despues },
          motivo: datos.motivo,
          usuarioId: autor.id,
        },
        tx,
      );
      return {
        dia: await tx.servicioDia.findUniqueOrThrow({
          where: { id: dia.id },
          select: seleccionDia,
        }),
        advertencias,
      };
    });
  }

  /**
   * Reprograma un día que aún no empieza (por ejemplo, falta un repuesto). Cuenta como
   * reprogramación del servicio: motivo del catálogo, sube el contador y el servicio pasa a
   * REPROGRAMADO. El día no se edita: queda REPROGRAMADO y se crea otro que apunta a él.
   * Se puede pasar la fecha límite: queda la advertencia en el historial.
   */
  async reprogramarDia(
    servicioId: number,
    diaId: number,
    datos: ReprogramarDia,
    autor: UsuarioSesion,
  ) {
    return this.prisma.$transaction((tx) =>
      this.reprogramarDiaEnTx(tx, servicioId, diaId, datos, autor),
    );
  }

  /**
   * Reprogramación del servicio sin indicar el día (bolsa y ficha): mueve el primer día por
   * trabajar que aún no empieza.
   */
  async reprogramarPrimerDia(
    tx: Tx,
    servicioId: number,
    datos: Omit<ReprogramarDia, 'horaInicio' | 'horaFin'>,
    autor: UsuarioSesion,
  ) {
    const servicio = await validarProgramable(tx, servicioId, autor, 'reprogramar');
    const dia = await tx.servicioDia.findFirst({
      where: { servicioId, estado: 'PROGRAMADO' },
      orderBy: [{ fecha: 'asc' }, { id: 'asc' }],
      select: { id: true },
    });
    if (!dia) {
      throw new ConflictException(
        servicio.cuadrillaId === null && servicio.fechaProgramada === null
          ? 'El servicio no está programado: prográmalo primero'
          : 'El servicio no tiene días por empezar para reprogramar',
      );
    }
    return this.reprogramarDiaEnTx(tx, servicioId, dia.id, datos, autor, servicio);
  }

  private async reprogramarDiaEnTx(
    tx: Tx,
    servicioId: number,
    diaId: number,
    datos: ReprogramarDia,
    autor: UsuarioSesion,
    validado?: ServicioProgramable,
  ) {
    const servicio = validado ?? (await validarProgramable(tx, servicioId, autor, 'reprogramar'));
    await exigirMotivo(tx, datos.motivoId, 'MOTIVO_REPROGRAMACION');
    const dia = await this.diaDelServicio(tx, servicioId, diaId);
    if (dia.estado !== 'PROGRAMADO') {
      throw new ConflictException(
        dia.estado === 'EN_CURSO' || dia.estado === 'EJECUTADO'
          ? 'El día ya empezó: no se puede reprogramar'
          : 'El día ya no está vigente: no se puede reprogramar',
      );
    }
    const horaInicio = datos.horaInicio ?? dia.horaInicio;
    const horaFin = datos.horaFin ?? dia.horaFin;
    const horas = horaInicio && horaFin ? horasEntre(horaInicio, horaFin) : dia.horasEstimadas;
    if (horaInicio && horaFin && horas === null) {
      throw errorDeValidacion(['La hora de fin debe ser posterior a la de inicio']);
    }
    const advertencias = await this.validarFechaNueva(tx, servicio, datos.fecha, dia.id);
    if (horaInicio && horaFin) {
      advertencias.push(...(await this.avisosDeHorario([{ horaInicio, horaFin }], tx)));
    }
    if (servicio.cuadrillaId !== null) {
      advertencias.push(
        ...(await avisosDeCapacidad(tx, {
          cuadrillaId: servicio.cuadrillaId,
          servicioId,
          fechas: [aFechaDia(datos.fecha)],
          capacidad: await this.parametros.numero('CAPACIDAD_CUADRILLA_DIA', tx),
        })),
      );
    }

    const { count } = await tx.servicioDia.updateMany({
      where: { id: dia.id, estado: 'PROGRAMADO' },
      data: { estado: 'REPROGRAMADO', motivoId: datos.motivoId },
    });
    if (count === 0) throw new ConflictException('El día cambió mientras se reprogramaba');
    const nuevo = await tx.servicioDia.create({
      data: {
        servicioId,
        numero: dia.numero,
        fecha: aFechaDia(datos.fecha),
        horaInicio,
        horaFin,
        horasEstimadas: horas,
        reprogramadoDeId: dia.id,
        motivoId: datos.motivoId,
        creadoPorId: autor.id,
      },
      select: { id: true },
    });
    await tx.servicio.update({
      where: { id: servicioId },
      data: { estado: 'REPROGRAMADO', reprogramaciones: { increment: 1 } },
    });
    await sincronizarResumen(tx, servicioId);

    const antes = { fechaProgramada: aDia(dia.fecha), dia: dia.numero, horaInicio: dia.horaInicio };
    const despues = {
      fechaProgramada: datos.fecha,
      horaInicio,
      ...(advertencias.length && { advertencias }),
    };
    await tx.historialServicio.create({
      data: {
        servicioId,
        tipo: 'REPROGRAMACION',
        motivoId: datos.motivoId,
        comentario: [datos.comentario, ...advertencias].filter(Boolean).join('. ') || null,
        antes,
        despues,
        usuarioId: autor.id,
      },
    });
    await this.bitacora.registrar(
      {
        entidad: 'Servicio',
        entidadId: servicioId,
        accion: 'REPROGRAMACION',
        antes: { ...antes, diaId: dia.id },
        despues: { ...despues, diaId: nuevo.id },
        motivo: datos.comentario ?? null,
        usuarioId: autor.id,
      },
      tx,
    );
    return {
      dia: await tx.servicioDia.findUniqueOrThrow({
        where: { id: nuevo.id },
        select: seleccionDia,
      }),
      advertencias,
    };
  }

  /**
   * Anula un día que aún no empieza (no se borra: queda con su motivo). Si con eso ya no quedan
   * días por trabajar y hay días ejecutados, el servicio se culmina con el cierre del último día
   * (empieza el reloj de 12 h). No se anula el único día del plan: para eso se quita la
   * programación.
   */
  async anularDia(servicioId: number, diaId: number, datos: AnularDia, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      const servicio = await tx.servicio.findUnique({
        where: { id: servicioId },
        select: { id: true, baseId: true, estado: true, anuladoEn: true, inicioReal: true },
      });
      if (!servicio) throw new NotFoundException('No se encontró el servicio');
      exigirBase(autor, servicio.baseId);
      if (servicio.anuladoEn) throw new ConflictException('El servicio está anulado');
      if (servicio.estado === 'EJECUTADO' || servicio.estado === 'CANCELADO') {
        throw new ConflictException(
          `No se pueden anular días de un servicio ${servicio.estado.toLowerCase()}`,
        );
      }
      const dia = await this.diaDelServicio(tx, servicioId, diaId);
      if (dia.estado !== 'PROGRAMADO') {
        throw new ConflictException(
          dia.estado === 'EN_CURSO' || dia.estado === 'EJECUTADO'
            ? 'El día ya empezó: no se puede anular'
            : 'El día ya no está vigente',
        );
      }
      const otros = await tx.servicioDia.findMany({
        where: { servicioId, estado: { in: DIAS_VIGENTES }, id: { not: dia.id } },
        select: { estado: true, finReal: true },
      });
      if (otros.length === 0) {
        throw new ConflictException(
          'Es el único día del servicio: para dejarlo sin fecha, quita la programación',
        );
      }
      await tx.servicioDia.update({
        where: { id: dia.id },
        data: { estado: 'ANULADO', anuladoEn: new Date(), motivoAnulacion: datos.motivo },
      });
      await sincronizarResumen(tx, servicioId);

      // Sin días por trabajar: el servicio queda culminado con el cierre del último día.
      const quedanPendientes = otros.some((d) => DIAS_PENDIENTES.includes(d.estado));
      let culminadoEn: Date | null = null;
      if (!quedanPendientes) {
        culminadoEn = new Date(
          Math.max(...otros.map((d) => d.finReal?.getTime() ?? 0).filter((t) => t > 0)),
        );
        if (!Number.isFinite(culminadoEn.getTime())) culminadoEn = new Date();
        await tx.servicio.update({
          where: { id: servicioId },
          data: { estado: 'EJECUTADO', culminadoEn, culminadoPorId: autor.id },
        });
      }
      await tx.historialServicio.create({
        data: {
          servicioId,
          tipo: culminadoEn ? 'CULMINACION' : 'PROGRAMACION',
          comentario: culminadoEn
            ? `Día ${diaCorto(dia.fecha)} anulado: ${datos.motivo}. No quedan días por trabajar: el servicio se culmina con el cierre del último día`
            : `Día ${diaCorto(dia.fecha)} anulado: ${datos.motivo}`,
          antes: { diaAnulado: aDia(dia.fecha), estado: servicio.estado },
          despues: culminadoEn
            ? { estado: 'EJECUTADO', culminadoEn: culminadoEn.toISOString() }
            : { estado: servicio.estado },
          usuarioId: autor.id,
        },
      });
      await this.bitacora.registrar(
        {
          entidad: 'ServicioDia',
          entidadId: dia.id,
          accion: 'ANULAR',
          antes: { servicioId, fecha: aDia(dia.fecha), estado: dia.estado },
          despues: { estado: 'ANULADO', servicioCulminado: culminadoEn !== null },
          motivo: datos.motivo,
          usuarioId: autor.id,
        },
        tx,
      );
      return tx.servicioDia.findUniqueOrThrow({ where: { id: dia.id }, select: seleccionDia });
    });
  }

  // ───────────── Agenda ─────────────

  /**
   * Días programados en el rango, para el Gantt, la nota diaria y los formatos: un elemento por
   * día (programado, en curso o ejecutado) con el resumen del servicio, su número dentro del plan
   * («2/4») y la ejecución real del día.
   */
  async agenda(filtro: FiltroAgenda, usuario: UsuarioSesion) {
    if (filtro.desde > filtro.hasta) {
      throw new BadRequestException('«desde» no puede ser posterior a «hasta»');
    }
    const dias = await this.prisma.servicioDia.findMany({
      where: {
        fecha: { gte: filtro.desde, lte: filtro.hasta },
        estado: { in: DIAS_VIGENTES },
        servicio: {
          AND: [
            filtroBase(usuario),
            { baseId: filtro.baseId, cuadrillaId: filtro.cuadrillaId ?? { not: null } },
            { anuladoEn: null },
          ],
        },
      },
      select: {
        id: true,
        numero: true,
        fecha: true,
        horaInicio: true,
        horaFin: true,
        horasEstimadas: true,
        estado: true,
        inicioReal: true,
        finReal: true,
        servicio: {
          select: {
            ...seleccionServicio,
            _count: { select: { dias: { where: { estado: { in: DIAS_VIGENTES } } } } },
          },
        },
      },
      // A igual hora, Alta primero (el enum va de Baja a Alta) y los sin prioridad al final.
      orderBy: [
        { fecha: 'asc' },
        { servicio: { cuadrillaId: 'asc' } },
        { horaInicio: 'asc' },
        { servicio: { prioridad: { sort: 'desc', nulls: 'last' } } },
        { servicioId: 'asc' },
      ],
    });
    return dias.map(({ servicio, ...dia }) => {
      const { _count, ...resumen } = servicio;
      return {
        ...resumen,
        // Del día: fecha, horario y ejecución real (el Gantt dibuja una barra por día).
        fechaProgramada: dia.fecha,
        horaProgramada: dia.horaInicio,
        horaFin: dia.horaFin,
        duracionHoras: dia.horasEstimadas,
        inicioReal: dia.inicioReal,
        culminadoEn: dia.finReal,
        dia: { id: dia.id, numero: dia.numero, total: _count.dias, estado: dia.estado },
        // Del servicio, por si se necesita el plan completo.
        servicioInicioReal: resumen.inicioReal,
        servicioCulminadoEn: resumen.culminadoEn,
      };
    });
  }

  // ───────────── Apoyo ─────────────

  private diasDelServicio(tx: Tx, servicioId: number) {
    return tx.servicioDia.findMany({
      where: { servicioId, estado: { in: DIAS_VIGENTES } },
      select: seleccionDia,
      orderBy: [{ fecha: 'asc' }, { id: 'asc' }],
    });
  }

  private async diaDelServicio(tx: Tx, servicioId: number, diaId: number) {
    const dia = await tx.servicioDia.findUnique({
      where: { id: diaId },
      select: {
        id: true,
        servicioId: true,
        numero: true,
        fecha: true,
        horaInicio: true,
        horaFin: true,
        horasEstimadas: true,
        estado: true,
      },
    });
    if (!dia || dia.servicioId !== servicioId) {
      throw new NotFoundException('No se encontró el día en el servicio');
    }
    return dia;
  }

  /**
   * Fecha de un día que se reprograma o agrega: no antes de la asignación ni en un día que el
   * plan ya tiene (400). Si pasa la fecha límite, devuelve la advertencia.
   */
  private async validarFechaNueva(
    tx: Tx,
    servicio: ServicioProgramable,
    fecha: string,
    excluirDiaId?: number,
  ): Promise<string[]> {
    const ocupadas = await tx.servicioDia.findMany({
      where: {
        servicioId: servicio.id,
        estado: { in: DIAS_VIGENTES },
        ...(excluirDiaId !== undefined && { id: { not: excluirDiaId } }),
      },
      select: { fecha: true },
    });
    const { errores, advertencias } = validarCambioDeDia({
      fecha,
      fechaAsignacion: aDia(servicio.fechaAsignacion),
      fechaLimite: servicio.fechaLimite ? aDia(servicio.fechaLimite) : null,
      ocupadas: ocupadas.map((d) => aDia(d.fecha)),
    });
    if (errores.length > 0) throw errorDeValidacion(errores);
    return advertencias;
  }

  /** Aviso si algún horario cae fuera del horario contractual (configurado en parámetros). */
  private async avisosDeHorario(
    dias: { horaInicio: string; horaFin: string }[],
    tx: Tx,
  ): Promise<string[]> {
    return (await this.algunoFueraDeHorario(dias, tx))
      ? ['El horario está fuera del horario contractual: coordínalo con el cliente']
      : [];
  }

  /** `true` si algún día empieza antes o termina después del horario contractual. */
  private async algunoFueraDeHorario(
    dias: { horaInicio: string; horaFin: string }[],
    tx: Tx,
  ): Promise<boolean> {
    const inicio = await this.parametros.texto('HORA_INICIO_CONTRACTUAL', tx);
    const fin = await this.parametros.texto('HORA_FIN_CONTRACTUAL', tx);
    return dias.some((d) => d.horaInicio < inicio || d.horaFin > fin);
  }
}
