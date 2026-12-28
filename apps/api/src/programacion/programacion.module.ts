import {
  Body,
  Controller,
  Get,
  HttpCode,
  Module,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { Roles, ROLES_OPERACION, UsuarioActual, UsuarioSesion } from '../comun/sesion.js';
import { ZodPipe } from '../comun/zod.pipe.js';
import { DemandaMaterialesModule } from '../ejecucion/demanda-materiales.module.js';
import { NotificacionesModule } from '../notificaciones/notificaciones.module.js';
import { ParametrosModule } from '../parametros/parametros.module.js';
import {
  AgregarDia,
  agregarDia,
  AnularDia,
  anularDia,
  ConfirmarPlanSemanal,
  confirmarPlanSemanal,
  Desprogramar,
  desprogramar,
  EditarPersonalDia,
  editarPersonalDia,
  FiltroAgenda,
  filtroSeguimiento,
  FiltroSeguimiento,
  filtroAgenda,
  FiltroCapacidad,
  filtroCapacidad,
  FiltroDisponibilidad,
  filtroDisponibilidad,
  FiltroPlanAccion,
  filtroPlanAccion,
  Programar,
  programar,
  ReprogramarDia,
  reprogramarDia,
} from './esquemas.js';
import { CapacidadService } from './capacidad.service.js';
import { SeguimientoService } from './seguimiento.service.js';
import { PlanAccionService } from './plan-accion.service.js';
import { PlanSemanalService } from './plan-semanal.service.js';
import { ProgramacionService } from './programacion.service.js';

@Controller()
export class ProgramacionController {
  constructor(
    private readonly programacion: ProgramacionService,
    private readonly planAccion: PlanAccionService,
    private readonly capacidad: CapacidadService,
    private readonly seguimiento: SeguimientoService,
    private readonly planSemanal: PlanSemanalService,
  ) {}

  /**
   * Capacidad semanal de las cuadrillas de una base (REQ-065): servicios por día frente a la
   * capacidad, total y % de uso de la semana, y los servicios sin cuadrilla («por asignar»).
   */
  @Get('programacion/capacidad')
  capacidadSemanal(
    @Query(new ZodPipe(filtroCapacidad)) filtro: FiltroCapacidad,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    return this.capacidad.semanal(filtro, usuario);
  }

  /**
   * Plan de acción de las reprogramaciones (REQ-064): servicios abiertos que requieren acción,
   * totales y reprogramaciones por causa. Sin montos: lo ven todos los roles, en sus bases.
   */
  @Get('programacion/plan-accion')
  planDeAccion(
    @Query(new ZodPipe(filtroPlanAccion)) filtro: FiltroPlanAccion,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    return this.planAccion.listar(filtro, usuario);
  }

  /**
   * Servicios de cualquier estado para el Gantt de seguimiento (REQ-089): su rango y, si están
   * vencidos, desde cuándo. Sin montos: lo ven todos los roles, en sus bases.
   */
  @Get('programacion/seguimiento')
  seguimientoGantt(
    @Query(new ZodPipe(filtroSeguimiento)) filtro: FiltroSeguimiento,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    return this.seguimiento.listar(filtro, usuario);
  }

  /**
   * Plan semanal propuesto por reglas (REQ-115): qué programar, qué día y con qué cuadrilla, y
   * por qué. Sin `semana`, la actual o la siguiente si ya no le quedan días. No guarda nada.
   */
  @Get('programacion/plan-semanal')
  @Roles(...ROLES_OPERACION)
  proponerPlanSemanal(
    @Query(new ZodPipe(filtroCapacidad)) filtro: FiltroCapacidad,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    return this.planSemanal.proponer(filtro, usuario);
  }

  /** Programa los servicios del plan que el analista confirma (REQ-115). */
  @Post('programacion/plan-semanal')
  @HttpCode(200)
  @Roles(...ROLES_OPERACION)
  confirmarPlanSemanal(
    @Body(new ZodPipe(confirmarPlanSemanal)) datos: ConfirmarPlanSemanal,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.planSemanal.confirmar(datos, autor);
  }

  /** Un elemento por día programado en el rango (REQ-057). */
  @Get('programacion')
  agenda(
    @Query(new ZodPipe(filtroAgenda)) filtro: FiltroAgenda,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    return this.programacion.agenda(filtro, usuario);
  }

  /** Personal de todas las bases con su disponibilidad en los días indicados (REQ-059). */
  @Get('programacion/disponibilidad')
  @Roles(...ROLES_OPERACION)
  disponibilidad(
    @Query(new ZodPipe(filtroDisponibilidad)) filtro: FiltroDisponibilidad,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    return this.programacion.disponibilidad(filtro, usuario);
  }

  @Post('servicios/:id/programar')
  @Roles(...ROLES_OPERACION)
  programar(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(programar)) datos: Programar,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.programacion.programar(id, datos, autor);
  }

  @Post('servicios/:id/desprogramar')
  @Roles(...ROLES_OPERACION)
  desprogramar(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(desprogramar)) datos: Desprogramar,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.programacion.desprogramar(id, datos, autor);
  }

  // ───────────── Días del servicio (REQ-057) ─────────────

  @Get('servicios/:id/dias')
  listarDias(@Param('id', ParseIntPipe) id: number, @UsuarioActual() usuario: UsuarioSesion) {
    return this.programacion.listarDias(id, usuario);
  }

  @Post('servicios/:id/dias')
  @Roles(...ROLES_OPERACION)
  agregarDia(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(agregarDia)) datos: AgregarDia,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.programacion.agregarDia(id, datos, autor);
  }

  @Post('servicios/:id/dias/:diaId/reprogramar')
  @Roles(...ROLES_OPERACION)
  reprogramarDia(
    @Param('id', ParseIntPipe) id: number,
    @Param('diaId', ParseIntPipe) diaId: number,
    @Body(new ZodPipe(reprogramarDia)) datos: ReprogramarDia,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.programacion.reprogramarDia(id, diaId, datos, autor);
  }

  /** Cambia el personal de un día (REQ-059). */
  @Put('servicios/:id/dias/:diaId/personal')
  @Roles(...ROLES_OPERACION)
  editarPersonalDia(
    @Param('id', ParseIntPipe) id: number,
    @Param('diaId', ParseIntPipe) diaId: number,
    @Body(new ZodPipe(editarPersonalDia)) datos: EditarPersonalDia,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.programacion.editarPersonalDia(id, diaId, datos, autor);
  }

  @Post('servicios/:id/dias/:diaId/anular')
  @Roles(...ROLES_OPERACION)
  anularDia(
    @Param('id', ParseIntPipe) id: number,
    @Param('diaId', ParseIntPipe) diaId: number,
    @Body(new ZodPipe(anularDia)) datos: AnularDia,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.programacion.anularDia(id, diaId, datos, autor);
  }
}

@Module({
  imports: [ParametrosModule, NotificacionesModule, DemandaMaterialesModule],
  controllers: [ProgramacionController],
  providers: [
    ProgramacionService,
    PlanAccionService,
    PlanSemanalService,
    CapacidadService,
    SeguimientoService,
  ],
  exports: [ProgramacionService],
})
export class ProgramacionModule {}
