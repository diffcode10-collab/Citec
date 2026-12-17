import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  CAMPOS_CONTROL_SOLGAS,
  ETIQUETAS_CONTROL_SOLGAS,
  estadoLiquidacion,
  type CampoControlSolgas,
} from '@citec/shared';
import { BitacoraService } from '../bitacora/bitacora.service.js';
import { exigirBase, UsuarioSesion } from '../comun/sesion.js';
import { armarActa, seleccionActa } from '../documentos/acta-liquidacion.js';
import { PdfService } from '../documentos/pdf.service.js';
import { htmlActaLiquidacion } from '../documentos/plantillas/acta-liquidacion.html.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService, Tx } from '../prisma/prisma.service.js';
import { aDia, hoy } from '../tarifario/utiles.js';
import { GuardarControlSolgas } from './esquemas.js';

const seleccionControl = {
  fechaEnvio: true,
  numeroAfiGasto: true,
  tipoTrabajo: true,
  solped: true,
  ordenCompra: true,
  hes: true,
  actualizadoEn: true,
} as const satisfies Prisma.ControlSolgasSelect;

const seleccionServicio = {
  id: true,
  baseId: true,
  codigoActa: true,
  estado: true,
  anuladoEn: true,
  montoFinal: true,
  montoPresentado: true,
  montoAprobado: true,
  clasificacion: { select: { codigo: true, nombre: true } },
  controlSolgas: { select: seleccionControl },
  versiones: {
    where: { estado: 'FINAL' },
    orderBy: { numero: 'desc' },
    take: 1,
    select: { id: true, numero: true, ingresoUsd: true, validadoEn: true },
  },
} as const satisfies Prisma.ServicioSelect;

type ServicioControl = Prisma.ServicioGetPayload<{ select: typeof seleccionServicio }>;
type ValorCampo = string | null;

export const MENSAJE_SIN_FINAL =
  'Sin valorización FINAL no hay acta de liquidación ni datos de Solgas; Coordinación debe validarla primero';

/** Valor comparable de un campo: la fecha como `AAAA-MM-DD`, los códigos tal cual. */
function valorDe(control: ServicioControl['controlSolgas'], campo: CampoControlSolgas): ValorCampo {
  if (!control) return null;
  if (campo === 'fechaEnvio') return control.fechaEnvio ? aDia(control.fechaEnvio) : null;
  return control[campo];
}

function valorNuevo(datos: GuardarControlSolgas, campo: CampoControlSolgas): ValorCampo {
  const valor = datos[campo];
  if (valor === null || valor === undefined) return null;
  return valor instanceof Date ? aDia(valor) : valor;
}

/**
 * Control Solgas del servicio (REQ-068): datos de cobro de Solgas, estado de liquidación y acta
 * de liquidación en PDF. Fuera del contrato: se presenta en la adenda (docs/16).
 */
