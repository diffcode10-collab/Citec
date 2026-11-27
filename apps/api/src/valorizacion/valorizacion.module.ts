import { Body, Controller, Get, Module, Param, ParseIntPipe, Post } from '@nestjs/common';
import { Roles, ROLES_OPERACION, UsuarioActual, UsuarioSesion } from '../comun/sesion.js';
import { ZodPipe } from '../comun/zod.pipe.js';
import { MaterialesModule } from '../materiales/materiales.module.js';
import { ParametrosModule } from '../parametros/parametros.module.js';
import { TarifarioModule } from '../tarifario/tarifario.module.js';
import { TipoCambioModule } from '../tipo-cambio/tipo-cambio.module.js';
import {
  AgregarLinea,
  agregarLinea,
  CerrarVersion,
  cerrarVersion,
  CrearVersion,
  crearVersion,
  EditarLinea,
  editarLinea,
} from './esquemas.js';
import { ValorizacionService } from './valorizacion.service.js';

@Controller()
export class ValorizacionController {
  constructor(private readonly valorizacion: ValorizacionService) {}

  @Get('servicios/:servicioId/valorizacion')
  actual(
    @Param('servicioId', ParseIntPipe) servicioId: number,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    return this.valorizacion.actual(servicioId, usuario);
  }

  @Post('servicios/:servicioId/valorizacion')
  @Roles(...ROLES_OPERACION)
  crearVersion(
    @Param('servicioId', ParseIntPipe) servicioId: number,
    @Body(new ZodPipe(crearVersion)) datos: CrearVersion,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.valorizacion.crearVersion(servicioId, datos, autor);
  }

  @Get('valorizaciones/:versionId')
  obtener(
    @Param('versionId', ParseIntPipe) versionId: number,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    return this.valorizacion.obtenerVersion(versionId, usuario);
  }

  @Post('valorizaciones/:versionId/lineas')
  @Roles(...ROLES_OPERACION)
  agregarLinea(
    @Param('versionId', ParseIntPipe) versionId: number,
    @Body(new ZodPipe(agregarLinea)) datos: AgregarLinea,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.valorizacion.agregarLinea(versionId, datos, autor);
  }

  @Post('valorizaciones/:versionId/lineas/:lineaId/editar')
  @Roles(...ROLES_OPERACION)
  editarLinea(
    @Param('versionId', ParseIntPipe) versionId: number,
    @Param('lineaId', ParseIntPipe) lineaId: number,
    @Body(new ZodPipe(editarLinea)) datos: EditarLinea,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.valorizacion.editarLinea(versionId, lineaId, datos, autor);
  }

  @Post('valorizaciones/:versionId/lineas/:lineaId/quitar')
  @Roles(...ROLES_OPERACION)
  quitarLinea(
    @Param('versionId', ParseIntPipe) versionId: number,
    @Param('lineaId', ParseIntPipe) lineaId: number,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.valorizacion.quitarLinea(versionId, lineaId, autor);
  }

  @Post('valorizaciones/:versionId/cerrar')
  @Roles(...ROLES_OPERACION)
  cerrar(
    @Param('versionId', ParseIntPipe) versionId: number,
    @Body(new ZodPipe(cerrarVersion)) datos: CerrarVersion,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.valorizacion.cerrar(versionId, datos, autor);
  }
}

@Module({
  imports: [TarifarioModule, MaterialesModule, ParametrosModule, TipoCambioModule],
  controllers: [ValorizacionController],
  providers: [ValorizacionService],
  exports: [ValorizacionService],
})
export class ValorizacionModule {}
