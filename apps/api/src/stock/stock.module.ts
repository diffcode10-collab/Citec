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
  consultaEntregas,
  ConsultaEntregas,
  ConsultaHistorial,
  consultaHistorial,
  consultaMovimientos,
  ConsultaMovimientos,
  ConsultaStock,
  consultaStock,
  FijarMinimo,
  fijarMinimo,
  registrarMovimiento,
  RegistrarMovimiento,
  RegistrarConteo,
  registrarConteo,
} from './esquemas.js';
import { DemandaMaterialesModule } from '../ejecucion/demanda-materiales.module.js';
import { MovimientosStockService } from './movimientos.service.js';
import { StockService } from './stock.service.js';

/**
 * Stock de materiales por base (REQ-067). Lo consultan todos menos el SOMA (no ve materiales) y
 * lo registran los roles de la operación, solo en sus bases.
 */
@Controller('stock-materiales')
@Roles(...ROLES_CON_MONTOS)
export class StockController {
  constructor(
    private readonly stock: StockService,
    private readonly movimientos: MovimientosStockService,
  ) {}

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

  // ───────────── Movimientos de almacén (REQ-116) ─────────────

  /** Servicios programados en el rango y cómo va la entrega de su material. */
  @Get('entregas')
  entregas(
    @Query(new ZodPipe(consultaEntregas)) consulta: ConsultaEntregas,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    return this.movimientos.entregas(consulta, usuario);
  }

  /** Lo que el servicio requiere, lo que ya se llevó y el stock de su base. */
  @Get('servicios/:id')
  materialDelServicio(
    @Param('id', ParseIntPipe) id: number,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    return this.movimientos.delServicio(id, usuario);
  }

  @Get('movimientos')
  listarMovimientos(
    @Query(new ZodPipe(consultaMovimientos)) consulta: ConsultaMovimientos,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    return this.movimientos.listar(consulta, usuario);
  }

  @Post('movimientos')
  @Roles(...ROLES_OPERACION)
  registrarMovimiento(
    @Body(new ZodPipe(registrarMovimiento)) datos: RegistrarMovimiento,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.movimientos.registrar(datos, autor);
  }

  @Get('movimientos/plantilla')
  @Roles(...ROLES_OPERACION)
  async plantillaIngresos() {
    return new StreamableFile(await this.movimientos.plantillaIngresos(), {
      type: TIPO_XLSX,
      disposition: 'attachment; filename="plantilla-ingresos-almacen.xlsx"',
    });
  }

  @Post('movimientos/importar')
  @Roles(...ROLES_OPERACION)
  @UseInterceptors(FileInterceptor('archivo', { limits: { fileSize: MAX_BYTES_IMPORTACION } }))
  importarIngresos(
    @UploadedFile() archivo: ArchivoSubido | undefined,
    @Query(new ZodPipe(consultaImportar)) consulta: ConsultaImportar,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.movimientos.importarIngresos(archivo, consulta.simular, autor);
  }

  @Post('movimientos/:id/anular')
  @Roles(...ROLES_OPERACION)
  anularMovimiento(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(anularConteo)) datos: AnularConteo,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.movimientos.anular(id, datos.motivo, autor);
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
  imports: [DemandaMaterialesModule],
  controllers: [StockController],
  providers: [StockService, MovimientosStockService],
  exports: [StockService],
})
export class StockModule {}
