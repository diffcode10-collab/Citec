import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Injectable,
  Module,
  NotFoundException,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { PLAZO_MOTIVO_MAX, PLAZO_MOTIVO_MIN } from '@citec/shared';
import { z } from 'zod';
import { BitacoraService } from '../bitacora/bitacora.service.js';
import { Roles, ROLES_ADMIN, UsuarioActual, UsuarioSesion } from '../comun/sesion.js';
import { ZodPipe } from '../comun/zod.pipe.js';
import { CategoriaMotivo, TipoCatalogo } from '../generated/prisma/enums.js';
import { PrismaService, Tx } from '../prisma/prisma.service.js';

/** Nombre legible de cada catálogo, en el orden en que se muestran. */
export const NOMBRES_CATALOGO: Record<TipoCatalogo, string> = {
  CODIGO_SERVICIO: 'Códigos de servicio (código de acta)',
  ACTIVO_ACTA: 'Activos del acta',
  TIPO_INSTALACION: 'Tipos de instalación',
  TIPO_TANQUE: 'Tipos de tanque',
  CARGO_PERSONAL: 'Cargos del personal',
  FAMILIA_MATERIAL: 'Familias de materiales',
  TIPO_OTRO: 'Tipos de otros costos',
  TIPO_DOCUMENTO: 'Tipos de documento de sustento',
  MOTIVO_REPROGRAMACION: 'Motivos de reprogramación',
  MOTIVO_CANCELACION: 'Motivos de cancelación',
  MOTIVO_REASIGNACION: 'Motivos de reasignación',
  MOTIVO_ANULACION: 'Motivos de anulación',
  MOTIVO_ADICIONAL: 'Motivos de adicional',
  MOTIVO_DIFERENCIA: 'Motivos de diferencia',
  MOTIVO_OBSERVACION: 'Motivos de observación',
  // Se alimentan solos con la importación del Excel de asignados de Solgas (REQ-050).
  SERVICIO_SOLGAS: 'Servicios de Solgas (importación)',
  ALCANCE: 'Alcances de Solgas (importación)',
  RUBRO: 'Rubros de instalación (importación)',
  CLASIFICACION: 'Clasificaciones de Solgas (importación)',
  // Listas del módulo Administrativo (REQ-097).
  STATUS_ACTA: 'Status del acta (Administrativo)',
  ESTADO_MANTTONE: 'Estados de Manttone (Administrativo)',
  ESTADO_PAGO_MANTTONE: 'Estados de pago de Manttone (Administrativo)',
};

const tipoCatalogo = z
  .string()
  .transform((v) => v.trim().toUpperCase())
  .pipe(z.enum(TipoCatalogo, 'El tipo de catálogo no existe'));

const codigo = z
  .string()
  .trim()
  .min(1, 'Indica el código')
  .max(30, 'El código admite hasta 30 caracteres')
  .regex(/^[a-z0-9_-]+$/i, 'Solo letras sin tilde, números, guion y guion bajo')
  .transform((v) => v.toUpperCase());

/** Catálogo cuyos valores llevan plan de acción (REQ-064). */
const TIPO_CON_ACCION: TipoCatalogo = 'MOTIVO_REPROGRAMACION';

/**
 * Plan de acción de un motivo de reprogramación (REQ-064): categoría, responsable, acción
 * sugerida y plazo en días para reprogramar.
 */
const accionMotivo = z.object({
  categoria: z.enum(CategoriaMotivo, 'Elige la categoría del motivo'),
  responsable: z
    .string('Indica el responsable de la acción')
    .trim()
    .min(2, 'Indica el responsable de la acción')
    .max(120, 'El responsable admite hasta 120 caracteres'),
  accionSugerida: z
    .string('Indica la acción sugerida')
    .trim()
    .min(3, 'Indica la acción sugerida (al menos 3 caracteres)')
    .max(500, 'La acción sugerida admite hasta 500 caracteres'),
  plazoDias: z
    .number('Indica el plazo en días')
    .int('El plazo es un número entero de días')
    .min(PLAZO_MOTIVO_MIN, `El plazo debe ser de ${PLAZO_MOTIVO_MIN} a ${PLAZO_MOTIVO_MAX} días`)
    .max(PLAZO_MOTIVO_MAX, `El plazo debe ser de ${PLAZO_MOTIVO_MIN} a ${PLAZO_MOTIVO_MAX} días`),
});
type AccionMotivo = z.infer<typeof accionMotivo>;

const crearItem = z.object({
  codigo,
  nombre: z.string().trim().min(1, 'Indica el nombre').max(160),
  descripcion: z.string().trim().max(500).nullish(),
  orden: z.number().int().min(0).max(9999).optional(),
  /** Solo en «Servicios de Solgas»: actividad principal a la que corresponde (REQ-050). */
  actividadId: z.number().int().positive().nullish(),
  /** Solo en «Motivos de reprogramación»: su plan de acción (REQ-064). */
  accion: accionMotivo.optional(),
});

