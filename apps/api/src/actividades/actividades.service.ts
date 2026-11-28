import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { BitacoraService } from '../bitacora/bitacora.service.js';
import { UsuarioSesion } from '../comun/sesion.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService, Tx } from '../prisma/prisma.service.js';
import { TarifarioService } from '../tarifario/tarifario.service.js';
import { hoy, presentarVigencia } from '../tarifario/utiles.js';
import {
  CrearActividad,
  EditarActividad,
  EditarVinculo,
  FiltroActividades,
  VincularPartida,
} from './esquemas.js';

const catalogo = { select: { id: true, codigo: true, nombre: true } } as const;

const seleccionActividad = {
  id: true,
  codigo: true,
  nombre: true,
  usaSerieTanque: true,
  orden: true,
  activo: true,
  codigoServicioId: true,
  activoActaId: true,
  codigoServicio: catalogo,
  activoActa: catalogo,
} as const satisfies Prisma.ActividadPrincipalSelect;

const seleccionVinculo = {
  id: true,
  actividadId: true,
  partidaId: true,
  capacidadMinGal: true,
  capacidadMaxGal: true,
  cantidadSugerida: true,
  porTanque: true,
  obligatoria: true,
  activo: true,
  partida: {
    select: {
      id: true,
      codigo: true,
      descripcion: true,
      unidad: true,
      contractual: true,
      activo: true,
    },
  },
} as const satisfies Prisma.ActividadPartidaSelect;

type VinculoConPartida = Prisma.ActividadPartidaGetPayload<{ select: typeof seleccionVinculo }>;

