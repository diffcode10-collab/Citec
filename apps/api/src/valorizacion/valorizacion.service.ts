import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  calcularDiferencias,
  calcularValorizacion,
  descripcionLineaGasto,
  lineaPideGrua,
  motivoNoEliminarVersion,
  planificarIncorporacion,
  planVacio,
  precioDesdeCosto,
  superaTolerancia,
  type LineaEntrada,
} from '@citec/shared';
import { ActividadesService } from '../actividades/actividades.service.js';
import { KitMaterialesService } from '../actividades/kit-materiales.service.js';
import { BitacoraService } from '../bitacora/bitacora.service.js';
import { exigirBase, UsuarioSesion } from '../comun/sesion.js';
import { firmasDelDocumento } from '../documentos/prevalorizacion.js';
import { Prisma } from '../generated/prisma/client.js';
import {
  EstadoValorizacion,
  Moneda,
  OrigenLinea,
  SeccionLinea,
  TipoDiferencia,
} from '../generated/prisma/enums.js';
import { MaterialesService } from '../materiales/materiales.service.js';
import { NotificacionesService } from '../notificaciones/notificaciones.service.js';
import { ParametrosService } from '../parametros/parametros.module.js';
import { PrismaService, Tx } from '../prisma/prisma.service.js';
import { TarifarioService } from '../tarifario/tarifario.service.js';
import { hoyEnLima } from '../tipo-cambio/tipo-cambio.module.js';
import { TipoCambioService } from '../tipo-cambio/tipo-cambio.module.js';
import {
  AgregarLinea,
  CerrarVersion,
  FirmasVersion,
  CompararVersiones,
  CrearVersion,
  EditarLinea,
  EliminarVersion,
  ObservarVersion,
  RegistrarMonto,
  ResolverSugerencias,
  ValidarVersion,
} from './esquemas.js';

/** Normaliza cualquier decimal (Prisma, decimal.js o texto) a `Prisma.Decimal`. */
const D = (valor: { toString(): string }) => new Prisma.Decimal(valor.toString());

/** Estados en los que se pueden cambiar las líneas. */
const ESTADOS_EDITABLES: EstadoValorizacion[] = ['BORRADOR', 'EN_ACTUALIZACION', 'OBSERVADA'];
/** Versiones posteriores a la PRELIMINAR que aún se están trabajando. */
const ESTADOS_ACTUALIZACION: EstadoValorizacion[] = ['EN_ACTUALIZACION', 'OBSERVADA'];
/** Una versión «abierta» impide abrir otra. PRELIMINAR y FINAL son las cerradas. */
const ESTADOS_ABIERTOS: EstadoValorizacion[] = [
  'BORRADOR',
  'EN_ACTUALIZACION',
  'POR_VALIDAR',
  'OBSERVADA',
];
const ESTADOS_CERRADOS: EstadoValorizacion[] = ['PRELIMINAR', 'FINAL'];

/**
 * Enlace trazable entre un adicional y su línea (sin cambiar el esquema): la línea con
 * `origen = ADICIONAL` lleva la descripción «Adicional #<id>: <descripción>». Un adicional se
 * considera incluido si alguna versión del servicio tiene una línea ADICIONAL con ese prefijo.
 */
const prefijoAdicional = (id: number) => `Adicional #${id}: `;
const PATRON_ADICIONAL = /^Adicional #(\d+): /;

const ETIQUETA_DIFERENCIA: Record<TipoDiferencia, string> = {
  D1: 'Δ1 (final − preliminar)',
  D2: 'Δ2 (presentado − final)',
  D3: 'Δ3 (aprobado − presentado)',
};

const seleccionLinea = {
  id: true,
  seccion: true,
  origen: true,
  orden: true,
  partidaId: true,
  materialId: true,
  perfilId: true,
  tipoOtroId: true,
  descripcion: true,
  unidad: true,
  cantidad: true,
  moneda: true,
  costoUnitario: true,
  monedaCosto: true,
  precioUnitario: true,
  montoPropuesto: true,
  tipoContratacion: true,
  proveedor: true,
  detalle: true,
  cobrable: true,
  aplicaRecargo: true,
  realizada: true,
  gastoDiaId: true,
  costoUsd: true,
  ingresoUsd: true,
  // REQ-058: de qué día del registro diario sale la línea (distintivo «Registro diario · Día n»).
  gastoDia: {
    select: { id: true, anuladoEn: true, dia: { select: { id: true, numero: true, fecha: true } } },
  },
} as const satisfies Prisma.LineaValorizacionSelect;

type LineaLeida = Prisma.LineaValorizacionGetPayload<{ select: typeof seleccionLinea }>;

const seleccionVersion = {
  id: true,
  servicioId: true,
  numero: true,
  estado: true,
  numeroCotizacion: true,
  tipoCambio: true,
  fechaTipoCambio: true,
  factorRentabilidad: true,
  recargoPorcentaje: true,
  igvPorcentaje: true,
  ingresoUsd: true,
  costoUsd: true,
  margenUsd: true,
  igvUsd: true,
  totalUsd: true,
  comentario: true,
  creadoEn: true,
  cerradoEn: true,
  validadoEn: true,
  validadoPor: { select: { id: true, nombre: true } },
  lineas: { select: seleccionLinea, orderBy: [{ orden: 'asc' }, { id: 'asc' }] },
} as const satisfies Prisma.VersionValorizacionSelect;

const seleccionDiferencia = {
  id: true,
  tipo: true,
  montoUsd: true,
  comentario: true,
  creadoEn: true,
  motivo: { select: { id: true, codigo: true, nombre: true } },
} as const satisfies Prisma.DiferenciaSelect;

const seleccionSugerencia = {
  id: true,
  partidaId: true,
  cantidadPropuesta: true,
  aceptada: true,
  cantidadAceptada: true,
  usuarioId: true,
  creadoEn: true,
  resueltoEn: true,
  partida: { select: { codigo: true, descripcion: true, unidad: true } },
} as const satisfies Prisma.SugerenciaPartidaSelect;

const seleccionSugerenciaMaterial = {
  id: true,
  materialId: true,
  cantidadPropuesta: true,
  facturable: true,
  aceptada: true,
  cantidadAceptada: true,
  usuarioId: true,
  creadoEn: true,
  resueltoEn: true,
  material: { select: { codigo: true, descripcion: true, unidad: true } },
} as const satisfies Prisma.SugerenciaMaterialSelect;

/** Descripción de la línea de un material (igual que al elegirlo en la ficha o el registro diario). */
const descripcionMaterial = (material: { codigo: string; descripcion: string }) =>
  `${material.codigo} · ${material.descripcion}`;

/** Capacidad de tanque (o ninguna, si la instalación no tiene tanques) y cuántos la tienen. */
export interface GrupoCapacidad {
  capacidad?: Prisma.Decimal;
  tanques: number;
}

type TarifaPropuesta = Awaited<
  ReturnType<ActividadesService['sugerencias']>
>[number]['partida']['tarifaVigente'];

/** Partida de la ayuda memoria con la cantidad propuesta para la instalación o el tanque. */
export interface PartidaPropuesta {
  partidaId: number;
  codigo: string;
  descripcion: string;
  unidad: string | null;
  obligatoria: boolean;
  cantidadPropuesta: Prisma.Decimal;
  /** Tarifa vigente hoy, solo de referencia: la ficha usa la de su fecha de cálculo. */
  tarifaVigente: TarifaPropuesta;
}

export interface PropuestaPartidas {
  grupos: GrupoCapacidad[];
  partidas: PartidaPropuesta[];
}

@Injectable()
export class ValorizacionService {
  private readonly logger = new Logger(ValorizacionService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly bitacora: BitacoraService,
    private readonly tarifario: TarifarioService,
    private readonly materiales: MaterialesService,
    private readonly parametros: ParametrosService,
    private readonly tipoCambio: TipoCambioService,
    private readonly actividades: ActividadesService,
    private readonly kit: KitMaterialesService,
    private readonly notificaciones: NotificacionesService,
  ) {}

  // ───────────── Consulta ─────────────

  /**
   * Última versión del servicio con el resumen de control: montos del servicio, diferencias
   * registradas, `paraRevision` y el estado de cada versión. `null` si aún no hay versiones.
   */
  async actual(servicioId: number, usuario: UsuarioSesion) {
    const servicio = await this.servicioConPermiso(this.prisma, servicioId, usuario);
    const version = await this.prisma.versionValorizacion.findFirst({
      where: { servicioId: servicio.id },
      orderBy: { numero: 'desc' },
      select: seleccionVersion,
    });
    if (!version) return null;
    const [versiones, control] = await Promise.all([
      this.prisma.versionValorizacion.findMany({
        where: { servicioId: servicio.id },
        orderBy: { numero: 'asc' },
        select: {
          id: true,
          numero: true,
          estado: true,
          ingresoUsd: true,
          totalUsd: true,
          comentario: true,
          creadoEn: true,
          cerradoEn: true,
          validadoEn: true,
          validadoPor: { select: { id: true, nombre: true } },
        },
      }),
      this.montosYDiferencias(this.prisma, servicio.id),
    ]);
    const { diferencias, ...montos } = control;
    const impedimentos = await this.impedimentosEliminar(this.prisma, servicioId, versiones);
    return {
      ...version,
      servicio: montos,
      diferencias,
      versiones: versiones.map((v) => ({ ...v, noEliminable: impedimentos.get(v.id) ?? null })),
    };
  }

  async obtenerVersion(versionId: number, usuario: UsuarioSesion) {
    const version = await this.prisma.versionValorizacion.findUnique({
      where: { id: versionId },
      select: { ...seleccionVersion, servicio: { select: { baseId: true } } },
    });
    if (!version) throw new NotFoundException('No se encontró la valorización');
    const { servicio, ...resto } = version;
    exigirBase(usuario, servicio.baseId);
    return resto;
  }

  async diferencias(servicioId: number, usuario: UsuarioSesion) {
    await this.servicioConPermiso(this.prisma, servicioId, usuario);
    return this.prisma.diferencia.findMany({
      where: { servicioId },
      orderBy: { tipo: 'asc' },
      select: seleccionDiferencia,
    });
  }

  // ───────────── Versión (prevalorización) ─────────────

  /** Abre la prevalorización (v1) en BORRADOR con el snapshot de tipo de cambio, factor, recargo e IGV. */
  async crearVersion(servicioId: number, datos: CrearVersion, autor: UsuarioSesion) {
    return this.prisma.$transaction((tx) => this.crearVersionEnTx(tx, servicioId, datos, autor));
  }

