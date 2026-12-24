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
import type { ModuloRestringido } from '@citec/shared';
import {
  CLAVE_CAMPO,
  CLAVE_MODULO,
  CLAVE_PUBLICO,
  CLAVE_ROLES,
  UsuarioSesion,
} from '../comun/sesion.js';
import { PermisosService } from './permisos.service.js';

/**
 * Guard global: exige token de acceso salvo en rutas `@Publico()` y,
 * si la ruta o el controlador declara `@Roles(...)`, exige uno de esos roles. Con `@Modulo(...)`
 * exige además el permiso del rol sobre ese módulo restringido (REQ-096). El rol CAMPO solo pasa
 * a las rutas marcadas con `@Campo()` (REQ-101).
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly reflector: Reflector,
    private readonly permisos: PermisosService,
  ) {}

  async canActivate(contexto: ExecutionContext): Promise<boolean> {
    const destinos = [contexto.getHandler(), contexto.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(CLAVE_PUBLICO, destinos)) return true;

    const peticion = contexto.switchToHttp().getRequest<Request & { usuario?: UsuarioSesion }>();
    const [tipo, token] = peticion.headers.authorization?.split(' ') ?? [];
    if (tipo !== 'Bearer' || !token)
      throw new UnauthorizedException('Inicia sesión para continuar');

    try {
      const { sub, usuario, nombre, rol, baseIds, bases, personaId } = await this.jwt.verifyAsync<
        Omit<UsuarioSesion, 'id'> & { sub: number }
      >(token);
      peticion.usuario = {
        id: sub,
        usuario,
        nombre,
        rol,
        baseIds,
        bases,
        personaId: personaId ?? null,
      };
    } catch {
      throw new UnauthorizedException('La sesión expiró');
    }

    // REQ-101: el líder de cuadrilla solo usa las rutas de la app de campo, y solo él las usa.
    const deCampo = this.reflector.getAllAndOverride<boolean>(CLAVE_CAMPO, destinos) === true;
    if (deCampo !== (peticion.usuario.rol === Rol.CAMPO)) {
      throw new ForbiddenException(
        deCampo
          ? 'Esta función es de la app de campo'
          : 'Tu usuario es de la app de campo: no tiene acceso al sistema web',
      );
    }

    const roles = this.reflector.getAllAndOverride<Rol[] | undefined>(CLAVE_ROLES, destinos);
    if (roles?.length && !roles.includes(peticion.usuario.rol)) {
      throw new ForbiddenException('Tu rol no tiene permiso para esta acción');
    }

    const modulo = this.reflector.getAllAndOverride<ModuloRestringido | undefined>(
      CLAVE_MODULO,
      destinos,
    );
    if (modulo && !(await this.permisos.permite(peticion.usuario.rol, modulo))) {
      throw new ForbiddenException('Tu rol no tiene acceso a este módulo');
    }
    return true;
  }
}