@Injectable()
export class ActividadesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly bitacora: BitacoraService,
    private readonly tarifario: TarifarioService,
  ) {}

  // ───────────── Actividades principales ─────────────

  async listar(filtro: FiltroActividades) {
    const actividades = await this.prisma.actividadPrincipal.findMany({
      where: {
        activo: filtro.activo,
        ...(filtro.q && {
          OR: [
            { codigo: { contains: filtro.q, mode: 'insensitive' } },
            { nombre: { contains: filtro.q, mode: 'insensitive' } },
          ],
        }),
      },
      select: {
        ...seleccionActividad,
        _count: { select: { partidas: { where: { activo: true } } } },
      },
      orderBy: [{ orden: 'asc' }, { nombre: 'asc' }],
    });
    return actividades.map(({ _count, ...actividad }) => ({
      ...actividad,
      partidasSugeridas: _count.partidas,
    }));
  }

  async obtener(id: number) {
    const actividad = await this.prisma.actividadPrincipal.findUnique({
      where: { id },
      select: {
        ...seleccionActividad,
        partidas: {
          select: seleccionVinculo,
          orderBy: [{ obligatoria: 'desc' }, { partida: { codigo: 'asc' } }],
        },
      },
    });
    if (!actividad) throw new NotFoundException('No se encontró la actividad');
    const partidas = await this.conTarifaVigente(actividad.partidas);
    return { ...actividad, partidas };
  }

  async crear(datos: CrearActividad, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      const existe = await tx.actividadPrincipal.findUnique({ where: { codigo: datos.codigo } });
      if (existe) {
        throw new ConflictException(`Ya existe una actividad con el código ${datos.codigo}`);
      }
      await this.validarCatalogos(tx, datos);
      const orden =
        datos.orden ??
        ((await tx.actividadPrincipal.aggregate({ _max: { orden: true } }))._max.orden ?? -1) + 1;
      const creada = await tx.actividadPrincipal.create({
        data: {
          codigo: datos.codigo,
          nombre: datos.nombre,
          usaSerieTanque: datos.usaSerieTanque,
          codigoServicioId: datos.codigoServicioId ?? null,
          activoActaId: datos.activoActaId ?? null,
          orden,
        },
        select: seleccionActividad,
      });
      await this.bitacora.registrar(
        {
          entidad: 'ActividadPrincipal',
          entidadId: creada.id,
          accion: 'CREAR',
          despues: creada,
          usuarioId: autor.id,
        },
        tx,
      );
      return creada;
    });
  }

  async editar(id: number, datos: EditarActividad, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      const antes = await tx.actividadPrincipal.findUnique({
        where: { id },
        select: seleccionActividad,
      });
      if (!antes) throw new NotFoundException('No se encontró la actividad');
      await this.validarCatalogos(tx, datos);
      if (datos.codigo !== undefined && datos.codigo !== antes.codigo) {
        const repetida = await tx.actividadPrincipal.findUnique({
          where: { codigo: datos.codigo },
        });
        if (repetida) {
          throw new ConflictException(`Ya existe una actividad con el código ${datos.codigo}`);
        }
      }
      const despues = await tx.actividadPrincipal.update({
        where: { id },
        data: {
          codigo: datos.codigo,
          nombre: datos.nombre,
          usaSerieTanque: datos.usaSerieTanque,
          orden: datos.orden,
          ...(datos.codigoServicioId !== undefined && {
            codigoServicioId: datos.codigoServicioId ?? null,
          }),
          ...(datos.activoActaId !== undefined && { activoActaId: datos.activoActaId ?? null }),
        },
        select: seleccionActividad,
      });
      await this.bitacora.registrar(
        {
          entidad: 'ActividadPrincipal',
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
      const antes = await tx.actividadPrincipal.findUnique({
        where: { id },
        select: { activo: true },
      });
      if (!antes) throw new NotFoundException('No se encontró la actividad');
      const despues = await tx.actividadPrincipal.update({
        where: { id },
        data: { activo },
        select: seleccionActividad,
      });
      await this.bitacora.registrar(
        {
          entidad: 'ActividadPrincipal',
          entidadId: id,
          accion: activo ? 'ACTIVAR' : 'INACTIVAR',
          antes: { activo: antes.activo },
          despues: { activo },
          motivo,
          usuarioId: autor.id,
        },
        tx,
      );
      return despues;
    });
  }

  // ───────────── Ayuda memoria (vínculos actividad ↔ partida) ─────────────

  async agregarPartida(actividadId: number, datos: VincularPartida, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      const actividad = await tx.actividadPrincipal.findUnique({
        where: { id: actividadId },
        select: { id: true },
      });
      if (!actividad) throw new NotFoundException('No se encontró la actividad');
      const partida = await tx.partida.findUnique({
        where: { id: datos.partidaId },
        select: { id: true, activo: true },
      });
      if (!partida) throw new BadRequestException('La partida indicada no existe');
      const existe = await tx.actividadPartida.findFirst({
        where: { actividadId, partidaId: datos.partidaId, activo: true },
        select: { id: true },
      });
      if (existe) {
        throw new ConflictException('Esta partida ya está sugerida para la actividad');
      }
      const creado = await tx.actividadPartida.create({
        data: {
          actividadId,
          partidaId: datos.partidaId,
          capacidadMinGal: datos.capacidadMinGal ?? null,
          capacidadMaxGal: datos.capacidadMaxGal ?? null,
          cantidadSugerida: datos.cantidadSugerida ?? new Prisma.Decimal(1),
          porTanque: datos.porTanque,
          obligatoria: datos.obligatoria,
        },
        select: seleccionVinculo,
      });
      await this.bitacora.registrar(
        {
          entidad: 'ActividadPartida',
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

  async editarVinculo(vinculoId: number, datos: EditarVinculo, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      const antes = await tx.actividadPartida.findUnique({
        where: { id: vinculoId },
        select: seleccionVinculo,
      });
      if (!antes) throw new NotFoundException('No se encontró la partida sugerida');
      const despues = await tx.actividadPartida.update({
        where: { id: vinculoId },
        data: {
          ...(datos.capacidadMinGal !== undefined && {
            capacidadMinGal: datos.capacidadMinGal ?? null,
          }),
          ...(datos.capacidadMaxGal !== undefined && {
            capacidadMaxGal: datos.capacidadMaxGal ?? null,
          }),
          cantidadSugerida: datos.cantidadSugerida,
          porTanque: datos.porTanque,
          obligatoria: datos.obligatoria,
        },
        select: seleccionVinculo,
      });
      await this.bitacora.registrar(
        {
          entidad: 'ActividadPartida',
          entidadId: vinculoId,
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

  /** La partida sugerida no se borra: se inactiva con motivo y queda en el historial. */
  async quitarPartida(vinculoId: number, motivo: string, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      const antes = await tx.actividadPartida.findUnique({
        where: { id: vinculoId },
        select: { activo: true },
      });
      if (!antes) throw new NotFoundException('No se encontró la partida sugerida');
      const despues = await tx.actividadPartida.update({
        where: { id: vinculoId },
        data: { activo: false },
        select: seleccionVinculo,
      });
      await this.bitacora.registrar(
        {
          entidad: 'ActividadPartida',
          entidadId: vinculoId,
          accion: 'INACTIVAR',
          antes: { activo: antes.activo },
          despues: { activo: false },
          motivo,
          usuarioId: autor.id,
        },
        tx,
      );
      return despues;
    });
  }

  /**
   * Partidas sugeridas para la actividad, filtradas por la capacidad del tanque cuando se indica.
   * Es la cascada de la prevalorización: actividad → actividades secundarias según la capacidad.
   */
  async sugerencias(actividadId: number, capacidadGal?: Prisma.Decimal) {
    const actividad = await this.prisma.actividadPrincipal.findUnique({
      where: { id: actividadId },
      select: { id: true },
    });
    if (!actividad) throw new NotFoundException('No se encontró la actividad');
    const vinculos = await this.prisma.actividadPartida.findMany({
      where: {
        actividadId,
        activo: true,
        partida: { activo: true },
        ...(capacidadGal && {
          AND: [
            { OR: [{ capacidadMinGal: null }, { capacidadMinGal: { lte: capacidadGal } }] },
            { OR: [{ capacidadMaxGal: null }, { capacidadMaxGal: { gte: capacidadGal } }] },
          ],
        }),
      },
      select: seleccionVinculo,
      orderBy: [{ obligatoria: 'desc' }, { partida: { codigo: 'asc' } }],
    });
    return this.conTarifaVigente(vinculos);
  }

  // ───────────── Apoyo ─────────────

  /** Agrega a cada vínculo la tarifa vigente hoy de su partida (o `null` si no tiene). */
  private async conTarifaVigente(vinculos: VinculoConPartida[]) {
    const tarifas = await this.tarifario.tarifasVigentes(
      vinculos.map((v) => v.partidaId),
      hoy(),
    );
    return vinculos.map((vinculo) => {
      const tarifa = tarifas.get(vinculo.partidaId);
      return {
        ...vinculo,
        partida: { ...vinculo.partida, tarifaVigente: tarifa ? presentarVigencia(tarifa) : null },
      };
    });
  }

  private async validarCatalogos(
    tx: Tx,
    datos: Pick<EditarActividad, 'codigoServicioId' | 'activoActaId'>,
  ) {
    if (datos.codigoServicioId != null) {
      const item = await tx.catalogoItem.findFirst({
        where: { id: datos.codigoServicioId, tipo: 'CODIGO_SERVICIO', activo: true },
      });
      if (!item) {
        throw new BadRequestException(
          'El código de servicio indicado no existe en el catálogo o está inactivo',
        );
      }
    }
    if (datos.activoActaId != null) {
      const item = await tx.catalogoItem.findFirst({
        where: { id: datos.activoActaId, tipo: 'ACTIVO_ACTA', activo: true },
      });
      if (!item) {
        throw new BadRequestException(
          'El activo del acta indicado no existe en el catálogo o está inactivo',
        );
      }
    }
  }
}