  /** Igual que `crearVersion`, dentro de una transacción ya abierta (alta guiada, REQ-052). */
  async crearVersionEnTx(tx: Tx, servicioId: number, datos: CrearVersion, autor: UsuarioSesion) {
    const servicio = await this.servicioConPermiso(tx, servicioId, autor);
    if (servicio.anuladoEn) throw new ConflictException('El servicio está anulado');
    const previa = await tx.versionValorizacion.findFirst({
      where: { servicioId },
      orderBy: { numero: 'desc' },
      select: { estado: true },
    });
    if (previa?.estado === 'BORRADOR') {
      throw new ConflictException('Ya hay una versión en borrador; ciérrala antes de abrir otra');
    }
    if (previa) {
      throw new ConflictException(
        'La prevalorización ya se cerró; usa «nueva versión» para actualizar la valorización',
      );
    }

    const fecha = datos.fechaCalculo ?? servicio.fechaAsignacion;
    const tc = await this.tipoCambio.vigente(fecha, tx);
    const factorRentabilidad = await this.parametros.numero('FACTOR_RENTABILIDAD', tx);
    const igvPorcentaje = await this.parametros.numero('IGV', tx);
    const recargoPorcentaje = servicio.condicionHoraria?.recargoPorcentaje ?? new Prisma.Decimal(0);

    const version = await tx.versionValorizacion.create({
      data: {
        servicioId,
        numero: 1,
        estado: 'BORRADOR',
        tipoCambio: tc.venta,
        fechaTipoCambio: new Date(`${tc.fechaUsada}T00:00:00.000Z`),
        factorRentabilidad,
        recargoPorcentaje,
        igvPorcentaje,
        creadoPorId: autor.id,
      },
      select: { id: true },
    });
    await this.bitacora.registrar(
      {
        entidad: 'VersionValorizacion',
        entidadId: version.id,
        accion: 'CREAR',
        despues: { servicioId, numero: 1, estado: 'BORRADOR' },
        usuarioId: autor.id,
      },
      tx,
    );
    return this.leerVersion(tx, version.id);
  }

  async agregarLinea(versionId: number, entrada: AgregarLinea, autor: UsuarioSesion) {
    // El alquiler de grúa siempre va en su sección: así se compara con el monto propuesto.
    const datos: AgregarLinea = {
      ...entrada,
      seccion: entrada.tipoContratacion === 'GRUA' ? SeccionLinea.GRUA : entrada.seccion,
    };
    const guardada = await this.prisma.$transaction(async (tx) => {
      const version = await this.versionEnEstado(tx, versionId, autor, ESTADOS_EDITABLES);
      const { moneda, costoUnitario, monedaCosto, precioUnitario, unidad } =
        await this.resolverPrecio(tx, version, datos);
      const orden = await this.siguienteOrden(tx, versionId);
      // En la prevalorización la línea es PREVALORIZADA; en una actualización, un AJUSTE.
      const origen: OrigenLinea =
        version.estado === 'BORRADOR' ? OrigenLinea.PREVALORIZADA : OrigenLinea.AJUSTE;
      const creada = await tx.lineaValorizacion.create({
        data: {
          versionId,
          seccion: datos.seccion,
          origen,
          orden,
          partidaId: datos.partidaId ?? null,
          materialId: datos.materialId ?? null,
          perfilId: datos.perfilId ?? null,
          tipoOtroId: datos.tipoOtroId ?? null,
          descripcion: datos.descripcion,
          unidad,
          cantidad: datos.cantidad,
          moneda,
          costoUnitario,
          monedaCosto,
          precioUnitario,
          montoPropuesto: datos.montoPropuesto ?? null,
          tipoContratacion: datos.tipoContratacion ?? null,
          proveedor: datos.proveedor ?? null,
          detalle: datos.detalle ?? null,
          cobrable: datos.cobrable ?? true,
          aplicaRecargo: datos.aplicaRecargo ?? datos.seccion === SeccionLinea.MANO_OBRA,
        },
        select: seleccionLinea,
      });
      await this.recalcular(tx, versionId);
      await this.bitacora.registrar(
        {
          entidad: 'VersionValorizacion',
          entidadId: versionId,
          accion: 'LINEA_AGREGADA',
          despues: creada,
          usuarioId: autor.id,
        },
        tx,
      );
      return this.leerVersion(tx, versionId);
    });
    await this.avisarGrua(guardada);
    return guardada;
  }

  /** REQ-147: si la ficha pide una grúa, Gerencia se entera (una vez por servicio). */
  private async avisarGrua(version: { servicioId: number; lineas: LineaLeida[] }) {
    if (!version.lineas.some(lineaPideGrua)) return;
    try {
      await this.notificaciones.avisarGruasSolicitadas(version.servicioId);
    } catch (error) {
      // La línea ya se guardó: la revisión periódica vuelve a intentar el aviso.
      this.logger.warn(`No se pudo avisar la grúa del servicio ${version.servicioId}: ${error}`);
    }
  }

  async editarLinea(versionId: number, lineaId: number, datos: EditarLinea, autor: UsuarioSesion) {
    const guardada = await this.prisma.$transaction(async (tx) => {
      await this.versionEnEstado(tx, versionId, autor, ESTADOS_EDITABLES);
      const antes = await this.lineaDeVersion(tx, versionId, lineaId);
      if (antes.origen === OrigenLinea.ADICIONAL && datos.descripcion !== undefined) {
        const prefijo = PATRON_ADICIONAL.exec(antes.descripcion)?.[0];
        if (prefijo && !datos.descripcion.startsWith(prefijo)) {
          throw new BadRequestException(
            `La descripción de una línea de adicional debe conservar el prefijo «${prefijo.trim()}»`,
          );
        }
      }
      const seccion = this.seccionContratada(antes, datos.tipoContratacion);
      await tx.lineaValorizacion.update({
        where: { id: lineaId },
        data: {
          seccion,
          tipoContratacion: datos.tipoContratacion,
          proveedor: datos.proveedor,
          detalle: datos.detalle,
          monedaCosto: datos.monedaCosto,
          descripcion: datos.descripcion,
          unidad: datos.unidad,
          cantidad: datos.cantidad,
          costoUnitario: datos.costoUnitario,
          precioUnitario: datos.precioUnitario,
          moneda: datos.moneda,
          cobrable: datos.cobrable,
          aplicaRecargo: datos.aplicaRecargo,
          montoPropuesto: datos.montoPropuesto,
        },
      });
      await this.recalcular(tx, versionId);
      const despues = await this.lineaDeVersion(tx, versionId, lineaId);
      await this.bitacora.registrar(
        {
          entidad: 'VersionValorizacion',
          entidadId: versionId,
          accion: 'LINEA_EDITADA',
          antes,
          despues,
          usuarioId: autor.id,
        },
        tx,
      );
      return this.leerVersion(tx, versionId);
    });
    await this.avisarGrua(guardada);
    return guardada;
  }

  /**
   * Sección de una línea de B.3 al cambiar qué se contrata: la grúa tiene la suya y lo demás va en
   * «otros». `undefined` si no cambia.
   */
  private seccionContratada(
    antes: LineaLeida,
    tipo: EditarLinea['tipoContratacion'],
  ): SeccionLinea | undefined {
    if (tipo === undefined || tipo === antes.tipoContratacion) return undefined;
    const deB3: SeccionLinea[] = [SeccionLinea.OTRO, SeccionLinea.GRUA, SeccionLinea.FACILIDAD];
    if (!deB3.includes(antes.seccion)) {
      throw new BadRequestException(
        'Lo que se contrata a un tercero va en B.3 Facilidades y otras actividades',
      );
    }
    if (tipo === 'GRUA') return SeccionLinea.GRUA;
    return tipo || antes.seccion === SeccionLinea.GRUA ? SeccionLinea.OTRO : undefined;
  }

