import {
  entraEnActa,
  grupoActa,
  GRUPOS_ACTA,
  TITULOS_GRUPO_ACTA,
  type GrupoActa,
} from '@citec/shared';
import { Prisma } from '../generated/prisma/client.js';
import { D, dia, diaLima, redondear, sumar } from './formato.js';

/**
 * Datos del «Acta de liquidación» que CITEC envía a Solgas (REQ-068).
 *
 * Sale de la **última versión FINAL** de la valorización (la que validó Coordinación y fijó el
 * monto final del servicio), con los montos tal como quedaron congelados en sus líneas: nada se
 * vuelve a calcular con tarifas o tipos de cambio de hoy. Solo entran las líneas que se cobran
 * (cobrables y realizadas) y el recargo horario de la versión, así que la suma de los bloques es
 * el total sin IGV de la versión.
 */

export const CLIENTE_A_FACTURAR = 'SOLGAS S.A.';
export const EMPRESA_CITEC = 'CITEC SERVICES PERU S.A.C.';

export const seleccionActa = {
  id: true,
  baseId: true,
  codigoActa: true,
  anuladoEn: true,
  inicioReal: true,
  culminadoEn: true,
  fechaProgramada: true,
  montoFinal: true,
  montoPresentado: true,
  montoAprobado: true,
  base: { select: { codigo: true, nombre: true } },
  actividad: { select: { nombre: true } },
  codigoServicio: { select: { codigo: true, nombre: true } },
  cuadrilla: { select: { codigo: true, nombre: true } },
  tanque: { select: { serie: true, capacidadGal: true } },
  clasificacion: { select: { codigo: true, nombre: true } },
  servicioSolgas: { select: { nombre: true } },
  instalacion: {
    select: {
      numero: true,
      razonSocial: true,
      direccion: true,
      distrito: true,
      zonaMovilizacion: true,
      tanques: {
        where: { activo: true },
        select: { serie: true, capacidadGal: true },
        orderBy: { serie: 'asc' },
      },
    },
  },
  controlSolgas: {
    select: {
      fechaEnvio: true,
      numeroAfiGasto: true,
      tipoTrabajo: true,
      solped: true,
      ordenCompra: true,
      hes: true,
    },
  },
  // Documentos de sustento vigentes (no anulados) con su tipo.
  archivos: {
    where: { anuladoEn: null, tipoDocumentoId: { not: null } },
    select: { tipoDocumentoId: true },
  },
  versiones: {
    where: { estado: 'FINAL' },
    orderBy: { numero: 'desc' },
    take: 1,
    select: {
      id: true,
      numero: true,
      numeroCotizacion: true,
      tipoCambio: true,
      fechaTipoCambio: true,
      recargoPorcentaje: true,
      ingresoUsd: true,
      validadoEn: true,
      lineas: {
        orderBy: [{ orden: 'asc' }, { id: 'asc' }],
        select: {
          seccion: true,
          origen: true,
          descripcion: true,
          unidad: true,
          cantidad: true,
          moneda: true,
          precioUnitario: true,
          cobrable: true,
          realizada: true,
          aplicaRecargo: true,
          ingresoUsd: true,
          partida: { select: { codigo: true } },
          material: { select: { codigo: true } },
        },
      },
    },
  },
} as const satisfies Prisma.ServicioSelect;

export type RegistroActa = Prisma.ServicioGetPayload<{ select: typeof seleccionActa }>;

/** Tipo de documento del catálogo TIPO_DOCUMENTO, para la lista de sustentos del acta. */
export interface TipoDocumentoActa {
  id: number;
  codigo: string;
  nombre: string;
}

export interface LineaActa {
  item: string;
  codigo: string | null;
  descripcion: string;
  unidad: string | null;
  /** `null` en la fila del recargo horario (no tiene cantidad ni precio unitario). */
  cantidad: Prisma.Decimal | null;
  precioUnitarioUsd: Prisma.Decimal | null;
  /** Subtotal congelado de la línea (USD sin IGV). */
  montoParcialUsd: Prisma.Decimal;
}

