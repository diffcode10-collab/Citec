import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { conteoVigente, stockBajoMinimo } from '@citec/shared';
import { BitacoraService, EntradaBitacora } from '../bitacora/bitacora.service.js';
import {
  ArchivoSubido,
  crearPlantilla,
  leerExcel,
  marcarRepetidos,
  ResultadoImportacion,
} from '../comun/excel.js';
import { esGlobal, exigirBase, UsuarioSesion } from '../comun/sesion.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService, Tx } from '../prisma/prisma.service.js';
import { aDia, hoy } from '../tarifario/utiles.js';
import { ConsultaHistorial, ConsultaStock, FijarMinimo, RegistrarConteo } from './esquemas.js';

export const COLUMNAS_STOCK = [
  'Material',
  'Base',
  'Stock',
  'Fecha de conteo',
  'Stock mínimo',
] as const;

/**
 * Resultado de importar el stock. `nuevas` son conteos nuevos; `minimos`, stocks mínimos que
 * cambian; `sinCambios`, filas cuyo conteo ya estaba registrado (misma fecha y cantidad) y cuyo
 * mínimo no cambia. `existentes` = filas sin conteo nuevo (`sinCambios` + las que solo fijan el
 * mínimo).
 */
export interface ResultadoImportacionStock extends ResultadoImportacion {
  minimos: number;
  sinCambios: number;
}

type Cliente = PrismaService | Tx;

/** Stock vigente y mínimo de un material en una base. */
export interface Existencia {
  materialId: number;
  baseId: number;
  material: { id: number; codigo: string; descripcion: string; unidad: string; activo: boolean };
  base: { id: number; codigo: string; nombre: string };
  /**
   * Último conteo no anulado más los ingresos y devoluciones y menos las salidas posteriores
   * (REQ-116); `null` si la base nunca contó ni movió el material.
   */
  stock: Prisma.Decimal | null;
  /** Suma de los movimientos posteriores al conteo (negativa si salió más de lo que entró). */
  movimientos: Prisma.Decimal;
  /** `AAAA-MM-DD` del conteo vigente. */
  fechaConteo: string | null;
  conteoId: number | null;
  minimo: Prisma.Decimal | null;
  /** Material activo con mínimo mayor que cero y stock menor (sin conteo cuenta como cero). */
  bajoMinimo: boolean;
}

const clavePar = (materialId: number, baseId: number) => `${materialId}|${baseId}`;

/**
 * Stock vigente (último conteo no anulado —la fecha de conteo más reciente y, a igual fecha, el
 * último registrado— con los movimientos posteriores) y stock mínimo de cada material en cada base que tenga alguno.
 * Ordenado por código de material y de base. Lo usan la pantalla, el requerimiento de
 * materiales y el aviso de stock bajo el mínimo.
 */
/**
 * Suma de los movimientos posteriores al conteo vigente de cada material y base (REQ-116). El
 * mismo día del conteo, cuentan los que se registraron después de él: lo anterior ya se contó.
 */
async function sumarMovimientos(
  db: Cliente,
  filtro: { baseIds?: number[]; materialIds?: number[] },
): Promise<{ materialId: number; baseId: number; suma: Prisma.Decimal }[]> {
  if (filtro.baseIds?.length === 0 || filtro.materialIds?.length === 0) return [];
  const porBase = filtro.baseIds
    ? Prisma.sql`AND m."baseId" IN (${Prisma.join(filtro.baseIds)})`
    : Prisma.empty;
  const porMaterial = filtro.materialIds
    ? Prisma.sql`AND m."materialId" IN (${Prisma.join(filtro.materialIds)})`
    : Prisma.empty;
  return db.$queryRaw`
    SELECT m."materialId", m."baseId",
           SUM(CASE WHEN m."tipo" = 'SALIDA' THEN -m."cantidad" ELSE m."cantidad" END) AS suma
      FROM "movimiento_stock" m
      LEFT JOIN LATERAL (
        SELECT c."fechaConteo", c."creadoEn"
          FROM "conteo_stock" c
         WHERE c."materialId" = m."materialId" AND c."baseId" = m."baseId"
           AND c."anuladoEn" IS NULL
         ORDER BY c."fechaConteo" DESC, c."id" DESC
         LIMIT 1
      ) v ON TRUE
     WHERE m."anuladoEn" IS NULL ${porBase} ${porMaterial}
       AND (v."fechaConteo" IS NULL
            OR m."fecha" > v."fechaConteo"
            OR (m."fecha" = v."fechaConteo" AND m."creadoEn" > v."creadoEn"))
     GROUP BY m."materialId", m."baseId"`;
}