const editarItem = crearItem.partial();

const consultaItems = z.object({
  activo: z
    .enum(['true', 'false'], 'Usa true o false')
    .transform((v) => v === 'true')
    .optional(),
});

const cambioEstado = z.object({ motivo: z.string().trim().min(3, 'Indica el motivo').max(300) });

/** Relaciones que indican que un valor del catálogo ya se usó en algún registro. */
const usos = {
  instalacionesTipo: true,
  tanquesTipo: true,
  personasCargo: true,
  materialesFamilia: true,
  actividadesCodigo: true,
  actividadesActivo: true,
  serviciosCodigo: true,
  serviciosActivo: true,
  historialMotivo: true,
  lineasTipoOtro: true,
  archivosTipo: true,
  adicionalesMotivo: true,
  diferenciasMotivo: true,
  instalacionesRubro: true,
  serviciosSolgas: true,
  serviciosClasificacion: true,
  serviciosAlcance: true,
} as const;

const seleccion = {
  id: true,
  tipo: true,
  codigo: true,
  nombre: true,
  descripcion: true,
  orden: true,
  activo: true,
  creadoEn: true,
  actividadId: true,
  actividad: { select: { id: true, codigo: true, nombre: true } },
  // REQ-064: plan de acción de los motivos de reprogramación (null en los demás catálogos).
  accion: {
    select: { categoria: true, responsable: true, accionSugerida: true, plazoDias: true },
  },
} as const;