export interface BloqueActa {
  grupo: GrupoActa;
  numero: number;
  titulo: string;
  lineas: LineaActa[];
  subtotalUsd: Prisma.Decimal;
}

export interface DocumentoSustento {
  codigo: string;
  nombre: string;
  adjunto: boolean;
}

export interface ActaLiquidacion {
  versionId: number;
  numeroVersion: number;
  numeroCotizacion: string | null;
  validadoEn: Date | null;
  /** Fecha de envío registrada; si aún no se envía, el día en que se genera (columna `date`). */
  fechaEmision: Date;
  cabecera: {
    base: string;
    numeroInstalacion: string;
    cuadrilla: string | null;
    codigoActa: string;
    /**
     * Días de ejecución, `DD/MM/AAAA` o `DD/MM/AAAA al DD/MM/AAAA`: del inicio real a la
     * culminación (hora del Perú) o, si aún no inicia, la fecha programada.
     */
    fechaEjecucion: string | null;
    clienteFacturar: string;
    clienteAtendido: string;
    tanques: { serie: string; capacidadGal: Prisma.Decimal }[];
    direccion: string | null;
    distrito: string | null;
    actividad: string;
    alcance: string | null;
    /** Informes y actas adjuntos al servicio (tipos de documento cuyo nombre empieza así). */
    informeActa: string[];
    zonaMovilizacion: string | null;
  };
  bloques: BloqueActa[];
  /** Total sin IGV guardado en la versión FINAL (USD). */
  totalSinIgvUsd: Prisma.Decimal;
  tipoCambio: Prisma.Decimal;
  fechaTipoCambio: Date;
  totalSinIgvPen: Prisma.Decimal;
  /** Monto presentado a Solgas (liquidado), si ya se registró. */
  montoLiquidadoUsd: Prisma.Decimal | null;
  montoAprobadoUsd: Prisma.Decimal | null;
  documentos: DocumentoSustento[];
  solgas: {
    clasificacion: string | null;
    numeroAfiGasto: string | null;
    tipoTrabajo: string | null;
    solped: string | null;
    ordenCompra: string | null;
    hes: string | null;
  };
}

/** Un tipo de documento cuenta como «INF/ACTA» si su nombre empieza con «Informe» o «Acta». */
const PATRON_INFORME_ACTA = /^(informe|acta)\b/i;

/**
 * Convierte el servicio leído (con su última versión FINAL) en el modelo que imprime el PDF.
 * Lanza si el servicio no tiene versión FINAL: quien llama lo valida antes (409).
 */
