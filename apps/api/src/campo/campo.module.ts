import {
  Body,
  Controller,
  Get,
  Header,
  Headers,
  HttpCode,
  Ip,
  Module,
  Param,
  ParseIntPipe,
  Post,
  Query,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ActaLiquidacionModule, entregar } from '../acta-liquidacion/acta-liquidacion.module.js';
import { MAX_BYTES_FOTO } from '../acta-liquidacion/expediente.service.js';
import type { ArchivoRecibido } from '../archivos/almacenamiento.js';
import { ArchivosModule } from '../archivos/archivos.module.js';
import { AuthService } from '../auth/auth.service.js';
import {
  Campo,
  PermiteClaveTemporal,
  Publico,
  Roles,
  ROLES_OPERACION,
  UsuarioActual,
  UsuarioSesion,
} from '../comun/sesion.js';
import { ZodPipe } from '../comun/zod.pipe.js';
import { Rol } from '../generated/prisma/enums.js';
import { EjecucionModule } from '../ejecucion/ejecucion.module.js';
import { NotificacionesModule } from '../notificaciones/notificaciones.module.js';
import { CampoService } from './campo.service.js';
import {
  AtenderReporte,
  atenderReporte,
  CambioClaveCampo,
  cambioClaveCampo,
  CredencialesCampo,
  credencialesCampo,
  DescartarReporte,
  descartarReporte,
  DevolverInforme,
  devolverInforme,
  EnvioFoto,
  envioFoto,
  EnvioOperaciones,
  envioOperaciones,
  FiltroHistorial,
  filtroHistorial,
  TokenCampo,
  tokenCampo,
} from './esquemas.js';
import { InformeCampoService, ROLES_OK_INFORME } from './informe.service.js';
import { ReportesCampoService } from './reportes.service.js';

/**
 * Rutas de la app de campo (REQ-101). La sesión no usa cookies: el teléfono guarda el token de
 * refresco y lo envía en el cuerpo. Solo entra el rol CAMPO (lo exige `AuthGuard` con `@Campo()`).
 */
@Controller('campo')
@Campo()
export class CampoController {
  constructor(
    private readonly auth: AuthService,
    private readonly campo: CampoService,
  ) {}

  @Publico()
  @Post('login')
  @HttpCode(200)
  login(
    @Body(new ZodPipe(credencialesCampo)) datos: CredencialesCampo,
    @Ip() ip: string,
    @Headers('user-agent') agente?: string,
  ) {
    return this.auth.iniciarSesion(datos.usuario, datos.clave, { ip, agente }, 'campo');
  }

  @Publico()
  @Post('renovar')
  @HttpCode(200)
  renovar(@Body(new ZodPipe(tokenCampo)) datos: TokenCampo) {
    return this.auth.renovarCampo(datos.refreshToken);
  }

  @Publico()
  @Post('salir')
  @HttpCode(204)
  async salir(@Body(new ZodPipe(tokenCampo)) datos: TokenCampo) {
    await this.auth.cerrarSesion(datos.refreshToken);
  }

  @Post('cambiar-clave')
  @PermiteClaveTemporal()
  @HttpCode(204)
  async cambiarClave(
    @Body(new ZodPipe(cambioClaveCampo)) datos: CambioClaveCampo,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    await this.auth.cambiarClave(usuario, datos.claveActual, datos.claveNueva);
  }

  /** Lo programado para el técnico, con todo lo necesario para trabajar sin señal. */
  @Get('servicios')
  servicios(@UsuarioActual() usuario: UsuarioSesion) {
    return this.campo.servicios(usuario);
  }

  /** Los días que el técnico ya trabajó, para consultarlos (REQ-159). */
  @Get('historial')
  historial(
    @Query(new ZodPipe(filtroHistorial)) filtro: FiltroHistorial,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    return this.campo.historial(filtro, usuario);
  }

  @Get('historial/:diaId')
  delHistorial(
    @Param('diaId', ParseIntPipe) diaId: number,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    return this.campo.delHistorial(diaId, usuario);
  }

