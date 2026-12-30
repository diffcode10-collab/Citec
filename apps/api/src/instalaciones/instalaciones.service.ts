import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { BitacoraService } from '../bitacora/bitacora.service.js';
import {
  ArchivoSubido,
  crearPlantilla,
  FilaExcel,
  leerExcel,
  marcarRepetidos,
  ResultadoImportacion,
} from '../comun/excel.js';
import { avisoDeUbicacion, leerCodigoActa, tanquePorIdentificador } from '@citec/shared';
import { exigirBase, filtroBase, UsuarioSesion } from '../comun/sesion.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService, Tx } from '../prisma/prisma.service.js';
import {
  CrearInstalacion,
  CrearTanque,
  EditarInstalacion,
  EditarTanque,
  esCoordenada,
  FiltroInstalaciones,
  REGEX_UBIGEO,
} from './esquemas.js';

const catalogo = { select: { id: true, codigo: true, nombre: true } } as const;

const seleccionTanque = {
  id: true,
  instalacionId: true,
  serie: true,
  capacidadGal: true,
  tipoId: true,
  anioFabricacion: true,
  activo: true,
  creadoEn: true,
  tipo: catalogo,
} as const satisfies Prisma.TanqueSelect;

const camposInstalacion = {
  id: true,
  numero: true,
  razonSocial: true,
  tipoId: true,
  baseId: true,
  direccion: true,
  distrito: true,
  provincia: true,
  departamento: true,
  ubigeo: true,
  latitud: true,
  longitud: true,
  enlaceMapa: true,
  zonaMovilizacion: true,
  contactoNombre: true,
  contactoTelefono: true,
  contactoCorreo: true,
  requisitosAcceso: true,
  observaciones: true,
  activo: true,
  creadoEn: true,
  actualizadoEn: true,
  tipo: catalogo,
  base: catalogo,
} as const satisfies Prisma.InstalacionSelect;

const seleccionListado = {
  ...camposInstalacion,
  _count: { select: { tanques: { where: { activo: true } } } },
} as const satisfies Prisma.InstalacionSelect;

const seleccionDetalle = {
  ...camposInstalacion,
  tanques: { select: seleccionTanque, orderBy: { serie: 'asc' } },
} as const satisfies Prisma.InstalacionSelect;

/** Columnas de la plantilla de importación de instalaciones (base y tipo por su código). */
export const COLUMNAS_INSTALACIONES = [
  'Número',
  'Razón social',
  'Base',
  'Tipo',
  'Dirección',
  'Distrito',
  'Provincia',
  'Departamento',
  'Ubigeo',
  'Latitud',
  'Longitud',
  'Contacto',
  'Teléfono contacto',
] as const;

