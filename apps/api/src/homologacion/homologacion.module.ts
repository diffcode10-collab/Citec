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
  UploadedFile,
  UseFilters,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ArchivoRecibido, MAX_BYTES_ARCHIVO } from '../archivos/almacenamiento.js';
import { ArchivoGrandeFilter, ArchivosModule } from '../archivos/archivos.module.js';
import {
  Roles,
  ROLES_GESTION_HOMOLOGACION,
  ROLES_HOMOLOGACION,
  ROLES_REQUISITOS_HOMOLOGACION,
  UsuarioActual,
  UsuarioSesion,
} from '../comun/sesion.js';
import { ZodPipe } from '../comun/zod.pipe.js';
import {
  AnularRequisito,
  anularRequisito,
  CambiarEstado,
  cambiarEstado,
  Comentar,
  comentar,
  CrearRequisito,
  crearRequisito,
  EditarRequisito,
  editarRequisito,
  FiltroHomologacion,
  filtroHomologacion,
  CambiarEstadoRequisito,
  cambiarEstadoRequisito,
} from './esquemas.js';
import { HomologacionService } from './homologacion.service.js';

/**
 * Módulo de Homologación (REQ-056). Lo ven el SOMA, Gerencia, Coordinación, el supervisor y el
 * analista. El analista registra los requisitos; el SOMA los subsana y mueve el estado;
 * Gerencia y Coordinación pueden todo.
 */
@Controller('homologacion')
@Roles(...ROLES_HOMOLOGACION)
export class HomologacionController {
  constructor(private readonly homologacion: HomologacionService) {}

  @Get()
  listar(
    @Query(new ZodPipe(filtroHomologacion)) filtro: FiltroHomologacion,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    return this.homologacion.listar(filtro, usuario);
  }

  @Get(':servicioId')
  obtener(
    @Param('servicioId', ParseIntPipe) servicioId: number,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    return this.homologacion.obtener(servicioId, usuario);
  }

  @Post(':servicioId/requisitos')
  @Roles(...ROLES_REQUISITOS_HOMOLOGACION)
  crearRequisito(
    @Param('servicioId', ParseIntPipe) servicioId: number,
    @Body(new ZodPipe(crearRequisito)) datos: CrearRequisito,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.homologacion.crearRequisito(servicioId, datos, autor);
  }

  @Post(':servicioId/estado')
  @Roles(...ROLES_GESTION_HOMOLOGACION)
  cambiarEstado(
    @Param('servicioId', ParseIntPipe) servicioId: number,
    @Body(new ZodPipe(cambiarEstado)) datos: CambiarEstado,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.homologacion.cambiarEstado(servicioId, datos, autor);
  }

  @Post(':servicioId/comentarios')
  comentar(
    @Param('servicioId', ParseIntPipe) servicioId: number,
    @Body(new ZodPipe(comentar)) datos: Comentar,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.homologacion.comentar(servicioId, datos, autor);
  }

  /** La descripción solo la cambia quien registra requisitos; la observación, cualquiera. */
  @Patch('requisitos/:id')
  editarRequisito(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(editarRequisito)) datos: EditarRequisito,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.homologacion.editarRequisito(id, datos, autor);
  }

  /** Estado propio del requisito (REQ-072); la homologación se recalcula con los requisitos. */
  @Post('requisitos/:id/estado')
  @Roles(...ROLES_GESTION_HOMOLOGACION)
  cambiarEstadoRequisito(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(cambiarEstadoRequisito)) datos: CambiarEstadoRequisito,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.homologacion.cambiarEstadoRequisito(id, datos, autor);
  }

  @Post('requisitos/:id/sustento')
  @UseFilters(ArchivoGrandeFilter)
  @UseInterceptors(
    FileInterceptor('archivo', { limits: { fileSize: MAX_BYTES_ARCHIVO, files: 1, fields: 10 } }),
  )
  adjuntarSustento(
    @Param('id', ParseIntPipe) id: number,
    @UploadedFile() archivo: ArchivoRecibido | undefined,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.homologacion.adjuntarSustento(id, archivo, autor);
  }

  @Post('requisitos/:id/anular')
  @Roles(...ROLES_REQUISITOS_HOMOLOGACION)
  anularRequisito(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(anularRequisito)) datos: AnularRequisito,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.homologacion.anularRequisito(id, datos, autor);
  }
}

@Module({
  imports: [ArchivosModule],
  controllers: [HomologacionController],
  providers: [HomologacionService],
})
export class HomologacionModule {}