export async function leerExistencias(
  db: Cliente,
  filtro: { baseIds?: number[]; materialIds?: number[] } = {},
): Promise<Existencia[]> {
  const donde = {
    ...(filtro.baseIds && { baseId: { in: filtro.baseIds } }),
    ...(filtro.materialIds && { materialId: { in: filtro.materialIds } }),
  };
  const [conteos, minimos, movimientos] = await Promise.all([
    db.conteoStock.findMany({
      where: { ...donde, anuladoEn: null },
      orderBy: [{ materialId: 'asc' }, { baseId: 'asc' }, { fechaConteo: 'desc' }, { id: 'desc' }],
      distinct: ['materialId', 'baseId'],
      select: { id: true, materialId: true, baseId: true, cantidad: true, fechaConteo: true },
    }),
    db.stockMinimo.findMany({
      where: { ...donde, minimo: { not: null } },
      select: { materialId: true, baseId: true, minimo: true },
    }),
    sumarMovimientos(db, filtro),
  ]);

  const pares = new Map<
    string,
    {
      materialId: number;
      baseId: number;
      conteo?: (typeof conteos)[number];
      minimo?: Prisma.Decimal;
      movimientos?: Prisma.Decimal;
    }
  >();
  for (const conteo of conteos) {
    pares.set(clavePar(conteo.materialId, conteo.baseId), {
      materialId: conteo.materialId,
      baseId: conteo.baseId,
      conteo,
    });
  }
  for (const m of minimos) {
    const clave = clavePar(m.materialId, m.baseId);
    const par = pares.get(clave) ?? { materialId: m.materialId, baseId: m.baseId };
    par.minimo = m.minimo ?? undefined;
    pares.set(clave, par);
  }
  for (const m of movimientos) {
    const clave = clavePar(m.materialId, m.baseId);
    const par = pares.get(clave) ?? { materialId: m.materialId, baseId: m.baseId };
    par.movimientos = m.suma;
    pares.set(clave, par);
  }
  if (pares.size === 0) return [];

  const lista = [...pares.values()];
  const [materiales, bases] = await Promise.all([
    db.material.findMany({
      where: { id: { in: [...new Set(lista.map((p) => p.materialId))] } },
      select: { id: true, codigo: true, descripcion: true, unidad: true, activo: true },
    }),
    db.base.findMany({
      where: { id: { in: [...new Set(lista.map((p) => p.baseId))] } },
      select: { id: true, codigo: true, nombre: true },
    }),
  ]);
  const materialPorId = new Map(materiales.map((m) => [m.id, m]));
  const basePorId = new Map(bases.map((b) => [b.id, b]));

  return lista
    .map((par): Existencia => {
      const material = materialPorId.get(par.materialId)!;
      const movimientos = par.movimientos ?? new Prisma.Decimal(0);
      const stock =
        par.conteo || par.movimientos
          ? (par.conteo?.cantidad ?? new Prisma.Decimal(0)).add(movimientos)
          : null;
      const minimo = par.minimo ?? null;
      return {
        materialId: par.materialId,
        baseId: par.baseId,
        material,
        base: basePorId.get(par.baseId)!,
        stock,
        movimientos,
        fechaConteo: par.conteo ? aDia(par.conteo.fechaConteo) : null,
        conteoId: par.conteo?.id ?? null,
        minimo,
        bajoMinimo:
          material.activo && stockBajoMinimo(stock?.toString() ?? null, minimo?.toString() ?? null),
      };
    })
    .sort(
      (a, b) =>
        a.material.codigo.localeCompare(b.material.codigo, 'es') ||
        a.base.codigo.localeCompare(b.base.codigo, 'es'),
    );
}

const seleccionConteo = {
  id: true,
  materialId: true,
  baseId: true,
  cantidad: true,
  fechaConteo: true,
  creadoEn: true,
  anuladoEn: true,
  motivoAnulacion: true,
  registradoPor: { select: { id: true, nombre: true } },
} as const satisfies Prisma.ConteoStockSelect;

const presentarConteo = <T extends { fechaConteo: Date }>(conteo: T) => ({
  ...conteo,
  fechaConteo: aDia(conteo.fechaConteo),
});

