import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { BitacoraService, EntradaBitacora } from '../bitacora/bitacora.service.js';
import {
  ArchivoSubido,
  crearPlantilla,
  leerExcel,
  marcarRepetidos,
  ResultadoImportacion,
} from '../comun/excel.js';
import { noSePuedeEliminar, textoUsos, traducirErrorDeReferencia } from '../comun/eliminar.js';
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
  MENSAJE_RANGO,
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

export const COLUMNAS_AYUDA_MEMORIA = [
  'Actividad',
  'Partida',
  'Capacidad mín (gal)',
  'Capacidad máx (gal)',
  'Cantidad sugerida',
  'Por tanque',
  'Obligatoria',
  'Activo',
  'Motivo',
] as const;

/**
 * Resultado de importar la ayuda memoria. Cuenta filas sin error: `nuevas` crean un vínculo y
 * `existentes` (= `actualizadas` + `sinCambios` + `inactivadas`) coinciden con uno que ya existe.
 */
export interface ResultadoImportacionAyudaMemoria extends ResultadoImportacion {
  actualizadas: number;
  sinCambios: number;
  inactivadas: number;
}

/** Igualdad de dos capacidades opcionales (`null` = sin límite). */
const mismaCapacidad = (a: Prisma.Decimal | null, b: Prisma.Decimal | null) =>
  a === null || b === null ? a === b : a.equals(b);

