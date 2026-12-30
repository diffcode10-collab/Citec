import { Body, Controller, Get, Module, Param, ParseIntPipe, Patch, Post } from '@nestjs/common';
import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import argon2 from 'argon2';
import { z } from 'zod';
import { AccesosService } from '../auth/accesos.service.js';
import { BitacoraService } from '../bitacora/bitacora.service.js';
import { Roles, ROLES_ADMIN, UsuarioActual, UsuarioSesion } from '../comun/sesion.js';
import { ZodPipe } from '../comun/zod.pipe.js';
import { Rol } from '../generated/prisma/enums.js';
import { PrismaService } from '../prisma/prisma.service.js';

const clave = z.string().min(10, 'La contraseña debe tener al menos 10 caracteres').max(200);

const crearUsuario = z.object({
  usuario: z
    .string()
    .min(3)
    .max(60)
    .regex(/^[a-z0-9._-]+$/i, 'Solo letras, números, punto, guion y guion bajo')
    .transform((v) => v.toLowerCase()),
  nombre: z.string().min(3).max(120),
  correo: z.email().max(160).nullish(),
  rol: z.enum(Rol),
  baseIds: z.array(z.number().int().positive()).default([]),
  /** REQ-101: ficha de personal del usuario de campo (obligatoria para el rol CAMPO). */
  personaId: z.number().int().positive().nullish(),
  clave,
});

const editarUsuario = crearUsuario.omit({ usuario: true, clave: true }).partial();

const cambioEstado = z.object({ motivo: z.string().min(3, 'Indica el motivo').max(300) });

const restablecer = z.object({ clave });

const seleccion = {
  id: true,
  usuario: true,
  nombre: true,
  correo: true,
  rol: true,
  activo: true,
  debeCambiarClave: true,
  bloqueadoHasta: true,
  ultimoAcceso: true,
  creadoEn: true,
  persona: { select: { id: true, nombres: true, apellidos: true } },
  bases: { select: { base: { select: { id: true, codigo: true, nombre: true } } } },
} as const;

type Fila = {
  bases: { base: { id: number; codigo: string; nombre: string } }[];
} & Record<string, unknown>;

const aplanar = <T extends Fila>({ bases, ...resto }: T) => ({
  ...resto,
  bases: bases.map((b) => b.base),
});

