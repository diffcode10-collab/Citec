import {
  Controller,
  Get,
  Module,
  Param,
  ParseIntPipe,
  Post,
  Query,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ArchivoSubido, MAX_BYTES_IMPORTACION } from '../comun/excel.js';
import {
  Roles,
  ROLES_ADMIN,
  ROLES_GLOBALES,
  UsuarioActual,
  UsuarioSesion,
} from '../comun/sesion.js';
import { ZodPipe } from '../comun/zod.pipe.js';
import {
  ConsultaImportarAsignados,
  consultaImportarAsignados,
  FiltroLotes,
  filtroLotes,
} from './esquemas.js';
import { ImportacionAsignadosService } from './importacion-asignados.service.js';

/**
 * Importación del Excel de asignados de Solgas por lote (REQ-050). Importan Gerencia y
 * Coordinación (el archivo trae las tres bases); los lotes los leen los roles globales.
 */
@Controller('importaciones')
export class ImportacionAsignadosController {
  constructor(private readonly importacion: ImportacionAsignadosService) {}

  /** `simular=true` (por defecto) devuelve la vista previa sin escribir; `false` carga el lote. */
  @Post('asignados')
  @Roles(...ROLES_ADMIN)
  @UseInterceptors(FileInterceptor('archivo', { limits: { fileSize: MAX_BYTES_IMPORTACION } }))
  importar(
    @UploadedFile() archivo: ArchivoSubido | undefined,
    @Query(new ZodPipe(consultaImportarAsignados)) consulta: ConsultaImportarAsignados,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.importacion.importar(archivo, consulta.simular, autor);
  }

  @Get('lotes')
  @Roles(...ROLES_GLOBALES)
  listarLotes(@Query(new ZodPipe(filtroLotes)) filtro: FiltroLotes) {
    return this.importacion.listarLotes(filtro);
  }

  @Get('lotes/:id')
  @Roles(...ROLES_GLOBALES)
  obtenerLote(@Param('id', ParseIntPipe) id: number) {
    return this.importacion.obtenerLote(id);
  }
}

@Module({
  controllers: [ImportacionAsignadosController],
  providers: [ImportacionAsignadosService],
})
export class ImportacionAsignadosModule {}
