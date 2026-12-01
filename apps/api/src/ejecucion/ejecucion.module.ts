import {
  Body,
  Controller,
  Get,
  Module,
  Param,
  ParseIntPipe,
  Post,
  Query,
  StreamableFile,
} from '@nestjs/common';
import { ArchivosModule } from '../archivos/archivos.module.js';
import { TIPO_XLSX } from '../comun/excel.js';
import {
  Roles,
  ROLES_CON_MONTOS,
  ROLES_OPERACION,
  UsuarioActual,
  UsuarioSesion,
} from '../comun/sesion.js';
import { ZodPipe } from '../comun/zod.pipe.js';
import { ParametrosModule } from '../parametros/parametros.module.js';
import { TarifarioModule } from '../tarifario/tarifario.module.js';
import { TipoCambioModule } from '../tipo-cambio/tipo-cambio.module.js';
import { AdicionalesService } from './adicionales.service.js';
import { EjecucionService } from './ejecucion.service.js';
import {
  Anular,
  anular,
  AutorizarAdicional,
  autorizarAdicional,
  ConsultaAdicionales,
  consultaAdicionales,
  ConsultaRequerimiento,
  consultaRequerimiento,
  CrearAdicional,
  crearAdicional,
  Culminar,
  culminar,
  Iniciar,
  iniciar,
  RechazarAdicional,
  rechazarAdicional,
} from './esquemas.js';
import { RequerimientoMaterialesService } from './requerimiento.service.js';

@Controller()
export class EjecucionController {
  constructor(
    private readonly ejecucion: EjecucionService,
    private readonly adicionales: AdicionalesService,
  ) {}

  // ───────────── Inicio y culminación (REQ-027) ─────────────

  @Post('servicios/:id/iniciar')
  @Roles(...ROLES_OPERACION)
  iniciar(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(iniciar)) datos: Iniciar,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.ejecucion.iniciar(id, datos, autor);
  }

  @Post('servicios/:id/culminar')
  @Roles(...ROLES_OPERACION)
  culminar(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(culminar)) datos: Culminar,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.ejecucion.culminar(id, datos, autor);
  }

  // ───────────── Adicionales (REQ-028) ─────────────

  @Get('servicios/:id/adicionales')
  @Roles(...ROLES_CON_MONTOS) // el SOMA no ve montos (REQ-056)
  listarAdicionales(
    @Param('id', ParseIntPipe) id: number,
    @Query(new ZodPipe(consultaAdicionales)) consulta: ConsultaAdicionales,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    return this.adicionales.listar(id, consulta.incluirAnulados ?? false, usuario);
  }

  @Post('servicios/:id/adicionales')
  @Roles(...ROLES_OPERACION)
  crearAdicional(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(crearAdicional)) datos: CrearAdicional,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.adicionales.crear(id, datos, autor);
  }

  @Post('adicionales/:id/autorizar')
  @Roles(...ROLES_OPERACION)
  autorizar(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(autorizarAdicional)) datos: AutorizarAdicional,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.adicionales.autorizar(id, datos, autor);
  }

  @Post('adicionales/:id/rechazar')
  @Roles(...ROLES_OPERACION)
  rechazar(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(rechazarAdicional)) datos: RechazarAdicional,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.adicionales.rechazar(id, datos.comentario, autor);
  }

  @Post('adicionales/:id/anular')
  @Roles(...ROLES_OPERACION)
  anular(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(anular)) datos: Anular,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.adicionales.anular(id, datos.motivo, autor);
  }
}

// El SOMA no ve montos (REQ-056).
@Controller('requerimiento-materiales')
@Roles(...ROLES_CON_MONTOS)
export class RequerimientoMaterialesController {
  constructor(private readonly requerimiento: RequerimientoMaterialesService) {}

  @Get()
  calcular(
    @Query(new ZodPipe(consultaRequerimiento)) filtro: ConsultaRequerimiento,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    return this.requerimiento.calcular(filtro, usuario);
  }

  @Get('excel')
  async excel(
    @Query(new ZodPipe(consultaRequerimiento)) filtro: ConsultaRequerimiento,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    const archivo = await this.requerimiento.excel(filtro, usuario);
    const desde = filtro.desde.toISOString().slice(0, 10);
    const hasta = filtro.hasta.toISOString().slice(0, 10);
    return new StreamableFile(archivo, {
      type: TIPO_XLSX,
      disposition: `attachment; filename="requerimiento-materiales-${desde}-a-${hasta}.xlsx"`,
    });
  }
}

@Module({
  imports: [ArchivosModule, TarifarioModule, TipoCambioModule, ParametrosModule],
  controllers: [EjecucionController, RequerimientoMaterialesController],
  providers: [EjecucionService, AdicionalesService, RequerimientoMaterialesService],
  exports: [EjecucionService, AdicionalesService, RequerimientoMaterialesService],
})
export class EjecucionModule {}
