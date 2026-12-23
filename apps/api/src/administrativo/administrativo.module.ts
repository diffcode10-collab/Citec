import {
  Body,
  Controller,
  Get,
  Module,
  Param,
  ParseIntPipe,
  Patch,
  Query,
  StreamableFile,
} from '@nestjs/common';
import { Modulo, UsuarioActual, UsuarioSesion } from '../comun/sesion.js';
import { ZodPipe } from '../comun/zod.pipe.js';
import { nombreArchivo } from '../documentos/formato.js';
import { ParametrosModule } from '../parametros/parametros.module.js';
import { AdministrativoService } from './administrativo.service.js';
import {
  FiltroAdministrativo,
  filtroAdministrativo,
  GuardarControlAdministrativo,
  guardarControlAdministrativo,
  PaginaAdministrativo,
  paginaAdministrativo,
} from './esquemas.js';

/** Módulo Administrativo (REQ-097). Solo entran los roles con permiso del módulo (REQ-096). */
@Controller('administrativo')
@Modulo('ADMINISTRATIVO')
export class AdministrativoController {
  constructor(private readonly administrativo: AdministrativoService) {}

  @Get()
  listar(
    @Query(new ZodPipe(paginaAdministrativo)) filtro: PaginaAdministrativo,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    return this.administrativo.listar(filtro, usuario);
  }

  /** Todos los registros del filtro, con las columnas del control en Excel. */
  @Get('exportar.xlsx')
  async exportar(
    @Query(new ZodPipe(filtroAdministrativo)) filtro: FiltroAdministrativo,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    const archivo = await this.administrativo.excel(filtro, usuario);
    return new StreamableFile(archivo, {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      disposition: `attachment; filename="${nombreArchivo('control-administrativo', 'xlsx')}"`,
    });
  }

  @Get(':servicioId')
  obtener(
    @Param('servicioId', ParseIntPipe) servicioId: number,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    return this.administrativo.obtener(servicioId, usuario);
  }

  @Patch(':servicioId')
  guardar(
    @Param('servicioId', ParseIntPipe) servicioId: number,
    @Body(new ZodPipe(guardarControlAdministrativo)) datos: GuardarControlAdministrativo,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.administrativo.guardar(servicioId, datos, autor);
  }
}

@Module({
  imports: [ParametrosModule],
  controllers: [AdministrativoController],
  providers: [AdministrativoService],
})
export class AdministrativoModule {}
