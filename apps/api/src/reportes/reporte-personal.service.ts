import { BadRequestException, Injectable } from '@nestjs/common';
import {
  corteDeOcupacion,
  type DiaAsignado,
  horasPorActividad,
  horasTrabajadasEn,
  NOMBRE_ESTADO_DIA,
  NOMBRE_NIVEL_OCUPACION,
  NOMBRE_ROL,
  nombreAccion,
  nombreEntidad,
  type PeriodoPersonal,
  resumirPersona,
  textoTurnos,
  turnosDe,
} from '@citec/shared';
import ExcelJS from 'exceljs';
import { z } from 'zod';
import { D, inicioDiaLima } from '../documentos/formato.js';
import { Prisma } from '../generated/prisma/client.js';
import { ParametrosService } from '../parametros/parametros.module.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { DIAS_VIGENTES } from '../programacion/resumen.js';
import { fechaDia } from '../tarifario/utiles.js';
import { hoyEnLima } from '../tipo-cambio/tipo-cambio.module.js';
import { agregarHojaTabla, Columna, libroABuffer } from './excel-tabla.js';

const UN_DIA_MS = 86_400_000;
/** Un mes, con holgura. */
const MAXIMO_DIAS = 62;

export const filtroPersonal = z
  .object({
    baseId: z.coerce.number().int().positive('Base no válida').optional(),
    desde: fechaDia,
    hasta: fechaDia,
  })
  .refine((f) => f.desde <= f.hasta, 'La fecha inicial no puede ser posterior a la final')
  .refine(
    (f) => (f.hasta.getTime() - f.desde.getTime()) / UN_DIA_MS < MAXIMO_DIAS,
    `El período no puede pasar de ${MAXIMO_DIAS} días`,
  );
export type FiltroPersonal = z.infer<typeof filtroPersonal>;

const dia = (fecha: Date) => fecha.toISOString().slice(0, 10);
const base = { select: { id: true, codigo: true, nombre: true } } as const;

const seleccionAsignacion = {
  personaId: true,
  esLider: true,
  dia: {
    select: {
      id: true,
      fecha: true,
      horaInicio: true,
      horaFin: true,
      turnos: true,
      estado: true,
      horasEstimadas: true,
      horasEjecutadas: true,
      realizado: true,
      gastos: {
        where: { tipo: 'HORAS_HOMBRE', anuladoEn: null },
        select: { personaId: true, cantidad: true },
      },
      servicio: {
        select: {
          id: true,
          codigoActa: true,
          base: { select: { codigo: true } },
          actividad: { select: { nombre: true } },
          instalacion: { select: { numero: true, razonSocial: true, distrito: true } },
        },
      },
    },
  },
} as const satisfies Prisma.AsignacionPersonalSelect;

type Asignacion = Prisma.AsignacionPersonalGetPayload<{ select: typeof seleccionAsignacion }>;

/** Un día de la persona: lo que necesita el cálculo y lo que se muestra en su detalle. */
function aDia({ personaId, esLider, dia: d }: Asignacion) {
  const propias = d.gastos.filter((g) => g.personaId === personaId);
  const { servicio } = d;
  return {
    diaId: d.id,
    fecha: dia(d.fecha),
    horario: textoTurnos(turnosDe(d as Parameters<typeof turnosDe>[0])) || null,
    estado: d.estado,
    esLider,
    servicioId: servicio.id,
    codigoActa: servicio.codigoActa,
    base: servicio.base.codigo,
    actividad: servicio.actividad.nombre,
    instalacion: servicio.instalacion.numero,
    cliente: servicio.instalacion.razonSocial,
    distrito: servicio.instalacion.distrito,
    realizado: d.realizado,
    horasEstimadas: d.horasEstimadas?.toString() ?? null,
    horasEjecutadas: d.horasEjecutadas?.toString() ?? null,
    horasHombre:
      propias.length > 0 ? propias.reduce((t, g) => t.add(g.cantidad), D(0)).toString() : null,
  } satisfies DiaAsignado & Record<string, unknown>;
}

/**
 * Reporte de personal (REQ-152): qué hizo cada técnico, dónde, cuántas horas-hombre por actividad y
 * a quién le falta trabajo; y qué registró en el sistema cada usuario. Solo lectura.
 */
