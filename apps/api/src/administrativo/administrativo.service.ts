import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  detraccionSugerida,
  detraccionVigente,
  estadoFacturacion,
  estadoPago,
  estadoServicioAdministrativo,
  montoConIgv,
  NOMBRE_ESTADO_DETRACCION,
  NOMBRE_ESTADO_FACTURACION,
  NOMBRE_ESTADO_PAGO,
  NOMBRE_ESTADO_SERVICIO_ADMINISTRATIVO,
  NOMBRE_STATUS_DOCUMENTO,
  NOMBRE_STATUS_INFORME,
  nombreMesDe,
  periodoDe,
  servicioVencido,
  statusHes,
  statusOrdenCompra,
  totalSinDetraccion,
  type EstadoDetraccion,
  type StatusInforme,
} from '@citec/shared';
import ExcelJS from 'exceljs';
import { BitacoraService } from '../bitacora/bitacora.service.js';
import { exigirBase, filtroBase, UsuarioSesion } from '../comun/sesion.js';
import { aHoraLima, inicioDiaLima } from '../documentos/formato.js';
import { Prisma } from '../generated/prisma/client.js';
import { TipoCatalogo } from '../generated/prisma/enums.js';
import { ParametrosService } from '../parametros/parametros.module.js';
import { PrismaService, Tx } from '../prisma/prisma.service.js';
import { agregarHojaTabla, Columna, libroABuffer } from '../reportes/excel-tabla.js';
import { aDia, aFecha, hoy } from '../tarifario/utiles.js';
import {
  CAMPOS_CONTROL_ADMINISTRATIVO,
  CampoControlAdministrativo,
  FiltroAdministrativo,
  GuardarControlAdministrativo,
  PaginaAdministrativo,
} from './esquemas.js';

const item = { select: { id: true, nombre: true } } as const;

const seleccion = {
  id: true,
  baseId: true,
  codigoActa: true,
  estado: true,
  anuladoEn: true,
  fechaAsignacion: true,
  fechaLimite: true,
  inicioReal: true,
  culminadoEn: true,
  ingenieroSolgas: true,
  montoFinal: true,
  base: { select: { codigo: true, nombre: true } },
  actividad: { select: { nombre: true } },
  instalacion: {
    select: {
      numero: true,
      razonSocial: true,
      contactoNombre: true,
      contactoTelefono: true,
      contactoCorreo: true,
    },
  },
  controlSolgas: { select: { fechaEnvio: true, solped: true, ordenCompra: true, hes: true } },
  controlAdministrativo: {
    include: { statusActa: item, estadoManttone: item, estadoPagoManttone: item },
  },
} as const satisfies Prisma.ServicioSelect;

type ServicioAdministrativo = Prisma.ServicioGetPayload<{ select: typeof seleccion }>;
type Control = NonNullable<ServicioAdministrativo['controlAdministrativo']>;

/** Catálogo al que pertenece cada lista editable del control. */
const CATALOGO_DE: Partial<Record<CampoControlAdministrativo, TipoCatalogo>> = {
  statusActaId: 'STATUS_ACTA',
  estadoManttoneId: 'ESTADO_MANTTONE',
  estadoPagoManttoneId: 'ESTADO_PAGO_MANTTONE',
};

const CAMPOS_FECHA: readonly CampoControlAdministrativo[] = [
  'fechaFirmaActa',
  'detraccionFechaPago',
  'fechaOrdenCompra',
  'fechaHes',
  'fechaFacturacion',
  'fechaVencimiento',
  'fechaPago',
];

/** Día `AAAA-MM-DD` de un instante, en la hora del Perú. */
function diaLimaDe(instante: Date | null): string | null {
  return instante ? aDia(aHoraLima(instante)) : null;
}

const diaDe = (fecha: Date | null | undefined): string | null => (fecha ? aDia(fecha) : null);

/** Valor comparable y serializable de un campo manual. */
function valorDe(
  control: Control | null,
  campo: CampoControlAdministrativo,
): string | number | null {
  const valor = control?.[campo] ?? null;
  if (valor === null) return null;
  if (valor instanceof Date) return aDia(valor);
  if (valor instanceof Prisma.Decimal) return valor.toFixed(2);
  return valor;
}

function valorNuevo(
  datos: GuardarControlAdministrativo,
  campo: CampoControlAdministrativo,
): string | number | null {
  const valor = datos[campo] ?? null;
  if (valor === null) return null;
  if (valor instanceof Date) return aDia(valor);
  if (valor instanceof Prisma.Decimal) return valor.toFixed(2);
  return valor;
}

