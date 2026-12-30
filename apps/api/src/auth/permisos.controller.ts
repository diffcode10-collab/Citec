import { Body, Controller, Get, Put } from '@nestjs/common';
import { MODULOS_RESTRINGIDOS } from '@citec/shared';
import { z } from 'zod';
import {
  PermiteClaveTemporal,
  Roles,
  ROLES_ADMIN,
  UsuarioActual,
  UsuarioSesion,
} from '../comun/sesion.js';
import { ZodPipe } from '../comun/zod.pipe.js';
import { Rol } from '../generated/prisma/enums.js';
import { PermisosService } from './permisos.service.js';

const cambioPermiso = z.object({
  rol: z.enum(Rol, 'Rol no válido'),
  modulo: z.enum(MODULOS_RESTRINGIDOS, 'Módulo no válido'),
  permitido: z.boolean('Indica si el rol tiene permiso'),
});

/** Permisos de los módulos de acceso restringido (REQ-096). */
@Controller('permisos-modulos')
export class PermisosController {
  constructor(private readonly permisos: PermisosService) {}

  /** Módulos restringidos que ve quien tiene la sesión: arma su menú. */
  @Get('mios')
  @PermiteClaveTemporal()
  async mios(@UsuarioActual() usuario: UsuarioSesion) {
    return { modulos: await this.permisos.modulosDe(usuario.rol) };
  }

  /** Matriz de permisos: la leen quienes administran usuarios. */
  @Get()
  @Roles(...ROLES_ADMIN)
  listar() {
    return this.permisos.listar();
  }

  /** Solo Gerencia da o quita permisos. */
  @Put()
  @Roles(Rol.GERENCIA)
  cambiar(
    @Body(new ZodPipe(cambioPermiso)) cambio: z.infer<typeof cambioPermiso>,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.permisos.cambiar(cambio, autor);
  }
}
