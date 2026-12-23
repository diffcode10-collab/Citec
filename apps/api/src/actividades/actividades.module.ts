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
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Eliminar, eliminar } from '../comun/eliminar.js';
import {
  ArchivoSubido,
  ConsultaImportar,
  consultaImportar,
  MAX_BYTES_IMPORTACION,
  TIPO_XLSX,
} from '../comun/excel.js';
import {
  Roles,
  ROLES_ADMIN,
  ROLES_CON_MONTOS,
  ROLES_ELIMINAR,
  UsuarioActual,
  UsuarioSesion,
} from '../comun/sesion.js';
import { ZodPipe } from '../comun/zod.pipe.js';
import { TarifarioModule } from '../tarifario/tarifario.module.js';
import { ActividadesService } from './actividades.service.js';
import {
  CambioEstado,
  cambioEstado,
  ConsultaKit,
  consultaKit,
  ConsultaSugerencias,
  consultaSugerencias,
  CrearActividad,
  crearActividad,
  CrearKitMaterial,
  crearKitMaterial,
  EditarActividad,
  editarActividad,
  EditarKitMaterial,
  editarKitMaterial,
  EditarVinculo,
  editarVinculo,
  FiltroActividades,
  filtroActividades,
  VincularPartida,
  vincularPartida,
} from './esquemas.js';
import { KitMaterialesService } from './kit-materiales.service.js';

@Controller('actividades')
export class ActividadesController {
  constructor(private readonly actividades: ActividadesService) {}

  @Get()
  listar(@Query(new ZodPipe(filtroActividades)) filtro: FiltroActividades) {
    return this.actividades.listar(filtro);
  }

  // ── Carga masiva de actividades (REQ-094; antes de `:id` para no confundirla con un id) ──

  @Get('plantilla')
  @Roles(...ROLES_ADMIN)
  async plantilla() {
    const archivo = await this.actividades.plantillaActividades();
    return new StreamableFile(archivo, {
      type: TIPO_XLSX,
      disposition: 'attachment; filename="plantilla-actividades.xlsx"',
    });
  }

  @Post('importar')
  @Roles(...ROLES_ADMIN)
  @UseInterceptors(FileInterceptor('archivo', { limits: { fileSize: MAX_BYTES_IMPORTACION } }))
  importar(
    @UploadedFile() archivo: ArchivoSubido | undefined,
    @Query(new ZodPipe(consultaImportar)) consulta: ConsultaImportar,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.actividades.importarActividades(archivo, consulta.simular, autor);
  }

  // ── Ayuda memoria desde Excel (antes de `:id` para no confundirla con un identificador) ──

  @Get('ayuda-memoria/plantilla')
  @Roles(...ROLES_ADMIN)
  async plantillaAyudaMemoria() {
    const archivo = await this.actividades.plantillaAyudaMemoria();
    return new StreamableFile(archivo, {
      type: TIPO_XLSX,
      disposition: 'attachment; filename="plantilla-ayuda-memoria.xlsx"',
    });
  }

  @Post('ayuda-memoria/importar')
  @Roles(...ROLES_ADMIN)
  @UseInterceptors(FileInterceptor('archivo', { limits: { fileSize: MAX_BYTES_IMPORTACION } }))
  importarAyudaMemoria(
    @UploadedFile() archivo: ArchivoSubido | undefined,
    @Query(new ZodPipe(consultaImportar)) consulta: ConsultaImportar,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.actividades.importarAyudaMemoria(archivo, consulta.simular, autor);
  }

  @Get(':id')
  obtener(@Param('id', ParseIntPipe) id: number) {
    return this.actividades.obtener(id);
  }

  @Get(':id/sugerencias')
  sugerencias(
    @Param('id', ParseIntPipe) id: number,
    @Query(new ZodPipe(consultaSugerencias)) consulta: ConsultaSugerencias,
  ) {
    return this.actividades.sugerencias(id, consulta.capacidadGal);
  }

  @Post()
  @Roles(...ROLES_ADMIN)
  crear(
    @Body(new ZodPipe(crearActividad)) datos: CrearActividad,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.actividades.crear(datos, autor);
  }

