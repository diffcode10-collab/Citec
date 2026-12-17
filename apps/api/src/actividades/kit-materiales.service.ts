import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  agruparTanques,
  mismoRango,
  proponerKit,
  rangosSeCruzan,
  textoRangoCapacidad,
  type RangoCapacidad,
} from '@citec/shared';
import { BitacoraService, EntradaBitacora } from '../bitacora/bitacora.service.js';
import {
  ArchivoSubido,
  crearPlantilla,
  leerExcel,
  marcarRepetidos,
  ResultadoImportacion,
} from '../comun/excel.js';
import { UsuarioSesion } from '../comun/sesion.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService, Tx } from '../prisma/prisma.service.js';
import {
  ConsultaKit,
  CrearKitMaterial,
  EditarKitMaterial,
  MENSAJE_CANTIDAD_KIT,
  MENSAJE_RANGO,
} from './esquemas.js';

export const COLUMNAS_KIT_MATERIALES = [
  'Actividad',
  'Capacidad mín (gal)',
  'Capacidad máx (gal)',
  'Material',
  'Cantidad por tanque',
  'Facturable',
  'Activo',
  'Motivo',
] as const;

/**
 * Resultado de importar el kit. Cuenta filas sin error: `nuevas` crean una fila del kit y
 * `existentes` (= `actualizadas` + `sinCambios` + `inactivadas`) coinciden con una que ya existe.
 */
export interface ResultadoImportacionKit extends ResultadoImportacion {
  actualizadas: number;
  sinCambios: number;
  inactivadas: number;
}

const seleccionKit = {
  id: true,
  actividadId: true,
  materialId: true,
  capacidadMinGal: true,
  capacidadMaxGal: true,
  cantidadPorTanque: true,
  facturable: true,
  activo: true,
  creadoEn: true,
  material: {
    select: {
      id: true,
      codigo: true,
      descripcion: true,
      unidad: true,
      facturable: true,
      activo: true,
    },
  },
} as const satisfies Prisma.KitMaterialSelect;

type Cliente = PrismaService | Tx;

/** Rango como texto para el cálculo compartido (los `Decimal` de Prisma viajan como texto). */
const rangoDe = (fila: {
  capacidadMinGal: Prisma.Decimal | null;
  capacidadMaxGal: Prisma.Decimal | null;
}): RangoCapacidad => ({
  capacidadMinGal: fila.capacidadMinGal?.toString() ?? null,
  capacidadMaxGal: fila.capacidadMaxGal?.toString() ?? null,
});

/** Material propuesto por el kit para un servicio, con los datos para mostrarlo. */
export interface MaterialKitPropuesto {
  materialId: number;
  codigo: string;
  descripcion: string;
  unidad: string;
  /** Si el kit lo factura a Solgas; si no, entra como costo de CITEC (no cobrable). */
  facturable: boolean;
  cantidad: Prisma.Decimal;
}

/** Servicio del que se calcula el kit: su actividad y sus tanques. */
export interface ServicioParaKit {
  id: number;
  actividadId: number;
  instalacionId: number;
  tanqueId: number | null;
}

