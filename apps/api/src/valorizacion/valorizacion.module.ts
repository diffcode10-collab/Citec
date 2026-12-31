import { Body, Controller, Get, Module, Param, ParseIntPipe, Post, Query } from '@nestjs/common';
import { ActividadesModule } from '../actividades/actividades.module.js';
import {
  Roles,
  ROLES_CON_MONTOS,
  ROLES_OPERACION,
  UsuarioActual,
  UsuarioSesion,
} from '../comun/sesion.js';
import { ZodPipe } from '../comun/zod.pipe.js';
import { Rol } from '../generated/prisma/enums.js';
import { MaterialesModule } from '../materiales/materiales.module.js';
import { NotificacionesModule } from '../notificaciones/notificaciones.module.js';
import { ParametrosModule } from '../parametros/parametros.module.js';
import { TarifarioModule } from '../tarifario/tarifario.module.js';
import { TipoCambioModule } from '../tipo-cambio/tipo-cambio.module.js';
import {
  AgregarLinea,
  agregarLinea,
  CerrarVersion,
  cerrarVersion,
  firmasVersion,
  FirmasVersion,
  CompararVersiones,
  compararVersiones,
  CrearVersion,
  crearVersion,
  EditarLinea,
  editarLinea,
  MarcarRealizada,
  marcarRealizada,
  ObservarVersion,
  observarVersion,
  RegistrarMonto,
  registrarMonto,
  ResolverSugerencias,
  resolverSugerencias,
  ValidarVersion,
  validarVersion,
  EliminarVersion,
  eliminarVersion,
} from './esquemas.js';
import { PerfilesManoObraController, PerfilesManoObraService } from './perfiles.js';
import { ValorizacionService } from './valorizacion.service.js';

// El SOMA no ve montos (REQ-056).
@Controller()
@Roles(...ROLES_CON_MONTOS)
export class ValorizacionController {
  constructor(private readonly valorizacion: ValorizacionService) {}

  // ───────────── Por servicio ─────────────

  @Get('servicios/:servicioId/valorizacion')
  actual(
    @Param('servicioId', ParseIntPipe) servicioId: number,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    return this.valorizacion.actual(servicioId, usuario);
  }

  @Post('servicios/:servicioId/valorizacion')
  @Roles(...ROLES_OPERACION)
  crearVersion(
    @Param('servicioId', ParseIntPipe) servicioId: number,
    @Body(new ZodPipe(crearVersion)) datos: CrearVersion,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.valorizacion.crearVersion(servicioId, datos, autor);
  }

  @Post('servicios/:servicioId/valorizacion/nueva-version')
  @Roles(...ROLES_OPERACION)
  nuevaVersion(
    @Param('servicioId', ParseIntPipe) servicioId: number,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.valorizacion.nuevaVersion(servicioId, autor);
  }

  @Get('servicios/:servicioId/valorizacion/comparar')
  comparar(
    @Param('servicioId', ParseIntPipe) servicioId: number,
    @Query(new ZodPipe(compararVersiones)) consulta: CompararVersiones,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    return this.valorizacion.comparar(servicioId, consulta, usuario);
  }

  /** REQ-076: partidas y materiales que aplican al tanque del servicio. */
  @Get('servicios/:servicioId/recomendaciones-tanque')
  recomendaciones(
    @Param('servicioId', ParseIntPipe) servicioId: number,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    return this.valorizacion.recomendaciones(servicioId, usuario);
  }

  /** REQ-077: adicionales de B.5 usados en servicios de la misma actividad. */
  @Get('servicios/:servicioId/historial-otros')
  historialOtros(
    @Param('servicioId', ParseIntPipe) servicioId: number,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    return this.valorizacion.historialOtros(servicioId, usuario);
  }

  @Get('servicios/:servicioId/diferencias')
  diferencias(
    @Param('servicioId', ParseIntPipe) servicioId: number,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    return this.valorizacion.diferencias(servicioId, usuario);
  }

  @Post('servicios/:servicioId/montos/presentado')
  @Roles(...ROLES_OPERACION)
  registrarPresentado(
    @Param('servicioId', ParseIntPipe) servicioId: number,
    @Body(new ZodPipe(registrarMonto)) datos: RegistrarMonto,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.valorizacion.registrarPresentado(servicioId, datos, autor);
  }

  @Post('servicios/:servicioId/montos/aprobado')
  @Roles(...ROLES_OPERACION)
  registrarAprobado(
    @Param('servicioId', ParseIntPipe) servicioId: number,
    @Body(new ZodPipe(registrarMonto)) datos: RegistrarMonto,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.valorizacion.registrarAprobado(servicioId, datos, autor);
  }

  // ───────────── Por versión ─────────────

  @Get('valorizaciones/:versionId')
  obtener(
    @Param('versionId', ParseIntPipe) versionId: number,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    return this.valorizacion.obtenerVersion(versionId, usuario);
  }

  @Post('valorizaciones/:versionId/lineas')
  @Roles(...ROLES_OPERACION)
  agregarLinea(
    @Param('versionId', ParseIntPipe) versionId: number,
    @Body(new ZodPipe(agregarLinea)) datos: AgregarLinea,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.valorizacion.agregarLinea(versionId, datos, autor);
  }

  @Post('valorizaciones/:versionId/lineas/:lineaId/editar')
  @Roles(...ROLES_OPERACION)
  editarLinea(
    @Param('versionId', ParseIntPipe) versionId: number,
    @Param('lineaId', ParseIntPipe) lineaId: number,
    @Body(new ZodPipe(editarLinea)) datos: EditarLinea,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.valorizacion.editarLinea(versionId, lineaId, datos, autor);
  }

