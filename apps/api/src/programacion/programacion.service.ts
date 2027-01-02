import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  armarDatosNota,
  choquesDeHorario,
  diaCorto as diaCortoTexto,
  erroresDeTurnos,
  erroresDelDia,
  type IntegranteDia,
  leerTurnos,
  type NivelEscalamiento,
  evaluarRiesgoReprogramacion,
  nivelEscalamiento,
  type ReprogramacionConCausa,
  type RiesgoReprogramacion,
  personalPorDia,
  rangoAlReprogramar,
  type RangoTentativo,
  resumenTurnos,
  type Turno,
  turnosDe,
  type UmbralesEscalamiento,
  validarCambioDeDias,
  validarPlan,
} from '@citec/shared';
import { BitacoraService } from '../bitacora/bitacora.service.js';
import { exigirBase, filtroBase, UsuarioSesion } from '../comun/sesion.js';
import { Prisma } from '../generated/prisma/client.js';
import { NotificacionesService } from '../notificaciones/notificaciones.service.js';
import { ParametrosService } from '../parametros/parametros.module.js';
import { evaluarHabilitacion, hoyEnPeru } from '../personal/habilitacion.js';
import { PrismaService, Tx } from '../prisma/prisma.service.js';
import { aDia } from '../tarifario/utiles.js';
import {
  AgregarDia,
  AnularDia,
  Desprogramar,
  DiaReprogramado,
  EditarPersonalDia,
  FiltroAgenda,
  FiltroDisponibilidad,
  Programar,
  ReprogramarDia,
} from './esquemas.js';
import {
  anularPersonalDeDias,
  asignarPersonal,
  bloquearPersonas,
  integrantesDeDia,
  integrantesDePlantilla,
  ocupacionesDe,
  presentarPersonal,
  seleccionPersonalDia,
  supervisoresPorBase,
} from './personal.js';
import {
  avisosDeCapacidad,
  exigirCuadrilla,
  exigirVehiculo,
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
  cuadrillaArmada: true,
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
  turnos: true,
  cuadrillaId: true,
  cuadrilla: { select: { id: true, codigo: true, nombre: true } },
  // REQ-087: cuadrilla armada y vehículo elegido al programar.
  armada: true,
  vehiculo: { select: { id: true, placa: true, marca: true, modelo: true } },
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
  personal: seleccionPersonalDia,
} as const satisfies Prisma.ServicioDiaSelect;

type DiaFila = Prisma.ServicioDiaGetPayload<{ select: typeof seleccionDia }>;

/** Día con su personal asignado en la forma pública (REQ-059). */
function presentarDia({ personal, turnos, ...dia }: DiaFila) {
  return {
    ...dia,
    // REQ-080: siempre la lista de turnos, aunque el día tenga uno solo.
    turnos: turnosDe({ ...dia, turnos: leerTurnos(turnos) }),
    personal: presentarPersonal(personal),
  };
}

/**
 * Horario de un día a partir de sus turnos (REQ-080): empieza con el primero, termina con el
 * último y las horas estimadas son la suma de los turnos. La lista solo se guarda si son varios.
 */
function horarioDelDia(dia: { horaInicio: string; horaFin: string; turnos?: Turno[] | null }) {
  const turnos = turnosDe(dia);
  const errores = erroresDeTurnos(turnos);
  const resumen = resumenTurnos(turnos);
  return {
    errores,
    turnos,
    horaInicio: resumen.horaInicio ?? dia.horaInicio,
    horaFin: resumen.horaFin ?? dia.horaFin,
    horasEstimadas: resumen.horas,
    /** Para guardar: `undefined` deja la columna en nulo (un solo turno). */
    guardar: turnos.length > 1 ? turnos : undefined,
  };
}

/** Motivo, acción y comentario de una reprogramación: son los mismos para todos sus días. */
type DatosReprogramacion = Pick<ReprogramarDia, 'motivoId' | 'accionTomada' | 'comentario'>;
/** Nueva fecha (y, si cambian, horario, cuadrilla o personal) de un día pendiente. */
type CambioDeDia = Omit<ReprogramarDia, keyof DatosReprogramacion> & { diaId: number };

const mayuscula = (texto: string) => texto.charAt(0).toUpperCase() + texto.slice(1);

/** `AAAA-MM-DD` → `Date` a medianoche UTC (columnas `date`). */
const aFechaDia = (texto: string) => new Date(`${texto}T00:00:00.000Z`);
/** `AAAA-MM-DDTHH:mm` de Lima → instante. Lima no tiene horario de verano: UTC−5. */
const aInstanteLima = (texto: string) => new Date(`${texto}:00-05:00`);
/** Instante → `AAAA-MM-DDTHH:mm` de Lima. Inversa de `aInstanteLima`. */
const aTextoLima = (instante: Date) =>
  new Date(instante.getTime() - 5 * 3_600_000).toISOString().slice(0, 16);
const diaCorto = (fecha: Date) => {
  const texto = aDia(fecha);
  return `${texto.slice(8, 10)}/${texto.slice(5, 7)}`;
};

/**
 * Las transacciones que asignan personal esperan el bloqueo de cada persona (REQ-059): con varias
 * programaciones a la vez, el tope de 5 s por defecto se queda corto.
 */
export const OPCIONES_PERSONAL = { timeout: 20_000, maxWait: 10_000 };

/** Aviso que queda en el historial al alcanzar un nivel de escalamiento (REQ-064). */
const AVISO_ESCALAMIENTO: Record<NivelEscalamiento, string> = {
  SUPERVISOR_SOLGAS: 'se escala al supervisor de Solgas',
  GERENCIA: 'se escala a Gerencia',
};

function errorDeValidacion(errores: string[], campo = 'dias'): BadRequestException {
  return new BadRequestException({
    statusCode: 400,
    message: errores.join('. '),
    errores: errores.map((mensaje) => ({ campo, mensaje })),
  });
}

@Injectable()
export class ProgramacionService {
  private readonly logger = new Logger(ProgramacionService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly bitacora: BitacoraService,
    private readonly parametros: ParametrosService,
    private readonly notificaciones: NotificacionesService,
  ) {}

  /**
   * Capacidad diaria de la cuadrilla (REQ-065): la suya o, si no la tiene, el parámetro
   * «Servicios por cuadrilla por día». Superarla se avisa, no se bloquea.
   */
  async capacidadDe(tx: Tx, cuadrillaId: number): Promise<Prisma.Decimal> {
    const cuadrilla = await tx.cuadrilla.findUnique({
      where: { id: cuadrillaId },
      select: { capacidadDia: true },
    });
    return cuadrilla?.capacidadDia != null
      ? new Prisma.Decimal(cuadrilla.capacidadDia)
      : this.parametros.numero('CAPACIDAD_CUADRILLA_DIA', tx);
  }

