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
import { CuadrillasService } from './cuadrillas.service.js';
import {
  CambioEstado,
  cambioEstado,
  CrearCuadrilla,
  crearCuadrilla,
  CrearPersona,
  crearPersona,
  EditarCuadrilla,
  editarCuadrilla,
  EditarPersona,
  editarPersona,
  FiltroCuadrillas,
  filtroCuadrillas,
  FiltroPersonas,
  filtroPersonas,
} from './esquemas.js';
import { PersonasService } from './personas.service.js';

@Controller('personas')
export class PersonasController {
  constructor(private readonly personas: PersonasService) {}

  @Get()
  listar(
    @Query(new ZodPipe(filtroPersonas)) filtro: FiltroPersonas,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    return this.personas.listar(filtro, usuario);
  }

  @Get(':id')
  obtener(@Param('id', ParseIntPipe) id: number, @UsuarioActual() usuario: UsuarioSesion) {
    return this.personas.obtener(id, usuario);
  }

  @Post()
  @Roles(...ROLES_OPERACION)
  crear(
    @Body(new ZodPipe(crearPersona)) datos: CrearPersona,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.personas.crear(datos, autor);
  }

  @Patch(':id')
  @Roles(...ROLES_OPERACION)
  editar(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(editarPersona)) datos: EditarPersona,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.personas.editar(id, datos, autor);
  }

  @Post(':id/inactivar')
  @Roles(...ROLES_OPERACION)
  inactivar(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(cambioEstado)) datos: CambioEstado,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.personas.cambiarEstado(id, false, datos.motivo, autor);
  }

  @Post(':id/activar')
  @Roles(...ROLES_OPERACION)
  activar(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(cambioEstado)) datos: CambioEstado,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.personas.cambiarEstado(id, true, datos.motivo, autor);
  }
}

@Controller('cuadrillas')
export class CuadrillasController {
  constructor(private readonly cuadrillas: CuadrillasService) {}

  @Get()
  listar(
    @Query(new ZodPipe(filtroCuadrillas)) filtro: FiltroCuadrillas,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    return this.cuadrillas.listar(filtro, usuario);
  }

  @Get(':id')
  obtener(@Param('id', ParseIntPipe) id: number, @UsuarioActual() usuario: UsuarioSesion) {
    return this.cuadrillas.obtener(id, usuario);
  }

  @Post()
  @Roles(...ROLES_OPERACION)
  crear(
    @Body(new ZodPipe(crearCuadrilla)) datos: CrearCuadrilla,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.cuadrillas.crear(datos, autor);
  }

  @Patch(':id')
  @Roles(...ROLES_OPERACION)
  editar(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(editarCuadrilla)) datos: EditarCuadrilla,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.cuadrillas.editar(id, datos, autor);
  }

  @Post(':id/inactivar')
  @Roles(...ROLES_OPERACION)
  inactivar(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(cambioEstado)) datos: CambioEstado,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.cuadrillas.cambiarEstado(id, false, datos.motivo, autor);
  }

  @Post(':id/activar')
  @Roles(...ROLES_OPERACION)
  activar(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(cambioEstado)) datos: CambioEstado,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.cuadrillas.cambiarEstado(id, true, datos.motivo, autor);
  }
}

@Module({
  controllers: [PersonasController, CuadrillasController],
  providers: [PersonasService, CuadrillasService],
  exports: [PersonasService, CuadrillasService],
})
export class PersonalModule {}