  @Post('valorizaciones/:versionId/lineas/:lineaId/quitar')
  @Roles(...ROLES_OPERACION)
  quitarLinea(
    @Param('versionId', ParseIntPipe) versionId: number,
    @Param('lineaId', ParseIntPipe) lineaId: number,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.valorizacion.quitarLinea(versionId, lineaId, autor);
  }

  @Post('valorizaciones/:versionId/lineas/:lineaId/realizada')
  @Roles(...ROLES_OPERACION)
  marcarRealizada(
    @Param('versionId', ParseIntPipe) versionId: number,
    @Param('lineaId', ParseIntPipe) lineaId: number,
    @Body(new ZodPipe(marcarRealizada)) datos: MarcarRealizada,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.valorizacion.marcarRealizada(versionId, lineaId, datos.realizada, autor);
  }

  /** REQ-090: firmas que imprime el documento (lo escrito o, si no, los valores por defecto). */
  @Get('valorizaciones/:versionId/firmas')
  firmas(
    @Param('versionId', ParseIntPipe) versionId: number,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    return this.valorizacion.firmas(versionId, usuario);
  }

  @Post('valorizaciones/:versionId/firmas')
  @Roles(...ROLES_OPERACION)
  guardarFirmas(
    @Param('versionId', ParseIntPipe) versionId: number,
    @Body(new ZodPipe(firmasVersion)) datos: FirmasVersion,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.valorizacion.guardarFirmas(versionId, datos, autor);
  }

  @Post('valorizaciones/:versionId/cerrar')
  @Roles(...ROLES_OPERACION)
  cerrar(
    @Param('versionId', ParseIntPipe) versionId: number,
    @Body(new ZodPipe(cerrarVersion)) datos: CerrarVersion,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.valorizacion.cerrar(versionId, datos, autor);
  }

  /** Elimina una versión que sobra; su copia queda en la bitácora (REQ-142). */
  @Post('valorizaciones/:versionId/eliminar')
  @Roles(...ROLES_OPERACION)
  eliminar(
    @Param('versionId', ParseIntPipe) versionId: number,
    @Body(new ZodPipe(eliminarVersion)) datos: EliminarVersion,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.valorizacion.eliminar(versionId, datos, autor);
  }

  @Post('valorizaciones/:versionId/enviar-validacion')
  @Roles(...ROLES_OPERACION)
  enviarValidacion(
    @Param('versionId', ParseIntPipe) versionId: number,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.valorizacion.enviarValidacion(versionId, autor);
  }

  /** Regla R4: solo Coordinación pasa una valorización a FINAL. */
  @Post('valorizaciones/:versionId/validar')
  @Roles(Rol.COORDINACION)
  validar(
    @Param('versionId', ParseIntPipe) versionId: number,
    @Body(new ZodPipe(validarVersion)) datos: ValidarVersion,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.valorizacion.validar(versionId, datos, autor);
  }

  @Post('valorizaciones/:versionId/observar')
  @Roles(Rol.COORDINACION)
  observar(
    @Param('versionId', ParseIntPipe) versionId: number,
    @Body(new ZodPipe(observarVersion)) datos: ObservarVersion,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.valorizacion.observar(versionId, datos, autor);
  }

  @Get('valorizaciones/:versionId/sugerencias')
  listarSugerencias(
    @Param('versionId', ParseIntPipe) versionId: number,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    return this.valorizacion.listarSugerencias(versionId, usuario);
  }

  @Post('valorizaciones/:versionId/sugerencias')
  @Roles(...ROLES_OPERACION)
  generarSugerencias(
    @Param('versionId', ParseIntPipe) versionId: number,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.valorizacion.generarSugerencias(versionId, autor);
  }

  @Post('valorizaciones/:versionId/sugerencias/resolver')
  @Roles(...ROLES_OPERACION)
  resolverSugerencias(
    @Param('versionId', ParseIntPipe) versionId: number,
    @Body(new ZodPipe(resolverSugerencias)) datos: ResolverSugerencias,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.valorizacion.resolverSugerencias(versionId, datos, autor);
  }

  // ── Materiales del kit en A. Suministros (REQ-063) ──

  @Get('valorizaciones/:versionId/sugerencias-materiales')
  listarSugerenciasMateriales(
    @Param('versionId', ParseIntPipe) versionId: number,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    return this.valorizacion.listarSugerenciasMateriales(versionId, usuario);
  }

  @Post('valorizaciones/:versionId/sugerencias-materiales')
  @Roles(...ROLES_OPERACION)
  generarSugerenciasMateriales(
    @Param('versionId', ParseIntPipe) versionId: number,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.valorizacion.generarSugerenciasMateriales(versionId, autor);
  }

  @Post('valorizaciones/:versionId/sugerencias-materiales/resolver')
  @Roles(...ROLES_OPERACION)
  resolverSugerenciasMateriales(
    @Param('versionId', ParseIntPipe) versionId: number,
    @Body(new ZodPipe(resolverSugerencias)) datos: ResolverSugerencias,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.valorizacion.resolverSugerenciasMateriales(versionId, datos, autor);
  }
}

@Module({
  imports: [
    TarifarioModule,
    MaterialesModule,
    ParametrosModule,
    TipoCambioModule,
    ActividadesModule,
    NotificacionesModule,
  ],
  controllers: [ValorizacionController, PerfilesManoObraController],
  providers: [ValorizacionService, PerfilesManoObraService],
  exports: [ValorizacionService],
})
export class ValorizacionModule {}
