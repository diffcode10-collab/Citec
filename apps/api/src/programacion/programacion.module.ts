import { Body, Controller, Get, Module, Param, ParseIntPipe, Post, Query } from '@nestjs/common';
import { Roles, ROLES_OPERACION, UsuarioActual, UsuarioSesion } from '../comun/sesion.js';
import { ZodPipe } from '../comun/zod.pipe.js';
import { ParametrosModule } from '../parametros/parametros.module.js';
import {
  Desprogramar,
  desprogramar,
  FiltroAgenda,
  filtroAgenda,
  Programar,
  programar,
} from './esquemas.js';
import { ProgramacionService } from './programacion.service.js';

@Controller()
export class ProgramacionController {
  constructor(private readonly programacion: ProgramacionService) {}

  @Get('programacion')
  agenda(
    @Query(new ZodPipe(filtroAgenda)) filtro: FiltroAgenda,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    return this.programacion.agenda(filtro, usuario);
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
}

@Module({
  imports: [ParametrosModule],
  controllers: [ProgramacionController],
  providers: [ProgramacionService],
  exports: [ProgramacionService],
})
export class ProgramacionModule {}
