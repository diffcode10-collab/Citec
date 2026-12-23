import {
  Body,
  ConflictException,
  Controller,
  Get,
  Injectable,
  NotFoundException,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { z } from 'zod';
import { BitacoraService } from '../bitacora/bitacora.service.js';
import {
  Roles,
  ROLES_ADMIN,
  ROLES_CON_MONTOS,
  UsuarioActual,
  UsuarioSesion,
} from '../comun/sesion.js';
import { ZodPipe } from '../comun/zod.pipe.js';
import { TipoManoObra } from '../generated/prisma/enums.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  booleanoConsulta,
  CambioEstado,
  cambioEstado,
  dinero,
  moneda,
} from '../tarifario/utiles.js';

/**
 * Perfiles de mano de obra (técnico, ayudante, ingeniero de seguridad…) con su costo unitario.
 * La línea de mano de obra que usa un perfil congela su costo al agregarse: cambiar el costo del
 * perfil no altera lo ya valorizado.
 */

const codigo = z
  .string({ error: 'Indica el código' })
  .trim()
  .min(1, 'Indica el código')
  .max(30, 'El código admite hasta 30 caracteres')
  .transform((v) => v.toUpperCase());

const tipo = z.enum(TipoManoObra, { error: 'El tipo debe ser DIRECTA o INDIRECTA' });

const camposPerfil = {
  codigo,
  nombre: z
    .string({ error: 'Indica el nombre' })
    .trim()
    .min(2, 'Indica el nombre')
    .max(120, 'El nombre admite hasta 120 caracteres'),
  tipo: tipo.default('DIRECTA'),
  unidad: z
    .string()
    .trim()
    .min(1, 'Indica la unidad')
    .max(20, 'La unidad admite hasta 20 caracteres')
    .default('H-H'),
  costo: dinero(),
  moneda: moneda.default('PEN'),
};

export const crearPerfil = z.object(camposPerfil);
export type CrearPerfil = z.infer<typeof crearPerfil>;

export const editarPerfil = z.strictObject(
  {
    codigo: camposPerfil.codigo.optional(),
    nombre: camposPerfil.nombre.optional(),
    tipo: tipo.optional(),
    unidad: z.string().trim().min(1, 'Indica la unidad').max(20).optional(),
    costo: dinero().optional(),
    moneda: moneda.optional(),
  },
  { error: 'Solo se pueden editar código, nombre, tipo, unidad, costo y moneda' },
);
export type EditarPerfil = z.infer<typeof editarPerfil>;

export const consultaPerfiles = z.object({
  q: z.string().trim().max(100).optional(),
  activo: booleanoConsulta.optional(),
});
export type ConsultaPerfiles = z.infer<typeof consultaPerfiles>;

@Injectable()
export class PerfilesManoObraService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly bitacora: BitacoraService,
  ) {}

  listar(filtro: ConsultaPerfiles) {
    return this.prisma.perfilManoObra.findMany({
      where: {
        activo: filtro.activo,
        ...(filtro.q && {
          OR: [
            { codigo: { contains: filtro.q, mode: 'insensitive' as const } },
            { nombre: { contains: filtro.q, mode: 'insensitive' as const } },
          ],
        }),
      },
      orderBy: { codigo: 'asc' },
    });
  }

  async obtener(id: number) {
    const perfil = await this.prisma.perfilManoObra.findUnique({ where: { id } });
    if (!perfil) throw new NotFoundException('No se encontró el perfil de mano de obra');
    return perfil;
  }

  async crear(datos: CrearPerfil, autor: UsuarioSesion) {
    const existe = await this.prisma.perfilManoObra.findUnique({ where: { codigo: datos.codigo } });
    if (existe) throw new ConflictException('Ya existe un perfil con ese código');
    return this.prisma.$transaction(async (tx) => {
      const creado = await tx.perfilManoObra.create({ data: datos });
      await this.bitacora.registrar(
        {
          entidad: 'PerfilManoObra',
          entidadId: creado.id,
          accion: 'CREAR',
          despues: creado,
          usuarioId: autor.id,
        },
        tx,
      );
      return creado;
    });
  }

  async editar(id: number, datos: EditarPerfil, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      const antes = await tx.perfilManoObra.findUnique({ where: { id } });
      if (!antes) throw new NotFoundException('No se encontró el perfil de mano de obra');
      if (datos.codigo && datos.codigo !== antes.codigo) {
        const otro = await tx.perfilManoObra.findUnique({ where: { codigo: datos.codigo } });
        if (otro) throw new ConflictException('Ya existe un perfil con ese código');
      }
      const despues = await tx.perfilManoObra.update({ where: { id }, data: datos });
      await this.bitacora.registrar(
        {
          entidad: 'PerfilManoObra',
          entidadId: id,
          accion: 'EDITAR',
          antes,
          despues,
          usuarioId: autor.id,
        },
        tx,
      );
      return despues;
    });
  }

  async cambiarEstado(id: number, activo: boolean, motivo: string, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      const antes = await tx.perfilManoObra.findUnique({ where: { id } });
      if (!antes) throw new NotFoundException('No se encontró el perfil de mano de obra');
      const despues = await tx.perfilManoObra.update({ where: { id }, data: { activo } });
      await this.bitacora.registrar(
        {
          entidad: 'PerfilManoObra',
          entidadId: id,
          accion: activo ? 'ACTIVAR' : 'INACTIVAR',
          antes: { activo: antes.activo },
          despues: { activo: despues.activo },
          motivo,
          usuarioId: autor.id,
        },
        tx,
      );
      return despues;
    });
  }
}

// El SOMA no ve montos (REQ-056).
@Controller('perfiles-mano-obra')
@Roles(...ROLES_CON_MONTOS)
export class PerfilesManoObraController {
  constructor(private readonly perfiles: PerfilesManoObraService) {}

  @Get()
  listar(@Query(new ZodPipe(consultaPerfiles)) filtro: ConsultaPerfiles) {
    return this.perfiles.listar(filtro);
  }

  @Get(':id')
  obtener(@Param('id', ParseIntPipe) id: number) {
    return this.perfiles.obtener(id);
  }

  @Post()
  @Roles(...ROLES_ADMIN)
  crear(@Body(new ZodPipe(crearPerfil)) datos: CrearPerfil, @UsuarioActual() autor: UsuarioSesion) {
    return this.perfiles.crear(datos, autor);
  }

  @Patch(':id')
  @Roles(...ROLES_ADMIN)
  editar(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(editarPerfil)) datos: EditarPerfil,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.perfiles.editar(id, datos, autor);
  }

  @Post(':id/inactivar')
  @Roles(...ROLES_ADMIN)
  inactivar(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(cambioEstado)) datos: CambioEstado,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.perfiles.cambiarEstado(id, false, datos.motivo, autor);
  }

  @Post(':id/activar')
  @Roles(...ROLES_ADMIN)
  activar(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(cambioEstado)) datos: CambioEstado,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.perfiles.cambiarEstado(id, true, datos.motivo, autor);
  }
}