@Injectable()
export class ControlSolgasService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly bitacora: BitacoraService,
    private readonly pdf: PdfService,
  ) {}

  /** Datos de Solgas, estado de liquidación y la versión FINAL que usa el acta. */
  async obtener(servicioId: number, usuario: UsuarioSesion) {
    const servicio = await this.leer(this.prisma, servicioId, usuario);
    return this.presentar(servicio);
  }

  /**
   * Registra o corrige los datos de Solgas. Solo con valorización FINAL y servicio no anulado.
   * Cambiar o quitar un dato ya registrado exige motivo. Lo que cambió (antes y después) queda en
   * la bitácora del servicio con la acción CONTROL_SOLGAS.
   */
  async guardar(servicioId: number, datos: GuardarControlSolgas, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      const servicio = await this.leer(tx, servicioId, autor);
      if (servicio.anuladoEn) throw new ConflictException('El servicio está anulado');
      if (servicio.montoFinal === null || servicio.versiones.length === 0) {
        throw new ConflictException(MENSAJE_SIN_FINAL);
      }
      if (datos.fechaEnvio && datos.fechaEnvio > hoy()) {
        throw new BadRequestException('La fecha de envío no puede ser posterior a hoy');
      }

      const cambiados = CAMPOS_CONTROL_SOLGAS.filter(
        (campo) =>
          datos[campo] !== undefined &&
          valorNuevo(datos, campo) !== valorDe(servicio.controlSolgas, campo),
      );
      if (cambiados.length === 0) return this.presentar(servicio);

      const corregidos = cambiados.filter((c) => valorDe(servicio.controlSolgas, c) !== null);
      if (corregidos.length > 0 && !datos.motivo) {
        const nombres = corregidos.map((c) => ETIQUETAS_CONTROL_SOLGAS[c]).join(', ');
        throw new BadRequestException(
          `Indica el motivo: corriges un dato ya registrado (${nombres})`,
        );
      }

      const cambios = Object.fromEntries(cambiados.map((c) => [c, datos[c] ?? null]));
      await tx.controlSolgas.upsert({
        where: { servicioId },
        create: { servicioId, ...cambios },
        update: cambios,
      });
      await this.bitacora.registrar(
        {
          entidad: 'Servicio',
          entidadId: servicioId,
          accion: 'CONTROL_SOLGAS',
          antes: Object.fromEntries(cambiados.map((c) => [c, valorDe(servicio.controlSolgas, c)])),
          despues: Object.fromEntries(cambiados.map((c) => [c, valorNuevo(datos, c)])),
          motivo: datos.motivo ?? null,
          usuarioId: autor.id,
        },
        tx,
      );
      return this.presentar(await this.leer(tx, servicioId, autor));
    });
  }

  /** PDF del acta de liquidación con la última versión FINAL (409 si no hay). */
  async pdfActa(servicioId: number, usuario: UsuarioSesion) {
    const registro = await this.prisma.servicio.findUnique({
      where: { id: servicioId },
      select: seleccionActa,
    });
    if (!registro) throw new NotFoundException('No se encontró el servicio');
    exigirBase(usuario, registro.baseId);
    if (registro.anuladoEn) throw new ConflictException('El servicio está anulado');
    if (registro.versiones.length === 0) throw new ConflictException(MENSAJE_SIN_FINAL);

    // Todos los tipos activos del catálogo y, además, los inactivos que tengan un archivo adjunto
    // (para no esconder un sustento que sí está).
    const adjuntos = [...new Set(registro.archivos.map((a) => a.tipoDocumentoId!))];
    const tiposDocumento = await this.prisma.catalogoItem.findMany({
      where: { tipo: 'TIPO_DOCUMENTO', OR: [{ activo: true }, { id: { in: adjuntos } }] },
      select: { id: true, codigo: true, nombre: true },
      orderBy: [{ orden: 'asc' }, { nombre: 'asc' }],
    });
    const acta = armarActa(registro, tiposDocumento, hoy());
    const archivo = await this.pdf.generar(htmlActaLiquidacion(acta), {
      pie: `Acta de liquidación · Acta ${acta.cabecera.codigoActa} · Valorización FINAL v${acta.numeroVersion}`,
    });
    return { acta, archivo };
  }

  private async leer(db: Tx | PrismaService, servicioId: number, usuario: UsuarioSesion) {
    const servicio = await db.servicio.findUnique({
      where: { id: servicioId },
      select: seleccionServicio,
    });
    if (!servicio) throw new NotFoundException('No se encontró el servicio');
    exigirBase(usuario, servicio.baseId);
    return servicio;
  }

  private presentar(servicio: ServicioControl) {
    const control = servicio.controlSolgas;
    return {
      servicioId: servicio.id,
      codigoActa: servicio.codigoActa,
      anulado: servicio.anuladoEn !== null,
      valorizado: servicio.montoFinal !== null,
      montoFinal: servicio.montoFinal,
      montoPresentado: servicio.montoPresentado,
      montoAprobado: servicio.montoAprobado,
      /** Versión que imprime el acta: la última FINAL. */
      versionFinal: servicio.versiones[0] ?? null,
      /** AFI o GASTO, según la importación de Solgas (REQ-050). */
      clasificacion: servicio.clasificacion,
      estado: estadoLiquidacion({
        valorizado: servicio.montoFinal !== null,
        cancelado: servicio.estado === 'CANCELADO',
        fechaEnvio: control?.fechaEnvio ?? null,
        ordenCompra: control?.ordenCompra ?? null,
        hes: control?.hes ?? null,
      }),
      control: control ? { ...control, fechaEnvio: valorDe(control, 'fechaEnvio') } : null,
    };
  }
}
