import { esFecha, MAX_DIAS_SERVICIO, MAX_TURNOS_DIA, PRIORIDADES } from '@citec/shared';
import { z } from 'zod';

const id = z.number().int().positive();
const idConsulta = z.coerce.number().int().positive().optional();

/** Día calendario `AAAA-MM-DD` (se mantiene como texto para las reglas de `@citec/shared`). */
const fechaTexto = z
  .string('Indica la fecha')
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'La fecha debe tener el formato AAAA-MM-DD')
  .refine(esFecha, 'La fecha no existe');

/** Día calendario `AAAA-MM-DD` → `Date` (medianoche UTC). */
const fecha = fechaTexto.transform((v) => new Date(`${v}T00:00:00.000Z`));

/** Hora del día en formato de 24 h `HH:mm`. */
const hora = z
  .string('Indica la hora')
  .trim()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'La hora debe tener el formato HH:mm');

/** Fecha y hora de Lima `AAAA-MM-DDTHH:mm` (como la da un `datetime-local`). */
const fechaHoraLima = z
  .string('Indica la fecha y hora')
  .trim()
  .regex(
    /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/,
    'La fecha y hora debe tener el formato AAAA-MM-DDTHH:mm',
  )
  .refine((v) => esFecha(v.slice(0, 10)), 'La fecha no existe');

const motivoTexto = z
  .string('Indica el motivo')
  .trim()
  .min(3, 'Indica el motivo (al menos 3 caracteres)')
  .max(300, 'Máximo 300 caracteres');