@Injectable()
export class InstalacionesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly bitacora: BitacoraService,
  ) {}

  // ── Instalaciones ──

  async listar(filtro: FiltroInstalaciones, usuario: UsuarioSesion) {
    const where: Prisma.InstalacionWhereInput = {
      AND: [
        filtroBase(usuario),
        { baseId: filtro.baseId, tipoId: filtro.tipoId, activo: filtro.activo },
        filtro.q
          ? {
              OR: [
                { numero: { contains: filtro.q, mode: 'insensitive' } },
                { razonSocial: { contains: filtro.q, mode: 'insensitive' } },
              ],
            }
          : {},
      ],
    };
    if (filtro.ubicacionPorRevisar) {
      where.id = { in: await this.conUbicacionPorRevisar(where) };
    }
    const [total, filas] = await Promise.all([
      this.prisma.instalacion.count({ where }),
      this.prisma.instalacion.findMany({
        where,
        select: seleccionListado,
        orderBy: [{ numero: 'asc' }, { id: 'asc' }],
        skip: (filtro.pagina - 1) * filtro.porPagina,
        take: filtro.porPagina,
      }),
    ]);
    const datos = await this.conUbicacionSolgas(filas);
    return {
      total,
      pagina: filtro.pagina,
      porPagina: filtro.porPagina,
      datos: datos.map(({ _count, ...resto }) => ({ ...resto, tanquesActivos: _count.tanques })),
    };
  }

  /** REQ-132: agrega la ubicación que tiene Solgas, para compararla con la registrada. */
  private async conUbicacionSolgas<T extends { numero: string }>(instalaciones: readonly T[]) {
    const solgas = new Map(
      (
        await this.prisma.instalacionSolgas.findMany({
          where: {
            numero: { in: instalaciones.map((i) => i.numero) },
            latitud: { not: null },
            longitud: { not: null },
          },
          select: { numero: true, latitud: true, longitud: true },
        })
      ).map(({ numero, ...ubicacion }) => [numero, ubicacion]),
    );
    return instalaciones.map((i) => ({ ...i, ubicacionSolgas: solgas.get(i.numero) ?? null }));
  }

  private async conUbicacionPorRevisar(where: Prisma.InstalacionWhereInput): Promise<number[]> {
    const ubicadas = await this.prisma.instalacion.findMany({
      where: { AND: [where, { latitud: { not: null }, longitud: { not: null } }] },
      select: { id: true, numero: true, latitud: true, longitud: true },
    });
    return (await this.conUbicacionSolgas(ubicadas))
      .filter((i) => avisoDeUbicacion(i, i.ubicacionSolgas) !== null)
      .map((i) => i.id);
  }

  async obtener(id: number, usuario: UsuarioSesion) {
    const instalacion = await this.prisma.instalacion.findFirst({
      where: { id, ...filtroBase(usuario) },
      select: seleccionDetalle,
    });
    if (!instalacion) throw new NotFoundException('No se encontró la instalación');
    const [conSolgas] = await this.conUbicacionSolgas([instalacion]);
    return conSolgas!;
  }

  async obtenerPorNumero(numero: string, usuario: UsuarioSesion) {
    const instalacion = await this.prisma.instalacion.findFirst({
      where: { numero: numero.trim(), ...filtroBase(usuario) },
      select: seleccionDetalle,
    });
    if (!instalacion) {
      throw new NotFoundException(`No se encontró la instalación ${numero.trim()}`);
    }
    return instalacion;
  }

  async crear(datos: CrearInstalacion, autor: UsuarioSesion) {
    exigirBase(autor, datos.baseId);
    return this.prisma.$transaction(async (tx) => {
      await this.validarInstalacion(tx, datos);
      const creada = await tx.instalacion.create({ data: datos, select: seleccionDetalle });
      await this.bitacora.registrar(
        {
          entidad: 'Instalacion',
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

  async editar(id: number, datos: EditarInstalacion, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      const antes = await tx.instalacion.findUnique({ where: { id }, select: camposInstalacion });
      if (!antes) throw new NotFoundException('No se encontró la instalación');
      exigirBase(autor, antes.baseId);
      if (datos.baseId !== undefined && datos.baseId !== antes.baseId) {
        exigirBase(autor, datos.baseId);
        const servicios = await tx.servicio.count({ where: { instalacionId: id } });
        if (servicios > 0) {
          throw new ConflictException(
            'No se puede cambiar la base: la instalación ya tiene servicios registrados',
          );
        }
      }
      await this.validarInstalacion(tx, datos, id);
      const despues = await tx.instalacion.update({
        where: { id },
        data: datos,
        select: camposInstalacion,
      });
      await this.bitacora.registrar(
        {
          entidad: 'Instalacion',
          entidadId: id,
          accion: 'EDITAR',
          antes,
          despues,
          usuarioId: autor.id,
        },
        tx,
      );
      return tx.instalacion.findUniqueOrThrow({ where: { id }, select: seleccionDetalle });
    });
  }

  async cambiarEstado(id: number, activo: boolean, motivo: string, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      const antes = await tx.instalacion.findUnique({ where: { id }, select: { baseId: true } });
      if (!antes) throw new NotFoundException('No se encontró la instalación');
      exigirBase(autor, antes.baseId);
      const despues = await tx.instalacion.update({
        where: { id },
        data: { activo },
        select: seleccionDetalle,
      });
      await this.bitacora.registrar(
        {
          entidad: 'Instalacion',
          entidadId: id,
          accion: activo ? 'ACTIVAR' : 'INACTIVAR',
          motivo,
          usuarioId: autor.id,
        },
        tx,
      );
      return despues;
    });
  }

  // ── Tanques ──

  async crearTanque(instalacionId: number, datos: CrearTanque, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      const instalacion = await tx.instalacion.findUnique({
        where: { id: instalacionId },
        select: { baseId: true },
      });
      if (!instalacion) throw new NotFoundException('No se encontró la instalación');
      exigirBase(autor, instalacion.baseId);
      await this.validarTanque(tx, instalacionId, datos);
      const creado = await tx.tanque.create({
        data: { ...datos, instalacionId },
        select: seleccionTanque,
      });
      await this.bitacora.registrar(
        {
          entidad: 'Tanque',
          entidadId: creado.id,
          accion: 'CREAR',
          despues: creado,
          usuarioId: autor.id,
        },
        tx,
      );
      await this.completarTanquesEnTx(tx, autor, instalacionId);
      return creado;
    });
  }

  async editarTanque(id: number, datos: EditarTanque, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      const antes = await this.tanqueConPermiso(tx, id, autor);
      await this.validarTanque(tx, antes.instalacionId, datos, id);
      const despues = await tx.tanque.update({
        where: { id },
        data: datos,
        select: seleccionTanque,
      });
      await this.bitacora.registrar(
        { entidad: 'Tanque', entidadId: id, accion: 'EDITAR', antes, despues, usuarioId: autor.id },
        tx,
      );
      await this.completarTanquesEnTx(tx, autor, antes.instalacionId);
      return despues;
    });
  }

  async cambiarEstadoTanque(id: number, activo: boolean, motivo: string, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      await this.tanqueConPermiso(tx, id, autor);
      const despues = await tx.tanque.update({
        where: { id },
        data: { activo },
        select: seleccionTanque,
      });
      await this.bitacora.registrar(
        {
          entidad: 'Tanque',
          entidadId: id,
          accion: activo ? 'ACTIVAR' : 'INACTIVAR',
          motivo,
          usuarioId: autor.id,
        },
        tx,
      );
      if (activo) await this.completarTanquesEnTx(tx, autor, despues.instalacionId);
      return despues;
    });
  }

  // ── Importación desde Excel ──

  plantilla(): Promise<Buffer> {
    // Fila de ejemplo con datos ficticios.
    return crearPlantilla('Instalaciones', COLUMNAS_INSTALACIONES, [
      '000000001',
      'Cliente de ejemplo S.A.C. (reemplazar)',
      'CTL',
      'DC',
      'Av. Ejemplo 123',
      'Miraflores',
      'Lima',
      'Lima',
      '150122',
      '-12.1211',
      '-77.0300',
      'Contacto de ejemplo',
      '999888777',
    ]);
  }

  /**
   * Valida todo el archivo y, si no hay errores ni es simulación, carga las instalaciones nuevas
   * en una sola transacción. Las que ya existen (por número) no se tocan. La base y el tipo se
   * indican por su código.
   */
  async importar(
    archivo: ArchivoSubido | undefined,
    simular: boolean,
    autor: UsuarioSesion,
  ): Promise<ResultadoImportacion> {
    const { filas, errores } = await leerExcel(archivo, COLUMNAS_INSTALACIONES);

    const leidas = filas.map((fila) => ({
      fila,
      numero: fila.texto('Número', 20),
      razonSocial: fila.texto('Razón social', 200),
      baseCodigo: fila.texto('Base', 10)?.toUpperCase(),
      tipoCodigo: fila.texto('Tipo', 30, false)?.toUpperCase(),
      direccion: fila.texto('Dirección', 300, false),
      distrito: fila.texto('Distrito', 80, false),
      provincia: fila.texto('Provincia', 80, false),
      departamento: fila.texto('Departamento', 80, false),
      ubigeo: this.ubigeoExcel(fila),
      latitud: this.coordenadaExcel(fila, 'Latitud', 90),
      longitud: this.coordenadaExcel(fila, 'Longitud', 180),
      contactoNombre: fila.texto('Contacto', 120, false),
      contactoTelefono: fila.texto('Teléfono contacto', 60, false),
    }));
    marcarRepetidos(
      leidas.map((l) => ({ fila: l.fila, codigo: l.numero })),
      'Número',
    );

    const [bases, tipos] = await Promise.all([
      this.prisma.base.findMany({ where: { activo: true }, select: { id: true, codigo: true } }),
      this.prisma.catalogoItem.findMany({
        where: { tipo: 'TIPO_INSTALACION', activo: true },
        select: { id: true, codigo: true },
      }),
    ]);
    const basePorCodigo = new Map(bases.map((b) => [b.codigo.toUpperCase(), b.id]));
    const tipoPorCodigo = new Map(tipos.map((t) => [t.codigo.toUpperCase(), t.id]));
    for (const l of leidas) {
      if (l.baseCodigo && !basePorCodigo.has(l.baseCodigo)) {
        l.fila.error('Base', `No existe una base con el código ${l.baseCodigo}`);
      }
      if (l.tipoCodigo && !tipoPorCodigo.has(l.tipoCodigo)) {
        l.fila.error('Tipo', `No existe un tipo de instalación con el código ${l.tipoCodigo}`);
      }
    }

    const numeros = leidas.flatMap((l) => (l.numero ? [l.numero] : []));
    const yaExisten = new Set(
      (
        await this.prisma.instalacion.findMany({
          where: { numero: { in: numeros } },
          select: { numero: true },
        })
      ).map((i) => i.numero),
    );
    const nuevas = leidas.filter(
      (l) =>
        l.numero && !yaExisten.has(l.numero) && l.baseCodigo && basePorCodigo.has(l.baseCodigo),
    );
    const resultado: ResultadoImportacion = {
      filas: filas.length,
      nuevas: nuevas.length,
      existentes: leidas.filter((l) => l.numero && yaExisten.has(l.numero)).length,
      errores: errores.sort((a, b) => a.fila - b.fila),
      simulado: simular,
      cargado: false,
    };
    if (simular || errores.length > 0) return resultado;

    await this.prisma.$transaction(
      async (tx) => {
        for (const l of nuevas) {
          const creada = await tx.instalacion.create({
            data: {
              numero: l.numero!,
              razonSocial: l.razonSocial!,
              baseId: basePorCodigo.get(l.baseCodigo!)!,
              tipoId: l.tipoCodigo ? (tipoPorCodigo.get(l.tipoCodigo) ?? null) : null,
              direccion: l.direccion ?? null,
              distrito: l.distrito ?? null,
              provincia: l.provincia ?? null,
              departamento: l.departamento ?? null,
              ubigeo: l.ubigeo ?? null,
              latitud: l.latitud,
              longitud: l.longitud,
              contactoNombre: l.contactoNombre ?? null,
              contactoTelefono: l.contactoTelefono ?? null,
            },
            select: camposInstalacion,
          });
          await this.bitacora.registrar(
            {
              entidad: 'Instalacion',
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

  // ── Tanque de los servicios (REQ-074) ──

  /**
   * Completa el tanque de los servicios abiertos que no lo tienen, con la misma regla del alta:
   * el identificador del acta es la serie de un único tanque activo de la instalación.
   * Sirve para los servicios que se crearon antes de cargar los tanques.
   */
  async completarTanquesDeServicios(autor: UsuarioSesion) {
    return this.prisma.$transaction((tx) => this.completarTanquesEnTx(tx, autor), {
      timeout: 120_000,
      maxWait: 10_000,
    });
  }

  private async completarTanquesEnTx(tx: Tx, autor: UsuarioSesion, instalacionId?: number) {
    const servicios = await tx.servicio.findMany({
      where: {
        tanqueId: null,
        anuladoEn: null,
        estado: { notIn: ['EJECUTADO', 'CANCELADO'] },
        ...(instalacionId !== undefined && { instalacionId }),
      },
      select: {
        id: true,
        codigoActa: true,
        instalacion: {
          select: { tanques: { where: { activo: true }, select: { id: true, serie: true } } },
        },
      },
      orderBy: { id: 'asc' },
    });
    let completados = 0;
    for (const servicio of servicios) {
      const acta = leerCodigoActa(servicio.codigoActa);
      if (!acta) continue;
      const tanque = tanquePorIdentificador(acta.identificador, servicio.instalacion.tanques);
      if (!tanque) continue;
      await tx.servicio.update({ where: { id: servicio.id }, data: { tanqueId: tanque.id } });
      await this.bitacora.registrar(
        {
          entidad: 'Servicio',
          entidadId: servicio.id,
          accion: 'EDITAR',
          antes: { tanqueId: null },
          despues: { tanqueId: tanque.id, serie: tanque.serie },
          motivo: 'Tanque identificado por el código de acta',
          usuarioId: autor.id,
        },
        tx,
      );
      completados += 1;
    }
    return { revisados: servicios.length, completados };
  }

  /** Lee una coordenada (admite negativos, a diferencia de `FilaExcel.decimal`). */
  private coordenadaExcel(fila: FilaExcel, columna: string, limite: number): Prisma.Decimal | null {
    const texto = fila.texto(columna, 20, false);
    if (!texto) return null;
    if (!esCoordenada(texto, limite)) {
      fila.error(columna, `${columna} inválida: usa grados decimales entre -${limite} y ${limite}`);
      return null;
    }
    return new Prisma.Decimal(texto);
  }

  private ubigeoExcel(fila: FilaExcel): string | null {
    const texto = fila.texto('Ubigeo', 6, false);
    if (!texto) return null;
    if (!REGEX_UBIGEO.test(texto)) {
      fila.error('Ubigeo', 'El ubigeo debe tener 6 dígitos (formatea la columna como texto)');
      return null;
    }
    return texto;
  }

  // ── Validaciones ──

  private async tanqueConPermiso(tx: Tx, id: number, autor: UsuarioSesion) {
    const tanque = await tx.tanque.findUnique({
      where: { id },
      select: { ...seleccionTanque, instalacion: { select: { baseId: true } } },
    });
    if (!tanque) throw new NotFoundException('No se encontró el tanque');
    const { instalacion, ...resto } = tanque;
    exigirBase(autor, instalacion.baseId);
    return resto;
  }

  private async validarInstalacion(
    tx: Tx,
    datos: Pick<EditarInstalacion, 'numero' | 'baseId' | 'tipoId'>,
    idActual?: number,
  ) {
    if (datos.baseId !== undefined) {
      const base = await tx.base.findFirst({ where: { id: datos.baseId, activo: true } });
      if (!base) throw new BadRequestException('La base indicada no existe o está inactiva');
    }
    if (datos.tipoId != null) {
      const tipo = await tx.catalogoItem.findFirst({
        where: { id: datos.tipoId, tipo: 'TIPO_INSTALACION', activo: true },
      });
      if (!tipo) {
        throw new BadRequestException(
          'El tipo indicado no existe en el catálogo de tipos de instalación',
        );
      }
    }
    if (datos.numero !== undefined) {
      const repetida = await tx.instalacion.findFirst({
        where: { numero: datos.numero, ...(idActual && { id: { not: idActual } }) },
        select: { id: true },
      });
      if (repetida) {
        throw new ConflictException(`Ya existe una instalación con el número ${datos.numero}`);
      }
    }
  }

  private async validarTanque(
    tx: Tx,
    instalacionId: number,
    datos: Pick<EditarTanque, 'serie' | 'tipoId'>,
    idActual?: number,
  ) {
    if (datos.tipoId != null) {
      const tipo = await tx.catalogoItem.findFirst({
        where: { id: datos.tipoId, tipo: 'TIPO_TANQUE', activo: true },
      });
      if (!tipo) {
        throw new BadRequestException(
          'El tipo indicado no existe en el catálogo de tipos de tanque',
        );
      }
    }
    if (datos.serie !== undefined) {
      const repetido = await tx.tanque.findFirst({
        where: { instalacionId, serie: datos.serie, ...(idActual && { id: { not: idActual } }) },
        select: { id: true },
      });
      if (repetido) {
        throw new ConflictException(
          `La instalación ya tiene un tanque con la serie ${datos.serie}`,
        );
      }
    }
  }
}