@Injectable()
export class ReportePersonalService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly parametros: ParametrosService,
  ) {}

  async consultar(filtro: FiltroPersonal) {
    const periodo = await this.periodo(filtro);
    const [personas, usuarios] = await Promise.all([
      this.personas(filtro, periodo),
      this.usuarios(filtro),
    ]);
    const conNivel = (nivel: string) => personas.filter((p) => p.resumen.nivel === nivel).length;
    const suma = (campo: 'horasProgramadas' | 'horasEjecutadas') =>
      personas.reduce((t, p) => t.add(p.resumen[campo]), D(0)).toFixed(2);
    return {
      periodo: {
        desde: periodo.desde,
        hasta: periodo.hasta,
        /** Hasta qué día se mide la ocupación. */
        corte: corteDeOcupacion(periodo),
        jornada: String(periodo.jornada),
        ocupacionMinima: String(periodo.ocupacionMinima),
      },
      totales: {
        personas: personas.length,
        conServicio: personas.filter((p) => p.dias.length > 0).length,
        sinAsignacion: conNivel('SIN_ASIGNACION'),
        pocaAsignacion: conNivel('POCA'),
        horasProgramadas: suma('horasProgramadas'),
        horasEjecutadas: suma('horasEjecutadas'),
      },
      personas,
      actividades: horasPorActividad(personas),
      usuarios,
    };
  }

  async excel(filtro: FiltroPersonal): Promise<Buffer> {
    const { periodo, personas, actividades, usuarios } = await this.consultar(filtro);
    const libro = new ExcelJS.Workbook();
    const fechaDe = (texto: string) => new Date(`${texto}T00:00:00.000Z`);
    const encabezado = (titulo: string) => [
      titulo,
      `Del ${periodo.desde.split('-').reverse().join('/')} al ${periodo.hasta.split('-').reverse().join('/')}`,
    ];

    type Persona = (typeof personas)[number];
    const deResumen: Columna<Persona>[] = [
      { titulo: 'Persona', tipo: 'texto', valor: (p) => p.nombre },
      { titulo: 'Cargo', tipo: 'texto', valor: (p) => p.cargo },
      { titulo: 'Base', tipo: 'texto', valor: (p) => p.base.nombre },
      { titulo: 'Servicios asignados', tipo: 'entero', valor: (p) => p.resumen.servicios },
      {
        titulo: 'Servicios ejecutados',
        tipo: 'entero',
        valor: (p) => p.resumen.serviciosEjecutados,
      },
      { titulo: 'Días asignados', tipo: 'entero', valor: (p) => p.resumen.diasAsignados },
      { titulo: 'Días ejecutados', tipo: 'entero', valor: (p) => p.resumen.diasEjecutados },
      { titulo: 'Instalaciones', tipo: 'entero', valor: (p) => p.resumen.instalaciones },
      { titulo: 'Horas programadas', tipo: 'dinero', valor: (p) => D(p.resumen.horasProgramadas) },
      { titulo: 'Horas ejecutadas', tipo: 'dinero', valor: (p) => D(p.resumen.horasEjecutadas) },
      {
        titulo: 'Ocupación (%)',
        tipo: 'porcentaje',
        valor: (p) => (p.resumen.ocupacion === null ? null : D(p.resumen.ocupacion)),
      },
      {
        titulo: 'Asignación',
        tipo: 'texto',
        valor: (p) => (p.resumen.nivel ? NOMBRE_NIVEL_OCUPACION[p.resumen.nivel] : null),
      },
    ];
    agregarHojaTabla(libro, 'Personal', deResumen, personas, encabezado('Reporte de personal'));

    const dias = personas.flatMap((persona) => persona.dias.map((d) => ({ persona, d })));
    const deDias: Columna<(typeof dias)[number]>[] = [
      { titulo: 'Persona', tipo: 'texto', valor: (f) => f.persona.nombre },
      { titulo: 'Fecha', tipo: 'fecha', valor: (f) => fechaDe(f.d.fecha) },
      { titulo: 'Horario', tipo: 'texto', valor: (f) => f.d.horario },
      { titulo: 'Estado', tipo: 'texto', valor: (f) => NOMBRE_ESTADO_DIA[f.d.estado] },
      { titulo: 'Líder', tipo: 'texto', valor: (f) => f.d.esLider },
      { titulo: 'Acta', tipo: 'texto', valor: (f) => f.d.codigoActa },
      { titulo: 'N.° de instalación', tipo: 'texto', valor: (f) => f.d.instalacion },
      { titulo: 'Cliente', tipo: 'texto', valor: (f) => f.d.cliente },
      { titulo: 'Distrito', tipo: 'texto', valor: (f) => f.d.distrito },
      { titulo: 'Base del servicio', tipo: 'texto', valor: (f) => f.d.base },
      { titulo: 'Actividad', tipo: 'texto', valor: (f) => f.d.actividad },
      {
        titulo: 'Horas programadas',
        tipo: 'dinero',
        valor: (f) => (f.d.horasEstimadas === null ? null : D(f.d.horasEstimadas)),
      },
      { titulo: 'Horas ejecutadas', tipo: 'dinero', valor: (f) => D(f.d.horas) },
      { titulo: 'Qué se hizo', tipo: 'texto', valor: (f) => f.d.realizado },
    ];
    agregarHojaTabla(libro, 'Detalle por día', deDias, dias, encabezado('Detalle por día'));

    const deActividades: Columna<(typeof actividades)[number]>[] = [
      { titulo: 'Actividad', tipo: 'texto', valor: (a) => a.actividad },
      { titulo: 'Servicios', tipo: 'entero', valor: (a) => a.servicios },
      { titulo: 'Personas', tipo: 'entero', valor: (a) => a.personas },
      { titulo: 'Horas-hombre programadas', tipo: 'dinero', valor: (a) => D(a.horasProgramadas) },
      { titulo: 'Horas-hombre ejecutadas', tipo: 'dinero', valor: (a) => D(a.horasEjecutadas) },
    ];
    agregarHojaTabla(
      libro,
      'Horas por actividad',
      deActividades,
      actividades,
      encabezado('Horas-hombre por actividad'),
    );

    // Una fila por cosa registrada; quien no registró nada también sale.
    const acciones = usuarios.flatMap((usuario) => {
      const suyas: ((typeof usuario.acciones)[number] | null)[] = usuario.acciones;
      return (suyas.length > 0 ? suyas : [null]).map((accion) => ({ usuario, accion }));
    });
    const deUsuarios: Columna<(typeof acciones)[number]>[] = [
      { titulo: 'Usuario', tipo: 'texto', valor: (f) => f.usuario.nombre },
      { titulo: 'Rol', tipo: 'texto', valor: (f) => NOMBRE_ROL[f.usuario.rol] },
      { titulo: 'Días con registros', tipo: 'entero', valor: (f) => f.usuario.diasConRegistros },
      { titulo: 'Qué registró', tipo: 'texto', valor: (f) => f.accion?.nombre ?? 'Sin registros' },
      { titulo: 'Veces', tipo: 'entero', valor: (f) => f.accion?.veces ?? 0 },
    ];
    agregarHojaTabla(
      libro,
      'Usuarios del sistema',
      deUsuarios,
      acciones,
      encabezado('Usuarios del sistema'),
    );
    return libroABuffer(libro);
  }

  private async periodo(filtro: FiltroPersonal): Promise<PeriodoPersonal> {
    const [jornada, diasLaborables, ocupacionMinima] = await Promise.all([
      this.parametros.numero('HORAS_JORNADA'),
      this.parametros.numero('DIAS_LABORABLES_SEMANA'),
      this.parametros.numero('OCUPACION_MINIMA'),
    ]);
    if (jornada.lte(0)) {
      throw new BadRequestException('La jornada normal (Parámetros) debe ser mayor que 0');
    }
    return {
      desde: dia(filtro.desde),
      hasta: dia(filtro.hasta),
      hoy: hoyEnLima(),
      jornada: jornada.toString(),
      diasLaborables: diasLaborables.toNumber(),
      ocupacionMinima: ocupacionMinima.toString(),
    };
  }

  /** El personal activo y el que ya no lo está pero trabajó en el período. */
  private async personas(filtro: FiltroPersonal, periodo: PeriodoPersonal) {
    const asignado: Prisma.AsignacionPersonalWhereInput = {
      anuladoEn: null,
      fecha: { gte: filtro.desde, lte: filtro.hasta },
      dia: {
        estado: { in: DIAS_VIGENTES },
        servicio: { anuladoEn: null, estado: { not: 'CANCELADO' } },
      },
    };
    const personas = await this.prisma.persona.findMany({
      where: {
        baseId: filtro.baseId,
        OR: [{ activo: true }, { asignaciones: { some: asignado } }],
      },
      orderBy: [{ apellidos: 'asc' }, { nombres: 'asc' }],
      select: {
        id: true,
        nombres: true,
        apellidos: true,
        activo: true,
        cargo: { select: { nombre: true } },
        base,
        asignaciones: {
          where: asignado,
          orderBy: [{ fecha: 'asc' }, { dia: { horaInicio: 'asc' } }, { id: 'asc' }],
          select: seleccionAsignacion,
        },
      },
    });
    return personas.map(({ nombres, apellidos, cargo, asignaciones, ...persona }) => {
      const dias = asignaciones.map(aDia);
      return {
        ...persona,
        nombre: `${apellidos}, ${nombres}`,
        cargo: cargo?.nombre ?? null,
        resumen: resumirPersona(dias, periodo),
        dias: dias.map((d) => ({ ...d, horas: horasTrabajadasEn(d).toFixed(2) })),
      };
    });
  }

  /** Lo que registró cada usuario en el sistema, según la bitácora. */
  private async usuarios(filtro: FiltroPersonal) {
    const desde = inicioDiaLima(filtro.desde);
    const hasta = new Date(inicioDiaLima(filtro.hasta).getTime() + UN_DIA_MS);
    const usuarios = await this.prisma.usuario.findMany({
      where: {
        // Con una base elegida: los de esa base. Los que ven todas no tienen bases asignadas.
        ...(filtro.baseId
          ? {
              OR: [
                { bases: { some: { baseId: filtro.baseId } } },
                { persona: { baseId: filtro.baseId } },
              ],
            }
          : {}),
        AND: [
          { OR: [{ activo: true }, { bitacora: { some: { fecha: { gte: desde, lt: hasta } } } }] },
        ],
      },
      orderBy: { nombre: 'asc' },
      select: { id: true, nombre: true, rol: true },
    });
    const ids = usuarios.map((u) => u.id);
    const enPeriodo = { usuarioId: { in: ids }, fecha: { gte: desde, lt: hasta } };
    const [acciones, dias] = await Promise.all([
      this.prisma.bitacora.groupBy({
        by: ['usuarioId', 'entidad', 'accion'],
        where: enPeriodo,
        _count: { _all: true },
        _max: { fecha: true },
      }),
      // Días de Lima (UTC−5 todo el año) en que registró algo.
      this.prisma.$queryRaw<{ usuarioId: number; dias: number }[]>`
        SELECT "usuarioId", count(DISTINCT ("fecha" - interval '5 hours')::date)::int AS "dias"
        FROM "bitacora"
        WHERE "fecha" >= ${desde} AND "fecha" < ${hasta} AND "usuarioId" IS NOT NULL
        GROUP BY "usuarioId"`,
    ]);
    const diasDe = new Map(dias.map((d) => [d.usuarioId, d.dias]));
    return usuarios
      .map((usuario) => {
        const suyas = acciones.filter((a) => a.usuarioId === usuario.id);
        return {
          ...usuario,
          diasConRegistros: diasDe.get(usuario.id) ?? 0,
          total: suyas.reduce((t, a) => t + a._count._all, 0),
          ultimo: suyas.reduce<Date | null>(
            (u, a) => (a._max.fecha && (!u || a._max.fecha > u) ? a._max.fecha : u),
            null,
          ),
          acciones: suyas
            .map((a) => ({
              nombre: `${nombreEntidad(a.entidad)}: ${nombreAccion(a.accion).toLocaleLowerCase('es-PE')}`,
              veces: a._count._all,
            }))
            .sort((a, b) => b.veces - a.veces || a.nombre.localeCompare(b.nombre, 'es')),
        };
      })
      .sort((a, b) => b.total - a.total || a.nombre.localeCompare(b.nombre, 'es'));
  }
}
