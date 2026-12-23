import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { z } from 'zod';
import { BitacoraService } from '../bitacora/bitacora.service.js';
import { noSePuedeEliminar, textoUsos, traducirErrorDeReferencia } from '../comun/eliminar.js';
import { UsuarioSesion } from '../comun/sesion.js';
import { Prisma } from '../generated/prisma/client.js';
import type { TarifaPartidaModel } from '../generated/prisma/models.js';
import { PrismaService, Tx } from '../prisma/prisma.service.js';
import {
  ArchivoSubido,
  crearPlantilla,
  leerExcel,
  marcarRepetidos,
  ResultadoImportacion,
} from '../comun/excel.js';
import {
  aDia,
  booleanoConsulta,
  capacidad,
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
} from './utiles.js';

const codigo = z
  .string({ error: 'Indica el código' })
  .trim()
  .min(1, 'Indica el código')
  .max(30)
  .transform((v) => v.toUpperCase());

export const nuevaTarifa = z.object({
  monto: dinero(),
  moneda: moneda.default('USD'),
  vigenteDesde: fechaDia,
  referencia: z.string().trim().max(160).nullish(),
});
export type NuevaTarifa = z.infer<typeof nuevaTarifa>;

/**
 * Corrección de una vigencia ya registrada (REQ-062): monto, moneda, fecha de inicio o
 * referencia mal cargados. Estricto: el fin de la vigencia no se envía, lo fija la siguiente.
 */
export const correccionTarifa = z.strictObject(
  {
    monto: dinero().optional(),
    moneda: moneda.optional(),
    vigenteDesde: fechaDia.optional(),
    referencia: z
      .string()
      .trim()
      .max(160)
      .nullish()
      .transform((v) => (v === '' ? null : v)),
    motivo: motivoObligatorio,
  },
  {
    error:
      'Solo se pueden corregir el monto, la moneda, la fecha de inicio y la referencia, ' +
      'con el motivo',
  },
);
export type CorreccionTarifa = z.infer<typeof correccionTarifa>;

const camposPartida = {
  codigo,
  descripcion: z.string({ error: 'Indica la descripción' }).trim().min(3).max(400),
  unidad: z.string({ error: 'Indica la unidad' }).trim().min(1).max(20),
  capacidadMinGal: capacidad().nullish(),
  capacidadMaxGal: capacidad().nullish(),
  contractual: z.boolean().default(true),
  /** Frase con que la partida entra en las conclusiones del informe del acta (REQ-099). */
  fraseConclusion: z
    .string()
    .trim()
    .max(300, 'Máximo 300 caracteres')
    .nullish()
    .transform((v) => (v === undefined ? undefined : v || null)),
};

const rangoValido = (d: {
  capacidadMinGal?: Prisma.Decimal | null;
  capacidadMaxGal?: Prisma.Decimal | null;
}) => !d.capacidadMinGal || !d.capacidadMaxGal || d.capacidadMinGal.lte(d.capacidadMaxGal);
// Constante aparte: `refine` de Zod 4 modifica el objeto de opciones (quita `message`), así que
// `mensajeRango.message` queda `undefined` después de armar los esquemas.
export const MENSAJE_RANGO = 'La capacidad mínima no puede ser mayor que la máxima';
const mensajeRango = { message: MENSAJE_RANGO, path: ['capacidadMaxGal'] };

export const crearPartida = z
  .object({ ...camposPartida, tarifa: nuevaTarifa.optional() })
  .refine(rangoValido, mensajeRango);
export type CrearPartida = z.infer<typeof crearPartida>;

/**
 * Estricto a propósito: el monto cambia con una nueva vigencia (`POST :id/tarifas`) o, si se
 * cargó mal, corrigiendo esa vigencia (`PATCH :id/tarifas/:tarifaId`).
 */