/** Columnas de la plantilla de actividades principales (REQ-094). */
export const COLUMNAS_ACTIVIDADES = ['Código', 'Nombre', 'Usa serie del tanque'] as const;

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
        _count: {
          select: {
            partidas: { where: { activo: true } },
            kitMateriales: { where: { activo: true } },
          },
        },
      },
      orderBy: [{ orden: 'asc' }, { nombre: 'asc' }],
    });
    return actividades.map(({ _count, ...actividad }) => ({
      ...actividad,
      partidasSugeridas: _count.partidas,
      // REQ-063: filas activas del kit de materiales.
      materialesKit: _count.kitMateriales,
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

  /**
   * Elimina una actividad que nunca se usó (REQ-094): sin servicios ni servicios de Solgas que
   * apunten a ella. Su ayuda memoria y su kit de materiales (configuración) se van con ella.
   */
  async eliminar(id: number, motivo: string, autor: UsuarioSesion) {
    const alternativa = 'Inactívala para que no se pueda elegir.';
    try {
      return await this.prisma.$transaction(async (tx) => {
        const actividad = await tx.actividadPrincipal.findUnique({
          where: { id },
          include: {
            _count: {
              select: {
                servicios: true,
                serviciosSolgas: true,
                partidas: true,
                kitMateriales: true,
              },
            },
          },
        });
        if (!actividad) throw new NotFoundException('No se encontró la actividad');
        const { _count: usos, ...datos } = actividad;
        const texto = textoUsos([
          [usos.servicios, 'servicio', 'servicios'],
          [usos.serviciosSolgas, 'servicio de Solgas vinculado', 'servicios de Solgas vinculados'],
        ]);
        if (texto) noSePuedeEliminar(`la actividad ${actividad.codigo}`, texto, alternativa);
        await tx.actividadPartida.deleteMany({ where: { actividadId: id } });
        await tx.kitMaterial.deleteMany({ where: { actividadId: id } });
        await tx.actividadPrincipal.delete({ where: { id } });
        await this.bitacora.registrar(
          {
            entidad: 'ActividadPrincipal',
            entidadId: id,
            accion: 'ELIMINAR',
            antes: { ...datos, partidas: usos.partidas, kitMateriales: usos.kitMateriales },
            motivo,
            usuarioId: autor.id,
          },
          tx,
        );
        return { id, eliminado: true };
      });
    } catch (error) {
      return traducirErrorDeReferencia(error, 'la actividad', alternativa);
    }
  }

  // ───────────── Carga masiva de actividades (REQ-094) ─────────────

  plantillaActividades(): Promise<Buffer> {
    return crearPlantilla('Actividades', COLUMNAS_ACTIVIDADES, [
      'ACT-EJEMPLO',
      'Actividad de ejemplo (reemplazar)',
      'No',
    ]);
  }

  /**
   * Carga actividades principales desde Excel. Solo crea las que no existen (por código): las
   * existentes no se tocan. Con `simular` valida sin escribir.
   */
  async importarActividades(
    archivo: ArchivoSubido | undefined,
    simular: boolean,
    autor: UsuarioSesion,
  ): Promise<ResultadoImportacion> {
    const { filas, errores } = await leerExcel(archivo, COLUMNAS_ACTIVIDADES);
    const leidas = filas.map((fila) => {
      const codigo = fila.texto('Código', 30)?.toUpperCase();
      if (codigo && !/^[A-Z0-9_-]+$/.test(codigo)) {
        fila.error('Código', 'Solo letras sin tilde, números, guion y guion bajo');
      }
      const nombre = fila.texto('Nombre', 120);
      if (nombre !== undefined && nombre.length < 2) fila.error('Nombre', 'Mínimo 2 caracteres');
      return { fila, codigo, nombre, usaSerieTanque: fila.siNo('Usa serie del tanque', false) };
    });
    marcarRepetidos(leidas, 'Código');

    const codigos = leidas.flatMap((l) => (l.codigo ? [l.codigo] : []));
    const yaExisten = new Set(
      (
        await this.prisma.actividadPrincipal.findMany({
          where: { codigo: { in: codigos } },
          select: { codigo: true },
        })
      ).map((a) => a.codigo),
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
        let orden =
          ((await tx.actividadPrincipal.aggregate({ _max: { orden: true } }))._max.orden ?? -1) + 1;
        for (const l of nuevas) {
          const creada = await tx.actividadPrincipal.create({
            data: {
              codigo: l.codigo!,
              nombre: l.nombre!,
              usaSerieTanque: l.usaSerieTanque ?? false,
              orden,
            },
            select: seleccionActividad,
          });
          orden += 1;
          await this.bitacora.registrar(
            {
              entidad: 'ActividadPrincipal',
              entidadId: creada.id,
              accion: 'CREAR',
              despues: creada,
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

  // ───────────── Importación de la ayuda memoria desde Excel ─────────────

  plantillaAyudaMemoria(): Promise<Buffer> {
    // Fila de ejemplo con datos ficticios.
    return crearPlantilla('Ayuda memoria', COLUMNAS_AYUDA_MEMORIA, [
      'PREVENTIVO',
      'EJ-001',
      0,
      500,
      1,
      'Sí',
      'No',
      'Sí',
      '',
    ]);
  }

  /**
   * Valida todo el archivo y, si no hay errores ni es simulación, aplica los cambios en una sola
   * transacción. Cada fila se identifica por actividad + partida (como `agregarPartida`, hay un
   * solo vínculo activo por par): si no hay un vínculo activo se crea; si lo hay y cambia la
   * capacidad, la cantidad, «por tanque» u «obligatoria», se actualiza. Con Activo = No el vínculo
   * se inactiva con el motivo de la fila (nada se borra).
   */
  async importarAyudaMemoria(
    archivo: ArchivoSubido | undefined,
    simular: boolean,
    autor: UsuarioSesion,
  ): Promise<ResultadoImportacionAyudaMemoria> {
    const { filas, errores } = await leerExcel(archivo, COLUMNAS_AYUDA_MEMORIA, {
      opcionales: ['Activo', 'Motivo'],
    });

    const leidas = filas.map((fila) => {
      const actividad = fila.texto('Actividad', 30)?.toUpperCase();
      const partida = fila.texto('Partida', 30)?.toUpperCase();
      const leida = {
        fila,
        clave: actividad && partida ? `${actividad}|${partida}` : undefined,
        actividad,
        partida,
      };

      if (fila.siNo('Activo', false) === false) {
        // Para inactivar basta la clave: capacidades, cantidad, «por tanque» y «obligatoria» no se
        // leen.
        const motivo = fila.texto('Motivo', 200);
        if (motivo !== undefined && motivo.length < 3) {
          fila.error('Motivo', 'El motivo debe tener al menos 3 caracteres');
        }
        return { ...leida, activo: false as const, motivo };
      }
      const capacidadMinGal = fila.decimal('Capacidad mín (gal)', 8, 2, false) ?? null;
      const capacidadMaxGal = fila.decimal('Capacidad máx (gal)', 8, 2, false) ?? null;
      if (capacidadMinGal && capacidadMaxGal && capacidadMinGal.gt(capacidadMaxGal)) {
        fila.error('Capacidad máx (gal)', MENSAJE_RANGO);
      }
      const cantidadSugerida = fila.decimal('Cantidad sugerida', 8, 4);
      if (cantidadSugerida?.lte(0)) {
        fila.error('Cantidad sugerida', 'La cantidad sugerida debe ser mayor que cero');
      }
      return {
        ...leida,
        activo: true as const,
        capacidadMinGal,
        capacidadMaxGal,
        cantidadSugerida,
        porTanque: fila.siNo('Por tanque'),
        obligatoria: fila.siNo('Obligatoria'),
      };
    });
    marcarRepetidos(
      leidas.map((l) => ({ fila: l.fila, codigo: l.clave })),
      'Partida',
      'Fila repetida: la misma actividad y partida ya está en el archivo',
    );

    const codigosActividad = [
      ...new Set(leidas.flatMap((l) => (l.actividad ? [l.actividad] : []))),
    ];
    const codigosPartida = [...new Set(leidas.flatMap((l) => (l.partida ? [l.partida] : [])))];
    const [actividades, partidas] = await Promise.all([
      this.prisma.actividadPrincipal.findMany({
        where: { codigo: { in: codigosActividad } },
        select: { id: true, codigo: true, activo: true },
      }),
      this.prisma.partida.findMany({
        where: { codigo: { in: codigosPartida } },
        select: { id: true, codigo: true, activo: true },
      }),
    ]);
    const actividadPorCodigo = new Map(actividades.map((a) => [a.codigo.toUpperCase(), a]));
    const partidaPorCodigo = new Map(partidas.map((p) => [p.codigo.toUpperCase(), p]));

    const existentes = await this.prisma.actividadPartida.findMany({
      where: {
        actividadId: { in: actividades.map((a) => a.id) },
        partidaId: { in: partidas.map((p) => p.id) },
      },
      select: {
        id: true,
        actividadId: true,
        partidaId: true,
        capacidadMinGal: true,
        capacidadMaxGal: true,
        cantidadSugerida: true,
        porTanque: true,
        obligatoria: true,
        activo: true,
      },
      orderBy: { id: 'asc' },
    });
    const vinculosPorPar = new Map<string, typeof existentes>();
    for (const v of existentes) {
      const par = `${v.actividadId}|${v.partidaId}`;
      vinculosPorPar.set(par, [...(vinculosPorPar.get(par) ?? []), v]);
    }

    const crear: Prisma.ActividadPartidaUncheckedCreateInput[] = [];
    const editar: { id: number; data: Prisma.ActividadPartidaUpdateInput }[] = [];
    const inactivar: { id: number; motivo: string }[] = [];
    let sinCambios = 0;

    for (const l of leidas) {
      const actividad = l.actividad ? actividadPorCodigo.get(l.actividad) : undefined;
      if (l.actividad && !actividad) {
        l.fila.error('Actividad', `No existe una actividad con el código ${l.actividad}`);
      } else if (actividad && !actividad.activo && l.activo) {
        l.fila.error('Actividad', `La actividad ${l.actividad} está inactiva`);
      }
      const partida = l.partida ? partidaPorCodigo.get(l.partida) : undefined;
      if (l.partida && !partida) {
        l.fila.error('Partida', `No existe una partida con el código ${l.partida}`);
      } else if (partida && !partida.activo && l.activo) {
        l.fila.error('Partida', `La partida ${l.partida} está inactiva`);
      }
      if (l.fila.conErrores || !actividad || !partida) continue;

      const delPar = vinculosPorPar.get(`${actividad.id}|${partida.id}`) ?? [];
      const activos = delPar.filter((v) => v.activo);
      if (activos.length > 1) {
        l.fila.error(
          'Partida',
          'La actividad tiene más de un vínculo activo con esta partida; ' +
            'corrígelo en la ayuda memoria antes de importar',
        );
        continue;
      }
      const vigente = activos[0];

      if (!l.activo) {
        if (vigente) inactivar.push({ id: vigente.id, motivo: l.motivo! });
        else if (delPar.length > 0)
          sinCambios++; // ya estaba inactivo
        else {
          l.fila.error('Activo', 'La actividad no tiene esta partida en su ayuda memoria');
        }
        continue;
      }
      const valores = {
        capacidadMinGal: l.capacidadMinGal,
        capacidadMaxGal: l.capacidadMaxGal,
        cantidadSugerida: l.cantidadSugerida!,
        porTanque: l.porTanque!,
        obligatoria: l.obligatoria!,
      };
      if (!vigente) {
        crear.push({ actividadId: actividad.id, partidaId: partida.id, ...valores });
      } else if (
        !mismaCapacidad(vigente.capacidadMinGal, valores.capacidadMinGal) ||
        !mismaCapacidad(vigente.capacidadMaxGal, valores.capacidadMaxGal) ||
        !vigente.cantidadSugerida.equals(valores.cantidadSugerida) ||
        vigente.porTanque !== valores.porTanque ||
        vigente.obligatoria !== valores.obligatoria
      ) {
        editar.push({ id: vigente.id, data: valores });
      } else {
        sinCambios++;
      }
    }

    const resultado: ResultadoImportacionAyudaMemoria = {
      filas: filas.length,
      nuevas: crear.length,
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
        // Mismo formato de bitácora que agregarPartida, editarVinculo y quitarPartida.
        const bitacora: EntradaBitacora[] = [];
        const registro = { entidad: 'ActividadPartida', usuarioId: autor.id };
        for (const data of crear) {
          const creado = await tx.actividadPartida.create({ data, select: seleccionVinculo });
          bitacora.push({
            ...registro,
            entidadId: creado.id,
            accion: 'CREAR',
            despues: creado,
            motivo: origen.slice(0, 300),
          });
        }
        for (const { id, data } of editar) {
          const antes = await tx.actividadPartida.findUniqueOrThrow({
            where: { id },
            select: seleccionVinculo,
          });
          const despues = await tx.actividadPartida.update({
            where: { id },
            data,
            select: seleccionVinculo,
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
          await tx.actividadPartida.update({ where: { id }, data: { activo: false } });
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
