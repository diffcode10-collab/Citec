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
import { CrearCuadrilla, EditarCuadrilla, FiltroCuadrillas } from './esquemas.js';
import { hoyEnPeru } from './habilitacion.js';
import { presentarPersona, seleccionPersona } from './personas.service.js';

const seleccionCuadrilla = {
  id: true,
  codigo: true,
  nombre: true,
  baseId: true,
  liderId: true,
  placaUnidad: true,
  capacidadDia: true,
  vehiculoId: true,
  activo: true,
  creadoEn: true,
  actualizadoEn: true,
  base: { select: { id: true, codigo: true, nombre: true } },
  // REQ-083: vehículo en que se traslada, con su odómetro (para registrarlo al culminar).
  vehiculo: {
    select: { id: true, placa: true, marca: true, modelo: true, odometroKm: true, activo: true },
  },
  lider: { select: seleccionPersona },
  integrantes: {
    select: { persona: { select: seleccionPersona } },
    orderBy: [{ persona: { apellidos: 'asc' } }, { persona: { nombres: 'asc' } }],
  },
} as const satisfies Prisma.CuadrillaSelect;

type CuadrillaFila = Prisma.CuadrillaGetPayload<{ select: typeof seleccionCuadrilla }>;

/** Líder e integrantes con su cargo y su `habilitado`. */
function presentar({ lider, integrantes, ...resto }: CuadrillaFila) {
  const hoy = hoyEnPeru();
  return {
    ...resto,
    lider: lider ? presentarPersona(lider, hoy) : null,
    integrantes: integrantes.map((i) => presentarPersona(i.persona, hoy)),
  };
}

/** Versión compacta para la bitácora: ids en lugar de las personas completas. */
function paraBitacora({
  lider: _lider,
  integrantes,
  base: _base,
  vehiculo: _vehiculo,
  ...resto
}: CuadrillaFila) {
  return { ...resto, personaIds: integrantes.map((i) => i.persona.id) };
}