export const editarPartida = z
  .strictObject(
    {
      codigo: camposPartida.codigo.optional(),
      descripcion: camposPartida.descripcion.optional(),
      unidad: camposPartida.unidad.optional(),
      capacidadMinGal: camposPartida.capacidadMinGal,
      capacidadMaxGal: camposPartida.capacidadMaxGal,
      contractual: z.boolean().optional(),
      fraseConclusion: camposPartida.fraseConclusion,
    },
    {
      error:
        'Solo se pueden editar código, descripción, unidad, capacidades, contractual y la frase ' +
        'para la conclusión. ' +
        'La tarifa se cambia registrando una nueva vigencia',
    },
  )
  .refine(rangoValido, mensajeRango);
export type EditarPartida = z.infer<typeof editarPartida>;

export const consultaPartidas = z.object({
  q: z.string().trim().max(100).optional(),
  contractual: booleanoConsulta.optional(),
  activo: booleanoConsulta.optional(),
});
export type ConsultaPartidas = z.infer<typeof consultaPartidas>;

export const COLUMNAS_PARTIDAS = [
  'Código',
  'Descripción',
  'Unidad',
  'Capacidad mín (gal)',
  'Capacidad máx (gal)',
  'Contractual',
  'Tarifa',
  'Moneda',
  'Vigente desde',
] as const;

type Cliente = PrismaService | Tx;

