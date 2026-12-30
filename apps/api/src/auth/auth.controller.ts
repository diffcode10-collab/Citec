import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { PermiteClaveTemporal, Publico, UsuarioActual, UsuarioSesion } from '../comun/sesion.js';
import { ZodPipe } from '../comun/zod.pipe.js';
import { AccesosService, type Origen } from './accesos.service.js';
import { AuthService, DIAS_SESION } from './auth.service.js';
import { RecuperacionService } from './recuperacion.service.js';

const COOKIE = 'citec_rt';

const credenciales = z.object({
  usuario: z.string().min(1, 'Ingresa tu usuario').max(60),
  clave: z.string().min(1, 'Ingresa tu contraseña').max(200),
});

const recuperacion = z.object({
  usuario: z.string().trim().min(1, 'Ingresa tu usuario o tu correo').max(160),
});

const origenDe = (peticion: Request): Origen => ({
  ip: peticion.ip,
  agente: peticion.headers['user-agent'],
});

const cambioClave = z.object({
  claveActual: z.string().min(1).max(200),
  claveNueva: z.string().min(10, 'La contraseña debe tener al menos 10 caracteres').max(200),
});

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly accesos: AccesosService,
    private readonly recuperacion: RecuperacionService,
    private readonly config: ConfigService,
  ) {}

  @Publico()
  @Post('login')
  @HttpCode(200)
  async login(
    @Body(new ZodPipe(credenciales)) datos: z.infer<typeof credenciales>,
    @Req() peticion: Request,
    @Res({ passthrough: true }) respuesta: Response,
  ) {
    const { refreshToken, ...resultado } = await this.auth.iniciarSesion(
      datos.usuario,
      datos.clave,
      origenDe(peticion),
    );
    this.ponerCookie(respuesta, refreshToken);
    return resultado;
  }

  @Publico()
  @Post('refresh')
  @HttpCode(200)
  async refresh(@Req() peticion: Request, @Res({ passthrough: true }) respuesta: Response) {
    const { refreshToken, ...resultado } = await this.auth.renovar(
      peticion.cookies?.[COOKIE],
      origenDe(peticion),
    );
    this.ponerCookie(respuesta, refreshToken);
    return resultado;
  }

  @Publico()
  @Post('logout')
  @HttpCode(204)
  async logout(@Req() peticion: Request, @Res({ passthrough: true }) respuesta: Response) {
    await this.auth.cerrarSesion(peticion.cookies?.[COOKIE]);
    respuesta.clearCookie(COOKIE, { path: '/api/auth' });
  }

  /** «Olvidé mi contraseña» (REQ-128). La respuesta no dice si la cuenta existe. */
  @Publico()
  @Post('recuperar')
  @HttpCode(202)
  async recuperar(
    @Body(new ZodPipe(recuperacion)) datos: z.infer<typeof recuperacion>,
    @Req() peticion: Request,
  ) {
    await this.recuperacion.pedir(datos.usuario, origenDe(peticion));
    return { ok: true };
  }

  @Get('yo')
  @PermiteClaveTemporal()
  yo(@UsuarioActual() { sesionId: _sesionId, ...usuario }: UsuarioSesion) {
    return usuario;
  }

  /** Sesiones abiertas de quien pregunta (REQ-128). */
  @Get('sesiones')
  sesiones(@UsuarioActual() usuario: UsuarioSesion) {
    return this.accesos.sesiones(usuario.id, usuario.sesionId);
  }

  @Post('sesiones/cerrar-otras')
  @HttpCode(200)
  cerrarOtras(@UsuarioActual() usuario: UsuarioSesion) {
    return this.accesos.cerrarTodas(usuario.id, usuario.id, usuario.sesionId);
  }

  @Post('sesiones/:id/cerrar')
  @HttpCode(204)
  async cerrarUna(
    @UsuarioActual() usuario: UsuarioSesion,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    await this.accesos.cerrarUna(usuario.id, id);
  }

  /**
   * Cambia la clave del usuario en sesión. Conserva la sesión desde la que se cambia y cierra
   * las demás.
   */
  @Post('cambiar-clave')
  @PermiteClaveTemporal()
  @HttpCode(204)
  async cambiarClave(
    @UsuarioActual() usuario: UsuarioSesion,
    @Body(new ZodPipe(cambioClave)) datos: z.infer<typeof cambioClave>,
  ) {
    await this.auth.cambiarClave(usuario, datos.claveActual, datos.claveNueva);
  }

  private ponerCookie(respuesta: Response, token: string) {
    respuesta.cookie(COOKIE, token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: this.config.get('NODE_ENV') === 'production',
      path: '/api/auth',
      maxAge: DIAS_SESION * 86_400_000,
    });
  }
}