  /** Umbrales de escalamiento de las reprogramaciones (parámetros, REQ-064). */
  async umbralesEscalamiento(tx?: Tx): Promise<UmbralesEscalamiento> {
    const [supervisor, gerencia] = await Promise.all([
      this.parametros.numero('ESCALAR_SUPERVISOR_DESDE', tx),
      this.parametros.numero('ESCALAR_GERENCIA_DESDE', tx),
    ]);
    return { supervisor: supervisor.toNumber(), gerencia: gerencia.toNumber() };
  }

  /**
   * Riesgo de reprogramación de cada instalación indicada (REQ-114), con las reprogramaciones de
   * todos sus servicios no anulados. Solo devuelve las que tienen riesgo.
   */
  async riesgosDeReprogramacion(
    instalacionIds: number[],
  ): Promise<Map<number, RiesgoReprogramacion>> {
    const riesgos = new Map<number, RiesgoReprogramacion>();
    if (instalacionIds.length === 0) return riesgos;
    const desde = (await this.parametros.numero('RIESGO_REPROGRAMACIONES_DESDE')).toNumber();
    const entradas = await this.prisma.historialServicio.findMany({
      where: {
        tipo: 'REPROGRAMACION',
        servicio: { instalacionId: { in: [...new Set(instalacionIds)] }, anuladoEn: null },
      },
      select: {
        motivo: { select: { id: true, nombre: true } },
        servicio: { select: { instalacionId: true } },
      },
    });
    const porInstalacion = new Map<number, ReprogramacionConCausa[]>();
    for (const { motivo, servicio } of entradas) {
      const lista = porInstalacion.get(servicio.instalacionId) ?? [];
      lista.push({ motivo });
      porInstalacion.set(servicio.instalacionId, lista);
    }
    for (const [instalacionId, lista] of porInstalacion) {
      const riesgo = evaluarRiesgoReprogramacion(lista, desde);
      if (riesgo) riesgos.set(instalacionId, riesgo);
    }
    return riesgos;
  }

  /**
   * Avisa por correo el escalamiento que alcanzó una reprogramación (REQ-064). Se llama después de
   * confirmar la transacción: un problema con el correo no deshace la reprogramación (queda en el
   * registro de notificaciones o en el log).
   */
  async avisarEscalamiento(servicioId: number, nivel: NivelEscalamiento | null) {
    if (nivel === null) return;
    try {
      await this.notificaciones.avisarEscalamiento(servicioId, nivel);
    } catch (error) {
      this.logger.error(
        `No se pudo registrar el aviso de escalamiento del servicio ${servicioId}: ${String(error)}`,
      );
    }
  }

  // ───────────── Programar (REQ-057) ─────────────

