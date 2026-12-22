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
import { Roles, ROLES_OPERACION, UsuarioActual, UsuarioSesion } from '../comun/sesion.js';
import { ZodPipe } from '../comun/zod.pipe.js';
import { ParametrosModule } from '../parametros/parametros.module.js';
import {
  CambioEstado,
  cambioEstado,
  CrearVehiculo,
  crearVehiculo,
  EditarVehiculo,
  editarVehiculo,
  FiltroVehiculos,
  filtroVehiculos,
  RegistrarMantenimiento,
  registrarMantenimiento,
  RegistrarOdometro,
  registrarOdometro,
} from './esquemas.js';
import { VehiculosService } from './vehiculos.service.js';

/** Vehículos de las cuadrillas (REQ-083, fuera del contrato). */
@Controller('vehiculos')
export class VehiculosController {
  constructor(private readonly vehiculos: VehiculosService) {}

  @Get()
  listar(
    @Query(new ZodPipe(filtroVehiculos)) filtro: FiltroVehiculos,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    return this.vehiculos.listar(filtro, usuario);
  }

  @Get(':id')
  obtener(@Param('id', ParseIntPipe) id: number, @UsuarioActual() usuario: UsuarioSesion) {
    return this.vehiculos.obtener(id, usuario);
  }

  @Post()
  @Roles(...ROLES_OPERACION)
  crear(
    @Body(new ZodPipe(crearVehiculo)) datos: CrearVehiculo,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.vehiculos.crear(datos, autor);
  }

  @Patch(':id')
  @Roles(...ROLES_OPERACION)
  editar(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(editarVehiculo)) datos: EditarVehiculo,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.vehiculos.editar(id, datos, autor);
  }

  @Post(':id/inactivar')
  @Roles(...ROLES_OPERACION)
  inactivar(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(cambioEstado)) datos: CambioEstado,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.vehiculos.cambiarEstado(id, false, datos.motivo, autor);
  }

  @Post(':id/activar')
  @Roles(...ROLES_OPERACION)
  activar(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(cambioEstado)) datos: CambioEstado,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.vehiculos.cambiarEstado(id, true, datos.motivo, autor);
  }

  @Post(':id/odometro')
  @Roles(...ROLES_OPERACION)
  odometro(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(registrarOdometro)) datos: RegistrarOdometro,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.vehiculos.registrarOdometro(id, datos, autor);
  }

  @Post(':id/mantenimiento')
  @Roles(...ROLES_OPERACION)
  mantenimiento(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(registrarMantenimiento)) datos: RegistrarMantenimiento,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.vehiculos.registrarMantenimiento(id, datos, autor);
  }
}

@Module({
  imports: [ParametrosModule],
  controllers: [VehiculosController],
  providers: [VehiculosService],
  exports: [VehiculosService],
})
export class VehiculosModule {}
