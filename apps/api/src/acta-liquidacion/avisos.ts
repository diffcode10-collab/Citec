import { cobraHospedajeOAlimentacion, vaTrasLaCotizacion, type AvisoActa } from '@citec/shared';
import { filtroBase, type UsuarioSesion } from '../comun/sesion.js';
import { Prisma } from '../generated/prisma/client.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { vigenteEn } from '../tarifario/utiles.js';
import { campo, type ExpedienteArmado, type RegistroExpediente } from './expediente.js';

/** Actas que se nombran antes de resumir las demás. */
const MAXIMO_NOMBRADAS = 5;

/** Precio con al menos dos decimales, sin perder los que tenga la tarifa. */
const enTexto = (moneda: string, monto: Prisma.Decimal) =>
  `${moneda} ${monto.toFixed(Math.max(2, monto.decimalPlaces()))}`;

/** Otros servicios con el mismo número de cotización, en su valorización o en su acta. */
async function cotizacionRepetida(
  db: PrismaService,
  expediente: ExpedienteArmado,
  usuario: UsuarioSesion,
): Promise<AvisoActa[]> {
  const numero = campo(expediente, 'numeroCotizacion').valor.trim();
  if (!numero) return [];
  const where: Prisma.ServicioWhereInput = {
    id: { not: expediente.servicioId },
    anuladoEn: null,
    OR: [
      { versiones: { some: { numeroCotizacion: { equals: numero, mode: 'insensitive' } } } },
      { expedienteActa: { datos: { path: ['campos', 'numeroCotizacion'], equals: numero } } },
    ],
  };
  // El número es de toda la empresa; el código solo se muestra a quien puede ver ese servicio.
  const visibles: Prisma.ServicioWhereInput = { AND: [where, filtroBase(usuario)] };
  const [total, nombradas] = await Promise.all([
    db.servicio.count({ where }),
    db.servicio.findMany({
      where: visibles,
      orderBy: { id: 'desc' },
      take: MAXIMO_NOMBRADAS,
      select: { codigoActa: true },
    }),
  ]);
  if (total === 0) return [];
  const resto = total - nombradas.length;
  return [
    {
      tipo: 'COTIZACION_REPETIDA',
      texto: `El número de cotización ${numero} ya está en ${total === 1 ? 'otra acta' : `otras ${total} actas`}`,
      detalle: [
        ...nombradas.map((s) => s.codigoActa),
        ...(resto > 0
          ? [nombradas.length > 0 ? `y ${resto} más` : 'En una base que no tienes asignada']
          : []),
      ],
    },
  ];
}

/** Líneas que se cobran por encima de la tarifa del contrato vigente al valorizar. */
async function preciosSobreElContrato(
  db: PrismaService,
  servicio: RegistroExpediente,
  impresas: ReadonlySet<number>,
): Promise<AvisoActa[]> {
  const version = servicio.versiones[0];
  if (!version) return [];
  const lineas = version.lineas.flatMap((linea) =>
    linea.partida?.contractual && impresas.has(linea.id)
      ? [{ ...linea, partidaId: linea.partida.id }]
      : [],
  );
  if (lineas.length === 0) return [];
  const tarifas = await db.tarifaPartida.findMany({
    where: {
      partidaId: { in: [...new Set(lineas.map((l) => l.partidaId))] },
      ...vigenteEn(version.fechaTipoCambio),
    },
    orderBy: { vigenteDesde: 'desc' },
    select: { partidaId: true, monto: true, moneda: true },
  });
  const detalle = lineas.flatMap((linea) => {
    const tarifa = tarifas.find((t) => t.partidaId === linea.partidaId);
    if (!tarifa) return [];
    let limite = tarifa.monto;
    if (linea.moneda !== tarifa.moneda) {
      limite =
        linea.moneda === 'PEN'
          ? tarifa.monto.mul(version.tipoCambio)
          : tarifa.monto.div(version.tipoCambio);
      // El cambio de moneda deja decimales sueltos: se compara al céntimo.
      limite = limite.toDecimalPlaces(2, Prisma.Decimal.ROUND_UP);
    }
    if (linea.precioUnitario.lte(limite)) return [];
    return [
      `${linea.descripcion}: ${enTexto(linea.moneda, linea.precioUnitario)}; el contrato dice ${enTexto(tarifa.moneda, tarifa.monto)}`,
    ];
  });
  if (detalle.length === 0) return [];
  return [
    {
      tipo: 'PRECIO_SOBRE_CONTRATO',
      texto:
        detalle.length === 1
          ? '1 precio supera el del contrato'
          : `${detalle.length} precios superan el del contrato`,
      detalle,
    },
  ];
}

function hospedajeOAlimentacion(expediente: ExpedienteArmado): AvisoActa[] {
  const detalle = expediente.cotizacion.grupos
    .flatMap((g) => g.lineas)
    .filter((l) => cobraHospedajeOAlimentacion(l.descripcion))
    .map((l) => l.descripcion);
  if (detalle.length === 0) return [];
  const conSustento = expediente.anexos.some((a) => vaTrasLaCotizacion(a.tipo));
  return [
    {
      tipo: 'HOSPEDAJE_ALIMENTACION',
      texto: `La cotización cobra hospedaje o alimentación${conSustento ? '' : ' y falta adjuntar el sustento económico'}`,
      detalle,
    },
  ];
}

/** Lo que conviene revisar antes de enviar el acta a Solgas (REQ-154). Nada de esto la detiene. */
export async function avisosDelActa(
  db: PrismaService,
  servicio: RegistroExpediente,
  expediente: ExpedienteArmado,
  usuario: UsuarioSesion,
): Promise<AvisoActa[]> {
  const impresas = new Set(
    expediente.cotizacion.grupos.flatMap((g) =>
      g.lineas.flatMap((l) => (l.id === null ? [] : [l.id])),
    ),
  );
  const [repetida, precios] = await Promise.all([
    cotizacionRepetida(db, expediente, usuario),
    preciosSobreElContrato(db, servicio, impresas),
  ]);
  return [...repetida, ...precios, ...hospedajeOAlimentacion(expediente)];
}
