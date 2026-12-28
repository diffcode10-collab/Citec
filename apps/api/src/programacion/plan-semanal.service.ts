import { HttpException, Injectable, Logger } from '@nestjs/common';
import {
  bloqueaProgramacionPorHomologacion,
  capacidadEfectiva,
  type CuadrillaPlan,
  diasDeSemana,
  ESTADOS_ABIERTOS,
  esDiaLaborable,
  leerTurnos,
  type MotivoFueraDelPlan,
  proponerPlanSemanal,
  type ServicioParaPlan,
  sumarDias,
} from '@citec/shared';
import { exigirBase, UsuarioSesion } from '../comun/sesion.js';
import { DemandaMaterialesService } from '../ejecucion/demanda-materiales.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { EstadoServicio } from '../generated/prisma/enums.js';
import { ParametrosService } from '../parametros/parametros.module.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { aDia } from '../tarifario/utiles.js';
import { hoyEnLima } from '../tipo-cambio/tipo-cambio.module.js';
import { ConfirmarPlanSemanal, FiltroCapacidad } from './esquemas.js';
import { ProgramacionService } from './programacion.service.js';
import { DIAS_VIGENTES } from './resumen.js';

const aFecha = (dia: string) => new Date(`${dia}T00:00:00.000Z`);

const seleccionCandidato = {
  id: true,
  codigoActa: true,
  estado: true,
  fechaAsignacion: true,
  fechaLimite: true,
  prioridad: true,
  requiereHomologacion: true,
  estadoHomologacion: true,
  instalacion: {
    select: {
      id: true,
      numero: true,
      razonSocial: true,
      distrito: true,
      zonaMovilizacion: true,
    },
  },
  actividad: { select: { codigo: true, nombre: true } },
  // Con días vigentes ya no es un pendiente: o está en la agenda o hay que reprogramarlo.
  dias: { where: { estado: { in: DIAS_VIGENTES } }, select: { fecha: true } },
  // R1: la misma condición que `tienePreliminar`.
  versiones: {
    where: { OR: [{ estado: 'PRELIMINAR' }, { cerradoEn: { not: null } }] },
    select: { id: true },
    take: 1,
  },
} as const satisfies Prisma.ServicioSelect;

type Candidato = Prisma.ServicioGetPayload<{ select: typeof seleccionCandidato }>;

const zonaDe = (instalacion: { zonaMovilizacion: string | null; distrito: string | null }) =>
  instalacion.zonaMovilizacion?.trim() || instalacion.distrito?.trim() || null;

/**
 * Plan semanal propuesto por reglas (REQ-115). Las reglas viven en `@citec/shared`
 * (`proponerPlanSemanal`); aquí se leen los pendientes y la carga de las cuadrillas, y al
 * confirmar se programa cada servicio con `ProgramacionService.programar`, como a mano.
 */
@Injectable()
export class PlanSemanalService {
  private readonly logger = new Logger(PlanSemanalService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly parametros: ParametrosService,
    private readonly programacion: ProgramacionService,
    private readonly demanda: DemandaMaterialesService,
  ) {}

