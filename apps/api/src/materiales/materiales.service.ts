import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { BitacoraService } from '../bitacora/bitacora.service.js';
import {
  ArchivoSubido,
  crearPlantilla,
  leerExcel,
  marcarRepetidos,
  ResultadoImportacion,
} from '../comun/excel.js';
import { UsuarioSesion } from '../comun/sesion.js';
import type { PrecioMaterialModel } from '../generated/prisma/models.js';
import { PrismaService, Tx } from '../prisma/prisma.service.js';
import {
  aDia,
  booleanoConsulta,
  diaAnterior,
  dinero,
  fechaDia,
  hoy,
  moneda,
  presentarVigencia,
  soloDia,
  vigenteEn,
} from '../tarifario/utiles.js';

const codigo = z
  .string({ error: 'Indica el código' })
  .trim()
  .min(1, 'Indica el código')
  .max(40)
  .transform((v) => v.toUpperCase());

export const nuevoPrecio = z.object({
  costo: dinero(),
  moneda: moneda.default('PEN'),
  vigenteDesde: fechaDia,
});
export type NuevoPrecio = z.infer<typeof nuevoPrecio>;

const camposMaterial = {
  codigo,
  descripcion: z.string({ error: 'Indica la descripción' }).trim().min(3).max(300),
  unidad: z.string({ error: 'Indica la unidad' }).trim().min(1).max(20),
  familiaId: z.number().int().positive().nullish(),
  facturable: z.boolean().default(true),
};

export const crearMaterial = z.object({ ...camposMaterial, precio: nuevoPrecio.optional() });
export type CrearMaterial = z.infer<typeof crearMaterial>;

/** Estricto a propósito: el precio solo cambia con una nueva vigencia (`POST :id/precios`). */
export const editarMaterial = z.strictObject(
  {
    codigo: camposMaterial.codigo.optional(),
    descripcion: camposMaterial.descripcion.optional(),
    unidad: camposMaterial.unidad.optional(),
    familiaId: camposMaterial.familiaId,
    facturable: z.boolean().optional(),
  },
  {
    error:
      'Solo se pueden editar código, descripción, unidad, familia y facturable. ' +
      'El precio se cambia registrando una nueva vigencia',
  },
);
export type EditarMaterial = z.infer<typeof editarMaterial>;

export const consultaMateriales = z.object({
  q: z.string().trim().max(100).optional(),
  familiaId: z.coerce.number().int().positive().optional(),
  facturable: booleanoConsulta.optional(),
  activo: booleanoConsulta.optional(),
});
export type ConsultaMateriales = z.infer<typeof consultaMateriales>;

export const COLUMNAS_MATERIALES = [
  'Código',
  'Descripción',
  'Unidad',
  'Familia',
  'Facturable',
  'Precio',
  'Moneda',
  'Vigente desde',
] as const;

const familia = { select: { id: true, codigo: true, nombre: true } } as const;

type Cliente = PrismaService | Tx;

