import { BadRequestException, Injectable } from '@nestjs/common';
import {
  DESCRIPCION_MODULO,
  MODULOS_RESTRINGIDOS,
  NOMBRE_MODULO,
  ROL_SIEMPRE_PERMITIDO,
  type ModuloRestringido,
} from '@citec/shared';
import { BitacoraService } from '../bitacora/bitacora.service.js';
import { UsuarioSesion } from '../comun/sesion.js';
import { Rol } from '../generated/prisma/enums.js';
import { PrismaService } from '../prisma/prisma.service.js';

export interface CambioPermiso {
  rol: Rol;
  modulo: ModuloRestringido;
  permitido: boolean;
}

/**
 * Permisos de los módulos de acceso restringido (REQ-096). Se consultan en cada petición, sin
 * caché: son una búsqueda por clave primaria y así el cambio rige de inmediato.
 */
@Injectable()
export class PermisosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly bitacora: BitacoraService,
  ) {}

  /** `true` si el rol entra al módulo. Gerencia entra siempre. */
  async permite(rol: Rol, modulo: ModuloRestringido): Promise<boolean> {
    if (rol === ROL_SIEMPRE_PERMITIDO) return true;
    const fila = await this.prisma.permisoModulo.findUnique({
      where: { rol_modulo: { rol, modulo } },
      select: { rol: true },
    });
    return fila !== null;
  }

  /** Módulos restringidos a los que entra el rol. */
  async modulosDe(rol: Rol): Promise<ModuloRestringido[]> {
    if (rol === ROL_SIEMPRE_PERMITIDO) return [...MODULOS_RESTRINGIDOS];
    const filas = await this.prisma.permisoModulo.findMany({
      where: { rol, modulo: { in: [...MODULOS_RESTRINGIDOS] } },
      select: { modulo: true },
    });
    const permitidos = new Set(filas.map((f) => f.modulo));
    return MODULOS_RESTRINGIDOS.filter((m) => permitidos.has(m));
  }

  /** Matriz completa para la pantalla de Usuarios. */
  async listar() {
    const filas = await this.prisma.permisoModulo.findMany({
      where: { modulo: { in: [...MODULOS_RESTRINGIDOS] } },
      select: { rol: true, modulo: true },
    });
    const permitidos = new Set(filas.map((f) => `${f.modulo}:${f.rol}`));
    return {
      rolFijo: ROL_SIEMPRE_PERMITIDO,
      modulos: MODULOS_RESTRINGIDOS.map((codigo) => ({
        codigo,
        nombre: NOMBRE_MODULO[codigo],
        descripcion: DESCRIPCION_MODULO[codigo],
        roles: Object.values(Rol).filter(
          (rol) => rol === ROL_SIEMPRE_PERMITIDO || permitidos.has(`${codigo}:${rol}`),
        ),
      })),
    };
  }

  /** Da o quita el permiso de un rol sobre un módulo. Queda en la bitácora. */
  async cambiar(cambio: CambioPermiso, autor: UsuarioSesion) {
    if (cambio.rol === ROL_SIEMPRE_PERMITIDO) {
      throw new BadRequestException('Gerencia siempre tiene acceso a todos los módulos');
    }
    const clave = { rol: cambio.rol, modulo: cambio.modulo };
    await this.prisma.$transaction(async (tx) => {
      const actual = await tx.permisoModulo.findUnique({ where: { rol_modulo: clave } });
      if ((actual !== null) === cambio.permitido) return;
      if (cambio.permitido) await tx.permisoModulo.create({ data: clave });
      else await tx.permisoModulo.delete({ where: { rol_modulo: clave } });
      await this.bitacora.registrar(
        {
          entidad: 'PermisoModulo',
          entidadId: `${cambio.modulo}:${cambio.rol}`,
          accion: 'PERMISO',
          antes: { permitido: !cambio.permitido },
          despues: { permitido: cambio.permitido },
          usuarioId: autor.id,
        },
        tx,
      );
    });
    return this.listar();
  }
}