  /**
   * Programa el servicio por días: cuadrilla, inicio y fin tentativos, cantidad de días y los
   * días elegidos desde la asignación (la fecha límite solo se avisa, REQ-136). Exige la prevalorización
   * (regla R1) y la homologación concluida (REQ-056), avisa si la cuadrilla supera su capacidad
   * diaria y marca como coordinado con el cliente el trabajo fuera del horario contractual.
   *
   * Si el servicio ya tenía días sin empezar, se reemplazan (se anulan con motivo); si alguno
   * ya empezó, se usa reprogramar o agregar día.
   */
  async programar(
    servicioId: number,
    datos: Programar,
    autor: UsuarioSesion,
    /** REQ-115: al confirmar el plan semanal no se reemplaza lo que otra persona ya programó. */
    { soloSinProgramar = false }: { soloSinProgramar?: boolean } = {},
  ) {
    return this.prisma.$transaction(async (tx) => {
      const servicio = await validarProgramable(tx, servicioId, autor, 'programar');
      if (soloSinProgramar && servicio.estado !== 'PENDIENTE') {
        throw new ConflictException(
          'Ya no está pendiente: alguien lo programó. Actualiza la propuesta',
        );
      }
      // REQ-080: cada día tiene una cuadrilla; sin indicarla, la del servicio. REQ-087: `null` es
      // una cuadrilla armada (el personal elegido es la cuadrilla de ese día).
      const cuadrillaDe = (dia: { cuadrillaId?: number | null }): number | null =>
        dia.cuadrillaId !== undefined ? dia.cuadrillaId : (datos.cuadrillaId ?? null);
      const cuadrillaIds = [
        ...new Set(datos.dias.map(cuadrillaDe).filter((id): id is number => id !== null)),
      ];
      for (const cuadrillaId of cuadrillaIds) {
        await exigirCuadrilla(tx, cuadrillaId, servicio.baseId);
      }
      const vehiculoId = datos.vehiculoId ?? null;
      if (vehiculoId !== null) await exigirVehiculo(tx, vehiculoId);

      const { errores, advertencias } = validarPlan({
        fechaAsignacion: aDia(servicio.fechaAsignacion),
        fechaLimite: servicio.fechaLimite ? aDia(servicio.fechaLimite) : null,
        inicioTentativo: datos.inicioTentativo,
        finTentativo: datos.finTentativo,
        diasRequeridos: datos.diasRequeridos,
        dias: datos.dias,
      });
      if (errores.length > 0) throw errorDeValidacion(errores);
      // REQ-059: el personal elegido se reparte entre los días (cada día con un líder). REQ-087:
      // un día puede traer su propio personal; los demás usan el general.
      const conPersonalPropio = datos.dias.filter((d) => d.personal !== undefined);
      const sinPersonalPropio = datos.dias.filter((d) => d.personal === undefined);
      const general =
        datos.personal && sinPersonalPropio.length > 0
          ? personalPorDia(
              datos.personal,
              sinPersonalPropio.map((d) => d.fecha),
            )
          : null;
      const erroresPersonal = [
        ...(general?.errores ?? []),
        ...conPersonalPropio.flatMap((d) => [
          ...(new Set(d.personal!.map((i) => i.personaId)).size < d.personal!.length
            ? ['Una persona está repetida en el personal']
            : []),
          ...erroresDelDia(d.personal!, d.fecha),
        ]),
      ];
      if (erroresPersonal.length > 0) {
        throw errorDeValidacion([...new Set(erroresPersonal)], 'personal');
      }
      /** Personal elegido por fecha; un día que no está aquí toma la plantilla de su cuadrilla. */
      const elegidoPorFecha = new Map<string, IntegranteDia[]>([
        ...Object.entries(general?.porFecha ?? {}),
        ...conPersonalPropio.map((d) => [d.fecha, d.personal!] as [string, IntegranteDia[]]),
      ]);
      const armadaSinPersonal = datos.dias.find(
        (d) => cuadrillaDe(d) === null && !elegidoPorFecha.has(d.fecha),
      );
      if (armadaSinPersonal) {
        throw errorDeValidacion(
          ['Elige el personal: sin una cuadrilla, las personas elegidas forman la cuadrilla'],
          'personal',
        );
      }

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

      const dias = [...datos.dias]
        .sort((a, b) => a.fecha.localeCompare(b.fecha))
        .map((dia) => ({ ...dia, ...horarioDelDia(dia), cuadrillaId: cuadrillaDe(dia) }));
      const fueraDeHorario = await this.algunoFueraDeHorario(dias, tx);
      // Sin indicarlo, vale lo que ya confirmó el cliente (REQ-117).
      const yaCoordinado = datos.coordinadoConCliente ?? servicio.coordinadoConCliente;
      const coordinadoConCliente = yaCoordinado || fueraDeHorario;
      if (fueraDeHorario && !yaCoordinado) {
        advertencias.push(
          'Hay horas fuera del horario contractual: se marcó como coordinado con el cliente',
        );
      }
      // La capacidad se revisa por cuadrilla, en los días que trabaja cada una (una cuadrilla
      // armada no tiene capacidad en servicios: la limita su propio personal).
      for (const cuadrillaId of cuadrillaIds) {
        const fechas = dias.filter((d) => d.cuadrillaId === cuadrillaId).map((d) => d.fecha);
        advertencias.push(
          ...(await avisosDeCapacidad(tx, {
            cuadrillaId,
            servicioId,
            fechas: fechas.map(aFechaDia),
            capacidad: await this.capacidadDe(tx, cuadrillaId),
          })),
        );
      }

      await tx.servicioDia.createMany({
        data: dias.map((dia, indice) => ({
          servicioId,
          numero: indice + 1,
          fecha: aFechaDia(dia.fecha),
          horaInicio: dia.horaInicio,
          horaFin: dia.horaFin,
          horasEstimadas: dia.horasEstimadas,
          turnos: dia.guardar,
          cuadrillaId: dia.cuadrillaId,
          armada: dia.cuadrillaId === null,
          vehiculoId,
          creadoPorId: autor.id,
        })),
      });
      const nuevos = await tx.servicioDia.findMany({
        where: { servicioId, estado: 'PROGRAMADO' },
        select: {
          id: true,
          fecha: true,
          horaInicio: true,
          horaFin: true,
          turnos: true,
          cuadrillaId: true,
        },
      });
      // Sin personal elegido, la plantilla de la cuadrilla de cada día (quien no esté libre se
      // omite). El personal elegido es estricto: si alguien no puede ir, no se programa.
      const destino = nuevos.map((d) => ({
        ...d,
        fecha: aDia(d.fecha),
        turnos: leerTurnos(d.turnos),
      }));
      const conElegido = destino.filter((d) => elegidoPorFecha.has(d.fecha));
      const conPlantilla = destino.filter((d) => !elegidoPorFecha.has(d.fecha));
      if (conElegido.length > 0) {
        advertencias.push(
          ...(await asignarPersonal(tx, {
            servicioId,
            baseServicioId: servicio.baseId,
            dias: conElegido,
            porDia: new Map(conElegido.map((d) => [d.id, elegidoPorFecha.get(d.fecha)!])),
            estricto: true,
            autorId: autor.id,
          })),
        );
      }
      if (conPlantilla.length > 0) {
        const plantillas = new Map<number, IntegranteDia[]>();
        for (const cuadrillaId of new Set(conPlantilla.map((d) => d.cuadrillaId!))) {
          plantillas.set(cuadrillaId, await integrantesDePlantilla(tx, cuadrillaId));
        }
        advertencias.push(
          ...(await asignarPersonal(tx, {
            servicioId,
            baseServicioId: servicio.baseId,
            dias: conPlantilla,
            porDia: new Map(conPlantilla.map((d) => [d.id, plantillas.get(d.cuadrillaId!) ?? []])),
            estricto: false,
            autorId: autor.id,
          })),
        );
      }
      await tx.servicio.update({
        where: { id: servicioId },
        data: {
          // La del primer día; `sincronizarResumen` la mantiene al avanzar el plan.
          cuadrillaId: dias[0]!.cuadrillaId,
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
        cuadrillaId: dias[0]!.cuadrillaId,
        fechaProgramada: dias[0]!.fecha,
        dias: dias.map((d) => d.fecha),
        ...((cuadrillaIds.length > 1 ||
          (cuadrillaIds.length === 1 && dias.some((d) => d.cuadrillaId === null))) && {
          cuadrillasPorDia: Object.fromEntries(dias.map((d) => [d.fecha, d.cuadrillaId])),
        }),
        ...(dias.some((d) => d.cuadrillaId === null) && { cuadrillaArmada: true }),
        ...(vehiculoId !== null && { vehiculoId }),
        ...(dias.some((d) => d.guardar) && {
          turnos: Object.fromEntries(dias.filter((d) => d.guardar).map((d) => [d.fecha, d.turnos])),
        }),
        inicioTentativo: datos.inicioTentativo,
        finTentativo: datos.finTentativo,
        personal:
          elegidoPorFecha.size === 0
            ? 'plantilla de la cuadrilla'
            : conPersonalPropio.length > 0
              ? Object.fromEntries(
                  [...elegidoPorFecha].map(([fecha, lista]) => [
                    fecha,
                    lista.map((i) => ({ personaId: i.personaId, esLider: i.esLider })),
                  ]),
                )
              : datos.personal,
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
    }, OPCIONES_PERSONAL);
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
    const dias = await this.prisma.servicioDia.findMany({
      where: { servicioId },
      select: seleccionDia,
      orderBy: [{ fecha: 'asc' }, { id: 'asc' }],
    });
    return dias.map(presentarDia);
  }

  /**
   * Agrega un día al plan de un servicio ya programado (por ejemplo, el trabajo necesita un día
   * más). Lleva motivo; no cuenta como reprogramación. Puede pasar la fecha límite con
   * advertencia, igual que reprogramar un día.
   */
  async agregarDia(servicioId: number, datos: AgregarDia, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      const servicio = await validarProgramable(tx, servicioId, autor, 'agregar días a');
      const ultimo = await tx.servicioDia.findFirst({
        where: { servicioId, estado: { in: DIAS_VIGENTES } },
        orderBy: [{ fecha: 'desc' }, { id: 'desc' }],
        select: { id: true, cuadrillaId: true, armada: true, vehiculoId: true },
      });
      // REQ-087: un servicio con cuadrilla armada no tiene cuadrilla del maestro, pero sí días.
      if (servicio.cuadrillaId === null && !servicio.cuadrillaArmada) {
        throw new ConflictException('El servicio no está programado: prográmalo primero');
      }
      const horario = horarioDelDia(datos);
      if (horario.errores.length > 0) throw errorDeValidacion(horario.errores.map(mayuscula));
      // REQ-080: el día puede ir con otra cuadrilla; sin indicarla, la del último día del plan
      // (REQ-087: que puede ser una cuadrilla armada).
      const anterior = ultimo
        ? (ultimo.cuadrillaId ?? (ultimo.armada ? null : servicio.cuadrillaId))
        : servicio.cuadrillaId;
      const cuadrillaId = datos.cuadrillaId !== undefined ? datos.cuadrillaId : anterior;
      if (datos.cuadrillaId != null) {
        await exigirCuadrilla(tx, datos.cuadrillaId, servicio.baseId);
      }
      const advertencias = await this.validarFechasNuevas(tx, servicio, [datos.fecha]);
      advertencias.push(...(await this.avisosDeHorario([horario], tx)));
      if (cuadrillaId !== null) {
        advertencias.push(
          ...(await avisosDeCapacidad(tx, {
            cuadrillaId,
            servicioId,
            fechas: [aFechaDia(datos.fecha)],
            capacidad: await this.capacidadDe(tx, cuadrillaId),
          })),
        );
      }
      // REQ-059: sin personal indicado, el del último día del plan (o la plantilla).
      const errorPersonal = datos.personal ? erroresDelDia(datos.personal, datos.fecha) : [];
      if (errorPersonal.length > 0) throw errorDeValidacion(errorPersonal, 'personal');
      const integrantes =
        datos.personal ??
        // Con otra cuadrilla, su plantilla; con la misma, el personal del último día.
        (cuadrillaId !== null && cuadrillaId !== anterior
          ? await integrantesDePlantilla(tx, cuadrillaId)
          : await this.personalPorDefecto(tx, ultimo?.id ?? null, cuadrillaId));
      const dia = await tx.servicioDia.create({
        data: {
          servicioId,
          numero: 0, // lo fija sincronizarResumen
          fecha: aFechaDia(datos.fecha),
          horaInicio: horario.horaInicio,
          horaFin: horario.horaFin,
          horasEstimadas: horario.horasEstimadas,
          turnos: horario.guardar,
          cuadrillaId,
          armada: cuadrillaId === null,
          vehiculoId: ultimo?.vehiculoId ?? null,
          creadoPorId: autor.id,
        },
        select: { id: true },
      });
      advertencias.push(
        ...(await asignarPersonal(tx, {
          servicioId,
          baseServicioId: servicio.baseId,
          dias: [
            {
              id: dia.id,
              fecha: datos.fecha,
              horaInicio: horario.horaInicio,
              horaFin: horario.horaFin,
              turnos: horario.turnos,
            },
          ],
          porDia: new Map([[dia.id, integrantes]]),
          estricto: datos.personal !== undefined,
          autorId: autor.id,
        })),
      );
      await sincronizarResumen(tx, servicioId);
      const despues = {
        fecha: datos.fecha,
        horaInicio: horario.horaInicio,
        horaFin: horario.horaFin,
        cuadrillaId,
        ...(horario.guardar && { turnos: horario.turnos }),
      };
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
        dia: presentarDia(
          await tx.servicioDia.findUniqueOrThrow({ where: { id: dia.id }, select: seleccionDia }),
        ),
        advertencias,
      };
    }, OPCIONES_PERSONAL);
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
    const { motivoId, accionTomada, comentario, ...cambio } = datos;
    const { dias, ...resultado } = await this.prisma.$transaction(
      (tx) =>
        this.reprogramarDiasEnTx(
          tx,
          servicioId,
          [{ ...cambio, diaId }],
          { motivoId, accionTomada, comentario },
          autor,
        ),
      OPCIONES_PERSONAL,
    );
    await this.avisarEscalamiento(servicioId, resultado.escalamiento);
    return { dia: dias[0]!, ...resultado };
  }

