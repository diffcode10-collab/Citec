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
import { z } from 'zod';
import { Eliminar, eliminar } from '../comun/eliminar.js';
import { ArchivoSubido, MAX_BYTES_IMPORTACION, TIPO_XLSX } from '../comun/excel.js';
import {
  Roles,
  ROLES_ADMIN,
  ROLES_CON_MONTOS,
  ROLES_ELIMINAR,
  UsuarioActual,
  UsuarioSesion,
} from '../comun/sesion.js';
import { ZodPipe } from '../comun/zod.pipe.js';
import {
  ConsultaMateriales,
  consultaMateriales,
  CorreccionPrecio,
  correccionPrecio,
  CrearMaterial,
  crearMaterial,
  EditarMaterial,
  editarMaterial,
  MaterialesService,
  NuevoPrecio,
  nuevoPrecio,
} from './materiales.service.js';

/** Por seguridad, si no se indica, la importación solo se simula. */
const consultaImportar = z.object({
  simular: z
    .enum(['true', 'false'], 'Usa true o false')
    .default('true')
    .transform((v) => v === 'true'),
});
type ConsultaImportar = z.infer<typeof consultaImportar>;

const cambioEstado = z.object({ motivo: z.string().trim().min(3, 'Indica el motivo').max(300) });

// El SOMA no ve montos (REQ-056).
@Controller('materiales')
@Roles(...ROLES_CON_MONTOS)
export class MaterialesController {
  constructor(private readonly materiales: MaterialesService) {}

  @Get()
  listar(@Query(new ZodPipe(consultaMateriales)) filtro: ConsultaMateriales) {
    return this.materiales.listar(filtro);
  }

  // Antes de `:id` para que «plantilla» no se tome como un identificador.
  @Get('plantilla')
  async plantilla() {
    const archivo = await this.materiales.plantilla();
    return new StreamableFile(archivo, {
      type: TIPO_XLSX,
      disposition: 'attachment; filename="plantilla-materiales.xlsx"',
    });
  }

  @Get(':id')
  obtener(@Param('id', ParseIntPipe) id: number) {
    return this.materiales.obtener(id);
  }

  @Post()
  @Roles(...ROLES_ADMIN)
  crear(
    @Body(new ZodPipe(crearMaterial)) datos: CrearMaterial,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.materiales.crear(datos, autor);
  }

  @Patch(':id')
  @Roles(...ROLES_ADMIN)
  editar(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(editarMaterial)) datos: EditarMaterial,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.materiales.editar(id, datos, autor);
  }

  @Post(':id/inactivar')
  @Roles(...ROLES_ADMIN)
  inactivar(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(cambioEstado)) datos: { motivo: string },
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.materiales.cambiarEstado(id, false, datos.motivo, autor);
  }

  @Post(':id/activar')
  @Roles(...ROLES_ADMIN)
  activar(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(cambioEstado)) datos: { motivo: string },
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.materiales.cambiarEstado(id, true, datos.motivo, autor);
  }

  // Un cambio de precio no sobrescribe el anterior: se registra una nueva vigencia.
  @Post(':id/precios')
  @Roles(...ROLES_ADMIN)
  cambiarPrecio(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(nuevoPrecio)) datos: NuevoPrecio,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.materiales.cambiarPrecio(id, datos, autor);
  }

  // Corrige un precio mal cargado (REQ-062); queda en la bitácora con el motivo.
  @Patch(':id/precios/:precioId')
  @Roles(...ROLES_ADMIN)
  corregirPrecio(
    @Param('id', ParseIntPipe) id: number,
    @Param('precioId', ParseIntPipe) precioId: number,
    @Body(new ZodPipe(correccionPrecio)) datos: CorreccionPrecio,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.materiales.corregirPrecio(id, precioId, datos, autor);
  }

  /** REQ-094: elimina un material que nunca se usó (con motivo; queda en la bitácora). */
  @Post(':id/eliminar')
  @Roles(...ROLES_ELIMINAR)
  eliminar(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(eliminar)) datos: Eliminar,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.materiales.eliminar(id, datos.motivo, autor);
  }

  @Post('importar')
  @Roles(...ROLES_ADMIN)
  @UseInterceptors(FileInterceptor('archivo', { limits: { fileSize: MAX_BYTES_IMPORTACION } }))
  importar(
    @UploadedFile() archivo: ArchivoSubido | undefined,
    @Query(new ZodPipe(consultaImportar)) consulta: ConsultaImportar,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.materiales.importar(archivo, consulta.simular, autor);
  }
}

@Module({
  controllers: [MaterialesController],
  providers: [MaterialesService],
  exports: [MaterialesService],
})
export class MaterialesModule {}
