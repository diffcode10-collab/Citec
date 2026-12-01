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
import {
  Roles,
  ROLES_ADMIN,
  ROLES_CON_MONTOS,
  UsuarioActual,
  UsuarioSesion,
} from '../comun/sesion.js';
import { ZodPipe } from '../comun/zod.pipe.js';
import { ArchivoSubido, MAX_BYTES_IMPORTACION, TIPO_XLSX } from '../comun/excel.js';
import {
  ConsultaPartidas,
  consultaPartidas,
  CrearPartida,
  crearPartida,
  EditarPartida,
  editarPartida,
  NuevaTarifa,
  nuevaTarifa,
  TarifarioService,
} from './tarifario.service.js';

/** Por seguridad, si no se indica, la importación solo se simula. */
const consultaImportar = z.object({
  simular: z
    .enum(['true', 'false'], 'Usa true o false')
    .default('true')
    .transform((v) => v === 'true'),
});
type ConsultaImportar = z.infer<typeof consultaImportar>;

// El SOMA no ve montos (REQ-056).
@Controller('partidas')
@Roles(...ROLES_CON_MONTOS)
export class TarifarioController {
  constructor(private readonly tarifario: TarifarioService) {}

  @Get()
  listar(@Query(new ZodPipe(consultaPartidas)) filtro: ConsultaPartidas) {
    return this.tarifario.listar(filtro);
  }

  // Antes de `:id` para que no se confunda la palabra «plantilla» con un identificador.
  @Get('plantilla')
  async plantilla() {
    const archivo = await this.tarifario.plantilla();
    return new StreamableFile(archivo, {
      type: TIPO_XLSX,
      disposition: 'attachment; filename="plantilla-partidas.xlsx"',
    });
  }

  @Get(':id')
  obtener(@Param('id', ParseIntPipe) id: number) {
    return this.tarifario.obtener(id);
  }

  @Post()
  @Roles(...ROLES_ADMIN)
  crear(
    @Body(new ZodPipe(crearPartida)) datos: CrearPartida,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.tarifario.crear(datos, autor);
  }

  @Patch(':id')
  @Roles(...ROLES_ADMIN)
  editar(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(editarPartida)) datos: EditarPartida,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.tarifario.editar(id, datos, autor);
  }

  @Post(':id/inactivar')
  @Roles(...ROLES_ADMIN)
  inactivar(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(z.object({ motivo: z.string().trim().min(3, 'Indica el motivo').max(300) })))
    datos: { motivo: string },
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.tarifario.cambiarEstado(id, false, datos.motivo, autor);
  }

  @Post(':id/activar')
  @Roles(...ROLES_ADMIN)
  activar(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(z.object({ motivo: z.string().trim().min(3, 'Indica el motivo').max(300) })))
    datos: { motivo: string },
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.tarifario.cambiarEstado(id, true, datos.motivo, autor);
  }

  // Una tarifa no se sobrescribe: se registra una nueva vigencia.
  @Post(':id/tarifas')
  @Roles(...ROLES_ADMIN)
  cambiarTarifa(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(nuevaTarifa)) datos: NuevaTarifa,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.tarifario.cambiarTarifa(id, datos, autor);
  }

  @Post('importar')
  @Roles(...ROLES_ADMIN)
  @UseInterceptors(FileInterceptor('archivo', { limits: { fileSize: MAX_BYTES_IMPORTACION } }))
  importar(
    @UploadedFile() archivo: ArchivoSubido | undefined,
    @Query(new ZodPipe(consultaImportar)) consulta: ConsultaImportar,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.tarifario.importar(archivo, consulta.simular, autor);
  }
}

@Module({
  controllers: [TarifarioController],
  providers: [TarifarioService],
  exports: [TarifarioService],
})
export class TarifarioModule {}
