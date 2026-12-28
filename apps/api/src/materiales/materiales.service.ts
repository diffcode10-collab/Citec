import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { z } from 'zod';
import { BitacoraService } from '../bitacora/bitacora.service.js';
import {
  ArchivoSubido,
  crearPlantilla,
  leerExcel,
  marcarRepetidos,
  ResultadoImportacion,
} from '../comun/excel.js';
import { noSePuedeEliminar, textoUsos, traducirErrorDeReferencia } from '../comun/eliminar.js';
import { UsuarioSesion } from '../comun/sesion.js';
import type { Prisma } from '../generated/prisma/client.js';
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
  motivoObligatorio,
  presentarVigencia,
  revisarInicioCorregido,
  SIN_CAMBIOS_VIGENCIA,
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

/**
 * Corrección de un precio ya registrado (REQ-062): costo, moneda o fecha de inicio mal
 * cargados. Estricto: el fin de la vigencia no se envía, lo fija la siguiente.
 */
export const correccionPrecio = z.strictObject(
  {
    costo: dinero().optional(),
    moneda: moneda.optional(),
    vigenteDesde: fechaDia.optional(),
    motivo: motivoObligatorio,
  },
  { error: 'Solo se pueden corregir el costo, la moneda y la fecha de inicio, con el motivo' },
);
export type CorreccionPrecio = z.infer<typeof correccionPrecio>;

const camposMaterial = {
  codigo,
  descripcion: z.string({ error: 'Indica la descripción' }).trim().min(3).max(300),
  unidad: z.string({ error: 'Indica la unidad' }).trim().min(1).max(20),
  familiaId: z.number().int().positive().nullish(),
  facturable: z.boolean().default(true),
};

export const crearMaterial = z.object({ ...camposMaterial, precio: nuevoPrecio.optional() });
export type CrearMaterial = z.infer<typeof crearMaterial>;

/**
 * Estricto a propósito: el precio cambia con una nueva vigencia (`POST :id/precios`) o, si se
 * cargó mal, corrigiendo esa vigencia (`PATCH :id/precios/:precioId`).
 */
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
   * Los precios anteriores no se borran (un error de carga se corrige con `corregirPrecio`).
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

  /**
   * Corrige un precio mal registrado (REQ-062): costo, moneda o fecha de inicio. Mismas reglas
   * que `TarifarioService.corregirTarifa`: el fin de la vigencia anterior pasa al día previo del
   * nuevo inicio, no se cruza con las vecinas, nada se borra y queda en la bitácora. Las líneas
   * ya valorizadas y los gastos del registro diario guardan su propio costo.
   */
  async corregirPrecio(
    materialId: number,
    precioId: number,
    datos: CorreccionPrecio,
    autor: UsuarioSesion,
  ) {
    return this.prisma.$transaction(async (tx) => {
      // Mismo bloqueo que `cambiarPrecio`: una corrección y un cambio no se pisan.
      await tx.$queryRaw`SELECT id FROM material WHERE id = ${materialId} FOR UPDATE`;
      await tx.material.findUniqueOrThrow({ where: { id: materialId } });
      const antes = await tx.precioMaterial.findFirst({ where: { id: precioId, materialId } });
      if (!antes) throw new NotFoundException('El precio no existe o no es de este material');

      const cambios: Prisma.PrecioMaterialUpdateInput = {};
      if (datos.costo && !datos.costo.eq(antes.costo)) cambios.costo = datos.costo;
      if (datos.moneda && datos.moneda !== antes.moneda) cambios.moneda = datos.moneda;
      const desde = datos.vigenteDesde ? soloDia(datos.vigenteDesde) : null;
      const cambiaInicio = desde !== null && desde.getTime() !== antes.vigenteDesde.getTime();
      if (cambiaInicio) cambios.vigenteDesde = desde;
      if (Object.keys(cambios).length === 0) throw new BadRequestException(SIN_CAMBIOS_VIGENCIA);

      let anteriorAntes: PrecioMaterialModel | null = null;
      let anteriorDespues: PrecioMaterialModel | null = null;
      if (cambiaInicio) {
        const anterior = await tx.precioMaterial.findFirst({
          where: { materialId, vigenteDesde: { lt: antes.vigenteDesde } },
          orderBy: { vigenteDesde: 'desc' },
        });
        const siguiente = await tx.precioMaterial.findFirst({
          where: { materialId, vigenteDesde: { gt: antes.vigenteDesde } },
          orderBy: { vigenteDesde: 'asc' },
        });
        revisarInicioCorregido(desde, { anterior, siguiente, propia: antes });
        if (anterior) {
          anteriorAntes = anterior;
          anteriorDespues = await tx.precioMaterial.update({
            where: { id: anterior.id },
            data: { vigenteHasta: diaAnterior(desde) },
          });
        }
      }
      const despues = await tx.precioMaterial.update({ where: { id: precioId }, data: cambios });

      await this.bitacora.registrar(
        {
          entidad: 'Material',
          entidadId: materialId,
          accion: 'CORREGIR_PRECIO',
          antes: {
            ...presentarVigencia(antes),
            ...(anteriorAntes && { vigenciaAnterior: presentarVigencia(anteriorAntes) }),
          },
          despues: {
            ...presentarVigencia(despues),
            ...(anteriorDespues && { vigenciaAnterior: presentarVigencia(anteriorDespues) }),
          },
          motivo: datos.motivo,
          usuarioId: autor.id,
        },
        tx,
      );
      return this.obtener(materialId, tx);
    });
  }

  // ───────────── Eliminación (REQ-094) ─────────────

  /**
   * Elimina un material que nunca se usó: sin líneas de valorización, gastos, conteos de stock,
   * sugerencias ni kits. Sus precios y su stock mínimo se van con él. Queda en la bitácora.
   */
  async eliminar(id: number, motivo: string, autor: UsuarioSesion) {
    const alternativa = 'Inactívalo para que no se pueda elegir.';
    try {
      return await this.prisma.$transaction(async (tx) => {
        const material = await tx.material.findUnique({
          where: { id },
          include: {
            precios: true,
            _count: {
              select: {
                lineas: true,
                gastosDia: true,
                conteos: true,
                movimientos: true,
                sugerencias: true,
                kits: true,
              },
            },
          },
        });
        if (!material) throw new NotFoundException('No se encontró el material');
        const { _count: usos, precios, ...datos } = material;
        const texto = textoUsos([
          [usos.lineas, 'línea de valorización', 'líneas de valorización'],
          [usos.gastosDia, 'gasto registrado', 'gastos registrados'],
          [usos.conteos, 'conteo de stock', 'conteos de stock'],
          [usos.movimientos, 'movimiento de almacén', 'movimientos de almacén'],
          [usos.sugerencias, 'sugerencia en valorizaciones', 'sugerencias en valorizaciones'],
          [usos.kits, 'kit de actividad', 'kits de actividad'],
        ]);
        if (texto) noSePuedeEliminar(`el material ${material.codigo}`, texto, alternativa);
        await tx.precioMaterial.deleteMany({ where: { materialId: id } });
        await tx.stockMinimo.deleteMany({ where: { materialId: id } });
        await tx.material.delete({ where: { id } });
        await this.bitacora.registrar(
          {
            entidad: 'Material',
            entidadId: id,
            accion: 'ELIMINAR',
            antes: { ...datos, precios: precios.map(presentarVigencia) },
            motivo,
            usuarioId: autor.id,
          },
          tx,
        );
        return { id, eliminado: true };
      });
    } catch (error) {
      return traducirErrorDeReferencia(error, 'el material', alternativa);
    }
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
