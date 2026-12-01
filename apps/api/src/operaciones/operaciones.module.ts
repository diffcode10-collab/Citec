import { Body, Controller, Get, Module, Param, ParseIntPipe, Post, Query } from '@nestjs/common';
import { Roles, ROLES_OPERACION, UsuarioActual, UsuarioSesion } from '../comun/sesion.js';
import { ZodPipe } from '../comun/zod.pipe.js';
import { ServiciosModule } from '../servicios/servicios.module.js';
import { ValorizacionModule } from '../valorizacion/valorizacion.module.js';
import {
  ConsultaAyudaMemoria,
  consultaAyudaMemoria,
  CrearFichas,
  crearFichas,
} from './esquemas.js';
import { OperacionesService } from './operaciones.service.js';

/** Módulo Operaciones (REQ-052): alta guiada del servicio. Solo los roles de operación. */
@Controller('operaciones')
@Roles(...ROLES_OPERACION)
export class OperacionesController {
  constructor(private readonly operaciones: OperacionesService) {}

  @Get('instalaciones/:id/actas-sin-ficha')
  actasSinFicha(@Param('id', ParseIntPipe) id: number, @UsuarioActual() usuario: UsuarioSesion) {
    return this.operaciones.actasSinFicha(id, usuario);
  }

  @Get('ayuda-memoria')
  ayudaMemoria(
    @Query(new ZodPipe(consultaAyudaMemoria)) consulta: ConsultaAyudaMemoria,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    return this.operaciones.ayudaMemoria(consulta, usuario);
  }

  @Post('fichas')
  crearFichas(
    @Body(new ZodPipe(crearFichas)) datos: CrearFichas,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.operaciones.crearFichas(datos, autor);
  }
}

@Module({
  imports: [ServiciosModule, ValorizacionModule],
  controllers: [OperacionesController],
  providers: [OperacionesService],
})
export class OperacionesModule {}