@Injectable()
export class TarifarioService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly bitacora: BitacoraService,
  ) {}

  // ───────────── Tarifa vigente (reutilizable por otros módulos) ─────────────

  /**
   * Tarifa de la partida vigente en el día indicado, o `null` si no tenía tarifa ese día.
   * `fecha` es un día calendario (se ignora la hora; usa `hoy()` de `utiles.js` para hoy en Lima).
   * Pasa `tx` para leer dentro de la transacción que congela la tarifa al valorizar.
   */
  async tarifaVigente(partidaId: number, fecha: Date, tx?: Tx): Promise<TarifaPartidaModel | null> {
    return (tx ?? this.prisma).tarifaPartida.findFirst({
      where: { partidaId, ...vigenteEn(fecha) },
      orderBy: { vigenteDesde: 'desc' },
    });
  }

  /** Igual que `tarifaVigente`, para varias partidas en una sola consulta. */
  async tarifasVigentes(
    partidaIds: number[],
    fecha: Date,
    tx?: Tx,
  ): Promise<Map<number, TarifaPartidaModel>> {
    const mapa = new Map<number, TarifaPartidaModel>();
    if (partidaIds.length === 0) return mapa;
    const tarifas = await (tx ?? this.prisma).tarifaPartida.findMany({
      where: { partidaId: { in: partidaIds }, ...vigenteEn(fecha) },
      orderBy: { vigenteDesde: 'desc' },
    });
    for (const tarifa of tarifas) {
      if (!mapa.has(tarifa.partidaId)) mapa.set(tarifa.partidaId, tarifa);
    }
    return mapa;
  }

  // ───────────── Partidas ─────────────

  async listar(filtro: ConsultaPartidas) {
    const partidas = await this.prisma.partida.findMany({
      where: {
        activo: filtro.activo,
        contractual: filtro.contractual,
        ...(filtro.q && {
          OR: [
            { codigo: { contains: filtro.q, mode: 'insensitive' as const } },
            { descripcion: { contains: filtro.q, mode: 'insensitive' as const } },
          ],
        }),
      },
      orderBy: { codigo: 'asc' },
    });
    const vigentes = await this.tarifasVigentes(
      partidas.map((p) => p.id),
      hoy(),
    );
    return partidas.map((partida) => {
      const tarifa = vigentes.get(partida.id);
      return { ...partida, tarifaVigente: tarifa ? presentarVigencia(tarifa) : null };
    });
  }

  async obtener(id: number, db: Cliente = this.prisma) {
    const partida = await db.partida.findUniqueOrThrow({
      where: { id },
      include: { tarifas: { orderBy: { vigenteDesde: 'desc' } } },
    });
    const dia = hoy();
    const vigente = partida.tarifas.find(
      (t) => t.vigenteDesde <= dia && (!t.vigenteHasta || t.vigenteHasta >= dia),
    );
    return {
      ...partida,
      tarifas: partida.tarifas.map(presentarVigencia),
      tarifaVigente: vigente ? presentarVigencia(vigente) : null,
    };
  }

  async crear(datos: CrearPartida, autor: UsuarioSesion) {
    const existe = await this.prisma.partida.findUnique({ where: { codigo: datos.codigo } });
    if (existe) throw new ConflictException('Ya existe una partida con ese código');

    const { tarifa, ...campos } = datos;
    return this.prisma.$transaction(async (tx) => {
      const creada = await tx.partida.create({
        data: {
          ...campos,
          ...(tarifa && {
            tarifas: { create: { ...tarifa, referencia: tarifa.referencia ?? null } },
          }),
        },
      });
      const despues = await this.obtener(creada.id, tx);
      await this.bitacora.registrar(
        {
          entidad: 'Partida',
          entidadId: creada.id,
          accion: 'CREAR',
          despues,
          usuarioId: autor.id,
        },
        tx,
      );
      return despues;
    });
  }

  /**
   * Elimina una partida que nunca se usó (REQ-094): sin líneas de valorización, sugerencias,
   * adicionales ni actividades que la lleven en su ayuda memoria. Sus tarifas se van con ella.
   */
  async eliminar(id: number, motivo: string, autor: UsuarioSesion) {
    const alternativa = 'Inactívala para que no se pueda elegir.';
    try {
      return await this.prisma.$transaction(async (tx) => {
        const partida = await tx.partida.findUnique({
          where: { id },
          include: {
            tarifas: true,
            _count: {
              select: { lineas: true, sugerencias: true, adicionales: true, actividades: true },
            },
          },
        });
        if (!partida) throw new NotFoundException('No se encontró la partida');
        const { _count: usos, tarifas, ...datos } = partida;
        const texto = textoUsos([
          [usos.lineas, 'línea de valorización', 'líneas de valorización'],
          [usos.sugerencias, 'sugerencia en valorizaciones', 'sugerencias en valorizaciones'],
          [usos.adicionales, 'adicional', 'adicionales'],
          [usos.actividades, 'actividad que la usa', 'actividades que la usan'],
        ]);
        if (texto) noSePuedeEliminar(`la partida ${partida.codigo}`, texto, alternativa);
        await tx.tarifaPartida.deleteMany({ where: { partidaId: id } });
        await tx.partida.delete({ where: { id } });
        await this.bitacora.registrar(
          {
            entidad: 'Partida',
            entidadId: id,
            accion: 'ELIMINAR',
            antes: { ...datos, tarifas: tarifas.map(presentarVigencia) },
            motivo,
            usuarioId: autor.id,
          },
          tx,
        );
        return { id, eliminado: true };
      });
    } catch (error) {
      return traducirErrorDeReferencia(error, 'la partida', alternativa);
    }
  }

  async editar(id: number, datos: EditarPartida, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      const antes = await tx.partida.findUniqueOrThrow({ where: { id } });
      const fusion = { ...antes, ...datos };
      if (!rangoValido(fusion)) throw new BadRequestException(MENSAJE_RANGO);
      if (datos.codigo && datos.codigo !== antes.codigo) {
        const otra = await tx.partida.findUnique({ where: { codigo: datos.codigo } });
        if (otra) throw new ConflictException('Ya existe una partida con ese código');
      }
      const despues = await tx.partida.update({ where: { id }, data: datos });
      await this.bitacora.registrar(
        {
          entidad: 'Partida',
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
      const antes = await tx.partida.findUniqueOrThrow({ where: { id } });
      const despues = await tx.partida.update({ where: { id }, data: { activo } });
      await this.bitacora.registrar(
        {
          entidad: 'Partida',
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

  // ───────────── Tarifas con vigencia ─────────────

  /**
   * Registra una tarifa nueva: cierra la vigencia anterior el día previo y abre la nueva.
   * Las tarifas anteriores no se borran (un error de carga se corrige con `corregirTarifa`).
   */
  async cambiarTarifa(partidaId: number, datos: NuevaTarifa, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      // Bloquea la partida para que dos cambios simultáneos no abran dos vigencias.
      await tx.$queryRaw`SELECT id FROM partida WHERE id = ${partidaId} FOR UPDATE`;
      await tx.partida.findUniqueOrThrow({ where: { id: partidaId } });

      const desde = soloDia(datos.vigenteDesde);
      const actual = await tx.tarifaPartida.findFirst({
        where: { partidaId },
        orderBy: { vigenteDesde: 'desc' },
      });
      if (actual && desde <= actual.vigenteDesde) {
        throw new ConflictException(
          `La nueva vigencia debe empezar después del ${aDia(actual.vigenteDesde)}, ` +
            'inicio de la tarifa actual',
        );
      }
      let cerrada = actual;
      if (actual && (!actual.vigenteHasta || actual.vigenteHasta >= desde)) {
        cerrada = await tx.tarifaPartida.update({
          where: { id: actual.id },
          data: { vigenteHasta: diaAnterior(desde) },
        });
      }
      const nueva = await tx.tarifaPartida.create({
        data: {
          partidaId,
          monto: datos.monto,
          moneda: datos.moneda,
          vigenteDesde: desde,
          referencia: datos.referencia ?? null,
        },
      });
      await this.bitacora.registrar(
        {
          entidad: 'Partida',
          entidadId: partidaId,
          accion: 'CAMBIO_TARIFA',
          antes: cerrada ? presentarVigencia(cerrada) : null,
          despues: presentarVigencia(nueva),
          usuarioId: autor.id,
        },
        tx,
      );
      return this.obtener(partidaId, tx);
    });
  }

  /**
   * Corrige una vigencia mal registrada (REQ-062): monto, moneda, fecha de inicio o referencia.
   * Si cambia el inicio, el fin de la vigencia anterior pasa al día previo y el nuevo inicio no
   * puede cruzarse con la anterior ni con la siguiente. Nada se borra: queda en la bitácora con
   * el antes, el después y el motivo. Las líneas ya valorizadas guardan su propio precio, así
   * que la corrección no las cambia.
   */
  async corregirTarifa(
    partidaId: number,
    tarifaId: number,
    datos: CorreccionTarifa,
    autor: UsuarioSesion,
  ) {
    return this.prisma.$transaction(async (tx) => {
      // Mismo bloqueo que `cambiarTarifa`: una corrección y un cambio no se pisan.
      await tx.$queryRaw`SELECT id FROM partida WHERE id = ${partidaId} FOR UPDATE`;
      await tx.partida.findUniqueOrThrow({ where: { id: partidaId } });
      const antes = await tx.tarifaPartida.findFirst({ where: { id: tarifaId, partidaId } });
      if (!antes) throw new NotFoundException('La tarifa no existe o no es de esta partida');

      const cambios: Prisma.TarifaPartidaUpdateInput = {};
      if (datos.monto && !datos.monto.eq(antes.monto)) cambios.monto = datos.monto;
      if (datos.moneda && datos.moneda !== antes.moneda) cambios.moneda = datos.moneda;
      if (datos.referencia !== undefined && datos.referencia !== antes.referencia) {
        cambios.referencia = datos.referencia;
      }
      const desde = datos.vigenteDesde ? soloDia(datos.vigenteDesde) : null;
      const cambiaInicio = desde !== null && desde.getTime() !== antes.vigenteDesde.getTime();
      if (cambiaInicio) cambios.vigenteDesde = desde;
      if (Object.keys(cambios).length === 0) throw new BadRequestException(SIN_CAMBIOS_VIGENCIA);

      let anteriorAntes: TarifaPartidaModel | null = null;
      let anteriorDespues: TarifaPartidaModel | null = null;
      if (cambiaInicio) {
        const anterior = await tx.tarifaPartida.findFirst({
          where: { partidaId, vigenteDesde: { lt: antes.vigenteDesde } },
          orderBy: { vigenteDesde: 'desc' },
        });
        const siguiente = await tx.tarifaPartida.findFirst({
          where: { partidaId, vigenteDesde: { gt: antes.vigenteDesde } },
          orderBy: { vigenteDesde: 'asc' },
        });
        revisarInicioCorregido(desde, { anterior, siguiente, propia: antes });
        if (anterior) {
          anteriorAntes = anterior;
          anteriorDespues = await tx.tarifaPartida.update({
            where: { id: anterior.id },
            data: { vigenteHasta: diaAnterior(desde) },
          });
        }
      }
      const despues = await tx.tarifaPartida.update({ where: { id: tarifaId }, data: cambios });

      await this.bitacora.registrar(
        {
          entidad: 'Partida',
          entidadId: partidaId,
          accion: 'CORREGIR_TARIFA',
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
      return this.obtener(partidaId, tx);
    });
  }

  // ───────────── Importación desde Excel ─────────────

  plantilla(): Promise<Buffer> {
    // Fila de ejemplo con datos ficticios.
    return crearPlantilla('Partidas', COLUMNAS_PARTIDAS, [
      'EJ-001',
      'Partida de ejemplo (reemplazar)',
      'UND',
      0,
      500,
      'Sí',
      10.5,
      'USD',
      '2026-01-01',
    ]);
  }

  /**
   * Valida todo el archivo y, si no hay errores ni es simulación, carga las partidas nuevas
   * con su tarifa en una sola transacción. Las partidas que ya existen no se tocan.
   */
  async importar(
    archivo: ArchivoSubido | undefined,
    simular: boolean,
    autor: UsuarioSesion,
  ): Promise<ResultadoImportacion> {
    const { filas, errores } = await leerExcel(archivo, COLUMNAS_PARTIDAS);

    const leidas = filas.map((fila) => {
      const capacidadMinGal = fila.decimal('Capacidad mín (gal)', 8, 2, false);
      const capacidadMaxGal = fila.decimal('Capacidad máx (gal)', 8, 2, false);
      if (capacidadMinGal && capacidadMaxGal && capacidadMinGal.gt(capacidadMaxGal)) {
        fila.error('Capacidad máx (gal)', MENSAJE_RANGO);
      }
      return {
        fila,
        codigo: fila.texto('Código', 30)?.toUpperCase(),
        descripcion: fila.texto('Descripción', 400),
        unidad: fila.texto('Unidad', 20),
        capacidadMinGal,
        capacidadMaxGal,
        contractual: fila.siNo('Contractual'),
        monto: fila.decimal('Tarifa', 10, 4),
        moneda: fila.moneda('Moneda'),
        vigenteDesde: fila.fecha('Vigente desde'),
      };
    });
    marcarRepetidos(leidas, 'Código');

    const codigos = leidas.flatMap((l) => (l.codigo ? [l.codigo] : []));
    const yaExisten = new Set(
      (
        await this.prisma.partida.findMany({
          where: { codigo: { in: codigos } },
          select: { codigo: true },
        })
      ).map((p) => p.codigo),
    );
    const nuevas = leidas.filter((l) => l.codigo && !yaExisten.has(l.codigo));
    const resultado: ResultadoImportacion = {
      filas: filas.length,
      nuevas: nuevas.length,
      existentes: leidas.filter((l) => l.codigo && yaExisten.has(l.codigo)).length,
      errores: errores.sort((a, b) => a.fila - b.fila),
      simulado: simular,
      cargado: false,
    };
    if (simular || errores.length > 0) return resultado;

    await this.prisma.$transaction(
      async (tx) => {
        for (const l of nuevas) {
          const creada = await tx.partida.create({
            data: {
              codigo: l.codigo!,
              descripcion: l.descripcion!,
              unidad: l.unidad!,
              capacidadMinGal: l.capacidadMinGal ?? null,
              capacidadMaxGal: l.capacidadMaxGal ?? null,
              contractual: l.contractual!,
              tarifas: {
                create: { monto: l.monto!, moneda: l.moneda!, vigenteDesde: l.vigenteDesde! },
              },
            },
            include: { tarifas: true },
          });
          await this.bitacora.registrar(
            {
              entidad: 'Partida',
              entidadId: creada.id,
              accion: 'CREAR',
              despues: { ...creada, tarifas: creada.tarifas.map(presentarVigencia) },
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
}