  /** La propuesta de la semana. No guarda nada. */
  async proponer(filtro: FiltroCapacidad, usuario: UsuarioSesion) {
    exigirBase(usuario, filtro.baseId);
    const [porDefecto, laborables, horaInicio, horaFin] = await Promise.all([
      this.parametros.numero('CAPACIDAD_CUADRILLA_DIA'),
      this.parametros.numero('DIAS_LABORABLES_SEMANA'),
      this.parametros.texto('HORA_INICIO_CONTRACTUAL'),
      this.parametros.texto('HORA_FIN_CONTRACTUAL'),
    ]);
    const hoy = hoyEnLima();
    // Se propone desde mañana: el día en curso ya está en marcha.
    const disponibles = (semana: string[]) =>
      semana.filter((d) => d > hoy && esDiaLaborable(d, laborables.toNumber()));
    let semana = diasDeSemana(filtro.semana ?? hoy);
    if (!filtro.semana && disponibles(semana).length === 0) {
      semana = diasDeSemana(sumarDias(semana[0]!, 7));
    }
    const dias = disponibles(semana);

    const [filas, cuadrillas] = await Promise.all([
      this.prisma.servicio.findMany({
        where: {
          baseId: filtro.baseId,
          anuladoEn: null,
          estado: { in: ESTADOS_ABIERTOS as EstadoServicio[] },
        },
        select: seleccionCandidato,
      }),
      this.cuadrillas(filtro.baseId, semana, porDefecto.toNumber()),
    ]);

    const programables: ServicioParaPlan[] = [];
    const fuera: { servicioId: number; motivo: MotivoFueraDelPlan }[] = [];
    for (const fila of filas) {
      const motivo = this.motivoFuera(fila, hoy);
      if (motivo === 'EN_AGENDA') continue;
      if (motivo) fuera.push({ servicioId: fila.id, motivo });
      else {
        programables.push({
          id: fila.id,
          fechaAsignacion: aDia(fila.fechaAsignacion),
          fechaLimite: fila.fechaLimite ? aDia(fila.fechaLimite) : null,
          prioridad: fila.prioridad,
          zona: zonaDe(fila.instalacion),
        });
      }
    }
    const horario = { horaInicio, horaFin };
    // REQ-127: el stock de la base, sin lo que usarán los servicios ya programados.
    const { materiales, stock } = await this.demanda.paraPlan(
      {
        baseId: filtro.baseId,
        servicioIds: programables.map((s) => s.id),
        hasta: aFecha(semana[6]!),
      },
      usuario,
    );
    const propuesta = proponerPlanSemanal(
      programables.map((s) => ({ ...s, materiales: materiales.get(s.id) })),
      { dias, horario, cuadrillas, stock },
    );

    const porId = new Map(filas.map((f) => [f.id, f]));
    // REQ-114: conviene hablar con el cliente antes de programar una instalación con riesgo.
    const riesgos = await this.programacion.riesgosDeReprogramacion(
      propuesta.propuestos.map((p) => porId.get(p.servicioId)!.instalacion.id),
    );
    const presentar = (servicioId: number) => {
      const { id, codigoActa, instalacion, actividad, prioridad, fechaAsignacion, fechaLimite } =
        porId.get(servicioId)!;
      return {
        id,
        codigoActa,
        instalacion: {
          id: instalacion.id,
          numero: instalacion.numero,
          razonSocial: instalacion.razonSocial,
        },
        actividad,
        prioridad,
        zona: zonaDe(instalacion),
        fechaAsignacion: aDia(fechaAsignacion),
        fechaLimite: fechaLimite ? aDia(fechaLimite) : null,
      };
    };
    return {
      semana: { desde: semana[0]!, hasta: semana[6]! },
      dias,
      horario,
      cuadrillas,
      propuestos: propuesta.propuestos.map(({ servicioId, ...fila }) => {
        const servicio = presentar(servicioId);
        return {
          ...fila,
          servicio: { ...servicio, riesgo: riesgos.get(servicio.instalacion.id) ?? null },
        };
      }),
      fuera: [...fuera, ...propuesta.fuera].map(({ servicioId, motivo }) => ({
        motivo,
        servicio: presentar(servicioId),
      })),
    };
  }

  /**
   * Programa los servicios confirmados, uno por uno: si uno se rechaza, los demás siguen y la
   * respuesta dice cuáles no y por qué.
   */
  async confirmar(datos: ConfirmarPlanSemanal, autor: UsuarioSesion) {
    const programados: { servicioId: number; codigoActa: string; advertencias: string[] }[] = [];
    const rechazados: { servicioId: number; mensaje: string }[] = [];
    for (const { servicioId, fecha, cuadrillaId, horaInicio, horaFin } of datos.servicios) {
      try {
        const actual = await this.prisma.servicio.findUnique({
          where: { id: servicioId },
          select: { prioridad: true },
        });
        const { servicio, advertencias } = await this.programacion.programar(
          servicioId,
          {
            cuadrillaId,
            inicioTentativo: `${fecha}T${horaInicio}`,
            finTentativo: `${horaFin <= horaInicio ? sumarDias(fecha, 1) : fecha}T${horaFin}`,
            diasRequeridos: 1,
            dias: [{ fecha, horaInicio, horaFin }],
            prioridad: actual?.prioridad ?? null,
          },
          autor,
          { soloSinProgramar: true },
        );
        programados.push({ servicioId, codigoActa: servicio.codigoActa, advertencias });
      } catch (error) {
        if (!(error instanceof HttpException)) {
          this.logger.error(`Plan semanal: no se programó el servicio ${servicioId}`, error);
        }
        rechazados.push({
          servicioId,
          mensaje:
            error instanceof HttpException
              ? error.message
              : 'No se pudo programar por un problema del sistema. Inténtalo de nuevo',
        });
      }
    }
    return { programados, rechazados };
  }

