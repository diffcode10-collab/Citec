import { Prisma } from '../generated/prisma/client.js';
import { EstadoValorizacion, SeccionLinea } from '../generated/prisma/enums.js';
import { D, redondear, sumar } from './formato.js';

/**
 * Datos de la «Ficha de control operativo» (prevalorización) tal como se imprimen.
 *
 * Los montos salen de lo guardado en la versión: subtotales de línea (`ingresoUsd`) y totales
 * de la versión (`ingresoUsd`, `igvUsd`, `totalUsd`). No se vuelve a calcular nada distinto de
 * lo que muestra la pantalla; solo se agrupan las líneas por sección y se suma el recargo
 * horario con la misma regla del motor compartido.
 */

export const seleccionFicha = {
  id: true,
  numero: true,
  estado: true,
  numeroCotizacion: true,
  tipoCambio: true,
  fechaTipoCambio: true,
  factorRentabilidad: true,
  recargoPorcentaje: true,
  igvPorcentaje: true,
  ingresoUsd: true,
  igvUsd: true,
  totalUsd: true,
  creadoEn: true,
  cerradoEn: true,
  creadoPor: { select: { nombre: true } },
  lineas: {
    orderBy: [{ orden: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      seccion: true,
      descripcion: true,
      unidad: true,
      cantidad: true,
      moneda: true,
      costoUnitario: true,
      precioUnitario: true,
      montoPropuesto: true,
      cobrable: true,
      aplicaRecargo: true,
      costoUsd: true,
      ingresoUsd: true,
      partida: { select: { codigo: true } },
      material: { select: { codigo: true } },
      perfil: { select: { codigo: true } },
      tipoOtro: { select: { codigo: true } },
    },
  },
  servicio: {
    select: {
      id: true,
      ot: true,
      baseId: true,
      codigoActa: true,
      fechaAsignacion: true,
      fechaLimite: true,
      fechaProgramada: true,
      inicioReal: true,
      culminadoEn: true,
      ingenieroSolgas: true,
      base: { select: { codigo: true, nombre: true } },
      actividad: { select: { nombre: true } },
      codigoServicio: { select: { codigo: true, nombre: true } },
      activoActa: { select: { codigo: true } },
      condicionHoraria: { select: { nombre: true } },
      tanque: { select: { serie: true, capacidadGal: true } },
      instalacion: {
        select: {
          numero: true,
          razonSocial: true,
          ubigeo: true,
          distrito: true,
          tipo: { select: { nombre: true } },
        },
      },
      cuadrilla: { select: { lider: { select: { nombres: true, apellidos: true } } } },
    },
  },
} as const satisfies Prisma.VersionValorizacionSelect;

export type RegistroFicha = Prisma.VersionValorizacionGetPayload<{
  select: typeof seleccionFicha;
}>;

export interface LineaFicha {
  item: string;
  codigo: string | null;
  descripcion: string;
  unidad: string | null;
  cantidad: Prisma.Decimal;
  /** Costo de compra unitario en USD. */
  costoUnitarioUsd: Prisma.Decimal;
  /** Precio unitario al cliente en USD. */
  precioUnitarioUsd: Prisma.Decimal;
  /** Subtotal guardado de la línea (0 si no es cobrable). */
  totalUsd: Prisma.Decimal;
  cobrable: boolean;
  /** Grúa: monto propuesto por el supervisor del cliente, en USD. */
  montoPropuestoUsd: Prisma.Decimal | null;
}

export interface SeccionFicha {
  seccion: SeccionLinea;
  codigo: string;
  titulo: string;
  lineas: LineaFicha[];
  /** Solo en B.1: fila «TRABAJOS FUERA DEL HORARIO». */
  recargo?: { porcentaje: Prisma.Decimal; montoUsd: Prisma.Decimal };
  subtotalUsd: Prisma.Decimal;
}

export interface FichaPrevalorizacion {
  versionId: number;
  numeroVersion: number;
  estado: EstadoValorizacion;
  /** `false` mientras la versión está en BORRADOR (lleva marca de agua). */
  cerrada: boolean;
  numeroCotizacion: string | null;
  fechaCotizacion: Date;
  tipoCambio: Prisma.Decimal;
  fechaTipoCambio: Date;
  factorRentabilidad: Prisma.Decimal;
  igvPorcentaje: Prisma.Decimal;
  elaboradoPor: string | null;
  cabecera: {
    actividadPrincipal: string;
    numeroInstalacion: string;
    razonSocial: string;
    base: string;
    ingenieroCliente: string | null;
    condicionHoraria: string | null;
    serieTanque: string | null;
    capacidadTanqueGal: Prisma.Decimal | null;
    tipoInstalacion: string | null;
    ubigeo: string | null;
    codigoActa: string;
    alcance: string | null;
    ot: string;
    fechaAsignacion: Date;
    fechaInicio: Date | null;
    fechaFin: Date | null;
    liderCuadrilla: string | null;
  };
  secciones: SeccionFicha[];
  totalSuministrosUsd: Prisma.Decimal;
  totalServicioUsd: Prisma.Decimal;
  totalSinIgvUsd: Prisma.Decimal;
  igvUsd: Prisma.Decimal;
  totalConIgvUsd: Prisma.Decimal;
  totalConIgvPen: Prisma.Decimal;
}

export const ESTRUCTURA_SECCIONES: { seccion: SeccionLinea; codigo: string; titulo: string }[] = [
  { seccion: SeccionLinea.SUMINISTRO, codigo: 'A.1', titulo: 'COMPRA DE SUMINISTROS' },
  { seccion: SeccionLinea.MANO_OBRA, codigo: 'B.1', titulo: 'MANO DE OBRA' },
  { seccion: SeccionLinea.FACILIDAD, codigo: 'B.2', titulo: 'FACILIDADES' },
  { seccion: SeccionLinea.ACTIVIDAD_SECUNDARIA, codigo: 'B.3', titulo: 'ACTIVIDADES SECUNDARIAS' },
  { seccion: SeccionLinea.GRUA, codigo: 'B.4', titulo: 'GRÚA Y MANIOBRAS' },
  { seccion: SeccionLinea.OTRO, codigo: 'B.5', titulo: 'OTROS ADICIONALES' },
];

/** Convierte la ficha leída de la base en el modelo que imprimen el PDF y el Excel. */
export function armarFicha(registro: RegistroFicha): FichaPrevalorizacion {
  const tc = D(registro.tipoCambio);
  const aUsd = (monto: Prisma.Decimal, moneda: string) =>
    moneda === 'PEN' ? redondear(D(monto).div(tc), 4) : D(monto);

  // Recargo horario: misma regla que el motor (porcentaje sobre el ingreso de las líneas con recargo).
  const baseRecargo = sumar(
    registro.lineas.filter((l) => l.aplicaRecargo).map((l) => D(l.ingresoUsd)),
  );
  const recargoPorcentaje = D(registro.recargoPorcentaje);
  const montoRecargo = redondear(baseRecargo.times(recargoPorcentaje).div(100), 4);

  const secciones = ESTRUCTURA_SECCIONES.map(({ seccion, codigo, titulo }): SeccionFicha => {
    const lineas = registro.lineas
      .filter((l) => l.seccion === seccion)
      .map((l, indice): LineaFicha => ({
        item: `${codigo}.${indice + 1}`,
        codigo:
          l.partida?.codigo ?? l.material?.codigo ?? l.perfil?.codigo ?? l.tipoOtro?.codigo ?? null,
        descripcion: l.descripcion,
        unidad: l.unidad,
        cantidad: D(l.cantidad),
        costoUnitarioUsd: aUsd(l.costoUnitario, l.moneda),
        precioUnitarioUsd: aUsd(l.precioUnitario, l.moneda),
        totalUsd: D(l.ingresoUsd),
        cobrable: l.cobrable,
        montoPropuestoUsd: l.montoPropuesto === null ? null : aUsd(l.montoPropuesto, l.moneda),
      }));
    const sumaLineas = sumar(lineas.map((l) => l.totalUsd));
    if (seccion === SeccionLinea.MANO_OBRA) {
      return {
        seccion,
        codigo,
        titulo,
        lineas,
        recargo: { porcentaje: recargoPorcentaje, montoUsd: montoRecargo },
        subtotalUsd: sumaLineas.plus(montoRecargo),
      };
    }
    return { seccion, codigo, titulo, lineas, subtotalUsd: sumaLineas };
  });

  const s = registro.servicio;
  const lider = s.cuadrilla?.lider;
  const alcance = s.codigoServicio
    ? `${s.codigoServicio.codigo} · ${s.codigoServicio.nombre}`
    : null;

  return {
    versionId: registro.id,
    numeroVersion: registro.numero,
    estado: registro.estado,
    cerrada: registro.estado !== EstadoValorizacion.BORRADOR,
    numeroCotizacion: registro.numeroCotizacion,
    fechaCotizacion: registro.cerradoEn ?? registro.creadoEn,
    tipoCambio: tc,
    fechaTipoCambio: registro.fechaTipoCambio,
    factorRentabilidad: D(registro.factorRentabilidad),
    igvPorcentaje: D(registro.igvPorcentaje),
    elaboradoPor: registro.creadoPor?.nombre ?? null,
    cabecera: {
      actividadPrincipal: s.actividad.nombre,
      numeroInstalacion: s.instalacion.numero,
      razonSocial: s.instalacion.razonSocial,
      base: `${s.base.codigo} · ${s.base.nombre}`,
      ingenieroCliente: s.ingenieroSolgas,
      condicionHoraria: s.condicionHoraria?.nombre ?? null,
      serieTanque: s.tanque?.serie ?? null,
      capacidadTanqueGal: s.tanque ? D(s.tanque.capacidadGal) : null,
      tipoInstalacion: s.instalacion.tipo?.nombre ?? null,
      ubigeo: s.instalacion.ubigeo ?? null,
      codigoActa: s.codigoActa,
      alcance,
      ot: s.ot,
      fechaAsignacion: s.fechaAsignacion,
      fechaInicio: s.inicioReal ?? s.fechaProgramada ?? null,
      fechaFin: s.culminadoEn ?? null,
      liderCuadrilla: lider ? `${lider.nombres} ${lider.apellidos}` : null,
    },
    secciones,
    totalSuministrosUsd: redondear(secciones[0]!.subtotalUsd),
    totalServicioUsd: redondear(sumar(secciones.slice(1).map((sec) => sec.subtotalUsd))),
    totalSinIgvUsd: D(registro.ingresoUsd),
    igvUsd: D(registro.igvUsd),
    totalConIgvUsd: D(registro.totalUsd),
    totalConIgvPen: redondear(D(registro.totalUsd).times(tc)),
  };
}
