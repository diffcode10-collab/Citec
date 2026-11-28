import { Body, Controller, Get, HttpCode, Post, Req, Res } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { Publico, UsuarioActual, UsuarioSesion } from '../comun/sesion.js';
import { ZodPipe } from '../comun/zod.pipe.js';
import { AuthService, DIAS_SESION } from './auth.service.js';

const COOKIE = 'citec_rt';

const credenciales = z.object({
  usuario: z.string().min(1, 'Ingresa tu usuario').max(60),
  clave: z.string().min(1, 'Ingresa tu contraseña').max(200),
});

const cambioClave = z.object({
  claveActual: z.string().min(1).max(200),
  claveNueva: z.string().min(10, 'La contraseña debe tener al menos 10 caracteres').max(200),
});

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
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
      peticion.headers['user-agent'],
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
      peticion.headers['user-agent'],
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

  @Get('yo')
  yo(@UsuarioActual() usuario: UsuarioSesion) {
    return usuario;
  }

  /**
   * Cambia la clave del usuario en sesión. Conserva la sesión desde la que se cambia
   * (su cookie de refresco viaja porque la ruta está bajo `/api/auth`) y cierra las demás.
   */
  @Post('cambiar-clave')
  @HttpCode(204)
  async cambiarClave(
    @UsuarioActual() usuario: UsuarioSesion,
    @Body(new ZodPipe(cambioClave)) datos: z.infer<typeof cambioClave>,
    @Req() peticion: Request,
  ) {
    await this.auth.cambiarClave(
      usuario.id,
      datos.claveActual,
      datos.claveNueva,
      peticion.cookies?.[COOKIE],
    );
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