@Injectable()
export class CuadrillasService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly bitacora: BitacoraService,
  ) {}

  async listar(filtro: FiltroCuadrillas, usuario: UsuarioSesion) {
    const filas = await this.prisma.cuadrilla.findMany({
      where: { AND: [filtroBase(usuario), { baseId: filtro.baseId, activo: filtro.activo }] },
      select: seleccionCuadrilla,
      orderBy: [{ baseId: 'asc' }, { codigo: 'asc' }],
    });
    return filas.map(presentar);
  }

  async obtener(id: number, usuario: UsuarioSesion) {
    const cuadrilla = await this.prisma.cuadrilla.findFirst({
      where: { id, ...filtroBase(usuario) },
      select: seleccionCuadrilla,
    });
    if (!cuadrilla) throw new NotFoundException('No se encontró la cuadrilla');
    return presentar(cuadrilla);
  }

  async crear(datos: CrearCuadrilla, autor: UsuarioSesion) {
    exigirBase(autor, datos.baseId);
    const personaIds = [...new Set(datos.personaIds)];
    return this.prisma.$transaction(async (tx) => {
      const base = await tx.base.findFirst({ where: { id: datos.baseId, activo: true } });
      if (!base) throw new BadRequestException('La base indicada no existe o está inactiva');
      await this.validarCodigo(tx, datos.baseId, datos.codigo);
      await this.validarPersonas(tx, datos.baseId, datos.liderId ?? null, personaIds);
      await this.validarVehiculo(tx, datos.baseId, datos.vehiculoId ?? null);

      const creada = await tx.cuadrilla.create({
        data: {
          vehiculoId: datos.vehiculoId ?? null,
          codigo: datos.codigo,
          nombre: datos.nombre ?? null,
          baseId: datos.baseId,
          liderId: datos.liderId ?? null,
          placaUnidad: datos.placaUnidad ?? null,
          capacidadDia: datos.capacidadDia ?? null,
          integrantes: { create: personaIds.map((personaId) => ({ personaId })) },
        },
        select: seleccionCuadrilla,
      });
      await this.bitacora.registrar(
        {
          entidad: 'Cuadrilla',
          entidadId: creada.id,
          accion: 'CREAR',
          despues: paraBitacora(creada),
          usuarioId: autor.id,
        },
        tx,
      );
      return presentar(creada);
    });
  }

  async editar(id: number, datos: EditarCuadrilla, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      const antes = await tx.cuadrilla.findUnique({ where: { id }, select: seleccionCuadrilla });
      if (!antes) throw new NotFoundException('No se encontró la cuadrilla');
      exigirBase(autor, antes.baseId);

      const { personaIds: recibidos, ...campos } = datos;
      const personaIds = recibidos && [...new Set(recibidos)];
      if (campos.codigo !== undefined && campos.codigo !== antes.codigo) {
        await this.validarCodigo(tx, antes.baseId, campos.codigo);
      }
      // Solo se valida lo que cambia: una persona inactivada después no bloquea otras ediciones.
      await this.validarPersonas(
        tx,
        antes.baseId,
        campos.liderId != null && campos.liderId !== antes.liderId ? campos.liderId : null,
        personaIds ?? [],
      );
      if (campos.vehiculoId != null && campos.vehiculoId !== antes.vehiculoId) {
        await this.validarVehiculo(tx, antes.baseId, campos.vehiculoId);
      }

      const despues = await tx.cuadrilla.update({
        where: { id },
        data: {
          ...campos,
          ...(personaIds && {
            integrantes: {
              deleteMany: {},
              create: personaIds.map((personaId) => ({ personaId })),
            },
          }),
        },
        select: seleccionCuadrilla,
      });
      await this.bitacora.registrar(
        {
          entidad: 'Cuadrilla',
          entidadId: id,
          accion: 'EDITAR',
          antes: paraBitacora(antes),
          despues: paraBitacora(despues),
          usuarioId: autor.id,
        },
        tx,
      );
      return presentar(despues);
    });
  }

  async cambiarEstado(id: number, activo: boolean, motivo: string, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      const antes = await tx.cuadrilla.findUnique({ where: { id }, select: { baseId: true } });
      if (!antes) throw new NotFoundException('No se encontró la cuadrilla');
      exigirBase(autor, antes.baseId);
      const despues = await tx.cuadrilla.update({
        where: { id },
        data: { activo },
        select: seleccionCuadrilla,
      });
      await this.bitacora.registrar(
        {
          entidad: 'Cuadrilla',
          entidadId: id,
          accion: activo ? 'ACTIVAR' : 'INACTIVAR',
          motivo,
          usuarioId: autor.id,
        },
        tx,
      );
      return presentar(despues);
    });
  }

  private async validarCodigo(tx: Tx, baseId: number, codigo: string) {
    const repetida = await tx.cuadrilla.findUnique({
      where: { baseId_codigo: { baseId, codigo } },
      select: { id: true },
    });
    if (repetida) {
      throw new ConflictException(`Ya existe una cuadrilla con el código ${codigo} en esta base`);
    }
  }

  /** REQ-083: el vehículo existe, está activo y es de la base de la cuadrilla. */
  private async validarVehiculo(tx: Tx, baseId: number, vehiculoId: number | null) {
    if (vehiculoId === null) return;
    const vehiculo = await tx.vehiculo.findUnique({
      where: { id: vehiculoId },
      select: { placa: true, baseId: true, activo: true },
    });
    if (!vehiculo) throw new ConflictException('El vehículo indicado no existe');
    if (vehiculo.baseId !== baseId) {
      throw new ConflictException(`El vehículo ${vehiculo.placa} pertenece a otra base`);
    }
    if (!vehiculo.activo)
      throw new ConflictException(`El vehículo ${vehiculo.placa} está inactivo`);
  }

  /** El líder y los integrantes deben ser personas activas de la base de la cuadrilla. */
  private async validarPersonas(
    tx: Tx,
    baseId: number,
    liderId: number | null,
    personaIds: number[],
  ) {
    const ids = [...new Set([...(liderId ? [liderId] : []), ...personaIds])];
    if (ids.length === 0) return;
    const personas = await tx.persona.findMany({
      where: { id: { in: ids } },
      select: { id: true, nombres: true, apellidos: true, baseId: true, activo: true },
    });
    const porId = new Map(personas.map((p) => [p.id, p]));
    for (const personaId of ids) {
      const rol = personaId === liderId ? 'El líder' : 'El integrante';
      const persona = porId.get(personaId);
      if (!persona) throw new ConflictException(`${rol} con id ${personaId} no existe`);
      const nombre = `${persona.nombres} ${persona.apellidos}`;
      if (persona.baseId !== baseId) {
        throw new ConflictException(`${rol} ${nombre} pertenece a otra base`);
      }
      if (!persona.activo) throw new ConflictException(`${rol} ${nombre} está inactivo`);
    }
  }
}
