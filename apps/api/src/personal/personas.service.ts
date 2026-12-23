import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { BitacoraService } from '../bitacora/bitacora.service.js';
import { exigirBase, filtroBase, UsuarioSesion } from '../comun/sesion.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService, Tx } from '../prisma/prisma.service.js';
import { CrearPersona, EditarPersona, FiltroPersonas } from './esquemas.js';
import { evaluarHabilitacion, soloFecha } from './habilitacion.js';

export const seleccionPersona = {
  id: true,
  nombres: true,
  apellidos: true,
  documento: true,
  telefono: true,
  cargoId: true,
  baseId: true,
  sctrVence: true,
  examenMedicoVence: true,
  induccionVence: true,
  perfilManoObraId: true,
  activo: true,
  creadoEn: true,
  actualizadoEn: true,
  cargo: { select: { id: true, codigo: true, nombre: true } },
  base: { select: { id: true, codigo: true, nombre: true } },
  perfilManoObra: { select: { id: true, codigo: true, nombre: true } },
} as const satisfies Prisma.PersonaSelect;

type PersonaFila = Prisma.PersonaGetPayload<{ select: typeof seleccionPersona }>;

/** Agrega `habilitado` y `motivosNoHabilitado`, y entrega las fechas como `AAAA-MM-DD`. */
export function presentarPersona(persona: PersonaFila, hoy?: string) {
  return {
    ...persona,
    sctrVence: soloFecha(persona.sctrVence),
    examenMedicoVence: soloFecha(persona.examenMedicoVence),
    induccionVence: soloFecha(persona.induccionVence),
    ...evaluarHabilitacion(persona, hoy),
  };
}

@Injectable()
export class PersonasService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly bitacora: BitacoraService,
  ) {}

  async listar(filtro: FiltroPersonas, usuario: UsuarioSesion) {
    const filas = await this.prisma.persona.findMany({
      where: {
        AND: [
          filtroBase(usuario),
          { baseId: filtro.baseId, activo: filtro.activo },
          filtro.q
            ? {
                OR: [
                  { nombres: { contains: filtro.q, mode: 'insensitive' } },
                  { apellidos: { contains: filtro.q, mode: 'insensitive' } },
                  { documento: { contains: filtro.q, mode: 'insensitive' } },
                ],
              }
            : {},
        ],
      },
      select: seleccionPersona,
      orderBy: [{ apellidos: 'asc' }, { nombres: 'asc' }],
    });
    return filas.map((fila) => presentarPersona(fila));
  }

  async obtener(id: number, usuario: UsuarioSesion) {
    const persona = await this.prisma.persona.findFirst({
      where: { id, ...filtroBase(usuario) },
      select: seleccionPersona,
    });
    if (!persona) throw new NotFoundException('No se encontró la persona');
    return presentarPersona(persona);
  }

  async crear(datos: CrearPersona, autor: UsuarioSesion) {
    exigirBase(autor, datos.baseId);
    return this.prisma.$transaction(async (tx) => {
      await this.validarReferencias(tx, datos);
      const creada = await tx.persona.create({
        data: {
          nombres: datos.nombres,
          apellidos: datos.apellidos,
          documento: datos.documento ?? null,
          telefono: datos.telefono ?? null,
          cargoId: datos.cargoId ?? null,
          baseId: datos.baseId,
          sctrVence: datos.sctrVence ?? null,
          examenMedicoVence: datos.examenMedicoVence ?? null,
          induccionVence: datos.induccionVence ?? null,
          perfilManoObraId: datos.perfilManoObraId ?? null,
        },
        select: seleccionPersona,
      });
      await this.bitacora.registrar(
        {
          entidad: 'Persona',
          entidadId: creada.id,
          accion: 'CREAR',
          despues: creada,
          usuarioId: autor.id,
        },
        tx,
      );
      return presentarPersona(creada);
    });
  }

  async editar(id: number, datos: EditarPersona, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      const antes = await tx.persona.findUnique({ where: { id }, select: seleccionPersona });
      if (!antes) throw new NotFoundException('No se encontró la persona');
      exigirBase(autor, antes.baseId);
      if (datos.baseId !== undefined && datos.baseId !== antes.baseId) {
        exigirBase(autor, datos.baseId);
        const cuadrilla = await tx.cuadrilla.findFirst({
          where: {
            activo: true,
            baseId: antes.baseId,
            OR: [{ liderId: id }, { integrantes: { some: { personaId: id } } }],
          },
          select: { codigo: true },
        });
        if (cuadrilla) {
          throw new ConflictException(
            `No se puede cambiar de base: la persona pertenece a la cuadrilla ${cuadrilla.codigo}. Retírala primero de la cuadrilla.`,
          );
        }
      }
      await this.validarReferencias(tx, datos, id);
      const despues = await tx.persona.update({
        where: { id },
        data: datos,
        select: seleccionPersona,
      });
      await this.bitacora.registrar(
        {
          entidad: 'Persona',
          entidadId: id,
          accion: 'EDITAR',
          antes,
          despues,
          usuarioId: autor.id,
        },
        tx,
      );
      return presentarPersona(despues);
    });
  }

  async cambiarEstado(id: number, activo: boolean, motivo: string, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      const antes = await tx.persona.findUnique({ where: { id }, select: { baseId: true } });
      if (!antes) throw new NotFoundException('No se encontró la persona');
      exigirBase(autor, antes.baseId);
      const despues = await tx.persona.update({
        where: { id },
        data: { activo },
        select: seleccionPersona,
      });
      await this.bitacora.registrar(
        {
          entidad: 'Persona',
          entidadId: id,
          accion: activo ? 'ACTIVAR' : 'INACTIVAR',
          motivo,
          usuarioId: autor.id,
        },
        tx,
      );
      return presentarPersona(despues);
    });
  }

  /** Base, cargo y perfil deben existir y estar activos; el documento no puede repetirse. */
  private async validarReferencias(
    tx: Tx,
    datos: Pick<EditarPersona, 'baseId' | 'cargoId' | 'documento' | 'perfilManoObraId'>,
    idActual?: number,
  ) {
    if (datos.baseId !== undefined) {
      const base = await tx.base.findFirst({ where: { id: datos.baseId, activo: true } });
      if (!base) throw new BadRequestException('La base indicada no existe o está inactiva');
    }
    if (datos.cargoId != null) {
      const cargo = await tx.catalogoItem.findFirst({
        where: { id: datos.cargoId, tipo: 'CARGO_PERSONAL', activo: true },
      });
      if (!cargo) {
        throw new BadRequestException('El cargo indicado no existe en el catálogo de cargos');
      }
    }
    if (datos.perfilManoObraId != null) {
      const perfil = await tx.perfilManoObra.findFirst({
        where: { id: datos.perfilManoObraId, activo: true },
        select: { id: true },
      });
      if (!perfil) {
        throw new BadRequestException('El perfil de mano de obra no existe o está inactivo');
      }
    }
    if (datos.documento) {
      const repetida = await tx.persona.findFirst({
        where: { documento: datos.documento, ...(idActual && { id: { not: idActual } }) },
        select: { id: true },
      });
      if (repetida) throw new ConflictException('Ya existe una persona con ese documento');
    }
  }
}