@Injectable()
export class UsuariosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly bitacora: BitacoraService,
  ) {}

  async listar() {
    const filas = await this.prisma.usuario.findMany({
      select: seleccion,
      orderBy: { nombre: 'asc' },
    });
    return filas.map(aplanar);
  }

  /**
   * REQ-101: el rol CAMPO exige una ficha de personal activa que no tenga ya otro usuario; los
   * demás roles no llevan ficha. Devuelve el `personaId` que corresponde guardar.
   */
  private async personaDelRol(rol: Rol, personaId: number | null, usuarioId?: number) {
    if (rol !== Rol.CAMPO) return null;
    if (!personaId) {
      const mensaje = 'Elige a la persona del maestro de personal que usará la app de campo';
      throw new BadRequestException({ message: mensaje, errores: { personaId: [mensaje] } });
    }
    const persona = await this.prisma.persona.findFirst({
      where: { id: personaId, activo: true },
      select: { usuario: { select: { id: true, usuario: true } } },
    });
    if (!persona) throw new BadRequestException('La persona no existe o está inactiva');
    if (persona.usuario && persona.usuario.id !== usuarioId) {
      throw new ConflictException(
        `Esa persona ya tiene el usuario «${persona.usuario.usuario}» para la app de campo`,
      );
    }
    return personaId;
  }

  async crear(datos: z.infer<typeof crearUsuario>, autor: UsuarioSesion) {
    const existe = await this.prisma.usuario.findUnique({ where: { usuario: datos.usuario } });
    if (existe) throw new ConflictException('Ya existe un usuario con ese nombre de acceso');
    const personaId = await this.personaDelRol(datos.rol, datos.personaId ?? null);

    return this.prisma.$transaction(async (tx) => {
      const creado = await tx.usuario.create({
        data: {
          usuario: datos.usuario,
          nombre: datos.nombre,
          correo: datos.correo ?? null,
          rol: datos.rol,
          personaId,
          claveHash: await argon2.hash(datos.clave),
          debeCambiarClave: true,
          bases: { create: datos.baseIds.map((baseId) => ({ baseId })) },
        },
        select: seleccion,
      });
      await this.bitacora.registrar(
        {
          entidad: 'Usuario',
          entidadId: creado.id,
          accion: 'CREAR',
          despues: aplanar(creado),
          usuarioId: autor.id,
        },
        tx,
      );
      return aplanar(creado);
    });
  }

  async editar(id: number, datos: z.infer<typeof editarUsuario>, autor: UsuarioSesion) {
    const actual = await this.prisma.usuario.findUniqueOrThrow({
      where: { id },
      select: { rol: true, personaId: true },
    });
    const personaId = await this.personaDelRol(
      datos.rol ?? actual.rol,
      datos.personaId === undefined ? actual.personaId : datos.personaId,
      id,
    );
    return this.prisma.$transaction(async (tx) => {
      const antes = await tx.usuario.findUniqueOrThrow({ where: { id }, select: seleccion });
      const { baseIds, ...campos } = datos;
      const despues = await tx.usuario.update({
        where: { id },
        data: {
          ...campos,
          personaId,
          // Con otro correo, la contraseña temporal enviada al anterior deja de valer (REQ-128).
          ...(datos.correo !== undefined &&
            datos.correo !== antes.correo && {
              claveTemporalHash: null,
              claveTemporalExpira: null,
            }),
          ...(baseIds && {
            bases: { deleteMany: {}, create: baseIds.map((baseId) => ({ baseId })) },
          }),
        },
        select: seleccion,
      });
      await this.bitacora.registrar(
        {
          entidad: 'Usuario',
          entidadId: id,
          accion: 'EDITAR',
          antes: aplanar(antes),
          despues: aplanar(despues),
          usuarioId: autor.id,
        },
        tx,
      );
      return aplanar(despues);
    });
  }

  async cambiarEstado(id: number, activo: boolean, motivo: string, autor: UsuarioSesion) {
    if (!activo && id === autor.id) {
      throw new ConflictException('No puedes inactivar tu propio usuario');
    }
    return this.prisma.$transaction(async (tx) => {
      const despues = await tx.usuario.update({
        where: { id },
        data: { activo, ...(activo && { bloqueadoHasta: null, intentosFallidos: 0 }) },
        select: seleccion,
      });
      if (!activo) {
        await tx.sesion.updateMany({
          where: { usuarioId: id, revocadaEn: null },
          data: { revocadaEn: new Date() },
        });
      }
      await this.bitacora.registrar(
        {
          entidad: 'Usuario',
          entidadId: id,
          accion: activo ? 'ACTIVAR' : 'INACTIVAR',
          motivo,
          usuarioId: autor.id,
        },
        tx,
      );
      return aplanar(despues);
    });
  }

  async restablecerClave(id: number, nueva: string, autor: UsuarioSesion) {
    await this.prisma.$transaction(async (tx) => {
      await tx.usuario.update({
        where: { id },
        data: {
          claveHash: await argon2.hash(nueva),
          debeCambiarClave: true,
          claveTemporalHash: null,
          claveTemporalExpira: null,
          bloqueadoHasta: null,
          intentosFallidos: 0,
        },
      });
      await tx.sesion.updateMany({
        where: { usuarioId: id, revocadaEn: null },
        data: { revocadaEn: new Date() },
      });
      await this.bitacora.registrar(
        { entidad: 'Usuario', entidadId: id, accion: 'RESTABLECER_CLAVE', usuarioId: autor.id },
        tx,
      );
    });
  }
}

@Controller('usuarios')
@Roles(...ROLES_ADMIN)
export class UsuariosController {
  constructor(
    private readonly usuarios: UsuariosService,
    private readonly accesos: AccesosService,
  ) {}

  /** Sesiones abiertas y últimos ingresos del usuario (REQ-128). */
  @Get(':id/accesos')
  verAccesos(@Param('id', ParseIntPipe) id: number, @UsuarioActual() autor: UsuarioSesion) {
    return this.accesos.deUsuario(id, autor.sesionId);
  }

  /** Cierra todas sus sesiones; si es uno mismo, conserva la actual. */
  @Post(':id/cerrar-sesiones')
  cerrarSesiones(@Param('id', ParseIntPipe) id: number, @UsuarioActual() autor: UsuarioSesion) {
    return this.accesos.cerrarTodas(id, autor.id, autor.sesionId);
  }

  @Get()
  listar() {
    return this.usuarios.listar();
  }

  @Post()
  crear(
    @Body(new ZodPipe(crearUsuario)) datos: z.infer<typeof crearUsuario>,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.usuarios.crear(datos, autor);
  }

  @Patch(':id')
  editar(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(editarUsuario)) datos: z.infer<typeof editarUsuario>,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.usuarios.editar(id, datos, autor);
  }

  @Post(':id/inactivar')
  inactivar(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(cambioEstado)) datos: z.infer<typeof cambioEstado>,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.usuarios.cambiarEstado(id, false, datos.motivo, autor);
  }

  @Post(':id/activar')
  activar(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(cambioEstado)) datos: z.infer<typeof cambioEstado>,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.usuarios.cambiarEstado(id, true, datos.motivo, autor);
  }

  @Post(':id/restablecer-clave')
  async restablecerClave(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(restablecer)) datos: z.infer<typeof restablecer>,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    await this.usuarios.restablecerClave(id, datos.clave, autor);
    return { ok: true };
  }
}

@Module({ controllers: [UsuariosController], providers: [UsuariosService] })
export class UsuariosModule {}
