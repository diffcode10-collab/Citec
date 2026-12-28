import {
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  Logger,
} from '@nestjs/common';
import {
  casillerosDePlantilla,
  claveCasillero,
  CONCEPTOS_GASTO_SUGERIDOS,
  type ItemDePlantilla,
  type ModoItemInforme,
} from '@citec/shared';
import type { ZodType } from 'zod';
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
import {
  type AdicionalDeCampo,
  type IncidenteDeCampo,
  ReportesCampoService,
  type TrabajoCotizado,
} from './reportes.service.js';
import {
  datosAdicional,
  datosCierre,
  datosFoto,
  datosGasto,
  datosIncidente,
  datosSinEjecutar,
  MODALIDAD_DE_PAGADOR,
  datosTrabajo,
  datosVideo,
  EnvioFoto,
  NOMBRE_OPERACION,
  Operacion,
} from './esquemas.js';

/** Días hacia atrás y hacia adelante que la app guarda para trabajar sin señal. */
export const DIAS_ATRAS = 3;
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
          plantillaInforme: {
            select: {
              activo: true,
              items: {
                where: { retiradoEn: null },
                orderBy: [{ orden: 'asc' }, { id: 'asc' }],
                select: {
                  id: true,
                  descripcion: true,
                  modo: true,
                  fotosMinimas: true,
                  porTanque: true,
                  obligatorio: true,
                },
              },
            },
          },
        },
      },
      expedienteActa: {
        select: {
          grupos: {
            where: { plantillaItemId: { not: null } },
            orderBy: { id: 'asc' },
            select: {
              plantillaItemId: true,
              tanqueId: true,
              verificado: true,
              retiradoEn: true,
              fotos: { where: { retiradoEn: null, clase: 'FOTO' }, select: { titulo: true } },
            },
          },
        },
      },
      condicionHoraria: { select: { nombre: true } },
      base: { select: { codigo: true } },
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
 * App de campo (REQ-101). El líder de cuadrilla descarga los días de servicio donde es líder y
 * envía lo que hizo como **operaciones**: cada una se aplica con las mismas reglas que usa la web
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
  ) {}

  // ───────────── Bajada: lo programado ─────────────

  /**
   * Todo lo que el teléfono necesita para trabajar sin señal: los días donde la persona es líder
   * (desde hace `DIAS_ATRAS` días hasta dentro de `DIAS_ADELANTE`, más cualquiera que siga en
   * curso), con su servicio, instalación, tanques, contacto y personal. No lleva montos del
   * servicio: solo los gastos que el propio líder registró.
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
          personal: { some: { personaId, esLider: true, anuladoEn: null } },
          OR: [
            { estado: { in: ESTADOS_VISIBLES }, fecha: { gte: desde, lte: hasta } },
            { estado: 'EN_CURSO' },
          ],
        },
        orderBy: [...orden],
        select: seleccionDia,
      }),
    ]);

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
    const [pendientes, conPreliminar, totales, trabajos, informados] = await Promise.all([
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
      this.reportes.trabajosDe(servicioIds),
      this.reportes.informadosPor(servicioIds, usuario.id),
    ]);
    const siguiente = new Map<number, { id: number; numero: number }>();
    for (const p of pendientes) if (!siguiente.has(p.servicioId)) siguiente.set(p.servicioId, p);
    const listos = new Set(conPreliminar.map((v) => v.servicioId));
    const totalDias = new Map(totales.map((t) => [t.servicioId, t._count._all]));

    return {
      sincronizadoEn: new Date().toISOString(),
      hoy: hoyEnLima(),
      // Hasta qué fecha llega la descarga: la app distingue así un servicio recién programado
      // de uno que solo entró en la ventana al pasar los días.
      hasta: hasta.toISOString().slice(0, 10),
      persona: { id: persona.id, nombre: `${persona.nombres} ${persona.apellidos}` },
      conceptosGasto: [...CONCEPTOS_GASTO_SUGERIDOS],
      dias: dias.map((dia) =>
        this.presentarDia(dia, {
          total: totalDias.get(dia.servicio.id) ?? 1,
          bloqueo: this.bloqueoDe(dia, siguiente.get(dia.servicio.id), listos),
          trabajos: trabajos.get(dia.servicio.id) ?? [],
          adicionales: informados.get(dia.servicio.id)?.adicionales ?? [],
          incidentes: informados.get(dia.servicio.id)?.incidentes ?? [],
        }),
      ),
    };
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
      total: number;
      bloqueo: Bloqueo | null;
      trabajos: TrabajoCotizado[];
      adicionales: AdicionalDeCampo[];
      incidentes: IncidenteDeCampo[];
    },
  ) {
    const { servicio, personal, gastos, cuadrilla, vehiculo, reportesCampo, ...resto } = dia;
    const sinEjecutar = dia.estado === 'PROGRAMADO' ? reportesCampo[0] : undefined;
    const { instalacion, tanqueId, actividad, condicionHoraria, base, ...delServicio } = servicio;
    // El expediente solo sirve para contar las fotos: no viaja al teléfono.
    const datosServicio: Partial<typeof delServicio> = { ...delServicio };
    delete datosServicio.expedienteActa;
    return {
      ...resto,
      fecha: aDia(dia.fecha),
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
      fotos: this.casillerosDe(dia),
      // Partidas cotizadas, sin montos, y los adicionales que el líder informó (REQ-104).
      trabajos: extra.trabajos.map((t) => ({
        lineaId: t.lineaId,
        descripcion: t.descripcion,
        cantidad: t.cantidad,
        unidad: t.unidad,
        realizado: t.realizado ?? false,
      })),
      adicionales: extra.adicionales,
      incidentes: extra.incidentes,
      // Lo que el líder informó al no poder ejecutar el día; lo resuelve la oficina (REQ-105).
      sinEjecutar: sinEjecutar
        ? { resultado: sinEjecutar.tipo, motivo: sinEjecutar.descripcion }
        : null,
      gastos: gastos.map((g) => ({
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

  /**
   * Lista de fotos que la plantilla de informe pide para el servicio (REQ-103), con lo que el
   * servidor ya recibió en cada casillero. Sin plantilla activa, la lista va vacía.
   */
  private casillerosDe(dia: DiaLeido) {
    const { servicio } = dia;
    const plantilla = servicio.actividad.plantillaInforme;
    if (!plantilla?.activo) return [];
    const tanques = servicio.instalacion.tanques.map((t) => t.id);
    const items: ItemDePlantilla[] = plantilla.items.map((i) => ({
      ...i,
      modo: i.modo as ModoItemInforme,
    }));
    const grupos = new Map(
      (servicio.expedienteActa?.grupos ?? []).map((g) => [
        claveCasillero(g.plantillaItemId!, g.tanqueId),
        g,
      ]),
    );
    return casillerosDePlantilla(items, servicio.tanqueId ? [servicio.tanqueId] : tanques)
      .map((casillero) => {
        const clave = claveCasillero(casillero.plantillaItemId, casillero.tanqueId);
        const grupo = grupos.get(clave);
        const fotos = grupo?.fotos ?? [];
        return {
          clave,
          ...casillero,
          retirado: Boolean(grupo?.retiradoEn),
          fotos: fotos.length,
          antes: fotos.filter((f) => f.titulo === 'Antes').length,
          despues: fotos.filter((f) => f.titulo === 'Después').length,
          verificado: grupo?.verificado ?? false,
        };
      })
      .filter((casillero) => !casillero.retirado)
      .map(({ retirado: _retirado, ...casillero }) => casillero);
  }

  // ───────────── Subida: lo que hizo el líder ─────────────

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
        personal: { some: { personaId, esLider: true, anuladoEn: null } },
      },
      select: {
        id: true,
        numero: true,
        estado: true,
        inicioReal: true,
        finReal: true,
        servicio: { select: { baseId: true } },
      },
    });
    if (!dia) {
      throw new ForbiddenException('Ya no figuras como líder de este día de servicio');
    }
    // La asignación como líder es el permiso: el autor opera sobre la base de ese servicio.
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
      const cierre = await this.ejecucion.culminar(
        servicioId,
        { ...datos, fechaHora: momento },
        autor,
      );
      return { diaEstado: 'EJECUTADO', servicioEstado: cierre.estado };
    }

    if (operacion.tipo === 'FOTO' && operacion.datos['destino'] === 'GASTO') {
      return this.comprobanteDeGasto(operacion, dia.id, servicioId, archivo, autor);
    }
    if (operacion.tipo === 'FOTO' && operacion.datos['destino'] === 'REPORTE') {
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
      this.exigirIniciado(dia);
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
    if (operacion.tipo === 'TRABAJO' || operacion.tipo === 'ADICIONAL') {
      this.exigirIniciado(dia);
      if (operacion.tipo === 'TRABAJO') {
        const trabajo = this.validar(datosTrabajo, operacion.datos);
        return this.reportes.marcarTrabajo(
          { ...trabajo, servicioId, diaId: dia.id, momento },
          usuario,
        );
      }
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
    if (operacion.tipo === 'FOTO' || operacion.tipo === 'VIDEO') {
      this.exigirIniciado(dia);
      if (operacion.tipo === 'VIDEO') {
        const video = this.validar(datosVideo, operacion.datos);
        return { ...(await this.expediente.videoDeCampo(servicioId, video, autor)) };
      }
      const foto = this.validar(datosFoto, operacion.datos);
      const subida = await this.expediente.fotoDeCampo(
        servicioId,
        {
          ...foto,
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

  /** Se informa sobre un día que ya empezó (o que ya se cerró, para completar lo que faltó). */
  private exigirIniciado(dia: { numero: number; estado: EstadoDia }) {
    if (dia.estado === 'PROGRAMADO') {
      throw new ConflictException(`El día ${dia.numero} no tiene registrado su inicio`);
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