  /**
   * Reprogramación del servicio (bolsa y ficha). Con `dias` (REQ-161) mueve los que se indiquen,
   * todos en una sola reprogramación; solo con `fecha`, el primer día que aún no empieza.
   */
  async reprogramarServicio(
    tx: Tx,
    servicioId: number,
    datos: DatosReprogramacion & { dias?: DiaReprogramado[]; fecha?: string },
    autor: UsuarioSesion,
  ) {
    const { dias, fecha, ...comunes } = datos;
    const servicio = await validarProgramable(tx, servicioId, autor, 'reprogramar');
    const primero = await tx.servicioDia.findFirst({
      where: { servicioId, estado: 'PROGRAMADO' },
      orderBy: [{ fecha: 'asc' }, { id: 'asc' }],
      select: { id: true },
    });
    if (!primero) {
      throw new ConflictException(
        servicio.cuadrillaId === null &&
          !servicio.cuadrillaArmada &&
          servicio.fechaProgramada === null
          ? 'El servicio no está programado: prográmalo primero'
          : 'El servicio no tiene días por empezar para reprogramar',
      );
    }
    const cambios = dias ?? (fecha !== undefined ? [{ diaId: primero.id, fecha }] : []);
    return this.reprogramarDiasEnTx(tx, servicioId, cambios, comunes, autor, servicio);
  }

