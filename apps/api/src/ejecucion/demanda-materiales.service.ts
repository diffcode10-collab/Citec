import { Injectable } from '@nestjs/common';
import {
  bloqueDeSeccion,
  kitPorSumar,
  lineaPideGrua,
  type MaterialDePlan,
  repartirStock,
} from '@citec/shared';
import { KitMaterialesService } from '../actividades/kit-materiales.service.js';
import { exigirBase, filtroBase, UsuarioSesion } from '../comun/sesion.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService, Tx } from '../prisma/prisma.service.js';
import { DIAS_VIGENTES } from '../programacion/resumen.js';
import { leerExistencias } from '../stock/stock.service.js';
import { aDia, hoy } from '../tarifario/utiles.js';

/**
 * De dónde sale la cantidad de un servicio: los suministros de su ficha (la última versión,
 * aunque siga en borrador: REQ-141) o el kit de materiales de su actividad y tanques (REQ-063).
 */
export type OrigenRequerimiento = 'FICHA' | 'KIT';

export interface ServicioRequerimiento {
  servicioId: number;
  /** Código de acta de Solgas: identifica al servicio. */
  codigoActa: string;
  /** N.° de instalación. */
  instalacion: string;
  /** Nombre de la instalación (razón social). */
  razonSocial: string;
  baseId: number;
  base: string;
  /** Primer día programado del servicio dentro del rango (REQ-057). */
  fechaProgramada: string | null;
  /** Días programados del servicio dentro del rango (`AAAA-MM-DD`). */
  dias: string[];
  /** Versión de la que salen los suministros (`null` si no tiene ninguna). */
  versionNumero: number | null;
  /** REQ-141: esa versión todavía no se cierra; puede cambiar. */
  borrador: boolean;
  origen: OrigenRequerimiento;
  /** Lo que aún falta llevar: lo requerido menos lo que ya salió del almacén (REQ-116). */
  cantidad: Prisma.Decimal;
  /** Parte de lo requerido que el almacén ya le entregó. */
  entregado: Prisma.Decimal;
}

export interface ItemRequerimiento {
  materialId: number | null;
  codigo: string | null;
  descripcion: string;
  unidad: string | null;
  cantidadTotal: Prisma.Decimal;
  /** Parte de `cantidadTotal` que viene del kit de materiales (REQ-063). */
  cantidadKit: Prisma.Decimal;
  servicios: ServicioRequerimiento[];
  /**
   * Stock vigente sumado de las bases que piden el material (REQ-067); `null` si ninguna lo contó
   * o si la línea no tiene material.
   */
  stockBase: Prisma.Decimal | null;
  /** Suma de los faltantes de cada base; `null` si la línea no tiene material. */
  faltante: Prisma.Decimal | null;
  /** Faltante × costo vigente en USD; `null` si falta y el material no tiene precio. */
  valorFaltanteUsd: Prisma.Decimal | null;
  /** Hay que pedirlo: falta en alguna base o su saldo queda bajo el mínimo. */
  solicitar: boolean;
  /** Comparación con el stock de cada base que pide el material. */
  porBase: StockBaseRequerimiento[];
}

/** Actividad o facilidad de las fichas que alguien tiene que atender (REQ-141). */
export interface ActividadRequerida {
  descripcion: string;
  unidad: string | null;
  /** Bloque de la ficha: «Actividades» o «Facilidades y otras actividades». */
  bloque: string;
  /** REQ-147: qué se contrata a un tercero (CUARTA, EMPRESA o GRUA), si es el caso. */
  tipoContratacion: string | null;
  cantidadTotal: Prisma.Decimal;
  servicios: (Omit<ServicioRequerimiento, 'origen' | 'entregado'> & {
    /** Descripción adicional de la línea. */
    detalle: string | null;
    /** Solo si pide grúa: si ya se contrató. */
    gruaContratada: boolean | null;
  })[];
}

