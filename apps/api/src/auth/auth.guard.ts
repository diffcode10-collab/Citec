import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';
import { Rol } from '../generated/prisma/enums.js';
import { CLAVE_PUBLICO, CLAVE_ROLES, UsuarioSesion } from '../comun/sesion.js';

/**
 * Guard global: exige token de acceso salvo en rutas `@Publico()` y,
 * si la ruta o el controlador declara `@Roles(...)`, exige uno de esos roles.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(contexto: ExecutionContext): Promise<boolean> {
    const destinos = [contexto.getHandler(), contexto.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(CLAVE_PUBLICO, destinos)) return true;

    const peticion = contexto.switchToHttp().getRequest<Request & { usuario?: UsuarioSesion }>();
    const [tipo, token] = peticion.headers.authorization?.split(' ') ?? [];
    if (tipo !== 'Bearer' || !token)
      throw new UnauthorizedException('Inicia sesión para continuar');

    try {
      const { sub, usuario, nombre, rol, baseIds, bases } = await this.jwt.verifyAsync<
        Omit<UsuarioSesion, 'id'> & { sub: number }
      >(token);
      peticion.usuario = { id: sub, usuario, nombre, rol, baseIds, bases };
    } catch {
      throw new UnauthorizedException('La sesión expiró');
    }

    const roles = this.reflector.getAllAndOverride<Rol[] | undefined>(CLAVE_ROLES, destinos);
    if (roles?.length && !roles.includes(peticion.usuario.rol)) {
      throw new ForbiddenException('Tu rol no tiene permiso para esta acción');
    }
    return true;
  }
}
