import { BadRequestException, ConflictException } from '@nestjs/common';
import {
  avisoOtraBase,
  choquesDeHorario,
  diaCorto,
  type DiaConHorario,
  ETIQUETA_OCUPADO,
  type IntegranteDia,
  leerTurnos,
  textoHorario,
} from '@citec/shared';
import { Prisma } from '../generated/prisma/client.js';
import { Rol } from '../generated/prisma/enums.js';
import { evaluarHabilitacion, hoyEnPeru } from '../personal/habilitacion.js';
import { Tx } from '../prisma/prisma.service.js';
import { aDia } from '../tarifario/utiles.js';
import { DIAS_VIGENTES } from './resumen.js';

/**
 * Personal de cada día de trabajo (REQ-059). Una persona está ocupada si ya tiene una asignación
 * vigente en otro servicio vivo en la misma fecha y con horas que se cruzan (sin horas, el día
 * completo). Estas reglas se aplican en el servidor dentro de la transacción, con un bloqueo por
 * persona para que dos programaciones simultáneas no la asignen dos veces.
 */

/** Espacio de los bloqueos `pg_advisory_xact_lock(espacio, personaId)` del personal. */
const ESPACIO_BLOQUEO = 59;

/** Día del servicio al que se asigna personal. */
export interface DiaDestino extends DiaConHorario {
  id: number;
}

/** Asignación vigente que ocupa a una persona (para el aviso y la disponibilidad). */
export interface Ocupacion extends DiaConHorario {
  personaId: number;
  diaId: number;
  servicioId: number;
  codigoActa: string;
}

/** Asignaciones vigentes: no anuladas, de días vigentes y de servicios no anulados ni cancelados. */
const asignacionVigente = {
  anuladoEn: null,
  dia: {
    estado: { in: DIAS_VIGENTES },
    servicio: { anuladoEn: null, estado: { not: 'CANCELADO' } },
  },
} as const satisfies Prisma.AsignacionPersonalWhereInput;

/** Personal de un día para la ficha, la agenda y los formatos. */
export const seleccionPersonalDia = {
  where: { anuladoEn: null },
  select: {
    id: true,
    esLider: true,
    baseOrigenId: true,
    persona: {
      select: {
        id: true,
        nombres: true,
        apellidos: true,
        cargo: { select: { nombre: true } },
        base: { select: { id: true, codigo: true, nombre: true } },
      },
    },
  },
  orderBy: [{ esLider: 'desc' }, { persona: { apellidos: 'asc' } }, { id: 'asc' }],
} as const satisfies Prisma.ServicioDia$personalArgs;

export type PersonalDiaFila = Prisma.AsignacionPersonalGetPayload<{
  select: (typeof seleccionPersonalDia)['select'];
}>;

/** Forma pública del personal de un día. */
export function presentarPersonal(filas: PersonalDiaFila[]) {
  return filas.map((f) => ({
    asignacionId: f.id,
    personaId: f.persona.id,
    nombre: `${f.persona.nombres} ${f.persona.apellidos}`,
    cargo: f.persona.cargo?.nombre ?? null,
    esLider: f.esLider,
    base: f.persona.base,
  }));
}

const nombrePersona = (p: { nombres: string; apellidos: string }) => `${p.nombres} ${p.apellidos}`;