  /**
   * Mientras la versión está abierta (borrador o actualización), una línea aún se puede quitar:
   * no es un registro cerrado y la versión anterior conserva su copia. Queda en la bitácora.
   */
  async quitarLinea(versionId: number, lineaId: number, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      await this.versionEnEstado(tx, versionId, autor, ESTADOS_EDITABLES);
      const antes = await this.lineaDeVersion(tx, versionId, lineaId);
      if (antes.gastoDiaId !== null) {
        // Volvería a entrar con la próxima incorporación: el gasto se anula en su día.
        throw new ConflictException(
          'La línea viene del registro diario: anula el gasto en la pestaña Ejecución (queda como no realizada)',
        );
      }
      await tx.lineaValorizacion.delete({ where: { id: lineaId } });
      await this.recalcular(tx, versionId);
      await this.bitacora.registrar(
        {
          entidad: 'VersionValorizacion',
          entidadId: versionId,
          accion: 'LINEA_QUITADA',
          antes,
          usuarioId: autor.id,
        },
        tx,
      );
      return this.leerVersion(tx, versionId);
    });
  }

  /** Cierra la prevalorización como PRELIMINAR (solo lectura) y le asigna el número de cotización. */
  async cerrar(versionId: number, datos: CerrarVersion, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      const version = await this.versionEnEstado(tx, versionId, autor, ['BORRADOR']);
      const lineas = await tx.lineaValorizacion.count({ where: { versionId } });
      if (lineas === 0) {
        throw new BadRequestException('No se puede cerrar una valorización sin líneas');
      }
      const totales = await this.recalcular(tx, versionId);
      const numeroCotizacion =
        datos.numeroCotizacion ?? (await this.siguienteCotizacion(tx, version.baseCodigo));
      await tx.versionValorizacion.update({
        where: { id: versionId },
        data: { estado: 'PRELIMINAR', numeroCotizacion, cerradoEn: new Date() },
      });
      // Monto preliminar de control del servicio (ingreso en USD sin IGV).
      await tx.servicio.update({
        where: { id: version.servicioId },
        data: { montoPreliminar: totales.ingresoUsd },
      });
      await this.bitacora.registrar(
        {
          entidad: 'VersionValorizacion',
          entidadId: versionId,
          accion: 'CERRAR_PRELIMINAR',
          antes: { estado: 'BORRADOR' },
          despues: { estado: 'PRELIMINAR', numeroCotizacion, ingresoUsd: totales.ingresoUsd },
          usuarioId: autor.id,
        },
        tx,
      );
      return this.leerVersion(tx, versionId);
    });
  }

  // ───────────── Eliminar una versión que sobra (REQ-142) ─────────────

  /** Por qué no se puede eliminar cada versión del servicio (`null` si se puede). */
  private async impedimentosEliminar(
    db: Tx | PrismaService,
    servicioId: number,
    versiones: { id: number; numero: number; estado: EstadoValorizacion }[],
  ): Promise<Map<number, string | null>> {
    const [servicio, conGastos, conCampo] = await Promise.all([
      db.servicio.findUniqueOrThrow({
        where: { id: servicioId },
        select: { estado: true, inicioReal: true, anuladoEn: true, montoPresentado: true },
      }),
      db.lineaValorizacion.findMany({
        where: { version: { servicioId }, gastoDiaId: { not: null } },
        distinct: ['versionId'],
        select: { versionId: true },
      }),
      db.lineaValorizacion.findMany({
        where: { version: { servicioId }, trabajoCampo: { isNot: null } },
        distinct: ['versionId'],
        select: { versionId: true },
      }),
    ]);
    return new Map(
      versiones.map((version) => [
        version.id,
        motivoNoEliminarVersion({
          version,
          hayPosteriores: versiones.some((v) => v.numero > version.numero),
          tieneRegistroDiario: conGastos.some((l) => l.versionId === version.id),
          tieneTrabajoCampo: conCampo.some((l) => l.versionId === version.id),
          servicio,
        }),
      ]),
    );
  }

  /**
   * Elimina una versión que sobra, con sus líneas y sugerencias. A pedido de CITEC se borra de
   * verdad: la bitácora guarda el motivo y la copia completa. Si era la preliminar, el servicio
   * vuelve a quedar sin prevalorización.
   */
  async eliminar(versionId: number, { motivo }: EliminarVersion, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      const actual = await tx.versionValorizacion.findUnique({
        where: { id: versionId },
        select: { servicioId: true, servicio: { select: { baseId: true } } },
      });
      if (!actual) throw new NotFoundException('No se encontró la valorización');
      exigirBase(autor, actual.servicio.baseId);
      const { servicioId } = actual;
      // Nadie programa, inicia ni abre otra versión del servicio mientras se decide.
      await tx.$queryRaw`SELECT id FROM servicio WHERE id = ${servicioId} FOR UPDATE`;
      const versiones = await tx.versionValorizacion.findMany({
        where: { servicioId },
        select: { id: true, numero: true, estado: true },
      });
      const version = versiones.find((v) => v.id === versionId);
      if (!version) throw new NotFoundException('No se encontró la valorización');
      const impedimento = (await this.impedimentosEliminar(tx, servicioId, versiones)).get(
        versionId,
      );
      if (impedimento) {
        throw new ConflictException(
          `No se puede eliminar la versión ${version.numero}: ${impedimento}`,
        );
      }

      const copia = await this.leerVersion(tx, versionId);
      await tx.sugerenciaPartida.deleteMany({ where: { versionId } });
      await tx.sugerenciaMaterial.deleteMany({ where: { versionId } });
      await tx.lineaValorizacion.deleteMany({ where: { versionId } });
      await tx.versionValorizacion.delete({ where: { id: versionId } });
      if (version.estado === 'PRELIMINAR') {
        await tx.servicio.update({ where: { id: servicioId }, data: { montoPreliminar: null } });
      }
      await this.bitacora.registrar(
        {
          entidad: 'VersionValorizacion',
          entidadId: versionId,
          accion: 'ELIMINAR',
          antes: copia,
          motivo,
          usuarioId: autor.id,
        },
        tx,
      );
      return { id: versionId, eliminada: true };
    });
  }

  // ───────────── Firmas del documento (REQ-090) ─────────────

  private static readonly seleccionFirmas = {
    firmaElaboradoNombre: true,
    firmaElaboradoCargo: true,
    firmaRevisadoNombre: true,
    firmaRevisadoCargo: true,
    creadoPor: { select: { nombre: true, rol: true } },
    servicio: { select: { baseId: true, ingenieroSolgas: true } },
  } as const satisfies Prisma.VersionValorizacionSelect;

  /** Firmas que imprimirá el documento: lo escrito o, si está vacío, los valores por defecto. */
  async firmas(versionId: number, usuario: UsuarioSesion) {
    const version = await this.prisma.versionValorizacion.findUnique({
      where: { id: versionId },
      select: ValorizacionService.seleccionFirmas,
    });
    if (!version) throw new NotFoundException('No se encontró la valorización');
    exigirBase(usuario, version.servicio.baseId);
    return firmasDelDocumento(version);
  }

  /** Solo mientras la versión se puede editar: una cerrada conserva las firmas con que se cerró. */
  async guardarFirmas(versionId: number, datos: FirmasVersion, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      await this.versionEnEstado(tx, versionId, autor, ['BORRADOR', 'EN_ACTUALIZACION']);
      const campos = {
        firmaElaboradoNombre: true,
        firmaElaboradoCargo: true,
        firmaRevisadoNombre: true,
        firmaRevisadoCargo: true,
      } as const;
      const antes = await tx.versionValorizacion.findUniqueOrThrow({
        where: { id: versionId },
        select: campos,
      });
      const despues = await tx.versionValorizacion.update({
        where: { id: versionId },
        data: {
          firmaElaboradoNombre: datos.elaboradoNombre,
          firmaElaboradoCargo: datos.elaboradoCargo,
          firmaRevisadoNombre: datos.revisadoNombre,
          firmaRevisadoCargo: datos.revisadoCargo,
        },
        select: ValorizacionService.seleccionFirmas,
      });
      await this.bitacora.registrar(
        {
          entidad: 'VersionValorizacion',
          entidadId: versionId,
          accion: 'EDITAR_FIRMAS',
          antes,
          despues: {
            firmaElaboradoNombre: despues.firmaElaboradoNombre,
            firmaElaboradoCargo: despues.firmaElaboradoCargo,
            firmaRevisadoNombre: despues.firmaRevisadoNombre,
            firmaRevisadoCargo: despues.firmaRevisadoCargo,
          },
          usuarioId: autor.id,
        },
        tx,
      );
      return firmasDelDocumento(despues);
    });
  }

  // ───────────── Valorización final (REQ-031) ─────────────

  /**
   * Abre la versión siguiente en EN_ACTUALIZACION copiando las líneas (con sus valores congelados)
   * y el snapshot de parámetros de la última versión cerrada, y agrega como líneas ADICIONAL los
   * adicionales AUTORIZADOS y no anulados que aún no están en ninguna versión.
   * La versión cerrada no se toca: la PRELIMINAR nunca se modifica.
   */
  async nuevaVersion(servicioId: number, autor: UsuarioSesion) {
    return this.prisma.$transaction((tx) => this.abrirVersionEnTx(tx, servicioId, autor));
  }

  /**
   * Igual que `nuevaVersion`, dentro de una transacción ya abierta. Además de la copia y los
   * adicionales, incorpora el registro diario (REQ-058): los gastos de los días cerrados que aún
   * no están en ninguna versión.
   */
  async abrirVersionEnTx(tx: Tx, servicioId: number, autor: UsuarioSesion) {
    const servicio = await this.servicioConPermiso(tx, servicioId, autor);
    if (servicio.anuladoEn) throw new ConflictException('El servicio está anulado');
    const versiones = await tx.versionValorizacion.findMany({
      where: { servicioId },
      orderBy: { numero: 'desc' },
      select: { id: true, numero: true, estado: true },
    });
    if (!versiones.some((v) => v.estado === 'PRELIMINAR')) {
      throw new ConflictException(
        'Primero cierra la prevalorización como PRELIMINAR; luego se abre la versión nueva',
      );
    }
    const abierta = versiones.find((v) => ESTADOS_ABIERTOS.includes(v.estado));
    if (abierta) {
      throw new ConflictException(
        `Ya hay una versión abierta (v${abierta.numero}, ${abierta.estado}); termínala antes de abrir otra`,
      );
    }
    if (servicio.montoPresentado !== null) {
      throw new ConflictException(
        'El servicio ya tiene monto presentado; la valorización final no se puede reabrir',
      );
    }
    const base = versiones.find((v) => ESTADOS_CERRADOS.includes(v.estado))!;
    const origen = await tx.versionValorizacion.findUniqueOrThrow({
      where: { id: base.id },
      select: {
        numeroCotizacion: true,
        tipoCambio: true,
        fechaTipoCambio: true,
        factorRentabilidad: true,
        recargoPorcentaje: true,
        igvPorcentaje: true,
        lineas: { select: seleccionLinea, orderBy: [{ orden: 'asc' }, { id: 'asc' }] },
      },
    });
    const numero = versiones[0]!.numero + 1;
    const version = await tx.versionValorizacion.create({
      data: {
        servicioId,
        numero,
        estado: 'EN_ACTUALIZACION',
        numeroCotizacion: origen.numeroCotizacion,
        tipoCambio: origen.tipoCambio,
        fechaTipoCambio: origen.fechaTipoCambio,
        factorRentabilidad: origen.factorRentabilidad,
        recargoPorcentaje: origen.recargoPorcentaje,
        igvPorcentaje: origen.igvPorcentaje,
        creadoPorId: autor.id,
      },
      select: { id: true },
    });

    // Copia fiel de las líneas: mismos precios, costos y moneda (valores congelados).
    if (origen.lineas.length > 0) {
      await tx.lineaValorizacion.createMany({
        data: origen.lineas.map((l, i) => ({
          versionId: version.id,
          seccion: l.seccion,
          origen: l.origen,
          orden: i,
          partidaId: l.partidaId,
          materialId: l.materialId,
          perfilId: l.perfilId,
          tipoOtroId: l.tipoOtroId,
          descripcion: l.descripcion,
          unidad: l.unidad,
          cantidad: l.cantidad,
          moneda: l.moneda,
          costoUnitario: l.costoUnitario,
          monedaCosto: l.monedaCosto,
          precioUnitario: l.precioUnitario,
          montoPropuesto: l.montoPropuesto,
          tipoContratacion: l.tipoContratacion,
          proveedor: l.proveedor,
          detalle: l.detalle,
          cobrable: l.cobrable,
          aplicaRecargo: l.aplicaRecargo,
          realizada: l.realizada,
          gastoDiaId: l.gastoDiaId,
          costoUsd: l.costoUsd,
          ingresoUsd: l.ingresoUsd,
        })),
      });
    }

    const incluidos = await this.adicionalesIncluidos(tx, servicioId);
    const adicionales = (
      await tx.adicional.findMany({
        where: { servicioId, estado: 'AUTORIZADO', anuladoEn: null },
        orderBy: { id: 'asc' },
        select: {
          id: true,
          partidaId: true,
          descripcion: true,
          cantidad: true,
          montoUsd: true,
          partida: { select: { unidad: true } },
        },
      })
    ).filter((a) => !incluidos.has(a.id));
    if (adicionales.length > 0) {
      await tx.lineaValorizacion.createMany({
        data: adicionales.map((a, i) => {
          // `montoUsd` es el monto total autorizado: precio unitario = monto / cantidad.
          const cantidad = D(a.cantidad).gt(0) ? D(a.cantidad) : new Prisma.Decimal(1);
          return {
            versionId: version.id,
            seccion: a.partidaId ? SeccionLinea.ACTIVIDAD_SECUNDARIA : SeccionLinea.OTRO,
            origen: OrigenLinea.ADICIONAL,
            orden: origen.lineas.length + i,
            partidaId: a.partidaId,
            descripcion: `${prefijoAdicional(a.id)}${a.descripcion}`.slice(0, 400),
            unidad: a.partida?.unidad ?? null,
            cantidad,
            moneda: Moneda.USD,
            costoUnitario: new Prisma.Decimal(0),
            precioUnitario: D(a.montoUsd)
              .div(cantidad)
              .toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP),
            cobrable: true,
            aplicaRecargo: false,
          };
        }),
      });
    }

    const totales = await this.recalcular(tx, version.id);
    await this.bitacora.registrar(
      {
        entidad: 'VersionValorizacion',
        entidadId: version.id,
        accion: 'CREAR',
        despues: {
          servicioId,
          numero,
          estado: 'EN_ACTUALIZACION',
          copiaDeVersionId: base.id,
          lineasCopiadas: origen.lineas.length,
          adicionalesIncluidos: adicionales.map((a) => a.id),
          ingresoUsd: totales.ingresoUsd,
        },
        usuarioId: autor.id,
      },
      tx,
    );
    await this.incorporarRegistroDiarioEnTx(tx, version.id, autor);
    return this.leerVersion(tx, version.id);
  }

  // ───────────── Registro diario (REQ-058) ─────────────

  /**
   * Lleva el registro diario a la valorización (al cerrar un día, o al registrar o anular un
   * gasto de un día ya cerrado):
   * - versión abierta (EN_ACTUALIZACION u OBSERVADA): se incorpora ahí;
   * - última versión PRELIMINAR y hay gastos por incorporar: se abre la siguiente versión (con
   *   la misma lógica de «nueva versión»), que los incorpora;
   * - BORRADOR, POR_VALIDAR o FINAL: no se toca; entra en la siguiente versión.
   * La PRELIMINAR nunca se modifica. Devuelve la versión que cambió (o `null`).
   */
  async alimentarRegistroDiarioEnTx(tx: Tx, servicioId: number, autor: UsuarioSesion) {
    const ultima = await tx.versionValorizacion.findFirst({
      where: { servicioId },
      orderBy: { numero: 'desc' },
      select: { id: true, estado: true, servicio: { select: { montoPresentado: true } } },
    });
    if (!ultima) return null;
    if (ESTADOS_ACTUALIZACION.includes(ultima.estado)) {
      const cambio = await this.incorporarRegistroDiarioEnTx(tx, ultima.id, autor);
      return cambio ? { ...cambio, versionNueva: false } : null;
    }
    if (ultima.estado !== 'PRELIMINAR' || ultima.servicio.montoPresentado !== null) return null;
    const porIncorporar = await tx.gastoDia.count({
      where: {
        anuladoEn: null,
        dia: { servicioId, estado: 'EJECUTADO' },
        lineas: { none: {} },
      },
    });
    if (porIncorporar === 0) return null;
    const version = await this.abrirVersionEnTx(tx, servicioId, autor);
    const agregadas = version.lineas.filter((l) => l.origen === OrigenLinea.REGISTRO_DIARIO).length;
    return {
      versionId: version.id,
      numero: version.numero,
      estado: version.estado,
      agregadas,
      versionNueva: true,
    };
  }

  /**
   * Incorpora el registro diario a una versión abierta (EN_ACTUALIZACION u OBSERVADA). Es
   * idempotente (ver `planificarIncorporacion`): agrega como líneas REGISTRO_DIARIO los gastos de
   * días cerrados que no están en ninguna versión, deja no realizadas las líneas de gastos
   * anulados y, cuando entran las primeras horas-hombre o movilización reales, las estimadas de
   * B.1 / B.2. El precio es costo × factor de la versión. En otro estado no hace nada.
   */
  async incorporarRegistroDiarioEnTx(tx: Tx, versionId: number, autor: UsuarioSesion) {
    const version = await tx.versionValorizacion.findUniqueOrThrow({
      where: { id: versionId },
      select: {
        id: true,
        numero: true,
        estado: true,
        servicioId: true,
        factorRentabilidad: true,
        fechaTipoCambio: true,
      },
    });
    if (!ESTADOS_ACTUALIZACION.includes(version.estado)) return null;

    // Consultas en serie: una transacción usa una sola conexión.
    const lineas = await tx.lineaValorizacion.findMany({
      where: { versionId },
      select: { id: true, seccion: true, origen: true, gastoDiaId: true, realizada: true },
    });
    const gastos = await tx.gastoDia.findMany({
      where: { dia: { servicioId: version.servicioId, estado: 'EJECUTADO' } },
      orderBy: [{ dia: { fecha: 'asc' } }, { id: 'asc' }],
      select: {
        id: true,
        seccion: true,
        perfilId: true,
        materialId: true,
        tipoOtroId: true,
        descripcion: true,
        unidad: true,
        cantidad: true,
        moneda: true,
        costoUnitario: true,
        cobrable: true,
        anuladoEn: true,
        dia: { select: { numero: true, fecha: true } },
      },
    });
    const incluidas = await tx.lineaValorizacion.findMany({
      where: { gastoDiaId: { not: null }, version: { servicioId: version.servicioId } },
      select: { gastoDiaId: true },
    });
    const plan = planificarIncorporacion(
      lineas,
      gastos.map((g) => ({ id: g.id, seccion: g.seccion, anulado: g.anuladoEn !== null })),
      new Set(incluidas.map((l) => l.gastoDiaId!)),
    );
    if (planVacio(plan)) return null;

    const porId = new Map(gastos.map((g) => [g.id, g]));
    let orden = await this.siguienteOrden(tx, versionId);
    for (const gastoId of plan.agregar) {
      const g = porId.get(gastoId)!;
      const descripcion = descripcionLineaGasto(g.dia.numero, g.dia.fecha, g.descripcion);
      // Mismo cálculo que una línea no contractual: precio = costo × factor de la versión.
      const precio = await this.resolverPrecio(tx, version, {
        seccion: g.seccion,
        descripcion,
        unidad: g.unidad,
        cantidad: D(g.cantidad),
        costoUnitario: D(g.costoUnitario),
        moneda: g.moneda,
      });
      await tx.lineaValorizacion.create({
        data: {
          versionId,
          seccion: g.seccion,
          origen: OrigenLinea.REGISTRO_DIARIO,
          orden: orden++,
          gastoDiaId: g.id,
          perfilId: g.perfilId,
          materialId: g.materialId,
          tipoOtroId: g.tipoOtroId,
          descripcion,
          cantidad: g.cantidad,
          ...precio,
          cobrable: g.cobrable,
          aplicaRecargo: g.seccion === SeccionLinea.MANO_OBRA,
        },
      });
    }
    const noRealizadas = [...plan.anularLineas, ...plan.estimadasNoRealizadas];
    if (noRealizadas.length > 0) {
      await tx.lineaValorizacion.updateMany({
        where: { id: { in: noRealizadas }, versionId },
        data: { realizada: false },
      });
    }
    const totales = await this.recalcular(tx, versionId);
    await this.bitacora.registrar(
      {
        entidad: 'VersionValorizacion',
        entidadId: versionId,
        accion: 'REGISTRO_DIARIO_INCORPORADO',
        despues: {
          gastosAgregados: plan.agregar,
          lineasDeGastosAnulados: plan.anularLineas,
          estimadasNoRealizadas: plan.estimadasNoRealizadas,
          ingresoUsd: totales.ingresoUsd,
        },
        usuarioId: autor.id,
      },
      tx,
    );
    return {
      versionId,
      numero: version.numero,
      estado: version.estado,
      agregadas: plan.agregar.length,
    };
  }

  /**
   * Marca si una partida se realizó. Una línea con `realizada = false` conserva su cantidad
   * registrada pero queda fuera del cálculo (sus subtotales pasan a 0 y no suma a los totales).
   */
  async marcarRealizada(
    versionId: number,
    lineaId: number,
    realizada: boolean,
    autor: UsuarioSesion,
  ) {
    return this.prisma.$transaction(async (tx) => {
      await this.versionEnEstado(tx, versionId, autor, ESTADOS_ACTUALIZACION);
      const antes = await this.lineaDeVersion(tx, versionId, lineaId);
      if (realizada && antes.gastoDia?.anuladoEn) {
        throw new ConflictException('El gasto del registro diario está anulado: no se realizó');
      }
      await tx.lineaValorizacion.update({ where: { id: lineaId }, data: { realizada } });
      await this.recalcular(tx, versionId);
      await this.bitacora.registrar(
        {
          entidad: 'VersionValorizacion',
          entidadId: versionId,
          accion: 'LINEA_REALIZADA',
          antes: { lineaId, realizada: antes.realizada },
          despues: { lineaId, realizada },
          usuarioId: autor.id,
        },
        tx,
      );
      return this.leerVersion(tx, versionId);
    });
  }

  /**
   * Envía la versión a validación (POR_VALIDAR). Si el servicio está culminado y aún no tiene
   * `valorizadoEn`, este es el momento que mide la regla de las 12 h (R3).
   */
  async enviarValidacion(versionId: number, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      const version = await this.versionEnEstado(tx, versionId, autor, ESTADOS_ACTUALIZACION);
      // REQ-058: la valorización se arma con lo registrado en los días; no se envía con días
      // por trabajar.
      const pendientes = await tx.servicioDia.findMany({
        where: { servicioId: version.servicioId, estado: { in: ['PROGRAMADO', 'EN_CURSO'] } },
        orderBy: { fecha: 'asc' },
        select: { numero: true },
      });
      if (pendientes.length > 0) {
        throw new ConflictException(
          `Quedan ${pendientes.length} día(s) por trabajar (día ${pendientes.map((d) => d.numero).join(', ')}): ` +
            'ciérralos en la pestaña Ejecución antes de enviar la valorización a validación',
        );
      }
      await this.incorporarRegistroDiarioEnTx(tx, versionId, autor);
      const lineas = await tx.lineaValorizacion.findMany({
        where: { versionId },
        select: { descripcion: true, seccion: true, costoUnitario: true, realizada: true },
      });
      if (lineas.length === 0) {
        throw new BadRequestException(
          'No se puede enviar a validación una valorización sin líneas',
        );
      }
      const sinCosto = lineas.find(
        (l) =>
          (l.seccion === SeccionLinea.OTRO || l.seccion === SeccionLinea.GRUA) &&
          l.realizada !== false &&
          D(l.costoUnitario).lte(0),
      );
      if (sinCosto) {
        throw new BadRequestException(
          `La línea «${sinCosto.descripcion}» (grúa u otros) debe registrar su costo antes de enviarla a validación`,
        );
      }
      const totales = await this.recalcular(tx, versionId);
      await tx.versionValorizacion.update({
        where: { id: versionId },
        data: { estado: 'POR_VALIDAR' },
      });

      const servicio = await tx.servicio.findUniqueOrThrow({
        where: { id: version.servicioId },
        select: { culminadoEn: true, valorizadoEn: true, fueraDePlazo: true },
      });
      if (servicio.culminadoEn && !servicio.valorizadoEn) {
        const ahora = new Date();
        const horas = await this.parametros.numero('HORAS_VALORIZACION', tx);
        const transcurridoMs = new Prisma.Decimal(ahora.getTime() - servicio.culminadoEn.getTime());
        const fueraDePlazo = transcurridoMs.gt(horas.times(3_600_000));
        await tx.servicio.update({
          where: { id: version.servicioId },
          data: { valorizadoEn: ahora, fueraDePlazo },
        });
        await this.bitacora.registrar(
          {
            entidad: 'Servicio',
            entidadId: version.servicioId,
            accion: 'VALORIZADO',
            antes: { valorizadoEn: null, fueraDePlazo: servicio.fueraDePlazo },
            despues: { valorizadoEn: ahora, fueraDePlazo, horasPlazo: horas },
            usuarioId: autor.id,
          },
          tx,
        );
      }
      await this.bitacora.registrar(
        {
          entidad: 'VersionValorizacion',
          entidadId: versionId,
          accion: 'ENVIAR_VALIDACION',
          antes: { estado: version.estado },
          despues: { estado: 'POR_VALIDAR', ingresoUsd: totales.ingresoUsd },
          usuarioId: autor.id,
        },
        tx,
      );
      return this.leerVersion(tx, versionId);
    });
  }

  /**
   * Regla R4: Coordinación pasa la versión a FINAL. Fija el monto final del servicio, registra
   * Δ1 = final − preliminar (con motivo y comentario si no es cero) y marca `paraRevision` si la
   * variación supera la tolerancia.
   */
  async validar(versionId: number, datos: ValidarVersion, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      const version = await this.versionEnEstado(tx, versionId, autor, ['POR_VALIDAR']);
      const servicio = await tx.servicio.findUniqueOrThrow({
        where: { id: version.servicioId },
        select: { montoPreliminar: true, montoFinal: true, paraRevision: true },
      });
      if (servicio.montoPreliminar === null) {
        throw new ConflictException('El servicio no tiene monto preliminar');
      }
      const final = D(version.ingresoUsd);
      const d1 = D(calcularDiferencias({ preliminar: servicio.montoPreliminar, final }).d1!);
      if (!d1.isZero()) await this.exigirSustento(tx, datos, 'D1', d1);
      const tolerancia = await this.parametros.numero('TOLERANCIA', tx);
      const paraRevision = superaTolerancia(servicio.montoPreliminar, final, tolerancia);
      const ahora = new Date();

      await tx.versionValorizacion.update({
        where: { id: versionId },
        data: { estado: 'FINAL', validadoPorId: autor.id, validadoEn: ahora, cerradoEn: ahora },
      });
      await tx.servicio.update({
        where: { id: version.servicioId },
        data: { montoFinal: final, paraRevision },
      });
      await this.guardarDiferencia(tx, version.servicioId, 'D1', d1, datos);
      await this.bitacora.registrar(
        {
          entidad: 'VersionValorizacion',
          entidadId: versionId,
          accion: 'VALIDAR',
          antes: { estado: 'POR_VALIDAR' },
          despues: { estado: 'FINAL', validadoEn: ahora },
          usuarioId: autor.id,
        },
        tx,
      );
      await this.bitacora.registrar(
        {
          entidad: 'Servicio',
          entidadId: version.servicioId,
          accion: 'MONTO_FINAL',
          antes: { montoFinal: servicio.montoFinal, paraRevision: servicio.paraRevision },
          despues: { montoFinal: final, paraRevision, d1, tolerancia },
          motivo: datos.comentario ?? null,
          usuarioId: autor.id,
        },
        tx,
      );
      return this.leerVersion(tx, versionId);
    });
  }

  /** Coordinación observa la versión (comentario obligatorio); desde OBSERVADA se edita y reenvía. */
  async observar(versionId: number, datos: ObservarVersion, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      await this.versionEnEstado(tx, versionId, autor, ['POR_VALIDAR']);
      await tx.versionValorizacion.update({
        where: { id: versionId },
        data: { estado: 'OBSERVADA', comentario: datos.comentario },
      });
      await this.bitacora.registrar(
        {
          entidad: 'VersionValorizacion',
          entidadId: versionId,
          accion: 'OBSERVAR',
          antes: { estado: 'POR_VALIDAR' },
          despues: { estado: 'OBSERVADA', comentario: datos.comentario },
          motivo: datos.comentario,
          usuarioId: autor.id,
        },
        tx,
      );
      return this.leerVersion(tx, versionId);
    });
  }

  /**
   * Compara dos versiones del servicio. Las líneas se emparejan por sección, partida, material,
   * perfil, tipo de otro y descripción (en orden si hay repetidas).
   */
  async comparar(servicioId: number, consulta: CompararVersiones, usuario: UsuarioSesion) {
    await this.servicioConPermiso(this.prisma, servicioId, usuario);
    const [desde, hasta] = await Promise.all(
      [consulta.desde, consulta.hasta].map((id) =>
        this.prisma.versionValorizacion.findFirst({
          where: { id, servicioId },
          select: seleccionVersion,
        }),
      ),
    );
    if (!desde || !hasta) {
      throw new NotFoundException('Alguna de las versiones no existe o no es de este servicio');
    }

    const clave = (l: LineaLeida) =>
      [
        l.seccion,
        l.partidaId ?? '',
        l.materialId ?? '',
        l.perfilId ?? '',
        l.tipoOtroId ?? '',
        l.descripcion.trim().toLowerCase(),
      ].join('|');
    const pendientes = new Map<string, LineaLeida[]>();
    for (const l of desde.lineas)
      pendientes.set(clave(l), [...(pendientes.get(clave(l)) ?? []), l]);

    const presentar = (l: LineaLeida) => ({
      id: l.id,
      seccion: l.seccion,
      origen: l.origen,
      descripcion: l.descripcion,
      unidad: l.unidad,
      cantidad: l.cantidad,
      moneda: l.moneda,
      costoUnitario: l.costoUnitario,
      monedaCosto: l.monedaCosto,
      precioUnitario: l.precioUnitario,
      cobrable: l.cobrable,
      realizada: l.realizada,
      gastoDia: l.gastoDia,
      costoUsd: l.costoUsd,
      ingresoUsd: l.ingresoUsd,
    });
    const camposDecimales = ['cantidad', 'costoUnitario', 'precioUnitario'] as const;
    const camposSimples = ['moneda', 'cobrable', 'realizada'] as const;

    const agregadas: ReturnType<typeof presentar>[] = [];
    const cambiadas: {
      seccion: SeccionLinea;
      descripcion: string;
      cambios: string[];
      antes: ReturnType<typeof presentar>;
      despues: ReturnType<typeof presentar>;
      diferenciaIngresoUsd: Prisma.Decimal;
    }[] = [];
    for (const nueva of hasta.lineas) {
      const anterior = pendientes.get(clave(nueva))?.shift();
      if (!anterior) {
        agregadas.push(presentar(nueva));
        continue;
      }
      const cambios = [
        ...camposDecimales.filter((c) => !D(anterior[c]).equals(D(nueva[c]))),
        ...camposSimples.filter((c) => anterior[c] !== nueva[c]),
      ];
      if (cambios.length > 0) {
        cambiadas.push({
          seccion: nueva.seccion,
          descripcion: nueva.descripcion,
          cambios,
          antes: presentar(anterior),
          despues: presentar(nueva),
          diferenciaIngresoUsd: D(nueva.ingresoUsd).minus(D(anterior.ingresoUsd)),
        });
      }
    }
    const quitadas = [...pendientes.values()].flat().map(presentar);

    const totales = Object.fromEntries(
      (['ingresoUsd', 'costoUsd', 'margenUsd', 'igvUsd', 'totalUsd'] as const).map((campo) => [
        campo,
        {
          desde: desde[campo],
          hasta: hasta[campo],
          diferencia: D(hasta[campo]).minus(D(desde[campo])),
        },
      ]),
    );
    const resumen = (v: typeof desde) => ({ id: v.id, numero: v.numero, estado: v.estado });
    return {
      desde: resumen(desde),
      hasta: resumen(hasta),
      lineas: { agregadas, quitadas, cambiadas },
      totales,
    };
  }

  // ───────────── Diferencias y tolerancia (REQ-032) ─────────────

  /** Monto presentado al cliente. Regla R4: sin versión FINAL no se registra (409). */
  async registrarPresentado(servicioId: number, datos: RegistrarMonto, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      const servicio = await this.servicioConPermiso(tx, servicioId, autor);
      if (servicio.anuladoEn) throw new ConflictException('El servicio está anulado');
      const final = await tx.versionValorizacion.findFirst({
        where: { servicioId, estado: 'FINAL' },
        select: { id: true },
      });
      if (!final || servicio.montoFinal === null) {
        throw new ConflictException(
          'Sin valorización FINAL no se registra el monto presentado; Coordinación debe validarla primero',
        );
      }
      if (servicio.montoAprobado !== null) {
        throw new ConflictException(
          'El servicio ya tiene monto aprobado; el monto presentado ya no se puede cambiar',
        );
      }
      const d2 = D(
        calcularDiferencias({ final: servicio.montoFinal, presentado: datos.monto }).d2!,
      );
      if (!d2.isZero()) await this.exigirSustento(tx, datos, 'D2', d2);
      await tx.servicio.update({
        where: { id: servicioId },
        data: { montoPresentado: datos.monto },
      });
      await this.guardarDiferencia(tx, servicioId, 'D2', d2, datos);
      await this.bitacora.registrar(
        {
          entidad: 'Servicio',
          entidadId: servicioId,
          accion: 'MONTO_PRESENTADO',
          antes: { montoPresentado: servicio.montoPresentado },
          despues: { montoPresentado: datos.monto, d2 },
          motivo: datos.comentario ?? null,
          usuarioId: autor.id,
        },
        tx,
      );
      return this.montosYDiferencias(tx, servicioId);
    });
  }

  /** Monto aprobado por el cliente. Requiere el monto presentado. */
  async registrarAprobado(servicioId: number, datos: RegistrarMonto, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      const servicio = await this.servicioConPermiso(tx, servicioId, autor);
      if (servicio.anuladoEn) throw new ConflictException('El servicio está anulado');
      if (servicio.montoPresentado === null) {
        throw new ConflictException('Primero registra el monto presentado');
      }
      const d3 = D(
        calcularDiferencias({ presentado: servicio.montoPresentado, aprobado: datos.monto }).d3!,
      );
      if (!d3.isZero()) await this.exigirSustento(tx, datos, 'D3', d3);
      await tx.servicio.update({
        where: { id: servicioId },
        data: { montoAprobado: datos.monto },
      });
      await this.guardarDiferencia(tx, servicioId, 'D3', d3, datos);
      await this.bitacora.registrar(
        {
          entidad: 'Servicio',
          entidadId: servicioId,
          accion: 'MONTO_APROBADO',
          antes: { montoAprobado: servicio.montoAprobado },
          despues: { montoAprobado: datos.monto, d3 },
          motivo: datos.comentario ?? null,
          usuarioId: autor.id,
        },
        tx,
      );
      return this.montosYDiferencias(tx, servicioId);
    });
  }

  // ───────────── Sugerencia de partidas (REQ-035) ─────────────

  async listarSugerencias(versionId: number, usuario: UsuarioSesion) {
    await this.obtenerVersion(versionId, usuario);
    return this.leerSugerencias(this.prisma, versionId);
  }

  /**
   * Propuesta de partidas («ayuda memoria») para una actividad en una instalación, sin grabar
   * nada. La usan la sugerencia de la ficha (REQ-035) y el alta guiada de Operaciones (REQ-052):
   * - Tanques: el indicado (el del servicio o el del acta); si no hay, los tanques activos de la
   *   instalación.
   * - Por cada capacidad distinta se piden las partidas de la actividad; si `porTanque`, la
   *   cantidad sugerida se multiplica por el número de tanques de esa capacidad; si no, va una
   *   sola vez (la mayor de las propuestas).
   * Una actividad sin ayuda memoria (p. ej. «Otros», REQ-053) devuelve una lista vacía.
   */
  async proponerPartidas(
    db: Tx | PrismaService,
    origen: { actividadId: number; instalacionId: number; tanqueId?: number | null },
  ): Promise<PropuestaPartidas> {
    const tanques =
      origen.tanqueId != null
        ? await db.tanque.findMany({
            where: { id: origen.tanqueId },
            select: { capacidadGal: true },
          })
        : await db.tanque.findMany({
            where: { instalacionId: origen.instalacionId, activo: true },
            select: { capacidadGal: true },
          });
    const porCapacidad = new Map<string, number>();
    for (const t of tanques) {
      const clave = D(t.capacidadGal).toString();
      porCapacidad.set(clave, (porCapacidad.get(clave) ?? 0) + 1);
    }
    const grupos: GrupoCapacidad[] =
      porCapacidad.size > 0
        ? [...porCapacidad].map(([c, n]) => ({ capacidad: D(c), tanques: n }))
        : [{ tanques: 1 }];

    const partidas = new Map<number, PartidaPropuesta>();
    for (const grupo of grupos) {
      const vinculos = await this.actividades.sugerencias(origen.actividadId, grupo.capacidad);
      for (const v of vinculos) {
        const sugerida = D(v.cantidadSugerida);
        const previa = partidas.get(v.partidaId);
        const acumulada = previa?.cantidadPropuesta ?? new Prisma.Decimal(0);
        partidas.set(v.partidaId, {
          partidaId: v.partidaId,
          codigo: v.partida.codigo,
          descripcion: v.partida.descripcion,
          unidad: v.partida.unidad,
          obligatoria: (previa?.obligatoria ?? false) || v.obligatoria,
          tarifaVigente: v.partida.tarifaVigente,
          cantidadPropuesta: v.porTanque
            ? acumulada.plus(sugerida.times(grupo.tanques))
            : Prisma.Decimal.max(acumulada, sugerida),
        });
      }
    }
    return { grupos, partidas: [...partidas.values()] };
  }

  /**
   * REQ-076: lo que aplica al tanque del servicio, para recomendarlo primero en «Agregar línea»:
   * las partidas de la ayuda memoria y los materiales del kit de su actividad y capacidad. Sin
   * tanque no se recomienda nada (la lista se muestra completa). No registra nada.
   */
  async recomendaciones(servicioId: number, usuario: UsuarioSesion) {
    await this.servicioConPermiso(this.prisma, servicioId, usuario);
    const servicio = await this.prisma.servicio.findUniqueOrThrow({
      where: { id: servicioId },
      select: {
        id: true,
        actividadId: true,
        instalacionId: true,
        tanqueId: true,
        tanque: { select: { serie: true, capacidadGal: true } },
      },
    });
    if (servicio.tanqueId === null || !servicio.tanque) {
      return { tanque: null, partidaIds: [], materialIds: [] };
    }
    const { partidas } = await this.proponerPartidas(this.prisma, servicio);
    const kit = (await this.kit.proponerParaServicios(this.prisma, [servicio])).get(servicio.id);
    return {
      tanque: servicio.tanque,
      partidaIds: partidas.map((p) => p.partidaId),
      materialIds: (kit ?? []).map((m) => m.materialId),
    };
  }

  /**
   * REQ-077: adicionales de «B.5 Otros» que llevaron otros servicios de la misma actividad, como
   * referencia al prevalorizar. No hay lista aparte: sale de las líneas de la última versión de
   * cada servicio no anulado. Agrupa por descripción (sin distinguir mayúsculas ni tildes), con
   * las veces que se usó (una por servicio) y el último costo registrado, que es solo referencia.
   */
  async historialOtros(servicioId: number, usuario: UsuarioSesion) {
    await this.servicioConPermiso(this.prisma, servicioId, usuario);
    const { actividadId } = await this.prisma.servicio.findUniqueOrThrow({
      where: { id: servicioId },
      select: { actividadId: true },
    });
    const lineas = await this.prisma.lineaValorizacion.findMany({
      where: {
        seccion: SeccionLinea.OTRO,
        // `realizada` es nulo en la prevalorización: solo se descarta lo marcado «no realizada».
        OR: [{ realizada: null }, { realizada: true }],
        version: { servicio: { actividadId, anuladoEn: null, id: { not: servicioId } } },
      },
      select: {
        descripcion: true,
        unidad: true,
        moneda: true,
        costoUnitario: true,
        monedaCosto: true,
        version: { select: { servicioId: true, numero: true, creadoEn: true } },
      },
      orderBy: [{ version: { creadoEn: 'desc' } }, { id: 'asc' }],
      take: 5000,
    });
    // Cada versión nueva copia las líneas de la anterior: cuenta solo la última de cada servicio.
    const ultima = new Map<number, number>();
    for (const l of lineas) {
      const previa = ultima.get(l.version.servicioId) ?? 0;
      if (l.version.numero > previa) ultima.set(l.version.servicioId, l.version.numero);
    }
    const grupos = new Map<
      string,
      {
        descripcion: string;
        unidad: string | null;
        servicios: Set<number>;
        ultimoCosto: string;
        moneda: string;
      }
    >();
    for (const l of lineas) {
      if (ultima.get(l.version.servicioId) !== l.version.numero) continue;
      // Los adicionales del registro diario entran como «Adicional #4: Andamio».
      const descripcion = l.descripcion.replace(/^Adicional #\d+:\s*/i, '').trim();
      if (descripcion === '') continue;
      const clave = descripcion
        .normalize('NFD')
        .replace(/\p{M}/gu, '')
        .toLowerCase()
        .replace(/\s+/g, ' ');
      const grupo = grupos.get(clave);
      if (grupo) {
        grupo.servicios.add(l.version.servicioId);
        grupo.unidad ??= l.unidad;
      } else {
        // Las líneas llegan de la más reciente a la más antigua: la primera fija texto y costo.
        grupos.set(clave, {
          descripcion,
          unidad: l.unidad,
          servicios: new Set([l.version.servicioId]),
          ultimoCosto: D(l.costoUnitario).toString(),
          moneda: l.monedaCosto ?? l.moneda,
        });
      }
    }
    return [...grupos.values()]
      .map(({ servicios, ...resto }) => ({ ...resto, veces: servicios.size }))
      .sort((a, b) => b.veces - a.veces || a.descripcion.localeCompare(b.descripcion, 'es'))
      .slice(0, 20);
  }

  /**
   * Genera y registra la sugerencia de partidas de la versión con `proponerPartidas` (tanque del
   * servicio o, si no lo indica, los de la instalación). Se omiten las partidas que ya están como
   * línea de la versión. Si la versión ya tiene sugerencias sin resolver, las devuelve sin
   * generar otras.
   */
  async generarSugerencias(versionId: number, autor: UsuarioSesion) {
    return this.prisma.$transaction((tx) => this.generarSugerenciasEnTx(tx, versionId, autor));
  }

  /** Igual que `generarSugerencias`, dentro de una transacción ya abierta (REQ-052). */
  async generarSugerenciasEnTx(tx: Tx, versionId: number, autor: UsuarioSesion) {
    const version = await this.versionEnEstado(tx, versionId, autor, ESTADOS_EDITABLES);
    const pendientes = await tx.sugerenciaPartida.count({
      where: { versionId, aceptada: null },
    });
    if (pendientes > 0) return this.leerSugerencias(tx, versionId);

    const servicio = await tx.servicio.findUniqueOrThrow({
      where: { id: version.servicioId },
      select: { actividadId: true, instalacionId: true, tanqueId: true },
    });
    const { grupos, partidas } = await this.proponerPartidas(tx, servicio);
    const enLineas = new Set(
      (
        await tx.lineaValorizacion.findMany({
          where: { versionId, partidaId: { not: null } },
          select: { partidaId: true },
        })
      ).map((l) => l.partidaId),
    );
    const nuevas = partidas
      .filter((p) => !enLineas.has(p.partidaId))
      .map((p) => ({ versionId, partidaId: p.partidaId, cantidadPropuesta: p.cantidadPropuesta }));
    if (nuevas.length > 0) await tx.sugerenciaPartida.createMany({ data: nuevas });
    await this.bitacora.registrar(
      {
        entidad: 'VersionValorizacion',
        entidadId: versionId,
        accion: 'SUGERENCIAS_GENERADAS',
        despues: { actividadId: servicio.actividadId, grupos, propuestas: nuevas },
        usuarioId: autor.id,
      },
      tx,
    );
    return this.leerSugerencias(tx, versionId);
  }

  /** Registra qué sugerencias se aceptaron (con la cantidad corregida) y las vuelve líneas SUGERIDA. */
  async resolverSugerencias(versionId: number, datos: ResolverSugerencias, autor: UsuarioSesion) {
    return this.prisma.$transaction((tx) =>
      this.resolverSugerenciasEnTx(tx, versionId, datos, autor),
    );
  }

  /** Igual que `resolverSugerencias`, dentro de una transacción ya abierta (REQ-052). */
  async resolverSugerenciasEnTx(
    tx: Tx,
    versionId: number,
    datos: ResolverSugerencias,
    autor: UsuarioSesion,
  ) {
    const version = await this.versionEnEstado(tx, versionId, autor, ESTADOS_EDITABLES);
    const sugerencias = await tx.sugerenciaPartida.findMany({
      where: { versionId, id: { in: datos.items.map((i) => i.sugerenciaId) } },
      select: seleccionSugerencia,
    });
    if (sugerencias.length !== datos.items.length) {
      throw new NotFoundException('Alguna sugerencia no existe o no es de esta valorización');
    }
    const resuelta = sugerencias.find((s) => s.aceptada !== null);
    if (resuelta) {
      throw new ConflictException(
        `La sugerencia de «${resuelta.partida.descripcion}» ya se resolvió`,
      );
    }
    const porId = new Map(sugerencias.map((s) => [s.id, s]));
    let orden = await this.siguienteOrden(tx, versionId);
    const ahora = new Date();
    for (const item of datos.items) {
      const sugerencia = porId.get(item.sugerenciaId)!;
      const cantidad = item.aceptada ? (item.cantidad ?? sugerencia.cantidadPropuesta) : null;
      if (item.aceptada && cantidad) {
        const linea: AgregarLinea = {
          seccion: SeccionLinea.ACTIVIDAD_SECUNDARIA,
          descripcion: sugerencia.partida.descripcion,
          unidad: sugerencia.partida.unidad,
          cantidad: D(cantidad),
          partidaId: sugerencia.partidaId,
        };
        const precio = await this.resolverPrecio(tx, version, linea);
        await tx.lineaValorizacion.create({
          data: {
            versionId,
            seccion: linea.seccion,
            origen: OrigenLinea.SUGERIDA,
            orden: orden++,
            partidaId: sugerencia.partidaId,
            descripcion: linea.descripcion,
            cantidad: linea.cantidad,
            ...precio,
            cobrable: true,
            aplicaRecargo: false,
          },
        });
      }
      await tx.sugerenciaPartida.update({
        where: { id: sugerencia.id },
        data: {
          aceptada: item.aceptada,
          cantidadAceptada: cantidad,
          usuarioId: autor.id,
          resueltoEn: ahora,
        },
      });
    }
    await this.recalcular(tx, versionId);
    await this.bitacora.registrar(
      {
        entidad: 'VersionValorizacion',
        entidadId: versionId,
        accion: 'SUGERENCIAS_RESUELTAS',
        antes: sugerencias.map((s) => ({
          sugerenciaId: s.id,
          partidaId: s.partidaId,
          cantidadPropuesta: s.cantidadPropuesta,
        })),
        despues: datos.items,
        usuarioId: autor.id,
      },
      tx,
    );
    return {
      version: await this.leerVersion(tx, versionId),
      sugerencias: await this.leerSugerencias(tx, versionId),
    };
  }

  // ───────────── Materiales del kit en Suministros (REQ-063) ─────────────

  async listarSugerenciasMateriales(versionId: number, usuario: UsuarioSesion) {
    await this.obtenerVersion(versionId, usuario);
    return this.leerSugerenciasMateriales(this.prisma, versionId);
  }

  /**
   * Propone en A. Suministros los materiales del kit de la actividad según los tanques del
   * servicio (el del servicio o, si no lo indica, los de la instalación): cantidad por tanque ×
   * tanques de cada rango. Se omiten los materiales que ya están como suministro en la versión.
   * Si la versión tiene propuestas sin resolver, las devuelve sin generar otras.
   */
  async generarSugerenciasMateriales(versionId: number, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      const version = await this.versionEnEstado(tx, versionId, autor, ESTADOS_EDITABLES);
      // Bloquea la versión: dos «Sugerir materiales» a la vez no deben duplicar las propuestas.
      await tx.$queryRaw`SELECT id FROM version_valorizacion WHERE id = ${versionId} FOR UPDATE`;
      const pendientes = await tx.sugerenciaMaterial.count({
        where: { versionId, aceptada: null },
      });
      if (pendientes > 0) return this.leerSugerenciasMateriales(tx, versionId);

      const servicio = await tx.servicio.findUniqueOrThrow({
        where: { id: version.servicioId },
        select: { id: true, actividadId: true, instalacionId: true, tanqueId: true },
      });
      const propuestas = (await this.kit.proponerParaServicios(tx, [servicio])).get(servicio.id);
      const enLineas = new Set(
        (
          await tx.lineaValorizacion.findMany({
            where: { versionId, seccion: SeccionLinea.SUMINISTRO, materialId: { not: null } },
            select: { materialId: true },
          })
        ).map((l) => l.materialId),
      );
      const nuevas = (propuestas ?? [])
        .filter((p) => !enLineas.has(p.materialId))
        .map((p) => ({
          versionId,
          materialId: p.materialId,
          cantidadPropuesta: p.cantidad,
          facturable: p.facturable,
        }));
      if (nuevas.length > 0) await tx.sugerenciaMaterial.createMany({ data: nuevas });
      await this.bitacora.registrar(
        {
          entidad: 'VersionValorizacion',
          entidadId: versionId,
          accion: 'SUGERENCIAS_MATERIALES_GENERADAS',
          despues: {
            actividadId: servicio.actividadId,
            tanqueId: servicio.tanqueId,
            propuestas: nuevas,
          },
          usuarioId: autor.id,
        },
        tx,
      );
      return this.leerSugerenciasMateriales(tx, versionId);
    });
  }

  /**
   * Registra qué materiales del kit se aceptaron (con la cantidad corregida) y los vuelve líneas
   * SUGERIDA de A. Suministros: costo = precio vigente del material en la fecha de cálculo y
   * precio = costo × factor, como cualquier suministro. Un material que el kit no factura a Solgas
   * entra como costo de CITEC: línea no cobrable (no suma al ingreso), igual que un repuesto no
   * facturable del registro diario.
   */
  async resolverSugerenciasMateriales(
    versionId: number,
    datos: ResolverSugerencias,
    autor: UsuarioSesion,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const version = await this.versionEnEstado(tx, versionId, autor, ESTADOS_EDITABLES);
      const sugerencias = await tx.sugerenciaMaterial.findMany({
        where: { versionId, id: { in: datos.items.map((i) => i.sugerenciaId) } },
        select: seleccionSugerenciaMaterial,
      });
      if (sugerencias.length !== datos.items.length) {
        throw new NotFoundException('Alguna sugerencia no existe o no es de esta valorización');
      }
      const resuelta = sugerencias.find((s) => s.aceptada !== null);
      if (resuelta) {
        throw new ConflictException(
          `La sugerencia de «${resuelta.material.descripcion}» ya se resolvió`,
        );
      }
      const porId = new Map(sugerencias.map((s) => [s.id, s]));
      const aceptadas = datos.items
        .filter((i) => i.aceptada)
        .map((i) => porId.get(i.sugerenciaId)!);
      const precios = await this.materiales.preciosVigentes(
        aceptadas.map((s) => s.materialId),
        version.fechaTipoCambio,
        tx,
      );
      const sinPrecio = aceptadas.filter((s) => !precios.has(s.materialId));
      if (sinPrecio.length > 0) {
        throw new BadRequestException(
          `Sin precio vigente en la fecha de cálculo: ${sinPrecio.map((s) => s.material.codigo).join(', ')}. ` +
            'Registra el precio en Materiales o descarta el material',
        );
      }

      let orden = await this.siguienteOrden(tx, versionId);
      const ahora = new Date();
      for (const item of datos.items) {
        const sugerencia = porId.get(item.sugerenciaId)!;
        const cantidad = item.aceptada ? (item.cantidad ?? sugerencia.cantidadPropuesta) : null;
        // Actualización condicional: si otra solicitud la resolvió entre la lectura y aquí, la
        // fila ya no cumple `aceptada: null` y no se crea la línea dos veces.
        const { count } = await tx.sugerenciaMaterial.updateMany({
          where: { id: sugerencia.id, aceptada: null },
          data: {
            aceptada: item.aceptada,
            cantidadAceptada: cantidad,
            usuarioId: autor.id,
            resueltoEn: ahora,
          },
        });
        if (count !== 1) {
          throw new ConflictException(
            `La sugerencia de «${sugerencia.material.descripcion}» ya se resolvió`,
          );
        }
        if (item.aceptada && cantidad) {
          const linea: AgregarLinea = {
            seccion: SeccionLinea.SUMINISTRO,
            descripcion: descripcionMaterial(sugerencia.material),
            unidad: sugerencia.material.unidad,
            cantidad: D(cantidad),
            materialId: sugerencia.materialId,
          };
          const precio = await this.resolverPrecio(tx, version, linea);
          await tx.lineaValorizacion.create({
            data: {
              versionId,
              seccion: linea.seccion,
              origen: OrigenLinea.SUGERIDA,
              orden: orden++,
              materialId: sugerencia.materialId,
              descripcion: linea.descripcion,
              cantidad: linea.cantidad,
              ...precio,
              cobrable: sugerencia.facturable,
              aplicaRecargo: false,
            },
          });
        }
      }
      await this.recalcular(tx, versionId);
      await this.bitacora.registrar(
        {
          entidad: 'VersionValorizacion',
          entidadId: versionId,
          accion: 'SUGERENCIAS_MATERIALES_RESUELTAS',
          antes: sugerencias.map((s) => ({
            sugerenciaId: s.id,
            materialId: s.materialId,
            cantidadPropuesta: s.cantidadPropuesta,
            facturable: s.facturable,
          })),
          despues: datos.items,
          usuarioId: autor.id,
        },
        tx,
      );
      return {
        version: await this.leerVersion(tx, versionId),
        sugerencias: await this.leerSugerenciasMateriales(tx, versionId),
      };
    });
  }

  // ───────────── Cálculo ─────────────

  /**
   * Reproduce el motor compartido sobre todas las líneas y persiste subtotales y totales.
   * Las líneas marcadas como no realizadas entran con cantidad 0 (equivale a excluirlas):
   * sus subtotales quedan en 0 y no suman, pero se conserva la cantidad registrada.
   */
  private async recalcular(tx: Tx, versionId: number) {
    const version = await tx.versionValorizacion.findUniqueOrThrow({
      where: { id: versionId },
      select: { tipoCambio: true, recargoPorcentaje: true, igvPorcentaje: true },
    });
    const lineas = await tx.lineaValorizacion.findMany({
      where: { versionId },
      orderBy: [{ orden: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        seccion: true,
        cantidad: true,
        costoUnitario: true,
        monedaCosto: true,
        precioUnitario: true,
        moneda: true,
        cobrable: true,
        aplicaRecargo: true,
        montoPropuesto: true,
        realizada: true,
      },
    });
    const entradas: LineaEntrada[] = lineas.map((l) => ({
      seccion: l.seccion,
      cantidad: l.realizada === false ? '0' : l.cantidad.toString(),
      costoUnitario: l.costoUnitario.toString(),
      monedaCosto: l.monedaCosto,
      precioUnitario: l.precioUnitario.toString(),
      moneda: l.moneda,
      cobrable: l.cobrable,
      aplicaRecargo: l.aplicaRecargo,
      montoPropuesto: l.montoPropuesto?.toString() ?? null,
    }));
    const resultado = calcularValorizacion(entradas, {
      tipoCambio: version.tipoCambio.toString(),
      recargoPorcentaje: version.recargoPorcentaje.toString(),
      igvPorcentaje: version.igvPorcentaje.toString(),
    });

    await Promise.all(
      lineas.map((l, i) =>
        tx.lineaValorizacion.update({
          where: { id: l.id },
          data: {
            costoUsd: D(resultado.lineas[i]!.costoUsd),
            ingresoUsd: D(resultado.lineas[i]!.ingresoUsd),
          },
        }),
      ),
    );
    const totales = {
      ingresoUsd: D(resultado.ingresoUsd),
      costoUsd: D(resultado.costoUsd),
      margenUsd: D(resultado.margenUsd),
      igvUsd: D(resultado.igvUsd),
      totalUsd: D(resultado.totalUsd),
    };
    await tx.versionValorizacion.update({ where: { id: versionId }, data: totales });
    return totales;
  }

  /**
   * Precio y costo unitarios de una línea nueva:
   * - Actividad secundaria con partida: precio = tarifa del contrato (no se recalcula con factor).
   * - Alquiler de grúa (REQ-147): con partida, precio = tarifa del contrato; el costo del proveedor
   *   puede quedar por negociar, y lleva su propia moneda.
   * - Lo demás: costo (de material/perfil o indicado) y precio = costo × factor si no se indica.
   */
  private async resolverPrecio(
    tx: Tx,
    version: { factorRentabilidad: Prisma.Decimal; fechaTipoCambio: Date },
    datos: AgregarLinea,
  ): Promise<{
    moneda: Moneda;
    costoUnitario: Prisma.Decimal;
    /** Solo si no es la del precio. */
    monedaCosto: Moneda | null;
    precioUnitario: Prisma.Decimal;
    unidad: string | null;
  }> {
    if (datos.tipoContratacion) return this.precioContratado(tx, version, datos);
    let moneda = datos.moneda;
    let costo = datos.costoUnitario;
    let precio = datos.precioUnitario;
    let unidad = datos.unidad || null;

    if (datos.seccion === SeccionLinea.ACTIVIDAD_SECUNDARIA && datos.partidaId) {
      const tarifa = await this.tarifario.tarifaVigente(
        datos.partidaId,
        version.fechaTipoCambio,
        tx,
      );
      if (!tarifa) {
        throw new BadRequestException(
          'La partida no tiene una tarifa vigente en la fecha de cálculo',
        );
      }
      precio = precio ?? tarifa.monto;
      moneda = moneda ?? tarifa.moneda;
      costo = costo ?? new Prisma.Decimal(0);
    } else {
      if (datos.materialId && costo == null) {
        const p = await this.materiales.precioVigente(
          datos.materialId,
          version.fechaTipoCambio,
          tx,
        );
        if (!p) throw new BadRequestException('El material no tiene un precio vigente');
        costo = p.costo;
        moneda = moneda ?? p.moneda;
      }
      if (datos.perfilId) {
        // El perfil propone costo, moneda y unidad; lo que se indica en la línea manda. El
        // costo queda congelado en la línea: cambiar el perfil después no altera lo valorizado.
        const perfil = await tx.perfilManoObra.findFirst({
          where: { id: datos.perfilId, activo: true },
          select: { costo: true, moneda: true, unidad: true },
        });
        if (!perfil)
          throw new BadRequestException('El perfil de mano de obra no existe o está inactivo');
        if (costo == null) {
          costo = perfil.costo;
          moneda = moneda ?? perfil.moneda;
        }
        unidad = unidad ?? perfil.unidad;
      }
      if (costo == null) throw new BadRequestException('Indica el costo unitario de la línea');
      moneda = moneda ?? Moneda.USD;
      precio =
        precio ?? D(precioDesdeCosto(costo.toString(), version.factorRentabilidad.toString()));
    }

    // «Ningún otro se guarda sin costo»: grúa y otros exigen costo mayor que cero.
    if (
      (datos.seccion === SeccionLinea.OTRO || datos.seccion === SeccionLinea.GRUA) &&
      D(costo).lte(0)
    ) {
      throw new BadRequestException('La grúa y los otros adicionales deben registrar su costo');
    }
    return {
      moneda,
      costoUnitario: D(costo),
      monedaCosto: null,
      precioUnitario: D(precio),
      unidad,
    };
  }

  /** Costo del proveedor y precio a Solgas de lo que se contrata a un tercero (REQ-147). */
  private async precioContratado(
    tx: Tx,
    version: { factorRentabilidad: Prisma.Decimal; fechaTipoCambio: Date },
    datos: AgregarLinea,
  ) {
    const costo = D(datos.costoUnitario ?? 0);
    const monedaDelCosto = datos.monedaCosto ?? datos.moneda ?? Moneda.USD;
    let precio = datos.precioUnitario ?? null;
    let moneda = datos.moneda ?? monedaDelCosto;
    if (precio === null && datos.partidaId) {
      const tarifa = await this.tarifario.tarifaVigente(
        datos.partidaId,
        version.fechaTipoCambio,
        tx,
      );
      if (!tarifa) {
        throw new BadRequestException(
          'La partida no tiene una tarifa vigente en la fecha de cálculo',
        );
      }
      precio = tarifa.monto;
      moneda = tarifa.moneda;
    }
    if (costo.lte(0)) {
      // Al pedir la grúa, Gerencia todavía negocia con el proveedor: su costo puede venir después.
      if (datos.tipoContratacion !== 'GRUA') {
        throw new BadRequestException('Indica cuánto le cuesta a CITEC este servicio');
      }
      if (precio === null) {
        throw new BadRequestException(
          'Indica el costo del proveedor, el precio a Solgas o la partida del contrato',
        );
      }
    }
    if (precio === null) {
      precio = D(precioDesdeCosto(costo.toString(), version.factorRentabilidad.toString()));
      moneda = monedaDelCosto;
    }
    return {
      moneda,
      costoUnitario: costo,
      monedaCosto: monedaDelCosto === moneda ? null : monedaDelCosto,
      precioUnitario: D(precio),
      unidad: datos.unidad || null,
    };
  }

  // ───────────── Apoyo ─────────────

  private async servicioConPermiso(
    db: Tx | PrismaService,
    servicioId: number,
    usuario: UsuarioSesion,
  ) {
    const servicio = await db.servicio.findUnique({
      where: { id: servicioId },
      select: {
        id: true,
        baseId: true,
        anuladoEn: true,
        fechaAsignacion: true,
        montoFinal: true,
        montoPresentado: true,
        montoAprobado: true,
        base: { select: { codigo: true } },
        condicionHoraria: { select: { recargoPorcentaje: true } },
      },
    });
    if (!servicio) throw new NotFoundException('No se encontró el servicio');
    exigirBase(usuario, servicio.baseId);
    return servicio;
  }

  /** Lee la versión, exige la base y que esté en uno de los estados permitidos. */
  private async versionEnEstado(
    tx: Tx,
    versionId: number,
    usuario: UsuarioSesion,
    estados: EstadoValorizacion[],
  ) {
    const version = await tx.versionValorizacion.findUnique({
      where: { id: versionId },
      select: {
        id: true,
        servicioId: true,
        numero: true,
        estado: true,
        ingresoUsd: true,
        factorRentabilidad: true,
        fechaTipoCambio: true,
        servicio: { select: { baseId: true, base: { select: { codigo: true } } } },
      },
    });
    if (!version) throw new NotFoundException('No se encontró la valorización');
    exigirBase(usuario, version.servicio.baseId);
    if (!estados.includes(version.estado)) {
      throw new ConflictException(this.mensajeEstado(version.estado, estados));
    }
    return {
      id: version.id,
      servicioId: version.servicioId,
      numero: version.numero,
      estado: version.estado,
      ingresoUsd: version.ingresoUsd,
      factorRentabilidad: version.factorRentabilidad,
      fechaTipoCambio: version.fechaTipoCambio,
      baseCodigo: version.servicio.base.codigo,
    };
  }

  private mensajeEstado(estado: EstadoValorizacion, permitidos: EstadoValorizacion[]): string {
    if (ESTADOS_CERRADOS.includes(estado)) {
      return 'La valorización ya está cerrada; abre una versión nueva para cambiarla';
    }
    if (estado === 'POR_VALIDAR') {
      return 'La valorización está por validar; Coordinación debe validarla u observarla';
    }
    return `La valorización está en estado ${estado}; esta acción requiere ${permitidos.join(' u ')}`;
  }

  private async lineaDeVersion(tx: Tx, versionId: number, lineaId: number) {
    const linea = await tx.lineaValorizacion.findFirst({
      where: { id: lineaId, versionId },
      select: seleccionLinea,
    });
    if (!linea) throw new NotFoundException('No se encontró la línea en esta valorización');
    return linea;
  }

  private async siguienteOrden(tx: Tx, versionId: number) {
    const max = await tx.lineaValorizacion.aggregate({
      where: { versionId },
      _max: { orden: true },
    });
    return (max._max.orden ?? -1) + 1;
  }

  private async leerVersion(tx: Tx, versionId: number) {
    return tx.versionValorizacion.findUniqueOrThrow({
      where: { id: versionId },
      select: seleccionVersion,
    });
  }

  private async leerSugerencias(db: Tx | PrismaService, versionId: number) {
    return db.sugerenciaPartida.findMany({
      where: { versionId },
      orderBy: { id: 'asc' },
      select: seleccionSugerencia,
    });
  }

  /**
   * Materiales del kit propuestos en la versión. Los pendientes llevan `sinPrecio` si el material
   * no tiene precio vigente en la fecha de cálculo (no se pueden aceptar hasta registrarlo).
   */
  private async leerSugerenciasMateriales(db: Tx | PrismaService, versionId: number) {
    const sugerencias = await db.sugerenciaMaterial.findMany({
      where: { versionId },
      orderBy: { id: 'asc' },
      select: seleccionSugerenciaMaterial,
    });
    const pendientes = sugerencias.filter((s) => s.aceptada === null);
    let conPrecio = new Set<number>();
    if (pendientes.length > 0) {
      const { fechaTipoCambio } = await db.versionValorizacion.findUniqueOrThrow({
        where: { id: versionId },
        select: { fechaTipoCambio: true },
      });
      const precios = await this.materiales.preciosVigentes(
        pendientes.map((s) => s.materialId),
        fechaTipoCambio,
        db,
      );
      conPrecio = new Set(precios.keys());
    }
    return sugerencias.map((s) => ({
      ...s,
      sinPrecio: s.aceptada === null && !conPrecio.has(s.materialId),
    }));
  }

  /** Ids de los adicionales que ya tienen línea en alguna versión del servicio. */
  private async adicionalesIncluidos(tx: Tx, servicioId: number): Promise<Set<number>> {
    const lineas = await tx.lineaValorizacion.findMany({
      where: { origen: OrigenLinea.ADICIONAL, version: { servicioId } },
      select: { descripcion: true },
    });
    const ids = new Set<number>();
    for (const l of lineas) {
      const coincidencia = PATRON_ADICIONAL.exec(l.descripcion);
      if (coincidencia) ids.add(Number(coincidencia[1]));
    }
    return ids;
  }

  private async montosYDiferencias(db: Tx | PrismaService, servicioId: number) {
    const servicio = await db.servicio.findUniqueOrThrow({
      where: { id: servicioId },
      select: {
        id: true,
        montoPreliminar: true,
        montoFinal: true,
        montoPresentado: true,
        montoAprobado: true,
        paraRevision: true,
        culminadoEn: true,
        valorizadoEn: true,
        fueraDePlazo: true,
        diferencias: { select: seleccionDiferencia, orderBy: { tipo: 'asc' } },
      },
    });
    const { id, ...resto } = servicio;
    return { servicioId: id, ...resto };
  }

  /** Regla R5: una diferencia distinta de cero exige motivo (MOTIVO_DIFERENCIA) y comentario. */
  private async exigirSustento(
    tx: Tx,
    datos: { motivoId?: number; comentario?: string },
    tipo: TipoDiferencia,
    delta: Prisma.Decimal,
  ) {
    if (!datos.motivoId || !datos.comentario) {
      throw new BadRequestException(
        `La diferencia ${ETIQUETA_DIFERENCIA[tipo]} es de ${delta.toFixed(2)} USD: indica el motivo (motivoId) y un comentario`,
      );
    }
    const motivo = await tx.catalogoItem.findFirst({
      where: { id: datos.motivoId, tipo: 'MOTIVO_DIFERENCIA', activo: true },
      select: { id: true },
    });
    if (!motivo) {
      throw new BadRequestException(
        'El motivo indicado no existe en el catálogo de motivos de diferencia o está inactivo',
      );
    }
  }

  private async guardarDiferencia(
    tx: Tx,
    servicioId: number,
    tipo: TipoDiferencia,
    montoUsd: Prisma.Decimal,
    datos: { motivoId?: number; comentario?: string },
  ) {
    const valores = {
      montoUsd,
      motivoId: datos.motivoId ?? null,
      comentario: datos.comentario ?? null,
    };
    await tx.diferencia.upsert({
      where: { servicioId_tipo: { servicioId, tipo } },
      create: { servicioId, tipo, ...valores },
      update: valores,
    });
  }

  /** Correlativo de cotización con el formato configurable de parámetros. */
  private async siguienteCotizacion(tx: Tx, baseCodigo: string): Promise<string> {
    const formato = await this.parametros.texto('FORMATO_COTIZACION', tx);
    const [anio, mes] = hoyEnLima().split('-');
    const clave = `COTIZACION:${baseCodigo}:${anio}`;
    const correlativo = await tx.correlativo.upsert({
      where: { clave },
      create: { clave, ultimo: 1 },
      update: { ultimo: { increment: 1 } },
      select: { ultimo: true },
    });
    return formato
      .replace(/\{BASE\}/g, baseCodigo)
      .replace(/\{AAAA\}/g, anio!)
      .replace(/\{AA\}/g, anio!.slice(2))
      .replace(/\{MM\}/g, mes!)
      .replace(/\{NNN\}/g, String(correlativo.ultimo).padStart(3, '0'));
  }
}