@Injectable()
export class MaterialesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly bitacora: BitacoraService,
  ) {}

  // ───────────── Precio vigente (reutilizable por otros módulos) ─────────────

  /** Precio del material vigente en el día indicado, o `null` si no tenía precio ese día. */
  async precioVigente(
    materialId: number,
    fecha: Date,
    tx?: Tx,
  ): Promise<PrecioMaterialModel | null> {
    return (tx ?? this.prisma).precioMaterial.findFirst({
      where: { materialId, ...vigenteEn(fecha) },
      orderBy: { vigenteDesde: 'desc' },
    });
  }

  /** Igual que `precioVigente`, para varios materiales en una sola consulta. */
  async preciosVigentes(
    materialIds: number[],
    fecha: Date,
    tx?: Tx,
  ): Promise<Map<number, PrecioMaterialModel>> {
    const mapa = new Map<number, PrecioMaterialModel>();
    if (materialIds.length === 0) return mapa;
    const precios = await (tx ?? this.prisma).precioMaterial.findMany({
      where: { materialId: { in: materialIds }, ...vigenteEn(fecha) },
      orderBy: { vigenteDesde: 'desc' },
    });
    for (const precio of precios) {
      if (!mapa.has(precio.materialId)) mapa.set(precio.materialId, precio);
    }
    return mapa;
  }

  // ───────────── Materiales ─────────────

  async listar(filtro: ConsultaMateriales) {
    const materiales = await this.prisma.material.findMany({
      where: {
        activo: filtro.activo,
        facturable: filtro.facturable,
        familiaId: filtro.familiaId,
        ...(filtro.q && {
          OR: [
            { codigo: { contains: filtro.q, mode: 'insensitive' as const } },
            { descripcion: { contains: filtro.q, mode: 'insensitive' as const } },
          ],
        }),
      },
      select: {
        id: true,
        codigo: true,
        descripcion: true,
        unidad: true,
        familiaId: true,
        facturable: true,
        activo: true,
        creadoEn: true,
        familia,
      },
      orderBy: [{ familiaId: 'asc' }, { codigo: 'asc' }],
    });
    const vigentes = await this.preciosVigentes(
      materiales.map((m) => m.id),
      hoy(),
    );
    return materiales.map((material) => {
      const precio = vigentes.get(material.id);
      return { ...material, precioVigente: precio ? presentarVigencia(precio) : null };
    });
  }

  async obtener(id: number, db: Cliente = this.prisma) {
    const material = await db.material.findUniqueOrThrow({
      where: { id },
      include: { familia, precios: { orderBy: { vigenteDesde: 'desc' } } },
    });
    const dia = hoy();
    const vigente = material.precios.find(
      (p) => p.vigenteDesde <= dia && (!p.vigenteHasta || p.vigenteHasta >= dia),
    );
    return {
      ...material,
      precios: material.precios.map(presentarVigencia),
      precioVigente: vigente ? presentarVigencia(vigente) : null,
    };
  }

  async crear(datos: CrearMaterial, autor: UsuarioSesion) {
    const existe = await this.prisma.material.findUnique({ where: { codigo: datos.codigo } });
    if (existe) throw new ConflictException('Ya existe un material con ese código');

    const { precio, ...campos } = datos;
    return this.prisma.$transaction(async (tx) => {
      await this.validarFamilia(tx, campos.familiaId);
      const creado = await tx.material.create({
        data: {
          ...campos,
          familiaId: campos.familiaId ?? null,
          ...(precio && { precios: { create: precio } }),
        },
      });
      const despues = await this.obtener(creado.id, tx);
      await this.bitacora.registrar(
        {
          entidad: 'Material',
          entidadId: creado.id,
          accion: 'CREAR',
          despues,
          usuarioId: autor.id,
        },
        tx,
      );
      return despues;
    });
  }

  async editar(id: number, datos: EditarMaterial, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      const antes = await tx.material.findUniqueOrThrow({ where: { id } });
      await this.validarFamilia(tx, datos.familiaId);
      if (datos.codigo && datos.codigo !== antes.codigo) {
        const otro = await tx.material.findUnique({ where: { codigo: datos.codigo } });
        if (otro) throw new ConflictException('Ya existe un material con ese código');
      }
      const despues = await tx.material.update({
        where: { id },
        data: {
          codigo: datos.codigo,
          descripcion: datos.descripcion,
          unidad: datos.unidad,
          facturable: datos.facturable,
          ...(datos.familiaId !== undefined && { familiaId: datos.familiaId ?? null }),
        },
      });
      await this.bitacora.registrar(
        {
          entidad: 'Material',
          entidadId: id,
          accion: 'EDITAR',
          antes,
          despues,
          usuarioId: autor.id,
        },
        tx,
      );
      return this.obtener(id, tx);
    });
  }

  async cambiarEstado(id: number, activo: boolean, motivo: string, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      const antes = await tx.material.findUniqueOrThrow({ where: { id } });
      const despues = await tx.material.update({ where: { id }, data: { activo } });
      await this.bitacora.registrar(
        {
          entidad: 'Material',
          entidadId: id,
          accion: activo ? 'ACTIVAR' : 'INACTIVAR',
          antes: { activo: antes.activo },
          despues: { activo: despues.activo },
          motivo,
          usuarioId: autor.id,
        },
        tx,
      );
      return this.obtener(id, tx);
    });
  }

  // ───────────── Precios con vigencia ─────────────

  /**
   * Registra un precio nuevo: cierra la vigencia anterior el día previo y abre la nueva.
   * Los precios anteriores no se editan ni se borran.
   */
  async cambiarPrecio(materialId: number, datos: NuevoPrecio, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      // Bloquea el material para que dos cambios simultáneos no abran dos vigencias.
      await tx.$queryRaw`SELECT id FROM material WHERE id = ${materialId} FOR UPDATE`;
      await tx.material.findUniqueOrThrow({ where: { id: materialId } });

      const desde = soloDia(datos.vigenteDesde);
      const actual = await tx.precioMaterial.findFirst({
        where: { materialId },
        orderBy: { vigenteDesde: 'desc' },
      });
      if (actual && desde <= actual.vigenteDesde) {
        throw new ConflictException(
          `La nueva vigencia debe empezar después del ${aDia(actual.vigenteDesde)}, ` +
            'inicio del precio actual',
        );
      }
      let cerrada = actual;
      if (actual && (!actual.vigenteHasta || actual.vigenteHasta >= desde)) {
        cerrada = await tx.precioMaterial.update({
          where: { id: actual.id },
          data: { vigenteHasta: diaAnterior(desde) },
        });
      }
      const nuevo = await tx.precioMaterial.create({
        data: {
          materialId,
          costo: datos.costo,
          moneda: datos.moneda,
          vigenteDesde: desde,
        },
      });
      await this.bitacora.registrar(
        {
          entidad: 'Material',
          entidadId: materialId,
          accion: 'CAMBIO_PRECIO',
          antes: cerrada ? presentarVigencia(cerrada) : null,
          despues: presentarVigencia(nuevo),
          usuarioId: autor.id,
        },
        tx,
      );
      return this.obtener(materialId, tx);
    });
  }

  // ───────────── Importación desde Excel ─────────────

  plantilla(): Promise<Buffer> {
    // Fila de ejemplo con datos ficticios.
    return crearPlantilla('Materiales', COLUMNAS_MATERIALES, [
      'MAT-001',
      'Material de ejemplo (reemplazar)',
      'UND',
      'ACCESORIOS',
      'Sí',
      25.5,
      'PEN',
      '2026-01-01',
    ]);
  }

  /**
   * Valida todo el archivo y, si no hay errores ni es simulación, carga los materiales nuevos
   * con su precio en una sola transacción. Los materiales que ya existen no se tocan.
   */
  async importar(
    archivo: ArchivoSubido | undefined,
    simular: boolean,
    autor: UsuarioSesion,
  ): Promise<ResultadoImportacion> {
    const { filas, errores } = await leerExcel(archivo, COLUMNAS_MATERIALES);

    const leidas = filas.map((fila) => ({
      fila,
      codigo: fila.texto('Código', 40)?.toUpperCase(),
      descripcion: fila.texto('Descripción', 300),
      unidad: fila.texto('Unidad', 20),
      familiaCodigo: fila.texto('Familia', 30, false)?.toUpperCase(),
      facturable: fila.siNo('Facturable'),
      costo: fila.decimal('Precio', 10, 4),
      moneda: fila.moneda('Moneda'),
      vigenteDesde: fila.fecha('Vigente desde'),
    }));
    marcarRepetidos(leidas, 'Código');

    const familias = await this.prisma.catalogoItem.findMany({
      where: { tipo: 'FAMILIA_MATERIAL', activo: true },
      select: { id: true, codigo: true },
    });
    const familiaPorCodigo = new Map(familias.map((f) => [f.codigo.toUpperCase(), f.id]));
    for (const l of leidas) {
      if (l.familiaCodigo && !familiaPorCodigo.has(l.familiaCodigo)) {
        l.fila.error('Familia', `No existe una familia con el código ${l.familiaCodigo}`);
      }
    }

    const codigos = leidas.flatMap((l) => (l.codigo ? [l.codigo] : []));
    const yaExisten = new Set(
      (
        await this.prisma.material.findMany({
          where: { codigo: { in: codigos } },
          select: { codigo: true },
        })
      ).map((m) => m.codigo),
    );
    const nuevos = leidas.filter((l) => l.codigo && !yaExisten.has(l.codigo));
    const resultado: ResultadoImportacion = {
      filas: filas.length,
      nuevas: nuevos.length,
      existentes: leidas.filter((l) => l.codigo && yaExisten.has(l.codigo)).length,
      errores: errores.sort((a, b) => a.fila - b.fila),
      simulado: simular,
      cargado: false,
    };
    if (simular || errores.length > 0) return resultado;

    await this.prisma.$transaction(
      async (tx) => {
        for (const l of nuevos) {
          const creado = await tx.material.create({
            data: {
              codigo: l.codigo!,
              descripcion: l.descripcion!,
              unidad: l.unidad!,
              familiaId: l.familiaCodigo ? (familiaPorCodigo.get(l.familiaCodigo) ?? null) : null,
              facturable: l.facturable!,
              precios: {
                create: { costo: l.costo!, moneda: l.moneda!, vigenteDesde: l.vigenteDesde! },
              },
            },
            include: { precios: true },
          });
          await this.bitacora.registrar(
            {
              entidad: 'Material',
              entidadId: creado.id,
              accion: 'CREAR',
              despues: { ...creado, precios: creado.precios.map(presentarVigencia) },
              motivo: `Importación desde Excel: ${archivo!.originalname}`.slice(0, 300),
              usuarioId: autor.id,
            },
            tx,
          );
        }
      },
      { timeout: 120_000, maxWait: 10_000 },
    );
    return { ...resultado, cargado: true };
  }

  // ───────────── Apoyo ─────────────

  private async validarFamilia(tx: Tx, familiaId?: number | null) {
    if (familiaId == null) return;
    const item = await tx.catalogoItem.findFirst({
      where: { id: familiaId, tipo: 'FAMILIA_MATERIAL', activo: true },
    });
    if (!item) {
      throw new BadRequestException(
        'La familia indicada no existe en el catálogo de familias de materiales o está inactiva',
      );
    }
  }
}