@Injectable()
export class KitMaterialesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly bitacora: BitacoraService,
  ) {}

  // ───────────── Consulta ─────────────

  /**
   * Kit de la actividad: todas sus filas (o solo las activas / inactivas). Con `capacidadGal`,
   * solo las activas cuyo rango cubre esa capacidad (para probar el kit).
   */
  async listar(actividadId: number, filtro: ConsultaKit) {
    await this.exigirActividad(this.prisma, actividadId);
    const filas = await this.prisma.kitMaterial.findMany({
      where: {
        actividadId,
        activo: filtro.capacidadGal ? true : filtro.activo,
        ...(filtro.capacidadGal && {
          AND: [
            { OR: [{ capacidadMinGal: null }, { capacidadMinGal: { lte: filtro.capacidadGal } }] },
            { OR: [{ capacidadMaxGal: null }, { capacidadMaxGal: { gte: filtro.capacidadGal } }] },
          ],
        }),
      },
      select: seleccionKit,
      orderBy: [
        { material: { codigo: 'asc' } },
        { capacidadMinGal: { sort: 'asc', nulls: 'first' } },
        { id: 'asc' },
      ],
    });
    return filas;
  }

  // ───────────── Alta, edición e inactivación ─────────────

  async crear(actividadId: number, datos: CrearKitMaterial, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      await this.exigirActividad(tx, actividadId);
      const material = await tx.material.findUnique({
        where: { id: datos.materialId },
        select: { id: true, activo: true, facturable: true },
      });
      if (!material) throw new BadRequestException('El material indicado no existe');
      if (!material.activo) throw new BadRequestException('El material indicado está inactivo');
      const valores = {
        capacidadMinGal: datos.capacidadMinGal ?? null,
        capacidadMaxGal: datos.capacidadMaxGal ?? null,
      };
      await this.exigirSinCruce(tx, actividadId, material.id, valores);
      const creada = await tx.kitMaterial.create({
        data: {
          actividadId,
          materialId: material.id,
          ...valores,
          cantidadPorTanque: datos.cantidadPorTanque,
          facturable: datos.facturable ?? material.facturable,
        },
        select: seleccionKit,
      });
      await this.bitacora.registrar(
        {
          entidad: 'KitMaterial',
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

  async editar(kitId: number, datos: EditarKitMaterial, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      const antes = await this.leer(tx, kitId);
      const rango = {
        capacidadMinGal:
          datos.capacidadMinGal !== undefined ? datos.capacidadMinGal : antes.capacidadMinGal,
        capacidadMaxGal:
          datos.capacidadMaxGal !== undefined ? datos.capacidadMaxGal : antes.capacidadMaxGal,
      };
      if (rango.capacidadMinGal && rango.capacidadMaxGal?.lt(rango.capacidadMinGal)) {
        throw new BadRequestException(MENSAJE_RANGO);
      }
      if (antes.activo) {
        await this.exigirSinCruce(tx, antes.actividadId, antes.materialId, rango, kitId);
      }
      const despues = await tx.kitMaterial.update({
        where: { id: kitId },
        data: {
          ...rango,
          cantidadPorTanque: datos.cantidadPorTanque,
          facturable: datos.facturable,
        },
        select: seleccionKit,
      });
      await this.bitacora.registrar(
        {
          entidad: 'KitMaterial',
          entidadId: kitId,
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

  /** Nada se borra: la fila se inactiva (o se vuelve a activar) con motivo y queda en la bitácora. */
  async cambiarEstado(kitId: number, activo: boolean, motivo: string, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      const antes = await this.leer(tx, kitId);
      if (antes.activo === activo) {
        throw new ConflictException(
          activo
            ? 'El material ya está activo en el kit'
            : 'El material ya está inactivo en el kit',
        );
      }
      if (activo) {
        if (!antes.material.activo) {
          throw new ConflictException(
            `El material ${antes.material.codigo} está inactivo: actívalo en Materiales antes`,
          );
        }
        await this.exigirSinCruce(tx, antes.actividadId, antes.materialId, antes, kitId);
      }
      const despues = await tx.kitMaterial.update({
        where: { id: kitId },
        data: { activo },
        select: seleccionKit,
      });
      await this.bitacora.registrar(
        {
          entidad: 'KitMaterial',
          entidadId: kitId,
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

  // ───────────── Importación desde Excel ─────────────

  plantilla(): Promise<Buffer> {
    // Fila de ejemplo con datos ficticios.
    return crearPlantilla('Kit de materiales', COLUMNAS_KIT_MATERIALES, [
      'PREVENTIVO',
      0,
      120,
      'MAT-001',
      0.25,
      'No',
      'Sí',
      '',
    ]);
  }

  /**
   * Valida todo el archivo y, si no hay errores ni es simulación, aplica los cambios en una sola
   * transacción. Cada fila se identifica por actividad + material + rango de capacidad: si no hay
   * una fila activa con esa clave se crea; si la hay y cambia la cantidad o «facturable», se
   * actualiza. Con Activo = No la fila se inactiva con el motivo (nada se borra). Un rango nuevo
   * no puede cruzarse con otro activo del mismo material en la actividad.
   */
  async importar(
    archivo: ArchivoSubido | undefined,
    simular: boolean,
    autor: UsuarioSesion,
  ): Promise<ResultadoImportacionKit> {
    const { filas, errores } = await leerExcel(archivo, COLUMNAS_KIT_MATERIALES, {
      opcionales: ['Activo', 'Motivo'],
    });

    const leidas = filas.map((fila) => {
      const actividad = fila.texto('Actividad', 30)?.toUpperCase();
      const material = fila.texto('Material', 40)?.toUpperCase();
      const capacidadMinGal = fila.decimal('Capacidad mín (gal)', 8, 2, false) ?? null;
      const capacidadMaxGal = fila.decimal('Capacidad máx (gal)', 8, 2, false) ?? null;
      if (capacidadMinGal && capacidadMaxGal && capacidadMinGal.gt(capacidadMaxGal)) {
        fila.error('Capacidad máx (gal)', MENSAJE_RANGO);
      }
      const rango = { capacidadMinGal, capacidadMaxGal };
      const textoClaveRango = `${capacidadMinGal?.toString() ?? ''}-${capacidadMaxGal?.toString() ?? ''}`;
      const leida = {
        fila,
        clave: actividad && material ? `${actividad}|${material}|${textoClaveRango}` : undefined,
        actividad,
        material,
        rango,
      };
      if (fila.siNo('Activo', false) === false) {
        // Para inactivar basta la clave: la cantidad y «facturable» no se leen.
        const motivo = fila.texto('Motivo', 200);
        if (motivo !== undefined && motivo.length < 3) {
          fila.error('Motivo', 'El motivo debe tener al menos 3 caracteres');
        }
        return { ...leida, activo: false as const, motivo };
      }
      const cantidadPorTanque = fila.decimal('Cantidad por tanque', 8, 4);
      if (cantidadPorTanque?.lte(0)) fila.error('Cantidad por tanque', MENSAJE_CANTIDAD_KIT);
      return {
        ...leida,
        activo: true as const,
        cantidadPorTanque,
        facturable: fila.siNo('Facturable'),
      };
    });
    marcarRepetidos(
      leidas.map((l) => ({ fila: l.fila, codigo: l.clave })),
      'Material',
      'Fila repetida: la misma actividad, material y rango ya está en el archivo',
    );

    const codigosActividad = [
      ...new Set(leidas.flatMap((l) => (l.actividad ? [l.actividad] : []))),
    ];
    const codigosMaterial = [...new Set(leidas.flatMap((l) => (l.material ? [l.material] : [])))];
    const [actividades, materiales] = await Promise.all([
      this.prisma.actividadPrincipal.findMany({
        where: { codigo: { in: codigosActividad } },
        select: { id: true, codigo: true, activo: true },
      }),
      this.prisma.material.findMany({
        where: { codigo: { in: codigosMaterial } },
        select: { id: true, codigo: true, activo: true },
      }),
    ]);
    const actividadPorCodigo = new Map(actividades.map((a) => [a.codigo.toUpperCase(), a]));
    const materialPorCodigo = new Map(materiales.map((m) => [m.codigo.toUpperCase(), m]));

    const existentes = await this.prisma.kitMaterial.findMany({
      where: {
        actividadId: { in: actividades.map((a) => a.id) },
        materialId: { in: materiales.map((m) => m.id) },
      },
      select: {
        id: true,
        actividadId: true,
        materialId: true,
        capacidadMinGal: true,
        capacidadMaxGal: true,
        cantidadPorTanque: true,
        facturable: true,
        activo: true,
      },
      orderBy: { id: 'asc' },
    });
    const filasPorPar = new Map<string, typeof existentes>();
    for (const k of existentes) {
      const par = `${k.actividadId}|${k.materialId}`;
      filasPorPar.set(par, [...(filasPorPar.get(par) ?? []), k]);
    }

    type Leida = (typeof leidas)[number];
    const crear: { leida: Leida; data: Prisma.KitMaterialUncheckedCreateInput }[] = [];
    const editar: { id: number; data: Prisma.KitMaterialUpdateInput }[] = [];
    const inactivar: { id: number; motivo: string }[] = [];
    let sinCambios = 0;

    for (const l of leidas) {
      const actividad = l.actividad ? actividadPorCodigo.get(l.actividad) : undefined;
      if (l.actividad && !actividad) {
        l.fila.error('Actividad', `No existe una actividad con el código ${l.actividad}`);
      } else if (actividad && !actividad.activo && l.activo) {
        l.fila.error('Actividad', `La actividad ${l.actividad} está inactiva`);
      }
      const material = l.material ? materialPorCodigo.get(l.material) : undefined;
      if (l.material && !material) {
        l.fila.error('Material', `No existe un material con el código ${l.material}`);
      } else if (material && !material.activo && l.activo) {
        l.fila.error('Material', `El material ${l.material} está inactivo`);
      }
      if (l.fila.conErrores || !actividad || !material) continue;

      const delPar = filasPorPar.get(`${actividad.id}|${material.id}`) ?? [];
      const conClave = delPar.filter((k) => mismoRango(rangoDe(k), rangoDe(l.rango)));
      const activas = conClave.filter((k) => k.activo);
      if (activas.length > 1) {
        l.fila.error(
          'Material',
          'El kit tiene más de una fila activa con este material y rango; ' +
            'corrígelo en Maestros antes de importar',
        );
        continue;
      }
      const vigente = activas[0];

      if (!l.activo) {
        if (vigente) inactivar.push({ id: vigente.id, motivo: l.motivo! });
        else if (conClave.length > 0)
          sinCambios++; // ya estaba inactiva
        else {
          l.fila.error('Activo', 'El kit de la actividad no tiene este material en ese rango');
        }
        continue;
      }
      if (!vigente) {
        crear.push({
          leida: l,
          data: {
            actividadId: actividad.id,
            materialId: material.id,
            ...l.rango,
            cantidadPorTanque: l.cantidadPorTanque!,
            facturable: l.facturable!,
          },
        });
      } else if (
        !vigente.cantidadPorTanque.equals(l.cantidadPorTanque!) ||
        vigente.facturable !== l.facturable
      ) {
        editar.push({
          id: vigente.id,
          data: { cantidadPorTanque: l.cantidadPorTanque!, facturable: l.facturable! },
        });
      } else {
        sinCambios++;
      }
    }

    // Los rangos nuevos no pueden cruzarse con los que quedan activos (los que no se inactivan en
    // esta misma carga) ni entre sí, para un mismo material de la actividad.
    const seInactivan = new Set(inactivar.map((i) => i.id));
    for (const [indice, nueva] of crear.entries()) {
      const { actividadId, materialId } = nueva.data;
      const rango = rangoDe(nueva.leida.rango);
      const existente = (filasPorPar.get(`${actividadId}|${materialId}`) ?? []).find(
        (k) => k.activo && !seInactivan.has(k.id) && rangosSeCruzan(rangoDe(k), rango),
      );
      if (existente) {
        nueva.leida.fila.error(
          'Capacidad mín (gal)',
          `El rango se cruza con otro del kit para este material (${textoRangoCapacidad(rangoDe(existente))}); ` +
            'corrige el rango o inactiva el otro en la misma carga (Activo = No)',
        );
        continue;
      }
      const anterior = crear
        .slice(0, indice)
        .find(
          (otra) =>
            otra.data.actividadId === actividadId &&
            otra.data.materialId === materialId &&
            rangosSeCruzan(rangoDe(otra.leida.rango), rango),
        );
      if (anterior) {
        nueva.leida.fila.error(
          'Capacidad mín (gal)',
          `El rango se cruza con el de la fila ${anterior.leida.fila.fila} (mismo material y actividad)`,
        );
      }
    }
    const nuevas = crear.filter((c) => !c.leida.fila.conErrores);

    const resultado: ResultadoImportacionKit = {
      filas: filas.length,
      nuevas: nuevas.length,
      existentes: editar.length + sinCambios + inactivar.length,
      actualizadas: editar.length,
      sinCambios,
      inactivadas: inactivar.length,
      errores: errores.sort((a, b) => a.fila - b.fila),
      simulado: simular,
      cargado: false,
    };
    if (simular || errores.length > 0) return resultado;

    const origen = `Importación desde Excel: ${archivo!.originalname}`;
    await this.prisma.$transaction(
      async (tx) => {
        // Mismo formato de bitácora que crear, editar y cambiarEstado.
        const bitacora: EntradaBitacora[] = [];
        const registro = { entidad: 'KitMaterial', usuarioId: autor.id };
        for (const { data } of nuevas) {
          const creada = await tx.kitMaterial.create({ data, select: seleccionKit });
          bitacora.push({
            ...registro,
            entidadId: creada.id,
            accion: 'CREAR',
            despues: creada,
            motivo: origen.slice(0, 300),
          });
        }
        for (const { id, data } of editar) {
          const antes = await tx.kitMaterial.findUniqueOrThrow({
            where: { id },
            select: seleccionKit,
          });
          const despues = await tx.kitMaterial.update({
            where: { id },
            data,
            select: seleccionKit,
          });
          bitacora.push({
            ...registro,
            entidadId: id,
            accion: 'EDITAR',
            antes,
            despues,
            motivo: origen.slice(0, 300),
          });
        }
        for (const { id, motivo } of inactivar) {
          await tx.kitMaterial.update({ where: { id }, data: { activo: false } });
          bitacora.push({
            ...registro,
            entidadId: id,
            accion: 'INACTIVAR',
            antes: { activo: true },
            despues: { activo: false },
            motivo: `${motivo} · ${origen}`.slice(0, 300),
          });
        }
        await this.bitacora.registrarVarios(bitacora, tx);
      },
      { timeout: 120_000, maxWait: 10_000 },
    );
    return { ...resultado, cargado: true };
  }

  // ───────────── Propuesta para los servicios (ficha y requerimiento) ─────────────

  /**
   * Materiales del kit para cada servicio, según su actividad y sus tanques (el tanque del
   * servicio o, si no lo indica, los tanques activos de la instalación): cantidad por tanque ×
   * tanques de cada rango (ver `proponerKit`). Solo filas activas de materiales activos. En pocas
   * consultas, para muchos servicios a la vez (requerimiento de materiales).
   */
  async proponerParaServicios(
    db: Cliente,
    servicios: readonly ServicioParaKit[],
  ): Promise<Map<number, MaterialKitPropuesto[]>> {
    const resultado = new Map<number, MaterialKitPropuesto[]>();
    if (servicios.length === 0) return resultado;
    const actividadIds = [...new Set(servicios.map((s) => s.actividadId))];
    // Consultas en serie: dentro de una transacción hay una sola conexión.
    const filas = await db.kitMaterial.findMany({
      where: { actividadId: { in: actividadIds }, activo: true, material: { activo: true } },
      select: seleccionKit,
      orderBy: [{ material: { codigo: 'asc' } }, { id: 'asc' }],
    });
    if (filas.length === 0) {
      for (const s of servicios) resultado.set(s.id, []);
      return resultado;
    }
    const tanqueIds = servicios.flatMap((s) => (s.tanqueId !== null ? [s.tanqueId] : []));
    const instalacionIds = [
      ...new Set(servicios.filter((s) => s.tanqueId === null).map((s) => s.instalacionId)),
    ];
    const tanques = await db.tanque.findMany({
      where: {
        OR: [{ id: { in: tanqueIds } }, { instalacionId: { in: instalacionIds }, activo: true }],
      },
      select: { id: true, instalacionId: true, capacidadGal: true, activo: true },
    });

    const porActividad = new Map<number, typeof filas>();
    for (const f of filas)
      porActividad.set(f.actividadId, [...(porActividad.get(f.actividadId) ?? []), f]);
    const material = new Map(filas.map((f) => [f.materialId, f.material]));

    for (const servicio of servicios) {
      const delKit = porActividad.get(servicio.actividadId) ?? [];
      if (delKit.length === 0) {
        resultado.set(servicio.id, []);
        continue;
      }
      const capacidades = (
        servicio.tanqueId !== null
          ? tanques.filter((t) => t.id === servicio.tanqueId)
          : tanques.filter((t) => t.instalacionId === servicio.instalacionId && t.activo)
      ).map((t) => t.capacidadGal.toString());
      const propuesta = proponerKit(
        delKit.map((f) => ({
          materialId: f.materialId,
          ...rangoDe(f),
          cantidadPorTanque: f.cantidadPorTanque.toString(),
          facturable: f.facturable,
        })),
        agruparTanques(capacidades),
      );
      resultado.set(
        servicio.id,
        propuesta.map((p) => {
          const m = material.get(p.materialId)!;
          return {
            materialId: p.materialId,
            codigo: m.codigo,
            descripcion: m.descripcion,
            unidad: m.unidad,
            facturable: p.facturable,
            cantidad: new Prisma.Decimal(p.cantidad.toString()),
          };
        }),
      );
    }
    return resultado;
  }

  // ───────────── Apoyo ─────────────

  private async exigirActividad(db: Cliente, actividadId: number) {
    const actividad = await db.actividadPrincipal.findUnique({
      where: { id: actividadId },
      select: { id: true },
    });
    if (!actividad) throw new NotFoundException('No se encontró la actividad');
  }

  private async leer(db: Cliente, kitId: number) {
    const fila = await db.kitMaterial.findUnique({ where: { id: kitId }, select: seleccionKit });
    if (!fila) throw new NotFoundException('No se encontró el material del kit');
    return fila;
  }

  /** Un material no puede tener dos rangos activos que se cruzan en el kit de la actividad. */
  private async exigirSinCruce(
    tx: Tx,
    actividadId: number,
    materialId: number,
    rango: { capacidadMinGal: Prisma.Decimal | null; capacidadMaxGal: Prisma.Decimal | null },
    excepto?: number,
  ) {
    const otras = await tx.kitMaterial.findMany({
      where: { actividadId, materialId, activo: true, ...(excepto && { id: { not: excepto } }) },
      select: { capacidadMinGal: true, capacidadMaxGal: true },
    });
    const cruce = otras.find((o) => rangosSeCruzan(rangoDe(o), rangoDe(rango)));
    if (cruce) {
      throw new ConflictException(
        `El material ya está en el kit de la actividad para ${textoRangoCapacidad(rangoDe(cruce))}: ` +
          'los rangos del mismo material no pueden cruzarse',
      );
    }
  }
}
