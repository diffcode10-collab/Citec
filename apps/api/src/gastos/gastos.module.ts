import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  Module,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  StreamableFile,
  UploadedFile,
  UseFilters,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ArchivoRecibido,
  disposicionDescarga,
  MAX_BYTES_ARCHIVO,
} from '../archivos/almacenamiento.js';
import { ArchivoGrandeFilter, ArchivosModule } from '../archivos/archivos.module.js';
import { Eliminar, eliminar } from '../comun/eliminar.js';
import {
  Modulo,
  Roles,
  ROLES_CON_MONTOS,
  ROLES_OPERACION,
  UsuarioActual,
  UsuarioSesion,
} from '../comun/sesion.js';
import { ZodPipe } from '../comun/zod.pipe.js';
import { nombreArchivo } from '../documentos/formato.js';
import { EjecucionModule } from '../ejecucion/ejecucion.module.js';
import {
  BuscarServicios,
  buscarServicios,
  CrearGasto,
  crearGasto,
  CrearGastoPrevisto,
  crearGastoPrevisto,
  FiltroGastos,
  filtroGastos,
  GuardarRendicion,
  guardarRendicion,
  PaginaGastos,
  paginaGastos,
  TIPOS_COMPROBANTE,
  TipoComprobante,
} from './esquemas.js';
import { GastosService } from './gastos.service.js';

function tipoComprobante(tipo: string): TipoComprobante {
  if (!TIPOS_COMPROBANTE.includes(tipo as TipoComprobante)) {
    throw new BadRequestException('El comprobante debe ser abono, sustento o saldo');
  }
  return tipo as TipoComprobante;
}

/** Módulo Gastos (REQ-098). Solo entran los roles con permiso del módulo (REQ-096). */
@Controller('gastos')
@Modulo('GASTOS')
export class GastosController {
  constructor(private readonly gastos: GastosService) {}

  @Get()
  listar(
    @Query(new ZodPipe(paginaGastos)) filtro: PaginaGastos,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    return this.gastos.listar(filtro, usuario);
  }

  /** Todos los gastos del filtro en Excel. */
  @Get('exportar.xlsx')
  async exportar(
    @Query(new ZodPipe(filtroGastos)) filtro: FiltroGastos,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    const archivo = await this.gastos.excel(filtro, usuario);
    return new StreamableFile(archivo, {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      disposition: `attachment; filename="${nombreArchivo('gastos', 'xlsx')}"`,
    });
  }

  /** Servicios a los que se puede asociar un gasto (REQ-139): abiertos y ya ejecutados. */
  @Get('servicios')
  servicios(
    @Query(new ZodPipe(buscarServicios)) { q }: BuscarServicios,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    return this.gastos.buscarServicios(q, usuario);
  }

  /** Gasto a cargo de un responsable, con o sin servicio. */
  @Post()
  crear(@Body(new ZodPipe(crearGasto)) datos: CrearGasto, @UsuarioActual() autor: UsuarioSesion) {
    return this.gastos.crear(datos, autor);
  }

  @Get(':id')
  obtener(@Param('id', ParseIntPipe) id: number, @UsuarioActual() usuario: UsuarioSesion) {
    return this.gastos.obtener(id, usuario);
  }

  @Patch(':id')
  guardar(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(guardarRendicion)) datos: GuardarRendicion,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.gastos.guardar(id, datos, autor);
  }

  /**
   * Elimina un gasto con motivo (REQ-139), también el del registro diario. Sale de la lista y de
   * la valorización abierta; el registro y sus comprobantes se conservan y queda en la bitácora.
   */
  @Post(':id/eliminar')
  eliminar(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(eliminar)) datos: Eliminar,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.gastos.eliminar(id, datos.motivo, autor);
  }

  /** Adjunta (o reemplaza) el comprobante del depósito, el sustento o el comprobante del saldo. */
  @Post(':id/comprobantes/:tipo')
  @UseFilters(ArchivoGrandeFilter)
  @UseInterceptors(
    FileInterceptor('archivo', { limits: { fileSize: MAX_BYTES_ARCHIVO, files: 1, fields: 5 } }),
  )
  subirComprobante(
    @Param('id', ParseIntPipe) id: number,
    @Param('tipo') tipo: string,
    @UploadedFile() archivo: ArchivoRecibido | undefined,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.gastos.subirComprobante(id, tipoComprobante(tipo), archivo, autor);
  }

  @Get(':id/comprobantes/:tipo')
  @Header('X-Content-Type-Options', 'nosniff')
  async descargarComprobante(
    @Param('id', ParseIntPipe) id: number,
    @Param('tipo') tipo: string,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    const { flujo, nombre, mime, tamano } = await this.gastos.abrirComprobante(
      id,
      tipoComprobante(tipo),
      usuario,
    );
    return new StreamableFile(flujo, {
      type: mime,
      length: tamano,
      disposition: disposicionDescarga(nombre),
    });
  }
}

/**
 * Gastos previstos y asociados en la ficha del servicio (REQ-140). Van aparte del módulo: los
 * registra quien opera el servicio, tenga o no acceso a la rendición.
 */
@Controller('servicios/:id')
export class GastosDelServicioController {
  constructor(private readonly gastos: GastosService) {}

  @Get('gastos-asociados')
  @Roles(...ROLES_CON_MONTOS)
  listar(@Param('id', ParseIntPipe) id: number, @UsuarioActual() usuario: UsuarioSesion) {
    return this.gastos.delServicio(id, usuario);
  }

  @Post('gastos-previstos')
  @Roles(...ROLES_OPERACION)
  crear(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(crearGastoPrevisto)) datos: CrearGastoPrevisto,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.gastos.crear({ ...datos, servicioId: id, previsto: true }, autor);
  }

  @Post('gastos-previstos/:gastoId/eliminar')
  @Roles(...ROLES_OPERACION)
  eliminar(
    @Param('id', ParseIntPipe) id: number,
    @Param('gastoId', ParseIntPipe) gastoId: number,
    @Body(new ZodPipe(eliminar)) datos: Eliminar,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.gastos.eliminarPrevisto(id, gastoId, datos.motivo, autor);
  }
}

@Module({
  imports: [ArchivosModule, EjecucionModule],
  controllers: [GastosController, GastosDelServicioController],
  providers: [GastosService],
})
export class GastosModule {}