export type RegistroAdministrativo = ReturnType<AdministrativoService['presentar']>;

/**
 * Módulo Administrativo (REQ-097): una fila por servicio con lo que Administración necesita para
 * cobrar. Reemplaza el Excel de control: lo que el sistema ya sabe se llena solo y lo demás se
 * registra a mano, con bitácora. Fuera del contrato: va a la adenda (docs/16).
 */
@Injectable()
export class AdministrativoService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly bitacora: BitacoraService,
    private readonly parametros: ParametrosService,
  ) {}

  async listar(filtro: PaginaAdministrativo, usuario: UsuarioSesion) {
    const where = this.where(filtro, usuario);
    const [total, servicios, porcentajes] = await Promise.all([
      this.prisma.servicio.count({ where }),
      this.prisma.servicio.findMany({
        where,
        select: seleccion,
        orderBy: [{ fechaAsignacion: 'desc' }, { id: 'desc' }],
        skip: (filtro.pagina - 1) * filtro.porPagina,
        take: filtro.porPagina,
      }),
      this.porcentajes(),
    ]);
    return {
      total,
      pagina: filtro.pagina,
      porPagina: filtro.porPagina,
      datos: servicios.map((s) => this.presentar(s, porcentajes)),
    };
  }

  async obtener(servicioId: number, usuario: UsuarioSesion) {
    const servicio = await this.leer(this.prisma, servicioId, usuario);
    return this.presentar(servicio, await this.porcentajes());
  }

  /** Guarda los datos manuales. Lo que cambió (antes y después) queda en la bitácora. */
  async guardar(servicioId: number, datos: GuardarControlAdministrativo, autor: UsuarioSesion) {
    const porcentajes = await this.porcentajes();
    return this.prisma.$transaction(async (tx) => {
      const servicio = await this.leer(tx, servicioId, autor);
      const actual = servicio.controlAdministrativo;

      const cambiados = CAMPOS_CONTROL_ADMINISTRATIVO.filter(
        (campo) =>
          datos[campo] !== undefined && valorNuevo(datos, campo) !== valorDe(actual, campo),
      );
      if (cambiados.length === 0) return this.presentar(servicio, porcentajes);

      const limite = hoy();
      for (const campo of cambiados) {
        const valor = datos[campo];
        // La fecha de vencimiento de la factura sí puede ser futura; las demás ya ocurrieron.
        if (
          valor instanceof Date &&
          campo !== 'fechaVencimiento' &&
          CAMPOS_FECHA.includes(campo) &&
          valor > limite
        ) {
          throw new BadRequestException('Las fechas registradas no pueden ser posteriores a hoy');
        }
        const tipo = CATALOGO_DE[campo];
        if (tipo && typeof valor === 'number') {
          const existe = await tx.catalogoItem.findFirst({
            where: { id: valor, tipo, activo: true },
            select: { id: true },
          });
          if (!existe) throw new BadRequestException('El valor elegido no existe en el catálogo');
        }
      }

      const cambios = Object.fromEntries(cambiados.map((c) => [c, datos[c] ?? null]));
      await tx.controlAdministrativo.upsert({
        where: { servicioId },
        create: { servicioId, ...cambios },
        update: cambios,
      });
      await this.bitacora.registrar(
        {
          entidad: 'Servicio',
          entidadId: servicioId,
          accion: 'CONTROL_ADMINISTRATIVO',
          antes: Object.fromEntries(cambiados.map((c) => [c, valorDe(actual, c)])),
          despues: Object.fromEntries(cambiados.map((c) => [c, valorNuevo(datos, c)])),
          usuarioId: autor.id,
        },
        tx,
      );
      return this.presentar(await this.leer(tx, servicioId, autor), porcentajes);
    });
  }

  /** Excel con todos los registros del filtro y las columnas del control que usa Administración. */
  async excel(filtro: FiltroAdministrativo, usuario: UsuarioSesion): Promise<Buffer> {
    const [servicios, porcentajes] = await Promise.all([
      this.prisma.servicio.findMany({
        where: this.where(filtro, usuario),
        select: seleccion,
        orderBy: [{ baseId: 'asc' }, { fechaAsignacion: 'asc' }, { id: 'asc' }],
      }),
      this.porcentajes(),
    ]);
    const filas = servicios.map((s) => this.presentar(s, porcentajes));
    type Fila = (typeof filas)[number];
    const fecha = (dia: string | null) => (dia ? aFecha(dia) : null);
    const dinero = (valor: string | null) => (valor === null ? null : new Prisma.Decimal(valor));
    const columnas: Columna<Fila>[] = [
      { titulo: 'N.° de instalación', tipo: 'texto', valor: (f) => f.instalacion },
      { titulo: 'OT', tipo: 'texto', valor: (f) => f.ot },
      { titulo: 'Codificación acta', tipo: 'texto', valor: (f) => f.codigoActa },
      { titulo: 'Nombre cliente', tipo: 'texto', valor: (f) => f.cliente },
      { titulo: 'Tipo de trabajo o servicio', tipo: 'texto', valor: (f) => f.tipoTrabajo },
      { titulo: 'Correo', tipo: 'texto', valor: (f) => f.correo },
      { titulo: 'Número', tipo: 'texto', valor: (f) => f.contacto },
      { titulo: 'Estado de Manttone', tipo: 'texto', valor: (f) => f.estadoManttone?.nombre },
      {
        titulo: 'Estado de pago Manttone',
        tipo: 'texto',
        valor: (f) => f.estadoPagoManttone?.nombre,
      },
      {
        titulo: 'Estado del servicio',
        tipo: 'texto',
        valor: (f) => NOMBRE_ESTADO_SERVICIO_ADMINISTRATIVO[f.estadoServicio],
      },
      {
        titulo: 'Fecha de asignación / solicitud',
        tipo: 'fecha',
        valor: (f) => fecha(f.fechaAsignacion),
      },
      { titulo: 'Fecha límite', tipo: 'fecha', valor: (f) => fecha(f.fechaLimite) },
      { titulo: 'Vencidos', tipo: 'entero', valor: (f) => (f.vencido ? 1 : 0) },
      { titulo: 'Fecha de inicio', tipo: 'fecha', valor: (f) => fecha(f.fechaInicio) },
      {
        titulo: 'Fecha de culminación de trabajo',
        tipo: 'fecha',
        valor: (f) => fecha(f.fechaCulminacion),
      },
      { titulo: 'Mes culm.', tipo: 'texto', valor: (f) => nombreMesDe(f.fechaCulminacion) },
      {
        titulo: 'Status informe',
        tipo: 'texto',
        valor: (f) => (f.statusInforme ? NOMBRE_STATUS_INFORME[f.statusInforme] : null),
      },
      { titulo: 'Status acta', tipo: 'texto', valor: (f) => f.statusActa?.nombre },
      {
        titulo: 'Fecha de entrega de acta',
        tipo: 'fecha',
        valor: (f) => fecha(f.fechaEntregaActa),
      },
      { titulo: 'Mes entrega', tipo: 'texto', valor: (f) => nombreMesDe(f.fechaEntregaActa) },
      { titulo: 'Fecha de firma de acta', tipo: 'fecha', valor: (f) => fecha(f.fechaFirmaActa) },
      { titulo: 'Mes firma de acta', tipo: 'texto', valor: (f) => nombreMesDe(f.fechaFirmaActa) },
      { titulo: 'Ingeniero', tipo: 'texto', valor: (f) => f.ingeniero },
      { titulo: 'Base', tipo: 'texto', valor: (f) => f.base.nombre },
      { titulo: 'Monto USD sin IGV', tipo: 'dinero', valor: (f) => dinero(f.montoSinIgv) },
      { titulo: 'Monto USD inc. IGV', tipo: 'dinero', valor: (f) => dinero(f.montoConIgv) },
      {
        titulo: 'Total sin detracción (aproximado)',
        tipo: 'dinero',
        valor: (f) => dinero(f.totalSinDetraccion),
      },
      {
        titulo: 'Status de pago detracción',
        tipo: 'texto',
        valor: (f) => (f.detraccionEstado ? NOMBRE_ESTADO_DETRACCION[f.detraccionEstado] : null),
      },
      {
        titulo: 'Fecha de pago detracción',
        tipo: 'fecha',
        valor: (f) => fecha(f.detraccionFechaPago),
      },
      { titulo: 'Monto detracción', tipo: 'dinero', valor: (f) => dinero(f.detraccion) },
      {
        titulo: 'Status orden de compra',
        tipo: 'texto',
        valor: (f) => NOMBRE_STATUS_DOCUMENTO[f.statusOrdenCompra],
      },
      { titulo: 'Fecha de OC', tipo: 'fecha', valor: (f) => fecha(f.fechaOrdenCompra) },
      { titulo: 'N.° OC', tipo: 'texto', valor: (f) => f.ordenCompra },
      {
        titulo: 'Status de HES',
        tipo: 'texto',
        valor: (f) => NOMBRE_STATUS_DOCUMENTO[f.statusHes],
      },
      { titulo: 'Fecha HES', tipo: 'fecha', valor: (f) => fecha(f.fechaHes) },
      { titulo: 'HES', tipo: 'texto', valor: (f) => f.hes },
      {
        titulo: 'Estado de facturación',
        tipo: 'texto',
        valor: (f) => NOMBRE_ESTADO_FACTURACION[f.estadoFacturacion],
      },
      { titulo: 'N.° factura', tipo: 'texto', valor: (f) => f.numeroFactura },
      { titulo: 'Fecha de facturación', tipo: 'fecha', valor: (f) => fecha(f.fechaFacturacion) },
      { titulo: 'Mes de facturación', tipo: 'texto', valor: (f) => periodoDe(f.fechaFacturacion) },
      { titulo: 'Fecha de vencimiento', tipo: 'fecha', valor: (f) => fecha(f.fechaVencimiento) },
      { titulo: 'Pago real', tipo: 'dinero', valor: (f) => dinero(f.pagoReal) },
      {
        titulo: 'Estado de pago',
        tipo: 'texto',
        valor: (f) => NOMBRE_ESTADO_PAGO[f.estadoPago],
      },
      { titulo: 'Fecha de pago', tipo: 'fecha', valor: (f) => fecha(f.fechaPago) },
      { titulo: 'Mes de pago', tipo: 'texto', valor: (f) => periodoDe(f.fechaPago) },
      { titulo: 'Orden Telebanking', tipo: 'texto', valor: (f) => f.ordenTelebanking },
      { titulo: 'Observaciones / comentarios', tipo: 'texto', valor: (f) => f.observaciones },
    ];
    const libro = new ExcelJS.Workbook();
    agregarHojaTabla(libro, 'Control administrativo', columnas, filas);
    return libroABuffer(libro);
  }

  private where(filtro: FiltroAdministrativo, usuario: UsuarioSesion): Prisma.ServicioWhereInput {
    const condiciones: Prisma.ServicioWhereInput[] = [
      filtroBase(usuario),
      { anuladoEn: null, baseId: filtro.baseId },
    ];
    if (filtro.estado === 'ASIGNADO') {
      condiciones.push({ estado: { in: ['PENDIENTE', 'PROGRAMADO', 'REPROGRAMADO'] } });
    } else if (filtro.estado) {
      condiciones.push({ estado: filtro.estado });
    }
    if (filtro.statusActaId) {
      condiciones.push({ controlAdministrativo: { is: { statusActaId: filtro.statusActaId } } });
    }
    if (filtro.facturacion === 'FACTURADO') {
      condiciones.push({ controlAdministrativo: { is: { numeroFactura: { not: null } } } });
    } else if (filtro.facturacion === 'PENDIENTE') {
      condiciones.push({
        OR: [
          { controlAdministrativo: { is: null } },
          { controlAdministrativo: { is: { numeroFactura: null } } },
        ],
      });
    }
    if (filtro.pago === 'PAGADO') {
      condiciones.push({ controlAdministrativo: { is: { fechaPago: { not: null } } } });
    } else if (filtro.pago === 'PENDIENTE') {
      condiciones.push({
        OR: [
          { controlAdministrativo: { is: null } },
          { controlAdministrativo: { is: { fechaPago: null } } },
        ],
      });
    }
    if (filtro.mes) {
      const [anio, mes] = filtro.mes.split('-').map(Number) as [number, number];
      condiciones.push({
        culminadoEn: {
          gte: inicioDiaLima(new Date(Date.UTC(anio, mes - 1, 1))),
          lt: inicioDiaLima(new Date(Date.UTC(anio, mes, 1))),
        },
      });
    }
    if (filtro.q) {
      const contiene = { contains: filtro.q, mode: 'insensitive' } as const;
      condiciones.push({
        OR: [
          { codigoActa: contiene },
          { instalacion: { is: { numero: contiene } } },
          { instalacion: { is: { razonSocial: contiene } } },
          { controlAdministrativo: { is: { ot: contiene } } },
          { controlAdministrativo: { is: { numeroFactura: contiene } } },
          { controlSolgas: { is: { ordenCompra: contiene } } },
        ],
      });
    }
    return { AND: condiciones };
  }

  private async porcentajes() {
    const [igv, detraccion] = await Promise.all([
      this.parametros.numero('IGV'),
      this.parametros.numero('DETRACCION'),
    ]);
    return { igv, detraccion };
  }

  private async leer(db: Tx | PrismaService, servicioId: number, usuario: UsuarioSesion) {
    const servicio = await db.servicio.findUnique({ where: { id: servicioId }, select: seleccion });
    if (!servicio) throw new NotFoundException('No se encontró el servicio');
    exigirBase(usuario, servicio.baseId);
    if (servicio.anuladoEn) throw new ConflictException('El servicio está anulado');
    return servicio;
  }

  presentar(
    servicio: ServicioAdministrativo,
    porcentajes: { igv: Prisma.Decimal; detraccion: Prisma.Decimal },
  ) {
    const control = servicio.controlAdministrativo;
    const solgas = servicio.controlSolgas;
    const fechaLimite = diaDe(servicio.fechaLimite);
    const fechaCulminacion = diaLimaDe(servicio.culminadoEn);
    const contacto = [servicio.instalacion.contactoNombre, servicio.instalacion.contactoTelefono]
      .filter(Boolean)
      .join(' - ');

    const detraccionEstado = (control?.detraccionEstado ?? null) as EstadoDetraccion | null;
    const conIgv =
      servicio.montoFinal === null
        ? null
        : montoConIgv(servicio.montoFinal.toString(), porcentajes.igv.toString());
    const sugerida =
      conIgv === null ? null : detraccionSugerida(conIgv, porcentajes.detraccion.toString());
    const detraccion =
      sugerida === null
        ? (control?.detraccionMonto ?? null)
        : detraccionVigente({
            estado: detraccionEstado,
            monto: control?.detraccionMonto?.toString() ?? null,
            sugerida,
          });

    return {
      servicioId: servicio.id,
      // ── Del sistema ──
      instalacion: servicio.instalacion.numero,
      codigoActa: servicio.codigoActa,
      cliente: servicio.instalacion.razonSocial,
      tipoTrabajo: servicio.actividad.nombre,
      correo: servicio.instalacion.contactoCorreo,
      contacto: contacto || null,
      estadoServicio: estadoServicioAdministrativo(servicio.estado),
      fechaAsignacion: aDia(servicio.fechaAsignacion),
      fechaLimite,
      vencido: servicioVencido({ fechaLimite, fechaCulminacion, hoy: aDia(hoy()) }),
      fechaInicio: diaLimaDe(servicio.inicioReal),
      fechaCulminacion,
      fechaEntregaActa: diaDe(solgas?.fechaEnvio),
      ingeniero: servicio.ingenieroSolgas,
      base: servicio.base,
      montoSinIgv: servicio.montoFinal?.toFixed(2) ?? null,
      montoConIgv: conIgv?.toFixed(2) ?? null,
      detraccionSugerida: sugerida?.toFixed(2) ?? null,
      detraccionPorcentaje: porcentajes.detraccion.toString(),
      /** La que rige: la escrita por el analista o, si no hay, la sugerida. */
      detraccion: detraccion?.toFixed(2) ?? null,
      totalSinDetraccion:
        conIgv === null ? null : totalSinDetraccion(conIgv, detraccion?.toString() ?? 0).toFixed(2),
      statusOrdenCompra: statusOrdenCompra({
        solped: solgas?.solped,
        ordenCompra: solgas?.ordenCompra,
      }),
      ordenCompra: solgas?.ordenCompra ?? null,
      statusHes: statusHes(solgas?.hes),
      hes: solgas?.hes ?? null,
      estadoFacturacion: estadoFacturacion(control?.numeroFactura),
      estadoPago: estadoPago(control?.fechaPago),
      // ── Manual ──
      ot: control?.ot ?? null,
      estadoManttone: control?.estadoManttone ?? null,
      estadoPagoManttone: control?.estadoPagoManttone ?? null,
      statusInforme: (control?.statusInforme ?? null) as StatusInforme | null,
      statusActa: control?.statusActa ?? null,
      fechaFirmaActa: diaDe(control?.fechaFirmaActa),
      detraccionEstado,
      detraccionFechaPago: diaDe(control?.detraccionFechaPago),
      detraccionMonto: control?.detraccionMonto?.toFixed(2) ?? null,
      fechaOrdenCompra: diaDe(control?.fechaOrdenCompra),
      fechaHes: diaDe(control?.fechaHes),
      numeroFactura: control?.numeroFactura ?? null,
      fechaFacturacion: diaDe(control?.fechaFacturacion),
      fechaVencimiento: diaDe(control?.fechaVencimiento),
      pagoReal: control?.pagoReal?.toFixed(2) ?? null,
      fechaPago: diaDe(control?.fechaPago),
      ordenTelebanking: control?.ordenTelebanking ?? null,
      observaciones: control?.observaciones ?? null,
      actualizadoEn: control?.actualizadoEn ?? null,
    };
  }
}
