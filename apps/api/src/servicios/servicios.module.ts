import {
  Body,
  Controller,
  Get,
  Module,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { Eliminar, eliminar } from '../comun/eliminar.js';
import {
  Roles,
  ROLES_ELIMINAR,
  ROLES_OPERACION,
  UsuarioActual,
  UsuarioSesion,
} from '../comun/sesion.js';
import { ZodPipe } from '../comun/zod.pipe.js';
import { GruaModule } from '../grua/grua.module.js';
import { InstalacionesModule } from '../instalaciones/instalaciones.module.js';
import { ProgramacionModule } from '../programacion/programacion.module.js';
import {
  Anular,
  anular,
  Cancelar,
  cancelar,
  ConfirmarBase,
  confirmarBase,
  CrearServicio,
  crearServicio,
  EditarServicio,
  editarServicio,
  FiltroBolsa,
  filtroBolsa,
  Reactivar,
  reactivar,
  Reasignar,
  reasignar,
  Reprogramar,
  reprogramar,
} from './esquemas.js';
import { ServiciosService } from './servicios.service.js';

@Controller('servicios')
export class ServiciosController {
  constructor(private readonly servicios: ServiciosService) {}

  @Get()
  listar(
    @Query(new ZodPipe(filtroBolsa)) filtro: FiltroBolsa,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    return this.servicios.listar(filtro, usuario);
  }

  @Get(':id')
  obtener(@Param('id', ParseIntPipe) id: number, @UsuarioActual() usuario: UsuarioSesion) {
    return this.servicios.obtener(id, usuario);
  }

  @Post()
  @Roles(...ROLES_OPERACION)
  crear(
    @Body(new ZodPipe(crearServicio)) datos: CrearServicio,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.servicios.crear(datos, autor);
  }

  @Patch(':id')
  @Roles(...ROLES_OPERACION)
  editar(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(editarServicio)) datos: EditarServicio,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.servicios.editar(id, datos, autor);
  }

  @Post(':id/reprogramar')
  @Roles(...ROLES_OPERACION)
  reprogramar(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(reprogramar)) datos: Reprogramar,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.servicios.reprogramar(id, datos, autor);
  }

  @Post(':id/cancelar')
  @Roles(...ROLES_OPERACION)
  cancelar(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(cancelar)) datos: Cancelar,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.servicios.cancelar(id, datos, autor);
  }

  @Post(':id/reasignar')
  @Roles(...ROLES_OPERACION)
  reasignar(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(reasignar)) datos: Reasignar,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.servicios.reasignar(id, datos, autor);
  }

  /** Quita la marca «por revisar» que dejó una importación de Solgas (REQ-050). */
  @Post(':id/revision-importacion')
  @Roles(...ROLES_OPERACION)
  marcarRevisado(@Param('id', ParseIntPipe) id: number, @UsuarioActual() autor: UsuarioSesion) {
    return this.servicios.marcarRevisado(id, autor);
  }

  /** Confirma (o corrige) la base que se sugirió desde el código de acta (REQ-050). */
  @Post(':id/confirmar-base')
  @Roles(...ROLES_OPERACION)
  confirmarBase(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(confirmarBase)) datos: ConfirmarBase,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.servicios.confirmarBase(id, datos, autor);
  }

  @Post(':id/anular')
  @Roles(...ROLES_OPERACION)
  anular(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(anular)) datos: Anular,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.servicios.anular(id, datos, autor);
  }

  /** REQ-137: un servicio anulado vuelve a la bolsa, con motivo. */
  @Post(':id/reactivar')
  @Roles(...ROLES_OPERACION)
  reactivar(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(reactivar)) datos: Reactivar,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.servicios.reactivar(id, datos, autor);
  }

  /** REQ-094: elimina un servicio que nunca se trabajó (con motivo; queda en la bitácora). */
  @Post(':id/eliminar')
  @Roles(...ROLES_ELIMINAR)
  eliminar(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(eliminar)) datos: Eliminar,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.servicios.eliminar(id, datos.motivo, autor);
  }
}

@Module({
  imports: [ProgramacionModule, InstalacionesModule, GruaModule],
  controllers: [ServiciosController],
  providers: [ServiciosService],
  exports: [ServiciosService],
})
export class ServiciosModule {}
