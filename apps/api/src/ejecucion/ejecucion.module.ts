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
import { ActividadesModule } from '../actividades/actividades.module.js';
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
import { DocumentosModule } from '../documentos/documentos.module.js';
import { MaterialesModule } from '../materiales/materiales.module.js';
import { ParametrosModule } from '../parametros/parametros.module.js';
import { TarifarioModule } from '../tarifario/tarifario.module.js';
import { TipoCambioModule } from '../tipo-cambio/tipo-cambio.module.js';
import { ValorizacionModule } from '../valorizacion/valorizacion.module.js';
import { AdicionalesService } from './adicionales.service.js';
import { EjecucionService } from './ejecucion.service.js';
import {
  Anular,
  anular,
  RegistrarGasto,
  registrarGasto,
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
import { RegistroDiarioService } from './registro-diario.service.js';
import { DemandaMaterialesModule } from './demanda-materiales.module.js';
import { RequerimientoMaterialesService } from './requerimiento.service.js';

@Controller()
export class EjecucionController {
  constructor(
    private readonly ejecucion: EjecucionService,
    private readonly adicionales: AdicionalesService,
    private readonly registroDiario: RegistroDiarioService,
  ) {}

  // ───────────── Registro diario (REQ-058) ─────────────

  /**
   * Historial día por día con lo realizado y lo gastado. Va aparte de `GET /servicios/:id/dias`
   * (programación) porque lleva costos: el SOMA no ve montos (REQ-056).
   */
  @Get('servicios/:id/registro-diario')
  @Roles(...ROLES_CON_MONTOS)
  registro(@Param('id', ParseIntPipe) id: number, @UsuarioActual() usuario: UsuarioSesion) {
    return this.registroDiario.listar(id, usuario);
  }

  @Post('servicios/:id/dias/:diaId/gastos')
  @Roles(...ROLES_OPERACION)
  registrarGasto(
    @Param('id', ParseIntPipe) id: number,
    @Param('diaId', ParseIntPipe) diaId: number,
    @Body(new ZodPipe(registrarGasto)) datos: RegistrarGasto,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.registroDiario.registrarGasto(id, diaId, datos, autor);
  }

  @Post('servicios/:id/gastos/:gastoId/anular')
  @Roles(...ROLES_OPERACION)
  anularGasto(
    @Param('id', ParseIntPipe) id: number,
    @Param('gastoId', ParseIntPipe) gastoId: number,
    @Body(new ZodPipe(anular)) datos: Anular,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.registroDiario.anularGasto(id, gastoId, datos.motivo, autor);
  }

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

  /** REQ-083: vehículo cuyo odómetro se puede registrar al culminar. */
  @Get('servicios/:id/vehiculo')
  vehiculo(@Param('id', ParseIntPipe) id: number, @UsuarioActual() usuario: UsuarioSesion) {
    return this.ejecucion.vehiculo(id, usuario);
  }

  /** REQ-125: fotos obligatorias que faltan para culminar. */
  @Get('servicios/:id/evidencias-pendientes')
  evidenciasPendientes(
    @Param('id', ParseIntPipe) id: number,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    return this.ejecucion.evidenciasPendientes(id, usuario);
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

  /** REQ-116: qué pedir para atender el rango y dejar el stock en su mínimo. */
  @Get('pedido')
  pedido(
    @Query(new ZodPipe(consultaRequerimiento)) filtro: ConsultaRequerimiento,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    return this.requerimiento.pedido(filtro, usuario);
  }

  /** REQ-084: el requerimiento en PDF, con los mismos filtros de la pantalla. */
  @Get('pdf')
  async pdf(
    @Query(new ZodPipe(consultaRequerimiento)) filtro: ConsultaRequerimiento,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    const archivo = await this.requerimiento.pdfDocumento(filtro, usuario);
    const desde = filtro.desde.toISOString().slice(0, 10);
    const hasta = filtro.hasta.toISOString().slice(0, 10);
    return new StreamableFile(archivo, {
      type: 'application/pdf',
      disposition: `attachment; filename="requerimiento-materiales-${desde}-a-${hasta}.pdf"`,
    });
  }
}

@Module({
  imports: [
    ActividadesModule,
    ArchivosModule,
    DemandaMaterialesModule,
    DocumentosModule,
    TarifarioModule,
    TipoCambioModule,
    ParametrosModule,
    MaterialesModule,
    ValorizacionModule,
  ],
  controllers: [EjecucionController, RequerimientoMaterialesController],
  providers: [
    EjecucionService,
    AdicionalesService,
    RegistroDiarioService,
    RequerimientoMaterialesService,
  ],
  exports: [
    EjecucionService,
    AdicionalesService,
    RegistroDiarioService,
    RequerimientoMaterialesService,
  ],
})
export class EjecucionModule {}