  @Patch(':id')
  @Roles(...ROLES_ADMIN)
  editar(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(editarActividad)) datos: EditarActividad,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.actividades.editar(id, datos, autor);
  }

  /** REQ-094: elimina una actividad que nunca se usó (con motivo; queda en la bitácora). */
  @Post(':id/eliminar')
  @Roles(...ROLES_ELIMINAR)
  eliminar(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(eliminar)) datos: Eliminar,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.actividades.eliminar(id, datos.motivo, autor);
  }

  @Post(':id/inactivar')
  @Roles(...ROLES_ADMIN)
  inactivar(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(cambioEstado)) datos: CambioEstado,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.actividades.cambiarEstado(id, false, datos.motivo, autor);
  }

  @Post(':id/activar')
  @Roles(...ROLES_ADMIN)
  activar(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(cambioEstado)) datos: CambioEstado,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.actividades.cambiarEstado(id, true, datos.motivo, autor);
  }

  // ── Ayuda memoria: partidas sugeridas por actividad ──

  @Post(':id/partidas')
  @Roles(...ROLES_ADMIN)
  agregarPartida(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(vincularPartida)) datos: VincularPartida,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.actividades.agregarPartida(id, datos, autor);
  }

  @Patch('partidas/:vinculoId')
  @Roles(...ROLES_ADMIN)
  editarVinculo(
    @Param('vinculoId', ParseIntPipe) vinculoId: number,
    @Body(new ZodPipe(editarVinculo)) datos: EditarVinculo,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.actividades.editarVinculo(vinculoId, datos, autor);
  }

  @Post('partidas/:vinculoId/quitar')
  @Roles(...ROLES_ADMIN)
  quitarPartida(
    @Param('vinculoId', ParseIntPipe) vinculoId: number,
    @Body(new ZodPipe(cambioEstado)) datos: CambioEstado,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.actividades.quitarPartida(vinculoId, datos.motivo, autor);
  }
}

/**
 * Kit de materiales por actividad y rango de capacidad (REQ-063). Lleva materiales: el SOMA no
 * lo ve (REQ-056); lo editan Gerencia y Coordinación.
 */
@Controller('actividades')
@Roles(...ROLES_CON_MONTOS)
export class KitMaterialesController {
  constructor(private readonly kit: KitMaterialesService) {}

  @Get('kit-materiales/plantilla')
  @Roles(...ROLES_ADMIN)
  async plantilla() {
    const archivo = await this.kit.plantilla();
    return new StreamableFile(archivo, {
      type: TIPO_XLSX,
      disposition: 'attachment; filename="plantilla-kit-materiales.xlsx"',
    });
  }

  @Post('kit-materiales/importar')
  @Roles(...ROLES_ADMIN)
  @UseInterceptors(FileInterceptor('archivo', { limits: { fileSize: MAX_BYTES_IMPORTACION } }))
  importar(
    @UploadedFile() archivo: ArchivoSubido | undefined,
    @Query(new ZodPipe(consultaImportar)) consulta: ConsultaImportar,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.kit.importar(archivo, consulta.simular, autor);
  }

  @Get(':id/kit-materiales')
  listar(
    @Param('id', ParseIntPipe) id: number,
    @Query(new ZodPipe(consultaKit)) filtro: ConsultaKit,
  ) {
    return this.kit.listar(id, filtro);
  }

  @Post(':id/kit-materiales')
  @Roles(...ROLES_ADMIN)
  crear(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(crearKitMaterial)) datos: CrearKitMaterial,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.kit.crear(id, datos, autor);
  }

  @Patch('kit-materiales/:kitId')
  @Roles(...ROLES_ADMIN)
  editar(
    @Param('kitId', ParseIntPipe) kitId: number,
    @Body(new ZodPipe(editarKitMaterial)) datos: EditarKitMaterial,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.kit.editar(kitId, datos, autor);
  }

  @Post('kit-materiales/:kitId/inactivar')
  @Roles(...ROLES_ADMIN)
  inactivar(
    @Param('kitId', ParseIntPipe) kitId: number,
    @Body(new ZodPipe(cambioEstado)) datos: CambioEstado,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.kit.cambiarEstado(kitId, false, datos.motivo, autor);
  }

  @Post('kit-materiales/:kitId/activar')
  @Roles(...ROLES_ADMIN)
  activar(
    @Param('kitId', ParseIntPipe) kitId: number,
    @Body(new ZodPipe(cambioEstado)) datos: CambioEstado,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.kit.cambiarEstado(kitId, true, datos.motivo, autor);
  }
}

@Module({
  imports: [TarifarioModule],
  controllers: [KitMaterialesController, ActividadesController],
  providers: [ActividadesService, KitMaterialesService],
  exports: [ActividadesService, KitMaterialesService],
})
export class ActividadesModule {}