const textoOpcional = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Máximo ${max} caracteres`)
    .transform((v) => (v === '' ? null : v))
    .nullish();

/** Turnos de un día (REQ-080). Que no se crucen lo valida `erroresDeTurnos` de `@citec/shared`. */
const turnos = z
  .array(z.object({ horaInicio: hora, horaFin: hora }), 'Indica los turnos')
  .min(1, 'Indica al menos un turno')
  .max(MAX_TURNOS_DIA, `Un día admite hasta ${MAX_TURNOS_DIA} turnos`);

/** Persona elegida para un día (REQ-059). */
const integrante = z.object({
  personaId: id,
  esLider: z.boolean().default(false),
});

/** Personal de un día: al menos una persona y un líder (lo valida `erroresDelDia`). */
const personalDia = z
  .array(integrante, 'Elige el personal')
  .min(1, 'Elige el personal')
  .max(100, 'Máximo 100 personas');

/**
 * Día del plan. `horaInicio` y `horaFin` son el inicio y el fin del día; con `turnos` (REQ-080)
 * mandan los turnos. `cuadrillaId` es la cuadrilla de ese día: sin ella, la del servicio.
 */
export const diaPlan = z.object({
  fecha: fechaTexto,
  horaInicio: hora,
  horaFin: hora,
  turnos: turnos.optional(),
  /**
   * REQ-087: `null` es una cuadrilla armada (el personal elegido es la cuadrilla del día); sin
   * indicarla, la del servicio.
   */
  cuadrillaId: id.nullish(),
  /** REQ-087: personal propio de ese día. Sin él, el `personal` general de la programación. */
  personal: personalDia.optional(),
});

/**
 * Personal al programar (REQ-059). Sin `fechas`, la persona va todos los días del plan. Si no se
 * indica el personal, se toma la plantilla de la cuadrilla (líder e integrantes disponibles).
 */
const personalProgramar = z
  .array(integrante.extend({ fechas: z.array(fechaTexto).max(MAX_DIAS_SERVICIO).optional() }))
  .min(1, 'Elige el personal')
  .max(100, 'Máximo 100 personas');

/**
 * Programación por días (REQ-057): cuadrilla, inicio y fin tentativos, cantidad de días y los
 * días elegidos (no tienen que ser seguidos) con su horario. Las reglas del plan (rango, fechas
 * distintas, cantidad) están en `validarPlan` de `@citec/shared`.
 */
export const programar = z.object({
  /** REQ-087: opcional. Sin cuadrilla del maestro, el personal elegido arma la cuadrilla. */
  cuadrillaId: id.nullish(),
  /** REQ-087: vehículo en que se traslada la cuadrilla (se aplica a todos los días). */
  vehiculoId: id.nullish(),
  inicioTentativo: fechaHoraLima,
  finTentativo: fechaHoraLima,
  diasRequeridos: z
    .number('Indica la cantidad de días')
    .int('La cantidad de días debe ser un número entero')
    .min(1, 'La cantidad de días debe ser al menos 1')
    .max(MAX_DIAS_SERVICIO, `La cantidad de días no puede pasar de ${MAX_DIAS_SERVICIO}`),
  dias: z
    .array(diaPlan, 'Elige los días a trabajar')
    .min(1, 'Elige los días a trabajar')
    .max(MAX_DIAS_SERVICIO, `No se pueden programar más de ${MAX_DIAS_SERVICIO} días`),
  /** REQ-055: solo Baja, Media o Alta. */
  prioridad: z.enum(PRIORIDADES, 'La prioridad debe ser Baja, Media o Alta').nullish(),
  /** Si no se indica y algún día cae fuera del horario contractual, se marca automáticamente. */
  coordinadoConCliente: z.boolean().optional(),
  personal: personalProgramar.optional(),
});
export type Programar = z.infer<typeof programar>;

export const desprogramar = z.object({
  motivo: z.string().trim().max(300).nullish(),
});
export type Desprogramar = z.infer<typeof desprogramar>;

/**
 * Agrega un día al plan de un servicio ya programado. Sin `personal`, se copia el del último día
 * del plan (quien esté ocupado esa fecha se omite con advertencia).
 */
export const agregarDia = diaPlan.extend({ motivo: motivoTexto, personal: personalDia.optional() });
export type AgregarDia = z.infer<typeof agregarDia>;

/**
 * Acción tomada o compromiso que se registra al reprogramar (REQ-064). Es obligatoria y queda en
 * el historial del servicio y en el plan de acción.
 */
export const accionTomada = z
  .string('Indica la acción tomada o el compromiso')
  .trim()
  .min(3, 'Indica la acción tomada o el compromiso (al menos 3 caracteres)')
  .max(500, 'La acción tomada admite hasta 500 caracteres');

/**
 * Reprograma un día pendiente: cuenta como reprogramación del servicio (motivo del catálogo y
 * acción tomada). Sin horas, conserva las del día.
 */
export const reprogramarDia = z.object({
  fecha: fechaTexto,
  horaInicio: hora.optional(),
  horaFin: hora.optional(),
  /** REQ-080: turnos y cuadrilla del día nuevo. Sin indicarlos, los del día que se reprograma. */
  turnos: turnos.optional(),
  /** `null` (REQ-087): el día nuevo va con una cuadrilla armada. */
  cuadrillaId: id.nullish(),
  motivoId: id,
  accionTomada,
  comentario: textoOpcional(500),
  /** Sin personal, se copia el del día que se reprograma (REQ-059). */
  personal: personalDia.optional(),
});
export type ReprogramarDia = z.infer<typeof reprogramarDia>;

/** Día pendiente con su nueva fecha al reprogramar el servicio (REQ-161). Sin horas, las suyas. */
export const diaReprogramado = z.object({
  diaId: id,
  fecha: fechaTexto,
  horaInicio: hora.optional(),
  horaFin: hora.optional(),
  turnos: turnos.optional(),
});
export type DiaReprogramado = z.infer<typeof diaReprogramado>;

export const anularDia = z.object({ motivo: motivoTexto });
export type AnularDia = z.infer<typeof anularDia>;

/** Cambia el personal de un día que aún no termina (REQ-059). */
export const editarPersonalDia = z.object({
  personal: personalDia,
  motivo: textoOpcional(300),
});
export type EditarPersonalDia = z.infer<typeof editarPersonalDia>;

/**
 * `AAAA-MM-DD` o `AAAA-MM-DDTHH:mm-HH:mm` (día con su horario). Con varios turnos (REQ-080), uno
 * tras otro separados por `+`: `AAAA-MM-DDT08:00-12:00+14:00-18:00`.
 */
const DIA_CONSULTA =
  /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}:\d{2}-\d{2}:\d{2}(?:\+\d{2}:\d{2}-\d{2}:\d{2})*))?$/;

/**
 * Disponibilidad del personal (REQ-059): `dias` separados por coma, cada uno `AAAA-MM-DD` (día
 * completo) o `AAAA-MM-DDTHH:mm-HH:mm`.
 */
export const filtroDisponibilidad = z.object({
  servicioId: z.coerce.number().int().positive('Indica el servicio'),
  baseId: idConsulta,
  dias: z
    .string('Indica los días')
    .trim()
    .min(1, 'Indica los días')
    .transform((texto, ctx) => {
      const dias: {
        fecha: string;
        horaInicio: string | null;
        horaFin: string | null;
        turnos: { horaInicio: string; horaFin: string }[] | null;
      }[] = [];
      for (const parte of texto.split(',').map((p) => p.trim())) {
        const partes = DIA_CONSULTA.exec(parte);
        const rangos = partes?.[2]
          ? turnos.safeParse(
              partes[2].split('+').map((rango) => {
                const [horaInicio, horaFin] = rango.split('-');
                return { horaInicio, horaFin };
              }),
            )
          : null;
        if (!partes || !esFecha(partes[1]!) || (rangos && !rangos.success)) {
          ctx.addIssue({ code: 'custom', message: `Día no válido: «${parte}»` });
          return z.NEVER;
        }
        const lista = rangos?.data ?? null;
        dias.push({
          fecha: partes[1]!,
          horaInicio: lista?.[0]?.horaInicio ?? null,
          horaFin: lista?.at(-1)?.horaFin ?? null,
          turnos: lista && lista.length > 1 ? lista : null,
        });
      }
      if (dias.length > MAX_DIAS_SERVICIO) {
        ctx.addIssue({ code: 'custom', message: `Máximo ${MAX_DIAS_SERVICIO} días` });
        return z.NEVER;
      }
      return dias;
    }),
});
export type FiltroDisponibilidad = z.infer<typeof filtroDisponibilidad>;

/** Plan de acción de las reprogramaciones (REQ-064): por base (sin ella, las del usuario). */
export const filtroPlanAccion = z.object({ baseId: idConsulta });
export type FiltroPlanAccion = z.infer<typeof filtroPlanAccion>;

/**
 * Capacidad semanal de las cuadrillas de una base (REQ-065). `semana` es cualquier día de la
 * semana (se toma de lunes a domingo); sin ella, la semana actual.
 */
export const filtroCapacidad = z.object({
  baseId: z.coerce.number('Indica la base').int().positive('Indica la base'),
  semana: fechaTexto.optional(),
});
export type FiltroCapacidad = z.infer<typeof filtroCapacidad>;

/**
 * Plan semanal confirmado (REQ-115): un día por servicio, con su cuadrilla y horario. Las reglas
 * de cada uno las valida `programar`, igual que a mano.
 */
export const confirmarPlanSemanal = z.object({
  servicios: z
    .array(
      z.object({
        servicioId: id,
        fecha: fechaTexto,
        cuadrillaId: id,
        horaInicio: hora,
        horaFin: hora,
      }),
      'Indica los servicios',
    )
    .min(1, 'Elige al menos un servicio')
    .max(200, 'Máximo 200 servicios por confirmación')
    .refine(
      (lista) => new Set(lista.map((s) => s.servicioId)).size === lista.length,
      'Hay un servicio repetido',
    ),
});
export type ConfirmarPlanSemanal = z.infer<typeof confirmarPlanSemanal>;

export const filtroAgenda = z.object({
  baseId: idConsulta,
  cuadrillaId: idConsulta,
  desde: fecha,
  hasta: fecha,
});
export type FiltroAgenda = z.infer<typeof filtroAgenda>;

/** Gantt de seguimiento (REQ-089): servicios de cualquier estado en el rango. */
export const filtroSeguimiento = z.object({
  baseId: idConsulta,
  desde: fecha,
  hasta: fecha,
});
export type FiltroSeguimiento = z.infer<typeof filtroSeguimiento>;
