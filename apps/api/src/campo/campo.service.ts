import {
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { CONCEPTOS_GASTO_SUGERIDOS } from '@citec/shared';
import type { ZodType } from 'zod';
import {
  casillerosConRecibido,
  seleccionPlantilla,
  seleccionRecibido,
  type TomaRecibida,
  trabajosAgregados,
} from '../acta-liquidacion/evidencias.js';
import { ExpedienteService } from '../acta-liquidacion/expediente.service.js';
import type { ArchivoRecibido } from '../archivos/almacenamiento.js';
import { ArchivosService } from '../archivos/archivos.service.js';
import type { UsuarioSesion } from '../comun/sesion.js';
import { EjecucionService, tienePreliminar } from '../ejecucion/ejecucion.service.js';
import { registrarGasto } from '../ejecucion/esquemas.js';
import { RegistroDiarioService } from '../ejecucion/registro-diario.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { conCoordenadas } from '../instalaciones/coordenadas.js';
import { EstadoDia } from '../generated/prisma/enums.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { DIAS_PENDIENTES } from '../programacion/resumen.js';
import { hoyEnLima } from '../tipo-cambio/tipo-cambio.module.js';
import { type InformeDeCampo, InformeCampoService, type OrigenDeCampo } from './informe.service.js';
import {
  type AdicionalDeCampo,
  type IncidenteDeCampo,
  ReportesCampoService,
} from './reportes.service.js';
import {
  datosAdicional,
  datosCierre,
  datosDescribirFoto,
  datosDescribirTrabajo,
  datosFoto,
  datosFotoTrabajo,
  datosGasto,
  datosIncidente,
  datosOkInterno,
  datosPunto,
  datosSinEjecutar,
  MODALIDAD_DE_PAGADOR,
  datosTrabajo,
  datosVideo,
  EnvioFoto,
  FiltroHistorial,
  NOMBRE_OPERACION,
  Operacion,
  SOLO_LIDER,
} from './esquemas.js';

/** Días hacia atrás y hacia adelante que la app guarda para trabajar sin señal. */
export const DIAS_ATRAS = 15;
export const DIAS_ADELANTE = 14;

const DIA_MS = 86_400_000;

/** Estados del día que la app muestra: lo programado, lo que está en curso y lo ya cerrado. */
const ESTADOS_VISIBLES: EstadoDia[] = ['PROGRAMADO', 'EN_CURSO', 'EJECUTADO'];

const orden = [{ fecha: 'asc' }, { horaInicio: 'asc' }, { id: 'asc' }] as const;

const seleccionDia = {
  id: true,
  numero: true,
  fecha: true,
  horaInicio: true,
  horaFin: true,
  horasEstimadas: true,
  estado: true,
  inicioReal: true,
  finReal: true,
  horasEjecutadas: true,
  realizado: true,
  cuadrilla: { select: { codigo: true, nombre: true } },
  vehiculo: { select: { placa: true, marca: true, modelo: true } },
  personal: {
    where: { anuladoEn: null },
    orderBy: [{ esLider: 'desc' }, { id: 'asc' }],
    select: {
      esLider: true,
      persona: { select: { id: true, nombres: true, apellidos: true, telefono: true } },
    },
  },
  gastos: {
    where: { anuladoEn: null, operacionCampoId: { not: null } },
    orderBy: { id: 'asc' },
    select: {
      id: true,
      operacionCampoId: true,
      descripcion: true,
      cantidad: true,
      costoUnitario: true,
      moneda: true,
    },
  },
  reportesCampo: {
    where: { tipo: { in: ['NO_EJECUTADO', 'REPROGRAMAR'] }, estado: 'PENDIENTE' },
    orderBy: { id: 'desc' },
    take: 1,
    select: { tipo: true, descripcion: true },
  },
  servicio: {
    select: {
      id: true,
      codigoActa: true,
      estado: true,
      prioridad: true,
      fechaLimite: true,
      indicaciones: true,
      observaciones: true,
      tanqueId: true,
      actividad: {
        select: {
          codigo: true,
          nombre: true,
          plantillaInforme: { select: seleccionPlantilla },
        },
      },
      expedienteActa: { select: seleccionRecibido },
      condicionHoraria: { select: { nombre: true } },
      base: { select: { id: true, codigo: true } },
      instalacion: {
        select: {
          numero: true,
          razonSocial: true,
          direccion: true,
          distrito: true,
          provincia: true,
          departamento: true,
          latitud: true,
          longitud: true,
          enlaceMapa: true,
          contactoNombre: true,
          contactoTelefono: true,
          observaciones: true,
          tanques: {
            where: { activo: true },
            orderBy: { serie: 'asc' },
            select: { id: true, serie: true, capacidadGal: true, fabricante: true },
          },
        },
      },
    },
  },
} as const satisfies Prisma.ServicioDiaSelect;

type DiaLeido = Prisma.ServicioDiaGetPayload<{ select: typeof seleccionDia }>;

const aDia = (fecha: Date) => fecha.toISOString().slice(0, 10);

interface Bloqueo {
  codigo: 'SIN_PRELIMINAR' | 'DIA_ANTERIOR';
  mensaje: string;
}

export interface ResultadoOperacion {
  id: string;
  /** PENDIENTE: no se pudo procesar ahora (fallo temporal); el teléfono la reenvía después. */
  estado: 'APLICADA' | 'RECHAZADA' | 'PENDIENTE';
  error: string | null;
}

/**
 * App de campo (REQ-101). Cualquier técnico de la cuadrilla (REQ-148) descarga los días de servicio
 * donde está asignado y envía lo que hizo como **operaciones**: cada una se aplica con las mismas reglas que usa la web
 * (`EjecucionService`, `RegistroDiarioService`) y queda registrada, aplicada o rechazada.
 */
@Injectable()
export class CampoService {
  private readonly log = new Logger(CampoService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly ejecucion: EjecucionService,
    private readonly registro: RegistroDiarioService,
    private readonly expediente: ExpedienteService,
    private readonly archivos: ArchivosService,
    private readonly reportes: ReportesCampoService,
    private readonly informes: InformeCampoService,
  ) {}

  // ───────────── Bajada: lo programado ─────────────

  /**
   * Todo lo que el teléfono necesita para trabajar sin señal: los días donde la persona está
   * asignada, sea líder o no: lo que falta hacer hasta dentro de `DIAS_ADELANTE` días, aunque su
   * fecha ya haya pasado (sigue ahí hasta que se cierre o se reprograme, REQ-159), y lo que se cerró
   * en los últimos `DIAS_ATRAS`. Cada día va con su servicio, instalación, tanques, contacto, personal y lo
   * que ya tiene el informe. No lleva montos del servicio: solo al líder le llegan los gastos que
   * se registraron desde la app.
   */
  async servicios(usuario: UsuarioSesion) {
    const personaId = this.personaDe(usuario);
    const hoy = new Date(`${hoyEnLima()}T00:00:00.000Z`);
    const desde = new Date(hoy.getTime() - DIAS_ATRAS * DIA_MS);
    const hasta = new Date(hoy.getTime() + DIAS_ADELANTE * DIA_MS);

    const [persona, leidos] = await Promise.all([
      this.prisma.persona.findUniqueOrThrow({
        where: { id: personaId },
        select: { id: true, nombres: true, apellidos: true },
      }),
      this.prisma.servicioDia.findMany({
        where: {
          anuladoEn: null,
          servicio: { anuladoEn: null },
          personal: { some: { personaId, anuladoEn: null } },
          OR: [
            { estado: 'EN_CURSO' },
            { estado: 'PROGRAMADO', fecha: { lte: hasta } },
            {
              estado: 'EJECUTADO',
              OR: [{ fecha: { gte: desde, lte: hasta } }, { finReal: { gte: desde } }],
            },
          ],
        },
        orderBy: [...orden],
        select: seleccionDia,
      }),
    ]);

    return {
      sincronizadoEn: new Date().toISOString(),
      hoy: hoyEnLima(),
      // Hasta qué fecha llega la descarga: la app distingue así un servicio recién programado
      // de uno que solo entró en la ventana al pasar los días.
      hasta: aDia(hasta),
      persona: { id: persona.id, nombre: `${persona.nombres} ${persona.apellidos}` },
      conceptosGasto: [...CONCEPTOS_GASTO_SUGERIDOS],
      dias: await this.presentar(leidos, personaId),
    };
  }

  // ───────────── Historial (REQ-159) ─────────────

  /**
   * Los días que la persona ya trabajó, del más reciente al más antiguo. Lleva lo justo para la
   * lista; el detalle se pide al abrir uno.
   */
  async historial(filtro: FiltroHistorial, usuario: UsuarioSesion) {
    const personaId = this.personaDe(usuario);
    const contiene = { contains: filtro.q, mode: 'insensitive' } as const;
    const where: Prisma.ServicioDiaWhereInput = {
      ...this.trabajadosPor(personaId),
      ...(filtro.q && {
        servicio: {
          anuladoEn: null,
          OR: [
            { codigoActa: contiene },
            { actividad: { nombre: contiene } },
            { instalacion: { numero: contiene } },
            { instalacion: { razonSocial: contiene } },
          ],
        },
      }),
    };
    const [total, leidos] = await Promise.all([
      this.prisma.servicioDia.count({ where }),
      this.prisma.servicioDia.findMany({
        where,
        orderBy: [{ fecha: 'desc' }, { id: 'desc' }],
        skip: (filtro.pagina - 1) * filtro.porPagina,
        take: filtro.porPagina,
        select: seleccionDia,
      }),
    ]);
    const dias = await this.presentar(leidos, personaId);
    return {
      total,
      pagina: filtro.pagina,
      porPagina: filtro.porPagina,
      dias: dias.map((dia) => ({
        id: dia.id,
        numero: dia.numero,
        total: dia.total,
        fecha: dia.fecha,
        codigoActa: dia.servicio.codigoActa,
        actividad: dia.servicio.actividad,
        cliente: dia.instalacion.razonSocial,
        numeroInstalacion: dia.instalacion.numero,
        distrito: dia.instalacion.distrito,
        fotos: [...dia.fotos, ...dia.puntos]
          .flatMap((punto) => punto.tomas)
          .filter((toma) => toma.diaId === dia.id).length,
        informe: dia.informe?.estado ?? null,
      })),
    };
  }

  /** Un día del historial, con el mismo detalle que lleva la descarga. */
  async delHistorial(diaId: number, usuario: UsuarioSesion) {
    const personaId = this.personaDe(usuario);
    const leido = await this.prisma.servicioDia.findFirst({
      where: { id: diaId, ...this.trabajadosPor(personaId) },
      select: seleccionDia,
    });
    if (!leido) throw new NotFoundException('Ese día no está en tu historial');
    const [dia] = await this.presentar([leido], personaId);
    return dia!;
  }

  private trabajadosPor(personaId: number) {
    return {
      estado: 'EJECUTADO',
      anuladoEn: null,
      servicio: { anuladoEn: null },
      personal: { some: { personaId, anuladoEn: null } },
    } as const satisfies Prisma.ServicioDiaWhereInput;
  }

  /** Completa los días leídos con lo que se sabe de cada servicio y les da la forma de la app. */
  private async presentar(leidos: DiaLeido[], personaId: number) {
    // REQ-124: sin coordenadas no hay «Cómo llegar» ni distancia de las fotos.
    const instalaciones = await conCoordenadas(
      this.prisma,
      leidos.map((d) => d.servicio.instalacion),
    );
    const dias = leidos.map((d, i) => ({
      ...d,
      servicio: { ...d.servicio, instalacion: instalaciones[i]! },
    }));

    const servicioIds = [...new Set(dias.map((d) => d.servicio.id))];
    const baseIds = [...new Set(dias.map((d) => d.servicio.base.id))];
    const [pendientes, conPreliminar, totales, informados, enviados, analistas, origen] =
      await Promise.all([
        this.prisma.servicioDia.findMany({
          where: { servicioId: { in: servicioIds }, estado: { in: DIAS_PENDIENTES } },
          orderBy: [...orden],
          select: { id: true, servicioId: true, numero: true, estado: true },
        }),
        this.prisma.versionValorizacion.findMany({
          where: {
            servicioId: { in: servicioIds },
            OR: [{ estado: 'PRELIMINAR' }, { cerradoEn: { not: null } }],
          },
          distinct: ['servicioId'],
          select: { servicioId: true },
        }),
        this.prisma.servicioDia.groupBy({
          by: ['servicioId'],
          where: { servicioId: { in: servicioIds }, estado: { in: ESTADOS_VISIBLES } },
          _count: { _all: true },
        }),
        this.reportes.informadosEn(servicioIds),
        this.informes.vigentesDe(dias.map((d) => d.id)),
        this.informes.analistasDe(baseIds),
        this.informes.origenDe(servicioIds),
      ]);
    const siguiente = new Map<number, { id: number; numero: number }>();
    for (const p of pendientes) if (!siguiente.has(p.servicioId)) siguiente.set(p.servicioId, p);
    const listos = new Set(conPreliminar.map((v) => v.servicioId));
    const totalDias = new Map(totales.map((t) => [t.servicioId, t._count._all]));

    return dias.map((dia) =>
      this.presentarDia(dia, {
        soyLider: dia.personal.some((p) => p.esLider && p.persona.id === personaId),
        total: totalDias.get(dia.servicio.id) ?? 1,
        bloqueo: this.bloqueoDe(dia, siguiente.get(dia.servicio.id), listos),
        adicionales: informados.get(dia.servicio.id)?.adicionales ?? [],
        incidentes: informados.get(dia.servicio.id)?.incidentes ?? [],
        informe: enviados.get(dia.id) ?? null,
        analistas: analistas.get(dia.servicio.base.id) ?? [],
        origen,
      }),
    );
  }

  /**
   * Por qué el líder no puede iniciar este día todavía (`null` si puede). El código le permite a
   * la app levantar sola el bloqueo DIA_ANTERIOR cuando el líder cierra ese día sin señal.
   */
  private bloqueoDe(
    dia: DiaLeido,
    siguiente: { id: number; numero: number } | undefined,
    conPreliminar: Set<number>,
  ): Bloqueo | null {
    if (dia.estado !== 'PROGRAMADO') return null;
    if (!conPreliminar.has(dia.servicio.id)) {
      return {
        codigo: 'SIN_PRELIMINAR',
        mensaje: 'El servicio aún no tiene la prevalorización cerrada. Avisa a tu analista.',
      };
    }
    if (siguiente && siguiente.id !== dia.id) {
      return {
        codigo: 'DIA_ANTERIOR',
        mensaje: `Primero se debe cerrar el día ${siguiente.numero} de este servicio.`,
      };
    }
    return null;
  }

  private presentarDia(
    dia: DiaLeido,
    extra: {
      soyLider: boolean;
      total: number;
      bloqueo: Bloqueo | null;
      adicionales: AdicionalDeCampo[];
      incidentes: IncidenteDeCampo[];
      informe: InformeDeCampo | null;
      analistas: string[];
      origen: Map<string, OrigenDeCampo>;
    },
  ) {
    const { servicio, personal, gastos, cuadrilla, vehiculo, reportesCampo, ...resto } = dia;
    const sinEjecutar = dia.estado === 'PROGRAMADO' ? reportesCampo[0] : undefined;
    const { instalacion, tanqueId, actividad, condicionHoraria, base, ...delServicio } = servicio;
    // El expediente solo sirve para contar las fotos: no viaja al teléfono.
    const datosServicio: Partial<typeof delServicio> = { ...delServicio };
    delete datosServicio.expedienteActa;
    // El informe es del servicio, pero cada foto es de un día y su OK la deja fija (REQ-158).
    const origenDe = (operacionId: string | null) =>
      extra.origen.get(operacionId ?? '') ?? { diaId: null, aprobado: false };
    const conOrigen = <T extends { tomas: TomaRecibida[] }>(punto: T) => ({
      ...punto,
      tomas: punto.tomas.map((toma) => ({ ...toma, ...origenDe(toma.operacionId) })),
    });
    return {
      ...resto,
      fecha: aDia(dia.fecha),
      soyLider: extra.soyLider,
      total: extra.total,
      bloqueo: extra.bloqueo?.mensaje ?? null,
      bloqueoCodigo: extra.bloqueo?.codigo ?? null,
      cuadrilla: cuadrilla ? (cuadrilla.nombre ?? cuadrilla.codigo) : null,
      vehiculo: vehiculo
        ? [vehiculo.placa, vehiculo.marca, vehiculo.modelo].filter(Boolean).join(' · ')
        : null,
      personal: personal.map((p) => ({
        id: p.persona.id,
        nombre: `${p.persona.nombres} ${p.persona.apellidos}`,
        telefono: p.persona.telefono,
        esLider: p.esLider,
      })),
      // El informe: lo que pide la plantilla y los trabajos que los técnicos agregaron (REQ-148).
      fotos: casillerosConRecibido(servicio).map(conOrigen),
      puntos: trabajosAgregados(servicio).map((trabajo) => ({
        ...conOrigen(trabajo),
        aprobado: origenDe(trabajo.operacionId).aprobado,
      })),
      adicionales: extra.adicionales,
      incidentes: extra.incidentes,
      // El envío del informe del día y el OK del analista (REQ-151, REQ-158).
      informe: extra.informe,
      analistas: extra.analistas,
      // Lo que el líder informó al no poder ejecutar el día; lo resuelve la oficina (REQ-105).
      sinEjecutar: sinEjecutar
        ? { resultado: sinEjecutar.tipo, motivo: sinEjecutar.descripcion }
        : null,
      gastos: (extra.soyLider ? gastos : []).map((g) => ({
        id: g.id,
        operacionId: g.operacionCampoId,
        descripcion: g.descripcion,
        monto: g.cantidad.mul(g.costoUnitario).toFixed(2),
        moneda: g.moneda,
      })),
      servicio: {
        ...datosServicio,
        fechaLimite: servicio.fechaLimite ? aDia(servicio.fechaLimite) : null,
        actividad: actividad.nombre,
        condicionHoraria: condicionHoraria?.nombre ?? null,
        base: base.codigo,
      },
      instalacion: {
        ...instalacion,
        latitud: instalacion.latitud?.toNumber() ?? null,
        longitud: instalacion.longitud?.toNumber() ?? null,
        tanques: instalacion.tanques.map((t) => ({
          serie: t.serie,
          capacidadGal: t.capacidadGal.toString(),
          fabricante: t.fabricante,
          delServicio: t.id === tanqueId,
        })),
      },
    };
  }

  // ───────────── Subida: lo que hizo la cuadrilla ─────────────

  /**
   * Foto de un casillero. Responde como una operación: APLICADA, RECHAZADA (con el motivo) o
   * PENDIENTE si hubo un fallo temporal y el teléfono debe reintentar.
   */
  async subirFoto(
    datos: EnvioFoto,
    archivo: ArchivoRecibido | undefined,
    usuario: UsuarioSesion,
  ): Promise<ResultadoOperacion> {
    const personaId = this.personaDe(usuario);
    const operacion: Operacion = {
      id: datos.id,
      tipo: 'FOTO',
      servicioId: datos.servicioId,
      diaId: datos.diaId,
      ocurridoEn: datos.ocurridoEn,
      latitud: datos.latitud ?? null,
      longitud: datos.longitud ?? null,
      datos: {
        destino: datos.destino,
        referencia: datos.referencia ?? null,
        plantillaItemId: datos.plantillaItemId ?? null,
        tanqueId: datos.tanqueId ?? null,
        momento: datos.momento ?? null,
        descripcion: datos.descripcion ?? null,
        reemplazaA: datos.reemplazaA ?? null,
      },
    };
    try {
      return await this.aplicarUna(operacion, usuario, personaId, archivo);
    } catch (error) {
      this.log.error(`Foto de campo ${operacion.id} sin procesar`, error as Error);
      return { id: operacion.id, estado: 'PENDIENTE', error: null };
    }
  }

  /**
   * Aplica las operaciones en el orden en que llegan. Una ya recibida devuelve su resultado sin
   * volver a aplicarse. Ante un fallo temporal (base de datos, error inesperado) esa operación y
   * las siguientes quedan PENDIENTE: el orden importa (no se cierra un día que no se inició).
   */
  async aplicar(operaciones: Operacion[], usuario: UsuarioSesion): Promise<ResultadoOperacion[]> {
    const personaId = this.personaDe(usuario);
    const resultados: ResultadoOperacion[] = [];
    let cortado = false;
    for (const operacion of operaciones) {
      if (cortado) {
        resultados.push({ id: operacion.id, estado: 'PENDIENTE', error: null });
        continue;
      }
      try {
        resultados.push(await this.aplicarUna(operacion, usuario, personaId));
      } catch (error) {
        this.log.error(`Operación de campo ${operacion.id} sin procesar`, error as Error);
        resultados.push({ id: operacion.id, estado: 'PENDIENTE', error: null });
        cortado = true;
      }
    }
    return resultados;
  }

  private async aplicarUna(
    operacion: Operacion,
    usuario: UsuarioSesion,
    personaId: number,
    archivo?: ArchivoRecibido,
  ): Promise<ResultadoOperacion> {
    const previa = await this.prisma.operacionCampo.findUnique({ where: { id: operacion.id } });
    if (previa) return this.yaRecibida(previa, usuario);

    // El reloj del teléfono puede ir adelantado: nunca se registra una hora futura.
    const ahora = new Date();
    const momento = operacion.ocurridoEn > ahora ? ahora : operacion.ocurridoEn;

    let estado: 'APLICADA' | 'RECHAZADA' = 'APLICADA';
    let mensaje: string | null = null;
    let resultado: Prisma.InputJsonObject | null = null;
    try {
      resultado = await this.ejecutar(operacion, momento, usuario, personaId, archivo);
    } catch (error) {
      // Un 4xx es definitivo (la regla de negocio no lo permite); lo demás se reintenta.
      if (!(error instanceof HttpException) || error.getStatus() >= 500) throw error;
      estado = 'RECHAZADA';
      mensaje = error.message;
    }

    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.operacionCampo.create({
          data: {
            id: operacion.id,
            usuarioId: usuario.id,
            tipo: operacion.tipo,
            servicioId: operacion.servicioId,
            diaId: operacion.diaId,
            estado,
            error: mensaje,
            ocurridoEn: operacion.ocurridoEn,
            latitud: operacion.latitud ?? null,
            longitud: operacion.longitud ?? null,
            datos: operacion.datos as Prisma.InputJsonObject,
            resultado: resultado ?? Prisma.JsonNull,
          },
        });
        if (estado === 'RECHAZADA') await this.anotarRechazo(tx, operacion, mensaje!, usuario);
      });
    } catch (error) {
      // Llegó dos veces a la vez: vale el resultado de la que se registró primero.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        const otra = await this.prisma.operacionCampo.findUniqueOrThrow({
          where: { id: operacion.id },
        });
        return this.yaRecibida(otra, usuario);
      }
      throw error;
    }
    return { id: operacion.id, estado, error: mensaje };
  }

  private yaRecibida(
    previa: { id: string; usuarioId: number; estado: string; error: string | null },
    usuario: UsuarioSesion,
  ): ResultadoOperacion {
    if (previa.usuarioId !== usuario.id) {
      return {
        id: previa.id,
        estado: 'RECHAZADA',
        error: 'El identificador de la operación ya fue usado por otro usuario',
      };
    }
    return {
      id: previa.id,
      estado: previa.estado === 'APLICADA' ? 'APLICADA' : 'RECHAZADA',
      error: previa.error,
    };
  }

  /** Aplica la operación con las reglas de la web. Lanza un 4xx si la regla no lo permite. */
  private async ejecutar(
    operacion: Operacion,
    momento: Date,
    usuario: UsuarioSesion,
    personaId: number,
    archivo?: ArchivoRecibido,
  ): Promise<Prisma.InputJsonObject> {
    const { servicioId, diaId } = operacion;
    const dia = await this.prisma.servicioDia.findFirst({
      where: {
        id: diaId,
        servicioId,
        personal: { some: { personaId, anuladoEn: null } },
      },
      select: {
        id: true,
        numero: true,
        fecha: true,
        estado: true,
        personal: { where: { personaId, anuladoEn: null }, select: { esLider: true } },
        inicioReal: true,
        finReal: true,
        servicio: { select: { baseId: true } },
      },
    });
    if (!dia) {
      throw new ForbiddenException('Ya no figuras en la cuadrilla de este día de servicio');
    }
    const destino = operacion.tipo === 'FOTO' ? operacion.datos['destino'] : null;
    const esDelLider = SOLO_LIDER.has(operacion.tipo) || destino === 'GASTO';
    if (esDelLider && !dia.personal.some((p) => p.esLider)) {
      throw new ForbiddenException('Solo el líder de la cuadrilla puede hacer este registro');
    }
    // La asignación al día es el permiso: el autor opera sobre la base de ese servicio.
    const autor: UsuarioSesion = { ...usuario, baseIds: [dia.servicio.baseId] };

    if (operacion.tipo === 'INICIAR') {
      // Se aplicó pero no llegó a registrarse (corte a mitad): no es un rechazo.
      if (dia.estado === 'EN_CURSO' && dia.inicioReal?.getTime() === momento.getTime()) {
        return { diaEstado: 'EN_CURSO' };
      }
      if (dia.estado !== 'PROGRAMADO') {
        throw new ConflictException(
          dia.estado === 'EN_CURSO'
            ? `El día ${dia.numero} ya fue iniciado`
            : `El día ${dia.numero} está ${dia.estado.toLowerCase()}: no se puede iniciar`,
        );
      }
      const siguiente = await this.prisma.servicioDia.findFirst({
        where: { servicioId, estado: { in: DIAS_PENDIENTES } },
        orderBy: [...orden],
        select: { id: true, numero: true },
      });
      if (siguiente && siguiente.id !== dia.id) {
        throw new ConflictException(
          `Primero se debe cerrar el día ${siguiente.numero} de este servicio`,
        );
      }
      if (!(await tienePreliminar(this.prisma, servicioId))) {
        throw new ConflictException(
          'El servicio aún no tiene la prevalorización cerrada. Avisa a tu analista',
        );
      }
      await this.ejecucion.iniciar(servicioId, { fechaHora: momento }, autor);
      await this.reportes.cerrarPorReinicio(dia.id, usuario);
      return { diaEstado: 'EN_CURSO' };
    }

    if (operacion.tipo === 'CERRAR_DIA') {
      if (dia.estado === 'EJECUTADO' && dia.finReal?.getTime() === momento.getTime()) {
        return { diaEstado: 'EJECUTADO' };
      }
      if (dia.estado !== 'EN_CURSO') {
        throw new ConflictException(
          dia.estado === 'PROGRAMADO'
            ? `El día ${dia.numero} no tiene registrado su inicio`
            : `El día ${dia.numero} está ${dia.estado.toLowerCase()}: no se puede cerrar`,
        );
      }
      const datos = this.validar(datosCierre, operacion.datos);
      await this.informes.exigirOk(dia.id);
      const cierre = await this.ejecucion.culminar(
        servicioId,
        { ...datos, fechaHora: momento },
        autor,
        // La app ya exigió las fotos y las sube después del cierre: aquí todavía no están.
        { exigirFotos: false },
      );
      return { diaEstado: 'EJECUTADO', servicioEstado: cierre.estado };
    }

    if (destino === 'GASTO') {
      return this.comprobanteDeGasto(operacion, dia.id, servicioId, archivo, autor);
    }
    if (destino === 'REPORTE') {
      return this.reportes.adjuntarFoto(
        { referencia: operacion.datos['referencia'], servicioId, diaId: dia.id },
        archivo,
        autor,
      );
    }
    if (operacion.tipo === 'NO_EJECUTADO' || operacion.tipo === 'REPROGRAMAR') {
      const { motivo } = this.validar(datosSinEjecutar, operacion.datos);
      return this.reportes.crear(
        {
          tipo: operacion.tipo,
          operacionId: operacion.id,
          servicioId,
          diaId: dia.id,
          descripcion: motivo,
          momento,
        },
        usuario,
        (tx) => this.ejecucion.devolverDiaEnTx(tx, { servicioId, diaId: dia.id, motivo }, autor),
      );
    }
    if (operacion.tipo === 'INCIDENTE') {
      this.exigirQueToca(dia);
      const incidente = this.validar(datosIncidente, operacion.datos);
      return this.reportes.crear(
        {
          ...incidente,
          tipo: 'INCIDENTE',
          operacionId: operacion.id,
          servicioId,
          diaId: dia.id,
          momento,
        },
        usuario,
      );
    }
    if (operacion.tipo === 'TRABAJO') {
      this.exigirQueToca(dia);
      const trabajo = this.validar(datosTrabajo, operacion.datos);
      return this.reportes.marcarTrabajo(
        { ...trabajo, servicioId, diaId: dia.id, momento },
        usuario,
      );
    }
    if (operacion.tipo === 'ADICIONAL') {
      this.exigirQueToca(dia);
      const adicional = this.validar(datosAdicional, operacion.datos);
      return this.reportes.crear(
        {
          ...adicional,
          tipo: 'ADICIONAL',
          operacionId: operacion.id,
          servicioId,
          diaId: dia.id,
          momento,
        },
        usuario,
      );
    }
    if (operacion.tipo === 'VIDEO') {
      this.exigirQueToca(dia);
      const video = this.validar(datosVideo, operacion.datos);
      return { ...(await this.expediente.videoDeCampo(servicioId, video, autor)) };
    }
    if (operacion.tipo === 'PUNTO') {
      this.exigirQueToca(dia);
      const punto = this.validar(datosPunto, operacion.datos);
      return {
        ...(await this.expediente.trabajoDeCampo(
          servicioId,
          { ...punto, operacionId: operacion.id },
          autor,
        )),
      };
    }
    if (operacion.tipo === 'ENVIAR_INFORME') {
      this.exigirQueToca(dia);
      return this.informes.enviar(
        { operacionId: operacion.id, servicioId, diaId: dia.id, momento },
        usuario,
      );
    }
    if (operacion.tipo === 'OK_INTERNO') {
      this.exigirQueToca(dia);
      const { analista } = this.validar(datosOkInterno, operacion.datos);
      return this.informes.validarInternamente(
        { servicioId, diaId: dia.id, analista, momento },
        usuario,
      );
    }
    if (operacion.tipo === 'DESCRIBIR') {
      this.exigirQueToca(dia);
      const cambio =
        'trabajo' in operacion.datos
          ? this.validar(datosDescribirTrabajo, operacion.datos)
          : this.validar(datosDescribirFoto, operacion.datos);
      await this.informes.exigirSinOk('trabajo' in cambio ? cambio.trabajo : cambio.foto);
      return { ...(await this.expediente.describirDeCampo(servicioId, cambio, autor)) };
    }
    if (operacion.tipo === 'FOTO') {
      this.exigirQueToca(dia);
      const punto = this.puntoDeFoto(operacion.datos);
      if (punto.reemplazaA) await this.informes.exigirSinOk(punto.reemplazaA);
      const subida = await this.expediente.fotoDeCampo(
        servicioId,
        {
          ...punto,
          operacionId: operacion.id,
          tomadaEn: momento,
          latitud: operacion.latitud ?? null,
          longitud: operacion.longitud ?? null,
        },
        archivo,
        autor,
      );
      return { ...subida };
    }

    // GASTO
    const existente = await this.prisma.gastoDia.findUnique({
      where: { operacionCampoId: operacion.id },
      select: { id: true },
    });
    if (existente) return { gastoId: existente.id };
    const datos = this.validar(datosGasto, operacion.datos);
    const gasto = this.validar(registrarGasto, {
      tipo: 'OTRO',
      descripcion: datos.detalle ? `${datos.concepto}: ${datos.detalle}` : datos.concepto,
      unidad: 'UND',
      cantidad: 1,
      costoUnitario: datos.monto.toString(),
      moneda: datos.moneda,
    });
    const creado = await this.registro.registrarGasto(
      servicioId,
      diaId,
      gasto,
      autor,
      operacion.id,
    );
    await this.anotarPagador(creado.gasto.id, datos.pagador ?? null, personaId, usuario);
    return { gastoId: creado.gasto.id };
  }

  /**
   * Deja en el módulo Gastos quién responde por el gasto (el líder) y cómo se rinde: si lo pagó
   * él, es un reembolso; si CITEC le depositó, un adelanto. La analista completa el resto.
   */
  private async anotarPagador(
    gastoDiaId: number,
    pagador: keyof typeof MODALIDAD_DE_PAGADOR | null,
    personaId: number,
    usuario: UsuarioSesion,
  ) {
    const gasto = await this.prisma.gastoDia.findUniqueOrThrow({
      where: { id: gastoDiaId },
      select: {
        moneda: true,
        creadoEn: true,
        dia: { select: { fecha: true, servicio: { select: { baseId: true } } } },
      },
    });
    const modalidad = pagador ? MODALIDAD_DE_PAGADOR[pagador] : null;
    await this.prisma.rendicionGasto.upsert({
      where: { gastoDiaId },
      update: {},
      create: {
        gastoDiaId,
        fecha: gasto.dia.fecha,
        baseId: gasto.dia.servicio.baseId,
        responsableId: personaId,
        moneda: gasto.moneda,
        modalidad,
        creadoPorId: usuario.id,
        creadoEn: gasto.creadoEn,
      },
    });
  }

  /**
   * Foto del comprobante de un gasto registrado desde la app. Llega después del gasto (las fotos
   * suben al final) y queda como su sustento, en los archivos del servicio.
   */
  private async comprobanteDeGasto(
    operacion: Operacion,
    diaId: number,
    servicioId: number,
    archivo: ArchivoRecibido | undefined,
    autor: UsuarioSesion,
  ): Promise<Prisma.InputJsonObject> {
    const referencia = operacion.datos['referencia'];
    const gasto =
      typeof referencia === 'string'
        ? await this.prisma.gastoDia.findUnique({
            where: { operacionCampoId: referencia },
            select: { id: true, servicioDiaId: true, archivoId: true, anuladoEn: true },
          })
        : null;
    if (!gasto || gasto.servicioDiaId !== diaId) {
      throw new ConflictException('El gasto de este comprobante no llegó al sistema');
    }
    if (gasto.anuladoEn) throw new ConflictException('El gasto de este comprobante fue anulado');
    // Reenvío tras un corte: el gasto ya tiene su comprobante.
    if (gasto.archivoId) return { gastoId: gasto.id, archivoId: gasto.archivoId };
    const subido = await this.archivos.subir(servicioId, archivo, undefined, autor);
    await this.prisma.gastoDia.update({ where: { id: gasto.id }, data: { archivoId: subido.id } });
    return { gastoId: gasto.id, archivoId: subido.id };
  }

  /** Lo que no se aplicó queda en el historial del servicio, para que el analista lo revise. */
  private async anotarRechazo(
    tx: Prisma.TransactionClient,
    operacion: Operacion,
    motivo: string,
    usuario: UsuarioSesion,
  ) {
    // Solo en servicios donde la persona estuvo asignada: no se anota en servicios ajenos.
    const servicio = await tx.servicio.findFirst({
      where: {
        id: operacion.servicioId,
        dias: { some: { personal: { some: { personaId: usuario.personaId ?? -1 } } } },
      },
      select: { id: true },
    });
    if (!servicio) return;
    await tx.historialServicio.create({
      data: {
        servicioId: servicio.id,
        tipo: 'CAMPO',
        comentario: `App de campo: no se aplicó «${NOMBRE_OPERACION[operacion.tipo]}». ${motivo}`,
        despues: {
          operacionId: operacion.id,
          tipo: operacion.tipo,
          diaId: operacion.diaId,
          ocurridoEn: operacion.ocurridoEn.toISOString(),
          datos: operacion.datos as Prisma.InputJsonObject,
        },
        usuarioId: usuario.id,
      },
    });
  }

  /** A qué punto del informe va la foto y lo que se escribió en ella. */
  private puntoDeFoto(datos: Operacion['datos']) {
    if (datos['destino'] === 'PUNTO') {
      const { referencia, ...foto } = this.validar(datosFotoTrabajo, datos);
      return { ...foto, destino: { trabajo: referencia } };
    }
    const { plantillaItemId, tanqueId, ...foto } = this.validar(datosFoto, datos);
    return { ...foto, destino: { plantillaItemId, tanqueId } };
  }

  /** Una foto del informe, para verla o volver a tomarla: la ve toda la cuadrilla (REQ-148). */
  async abrirFoto(adjuntoId: number, usuario: UsuarioSesion) {
    const personaId = this.personaDe(usuario);
    const servicio = await this.prisma.servicio.findFirst({
      where: {
        expedienteActa: { adjuntos: { some: { id: adjuntoId, clase: 'FOTO' } } },
        dias: { some: { personal: { some: { personaId, anuladoEn: null } } } },
      },
      select: { baseId: true },
    });
    if (!servicio) throw new NotFoundException('No se encontró la foto');
    return this.expediente.abrirAdjunto(adjuntoId, { ...usuario, baseIds: [servicio.baseId] });
  }

  /**
   * Se informa sobre un día que ya empezó o que ya se cerró, para completar lo que faltó. Si aún
   * figura programado, basta con que haya llegado su fecha: el inicio lo registra el líder y puede
   * seguir en su teléfono, sin señal, cuando ya llegan las fotos de un compañero (REQ-148).
   */
  private exigirQueToca(dia: { numero: number; estado: EstadoDia; fecha: Date }) {
    if (dia.estado === 'PROGRAMADO') {
      if (aDia(dia.fecha) <= hoyEnLima()) return;
      throw new ConflictException(`El día ${dia.numero} todavía no llega: no se puede informar`);
    }
    if (dia.estado !== 'EN_CURSO' && dia.estado !== 'EJECUTADO') {
      throw new ConflictException(`El día ${dia.numero} ya no está vigente`);
    }
  }

  private validar<T>(esquema: ZodType<T>, valor: unknown): T {
    const resultado = esquema.safeParse(valor);
    if (resultado.success) return resultado.data;
    const [primero] = resultado.error.issues;
    throw new ConflictException(primero?.message ?? 'Datos inválidos');
  }

  private personaDe(usuario: UsuarioSesion): number {
    if (!usuario.personaId) {
      throw new ForbiddenException(
        'Tu usuario no está enlazado a una ficha de personal. Avisa a tu coordinador',
      );
    }
    return usuario.personaId;
  }
}