  /**
   * Mueve uno o varios días pendientes en una sola reprogramación (REQ-161): todos o ninguno. Los
   * días que se mueven se liberan antes de crear los nuevos, para que el plan se pueda correr a
   * fechas que otro de sus días deja libres.
   */
  private async reprogramarDiasEnTx(
    tx: Tx,
    servicioId: number,
    cambios: CambioDeDia[],
    datos: DatosReprogramacion,
    autor: UsuarioSesion,
    validado?: ServicioProgramable,
  ) {
    const servicio = validado ?? (await validarProgramable(tx, servicioId, autor, 'reprogramar'));
    await exigirMotivo(tx, datos.motivoId, 'MOTIVO_REPROGRAMACION');
    if (cambios.length === 0) throw errorDeValidacion(['Indica qué días se reprograman']);
    if (new Set(cambios.map((c) => c.diaId)).size !== cambios.length) {
      throw errorDeValidacion(['Un día está repetido en la reprogramación']);
    }

    const movidos = [];
    for (const cambio of cambios) {
      movidos.push(await this.prepararCambioDeDia(tx, servicio, cambio));
    }
    // En el orden del plan: la primera fecha que se mueve es la que resume el historial.
    movidos.sort((a, b) => a.dia.fecha.getTime() - b.dia.fecha.getTime() || a.dia.id - b.dia.id);
    const ids = movidos.map((m) => m.dia.id);
    const advertencias = await this.validarFechasNuevas(
      tx,
      servicio,
      movidos.map((m) => m.fecha),
      ids,
    );
    advertencias.push(
      ...(await this.avisosDeHorario(
        movidos.flatMap(({ horaInicio, horaFin }) =>
          horaInicio && horaFin ? [{ horaInicio, horaFin }] : [],
        ),
        tx,
      )),
    );
    const cuadrillas = new Set(movidos.flatMap((m) => m.cuadrillaId ?? []));
    for (const cuadrillaId of cuadrillas) {
      advertencias.push(
        ...(await avisosDeCapacidad(tx, {
          cuadrillaId,
          servicioId,
          fechas: movidos
            .filter((m) => m.cuadrillaId === cuadrillaId)
            .map((m) => aFechaDia(m.fecha)),
          capacidad: await this.capacidadDe(tx, cuadrillaId),
        })),
      );
    }

    const rango = await this.rangoTrasReprogramar(tx, servicio, movidos);
    const { count } = await tx.servicioDia.updateMany({
      where: { id: { in: ids }, estado: 'PROGRAMADO' },
      data: { estado: 'REPROGRAMADO', motivoId: datos.motivoId },
    });
    if (count !== ids.length) throw new ConflictException('El día cambió mientras se reprogramaba');
    const nuevos: number[] = [];
    for (const { dia, fecha, horario, ...plan } of movidos) {
      await anularPersonalDeDias(tx, [dia.id], `Día reprogramado al ${diaCortoTexto(fecha)}`);
      const { id } = await tx.servicioDia.create({
        data: {
          servicioId,
          numero: dia.numero,
          fecha: aFechaDia(fecha),
          horaInicio: plan.horaInicio,
          horaFin: plan.horaFin,
          horasEstimadas: plan.horas,
          turnos: horario?.guardar,
          cuadrillaId: plan.cuadrillaId,
          armada: plan.cuadrillaId === null,
          vehiculoId: dia.vehiculoId,
          reprogramadoDeId: dia.id,
          motivoId: datos.motivoId,
          creadoPorId: autor.id,
        },
        select: { id: true },
      });
      nuevos.push(id);
    }
    advertencias.push(
      ...(await asignarPersonal(tx, {
        servicioId,
        baseServicioId: servicio.baseId,
        dias: movidos.map((m, i) => ({
          id: nuevos[i]!,
          fecha: m.fecha,
          horaInicio: m.horaInicio,
          horaFin: m.horaFin,
          turnos: m.horario?.turnos,
        })),
        porDia: new Map(movidos.map((m, i) => [nuevos[i]!, m.integrantes])),
        estricto: cambios.some((c) => c.personal !== undefined),
        autorId: autor.id,
      })),
    );
    const { reprogramaciones } = await tx.servicio.update({
      where: { id: servicioId },
      data: {
        estado: 'REPROGRAMADO',
        reprogramaciones: { increment: 1 },
        ...(rango && {
          inicioTentativo: aInstanteLima(rango.despues.inicio),
          finTentativo: aInstanteLima(rango.despues.fin),
        }),
      },
      select: { reprogramaciones: true },
    });
    await sincronizarResumen(tx, servicioId);

    // REQ-064: escalamiento por cantidad de reprogramaciones (parámetros). Al alcanzar un nivel
    // queda el aviso en el historial; el correo sale al confirmar la transacción.
    const umbrales = await this.umbralesEscalamiento(tx);
    const escalamiento = nivelEscalamiento(reprogramaciones, umbrales);
    if (escalamiento && nivelEscalamiento(reprogramaciones - 1, umbrales) !== escalamiento) {
      advertencias.push(
        `Reprogramación N.º ${reprogramaciones}: ${AVISO_ESCALAMIENTO[escalamiento]} (se avisa por correo)`,
      );
    }

    const primero = movidos[0]!;
    // REQ-161: con varios días, el detalle de cada uno; los reportes siguen leyendo el primero.
    const varios = movidos.length > 1;
    const antes = {
      fechaProgramada: aDia(primero.dia.fecha),
      dia: primero.dia.numero,
      horaInicio: primero.dia.horaInicio,
      ...(varios && {
        dias: movidos.map(({ dia }) => ({
          dia: dia.numero,
          fecha: aDia(dia.fecha),
          horaInicio: dia.horaInicio,
          horaFin: dia.horaFin,
        })),
      }),
      ...(rango && {
        inicioTentativo: rango.antes.inicio,
        finTentativo: rango.antes.fin,
      }),
    };
    const despues = {
      fechaProgramada: primero.fecha,
      horaInicio: primero.horaInicio,
      accionTomada: datos.accionTomada,
      reprogramaciones,
      ...(varios && {
        dias: movidos.map((m) => ({
          dia: m.dia.numero,
          fecha: m.fecha,
          horaInicio: m.horaInicio,
          horaFin: m.horaFin,
        })),
      }),
      ...(rango && {
        inicioTentativo: rango.despues.inicio,
        finTentativo: rango.despues.fin,
      }),
      ...(escalamiento && { escalamiento }),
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
        antes: { ...antes, ...(varios ? { diaIds: ids } : { diaId: ids[0] }) },
        despues: { ...despues, ...(varios ? { diaIds: nuevos } : { diaId: nuevos[0] }) },
        motivo: datos.comentario ?? null,
        usuarioId: autor.id,
      },
      tx,
    );
    const creados = await tx.servicioDia.findMany({
      where: { id: { in: nuevos } },
      select: seleccionDia,
      orderBy: [{ fecha: 'asc' }, { id: 'asc' }],
    });
    return {
      dias: creados.map(presentarDia),
      advertencias,
      /** Nivel de escalamiento del servicio tras esta reprogramación (`null` si no escala). */
      escalamiento,
    };
  }

  /**
   * REQ-161: al reprogramar todos los días que faltan, el inicio y fin tentativos van con ellos.
   * `null` si queda algún día sin mover (el rango sigue siendo el acordado) o si no cambia. Se
   * calcula antes de liberar los días que se mueven. No escribe nada.
   */
  private async rangoTrasReprogramar(
    tx: Tx,
    servicio: ServicioProgramable,
    movidos: readonly {
      dia: { id: number };
      fecha: string;
      horaInicio: string | null;
      horaFin: string | null;
      horario: { turnos: Turno[] } | null;
    }[],
  ): Promise<{ antes: RangoTentativo; despues: RangoTentativo } | null> {
    if (!servicio.inicioTentativo || !servicio.finTentativo) return null;
    const plan = await tx.servicioDia.findMany({
      where: { servicioId: servicio.id, estado: { in: DIAS_VIGENTES } },
      select: {
        id: true,
        estado: true,
        fecha: true,
        horaInicio: true,
        horaFin: true,
        turnos: true,
      },
    });
    const cambios = new Map(movidos.map((m) => [m.dia.id, m]));
    if (plan.some((dia) => dia.estado === 'PROGRAMADO' && !cambios.has(dia.id))) return null;
    const actuales = plan.map((dia) => ({
      id: dia.id,
      fecha: aDia(dia.fecha),
      horaInicio: dia.horaInicio,
      horaFin: dia.horaFin,
      turnos: leerTurnos(dia.turnos),
    }));
    const antes = {
      inicio: aTextoLima(servicio.inicioTentativo),
      fin: aTextoLima(servicio.finTentativo),
    };
    const despues = rangoAlReprogramar(
      antes,
      actuales,
      actuales.map((dia) => {
        const nuevo = cambios.get(dia.id);
        return nuevo
          ? {
              fecha: nuevo.fecha,
              horaInicio: nuevo.horaInicio,
              horaFin: nuevo.horaFin,
              turnos: nuevo.horario?.turnos,
            }
          : dia;
      }),
    );
    if (!despues || (despues.inicio === antes.inicio && despues.fin === antes.fin)) return null;
    return { antes, despues };
  }

  /** Horario, cuadrilla y personal con que queda un día pendiente al moverse. No escribe nada. */
  private async prepararCambioDeDia(tx: Tx, servicio: ServicioProgramable, cambio: CambioDeDia) {
    const dia = await this.diaDelServicio(tx, servicio.id, cambio.diaId);
    if (dia.estado !== 'PROGRAMADO') {
      throw new ConflictException(
        dia.estado === 'EN_CURSO' || dia.estado === 'EJECUTADO'
          ? 'El día ya empezó: no se puede reprogramar'
          : 'El día ya no está vigente: no se puede reprogramar',
      );
    }
    // REQ-080: los turnos indicados; si solo llegan horas, un turno; si no, los del día.
    const turnosNuevos =
      cambio.turnos ??
      (cambio.horaInicio !== undefined || cambio.horaFin !== undefined
        ? null
        : leerTurnos(dia.turnos));
    const inicioBase = cambio.horaInicio ?? dia.horaInicio;
    const finBase = cambio.horaFin ?? dia.horaFin;
    const horario =
      inicioBase && finBase
        ? horarioDelDia({ horaInicio: inicioBase, horaFin: finBase, turnos: turnosNuevos })
        : null;
    if (horario && horario.errores.length > 0) {
      throw errorDeValidacion(horario.errores.map(mayuscula));
    }
    // REQ-087: un día con cuadrilla armada no hereda la cuadrilla del servicio.
    const anterior = dia.cuadrillaId ?? (dia.armada ? null : servicio.cuadrillaId);
    const cuadrillaId = cambio.cuadrillaId !== undefined ? cambio.cuadrillaId : anterior;
    if (cambio.cuadrillaId != null) {
      await exigirCuadrilla(tx, cambio.cuadrillaId, servicio.baseId);
    }
    const cambiaCuadrilla = cambio.cuadrillaId !== undefined && cambio.cuadrillaId !== anterior;
    // REQ-059: el día nuevo lleva el personal indicado o el del día que se reprograma.
    const errorPersonal = cambio.personal ? erroresDelDia(cambio.personal, cambio.fecha) : [];
    if (errorPersonal.length > 0) throw errorDeValidacion(errorPersonal, 'personal');
    const integrantes =
      cambio.personal ??
      // Con otra cuadrilla, su plantilla; con la misma, el personal del día que se reprograma.
      (cambiaCuadrilla && cuadrillaId !== null
        ? await integrantesDePlantilla(tx, cuadrillaId)
        : await this.personalPorDefecto(tx, dia.id, cuadrillaId));
    return {
      dia,
      fecha: cambio.fecha,
      horario,
      horaInicio: horario?.horaInicio ?? inicioBase,
      horaFin: horario?.horaFin ?? finBase,
      horas: horario ? horario.horasEstimadas : dia.horasEstimadas,
      cuadrillaId,
      integrantes,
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
      await anularPersonalDeDias(tx, [dia.id], `Día anulado: ${datos.motivo}`);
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
      return presentarDia(
        await tx.servicioDia.findUniqueOrThrow({ where: { id: dia.id }, select: seleccionDia }),
      );
    });
  }

  // ───────────── Personal por día (REQ-059) ─────────────

  /**
   * Cambia el personal de un día que aún no termina (programado o en curso): quien sale queda con
   * su asignación anulada (con el motivo), quien entra se valida como al programar (activo,
   * habilitado y libre: si no, 409) y el líder se puede cambiar. Queda en el historial.
   */
  async editarPersonalDia(
    servicioId: number,
    diaId: number,
    datos: EditarPersonalDia,
    autor: UsuarioSesion,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const servicio = await validarProgramable(tx, servicioId, autor, 'cambiar el personal de');
      const dia = await this.diaDelServicio(tx, servicioId, diaId);
      if (dia.estado !== 'PROGRAMADO' && dia.estado !== 'EN_CURSO') {
        throw new ConflictException(
          dia.estado === 'EJECUTADO'
            ? 'El día ya se cerró: no se puede cambiar su personal'
            : 'El día ya no está vigente',
        );
      }
      const fecha = aDia(dia.fecha);
      const errores = erroresDelDia(datos.personal, fecha);
      if (new Set(datos.personal.map((p) => p.personaId)).size !== datos.personal.length) {
        errores.unshift('Una persona está repetida en el personal');
      }
      if (errores.length > 0) throw errorDeValidacion(errores, 'personal');

      await bloquearPersonas(
        tx,
        datos.personal.map((p) => p.personaId),
      );
      const actuales = await tx.asignacionPersonal.findMany({
        where: { servicioDiaId: dia.id, anuladoEn: null },
        select: { id: true, personaId: true, esLider: true },
      });
      const nuevos = new Map(datos.personal.map((p) => [p.personaId, p.esLider]));
      const salen = actuales.filter((a) => !nuevos.has(a.personaId));
      const cambian = actuales.filter(
        (a) => nuevos.has(a.personaId) && nuevos.get(a.personaId) !== a.esLider,
      );
      const entran = datos.personal.filter(
        (p) => !actuales.some((a) => a.personaId === p.personaId),
      );
      if (salen.length + cambian.length + entran.length === 0) {
        return { dia: await this.diaPresentado(tx, dia.id), advertencias: [] as string[] };
      }

      if (salen.length > 0) {
        await tx.asignacionPersonal.updateMany({
          where: { id: { in: salen.map((a) => a.id) } },
          data: {
            anuladoEn: new Date(),
            motivoAnulacion: datos.motivo ?? 'Se quitó del personal del día',
          },
        });
      }
      for (const a of cambian) {
        await tx.asignacionPersonal.update({
          where: { id: a.id },
          data: { esLider: nuevos.get(a.personaId)! },
        });
      }
      const advertencias = await asignarPersonal(tx, {
        servicioId,
        baseServicioId: servicio.baseId,
        dias: [{ id: dia.id, fecha, horaInicio: dia.horaInicio, horaFin: dia.horaFin }],
        porDia: new Map([[dia.id, entran]]),
        estricto: true,
        autorId: autor.id,
      });

      const antes = actuales.map((a) => ({ personaId: a.personaId, esLider: a.esLider }));
      const despues = datos.personal.map((p) => ({ personaId: p.personaId, esLider: p.esLider }));
      const resultado = await this.diaPresentado(tx, dia.id);
      const nombres = (ids: number[]) =>
        resultado.personal
          .filter((p) => ids.includes(p.personaId))
          .map((p) => p.nombre)
          .join(', ');
      const salieron = await tx.persona.findMany({
        where: { id: { in: salen.map((a) => a.personaId) } },
        select: { nombres: true, apellidos: true },
      });
      const comentario = [
        `Personal del ${diaCortoTexto(fecha)}`,
        entran.length ? `entran ${nombres(entran.map((p) => p.personaId))}` : null,
        salieron.length
          ? `salen ${salieron.map((p) => `${p.nombres} ${p.apellidos}`).join(', ')}`
          : null,
        cambian.length
          ? `líder: ${resultado.personal.find((p) => p.esLider)?.nombre ?? '—'}`
          : null,
        datos.motivo ?? null,
      ]
        .filter(Boolean)
        .join('. ');
      await tx.historialServicio.create({
        data: {
          servicioId,
          tipo: 'PROGRAMACION',
          comentario,
          antes: { dia: fecha, personal: antes },
          despues: { dia: fecha, personal: despues },
          usuarioId: autor.id,
        },
      });
      await this.bitacora.registrar(
        {
          entidad: 'ServicioDia',
          entidadId: dia.id,
          accion: 'PERSONAL',
          antes: { servicioId, personal: antes },
          despues: { servicioId, personal: despues },
          motivo: datos.motivo ?? null,
          usuarioId: autor.id,
        },
        tx,
      );
      return { dia: resultado, advertencias };
    }, OPCIONES_PERSONAL);
  }

  /**
   * Personal activo de todas las bases con su disponibilidad en los días indicados (REQ-059):
   * ocupado si tiene otra asignación vigente esa fecha con horas que se cruzan (sin horas, el día
   * completo), habilitación (SCTR, examen médico e inducción a la fecha del día), si es de otra
   * base que la del servicio y los supervisores de cada base (para coordinar el traslado). Incluye
   * la plantilla de las cuadrillas de la base del servicio para precargar a sus integrantes.
   */
  async disponibilidad(filtro: FiltroDisponibilidad, usuario: UsuarioSesion) {
    const servicio = await this.prisma.servicio.findFirst({
      where: { id: filtro.servicioId, ...filtroBase(usuario) },
      select: { id: true, baseId: true },
    });
    if (!servicio) throw new NotFoundException('No se encontró el servicio');
    const fechas = [...new Set(filtro.dias.map((d) => d.fecha))];
    const [personas, ocupaciones, bases, cuadrillas, vehiculos] = await Promise.all([
      this.prisma.persona.findMany({
        where: { activo: true, baseId: filtro.baseId },
        select: {
          id: true,
          nombres: true,
          apellidos: true,
          sctrVence: true,
          examenMedicoVence: true,
          induccionVence: true,
          cargo: { select: { id: true, nombre: true } },
          base: { select: { id: true, codigo: true, nombre: true } },
          perfilManoObra: { select: { nombre: true } },
          // REQ-087: su cuadrilla del maestro, solo como referencia (no limita a quién se elige).
          lidera: {
            where: { activo: true },
            select: { id: true, codigo: true, nombre: true },
            orderBy: { codigo: 'asc' },
            take: 1,
          },
          cuadrillas: {
            where: { cuadrilla: { activo: true } },
            select: { cuadrilla: { select: { id: true, codigo: true, nombre: true } } },
            orderBy: { cuadrilla: { codigo: 'asc' } },
            take: 1,
          },
        },
        orderBy: [{ apellidos: 'asc' }, { nombres: 'asc' }],
      }),
      ocupacionesDe(this.prisma, { fechas, excluirServicioId: servicio.id }),
      this.prisma.base.findMany({
        where: { activo: true },
        select: { id: true, codigo: true, nombre: true },
        orderBy: { id: 'asc' },
      }),
      this.prisma.cuadrilla.findMany({
        where: { baseId: servicio.baseId, activo: true },
        select: {
          id: true,
          codigo: true,
          nombre: true,
          liderId: true,
          vehiculoId: true,
          integrantes: { select: { personaId: true } },
        },
        orderBy: { codigo: 'asc' },
      }),
      // REQ-087: vehículos activos para elegir al programar (los de la base del servicio primero).
      this.prisma.vehiculo.findMany({
        where: { activo: true },
        select: {
          id: true,
          placa: true,
          marca: true,
          modelo: true,
          baseId: true,
          base: { select: { codigo: true } },
        },
        orderBy: { placa: 'asc' },
      }),
    ]);
    const supervisores = await supervisoresPorBase(
      this.prisma,
      bases.map((b) => b.id),
    );
    const hoy = hoyEnPeru();
    const lista = personas.map((p) => {
      const suyas = ocupaciones.filter((o) => o.personaId === p.id);
      const choques = choquesDeHorario(filtro.dias, suyas);
      const motivos = new Set<string>();
      for (const fecha of fechas) {
        const evaluacion = evaluarHabilitacion(p, fecha > hoy ? fecha : hoy);
        for (const motivo of evaluacion.motivosNoHabilitado) motivos.add(motivo);
      }
      const ocupado = choques.length > 0;
      const habilitado = motivos.size === 0;
      return {
        id: p.id,
        nombres: p.nombres,
        apellidos: p.apellidos,
        nombre: `${p.nombres} ${p.apellidos}`,
        cargo: p.cargo,
        perfil: p.perfilManoObra?.nombre ?? null,
        base: p.base,
        cuadrilla: p.lidera[0] ?? p.cuadrillas[0]?.cuadrilla ?? null,
        otraBase: p.base.id !== servicio.baseId,
        habilitado,
        motivosNoHabilitado: [...motivos],
        ocupado,
        /** Asignaciones que la ocupan en los días pedidos (acta, fecha y horario). */
        ocupaciones: choques.map((c) => ({
          fecha: c.fecha,
          servicioId: c.con.servicioId,
          codigoActa: c.con.codigoActa,
          horaInicio: c.con.horaInicio,
          horaFin: c.con.horaFin,
          turnos: c.con.turnos ?? null,
        })),
        disponible: habilitado && !ocupado,
      };
    });
    // La base del servicio primero; luego las demás por id.
    lista.sort(
      (a, b) =>
        Number(a.otraBase) - Number(b.otraBase) ||
        a.base.id - b.base.id ||
        a.apellidos.localeCompare(b.apellidos, 'es') ||
        a.nombres.localeCompare(b.nombres, 'es'),
    );
    return {
      servicioId: servicio.id,
      baseId: servicio.baseId,
      dias: filtro.dias,
      bases: bases.map((b) => ({ ...b, supervisores: supervisores.get(b.id) ?? [] })),
      cuadrillas: cuadrillas.map((c) => ({
        id: c.id,
        codigo: c.codigo,
        nombre: c.nombre,
        liderId: c.liderId,
        vehiculoId: c.vehiculoId,
        integranteIds: c.integrantes.map((i) => i.personaId).filter((id) => id !== c.liderId),
      })),
      vehiculos: vehiculos
        .map((v) => ({
          id: v.id,
          placa: v.placa,
          marca: v.marca,
          modelo: v.modelo,
          baseCodigo: v.base?.codigo ?? null,
          otraBase: v.baseId !== servicio.baseId,
        }))
        .sort((a, b) => Number(a.otraBase) - Number(b.otraBase)),
      personas: lista,
    };
  }

  private async diaPresentado(tx: Tx, diaId: number) {
    return presentarDia(
      await tx.servicioDia.findUniqueOrThrow({ where: { id: diaId }, select: seleccionDia }),
    );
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
        // REQ-080: manda la cuadrilla del día; un día sin ella toma la del servicio.
        OR: [
          { cuadrillaId: filtro.cuadrillaId ?? { not: null } },
          {
            cuadrillaId: null,
            armada: false,
            servicio: { cuadrillaId: filtro.cuadrillaId ?? { not: null } },
          },
          // REQ-087: las cuadrillas armadas salen cuando no se filtra por una cuadrilla.
          ...(filtro.cuadrillaId === undefined ? [{ armada: true }] : []),
        ],
        servicio: {
          AND: [filtroBase(usuario), { baseId: filtro.baseId }, { anuladoEn: null }],
        },
      },
      select: {
        id: true,
        numero: true,
        fecha: true,
        horaInicio: true,
        horaFin: true,
        horasEstimadas: true,
        turnos: true,
        cuadrilla: { select: { id: true, codigo: true, nombre: true } },
        armada: true,
        vehiculo: { select: { id: true, placa: true, marca: true, modelo: true } },
        estado: true,
        inicioReal: true,
        finReal: true,
        personal: seleccionPersonalDia,
        servicio: {
          select: {
            ...seleccionServicio,
            // REQ-086: lo que la nota diaria dice de la instalación, el tanque y el servicio.
            indicaciones: true,
            tanque: { select: { serie: true, capacidadGal: true } },
            instalacion: {
              select: {
                id: true,
                numero: true,
                razonSocial: true,
                direccion: true,
                distrito: true,
                provincia: true,
                departamento: true,
                latitud: true,
                longitud: true,
                enlaceMapa: true,
                contactoNombre: true,
                contactoTelefono: true,
                contactoCorreo: true,
              },
            },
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
    // Datos de Solgas de las instalaciones del rango, para completar lo que falte en el maestro.
    const numeros = [...new Set(dias.map((d) => d.servicio.instalacion.numero))];
    const solgas = new Map(
      (
        await this.prisma.instalacionSolgas.findMany({
          where: { numero: { in: numeros } },
          select: {
            numero: true,
            nombreInstalacion: true,
            direccionOsinergmin: true,
            distritoOsinergmin: true,
            provinciaOsinergmin: true,
            departamentoOsinergmin: true,
            latitud: true,
            longitud: true,
          },
        })
      ).map((s) => [s.numero, s]),
    );
    return dias.map(({ servicio, ...dia }) => {
      const { _count, indicaciones, tanque, instalacion, ...resumen } = servicio;
      return {
        ...resumen,
        instalacion: {
          id: instalacion.id,
          numero: instalacion.numero,
          razonSocial: instalacion.razonSocial,
        },
        nota: armarDatosNota({
          instalacion,
          solgas: solgas.get(instalacion.numero) ?? null,
          tanque,
          actividad: resumen.actividad.nombre,
          indicaciones,
        }),
        // Del día: fecha, horario y ejecución real (el Gantt dibuja una barra por día).
        fechaProgramada: dia.fecha,
        horaProgramada: dia.horaInicio,
        horaFin: dia.horaFin,
        duracionHoras: dia.horasEstimadas,
        // REQ-080: los turnos del día y la cuadrilla de ese día (puede no ser la del servicio).
        turnos: turnosDe({ ...dia, turnos: leerTurnos(dia.turnos) }),
        // REQ-087: una cuadrilla armada no tiene cuadrilla del maestro (la forma su personal).
        cuadrillaId: dia.cuadrilla?.id ?? (dia.armada ? null : resumen.cuadrillaId),
        cuadrilla: dia.cuadrilla ?? (dia.armada ? null : resumen.cuadrilla),
        armada: dia.armada,
        vehiculo: dia.vehiculo,
        inicioReal: dia.inicioReal,
        culminadoEn: dia.finReal,
        dia: { id: dia.id, numero: dia.numero, total: _count.dias, estado: dia.estado },
        // REQ-059: el personal asignado ese día (la cuadrilla real del día).
        personal: presentarPersonal(dia.personal),
        // Del servicio, por si se necesita el plan completo.
        servicioInicioReal: resumen.inicioReal,
        servicioCulminadoEn: resumen.culminadoEn,
      };
    });
  }

  // ───────────── Apoyo ─────────────

  private async diasDelServicio(tx: Tx, servicioId: number) {
    const dias = await tx.servicioDia.findMany({
      where: { servicioId, estado: { in: DIAS_VIGENTES } },
      select: seleccionDia,
      orderBy: [{ fecha: 'asc' }, { id: 'asc' }],
    });
    return dias.map(presentarDia);
  }

  /**
   * Personal que se copia a un día nuevo cuando no se indica: el del día de referencia o, si no
   * tiene, la plantilla de la cuadrilla.
   */
  private async personalPorDefecto(
    tx: Tx,
    diaReferenciaId: number | null,
    cuadrillaId: number | null,
  ): Promise<IntegranteDia[]> {
    const delDia = diaReferenciaId !== null ? await integrantesDeDia(tx, diaReferenciaId) : [];
    if (delDia.length > 0 || cuadrillaId === null) return delDia;
    return integrantesDePlantilla(tx, cuadrillaId);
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
        turnos: true,
        cuadrillaId: true,
        armada: true,
        vehiculoId: true,
        estado: true,
      },
    });
    if (!dia || dia.servicioId !== servicioId) {
      throw new NotFoundException('No se encontró el día en el servicio');
    }
    return dia;
  }

  /**
   * Fechas de los días que se reprograman o agregan: no antes de la asignación, ni repetidas, ni
   * en un día que el plan ya tiene (400). `liberadas` son los días del plan que se mueven: no
   * cuentan como ocupados. Si pasan la fecha límite, devuelve la advertencia.
   */
  private async validarFechasNuevas(
    tx: Tx,
    servicio: ServicioProgramable,
    fechas: string[],
    liberadas: number[] = [],
  ): Promise<string[]> {
    const ocupadas = await tx.servicioDia.findMany({
      where: {
        servicioId: servicio.id,
        estado: { in: DIAS_VIGENTES },
        id: { notIn: liberadas },
      },
      select: { fecha: true },
    });
    const { errores, advertencias } = validarCambioDeDias({
      fechas,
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

  /**
   * `true` si algún día empieza antes o termina después del horario contractual. Un turno que
   * termina al día siguiente (REQ-091) siempre queda fuera.
   */
  private async algunoFueraDeHorario(
    dias: { horaInicio: string; horaFin: string }[],
    tx: Tx,
  ): Promise<boolean> {
    const inicio = await this.parametros.texto('HORA_INICIO_CONTRACTUAL', tx);
    const fin = await this.parametros.texto('HORA_FIN_CONTRACTUAL', tx);
    return dias.some((d) => d.horaInicio < inicio || d.horaFin > fin || d.horaFin <= d.horaInicio);
  }
}