  /** Lo que se hizo en campo. Siempre responde 200 con el resultado de cada operación. */
  @Post('operaciones')
  @HttpCode(200)
  async operaciones(
    @Body(new ZodPipe(envioOperaciones)) datos: EnvioOperaciones,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    return { resultados: await this.campo.aplicar(datos.operaciones, usuario) };
  }

  /** Una foto del informe, para verla o volver a tomarla (REQ-148). */
  @Get('fotos/:adjuntoId')
  @Header('X-Content-Type-Options', 'nosniff')
  async abrirFoto(
    @Param('adjuntoId', ParseIntPipe) adjuntoId: number,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    return entregar(await this.campo.abrirFoto(adjuntoId, usuario), true);
  }

  /** Una foto del informe, con su archivo (`multipart/form-data`, campo `archivo`). */
  @Post('fotos')
  @HttpCode(200)
  @UseInterceptors(
    FileInterceptor('archivo', { limits: { fileSize: MAX_BYTES_FOTO, files: 1, fields: 20 } }),
  )
  foto(
    @Body(new ZodPipe(envioFoto)) datos: EnvioFoto,
    @UploadedFile() archivo: ArchivoRecibido | undefined,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    return this.campo.subirFoto(datos, archivo, usuario);
  }
}

/** Lo que la oficina ve y resuelve de lo que se informó desde la app (REQ-104, REQ-105). */
@Controller()
export class ReportesCampoController {
  constructor(private readonly reportes: ReportesCampoService) {}

  /** Partidas cotizadas con la marca del líder y sus reportes. No lleva montos. */
  @Get('servicios/:id/reportes-campo')
  delServicio(@Param('id', ParseIntPipe) id: number, @UsuarioActual() usuario: UsuarioSesion) {
    return this.reportes.delServicio(id, usuario);
  }

  /** Lo que espera a la oficina en las bases del usuario, para el panel de Inicio (REQ-105). */
  @Get('reportes-campo/pendientes')
  pendientes(@UsuarioActual() usuario: UsuarioSesion) {
    return this.reportes.pendientes(usuario);
  }

  @Post('reportes-campo/:id/atender')
  @Roles(...ROLES_OPERACION, Rol.SOMA)
  atender(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(atenderReporte)) datos: AtenderReporte,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.reportes.atender(id, datos.nota, autor);
  }

  @Post('reportes-campo/:id/descartar')
  @Roles(...ROLES_OPERACION)
  descartar(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(descartarReporte)) datos: DescartarReporte,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.reportes.descartar(id, datos.motivo, autor);
  }
}

/** El informe que envía la cuadrilla y el OK del analista (REQ-151). No lleva montos. */
@Controller()
export class InformeCampoController {
  constructor(private readonly informes: InformeCampoService) {}

  @Get('servicios/:id/informe-campo')
  delServicio(@Param('id', ParseIntPipe) id: number, @UsuarioActual() usuario: UsuarioSesion) {
    return this.informes.delServicio(id, usuario);
  }

  @Get('servicios/:id/informe-campo/fotos/:adjuntoId')
  @Header('X-Content-Type-Options', 'nosniff')
  async abrirFoto(
    @Param('id', ParseIntPipe) id: number,
    @Param('adjuntoId', ParseIntPipe) adjuntoId: number,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    return entregar(await this.informes.abrirFoto(id, adjuntoId, usuario), true);
  }

  @Post('informes-campo/:id/aprobar')
  @Roles(...ROLES_OK_INFORME)
  aprobar(@Param('id', ParseIntPipe) id: number, @UsuarioActual() autor: UsuarioSesion) {
    return this.informes.aprobar(id, autor);
  }

  @Post('informes-campo/:id/devolver')
  @Roles(...ROLES_OK_INFORME)
  devolver(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(devolverInforme)) datos: DevolverInforme,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.informes.devolver(id, datos.motivo, autor);
  }
}

@Module({
  imports: [EjecucionModule, ActaLiquidacionModule, ArchivosModule, NotificacionesModule],
  controllers: [CampoController, ReportesCampoController, InformeCampoController],
  providers: [CampoService, ReportesCampoService, InformeCampoService],
})
export class CampoModule {}