/** Lo requerido de un material en una base frente a su stock (REQ-067). */
export interface StockBaseRequerimiento {
  baseId: number;
  base: string;
  requerido: Prisma.Decimal;
  /** Stock vigente (último conteo); `null` si la base nunca contó el material. */
  stock: Prisma.Decimal | null;
  fechaConteo: string | null;
  minimo: Prisma.Decimal | null;
  faltante: Prisma.Decimal;
  valorFaltanteUsd: Prisma.Decimal | null;
  bajoMinimo: boolean;
  solicitar: boolean;
}

/** Material de un servicio que no alcanza con el stock de su base (REQ-113). */
export interface MaterialFaltante {
  materialId: number;
  codigo: string | null;
  descripcion: string;
  unidad: string | null;
  requerido: Prisma.Decimal;
  falta: Prisma.Decimal;
}

/**
 * Material de un servicio programado: completo, con faltantes o sin lista (ni ficha ni
 * kit). `porVerificar` son las líneas escritas a mano, que no tienen stock con qué compararse.
 */
export interface MaterialDeServicio {
  servicioId: number;
  estado: 'COMPLETO' | 'FALTA' | 'SIN_LISTA';
  faltantes: MaterialFaltante[];
  porVerificar: string[];
}

const aPrisma = (valor: { toString(): string }) => new Prisma.Decimal(valor.toString());

/** Ordena los servicios sin día después de todos los demás. */
const SIN_FECHA = '9999-12-31';

const normalizar = (texto: string) =>
  texto.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();

/**
 * Lo que el almacén entregó a cada servicio, neto de devoluciones (REQ-116). La clave es
 * `servicioId|materialId`.
 */
export async function entregadoPorServicio(
  db: PrismaService | Tx,
  servicioIds: number[],
): Promise<Map<string, Prisma.Decimal>> {
  const filas = await db.movimientoStock.groupBy({
    by: ['servicioId', 'materialId', 'tipo'],
    where: { servicioId: { in: servicioIds }, anuladoEn: null },
    _sum: { cantidad: true },
  });
  const neto = new Map<string, Prisma.Decimal>();
  for (const { servicioId, materialId, tipo, _sum } of filas) {
    const clave = `${servicioId}|${materialId}`;
    const cantidad = _sum.cantidad ?? new Prisma.Decimal(0);
    neto.set(
      clave,
      (neto.get(clave) ?? new Prisma.Decimal(0)).add(tipo === 'SALIDA' ? cantidad : cantidad.neg()),
    );
  }
  return neto;
}

/**
 * Qué materiales piden los servicios programados. Lo usan el requerimiento, la nota diaria y su
 * PDF; no conoce precios.
 */