@Injectable()
export class CatalogosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly bitacora: BitacoraService,
  ) {}

  async tipos() {
    const conteos = await this.prisma.catalogoItem.groupBy({
      by: ['tipo', 'activo'],
      _count: { _all: true },
    });
    return (Object.keys(NOMBRES_CATALOGO) as TipoCatalogo[]).map((tipo) => {
      const delTipo = conteos.filter((c) => c.tipo === tipo);
      const contar = (filas: typeof conteos) => filas.reduce((s, c) => s + c._count._all, 0);
      return {
        tipo,
        nombre: NOMBRES_CATALOGO[tipo],
        cantidad: contar(delTipo),
        activos: contar(delTipo.filter((c) => c.activo)),
      };
    });
  }

  async items(tipo: TipoCatalogo, activo?: boolean) {
    const filas = await this.prisma.catalogoItem.findMany({
      where: { tipo, activo },
      select: { ...seleccion, _count: { select: usos } },
      orderBy: [{ orden: 'asc' }, { nombre: 'asc' }],
    });
    return filas.map(({ _count, ...item }) => ({
      ...item,
      enUso: Object.values(_count).some((n) => n > 0),
    }));
  }

  /** La actividad solo se mapea en «Servicios de Solgas» y debe existir. */
  private async validarActividad(
    tx: Pick<PrismaService, 'actividadPrincipal'>,
    tipo: TipoCatalogo,
    actividadId: number | null | undefined,
  ) {
    if (actividadId == null) return;
    if (tipo !== 'SERVICIO_SOLGAS') {
      throw new BadRequestException(
        'La actividad principal solo se indica en el catálogo de servicios de Solgas',
      );
    }
    const actividad = await tx.actividadPrincipal.findUnique({ where: { id: actividadId } });
    if (!actividad) throw new BadRequestException('La actividad principal indicada no existe');
  }

  /** El plan de acción solo se indica en los motivos de reprogramación (REQ-064). */
  private validarAccion(tipo: TipoCatalogo, accion: AccionMotivo | undefined) {
    if (accion !== undefined && tipo !== TIPO_CON_ACCION) {
      throw new BadRequestException(
        'El plan de acción solo se indica en el catálogo de motivos de reprogramación',
      );
    }
  }

  /** Crea o actualiza el plan de acción del motivo (1:1). */
  private async guardarAccion(tx: Tx, catalogoItemId: number, accion: AccionMotivo | undefined) {
    if (accion === undefined) return;
    await tx.motivoAccion.upsert({
      where: { catalogoItemId },
      create: { catalogoItemId, ...accion },
      update: accion,
    });
  }

  async crear(tipo: TipoCatalogo, datos: z.infer<typeof crearItem>, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      await this.validarActividad(tx, tipo, datos.actividadId);
      this.validarAccion(tipo, datos.accion);
      const existe = await tx.catalogoItem.findUnique({
        where: { tipo_codigo: { tipo, codigo: datos.codigo } },
      });
      if (existe) {
        throw new ConflictException(`Ya existe el código ${datos.codigo} en este catálogo`);
      }
      // Sin orden explícito, el valor nuevo va al final de la lista.
      const ultimo = await tx.catalogoItem.aggregate({ where: { tipo }, _max: { orden: true } });
      const { id } = await tx.catalogoItem.create({
        data: {
          tipo,
          codigo: datos.codigo,
          nombre: datos.nombre,
          descripcion: datos.descripcion || null,
          orden: datos.orden ?? (ultimo._max.orden ?? -1) + 1,
          actividadId: datos.actividadId ?? null,
        },
        select: { id: true },
      });
      await this.guardarAccion(tx, id, datos.accion);
      const creado = await tx.catalogoItem.findUniqueOrThrow({ where: { id }, select: seleccion });
      await this.bitacora.registrar(
        {
          entidad: 'CatalogoItem',
          entidadId: creado.id,
          accion: 'CREAR',
          despues: creado,
          usuarioId: autor.id,
        },
        tx,
      );
      return { ...creado, enUso: false };
    });
  }

  async editar(id: number, datos: z.infer<typeof editarItem>, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      const actual = await tx.catalogoItem.findUnique({
        where: { id },
        select: { ...seleccion, _count: { select: usos } },
      });
      if (!actual) throw new NotFoundException('No se encontró el valor del catálogo');
      const { _count, ...antes } = actual;
      const enUso = Object.values(_count).some((n) => n > 0);
      await this.validarActividad(tx, antes.tipo, datos.actividadId);
      this.validarAccion(antes.tipo, datos.accion);

      if (datos.codigo !== undefined && datos.codigo !== antes.codigo) {
        if (enUso) {
          throw new ConflictException(
            'El código no se puede cambiar porque el valor ya está en uso. Inactívalo y crea uno nuevo',
          );
        }
        const repetido = await tx.catalogoItem.findUnique({
          where: { tipo_codigo: { tipo: antes.tipo, codigo: datos.codigo } },
        });
        if (repetido) {
          throw new ConflictException(`Ya existe el código ${datos.codigo} en este catálogo`);
        }
      }

      await tx.catalogoItem.update({
        where: { id },
        data: {
          codigo: datos.codigo,
          nombre: datos.nombre,
          orden: datos.orden,
          ...(datos.descripcion !== undefined && { descripcion: datos.descripcion || null }),
          ...(datos.actividadId !== undefined && { actividadId: datos.actividadId ?? null }),
        },
      });
      await this.guardarAccion(tx, id, datos.accion);
      const despues = await tx.catalogoItem.findUniqueOrThrow({ where: { id }, select: seleccion });
      await this.bitacora.registrar(
        {
          entidad: 'CatalogoItem',
          entidadId: id,
          accion: 'EDITAR',
          antes,
          despues,
          usuarioId: autor.id,
        },
        tx,
      );
      return { ...despues, enUso };
    });
  }

  async cambiarEstado(id: number, activo: boolean, motivo: string, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      const antes = await tx.catalogoItem.findUnique({ where: { id }, select: seleccion });
      if (!antes) throw new NotFoundException('No se encontró el valor del catálogo');
      const despues = await tx.catalogoItem.update({
        where: { id },
        data: { activo },
        select: seleccion,
      });
      await this.bitacora.registrar(
        {
          entidad: 'CatalogoItem',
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

  bases() {
    return this.prisma.base.findMany({
      where: { activo: true },
      select: { id: true, codigo: true, nombre: true },
      orderBy: { id: 'asc' },
    });
  }
}

@Controller('catalogos')
export class CatalogosController {
  constructor(private readonly catalogos: CatalogosService) {}

  @Get()
  tipos() {
    return this.catalogos.tipos();
  }

  @Get(':tipo')
  items(
    @Param('tipo', new ZodPipe(tipoCatalogo)) tipo: TipoCatalogo,
    @Query(new ZodPipe(consultaItems)) consulta: z.infer<typeof consultaItems>,
  ) {
    return this.catalogos.items(tipo, consulta.activo);
  }

  @Patch('items/:id')
  @Roles(...ROLES_ADMIN)
  editar(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(editarItem)) datos: z.infer<typeof editarItem>,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.catalogos.editar(id, datos, autor);
  }

  @Post('items/:id/inactivar')
  @Roles(...ROLES_ADMIN)
  inactivar(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(cambioEstado)) datos: z.infer<typeof cambioEstado>,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.catalogos.cambiarEstado(id, false, datos.motivo, autor);
  }

  @Post('items/:id/activar')
  @Roles(...ROLES_ADMIN)
  activar(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(cambioEstado)) datos: z.infer<typeof cambioEstado>,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.catalogos.cambiarEstado(id, true, datos.motivo, autor);
  }

  @Post(':tipo')
  @Roles(...ROLES_ADMIN)
  crear(
    @Param('tipo', new ZodPipe(tipoCatalogo)) tipo: TipoCatalogo,
    @Body(new ZodPipe(crearItem)) datos: z.infer<typeof crearItem>,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.catalogos.crear(tipo, datos, autor);
  }
}

@Controller('bases')
export class BasesController {
  constructor(private readonly catalogos: CatalogosService) {}

  @Get()
  listar() {
    return this.catalogos.bases();
  }
}

@Module({
  controllers: [CatalogosController, BasesController],
  providers: [CatalogosService],
  exports: [CatalogosService],
})
export class CatalogosModule {}