/** Bloquea a las personas (en orden, para no tener abrazos mortales) hasta el fin de la transacción. */
export async function bloquearPersonas(tx: Tx, personaIds: Iterable<number>) {
  for (const id of [...new Set(personaIds)].sort((a, b) => a - b)) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${ESPACIO_BLOQUEO}::int, ${id}::int)`;
  }
}

/**
 * Asignaciones vigentes de las personas en esas fechas, fuera del servicio indicado (un servicio
 * tiene un solo día vigente por fecha).
 */
export async function ocupacionesDe(
  tx: Tx,
  datos: { personaIds?: number[]; fechas: string[]; excluirServicioId: number },
): Promise<Ocupacion[]> {
  if (datos.fechas.length === 0) return [];
  const filas = await tx.asignacionPersonal.findMany({
    where: {
      ...asignacionVigente,
      ...(datos.personaIds && { personaId: { in: datos.personaIds } }),
      fecha: { in: datos.fechas.map((f) => new Date(`${f}T00:00:00.000Z`)) },
      dia: {
        ...asignacionVigente.dia,
        servicioId: { not: datos.excluirServicioId },
      },
    },
    select: {
      personaId: true,
      fecha: true,
      dia: {
        select: {
          id: true,
          horaInicio: true,
          horaFin: true,
          turnos: true,
          servicio: { select: { id: true, codigoActa: true } },
        },
      },
    },
    orderBy: [{ fecha: 'asc' }, { dia: { horaInicio: 'asc' } }],
  });
  return filas.map((f) => ({
    personaId: f.personaId,
    fecha: aDia(f.fecha),
    horaInicio: f.dia.horaInicio,
    horaFin: f.dia.horaFin,
    turnos: leerTurnos(f.dia.turnos),
    diaId: f.dia.id,
    servicioId: f.dia.servicio.id,
    codigoActa: f.dia.servicio.codigoActa,
  }));
}

/** Usuarios SUPERVISOR activos de cada base (para coordinar el traslado de su personal). */
export async function supervisoresPorBase(
  tx: Tx,
  baseIds: number[],
): Promise<Map<number, { id: number; nombre: string; correo: string | null }[]>> {
  const filas = await tx.usuarioBase.findMany({
    where: { baseId: { in: baseIds }, usuario: { rol: Rol.SUPERVISOR, activo: true } },
    select: { baseId: true, usuario: { select: { id: true, nombre: true, correo: true } } },
    orderBy: { usuario: { nombre: 'asc' } },
  });
  const porBase = new Map<number, { id: number; nombre: string; correo: string | null }[]>();
  for (const f of filas) {
    porBase.set(f.baseId, [...(porBase.get(f.baseId) ?? []), f.usuario]);
  }
  return porBase;
}

/** Fecha con que se evalúa la habilitación de un día: el propio día, o hoy si ya pasó. */
const fechaHabilitacion = (fecha: string, hoy: string) => (fecha > hoy ? fecha : hoy);

const seleccionPersona = {
  id: true,
  nombres: true,
  apellidos: true,
  activo: true,
  baseId: true,
  sctrVence: true,
  examenMedicoVence: true,
  induccionVence: true,
  base: { select: { nombre: true } },
} as const satisfies Prisma.PersonaSelect;

/**
 * Asigna el personal a los días (REQ-059). Bloquea a las personas y, ya dentro del bloqueo,
 * comprueba que estén activas, habilitadas y libres cada día.
 *
 * - `estricto` (personal elegido por el usuario): una persona ocupada responde 409; una
 *   inactiva o no habilitada, 400.
 * - no estricto (personal que se copia de la plantilla o del día anterior): quien no puede ir se
 *   omite con una advertencia.
 *
 * Devuelve las advertencias (personal de otra base, personas omitidas).
 */
export async function asignarPersonal(
  tx: Tx,
  datos: {
    servicioId: number;
    baseServicioId: number;
    dias: DiaDestino[];
    porDia: Map<number, IntegranteDia[]>;
    estricto: boolean;
    autorId: number;
  },
): Promise<string[]> {
  const personaIds = [...new Set([...datos.porDia.values()].flat().map((i) => i.personaId))];
  if (personaIds.length === 0) return [];
  await bloquearPersonas(tx, personaIds);

  const personas = new Map(
    (
      await tx.persona.findMany({ where: { id: { in: personaIds } }, select: seleccionPersona })
    ).map((p) => [p.id, p]),
  );
  const ocupaciones = await ocupacionesDe(tx, {
    personaIds,
    fechas: datos.dias.map((d) => d.fecha),
    excluirServicioId: datos.servicioId,
  });
  const hoy = hoyEnPeru();
  const advertencias: string[] = [];
  const errores400: string[] = [];
  const errores409: string[] = [];
  const filas: Prisma.AsignacionPersonalCreateManyInput[] = [];
  const conOmitidos = new Set<number>();

  for (const dia of datos.dias) {
    for (const integrante of datos.porDia.get(dia.id) ?? []) {
      const persona = personas.get(integrante.personaId);
      if (!persona) {
        errores400.push('Una de las personas indicadas no existe');
        continue;
      }
      const nombre = nombrePersona(persona);
      let problema: { tipo: 400 | 409; texto: string } | null = null;
      if (!persona.activo) {
        problema = { tipo: 400, texto: `${nombre}: inactivo` };
      } else {
        const { habilitado, motivosNoHabilitado } = evaluarHabilitacion(
          persona,
          fechaHabilitacion(dia.fecha, hoy),
        );
        const choque = choquesDeHorario(
          [dia],
          ocupaciones.filter((o) => o.personaId === persona.id),
        )[0];
        if (!habilitado) {
          problema = {
            tipo: 400,
            texto: `${nombre}: no habilitado el ${diaCorto(dia.fecha)} (${motivosNoHabilitado.join(', ')})`,
          };
        } else if (choque) {
          problema = {
            tipo: 409,
            texto: `${nombre}: ${ETIQUETA_OCUPADO.toLowerCase()} el ${diaCorto(dia.fecha)} (acta ${choque.con.codigoActa}, ${textoHorario(choque.con)})`,
          };
        }
      }
      if (problema) {
        if (datos.estricto) (problema.tipo === 409 ? errores409 : errores400).push(problema.texto);
        else {
          advertencias.push(`No se asignó a ${problema.texto}`);
          conOmitidos.add(dia.id);
        }
        continue;
      }
      filas.push({
        servicioDiaId: dia.id,
        personaId: persona.id,
        fecha: new Date(`${dia.fecha}T00:00:00.000Z`),
        esLider: integrante.esLider,
        baseOrigenId: persona.baseId,
        creadoPorId: datos.autorId,
      });
    }
  }
  if (errores400.length > 0) {
    throw new BadRequestException({
      statusCode: 400,
      message: [...new Set(errores400)].join('. '),
      errores: [...new Set(errores400)].map((mensaje) => ({ campo: 'personal', mensaje })),
    });
  }
  if (errores409.length > 0) {
    throw new ConflictException({
      statusCode: 409,
      message: [...new Set(errores409)].join('. '),
      errores: [...new Set(errores409)].map((mensaje) => ({ campo: 'personal', mensaje })),
    });
  }
  if (filas.length > 0) await tx.asignacionPersonal.createMany({ data: filas });

  // Si al copiar se omitió a alguien, se avisa si el día quedó sin personal o sin líder.
  for (const dia of datos.dias.filter((d) => conOmitidos.has(d.id))) {
    const delDia = filas.filter((f) => f.servicioDiaId === dia.id);
    const teniaLider = (datos.porDia.get(dia.id) ?? []).some((i) => i.esLider);
    if (delDia.length === 0) {
      advertencias.push(
        `El ${diaCorto(dia.fecha)} quedó sin personal: elígelo en «Días de trabajo»`,
      );
    } else if (teniaLider && !delDia.some((f) => f.esLider)) {
      advertencias.push(`El ${diaCorto(dia.fecha)} quedó sin líder: elígelo en «Días de trabajo»`);
    }
  }
  advertencias.push(...(await avisosOtraBase(tx, filas, personas, datos.baseServicioId)));
  return [...new Set(advertencias)];
}

/** Un aviso por persona de otra base: coordinar su traslado con el supervisor de esa base. */
async function avisosOtraBase(
  tx: Tx,
  filas: Prisma.AsignacionPersonalCreateManyInput[],
  personas: Map<number, Prisma.PersonaGetPayload<{ select: typeof seleccionPersona }>>,
  baseServicioId: number,
): Promise<string[]> {
  const deOtraBase = [...new Set(filas.map((f) => f.personaId))]
    .map((id) => personas.get(id)!)
    .filter((p) => p.baseId !== baseServicioId);
  if (deOtraBase.length === 0) return [];
  const supervisores = await supervisoresPorBase(tx, [...new Set(deOtraBase.map((p) => p.baseId))]);
  return deOtraBase.map((p) =>
    avisoOtraBase({
      persona: nombrePersona(p),
      base: p.base.nombre,
      supervisores: (supervisores.get(p.baseId) ?? []).map((s) => s.nombre),
    }),
  );
}

/** Anula el personal vigente de los días indicados (nada se borra). */
export async function anularPersonalDeDias(tx: Tx, diaIds: number[], motivo: string) {
  if (diaIds.length === 0) return;
  await tx.asignacionPersonal.updateMany({
    where: { servicioDiaId: { in: diaIds }, anuladoEn: null },
    data: { anuladoEn: new Date(), motivoAnulacion: motivo },
  });
}

/** Personal vigente de un día, como lista para copiar a otro día. */
export async function integrantesDeDia(tx: Tx, diaId: number): Promise<IntegranteDia[]> {
  const filas = await tx.asignacionPersonal.findMany({
    where: { servicioDiaId: diaId, anuladoEn: null },
    select: { personaId: true, esLider: true },
    orderBy: [{ esLider: 'desc' }, { id: 'asc' }],
  });
  return filas;
}

/** Plantilla de la cuadrilla: el líder y los integrantes (sin repetir al líder). */
export async function integrantesDePlantilla(
  tx: Tx,
  cuadrillaId: number,
): Promise<IntegranteDia[]> {
  const cuadrilla = await tx.cuadrilla.findUnique({
    where: { id: cuadrillaId },
    select: { liderId: true, integrantes: { select: { personaId: true } } },
  });
  if (!cuadrilla) return [];
  const lider = cuadrilla.liderId;
  return [
    ...(lider !== null ? [{ personaId: lider, esLider: true }] : []),
    ...cuadrilla.integrantes
      .filter((i) => i.personaId !== lider)
      .map((i) => ({ personaId: i.personaId, esLider: false })),
  ];
}