@Injectable()
export class DemandaMaterialesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly kit: KitMaterialesService,
  ) {}

  /**
   * Materiales por servicio en el rango; ver `RequerimientoMaterialesService.calcular`. Las
   * cantidades son lo que falta entregar: lo que ya salió para el servicio (REQ-116) también
   * bajó del stock y no se pide dos veces. Con `sinProgramar` suma los servicios que tienen ficha
   * pero aún no tienen fecha (REQ-141), al final del reparto. Con `servicioIds`, solo esos servicios, en cualquier
   * estado y sin mirar sus días.
   */
  async calcular(
    filtro:
      | { baseId?: number; desde: Date; hasta: Date; sinProgramar?: boolean }
      | { servicioIds: number[] },
    usuario: UsuarioSesion,
  ): Promise<{
    servicios: { id: number; codigoActa: string; razonSocial: string; dias: string[] }[];
    sinValorizacion: number;
    items: ItemRequerimiento[];
    actividades: ActividadRequerida[];
  }> {
    const elegidos = 'servicioIds' in filtro;
    if (!elegidos && filtro.baseId !== undefined) exigirBase(usuario, filtro.baseId);
    const enRango = elegidos ? {} : { fecha: { gte: filtro.desde, lte: filtro.hasta } };
    const conDiaEnRango = { dias: { some: { ...enRango, estado: { in: DIAS_VIGENTES } } } };
    const encontrados = await this.prisma.servicio.findMany({
      where: {
        ...filtroBase(usuario),
        ...(elegidos
          ? { id: { in: filtro.servicioIds } }
          : {
              // Sin base pedida, manda el filtro del usuario: un `undefined` lo pisaría.
              ...(filtro.baseId !== undefined && { baseId: filtro.baseId }),
              ...(filtro.sinProgramar
                ? {
                    OR: [
                      conDiaEnRango,
                      {
                        dias: { none: { estado: { in: DIAS_VIGENTES } } },
                        versiones: { some: {} },
                      },
                    ],
                  }
                : conDiaEnRango),
              anuladoEn: null,
              // REQ-084: un servicio ya ejecutado no pide materiales; lo que no se llegó a pedir
              // sobra.
              estado: { notIn: ['CANCELADO', 'EJECUTADO'] },
              culminadoEn: null,
            }),
      },
      select: {
        id: true,
        codigoActa: true,
        actividadId: true,
        instalacionId: true,
        tanqueId: true,
        grua: { select: { contratadaEn: true } },
        dias: {
          where: { ...enRango, estado: { in: DIAS_VIGENTES } },
          orderBy: { fecha: 'asc' },
          select: { fecha: true, horaInicio: true },
        },
        instalacion: { select: { numero: true, razonSocial: true } },
        baseId: true,
        base: { select: { codigo: true } },
        versiones: {
          orderBy: { numero: 'desc' },
          take: 1,
          select: {
            numero: true,
            cerradoEn: true,
            lineas: {
              where: {
                seccion: { not: 'MANO_OBRA' },
                // Lo que ya se marcó como no realizado o ya se gastó en un día no se pide.
                ...(!elegidos && {
                  gastoDiaId: null,
                  OR: [{ realizada: null }, { realizada: true }],
                }),
              },
              orderBy: [{ orden: 'asc' }, { id: 'asc' }],
              select: {
                seccion: true,
                tipoContratacion: true,
                detalle: true,
                materialId: true,
                descripcion: true,
                unidad: true,
                cantidad: true,
                material: { select: { codigo: true, descripcion: true, unidad: true } },
              },
            },
          },
        },
      },
    });

    // Por el primer día en el rango (un servicio de varios días puede empezar antes).
    // El mismo orden reparte el stock (REQ-113): a igual día, por hora; sin hora, al final.
    const servicios = encontrados
      .map((s) => ({
        ...s,
        horaInicio: s.dias[0]?.horaInicio ?? '99:99',
        dias: s.dias.map((d) => aDia(d.fecha)),
      }))
      .sort(
        (a, b) =>
          // Sin fecha, al final: el stock se reparte primero entre lo ya programado.
          (a.dias[0] ?? SIN_FECHA).localeCompare(b.dias[0] ?? SIN_FECHA) ||
          a.horaInicio.localeCompare(b.horaInicio) ||
          a.id - b.id,
      );

    const kits = await this.kit.proponerParaServicios(this.prisma, servicios);
    // Lo aceptado ya está en las líneas de la última versión; lo descartado no se vuelve a sumar.
    const revisadas = await this.prisma.sugerenciaMaterial.findMany({
      where: {
        aceptada: { not: null },
        version: { servicioId: { in: servicios.map((s) => s.id) } },
      },
      select: { materialId: true, version: { select: { servicioId: true } } },
    });
    const revisadosPorServicio = new Map<number, Set<number>>();
    for (const r of revisadas) {
      const conjunto = revisadosPorServicio.get(r.version.servicioId) ?? new Set<number>();
      conjunto.add(r.materialId);
      revisadosPorServicio.set(r.version.servicioId, conjunto);
    }

    const aporteDe = (servicio: (typeof servicios)[number], cantidad: Prisma.Decimal) => ({
      servicioId: servicio.id,
      codigoActa: servicio.codigoActa,
      instalacion: servicio.instalacion.numero,
      razonSocial: servicio.instalacion.razonSocial,
      baseId: servicio.baseId,
      base: servicio.base.codigo,
      fechaProgramada: servicio.dias[0] ?? null,
      dias: servicio.dias,
      versionNumero: servicio.versiones[0]?.numero ?? null,
      borrador: servicio.versiones[0]?.cerradoEn === null,
      cantidad,
    });

    const grupos = new Map<string, ItemRequerimiento>();
    const sumar = (
      servicio: (typeof servicios)[number],
      material: {
        materialId: number | null;
        codigo: string | null;
        descripcion: string;
        unidad: string | null;
      },
      cantidad: Prisma.Decimal,
      origen: OrigenRequerimiento,
    ) => {
      const clave = material.materialId
        ? `M:${material.materialId}:${normalizar(material.unidad ?? '')}`
        : `D:${normalizar(material.descripcion)}:${normalizar(material.unidad ?? '')}`;
      let item = grupos.get(clave);
      if (!item) {
        item = {
          ...material,
          cantidadTotal: new Prisma.Decimal(0),
          cantidadKit: new Prisma.Decimal(0),
          servicios: [],
          stockBase: null,
          faltante: null,
          valorFaltanteUsd: null,
          solicitar: false,
          porBase: [],
        };
        grupos.set(clave, item);
      }
      item.cantidadTotal = item.cantidadTotal.add(cantidad);
      if (origen === 'KIT') item.cantidadKit = item.cantidadKit.add(cantidad);
      const previo = item.servicios.find(
        (s) => s.servicioId === servicio.id && s.origen === origen,
      );
      if (previo) {
        previo.cantidad = previo.cantidad.add(cantidad);
        return;
      }
      item.servicios.push({
        ...aporteDe(servicio, cantidad),
        origen,
        entregado: new Prisma.Decimal(0),
      });
    };

    const actividades = new Map<string, ActividadRequerida>();
    const sumarActividad = (
      servicio: (typeof servicios)[number],
      linea: (typeof servicios)[number]['versiones'][number]['lineas'][number],
    ) => {
      const bloque = bloqueDeSeccion(linea.seccion).nombre;
      const { tipoContratacion } = linea;
      const clave = [bloque, linea.descripcion, linea.unidad ?? '', tipoContratacion ?? '']
        .map(normalizar)
        .join('|');
      let actividad = actividades.get(clave);
      if (!actividad) {
        actividad = {
          descripcion: linea.descripcion,
          unidad: linea.unidad,
          bloque,
          tipoContratacion,
          cantidadTotal: new Prisma.Decimal(0),
          servicios: [],
        };
        actividades.set(clave, actividad);
      }
      actividad.cantidadTotal = actividad.cantidadTotal.add(linea.cantidad);
      const previo = actividad.servicios.find((s) => s.servicioId === servicio.id);
      if (previo) {
        previo.cantidad = previo.cantidad.add(linea.cantidad);
        previo.detalle = [previo.detalle, linea.detalle].filter(Boolean).join(' · ') || null;
        return;
      }
      actividad.servicios.push({
        ...aporteDe(servicio, linea.cantidad),
        detalle: linea.detalle,
        gruaContratada: lineaPideGrua(linea) ? servicio.grua?.contratadaEn != null : null,
      });
    };

    let sinValorizacion = 0;
    for (const servicio of servicios) {
      const version = servicio.versiones[0];
      if (!version) sinValorizacion++;
      const lineas = (version?.lineas ?? []).filter((l) => l.seccion === 'SUMINISTRO');
      for (const linea of version?.lineas ?? []) {
        if (linea.seccion !== 'SUMINISTRO') sumarActividad(servicio, linea);
      }
      for (const linea of lineas) {
        sumar(
          servicio,
          {
            materialId: linea.materialId,
            codigo: linea.material?.codigo ?? null,
            descripcion: linea.material?.descripcion ?? linea.descripcion,
            unidad: linea.unidad ?? linea.material?.unidad ?? null,
          },
          linea.cantidad,
          'FICHA',
        );
      }
      const enFicha = new Set(lineas.flatMap((l) => (l.materialId ? [l.materialId] : [])));
      const delKit = kitPorSumar(
        kits.get(servicio.id) ?? [],
        enFicha,
        revisadosPorServicio.get(servicio.id) ?? new Set(),
      );
      for (const material of delKit) {
        sumar(
          servicio,
          {
            materialId: material.materialId,
            codigo: material.codigo,
            descripcion: material.descripcion,
            unidad: material.unidad,
          },
          material.cantidad,
          'KIT',
        );
      }
    }

    await this.descontarEntregado(
      [...grupos.values()],
      servicios.map((s) => s.id),
    );

    const items = [...grupos.values()].sort(
      (a, b) =>
        a.descripcion.localeCompare(b.descripcion, 'es') ||
        (a.unidad ?? '').localeCompare(b.unidad ?? '', 'es'),
    );
    return {
      servicios: servicios.map((s) => ({
        id: s.id,
        codigoActa: s.codigoActa,
        razonSocial: s.instalacion.razonSocial,
        dias: s.dias,
      })),
      sinValorizacion,
      items,
      actividades: [...actividades.values()].sort(
        (a, b) =>
          a.bloque.localeCompare(b.bloque, 'es') ||
          a.descripcion.localeCompare(b.descripcion, 'es'),
      ),
    };
  }

  /** REQ-116: pasa de `cantidad` a `entregado` lo que el almacén ya sacó para cada servicio. */
  private async descontarEntregado(items: ItemRequerimiento[], servicioIds: number[]) {
    const entregado = await entregadoPorServicio(this.prisma, servicioIds);
    if (entregado.size === 0) return;
    for (const item of items) {
      if (item.materialId === null) continue;
      for (const servicio of item.servicios) {
        const clave = `${servicio.servicioId}|${item.materialId}`;
        const queda = entregado.get(clave);
        if (!queda || queda.lte(0)) continue;
        const cubierto = Prisma.Decimal.min(queda, servicio.cantidad);
        entregado.set(clave, queda.sub(cubierto));
        servicio.entregado = cubierto;
        servicio.cantidad = servicio.cantidad.sub(cubierto);
        item.cantidadTotal = item.cantidadTotal.sub(cubierto);
        if (servicio.origen === 'KIT') item.cantidadKit = item.cantidadKit.sub(cubierto);
      }
    }
  }

  /**
   * REQ-113: a qué servicios del día les alcanza el material de la base. Empieza a repartir desde
   * hoy: lo que usan los servicios de los días anteriores ya no está para este día.
   */
  async delDia(baseId: number, fecha: Date, usuario: UsuarioSesion): Promise<MaterialDeServicio[]> {
    const inicio = hoy();
    const desde = fecha > inicio ? inicio : fecha;
    const demanda = await this.calcular({ baseId, desde, hasta: fecha }, usuario);
    const dia = aDia(fecha);
    const delDia = new Set(demanda.servicios.filter((s) => s.dias.includes(dia)).map((s) => s.id));
    return (await this.repartir(demanda)).filter((s) => delDia.has(s.servicioId));
  }

  /**
   * REQ-127: lo que necesita el plan semanal para comparar cada servicio por programar con el
   * stock. `stock` es lo que queda libre después de atender lo ya programado desde hoy hasta
   * `hasta`; un material que la base nunca contó no aparece.
   */
  async paraPlan(
    { baseId, servicioIds, hasta }: { baseId: number; servicioIds: number[]; hasta: Date },
    usuario: UsuarioSesion,
  ): Promise<{ materiales: Map<number, MaterialDePlan[]>; stock: Map<number, string> }> {
    const materiales = new Map<number, MaterialDePlan[]>();
    if (servicioIds.length === 0) return { materiales, stock: new Map() };
    const [porProgramar, programado] = await Promise.all([
      this.calcular({ servicioIds }, usuario),
      this.calcular({ baseId, desde: hoy(), hasta }, usuario),
    ]);
    for (const { materialId, descripcion, unidad, servicios } of porProgramar.items) {
      for (const { servicioId, cantidad } of servicios) {
        materiales.set(servicioId, [
          ...(materiales.get(servicioId) ?? []),
          { materialId, descripcion, unidad, cantidad: cantidad.toString() },
        ]);
      }
    }
    const materialIds = porProgramar.items.flatMap((i) => (i.materialId ? [i.materialId] : []));
    const comprometido = new Map<number, Prisma.Decimal>();
    for (const { materialId, cantidadTotal } of programado.items) {
      if (materialId === null) continue;
      comprometido.set(materialId, cantidadTotal.add(comprometido.get(materialId) ?? 0));
    }
    const existencias = materialIds.length
      ? await leerExistencias(this.prisma, { materialIds, baseIds: [baseId] })
      : [];
    const stock = new Map(
      existencias.flatMap(({ materialId, stock: hay }) =>
        hay === null
          ? []
          : [
              [
                materialId,
                Prisma.Decimal.max(0, hay.sub(comprometido.get(materialId) ?? 0)).toString(),
              ] as const,
            ],
      ),
    );
    return { materiales, stock };
  }

  /**
   * Reparte el stock de cada base entre los servicios en el orden de la programación: el primero
   * toma lo que necesita y el siguiente, lo que queda. Nada se cuenta dos veces.
   */
  async repartir({
    servicios,
    items,
  }: {
    servicios: { id: number }[];
    items: ItemRequerimiento[];
  }): Promise<MaterialDeServicio[]> {
    const resultado = new Map<number, MaterialDeServicio>(
      servicios.map(({ id }) => [
        id,
        { servicioId: id, estado: 'SIN_LISTA', faltantes: [], porVerificar: [] },
      ]),
    );
    const materialIds = [...new Set(items.flatMap((i) => (i.materialId ? [i.materialId] : [])))];
    const baseIds = [...new Set(items.flatMap((i) => i.servicios.map((s) => s.baseId)))];
    const existencias = materialIds.length
      ? await leerExistencias(this.prisma, { materialIds, baseIds })
      : [];
    const saldo = new Map(
      existencias.map((e) => [`${e.materialId}|${e.baseId}`, e.stock?.toString() ?? '0']),
    );
    for (const item of items) {
      for (const { servicioId } of item.servicios) {
        const servicio = resultado.get(servicioId)!;
        if (servicio.estado === 'SIN_LISTA') servicio.estado = 'COMPLETO';
        if (item.materialId === null) servicio.porVerificar.push(item.descripcion);
      }
      if (item.materialId === null) continue;
      for (const baseId of new Set(item.servicios.map((s) => s.baseId))) {
        // El mismo material puede venir en otra unidad: sigue con lo que quedó.
        const clave = `${item.materialId}|${baseId}`;
        const reparto = repartirStock(
          saldo.get(clave) ?? '0',
          item.servicios
            .filter((s) => s.baseId === baseId)
            .map((s) => ({ servicioId: s.servicioId, cantidad: s.cantidad.toString() })),
        );
        saldo.set(clave, reparto.saldo.toString());
        for (const { servicioId, cantidad, falta } of reparto.demandas) {
          if (falta.isZero()) continue;
          const servicio = resultado.get(servicioId)!;
          servicio.estado = 'FALTA';
          servicio.faltantes.push({
            materialId: item.materialId,
            codigo: item.codigo,
            descripcion: item.descripcion,
            unidad: item.unidad,
            requerido: aPrisma(cantidad),
            falta: aPrisma(falta),
          });
        }
      }
    }
    return [...resultado.values()];
  }
}