  // ───────────── Apoyo ─────────────

  /** Por qué no entra al reparto; `EN_AGENDA` si ya está programado y no hay nada que decir. */
  private motivoFuera(fila: Candidato, hoy: string): MotivoFueraDelPlan | 'EN_AGENDA' | null {
    if (fila.dias.length > 0) {
      return fila.dias.every((d) => aDia(d.fecha) < hoy) ? 'POR_REPROGRAMAR' : 'EN_AGENDA';
    }
    if (fila.estado === 'OBSERVADO') return 'OBSERVADO';
    if (fila.estado !== 'PENDIENTE') return 'POR_REPROGRAMAR';
    if (fila.versiones.length === 0) return 'SIN_PREVALORIZACION';
    return bloqueaProgramacionPorHomologacion(fila) ? 'HOMOLOGACION_PENDIENTE' : null;
  }

  /** Cuadrillas activas de la base con lo que ya tienen cada día de la semana. */
  private async cuadrillas(
    baseId: number,
    semana: string[],
    porDefecto: number,
  ): Promise<(CuadrillaPlan & { nombre: string | null })[]> {
    const [cuadrillas, dias] = await Promise.all([
      this.prisma.cuadrilla.findMany({
        where: { baseId, activo: true },
        select: { id: true, codigo: true, nombre: true, capacidadDia: true },
        orderBy: { codigo: 'asc' },
      }),
      this.prisma.servicioDia.findMany({
        where: {
          fecha: { gte: aFecha(semana[0]!), lte: aFecha(semana[6]!) },
          estado: { in: DIAS_VIGENTES },
          armada: false,
          servicio: { anuladoEn: null, estado: { not: 'CANCELADO' } },
          // REQ-080: cuenta la cuadrilla del día; un día sin ella toma la del servicio.
          OR: [
            { cuadrilla: { baseId } },
            { cuadrillaId: null, servicio: { cuadrilla: { baseId } } },
          ],
        },
        select: {
          fecha: true,
          horaInicio: true,
          horaFin: true,
          turnos: true,
          cuadrillaId: true,
          servicio: {
            select: {
              cuadrillaId: true,
              instalacion: { select: { zonaMovilizacion: true, distrito: true } },
            },
          },
        },
      }),
    ]);
    return cuadrillas.map(({ capacidadDia, ...cuadrilla }) => {
      const ocupacion = new Map<string, CuadrillaPlan['ocupacion'][number]>();
      for (const dia of dias) {
        if ((dia.cuadrillaId ?? dia.servicio.cuadrillaId) !== cuadrilla.id) continue;
        const fecha = aDia(dia.fecha);
        const delDia = ocupacion.get(fecha) ?? { fecha, servicios: [] };
        delDia.servicios.push({
          turnos:
            leerTurnos(dia.turnos) ??
            (dia.horaInicio && dia.horaFin
              ? [{ horaInicio: dia.horaInicio, horaFin: dia.horaFin }]
              : []),
          zona: zonaDe(dia.servicio.instalacion),
        });
        ocupacion.set(fecha, delDia);
      }
      return {
        ...cuadrilla,
        capacidad: capacidadEfectiva(capacidadDia, porDefecto),
        ocupacion: [...ocupacion.values()],
      };
    });
  }
}
