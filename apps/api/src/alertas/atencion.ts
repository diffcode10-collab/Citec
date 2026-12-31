import {
  diaEnLima,
  faltanEvidencias,
  type ModoCasillero,
  type MotivoSinFoto,
  plazoCierre,
  sinInicio,
  type TipoAtencion,
} from '@citec/shared';
import { ajustesCierre, EJECUTADOS, SIN_ACTA_DEFINITIVA } from '../acta-liquidacion/cierre.js';
import { Prisma } from '../generated/prisma/client.js';
import { ParametrosService } from '../parametros/parametros.module.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { aFecha } from '../tipo-cambio/tipo-cambio.module.js';

const seleccionServicio = {
  id: true,
  codigoActa: true,
  baseId: true,
  culminadoEn: true,
  instalacion: { select: { numero: true, razonSocial: true } },
  base: { select: { id: true, codigo: true, nombre: true } },
  actividad: { select: { nombre: true } },
} as const satisfies Prisma.ServicioSelect;
type ServicioAtencion = Prisma.ServicioGetPayload<{ select: typeof seleccionServicio }>;

/** Días programados que ya debieron empezar y siguen sin inicio, del más antiguo al más nuevo. */
export async function leerSinInicio(
  prisma: PrismaService,
  parametros: ParametrosService,
  where: Prisma.ServicioWhereInput,
  ahora: Date,
) {
  const tolerancia = (await parametros.numero('MINUTOS_TOLERANCIA_INICIO')).toNumber();
  const dias = await prisma.servicioDia.findMany({
    where: {
      estado: 'PROGRAMADO',
      anuladoEn: null,
      inicioReal: null,
      fecha: { lte: aFecha(diaEnLima(ahora)) },
      servicio: {
        AND: [
          where,
          {
            anuladoEn: null,
            culminadoEn: null,
            estado: { in: ['PROGRAMADO', 'REPROGRAMADO'] },
          },
        ],
      },
    },
    orderBy: [{ fecha: 'asc' }, { horaInicio: 'asc' }, { id: 'asc' }],
    select: { id: true, fecha: true, horaInicio: true, servicio: { select: seleccionServicio } },
  });
  return dias
    .map((dia) => ({ ...dia, fecha: dia.fecha.toISOString().slice(0, 10) }))
    .filter((dia) => sinInicio(dia, ahora, tolerancia));
}

/** Servicios ejecutados sin las fotos obligatorias. Lo ya enviado a Solgas no se reclama. */
export async function leerSinEvidencias(prisma: PrismaService, where: Prisma.ServicioWhereInput) {
  const servicios = await prisma.servicio.findMany({
    where: {
      AND: [
        EJECUTADOS,
        { OR: [{ controlSolgas: null }, { controlSolgas: { fechaEnvio: null } }] },
        where,
      ],
    },
    orderBy: [{ culminadoEn: { sort: 'asc', nulls: 'last' } }, { id: 'asc' }],
    select: {
      ...seleccionServicio,
      expedienteActa: {
        select: {
          grupos: {
            where: { retiradoEn: null },
            select: {
              modo: true,
              fotosMinimas: true,
              obligatorio: true,
              verificado: true,
              sinFoto: true,
              _count: { select: { fotos: { where: { retiradoEn: null } } } },
            },
          },
        },
      },
    },
  });
  return servicios.flatMap(({ expedienteActa, ...servicio }) => {
    const falta = faltanEvidencias(
      (expedienteActa?.grupos ?? []).map(({ _count, modo, sinFoto, ...grupo }) => ({
        ...grupo,
        modo: modo as ModoCasillero,
        sinFoto: sinFoto as MotivoSinFoto | null,
        fotos: _count.fotos,
      })),
    );
    return falta ? [{ ...servicio, falta }] : [];
  });
}

export interface AlertaAtencion {
  tipo: TipoAtencion;
  /** Día que la origina: el programado o el de la culminación. */
  desde: string | null;
  hora: string | null;
  detalle: string;
  servicio: Omit<ServicioAtencion, 'baseId' | 'culminadoEn'>;
}

const plural = (n: number) => `${n} ${n === 1 ? 'día' : 'días'}`;

function textoCierre(dias: number | null): string {
  if (dias === null) return 'Sin PDF definitivo del expediente';
  if (dias < 0) return `Plazo del acta vencido hace ${plural(-dias)}`;
  return dias === 0 ? 'El plazo del acta vence hoy' : `El plazo del acta vence en ${plural(dias)}`;
}

/** Las tres alertas de los servicios indicados, en el orden en que conviene atenderlas. */
export async function leerAtencion(
  prisma: PrismaService,
  parametros: ParametrosService,
  where: Prisma.ServicioWhereInput,
  ahora: Date,
): Promise<AlertaAtencion[]> {
  const [porIniciar, sinEvidencias, sinActa, cierre] = await Promise.all([
    leerSinInicio(prisma, parametros, where, ahora),
    leerSinEvidencias(prisma, where),
    prisma.servicio.findMany({
      where: { AND: [EJECUTADOS, SIN_ACTA_DEFINITIVA, where] },
      orderBy: [{ culminadoEn: { sort: 'asc', nulls: 'last' } }, { id: 'asc' }],
      select: seleccionServicio,
    }),
    ajustesCierre(parametros),
  ]);
  const hoy = diaEnLima(ahora);
  const publico = ({ id, codigoActa, instalacion, base, actividad }: ServicioAtencion) => ({
    id,
    codigoActa,
    instalacion,
    base,
    actividad,
  });
  const culminado = (s: ServicioAtencion) => (s.culminadoEn ? diaEnLima(s.culminadoEn) : null);
  // Un servicio con varios días atrasados avisa una vez, por el primero.
  const primeros = new Map<number, (typeof porIniciar)[number]>();
  for (const dia of porIniciar) {
    if (!primeros.has(dia.servicio.id)) primeros.set(dia.servicio.id, dia);
  }
  return [
    ...[...primeros.values()].map((dia) => ({
      tipo: 'SIN_INICIO' as const,
      desde: dia.fecha,
      hora: dia.horaInicio,
      detalle: 'No se registró el inicio',
      servicio: publico(dia.servicio),
    })),
    ...sinEvidencias.map((s) => ({
      tipo: 'SIN_EVIDENCIAS' as const,
      desde: culminado(s),
      hora: null,
      detalle: s.falta,
      servicio: publico(s),
    })),
    ...sinActa.map((s) => ({
      tipo: 'ACTA_PENDIENTE' as const,
      desde: culminado(s),
      hora: null,
      detalle: textoCierre(
        plazoCierre({ culminadoEn: s.culminadoEn, completo: false }, { ...cierre, hoy })?.dias ??
          null,
      ),
      servicio: publico(s),
    })),
  ];
}
