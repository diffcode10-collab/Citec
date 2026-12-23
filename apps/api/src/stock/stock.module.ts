import {
  Body,
  Controller,
  Get,
  Module,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Query,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ArchivoSubido,
  consultaImportar,
  ConsultaImportar,
  MAX_BYTES_IMPORTACION,
  TIPO_XLSX,
} from '../comun/excel.js';
import {
  Roles,
  ROLES_CON_MONTOS,
  ROLES_OPERACION,
  UsuarioActual,
  UsuarioSesion,
} from '../comun/sesion.js';
import { ZodPipe } from '../comun/zod.pipe.js';
import {
  AnularConteo,
  anularConteo,
  ConsultaHistorial,
  consultaHistorial,
  ConsultaStock,
  consultaStock,
  FijarMinimo,
  fijarMinimo,
  RegistrarConteo,
  registrarConteo,
} from './esquemas.js';
import { StockService } from './stock.service.js';

/**
 * Stock de materiales por base (REQ-067). Lo consultan todos menos el SOMA (no ve materiales) y
 * lo registran los roles de la operación, solo en sus bases.
 */
@Controller('stock-materiales')
@Roles(...ROLES_CON_MONTOS)
export class StockController {
  constructor(private readonly stock: StockService) {}

  @Get()
  listar(
    @Query(new ZodPipe(consultaStock)) filtro: ConsultaStock,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    return this.stock.listar(filtro, usuario);
  }

  @Get('conteos')
  historial(
    @Query(new ZodPipe(consultaHistorial)) consulta: ConsultaHistorial,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    return this.stock.historial(consulta, usuario);
  }

  @Post('conteos')
  @Roles(...ROLES_OPERACION)
  registrarConteo(
    @Body(new ZodPipe(registrarConteo)) datos: RegistrarConteo,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.stock.registrarConteo(datos, autor);
  }

  @Post('conteos/:id/anular')
  @Roles(...ROLES_OPERACION)
  anularConteo(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(anularConteo)) datos: AnularConteo,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.stock.anularConteo(id, datos.motivo, autor);
  }

  @Put('minimo')
  @Roles(...ROLES_OPERACION)
  fijarMinimo(
    @Body(new ZodPipe(fijarMinimo)) datos: FijarMinimo,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.stock.fijarMinimo(datos, autor);
  }

  @Get('plantilla')
  @Roles(...ROLES_OPERACION)
  async plantilla() {
    return new StreamableFile(await this.stock.plantilla(), {
      type: TIPO_XLSX,
      disposition: 'attachment; filename="plantilla-stock-materiales.xlsx"',
    });
  }

  @Post('importar')
  @Roles(...ROLES_OPERACION)
  @UseInterceptors(FileInterceptor('archivo', { limits: { fileSize: MAX_BYTES_IMPORTACION } }))
  importar(
    @UploadedFile() archivo: ArchivoSubido | undefined,
    @Query(new ZodPipe(consultaImportar)) consulta: ConsultaImportar,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.stock.importar(archivo, consulta.simular, autor);
  }
}

@Module({
  controllers: [StockController],
  providers: [StockService],
  exports: [StockService],
})
export class StockModule {}