@Injectable()
export class StockService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly bitacora: BitacoraService,
  ) {}

  /** Bases que el usuario puede ver, o la pedida (403 si no es suya). `undefined` = todas. */
  private basesConsulta(usuario: UsuarioSesion, baseId?: number): number[] | undefined {
    if (baseId !== undefined) {
      exigirBase(usuario, baseId);
      return [baseId];
    }
    return esGlobal(usuario) ? undefined : usuario.baseIds;
  }

  async listar(filtro: ConsultaStock, usuario: UsuarioSesion) {
    const existencias = await leerExistencias(this.prisma, {
      baseIds: this.basesConsulta(usuario, filtro.baseId),
      ...(filtro.materialId !== undefined && { materialIds: [filtro.materialId] }),
    });
    return filtro.bajoMinimo ? existencias.filter((e) => e.bajoMinimo) : existencias;
  }

  /** Todos los conteos de un material en una base (también los anulados), del más reciente. */
  async historial(consulta: ConsultaHistorial, usuario: UsuarioSesion) {
    exigirBase(usuario, consulta.baseId);
    const conteos = await this.prisma.conteoStock.findMany({
      where: { materialId: consulta.materialId, baseId: consulta.baseId },
      orderBy: [{ fechaConteo: 'desc' }, { id: 'desc' }],
      select: seleccionConteo,
    });
    const vigente = conteoVigente(
      conteos.map((c) => ({ id: c.id, fechaConteo: c.fechaConteo, anulado: c.anuladoEn !== null })),
    );
    return conteos.map((c) => ({ ...presentarConteo(c), vigente: c.id === vigente?.id }));
  }

  async registrarConteo(datos: RegistrarConteo, autor: UsuarioSesion) {
    exigirBase(autor, datos.baseId);
    await this.exigirMaterialYBase(datos.materialId, datos.baseId);
    if (datos.fechaConteo > hoy()) {
      throw new BadRequestException('La fecha de conteo no puede ser posterior a hoy');
    }
    await this.prisma.$transaction(async (tx) => {
      const conteo = await tx.conteoStock.create({
        data: {
          materialId: datos.materialId,
          baseId: datos.baseId,
          cantidad: datos.cantidad,
          fechaConteo: datos.fechaConteo,
          registradoPorId: autor.id,
        },
        select: seleccionConteo,
      });
      const bitacora: EntradaBitacora[] = [
        {
          entidad: 'ConteoStock',
          entidadId: conteo.id,
          accion: 'CREAR',
          despues: presentarConteo(conteo),
          usuarioId: autor.id,
        },
      ];
      if (datos.stockMinimo !== undefined) {
        const cambio = await this.cambioMinimo(
          tx,
          datos.materialId,
          datos.baseId,
          datos.stockMinimo,
          autor,
        );
        if (cambio) bitacora.push(cambio);
      }
      await this.bitacora.registrarVarios(bitacora, tx);
    });
    return this.existencia(datos.materialId, datos.baseId);
  }

  async fijarMinimo(datos: FijarMinimo, autor: UsuarioSesion) {
    exigirBase(autor, datos.baseId);
    await this.exigirMaterialYBase(datos.materialId, datos.baseId);
    await this.prisma.$transaction(async (tx) => {
      const cambio = await this.cambioMinimo(
        tx,
        datos.materialId,
        datos.baseId,
        datos.minimo,
        autor,
      );
      if (cambio) await this.bitacora.registrar(cambio, tx);
    });
    return this.existencia(datos.materialId, datos.baseId);
  }

  /** Un conteo errado se anula con motivo (queda en la bitácora); el vigente pasa al anterior. */
  async anularConteo(id: number, motivo: string, autor: UsuarioSesion) {
    const conteo = await this.prisma.conteoStock.findUnique({
      where: { id },
      select: seleccionConteo,
    });
    if (!conteo) throw new NotFoundException('No existe el conteo');
    exigirBase(autor, conteo.baseId);
    if (conteo.anuladoEn) throw new ConflictException('El conteo ya está anulado');
    await this.prisma.$transaction(async (tx) => {
      await tx.conteoStock.update({
        where: { id },
        data: { anuladoEn: new Date(), motivoAnulacion: motivo },
      });
      await this.bitacora.registrar(
        {
          entidad: 'ConteoStock',
          entidadId: id,
          accion: 'ANULAR',
          antes: presentarConteo(conteo),
          motivo,
          usuarioId: autor.id,
        },
        tx,
      );
    });
    return this.existencia(conteo.materialId, conteo.baseId);
  }

  // ───────────── Importación desde Excel ─────────────

  plantilla(): Promise<Buffer> {
    // Fila de ejemplo con datos ficticios.
    return crearPlantilla('Stock por base', COLUMNAS_STOCK, [
      'MAT-001',
      'CTL',
      12.5,
      aDia(hoy()),
      5,
    ]);
  }

  /**
   * Una fila por material, base y fecha de conteo. «Stock» registra un conteo (con su fecha);
   * «Stock mínimo», si viene, fija el mínimo. Un conteo igual a uno ya registrado (misma fecha y
   * cantidad) no se repite. Todo o nada: con un error no se graba ninguna fila.
   */
  async importar(
    archivo: ArchivoSubido | undefined,
    simular: boolean,
    autor: UsuarioSesion,
  ): Promise<ResultadoImportacionStock> {
    const { filas, errores } = await leerExcel(archivo, COLUMNAS_STOCK, {
      opcionales: ['Stock mínimo'],
    });
    const hoyDia = hoy();

    const leidas = filas.map((fila) => {
      const material = fila.texto('Material', 40)?.toUpperCase();
      const base = fila.texto('Base', 10)?.toUpperCase();
      const stock = fila.decimal('Stock', 10, 4, false);
      const minimo = fila.decimal('Stock mínimo', 10, 4, false);
      let fechaConteo: Date | undefined;
      if (stock !== undefined) {
        fechaConteo = fila.fecha('Fecha de conteo');
        if (fechaConteo && fechaConteo > hoyDia) {
          fila.error('Fecha de conteo', 'La fecha de conteo no puede ser posterior a hoy');
        }
      } else if (fila.texto('Fecha de conteo', 20, false) !== undefined) {
        fila.error('Stock', 'Indica el stock contado en esa fecha');
      } else if (minimo === undefined) {
        fila.error('Stock', 'Dato obligatorio: el stock contado o el stock mínimo');
      }
      return { fila, material, base, stock, fechaConteo, minimo };
    });
    marcarRepetidos(
      leidas.map((l) => ({
        fila: l.fila,
        codigo:
          l.material && l.base && l.fechaConteo
            ? `${l.material}|${l.base}|${aDia(l.fechaConteo)}`
            : undefined,
      })),
      'Fecha de conteo',
      'Fila repetida: el mismo material, base y fecha de conteo ya está en el archivo',
    );

    const codigosMaterial = [...new Set(leidas.flatMap((l) => (l.material ? [l.material] : [])))];
    const [materiales, bases] = await Promise.all([
      this.prisma.material.findMany({
        where: { codigo: { in: codigosMaterial } },
        select: { id: true, codigo: true, activo: true },
      }),
      this.prisma.base.findMany({ select: { id: true, codigo: true } }),
    ]);
    const materialPorCodigo = new Map(materiales.map((m) => [m.codigo.toUpperCase(), m]));
    const basePorCodigo = new Map(bases.map((b) => [b.codigo.toUpperCase(), b]));

    const [conteos, minimosActuales] = await Promise.all([
      this.prisma.conteoStock.findMany({
        where: { materialId: { in: materiales.map((m) => m.id) }, anuladoEn: null },
        select: { materialId: true, baseId: true, fechaConteo: true, cantidad: true },
      }),
      this.prisma.stockMinimo.findMany({
        where: { materialId: { in: materiales.map((m) => m.id) } },
        select: { materialId: true, baseId: true, minimo: true },
      }),
    ]);
    const conteosRegistrados = new Set(
      conteos.map(
        (c) =>
          `${clavePar(c.materialId, c.baseId)}|${aDia(c.fechaConteo)}|${c.cantidad.toString()}`,
      ),
    );
    const minimoActual = new Map(
      minimosActuales.map((m) => [clavePar(m.materialId, m.baseId), m.minimo]),
    );

    const crear: Prisma.ConteoStockUncheckedCreateInput[] = [];
    const minimos = new Map<
      string,
      { materialId: number; baseId: number; minimo: Prisma.Decimal; fila: number }
    >();
    let sinCambios = 0;
    let soloMinimo = 0;

    for (const l of leidas) {
      const material = l.material ? materialPorCodigo.get(l.material) : undefined;
      if (l.material && !material) {
        l.fila.error('Material', `No existe un material con el código ${l.material}`);
      } else if (material && !material.activo) {
        l.fila.error('Material', `El material ${l.material} está inactivo`);
      }
      const base = l.base ? basePorCodigo.get(l.base) : undefined;
      if (l.base && !base) {
        l.fila.error('Base', `No existe la base ${l.base}: usa CTN, CTL o CTS`);
      } else if (base && !esGlobal(autor) && !autor.baseIds.includes(base.id)) {
        l.fila.error('Base', `No tienes permiso sobre la base ${l.base}`);
      }
      if (l.fila.conErrores || !material || !base) continue;

      const par = clavePar(material.id, base.id);
      let cambia = false;
      if (l.minimo !== undefined) {
        const previo = minimos.get(par);
        if (previo && !previo.minimo.equals(l.minimo)) {
          l.fila.error(
            'Stock mínimo',
            `El stock mínimo de este material y base ya se indicó en la fila ${previo.fila} con otro valor`,
          );
          continue;
        }
        const actual = minimoActual.get(par);
        if (!previo && !(actual && actual.equals(l.minimo))) {
          minimos.set(par, {
            materialId: material.id,
            baseId: base.id,
            minimo: l.minimo,
            fila: l.fila.fila,
          });
          cambia = true;
        }
      }
      if (l.stock !== undefined && l.fechaConteo) {
        const clave = `${par}|${aDia(l.fechaConteo)}|${l.stock.toString()}`;
        if (!conteosRegistrados.has(clave)) {
          crear.push({
            materialId: material.id,
            baseId: base.id,
            cantidad: l.stock,
            fechaConteo: l.fechaConteo,
            registradoPorId: autor.id,
          });
          continue;
        }
      }
      if (cambia) soloMinimo++;
      else sinCambios++;
    }

    const resultado: ResultadoImportacionStock = {
      filas: filas.length,
      nuevas: crear.length,
      existentes: sinCambios + soloMinimo,
      minimos: minimos.size,
      sinCambios,
      errores: errores.sort((a, b) => a.fila - b.fila),
      simulado: simular,
      cargado: false,
    };
    if (simular || errores.length > 0) return resultado;

    const origen = `Importación desde Excel: ${archivo!.originalname}`.slice(0, 300);
    await this.prisma.$transaction(
      async (tx) => {
        const bitacora: EntradaBitacora[] = [];
        for (const data of crear) {
          const conteo = await tx.conteoStock.create({ data, select: seleccionConteo });
          bitacora.push({
            entidad: 'ConteoStock',
            entidadId: conteo.id,
            accion: 'CREAR',
            despues: presentarConteo(conteo),
            motivo: origen,
            usuarioId: autor.id,
          });
        }
        for (const m of minimos.values()) {
          const cambio = await this.cambioMinimo(
            tx,
            m.materialId,
            m.baseId,
            m.minimo,
            autor,
            origen,
          );
          if (cambio) bitacora.push(cambio);
        }
        await this.bitacora.registrarVarios(bitacora, tx);
      },
      { timeout: 120_000, maxWait: 10_000 },
    );
    return { ...resultado, cargado: true };
  }

  // ───────────── Apoyo ─────────────

  private async existencia(materialId: number, baseId: number) {
    const [existencia] = await leerExistencias(this.prisma, {
      materialIds: [materialId],
      baseIds: [baseId],
    });
    return existencia ?? null;
  }

  private async exigirMaterialYBase(materialId: number, baseId: number) {
    const [material, base] = await Promise.all([
      this.prisma.material.findUnique({ where: { id: materialId }, select: { activo: true } }),
      this.prisma.base.findUnique({ where: { id: baseId }, select: { id: true } }),
    ]);
    if (!material) throw new BadRequestException('El material no existe');
    if (!material.activo) throw new BadRequestException('El material está inactivo');
    if (!base) throw new BadRequestException('La base no existe');
  }

  /**
   * Fija (o quita, con `null`) el mínimo de un material en una base y devuelve la entrada de
   * bitácora; `null` si no cambia nada.
   */
  private async cambioMinimo(
    tx: Tx,
    materialId: number,
    baseId: number,
    minimo: Prisma.Decimal | null,
    autor: UsuarioSesion,
    motivo?: string,
  ): Promise<EntradaBitacora | null> {
    const actual = await tx.stockMinimo.findUnique({
      where: { materialId_baseId: { materialId, baseId } },
    });
    const antes = actual?.minimo ?? null;
    if (antes === null ? minimo === null : minimo !== null && antes.equals(minimo)) return null;
    const fila = await tx.stockMinimo.upsert({
      where: { materialId_baseId: { materialId, baseId } },
      create: { materialId, baseId, minimo },
      update: { minimo },
    });
    return {
      entidad: 'StockMinimo',
      entidadId: fila.id,
      accion: actual ? 'EDITAR' : 'CREAR',
      antes: actual ? { materialId, baseId, minimo: antes } : undefined,
      despues: { materialId, baseId, minimo },
      motivo: motivo ?? null,
      usuarioId: autor.id,
    };
  }
}