export function armarActa(
  registro: RegistroActa,
  tiposDocumento: TipoDocumentoActa[],
  hoy: Date,
): ActaLiquidacion {
  const version = registro.versiones[0];
  if (!version) throw new Error('El servicio no tiene valorización FINAL');
  const tc = D(version.tipoCambio);
  const aUsd = (monto: Prisma.Decimal, moneda: string) =>
    moneda === 'PEN' ? redondear(D(monto).div(tc), 4) : D(monto);

  // Recargo horario: misma regla que el motor (porcentaje sobre el ingreso de las líneas con recargo).
  const recargoPorcentaje = D(version.recargoPorcentaje);
  const baseRecargo = sumar(
    version.lineas.filter((l) => l.aplicaRecargo).map((l) => D(l.ingresoUsd)),
  );
  const montoRecargo = redondear(baseRecargo.times(recargoPorcentaje).div(100), 4);

  const cobradas = version.lineas.filter(entraEnActa);
  const bloques = GRUPOS_ACTA.map((grupo, indice): BloqueActa => {
    const numero = indice + 1;
    const lineas = cobradas
      .filter((l) => grupoActa(l.seccion, l.origen) === grupo)
      .map((l, i): LineaActa => ({
        item: `${numero}.${i + 1}`,
        codigo: l.partida?.codigo ?? l.material?.codigo ?? null,
        descripcion: l.descripcion,
        unidad: l.unidad,
        cantidad: D(l.cantidad),
        precioUnitarioUsd: aUsd(l.precioUnitario, l.moneda),
        montoParcialUsd: D(l.ingresoUsd),
      }));
    if (grupo === 'ADICIONALES' && !montoRecargo.isZero()) {
      lineas.push({
        item: `${numero}.${lineas.length + 1}`,
        codigo: null,
        descripcion: `Trabajos fuera del horario – recargo ${recargoPorcentaje.toFixed(2)} %`,
        unidad: '%',
        cantidad: null,
        precioUnitarioUsd: null,
        montoParcialUsd: montoRecargo,
      });
    }
    return {
      grupo,
      numero,
      titulo: TITULOS_GRUPO_ACTA[grupo],
      lineas,
      subtotalUsd: sumar(lineas.map((l) => l.montoParcialUsd)),
    };
  });

  const adjuntos = new Set(registro.archivos.map((a) => a.tipoDocumentoId));
  const documentos = tiposDocumento.map((tipo) => ({
    codigo: tipo.codigo,
    nombre: tipo.nombre,
    adjunto: adjuntos.has(tipo.id),
  }));

  const s = registro;
  const totalSinIgvUsd = D(version.ingresoUsd);
  const desde = s.inicioReal ? diaLima(s.inicioReal) : dia(s.fechaProgramada) || null;
  const hasta = s.culminadoEn ? diaLima(s.culminadoEn) : null;
  const fechaEjecucion = desde && hasta && hasta !== desde ? `${desde} al ${hasta}` : desde;
  const tanques = s.tanque ? [s.tanque] : s.instalacion.tanques;
  const control = s.controlSolgas;

  return {
    versionId: version.id,
    numeroVersion: version.numero,
    numeroCotizacion: version.numeroCotizacion,
    validadoEn: version.validadoEn,
    fechaEmision: control?.fechaEnvio ?? hoy,
    cabecera: {
      base: `${s.base.codigo} · ${s.base.nombre}`,
      numeroInstalacion: s.instalacion.numero,
      cuadrilla: s.cuadrilla
        ? [s.cuadrilla.codigo, s.cuadrilla.nombre].filter(Boolean).join(' · ')
        : null,
      codigoActa: s.codigoActa,
      fechaEjecucion,
      clienteFacturar: CLIENTE_A_FACTURAR,
      clienteAtendido: s.instalacion.razonSocial,
      tanques: tanques.map((t) => ({ serie: t.serie, capacidadGal: D(t.capacidadGal) })),
      direccion: s.instalacion.direccion,
      distrito: s.instalacion.distrito,
      actividad: s.actividad.nombre,
      alcance: s.codigoServicio ? `${s.codigoServicio.codigo} · ${s.codigoServicio.nombre}` : null,
      informeActa: documentos
        .filter((d) => d.adjunto && PATRON_INFORME_ACTA.test(d.nombre.trim()))
        .map((d) => d.nombre),
      zonaMovilizacion: s.instalacion.zonaMovilizacion,
    },
    bloques,
    totalSinIgvUsd,
    tipoCambio: tc,
    fechaTipoCambio: version.fechaTipoCambio,
    totalSinIgvPen: redondear(totalSinIgvUsd.times(tc)),
    montoLiquidadoUsd: s.montoPresentado === null ? null : D(s.montoPresentado),
    montoAprobadoUsd: s.montoAprobado === null ? null : D(s.montoAprobado),
    documentos,
    solgas: {
      clasificacion: s.clasificacion?.nombre ?? null,
      numeroAfiGasto: control?.numeroAfiGasto ?? null,
      tipoTrabajo: control?.tipoTrabajo ?? null,
      solped: control?.solped ?? null,
      ordenCompra: control?.ordenCompra ?? null,
      hes: control?.hes ?? null,
    },
  };
}
