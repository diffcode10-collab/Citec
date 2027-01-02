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
  CLAVE_TEMPORAL,
  UsuarioSesion,
} from '../comun/sesion.js';
import { AuthService } from './auth.service.js';
import { PermisosService } from './permisos.service.js';

/**
 * Guard global: exige token de acceso salvo en rutas `@Publico()` y,
 * si la ruta o el controlador declara `@Roles(...)`, exige uno de esos roles. Con `@Modulo(...)`
 * exige además el permiso del rol sobre ese módulo restringido (REQ-096). El rol CAMPO solo pasa
 * a las rutas marcadas con `@Campo()` (REQ-101).
 *
 * El token solo dice qué sesión es: usuario, rol y bases se leen de la base de datos en cada
 * petición. Así inactivar a alguien, cambiarle el rol o cerrar su sesión rige de inmediato (REQ-128).
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly reflector: Reflector,
    private readonly permisos: PermisosService,
    private readonly auth: AuthService,
  ) {}

  async canActivate(contexto: ExecutionContext): Promise<boolean> {
    const destinos = [contexto.getHandler(), contexto.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(CLAVE_PUBLICO, destinos)) return true;

    const peticion = contexto.switchToHttp().getRequest<Request & { usuario?: UsuarioSesion }>();
    const [tipo, token] = peticion.headers.authorization?.split(' ') ?? [];
    if (tipo !== 'Bearer' || !token)
      throw new UnauthorizedException('Inicia sesión para continuar');

    let sesionId: string | undefined;
    try {
      ({ sid: sesionId } = await this.jwt.verifyAsync<{ sid?: string }>(token));
    } catch {
      throw new UnauthorizedException('La sesión expiró');
    }
    const vigente = sesionId ? await this.auth.sesionVigente(sesionId) : null;
    if (!vigente) throw new UnauthorizedException('La sesión expiró');
    peticion.usuario = vigente.usuario;

    if (
      vigente.debeCambiarClave &&
      !this.reflector.getAllAndOverride<boolean>(CLAVE_TEMPORAL, destinos)
    ) {
      throw new ForbiddenException('Cambia tu contraseña temporal para continuar');
    }

    // REQ-101: el técnico de cuadrilla solo usa las rutas de la app de campo, y solo él las usa.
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
